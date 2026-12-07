/**
 * Parsers for Hexdata's browser JSON at `/data/hero-augment-items/{id}.json`
 * (schema `hexdata-hero-augment-items-v2`). The SPA loads this after a `hexpage`
 * cookie from the public homepage; bulk `/data/heroes/*.json` stays login-walled.
 */

export interface HexdataHeroAugmentItemsPayload {
  schemaVersion: string
  heroId: string
  sourceSnapshotId?: string
  augments?: HexdataHeroAugmentEntry[]
  overallItems?: HexdataItemAdaptation[]
  heroGames?: number
  heroWins?: number
  itemStats?: HexdataItemStat[]
  terminalItemTrios?: HexdataTerminalTrio[]
}

export interface HexdataHeroAugmentEntry {
  augmentId: string | number
  games: number
  wins: number
  items?: Array<{
    itemId: string | number
    games: number
    wins: number
    averageIndex?: number
  }>
  adaptations?: HexdataItemAdaptation[]
}

export interface HexdataItemAdaptation {
  itemId: string | number
  adaptation: number
  standardError?: number
  coverage?: number
  confidence?: string
}

export interface HexdataItemStat {
  itemId: string | number
  games: number
  wins: number
}

export interface HexdataTerminalTrio {
  itemIds: Array<string | number>
  games: number
  wins: number
}

/** Boot item ids used by the Hexdata SPA (`Yd` in the public bundle). */
export const HEXDATA_BOOT_ITEM_IDS = new Set([
  1001, 1111, 2422, 3005, 3006, 3008, 3009, 3010, 3013, 3020, 3047, 3111, 3117, 3158, 3168, 3170,
  3171, 3173, 3174, 3175, 3176, 223005, 223006, 223008, 223009, 223020, 223047, 223111, 223158,
  771001, 773006, 773009, 773020, 773047, 773111, 773117, 773158
])

export type HexdataRecommendationLabel = '强推' | '可选' | '观察' | '谨慎' | '避坑'

export interface HexdataDerivedAugment {
  augmentId: number
  games: number
  wins: number
  winRate: number
  pickRate: number
  deltaWinRate: number
  /**
   * Official HexScore when a source row includes it. The hero-augment-items dump does not;
   * do not invent one. Overlay scoring uses winRate / delta instead.
   */
  hexScore: number | null
  recommendationLabel: HexdataRecommendationLabel
  sampleTier: '高' | '中' | '低'
  rank: number
}

