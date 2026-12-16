//! Pure-Rust, zero-external-binary streaming **HDiffPatch** decoder (`HDIFF13` & `HDIFFSF20`).
//!
//! Verified against live HoYoPlay `getPatchBuild` `ldiff` packs across:
//! - Genshin Impact (`HDIFF13&\0` uncompressed diff streams)
//! - Honkai: Star Rail (`HDIFF13&zstd\0` zstd-compressed diff streams, including `CopyOver`
//!   entries encoded as an `HDIFF13&zstd` diff against an empty 0-byte original file)
//! - Zenless Zone Zero (`HDIFF13&zstd\0`)
//!
//! Also supports `zlib` / `pzlib` compression and `HDIFFSF20` single-compressed diffs.
//! All I/O streams through bounded buffers (~256 KiB per file + streaming decompressors) so
//! multi-gigabyte `.blk` / `.pck` game assets never load into RAM.

use std::fs::File;
use std::io::{self, BufReader, BufWriter, Read, Write};

use super::{read_exact_at, JobCtl};

/// Leading magic bytes shared by `HDIFF13` and `HDIFFSF20`.
pub const HDIFF_MAGIC_PREFIX: &[u8] = b"HDIFF";

const HDIFF13_MAGIC: &[u8] = b"HDIFF13&";
const HDIFFSF20_MAGIC: &[u8] = b"HDIFFSF20&";
const MAX_COMPRESS_TYPE_LEN: usize = 260;
const MAX_PACKED_UINT_BYTES: usize = 10;
const IO_CHUNK_SIZE: usize = 64 * 1024;
const OUT_BUF_SIZE: usize = 256 * 1024;
const CHECKPOINT_INTERVAL: u64 = 1024 * 1024;
const MAX_SF20_STEP_MEM: usize = 64 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PatchResult {
    pub bytes_written: u64,
    pub md5_hex: String,
}

/// Return `true` when the slice `[offset, offset + len)` inside `file` begins with an exact
/// `HDIFF13&` or `HDIFFSF20&` magic header.
///
/// Used for Collapse's `CopyOver` edge case where HSR / ZZZ pack brand-new files as an
/// `HDIFF13&zstd` diff against an empty 0-byte original file.
pub fn starts_with_hdiff_magic(file: &File, offset: u64, len: u64) -> io::Result<bool> {
    if len < HDIFF13_MAGIC.len() as u64 {
        return Ok(false);
    }
    let probe_len = usize::try_from(len)
        .unwrap_or(usize::MAX)
        .min(HDIFFSF20_MAGIC.len());
    let mut magic = [0u8; HDIFFSF20_MAGIC.len()];
    read_exact_at(file, &mut magic[..probe_len], offset)?;
    Ok(magic[..probe_len].starts_with(HDIFF13_MAGIC)
        || magic[..probe_len].starts_with(HDIFFSF20_MAGIC))
}

/// Apply an HDiffPatch slice `[patch_offset, patch_offset + patch_len)` from `patch_file` onto
/// `old_file` (`None` = empty 0-byte input), streaming the patched bytes into `out_file`.
///
/// Computes the output MD5 in the same streaming pass, honors `ctl.checkpoint()` periodically,
/// and invokes `on_progress(delta_bytes)` as bytes are written.
pub fn apply_patch_slice<F>(
    patch_file: &File,
    patch_offset: u64,
    patch_len: u64,
    old_file: Option<&File>,
    out_file: File,
    ctl: &JobCtl,
    mut on_progress: F,
) -> Result<PatchResult, String>
where
    F: FnMut(u64),
{
    let patch_end = patch_offset
        .checked_add(patch_len)
        .ok_or_else(|| "HDiffPatch slice offset+length overflow".to_string())?;
    let patch_file_len = patch_file
        .metadata()
        .map_err(|e| format!("stat patch file: {e}"))?
        .len();
    if patch_end > patch_file_len {
        return Err(format!(
            "HDiffPatch slice {patch_offset}+{patch_len} exceeds patch file length {patch_file_len}"
        ));
    }

    let old_file_len = match old_file {
        Some(f) => f
            .metadata()
            .map_err(|e| format!("stat original file: {e}"))?
            .len(),
        None => 0,
    };

    // Read up to 512 bytes of header (magic + compressType + up to 11 packed u64s).
    let head_read_len = patch_len.min(512) as usize;
    if head_read_len < HDIFF13_MAGIC.len() + 1 {
        return Err("HDiffPatch slice too short for header".to_string());
    }
    let mut head_buf = vec![0u8; head_read_len];
    read_exact_at(patch_file, &mut head_buf, patch_offset)
        .map_err(|e| format!("read HDiffPatch header: {e}"))?;

    if head_buf.starts_with(HDIFF13_MAGIC) {
        apply_hdiff13(
            patch_file,
            patch_offset,
            patch_len,
            &head_buf,
            old_file,
            old_file_len,
            out_file,
            ctl,
            &mut on_progress,
        )
    } else if head_buf.starts_with(HDIFFSF20_MAGIC) {
        apply_hdiffsf20(
            patch_file,
            patch_offset,
            patch_len,
            &head_buf,
            old_file,
            old_file_len,
            out_file,
            ctl,
            &mut on_progress,
        )
    } else {
        let preview = String::from_utf8_lossy(&head_buf[..head_buf.len().min(16)]);
        Err(format!("Unsupported HDiffPatch magic: {preview:?}"))
    }
}

/* ===========================
   POSITIONAL SECTION READER & DECOMPRESSION
=========================== */

/// Positional slice reader over an open `&File` that never mutates the OS file cursor,
/// allowing multiple independent streams inside one `ldiff` pack to share a single handle.
struct FileSectionReader<'a> {
    file: &'a File,
    pos: u64,
    end: u64,
}

impl<'a> FileSectionReader<'a> {
    fn new(file: &'a File, offset: u64, len: u64) -> Result<Self, String> {
        let end = offset
            .checked_add(len)
            .ok_or_else(|| "HDiffPatch section overflow".to_string())?;
        Ok(Self {
            file,
            pos: offset,
            end,
        })
    }
}

impl Read for FileSectionReader<'_> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if self.pos >= self.end || buf.is_empty() {
            return Ok(0);
        }
        let rem = self.end - self.pos;
        let want = usize::try_from(rem).unwrap_or(usize::MAX).min(buf.len());
        read_exact_at(self.file, &mut buf[..want], self.pos)?;
        self.pos += want as u64;
        Ok(want)
    }
}

