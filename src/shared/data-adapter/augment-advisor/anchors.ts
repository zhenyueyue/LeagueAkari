/** Max drift (fraction of the capture band width) that is treated as OCR noise, not a card move. */
export const ANCHOR_STABLE_THRESHOLD = 0.03

/**
 * OCR reports each card column's x as the center of the recognized text, which wobbles a few pixels
 * from frame to frame (stray symbols, partial glyph detection, hover glow). Snap every new anchor to
 * the previously published one when it is within `threshold`, so the overlay plaque stays put
 * instead of twitching. Each previous anchor is used at most once.
 */
export function snapAnchorsToPrevious(
  anchors: ReadonlyArray<number | null>,
  previous: readonly number[],
  threshold = ANCHOR_STABLE_THRESHOLD
): Array<number | null> {
  const used = new Set<number>()
  return anchors.map((anchor) => {
    if (anchor === null || !Number.isFinite(anchor)) return anchor
    let bestIndex = -1
    let bestDist = Number.POSITIVE_INFINITY
    previous.forEach((prev, index) => {
      if (used.has(index)) return
      const dist = Math.abs(prev - anchor)
      if (dist <= threshold && dist < bestDist) {
        bestDist = dist
        bestIndex = index
      }
    })
    if (bestIndex === -1) return anchor
    used.add(bestIndex)
    return previous[bestIndex]
  })
}