export interface HexdataDerivedItem {
  itemId: number
  games: number
  wins: number
  winRate: number
  deltaWinRate: number | null
  averageIndex: number | null
  adaptation: number | null
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function asId(value: unknown): number | null {
  const parsed = asNumber(value)
  return parsed !== null && Number.isInteger(parsed) && parsed > 0 ? parsed : null
}

/**
 * HexScore approximation from Hexdata's public description:
 * 60 is neutral, a 0.35pp dead zone is removed before a log scale, low samples shrink toward
 * 60, and anything under 250 games is capped at 84.9. Slot-stage HexScore from
 * `/data/heroes/{id}.json` is login-walled; this matches overall 优先拿 ordering.
 */
/** Hexdata SPA: below this many games the row is 低样本 (reference only). */
export const HEXDATA_MINIMUM_GAMES = 250
/** Hexdata SPA: at/above this many games the row is 高样本. */
export const HEXDATA_HIGH_GAMES = 1000

export function approximateHexScore(
  winRate: number,
  baselineWinRate: number,
  games: number
): number {
  const delta = winRate - baselineWinRate
  const dead = 0.0035
  const adjusted = Math.sign(delta) * Math.max(0, Math.abs(delta) - dead)
  const magnitude = Math.log1p(Math.abs(adjusted) * 100)
  const raw = 60 + Math.sign(adjusted) * (magnitude / Math.log1p(15)) * 40
  const weight = Math.min(1, Math.log1p(Math.max(0, games)) / Math.log1p(250_000))
  let score = 60 + (raw - 60) * weight
  if (games < HEXDATA_MINIMUM_GAMES) score = Math.min(score, 84.9)
  return Math.max(0, Math.min(100, Number(score.toFixed(1))))
}

export function hexdataSampleTier(
  games: number,
  thresholds: { minimumGames: number; highGames: number } = {
    minimumGames: HEXDATA_MINIMUM_GAMES,
    highGames: HEXDATA_HIGH_GAMES
  }
): '高' | '中' | '低' {
  if (games >= thresholds.highGames) return '高'
  if (games >= thresholds.minimumGames) return '中'
  return '低'
}

/** True when Hexdata would mark the row 低样本 (<250 games). Null/unknown games are not demoted. */
export function isHexdataLowSample(games: number | null | undefined): boolean {
  return typeof games === 'number' && Number.isFinite(games) && games < HEXDATA_MINIMUM_GAMES
}

/**
 * Hero 强化符文 table order: keep 低样本 from topping the list, then HexScore descending
 * (fallback winRate). Does not invent a score — only orders rows that already have one.
 */
export function compareHexdataAugmentRows(
  left: { hexScore?: number | null; winRate?: number | null; games?: number | null },
  right: { hexScore?: number | null; winRate?: number | null; games?: number | null }
): number {
  const leftLow = isHexdataLowSample(left.games)
  const rightLow = isHexdataLowSample(right.games)
  if (leftLow !== rightLow) return leftLow ? 1 : -1
  const leftScore = left.hexScore ?? left.winRate ?? -1
  const rightScore = right.hexScore ?? right.winRate ?? -1
  if (rightScore !== leftScore) return rightScore - leftScore
  return (right.games ?? -1) - (left.games ?? -1)
}

/** Same label rules the SPA uses for 优先拿 / 谨慎拿 rows. */
export function hexdataRecommendationLabel(
  deltaWinRate: number,
  sampleTier: '高' | '中' | '低'
): HexdataRecommendationLabel {
  if (deltaWinRate < -0.04 && sampleTier !== '低') return '避坑'
  if (deltaWinRate < 0) return '谨慎'
  if (deltaWinRate >= 0.04 && sampleTier === '高') return '强推'
  if (deltaWinRate >= 0.02 && sampleTier !== '低') return '可选'
  return '观察'
}

export function parseHexdataHeroAugmentItems(
  payload: unknown
): {
  championId: number
  heroGames: number
  heroWins: number
  baselineWinRate: number
  augments: HexdataDerivedAugment[]
  overallItems: HexdataDerivedItem[]
  itemStats: HexdataDerivedItem[]
  terminalItemTrios: Array<{ itemIds: number[]; games: number; wins: number; winRate: number }>
  featuredItemIds: number[]
  bootItems: HexdataDerivedItem[]
} | null {
  const record = asRecord(payload)
  if (!record) return null
  const schema = typeof record.schemaVersion === 'string' ? record.schemaVersion : ''
  if (schema !== 'hexdata-hero-augment-items-v2') return null
  const championId = asId(record.heroId)
  const heroGames = asNumber(record.heroGames)
  const heroWins = asNumber(record.heroWins)
  if (championId === null || heroGames === null || heroWins === null || heroGames <= 0) return null
  const baselineWinRate = heroWins / heroGames

  const augmentsRaw = Array.isArray(record.augments) ? record.augments : []
  const augments: HexdataDerivedAugment[] = augmentsRaw.flatMap((entry) => {
    const row = asRecord(entry)
    if (!row) return []
    const augmentId = asId(row.augmentId)
    const games = asNumber(row.games)
    const wins = asNumber(row.wins)
    if (augmentId === null || games === null || wins === null || games <= 0) return []
    const winRate = wins / games
    const deltaWinRate = winRate - baselineWinRate
    const sampleTier = hexdataSampleTier(games)
    return [
      {
        augmentId,
        games,
        wins,
        winRate,
        pickRate: games / heroGames,
        deltaWinRate,
        hexScore: null,
        recommendationLabel: hexdataRecommendationLabel(deltaWinRate, sampleTier),
        sampleTier,
        rank: 0
      }
    ]
  })

  augments.sort(
    (left, right) =>
      (right.hexScore ?? -1) - (left.hexScore ?? -1) ||
      right.deltaWinRate - left.deltaWinRate ||
      right.games - left.games
  )
  augments.forEach((row, index) => {
    row.rank = index + 1
  })

  const adaptationByItem = new Map<number, number>()
  for (const entry of Array.isArray(record.overallItems) ? record.overallItems : []) {
    const row = asRecord(entry)
    if (!row) continue
    const itemId = asId(row.itemId)
    const adaptation = asNumber(row.adaptation)
    if (itemId !== null && adaptation !== null) adaptationByItem.set(itemId, adaptation)
  }

  const itemStats: HexdataDerivedItem[] = (
    Array.isArray(record.itemStats) ? record.itemStats : []
  ).flatMap((entry) => {
    const row = asRecord(entry)
    if (!row) return []
    const itemId = asId(row.itemId)
    const games = asNumber(row.games)
    const wins = asNumber(row.wins)
    if (itemId === null || games === null || wins === null || games <= 0) return []
    const winRate = wins / games
    return [
      {
        itemId,
        games,
        wins,
        winRate,
        deltaWinRate: winRate - baselineWinRate,
        averageIndex: null,
        adaptation: adaptationByItem.get(itemId) ?? null
      }
    ]
  })

  const overallItems: HexdataDerivedItem[] = [...adaptationByItem.entries()]
    .map(([itemId, adaptation]) => {
      const stats = itemStats.find((item) => item.itemId === itemId)
      return {
        itemId,
        games: stats?.games ?? 0,
        wins: stats?.wins ?? 0,
        winRate: stats?.winRate ?? baselineWinRate + adaptation,
        deltaWinRate: stats?.deltaWinRate ?? adaptation,
        averageIndex: null,
        adaptation
      }
    })
    .sort((left, right) => (right.adaptation ?? -99) - (left.adaptation ?? -99))

  const terminalItemTrios = (
    Array.isArray(record.terminalItemTrios) ? record.terminalItemTrios : []
  ).flatMap((entry) => {
    const row = asRecord(entry)
    if (!row || !Array.isArray(row.itemIds)) return []
    const itemIds = row.itemIds.map(asId).filter((id): id is number => id !== null)
    const games = asNumber(row.games)
    const wins = asNumber(row.wins)
    if (itemIds.length < 3 || games === null || wins === null || games <= 0) return []
    return [{ itemIds: itemIds.slice(0, 3), games, wins, winRate: wins / games }]
  })

  // Featured path: for each purchase slot, the highest-sample non-boot item whose
  // games-weighted averageIndex (from augment item rows) rounds to that slot.
  // Official 出门/第1件–第5件 lists live on login-walled `/data/heroes/{id}.json`.
  const indexWeight = new Map<number, { sum: number; games: number }>()
  for (const entry of augmentsRaw) {
    const row = asRecord(entry)
    if (!row || !Array.isArray(row.items)) continue
    for (const item of row.items) {
      const rec = asRecord(item)
      if (!rec) continue
      const itemId = asId(rec.itemId)
      const games = asNumber(rec.games)
      const averageIndex = asNumber(rec.averageIndex)
      if (itemId === null || games === null || games <= 0 || averageIndex === null) continue
      const current = indexWeight.get(itemId) ?? { sum: 0, games: 0 }
      current.sum += averageIndex * games
      current.games += games
      indexWeight.set(itemId, current)
    }
  }
  const featuredItemIds: number[] = []
  const used = new Set<number>()
  for (let slot = 0; slot <= 5; slot++) {
    const candidates = [...indexWeight.entries()]
      .filter(([itemId, value]) => {
        if (used.has(itemId) || HEXDATA_BOOT_ITEM_IDS.has(itemId) || value.games < 1000) return false
        const index = value.sum / value.games
        return slot === 0 ? index < 1 : Math.round(index) === slot
      })
      .sort((left, right) => right[1].games - left[1].games)
    const pick = candidates[0]?.[0]
    if (pick !== undefined) {
      featuredItemIds.push(pick)
      used.add(pick)
    }
  }

  const bootItems = itemStats
    .filter((item) => HEXDATA_BOOT_ITEM_IDS.has(item.itemId))
    .sort((left, right) => (right.deltaWinRate ?? -1) - (left.deltaWinRate ?? -1) || right.games - left.games)

  return {
    championId,
    heroGames,
    heroWins,
    baselineWinRate,
    augments,
    overallItems,
    itemStats,
    terminalItemTrios,
    featuredItemIds,
    bootItems
  }
}