fn open_hdiff_stream<'a>(
    file: &'a File,
    offset: u64,
    raw_len: u64,
    cmp_len: u64,
    compress_type: &str,
) -> Result<Box<dyn Read + 'a>, String> {
    if cmp_len == 0 {
        let sec = FileSectionReader::new(file, offset, raw_len)?;
        return Ok(Box::new(BufReader::with_capacity(IO_CHUNK_SIZE, sec)));
    }
    let sec = FileSectionReader::new(file, offset, cmp_len)?;
    let mut buffered = BufReader::with_capacity(IO_CHUNK_SIZE, sec);
    match compress_type {
        "zstd" => {
            let dec = zstd::stream::read::Decoder::with_buffer(buffered)
                .map_err(|e| format!("open zstd stream: {e}"))?;
            Ok(Box::new(dec.take(raw_len)))
        }
        "zlib" => {
            // HDiffPatch's standard `"zlib"` plugin uses raw deflate (`-MAX_WBITS`).
            let dec = flate2::read::DeflateDecoder::new(buffered);
            Ok(Box::new(dec.take(raw_len)))
        }
        "pzlib" => {
            // HDiffPatch's `"pzlib"` plugin prepends 1 signed byte `windowBits`.
            let mut wb = [0u8; 1];
            buffered
                .read_exact(&mut wb)
                .map_err(|e| format!("read pzlib windowBits: {e}"))?;
            let window_bits = wb[0] as i8;
            if (-15..=-8).contains(&window_bits) {
                Ok(Box::new(flate2::read::DeflateDecoder::new(buffered).take(raw_len)))
            } else if (8..=15).contains(&window_bits) {
                Ok(Box::new(flate2::read::ZlibDecoder::new(buffered).take(raw_len)))
            } else {
                Err(format!("invalid pzlib windowBits: {window_bits}"))
            }
        }
        other => Err(format!("Unsupported HDiffPatch compression type: {other:?}")),
    }
}

/* ===========================
   PACKED UINT & HASHING WRITER
=========================== */

/// Decode HDiffPatch's big-endian 7-bit packed unsigned integer from a slice cursor.
fn unpack_uint_slice(buf: &[u8], pos: &mut usize, tag_bits: u8) -> Result<(u8, u64), String> {
    if *pos >= buf.len() {
        return Err("unexpected EOF while decoding HDiffPatch packed uint".to_string());
    }
    let first = buf[*pos];
    *pos += 1;
    let tag = if tag_bits == 0 {
        0
    } else {
        first >> (8 - tag_bits)
    };
    let shift = 7 - tag_bits;
    let mut val = u64::from(first & ((1u8 << shift) - 1));
    if (first & (1u8 << shift)) != 0 {
        let mut cont = 0usize;
        loop {
            if cont >= MAX_PACKED_UINT_BYTES {
                return Err("HDiffPatch packed uint too long".to_string());
            }
            cont += 1;
            if *pos >= buf.len() {
                return Err("truncated HDiffPatch packed uint".to_string());
            }
            if (val >> (64 - 7)) != 0 {
                return Err("HDiffPatch packed uint overflow".to_string());
            }
            let b = buf[*pos];
            *pos += 1;
            val = (val << 7) | u64::from(b & 0x7F);
            if (b & 0x80) == 0 {
                break;
            }
        }
    }
    Ok((tag, val))
}

/// Decode HDiffPatch's big-endian 7-bit packed unsigned integer from any `Read`.
fn unpack_uint_reader(r: &mut dyn Read, tag_bits: u8) -> Result<(u8, u64), String> {
    let mut b = [0u8; 1];
    r.read_exact(&mut b)
        .map_err(|e| format!("read HDiffPatch packed uint: {e}"))?;
    let first = b[0];
    let tag = if tag_bits == 0 {
        0
    } else {
        first >> (8 - tag_bits)
    };
    let shift = 7 - tag_bits;
    let mut val = u64::from(first & ((1u8 << shift) - 1));
    if (first & (1u8 << shift)) != 0 {
        let mut cont = 0usize;
        loop {
            if cont >= MAX_PACKED_UINT_BYTES {
                return Err("HDiffPatch packed uint too long".to_string());
            }
            cont += 1;
            if (val >> (64 - 7)) != 0 {
                return Err("HDiffPatch packed uint overflow".to_string());
            }
            r.read_exact(&mut b)
                .map_err(|e| format!("read HDiffPatch packed uint continuation: {e}"))?;
            val = (val << 7) | u64::from(b[0] & 0x7F);
            if (b[0] & 0x80) == 0 {
                break;
            }
        }
    }
    Ok((tag, val))
}

fn parse_compress_type(head: &[u8], start: usize) -> Result<(String, usize), String> {
    let limit = (start + MAX_COMPRESS_TYPE_LEN).min(head.len());
    let rel_nul = head[start..limit]
        .iter()
        .position(|&b| b == 0)
        .ok_or_else(|| "HDiffPatch header missing NUL terminator for compression type".to_string())?;
    let ctype = std::str::from_utf8(&head[start..start + rel_nul])
        .map_err(|_| "HDiffPatch compression type is not valid UTF-8".to_string())?
        .to_string();
    Ok((ctype, start + rel_nul + 1))
}

struct HashingWriter<'a, F: FnMut(u64)> {
    writer: BufWriter<File>,
    md5: md5::Context,
    written: u64,
    since_checkpoint: u64,
    ctl: &'a JobCtl,
    on_progress: &'a mut F,
}

impl<'a, F: FnMut(u64)> HashingWriter<'a, F> {
    fn new(file: File, ctl: &'a JobCtl, on_progress: &'a mut F) -> Self {
        Self {
            writer: BufWriter::with_capacity(OUT_BUF_SIZE, file),
            md5: md5::Context::new(),
            written: 0,
            since_checkpoint: 0,
            ctl,
            on_progress,
        }
    }

    fn write_chunk(&mut self, data: &[u8]) -> Result<(), String> {
        if data.is_empty() {
            return Ok(());
        }
        self.writer
            .write_all(data)
            .map_err(|e| format!("write patched output: {e}"))?;
        self.md5.consume(data);
        let n = data.len() as u64;
        self.written += n;
        self.since_checkpoint += n;
        (self.on_progress)(n);
        if self.since_checkpoint >= CHECKPOINT_INTERVAL {
            self.since_checkpoint = 0;
            self.ctl.checkpoint()?;
        }
        Ok(())
    }

    fn finish(mut self) -> Result<PatchResult, String> {
        self.writer
            .flush()
            .map_err(|e| format!("flush patched output: {e}"))?;
        let digest = self.md5.compute();
        Ok(PatchResult {
            bytes_written: self.written,
            md5_hex: format!("{digest:x}"),
        })
    }
}

