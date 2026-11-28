import type { ChampionDataSourceId } from './types'

/** Minimum games before a win-rate gap can be called a trap. */
export const MAYHEM_TRAP_MIN_GAMES = 200

/**
 * A hex is a trap only when its win rate is at least this far below the champion's own
 * baseline. Three points avoids labeling ordinary noise.
 */
export const MAYHEM_TRAP_WIN_RATE_GAP = 0.03

const WIN_RATE_SOURCES = ['arammeta', 'haidoubang', 'aramkit', 'qq101'] as const

export type MayhemAugmentWinRateSource = (typeof WIN_RATE_SOURCES)[number]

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
