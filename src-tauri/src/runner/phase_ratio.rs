pub fn scale_phase_ratio(done: u64, total: u64, start: u8, end: u8) -> u8 {
    if total == 0 || end <= start {
        return start.min(100);
    }
    let span = end - start;
    let clamped = done.min(total);
    let offset = if total <= u64::from(u8::MAX) {
        // clamped <= total <= 255 and span <= 255, so product <= 65_025 <= u16::MAX
        // and quotient <= span <= 255; avoids 128-bit division for small totals and CBMC.
        ((clamped as u16 * u16::from(span)) / (total as u16)) as u8
    } else {
        let span128 = u128::from(span);
        ((u128::from(clamped) * span128) / u128::from(total)).min(span128) as u8
    };
    start.saturating_add(offset.min(span)).min(end).min(100)
}