/* ===========================
   HDIFF13 STREAMING DECODER
=========================== */

struct RleDecoder {
    mode: u8,
    rem: u64,
    val: u8,
    scratch: Vec<u8>,
}

impl RleDecoder {
    fn new() -> Self {
        Self {
            mode: 0,
            rem: 0,
            val: 0,
            scratch: vec![0u8; IO_CHUNK_SIZE],
        }
    }

    /// Apply RLE additive bytes over `buf` (`buf[i] = buf[i].wrapping_add(rle_byte)`).
    ///
    /// In `HDIFF13`, this stream runs continuously over the ENTIRE output `[0..new_size)`,
    /// covering both `newDataDiff` gaps and `oldData` cover segments.
    fn add_to_slice(
        &mut self,
        buf: &mut [u8],
        ctrl: &mut dyn Read,
        code: &mut dyn Read,
    ) -> Result<(), String> {
        let mut i = 0usize;
        while i < buf.len() {
            if self.rem == 0 {
                let (tag, len_minus_1) = unpack_uint_reader(ctrl, 2)?;
                self.mode = tag;
                self.rem = len_minus_1
                    .checked_add(1)
                    .ok_or_else(|| "HDiffPatch RLE run length overflow".to_string())?;
                match self.mode {
                    0 => self.val = 0,
                    1 => self.val = 0xFF,
                    2 => {
                        let mut v = [0u8; 1];
                        code.read_exact(&mut v)
                            .map_err(|e| format!("read RLE byte: {e}"))?;
                        self.val = v[0];
                    }
                    3 => {}
                    _ => return Err(format!("invalid RLE mode {}", self.mode)),
                }
            }
            let take = usize::try_from(self.rem)
                .unwrap_or(usize::MAX)
                .min(buf.len() - i);
            match self.mode {
                0 => {}
                1 | 2 => {
                    let v = self.val;
                    for b in &mut buf[i..i + take] {
                        *b = b.wrapping_add(v);
                    }
                }
                3 => {
                    if self.scratch.len() < take {
                        self.scratch.resize(take, 0);
                    }
                    code.read_exact(&mut self.scratch[..take])
                        .map_err(|e| format!("read RLE raw diff bytes: {e}"))?;
                    for (dst, &src) in buf[i..i + take].iter_mut().zip(&self.scratch[..take]) {
                        *dst = dst.wrapping_add(src);
                    }
                }
                _ => unreachable!(),
            }
            i += take;
            self.rem -= take as u64;
        }
        Ok(())
    }
}

#[allow(clippy::too_many_arguments)]
fn apply_hdiff13<F: FnMut(u64)>(
    patch_file: &File,
    patch_offset: u64,
    patch_len: u64,
    head_buf: &[u8],
    old_file: Option<&File>,
    old_file_len: u64,
    out_file: File,
    ctl: &JobCtl,
    on_progress: &mut F,
) -> Result<PatchResult, String> {
    let (ctype, mut pos) = parse_compress_type(head_buf, HDIFF13_MAGIC.len())?;
    let mut vals = [0u64; 11];
    for v in &mut vals {
        let (_, n) = unpack_uint_slice(head_buf, &mut pos, 0)?;
        *v = n;
    }
    let [
        new_size,
        old_size,
        cover_count,
        cover_buf_size,
        compress_cover_buf_size,
        rle_ctrl_size,
        compress_rle_ctrl_size,
        rle_code_size,
        compress_rle_code_size,
        new_diff_size,
        compress_new_diff_size,
    ] = vals;

    if old_size != old_file_len {
        return Err(format!(
            "HDiff13 original file size mismatch: expected {old_size}, got {old_file_len}"
        ));
    }

    let s1_len = if compress_cover_buf_size > 0 { compress_cover_buf_size } else { cover_buf_size };
    let s2_len = if compress_rle_ctrl_size > 0 { compress_rle_ctrl_size } else { rle_ctrl_size };
    let s3_len = if compress_rle_code_size > 0 { compress_rle_code_size } else { rle_code_size };
    let s4_len = if compress_new_diff_size > 0 { compress_new_diff_size } else { new_diff_size };

    let s1_off = patch_offset
        .checked_add(pos as u64)
        .ok_or_else(|| "HDiff13 stream offset overflow".to_string())?;
    let s2_off = s1_off.checked_add(s1_len).ok_or_else(|| "HDiff13 stream offset overflow".to_string())?;
    let s3_off = s2_off.checked_add(s2_len).ok_or_else(|| "HDiff13 stream offset overflow".to_string())?;
    let s4_off = s3_off.checked_add(s3_len).ok_or_else(|| "HDiff13 stream offset overflow".to_string())?;
    let total_end = s4_off.checked_add(s4_len).ok_or_else(|| "HDiff13 stream length overflow".to_string())?;
    if total_end > patch_offset + patch_len {
        return Err(format!(
            "HDiff13 payload truncated: header requires {} bytes, slice has {patch_len}",
            total_end - patch_offset
        ));
    }

    let mut cover_r = open_hdiff_stream(patch_file, s1_off, cover_buf_size, compress_cover_buf_size, &ctype)?;
    let mut rle_ctrl_r = open_hdiff_stream(patch_file, s2_off, rle_ctrl_size, compress_rle_ctrl_size, &ctype)?;
    let mut rle_code_r = open_hdiff_stream(patch_file, s3_off, rle_code_size, compress_rle_code_size, &ctype)?;
    let mut new_diff_r = open_hdiff_stream(patch_file, s4_off, new_diff_size, compress_new_diff_size, &ctype)?;

    let mut out = HashingWriter::new(out_file, ctl, on_progress);
    let mut rle = RleDecoder::new();
    let mut io_buf = vec![0u8; IO_CHUNK_SIZE];

    let mut last_old = 0u64;
    let mut last_new = 0u64;

    let stream_gap = |gap_len: u64,
                      new_diff_r: &mut dyn Read,
                      rle: &mut RleDecoder,
                      rle_ctrl_r: &mut dyn Read,
                      rle_code_r: &mut dyn Read,
                      io_buf: &mut [u8],
                      out: &mut HashingWriter<'_, F>|
     -> Result<(), String> {
        let mut rem = gap_len;
        while rem > 0 {
            let n = usize::try_from(rem).unwrap_or(usize::MAX).min(io_buf.len());
            new_diff_r
                .read_exact(&mut io_buf[..n])
                .map_err(|e| format!("read HDiff13 newDataDiff: {e}"))?;
            rle.add_to_slice(&mut io_buf[..n], rle_ctrl_r, rle_code_r)?;
            out.write_chunk(&io_buf[..n])?;
            rem -= n as u64;
        }
        Ok(())
    };

    for i in 0..cover_count {
        if (i & 0x0FFF) == 0 {
            ctl.checkpoint()?;
        }
        let (sign, old_delta) = unpack_uint_reader(cover_r.as_mut(), 1)?;
        let old_pos = if sign == 0 {
            last_old
                .checked_add(old_delta)
                .ok_or_else(|| "HDiff13 cover oldPos overflow".to_string())?
        } else {
            last_old
                .checked_sub(old_delta)
                .ok_or_else(|| "HDiff13 cover oldPos underflow".to_string())?
        };
        let (_, new_delta) = unpack_uint_reader(cover_r.as_mut(), 0)?;
        let new_pos = last_new
            .checked_add(new_delta)
            .ok_or_else(|| "HDiff13 cover newPos overflow".to_string())?;
        let (_, cover_len) = unpack_uint_reader(cover_r.as_mut(), 0)?;

        let cover_new_end = new_pos
            .checked_add(cover_len)
            .ok_or_else(|| "HDiff13 cover newEnd overflow".to_string())?;
        let cover_old_end = old_pos
            .checked_add(cover_len)
            .ok_or_else(|| "HDiff13 cover oldEnd overflow".to_string())?;
        if cover_new_end > new_size || cover_old_end > old_size {
            return Err("HDiff13 cover out of bounds".to_string());
        }

        if new_pos > last_new {
            stream_gap(
                new_pos - last_new,
                new_diff_r.as_mut(),
                &mut rle,
                rle_ctrl_r.as_mut(),
                rle_code_r.as_mut(),
                &mut io_buf,
                &mut out,
            )?;
        }

        if cover_len > 0 {
            let old = old_file.ok_or_else(|| {
                "HDiff13 cover references original file bytes, but no original file was provided".to_string()
            })?;
            let mut rem = cover_len;
            let mut cur_old = old_pos;
            while rem > 0 {
                let n = usize::try_from(rem).unwrap_or(usize::MAX).min(io_buf.len());
                read_exact_at(old, &mut io_buf[..n], cur_old)
                    .map_err(|e| format!("read original file at {cur_old}: {e}"))?;
                rle.add_to_slice(&mut io_buf[..n], rle_ctrl_r.as_mut(), rle_code_r.as_mut())?;
                out.write_chunk(&io_buf[..n])?;
                cur_old += n as u64;
                rem -= n as u64;
            }
        }

        last_old = cover_old_end;
        last_new = cover_new_end;
    }

    if last_new < new_size {
        stream_gap(
            new_size - last_new,
            new_diff_r.as_mut(),
            &mut rle,
            rle_ctrl_r.as_mut(),
            rle_code_r.as_mut(),
            &mut io_buf,
            &mut out,
        )?;
    }

    let result = out.finish()?;
    if result.bytes_written != new_size {
        return Err(format!(
            "HDiff13 output length mismatch: wrote {}, expected {new_size}",
            result.bytes_written
        ));
    }
    Ok(result)
}

