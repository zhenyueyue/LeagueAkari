/** True when a pick-rate fraction is real and worth showing (not 0.00% filler). */
export function hasVisiblePickRate(pickRate: number | null | undefined) {
  return typeof pickRate === 'number' && Number.isFinite(pickRate) && pickRate > 0
}

/** Rows with neither sample games nor a pick rate (and usually no WR) are UI noise. */
export function hasUsefulPickStats(row: {
  play?: number | null
  pick_rate?: number | null
  win?: number | null
}) {
  if ((row.play ?? 0) > 0) return true
  if (hasVisiblePickRate(row.pick_rate)) return true
  if ((row.win ?? 0) > 0) return true
  return false
}

export function formatPickRatePercent(pickRate: number) {
  return `${(pickRate * 100).toFixed(2)}%`
}
