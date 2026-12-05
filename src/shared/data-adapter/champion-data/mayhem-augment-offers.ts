import type { ChampionAugment, ChampionDataSourceId, MayhemAugmentOffers } from './types'

/** Minimum games before a win-rate gap can be called a trap. */
export const MAYHEM_TRAP_MIN_GAMES = 200

/**
 * A hex is a trap only when its win rate is at least this far below the champion's own
 * baseline. Three points avoids labeling ordinary noise.
 */
export const MAYHEM_TRAP_WIN_RATE_GAP = 0.03

/** Overlay WR order. After Hexdata, prefer 海斗榜 over ARAMKit: same WR/items/spells
 * plus official 海克斯联动 pair synergy the overlay plaques use. Single-source fallback
 * (no merging). arammeta/qq101 stay as deeper fallbacks; never OP.GG ARAM for Mayhem WR. */
const WIN_RATE_SOURCES = ['hexdata', 'haidoubang', 'aramkit', 'arammeta', 'qq101'] as const

export type MayhemAugmentWinRateSource = (typeof WIN_RATE_SOURCES)[number]

const HINT_SOURCES = ['hexdata', 'arammeta', 'qq101', 'haidoubang', 'aramkit', 'opgg'] as const

export type MayhemAugmentHintSource = (typeof HINT_SOURCES)[number]

/** Opening ARAM Mayhem choice is on screen before combat. Later rounds need live offer ids. */
export const MAYHEM_AUGMENT_SELECTION_WINDOW_SECONDS = 90

const RECOMMENDATION_LIMIT = 8
const RECOMMENDATIONS_PER_RARITY = 4

const COMBAT_EVENT_NAMES = new Set([
  'ChampionKill',
  'FirstBlood',
  'Multikill',
  'TurretKilled',
  'InhibKilled',
  'DragonKill',
  'BaronKill',
  'HeraldKill',
  'HordeKill'
])

const OFFER_KEYS = [
  'offeredAugments',
  'offeredAugmentIds',
  'augmentOffers',
  'augmentSelection',
  'pendingAugments',
  'availableAugments'
] as const

export interface MayhemAugmentOfferRates {
  augmentId: number
  winRate: number | null
  games: number | null
  baselineWinRate: number | null
  explicitTrap?: boolean
  lowSample?: boolean
}

export function mayhemAugmentWinRateSourceOrder(
  preferredSource: ChampionDataSourceId | null
): MayhemAugmentWinRateSource[] {
  const preferred = WIN_RATE_SOURCES.find((source) => source === preferredSource)
  return preferred
    ? [preferred, ...WIN_RATE_SOURCES.filter((source) => source !== preferred)]
    : [...WIN_RATE_SOURCES]
}

export function mayhemAugmentHintSourceOrder(
  preferredSource: ChampionDataSourceId | null
): MayhemAugmentHintSource[] {
  const preferred = HINT_SOURCES.find((source) => source === preferredSource)
  return preferred
    ? [preferred, ...HINT_SOURCES.filter((source) => source !== preferred)]
    : [...HINT_SOURCES]
}

export function isMayhemAugmentTrap(input: {
  explicitTrap?: boolean
  lowSample?: boolean
  winRate: number | null
  baselineWinRate: number | null
  games: number | null
}) {
  if (input.explicitTrap === true) return true
  if (input.lowSample) return false
  if (input.winRate === null || input.baselineWinRate === null) return false
  if (input.games === null || input.games < MAYHEM_TRAP_MIN_GAMES) return false
  return input.baselineWinRate - input.winRate >= MAYHEM_TRAP_WIN_RATE_GAP
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function augmentId(value: unknown): number | null {
  const record = asRecord(value)
  const raw = record ? (record.id ?? record.augmentId ?? record.augmentID) : value
  const parsed = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null
}

function idsFrom(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null
  const ids = value.flatMap((item) => {
    const id = augmentId(item)
    return id === null ? [] : [id]
  })
  return ids
}

function namesFrom(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (typeof item === 'string' && item.trim()) return [item.trim()]
    const record = asRecord(item)
    const name = record?.name ?? record?.displayName ?? record?.nameTRA ?? record?.augmentName
    return typeof name === 'string' && name.trim() ? [name.trim()] : []
  })
}