/* ===========================
   HDIFFSF20 SINGLE-COMPRESSED DECODER
=========================== */

/// Alternating zero-run / raw-bytes RLE0 decoder used inside each `HDIFFSF20` step.
struct Rle0Decoder<'a> {
    code: &'a [u8],
    pos: usize,
    len0: u64,
    lenv: usize,
    need_decode0: bool,
}

impl<'a> Rle0Decoder<'a> {
    fn new(code: &'a [u8]) -> Self {
        Self {
            code,
            pos: 0,
            len0: 0,
            lenv: 0,
            need_decode0: true,
        }
    }

    fn add_to_slice(&mut self, buf: &mut [u8]) -> Result<(), String> {
        let mut i = 0usize;
        while i < buf.len() {
            if self.len0 > 0 {
                let skip = usize::try_from(self.len0)
                    .unwrap_or(usize::MAX)
                    .min(buf.len() - i);
                i += skip;
                self.len0 -= skip as u64;
                continue;
            }
            if self.lenv > 0 {
                let take = self.lenv.min(buf.len() - i);
                if self.pos + take > self.code.len() {
                    return Err("HDIFFSF20 rle0 code underflow".to_string());
                }
                for (dst, &src) in buf[i..i + take]
                    .iter_mut()
                    .zip(&self.code[self.pos..self.pos + take])
                {
                    *dst = dst.wrapping_add(src);
                }
                self.pos += take;
                self.lenv -= take;
                i += take;
                continue;
            }
            if self.need_decode0 {
                self.need_decode0 = false;
                let (_, len0) = unpack_uint_slice(self.code, &mut self.pos, 0)?;
                self.len0 = len0;
            } else {
                self.need_decode0 = true;
                let (_, lenv) = unpack_uint_slice(self.code, &mut self.pos, 0)?;
                let lenv_usize = usize::try_from(lenv)
                    .map_err(|_| "HDIFFSF20 rle0 length overflow".to_string())?;
                if lenv_usize > self.code.len().saturating_sub(self.pos) {
                    return Err("HDIFFSF20 rle0 raw run exceeds step buffer".to_string());
                }
                self.lenv = lenv_usize;
            }
        }
        Ok(())
    }
}

