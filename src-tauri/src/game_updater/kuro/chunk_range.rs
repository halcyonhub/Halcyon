/// Pure error kind for inclusive chunk range validation.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ChunkRangeError {
    StartAfterEnd,
    ExceedsFileSize,
}

/// Allocation-free byte length check for an inclusive chunk range, rejecting inverted,
/// overflowing or out-of-file ranges.
pub fn chunk_len_checked(start: u64, end: u64, file_size: u64) -> Result<u64, ChunkRangeError> {
    if start > end {
        return Err(ChunkRangeError::StartAfterEnd);
    }
    let end_excl = end
        .checked_add(1)
        .filter(|&e| e <= file_size)
        .ok_or(ChunkRangeError::ExceedsFileSize)?;
    Ok(end_excl - start)
}