function findOfferIds(value: unknown, depth: number): number[] | null {
  if (depth > 5 || value === null || value === undefined) return null
  const record = asRecord(value)
  if (!record) return null
  for (const key of OFFER_KEYS) {
    if (key in record) {
      const ids = idsFrom(record[key])
      if (ids) return [...new Set(ids)]
    }
  }
  for (const nested of Object.values(record)) {
    const found = findOfferIds(nested, depth + 1)
    if (found) return found
  }
  return null
}

/**
 * Reads currently offered hex ids from a live-client or LCU payload.
 * Returns null when the payload has no recognized offer field, so a missing API
 * does not look like an empty selection.
 */
export function extractMayhemAugmentOffers(payload: unknown): number[] | null {
  return findOfferIds(payload, 0)
}

function findOfferNames(value: unknown, depth: number): string[] {
  if (depth > 5 || value === null || value === undefined) return []
  const record = asRecord(value)
  if (!record) return []
  const names: string[] = []
  for (const key of OFFER_KEYS) {
    if (key in record) names.push(...namesFrom(record[key]))
  }
  if (names.length) return [...new Set(names)]
  for (const nested of Object.values(record)) {
    const found = findOfferNames(nested, depth + 1)
    if (found.length) return found
  }
  return []
}

/** Names attached to a recognized offer field. Empty when the live client has ids only. */
export function extractMayhemAugmentOfferNames(payload: unknown): string[] {
  return findOfferNames(payload, 0)
}

export function mayhemAugmentCombatStarted(payload: unknown): boolean {
  return combatStarted(payload, 0)
}

function combatStarted(payload: unknown, depth: number): boolean {
  if (depth > 4 || payload === null || payload === undefined) return false
  if (Array.isArray(payload)) {
    return payload.some((item) => {
      const record = asRecord(item)
      const name = record?.EventName ?? record?.eventName
      return typeof name === 'string' && COMBAT_EVENT_NAMES.has(name)
    })
  }
  const record = asRecord(payload)
  if (!record) return false
  return combatStarted(record.Events, depth + 1) || combatStarted(record.events, depth + 1)
}

export interface MayhemAugmentHintPhaseInput {
  enabled: boolean
  gameMode: string | null
  gameTimeSeconds: number | null
  offerIds: readonly number[] | null
  combatStarted: boolean
  previouslyHadOffers: boolean
}

export type MayhemAugmentHintPhase = 'hidden' | 'offered' | 'recommendations'

/**
 * Show the hint during the opening choice, or whenever the live client actually lists cards.
 * Hide after the player confirms a readable offer, after combat starts, or after the opening window.
 */
export function mayhemAugmentHintPhase(input: MayhemAugmentHintPhaseInput): MayhemAugmentHintPhase {
  if (!input.enabled || input.gameMode !== 'KIWI') return 'hidden'
  if (input.offerIds && input.offerIds.length > 0) return 'offered'
  if (input.previouslyHadOffers || input.combatStarted) return 'hidden'
  if (input.gameTimeSeconds === null || input.gameTimeSeconds < 0) return 'hidden'
  if (input.gameTimeSeconds > MAYHEM_AUGMENT_SELECTION_WINDOW_SECONDS) return 'hidden'
  return 'recommendations'
}

function rateRatio(value: number | null) {
  if (value === null || !Number.isFinite(value)) return null
  return value > 1 ? value / 100 : value
}

function compareAugments(left: ChampionAugment, right: ChampionAugment) {
  const pickDelta =
    (rateRatio(right.performance.pickRate ?? right.popularity) ?? -1) -
    (rateRatio(left.performance.pickRate ?? left.popularity) ?? -1)
  if (pickDelta !== 0) return pickDelta
  return (rateRatio(right.performance.winRate) ?? -1) - (rateRatio(left.performance.winRate) ?? -1)
}

export function rankMayhemAugmentRecommendations(
  augments: readonly ChampionAugment[],
  groupByRarity: boolean
) {
  if (!groupByRarity) {
    return [...augments].sort(compareAugments).slice(0, RECOMMENDATION_LIMIT)
  }
  const groups = new Map<number, ChampionAugment[]>()
  for (const augment of augments) {
    const tier = augment.tier ?? 0
    const group = groups.get(tier) ?? []
    group.push(augment)
    groups.set(tier, group)
  }
  return [...groups.entries()]
    .sort(([left], [right]) => right - left)
    .flatMap(([, group]) => [...group].sort(compareAugments).slice(0, RECOMMENDATIONS_PER_RARITY))
}