#[allow(clippy::too_many_arguments)]
fn apply_hdiffsf20<F: FnMut(u64)>(
    patch_file: &File,
    patch_offset: u64,
    patch_len: u64,
    head_buf: &[u8],
    old_file: Option<&File>,
    old_file_len: u64,
    out_file: File,
    ctl: &JobCtl,
    on_progress: &mut F,
) -> Result<PatchResult, String> {
    let (ctype, mut pos) = parse_compress_type(head_buf, HDIFFSF20_MAGIC.len())?;
    let mut vals = [0u64; 6];
    for v in &mut vals {
        let (_, n) = unpack_uint_slice(head_buf, &mut pos, 0)?;
        *v = n;
    }
    let [new_size, old_size, cover_count, step_mem_size, uncompressed_size, compressed_size] = vals;

    if old_size != old_file_len {
        return Err(format!(
            "HDIFFSF20 original file size mismatch: expected {old_size}, got {old_file_len}"
        ));
    }
    let step_mem = usize::try_from(step_mem_size)
        .ok()
        .filter(|&n| n <= MAX_SF20_STEP_MEM)
        .ok_or_else(|| format!("HDIFFSF20 stepMemSize too large: {step_mem_size}"))?;

    let payload_len = if compressed_size > 0 {
        compressed_size
    } else {
        uncompressed_size
    };
    let payload_off = patch_offset
        .checked_add(pos as u64)
        .ok_or_else(|| "HDIFFSF20 payload offset overflow".to_string())?;
    let payload_end = payload_off
        .checked_add(payload_len)
        .ok_or_else(|| "HDIFFSF20 payload length overflow".to_string())?;
    if payload_end > patch_offset + patch_len {
        return Err("HDIFFSF20 payload truncated".to_string());
    }

    let mut stream = open_hdiff_stream(
        patch_file,
        payload_off,
        uncompressed_size,
        compressed_size,
        &ctype,
    )?;

    let mut out = HashingWriter::new(out_file, ctl, on_progress);
    let mut step_buf = Vec::with_capacity(step_mem.min(512 * 1024));
    let mut io_buf = vec![0u8; IO_CHUNK_SIZE];

    let mut remaining_covers = cover_count;
    let mut last_old = 0u64;
    let mut last_new = 0u64;

    while remaining_covers > 0 {
        ctl.checkpoint()?;
        let (_, buf_cover_size) = unpack_uint_reader(stream.as_mut(), 0)?;
        let (_, buf_rle_size) = unpack_uint_reader(stream.as_mut(), 0)?;
        let c_len = usize::try_from(buf_cover_size)
            .map_err(|_| "HDIFFSF20 cover step overflow".to_string())?;
        if c_len == 0 {
            return Err("HDIFFSF20 empty cover step".to_string());
        }
        let r_len = usize::try_from(buf_rle_size)
            .map_err(|_| "HDIFFSF20 rle step overflow".to_string())?;
        let step_total = c_len
            .checked_add(r_len)
            .filter(|&t| t <= step_mem)
            .ok_or_else(|| "HDIFFSF20 step exceeds stepMemSize".to_string())?;
        step_buf.resize(step_total, 0);
        stream
            .read_exact(&mut step_buf)
            .map_err(|e| format!("read HDIFFSF20 step payload: {e}"))?;

        let (covers_slice, rle_slice) = step_buf.split_at(c_len);
        let mut c_pos = 0usize;
        let mut rle0 = Rle0Decoder::new(rle_slice);

        while c_pos < covers_slice.len() {
            if remaining_covers == 0 {
                return Err("HDIFFSF20 extra covers beyond coverCount".to_string());
            }
            let (sign, old_delta) = unpack_uint_slice(covers_slice, &mut c_pos, 1)?;
            let old_pos = if sign == 0 {
                last_old
                    .checked_add(old_delta)
                    .ok_or_else(|| "HDIFFSF20 cover oldPos overflow".to_string())?
            } else {
                last_old
                    .checked_sub(old_delta)
                    .ok_or_else(|| "HDIFFSF20 cover oldPos underflow".to_string())?
            };
            let (_, new_delta) = unpack_uint_slice(covers_slice, &mut c_pos, 0)?;
            let new_pos = last_new
                .checked_add(new_delta)
                .ok_or_else(|| "HDIFFSF20 cover newPos overflow".to_string())?;
            let (_, cover_len) = unpack_uint_slice(covers_slice, &mut c_pos, 0)?;

            let cover_new_end = new_pos
                .checked_add(cover_len)
                .ok_or_else(|| "HDIFFSF20 cover newEnd overflow".to_string())?;
            let cover_old_end = old_pos
                .checked_add(cover_len)
                .ok_or_else(|| "HDIFFSF20 cover oldEnd overflow".to_string())?;
            if cover_new_end > new_size || cover_old_end > old_size {
                return Err("HDIFFSF20 cover out of bounds".to_string());
            }

            if new_pos > last_new {
                let mut rem = new_pos - last_new;
                while rem > 0 {
                    let n = usize::try_from(rem).unwrap_or(usize::MAX).min(io_buf.len());
                    stream
                        .read_exact(&mut io_buf[..n])
                        .map_err(|e| format!("read HDIFFSF20 gap data: {e}"))?;
                    out.write_chunk(&io_buf[..n])?;
                    rem -= n as u64;
                }
            }

            remaining_covers -= 1;
            if cover_len > 0 {
                let old = old_file.ok_or_else(|| {
                    "HDIFFSF20 cover references original file bytes, but no original file was provided".to_string()
                })?;
                let mut rem = cover_len;
                let mut cur_old = old_pos;
                while rem > 0 {
                    let n = usize::try_from(rem).unwrap_or(usize::MAX).min(io_buf.len());
                    read_exact_at(old, &mut io_buf[..n], cur_old)
                        .map_err(|e| format!("read original file at {cur_old}: {e}"))?;
                    rle0.add_to_slice(&mut io_buf[..n])?;
                    out.write_chunk(&io_buf[..n])?;
                    cur_old += n as u64;
                    rem -= n as u64;
                }
            } else if remaining_covers != 0 {
                return Err("HDIFFSF20 zero-length cover before final cover".to_string());
            }

            last_old = cover_old_end;
            last_new = cover_new_end;
        }
    }

    let result = out.finish()?;
    if result.bytes_written != new_size {
        return Err(format!(
            "HDIFFSF20 output length mismatch: wrote {}, expected {new_size}",
            result.bytes_written
        ));
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::game_updater::md5_hex;
    use std::fs;
    use std::path::PathBuf;

    fn pack_uint_with_tag(out: &mut Vec<u8>, val: u64, tag: u8, tag_bits: u8) {
        let shift = 7 - tag_bits;
        let max_first = (1u64 << shift) - 1;
        let tag_shifted = if tag_bits == 0 { 0 } else { tag << (8 - tag_bits) };
        if val <= max_first {
            out.push(tag_shifted | (val as u8));
            return;
        }
        let mut parts = Vec::new();
        let mut rem = val;
        while rem > max_first {
            parts.push((rem & 0x7F) as u8);
            rem >>= 7;
        }
        out.push(tag_shifted | (1u8 << shift) | (rem as u8));
        for (idx, &p) in parts.iter().rev().enumerate() {
            let cont = if idx + 1 < parts.len() { 0x80 } else { 0 };
            out.push(cont | p);
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn build_hdiff13_patch(
        old_size: u64,
        new_size: u64,
        covers: &[(u64, u64, u64)], // (old_pos, new_pos, len)
        rle_ctrl: &[u8],
        rle_code: &[u8],
        new_diff: &[u8],
        compress: &str,
    ) -> Vec<u8> {
        let mut cover_buf = Vec::new();
        let mut last_old = 0u64;
        let mut last_new = 0u64;
        for &(op, np, len) in covers {
            if op >= last_old {
                pack_uint_with_tag(&mut cover_buf, op - last_old, 0, 1);
            } else {
                pack_uint_with_tag(&mut cover_buf, last_old - op, 1, 1);
            }
            pack_uint_with_tag(&mut cover_buf, np - last_new, 0, 0);
            pack_uint_with_tag(&mut cover_buf, len, 0, 0);
            last_old = op + len;
            last_new = np + len;
        }

        let encode = |raw: &[u8]| -> (Vec<u8>, u64) {
            if compress.is_empty() || raw.is_empty() {
                (raw.to_vec(), 0)
            } else if compress == "zstd" {
                let c = zstd::stream::encode_all(raw, 3).unwrap();
                let clen = c.len() as u64;
                (c, clen)
            } else if compress == "zlib" {
                use flate2::write::DeflateEncoder;
                use flate2::Compression;
                let mut enc = DeflateEncoder::new(Vec::new(), Compression::default());
                enc.write_all(raw).unwrap();
                let c = enc.finish().unwrap();
                let clen = c.len() as u64;
                (c, clen)
            } else {
                panic!("unsupported test compress {compress}");
            }
        };

        let (s1, c1) = encode(&cover_buf);
        let (s2, c2) = encode(rle_ctrl);
        let (s3, c3) = encode(rle_code);
        let (s4, c4) = encode(new_diff);

        let mut blob = Vec::new();
        blob.extend_from_slice(b"HDIFF13&");
        blob.extend_from_slice(compress.as_bytes());
        blob.push(0);
        for v in [
            new_size,
            old_size,
            covers.len() as u64,
            cover_buf.len() as u64,
            c1,
            rle_ctrl.len() as u64,
            c2,
            rle_code.len() as u64,
            c3,
            new_diff.len() as u64,
            c4,
        ] {
            pack_uint_with_tag(&mut blob, v, 0, 0);
        }
        blob.extend_from_slice(&s1);
        blob.extend_from_slice(&s2);
        blob.extend_from_slice(&s3);
        blob.extend_from_slice(&s4);
        blob
    }

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("halcyon_hpatch_{name}_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn hdiff13_raw_zstd_zlib_covers_gaps_and_rle_all_modes() {
        let dir = temp_dir("modes");
        // Original: 30 bytes
        let old: Vec<u8> = (0u8..30).collect();
        // Construct output of length 34:
        // [0..4):   gap from new_diff [10,20,30,40] + rle mode 2 (+5) => [15,25,35,45]
        // [4..14):  cover1 from old[10..20] + rle mode 0 (+0 for 5 bytes) + mode 1 (+255 for 5 bytes)
        // [14..24): cover2 from old[2..12] (negative oldPos delta!) + rle mode 3 (raw diff [1..=10])
        // [24..34): trailing gap from new_diff [100..110] + rle mode 0 (+0)
        let mut expected = Vec::new();
        for b in [10u8, 20, 30, 40] {
            expected.push(b.wrapping_add(5));
        }
        for &b in &old[10..15] {
            expected.push(b);
        }
        for &b in &old[15..20] {
            expected.push(b.wrapping_add(0xFF));
        }
        for (idx, &b) in old[2..12].iter().enumerate() {
            expected.push(b.wrapping_add((idx + 1) as u8));
        }
        expected.extend_from_slice(&[100, 101, 102, 103, 104, 105, 106, 107, 108, 109]);
        assert_eq!(expected.len(), 34);

        let mut rle_ctrl = Vec::new();
        let mut rle_code = Vec::new();
        // 4 bytes mode 2 (+5)
        pack_uint_with_tag(&mut rle_ctrl, 4 - 1, 2, 2);
        rle_code.push(5);
        // 5 bytes mode 0
        pack_uint_with_tag(&mut rle_ctrl, 5 - 1, 0, 2);
        // 5 bytes mode 1 (+255)
        pack_uint_with_tag(&mut rle_ctrl, 5 - 1, 1, 2);
        // 10 bytes mode 3 (raw 1..=10)
        pack_uint_with_tag(&mut rle_ctrl, 10 - 1, 3, 2);
        rle_code.extend(1u8..=10u8);
        // 10 bytes mode 0
        pack_uint_with_tag(&mut rle_ctrl, 10 - 1, 0, 2);

        let new_diff = vec![10, 20, 30, 40, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109];
        let covers = vec![(10, 4, 10), (2, 14, 10)];

        let old_path = dir.join("old.bin");
        fs::write(&old_path, &old).unwrap();

        for compress in ["", "zstd", "zlib"] {
            let patch = build_hdiff13_patch(
                old.len() as u64,
                expected.len() as u64,
                &covers,
                &rle_ctrl,
                &rle_code,
                &new_diff,
                compress,
            );
            // Embed patch inside a larger packed ldiff blob at a non-zero offset.
            let mut packed = vec![0xDEu8; 77];
            let patch_off = packed.len() as u64;
            packed.extend_from_slice(&patch);
            packed.extend_from_slice(&[0xADu8; 33]);

            let ldiff_path = dir.join(format!("pack_{compress}.ldiff"));
            fs::write(&ldiff_path, &packed).unwrap();
            let out_path = dir.join(format!("out_{compress}.bin"));

            let pf = File::open(&ldiff_path).unwrap();
            assert!(starts_with_hdiff_magic(&pf, patch_off, patch.len() as u64).unwrap());
            assert!(!starts_with_hdiff_magic(&pf, 0, 77).unwrap());

            let of = File::open(&old_path).unwrap();
            let out_f = File::create(&out_path).unwrap();
            let ctl = JobCtl::standalone("Test", "update", 2);
            let mut progressed = 0u64;
            let res = apply_patch_slice(
                &pf,
                patch_off,
                patch.len() as u64,
                Some(&of),
                out_f,
                &ctl,
                |n| progressed += n,
            )
            .unwrap_or_else(|e| panic!("compress={compress:?} failed: {e}"));

            assert_eq!(res.bytes_written, expected.len() as u64);
            assert_eq!(progressed, expected.len() as u64);
            assert_eq!(res.md5_hex, md5_hex(&expected));
            assert_eq!(fs::read(&out_path).unwrap(), expected);
        }

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn hdiff13_empty_original_copy_over_edge_case() {
        // Mirrors HSR / ZZZ CopyOver assets packed as HDIFF13&zstd against a 0-byte original.
        let dir = temp_dir("empty_old");
        let target: Vec<u8> = (0..150_000u32).map(|i| ((i * 17) & 0xFF) as u8).collect();
        let mut rle_ctrl = Vec::new();
        pack_uint_with_tag(&mut rle_ctrl, (target.len() as u64) - 1, 0, 2);

        let patch = build_hdiff13_patch(0, target.len() as u64, &[], &rle_ctrl, &[], &target, "zstd");
        let ldiff_path = dir.join("copyover.ldiff");
        fs::write(&ldiff_path, &patch).unwrap();
        let out_path = dir.join("new.blk");

        let pf = File::open(&ldiff_path).unwrap();
        let out_f = File::create(&out_path).unwrap();
        let ctl = JobCtl::standalone("StarRail", "update", 2);
        let res = apply_patch_slice(&pf, 0, patch.len() as u64, None, out_f, &ctl, |_| {}).unwrap();
        assert_eq!(res.bytes_written, target.len() as u64);
        assert_eq!(res.md5_hex, md5_hex(&target));
        assert_eq!(fs::read(&out_path).unwrap(), target);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn hdiffsf20_raw_and_zstd_patching() {
        let dir = temp_dir("sf20");
        let old = b"Hello, world from 7.2.0!".to_vec();
        // New: "XX" + old[0..7] ("Hello, ") + "HDIFF" + old[18..23] ("7.2.0" -> "7.3.0") + "!"
        let expected = b"XXHello, HDIFF7.3.0!".to_vec();
        let old_path = dir.join("old.bin");
        fs::write(&old_path, &old).unwrap();

        // Build one step:
        // Cover 1: old[0..7] -> new[2..9], rle0 = 7 zeros
        // Cover 2: old[18..23] -> new[14..19], rle0 = 2 zeros, 1 raw (+1), 2 zeros
        // Cover 3: zero-length trailing cover at new[20..20] to emit final gap "!"
        let mut covers_buf = Vec::new();
        // Cover 1
        pack_uint_with_tag(&mut covers_buf, 0, 0, 1);
        pack_uint_with_tag(&mut covers_buf, 2, 0, 0);
        pack_uint_with_tag(&mut covers_buf, 7, 0, 0);
        // Cover 2: last_old=7 -> old_pos=18 (+11), last_new=9 -> new_pos=14 (+5), len=5
        pack_uint_with_tag(&mut covers_buf, 11, 0, 1);
        pack_uint_with_tag(&mut covers_buf, 5, 0, 0);
        pack_uint_with_tag(&mut covers_buf, 5, 0, 0);
        // Cover 3: len=0 at new_pos=20 (last_new=19 -> +1), old_pos=23 (+0)
        pack_uint_with_tag(&mut covers_buf, 0, 0, 1);
        pack_uint_with_tag(&mut covers_buf, 1, 0, 0);
        pack_uint_with_tag(&mut covers_buf, 0, 0, 0);

        let mut rle0_buf = Vec::new();
        // 7 + 2 = 9 zeros, then 1 raw (+1), then 2 zeros
        pack_uint_with_tag(&mut rle0_buf, 9, 0, 0);
        pack_uint_with_tag(&mut rle0_buf, 1, 0, 0);
        rle0_buf.push(1);
        pack_uint_with_tag(&mut rle0_buf, 2, 0, 0);

        let mut payload = Vec::new();
        pack_uint_with_tag(&mut payload, covers_buf.len() as u64, 0, 0);
        pack_uint_with_tag(&mut payload, rle0_buf.len() as u64, 0, 0);
        payload.extend_from_slice(&covers_buf);
        payload.extend_from_slice(&rle0_buf);
        payload.extend_from_slice(b"XX");
        payload.extend_from_slice(b"HDIFF");
        payload.extend_from_slice(b"!");

        for compress in ["", "zstd"] {
            let (body, cmp_len) = if compress == "zstd" {
                let c = zstd::stream::encode_all(&payload[..], 3).unwrap();
                let l = c.len() as u64;
                (c, l)
            } else {
                (payload.clone(), 0)
            };
            let mut patch = Vec::new();
            patch.extend_from_slice(b"HDIFFSF20&");
            patch.extend_from_slice(compress.as_bytes());
            patch.push(0);
            for v in [
                expected.len() as u64,
                old.len() as u64,
                3,
                4096,
                payload.len() as u64,
                cmp_len,
            ] {
                pack_uint_with_tag(&mut patch, v, 0, 0);
            }
            patch.extend_from_slice(&body);

            let p_path = dir.join(format!("sf20_{compress}.ldiff"));
            let out_path = dir.join(format!("sf20_{compress}.out"));
            fs::write(&p_path, &patch).unwrap();

            let pf = File::open(&p_path).unwrap();
            let of = File::open(&old_path).unwrap();
            let out_f = File::create(&out_path).unwrap();
            let ctl = JobCtl::standalone("Test", "update", 2);
            let res = apply_patch_slice(&pf, 0, patch.len() as u64, Some(&of), out_f, &ctl, |_| {})
                .unwrap();
            assert_eq!(res.md5_hex, md5_hex(&expected));
            assert_eq!(fs::read(&out_path).unwrap(), expected);
        }

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_corrupted_and_truncated_diffs() {
        let dir = temp_dir("corrupt");
        let old_path = dir.join("old.bin");
        fs::write(&old_path, b"12345678").unwrap();
        let ctl = JobCtl::standalone("Test", "update", 2);

        // 1) Wrong magic
        let bad1 = dir.join("bad1.ldiff");
        fs::write(&bad1, b"NOTHDIFF1234567890").unwrap();
        let err = apply_patch_slice(
            &File::open(&bad1).unwrap(),
            0,
            18,
            Some(&File::open(&old_path).unwrap()),
            File::create(dir.join("o1.bin")).unwrap(),
            &ctl,
            |_| {},
        )
        .unwrap_err();
        assert!(err.contains("Unsupported HDiffPatch magic"), "{err}");

        // 2) Original file size mismatch
        let mut rle = Vec::new();
        pack_uint_with_tag(&mut rle, 3, 0, 2);
        let patch = build_hdiff13_patch(999, 4, &[], &rle, &[], b"abcd", "");
        let bad2 = dir.join("bad2.ldiff");
        fs::write(&bad2, &patch).unwrap();
        let err = apply_patch_slice(
            &File::open(&bad2).unwrap(),
            0,
            patch.len() as u64,
            Some(&File::open(&old_path).unwrap()),
            File::create(dir.join("o2.bin")).unwrap(),
            &ctl,
            |_| {},
        )
        .unwrap_err();
        assert!(err.contains("size mismatch"), "{err}");

        // 3) Truncated zstd payload
        let valid_zstd = build_hdiff13_patch(8, 4, &[], &rle, &[], b"abcd", "zstd");
        let bad3 = dir.join("bad3.ldiff");
        fs::write(&bad3, &valid_zstd[..valid_zstd.len() - 4]).unwrap();
        let err = apply_patch_slice(
            &File::open(&bad3).unwrap(),
            0,
            (valid_zstd.len() - 4) as u64,
            Some(&File::open(&old_path).unwrap()),
            File::create(dir.join("o3.bin")).unwrap(),
            &ctl,
            |_| {},
        )
        .unwrap_err();
        assert!(err.contains("truncated") || err.contains("read"), "{err}");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_overlong_varint_empty_sf20_step_and_imprecise_magic() {
        // 1) Overlong varint (0x80 * 11) must be rejected by both slice and reader decoders.
        let overlong = [0x80u8; 11];
        let mut pos = 0usize;
        let err_slice = unpack_uint_slice(&overlong, &mut pos, 0)
            .expect_err("overlong varint must be rejected in slice decoder");
        assert!(err_slice.contains("too long"), "{err_slice}");

        let mut cursor = std::io::Cursor::new(&overlong[..]);
        let err_reader = unpack_uint_reader(&mut cursor, 0)
            .expect_err("overlong varint must be rejected in reader decoder");
        assert!(err_reader.contains("too long"), "{err_reader}");

        // 2) starts_with_hdiff_magic must match exact HDIFF13& / HDIFFSF20&, not bare HDIFF.
        let dir = temp_dir("magic_and_sf20");
        let fake_magic = dir.join("fake.bin");
        fs::write(&fake_magic, b"HDIFF99&payload").unwrap();
        assert!(!starts_with_hdiff_magic(&File::open(&fake_magic).unwrap(), 0, 15).unwrap());

        let h13_magic = dir.join("h13.bin");
        fs::write(&h13_magic, b"HDIFF13&\0").unwrap();
        assert!(starts_with_hdiff_magic(&File::open(&h13_magic).unwrap(), 0, 9).unwrap());

        let sf20_magic = dir.join("sf20.bin");
        fs::write(&sf20_magic, b"HDIFFSF20&\0").unwrap();
        assert!(starts_with_hdiff_magic(&File::open(&sf20_magic).unwrap(), 0, 11).unwrap());

        // 3) HDIFFSF20 with cover_count = 1 and an empty cover step (c_len = 0, r_len = 0) must error.
        let mut sf20 = Vec::new();
        sf20.extend_from_slice(HDIFFSF20_MAGIC);
        sf20.push(0); // uncompressed
        let payload = [0u8, 0u8]; // buf_cover_size = 0, buf_rle_size = 0
        for &v in &[1u64, 0, 1, 64, payload.len() as u64, 0] {
            pack_uint_with_tag(&mut sf20, v, 0, 0);
        }
        sf20.extend_from_slice(&payload);
        let sf20_path = dir.join("empty_step.ldiff");
        fs::write(&sf20_path, &sf20).unwrap();
        let ctl = JobCtl::standalone("Test", "update", 2);
        let err_sf20 = apply_patch_slice(
            &File::open(&sf20_path).unwrap(),
            0,
            sf20.len() as u64,
            None,
            File::create(dir.join("out.bin")).unwrap(),
            &ctl,
            |_| {},
        )
        .expect_err("empty SF20 cover step must be rejected");
        assert!(err_sf20.contains("HDIFFSF20 empty cover step"), "{err_sf20}");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn parses_real_live_hoyo_hdiff13_header_bytes() {
        // Real 64-byte slice captured from live GI 7.2.0 -> 7.3.0 ldiff
        // (blocks/05/33385477.blk: new_size=1628666, old_size=1588259, patch_len=1628231).
        let gi_head: &[u8] =
            b"HDIFF13&\x00\xe3\xb3z\xe0\xf8#\x06\x18\x00V\x00\x82q\x00\xe3\xacM\x00\x00\x00\x82R\n\x0b\x81$\x11\x12\x82?\x02\x03,\x04\x05\x0c\x7fD\x82\x97q@\x0b\xe1\x0f $\xcf!\r\xc1\x03\x80\x01\xc1";
        let (ctype, mut pos) = parse_compress_type(gi_head, HDIFF13_MAGIC.len()).unwrap();
        assert_eq!(ctype, "");
        let mut vals = [0u64; 11];
        for v in &mut vals {
            vals_set(v, unpack_uint_slice(gi_head, &mut pos, 0).unwrap().1);
        }
        assert_eq!(vals[0], 1_628_666); // new_size
        assert_eq!(vals[1], 1_588_259); // old_size
        let total = (pos as u64)
            + if vals[4] > 0 { vals[4] } else { vals[3] }
            + if vals[6] > 0 { vals[6] } else { vals[5] }
            + if vals[8] > 0 { vals[8] } else { vals[7] }
            + if vals[10] > 0 { vals[10] } else { vals[9] };
        assert_eq!(total, 1_628_231);

        // Real 64-byte slice captured from live HSR 4.6.0 -> 4.7.0 ldiff
        // (new_size=6997976, old_size=7000113, patch_len=153888, ctype="zstd").
        let hsr_head: &[u8] =
            b"HDIFF13&zstd\x00\x83\xab\x8fX\x83\xab\xa01\x86k\x9b\x18\x97X\x96/\x8f]\xaa\x14\xa8w\x88\xfe)\x88\xe1K(\xb5/\xfd`\x98\x0cu^\x00\xca\xd1\xac-U@\xd4!\xa5\x03)r\x16";
        let (ctype2, mut pos2) = parse_compress_type(hsr_head, HDIFF13_MAGIC.len()).unwrap();
        assert_eq!(ctype2, "zstd");
        let mut vals2 = [0u64; 11];
        for v in &mut vals2 {
            vals_set(v, unpack_uint_slice(hsr_head, &mut pos2, 0).unwrap().1);
        }
        assert_eq!(vals2[0], 6_997_976);
        assert_eq!(vals2[1], 7_000_113);
        let total2 = (pos2 as u64)
            + if vals2[4] > 0 { vals2[4] } else { vals2[3] }
            + if vals2[6] > 0 { vals2[6] } else { vals2[5] }
            + if vals2[8] > 0 { vals2[8] } else { vals2[7] }
            + if vals2[10] > 0 { vals2[10] } else { vals2[9] };
        assert_eq!(total2, 153_888);
    }

    fn vals_set(dst: &mut u64, v: u64) {
        *dst = v;
    }
}