export function normalizeAugmentName(value: string) {
  return value.toLocaleLowerCase().replace(/[\s:：·•\-—]/g, '')
}

export function augmentIdsMatchingNames(
  namesById: Readonly<Record<number, string>>,
  offeredNames: readonly string[]
) {
  const wanted = new Set(offeredNames.map(normalizeAugmentName).filter(Boolean))
  const matched = new Set<number>()
  if (wanted.size === 0) return matched
  for (const [id, name] of Object.entries(namesById)) {
    if (wanted.has(normalizeAugmentName(name))) matched.add(Number(id))
  }
  return matched
}

function promoteMatchedAugments(
  ranked: readonly ChampionAugment[],
  augments: readonly ChampionAugment[],
  matchedIds: ReadonlySet<number>
) {
  if (matchedIds.size === 0) return [...ranked]
  const matched = augments.filter((augment) => matchedIds.has(augment.augmentId))
  const rest = ranked.filter((augment) => !matchedIds.has(augment.augmentId))
  return [...matched, ...rest]
}

function hintCard(
  augment: ChampionAugment | null,
  augmentId: number,
  input: {
    source: ChampionDataSourceId | null
    baselineWinRate: number | null
    offered: boolean
    groupByRarity: boolean
  }
): MayhemAugmentOffers['offers'][number] {
  const winRate = augment?.performance.winRate ?? null
  const games = augment?.performance.games ?? null
  return {
    augmentId,
    winRate,
    pickRate: augment ? (augment.performance.pickRate ?? augment.popularity) : null,
    games,
    trap: isMayhemAugmentTrap({ winRate, games, baselineWinRate: input.baselineWinRate }),
    source: augment ? input.source : null,
    offered: input.offered,
    rarityTier: input.groupByRarity && augment ? augment.tier : null
  }
}

export function buildMayhemAugmentHint(input: {
  mode: 'offered' | 'recommendations'
  championId: number | null
  baselineWinRate: number | null
  source: ChampionDataSourceId | null
  offerIds: readonly number[]
  augments: readonly ChampionAugment[]
  matchedIds: ReadonlySet<number>
  groupByRarity: boolean
}): MayhemAugmentOffers {
  const byId = new Map(input.augments.map((augment) => [augment.augmentId, augment]))
  const selected =
    input.mode === 'offered'
      ? input.offerIds.map((augmentId) => byId.get(augmentId) ?? augmentId)
      : promoteMatchedAugments(
          rankMayhemAugmentRecommendations(input.augments, input.groupByRarity),
          input.augments,
          input.matchedIds
        )
  return {
    championId: input.championId,
    baselineWinRate: input.baselineWinRate,
    source: input.source,
    mode: input.mode,
    offers: selected.map((item) => {
      const augment = typeof item === 'number' ? null : item
      const augmentId = typeof item === 'number' ? item : item.augmentId
      return hintCard(augment, augmentId, {
        source: input.source,
        baselineWinRate: input.baselineWinRate,
        offered: input.mode === 'offered' || input.matchedIds.has(augmentId),
        groupByRarity: input.groupByRarity
      })
    })
  }
}

/** OP.GG stores some pick rates as already-percent numbers such as 5.57. */
export function formatMayhemRatio(value: number) {
  const ratio = value > 1 ? value / 100 : value
  return `${(ratio * 100).toFixed(1)}%`
}

export function championIdFromLiveName(
  champions: Readonly<Record<number, { alias?: string; name?: string }>>,
  championName: string | null | undefined
) {
  const normalized = (championName ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
  if (!normalized) return null
  for (const [id, champion] of Object.entries(champions)) {
    const alias = (champion.alias ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
    const name = (champion.name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
    if (alias === normalized || name === normalized) return Number(id)
  }
  const raw = normalized.replace(/^gamecharacterdisplayname/, '')
  if (raw !== normalized) return championIdFromLiveName(champions, raw)
  return null
}
