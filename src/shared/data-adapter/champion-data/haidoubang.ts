import type {
  ChampionAugment,
  ChampionDataDetails,
  ChampionDataMetadata,
  ChampionDataOverview,
  ChampionItemBuildSlot,
  ChampionOverviewItem
} from './types'

export interface HaidoubangPatchRecord {
  patch: string
  generation: string
  updatedAt: string | null
}

export interface HaidoubangDerivedRecord {
  generation: string
  id: string
  kinds: string[]
}

export interface HaidoubangIndex {
  patches: HaidoubangPatchRecord[]
  /** Derived snapshots (pair synergy, build orders, ...) keyed by patch. */
  derived: Record<string, HaidoubangDerivedRecord>
}

/**
 * One per-champion augment pair from 海斗榜's 海克斯联动 table. `effect` is the shrunk interaction
 * effect S = p(AB) - p̂(AB) in win-rate units (actual win rate of taking both, minus the win rate
 * expected from each augment's own strength); [low, high] is its 90% interval.
 */
export interface HaidoubangAugmentPair {
  augmentA: number
  augmentB: number
  effect: number
  low: number
  high: number
}

export interface HaidoubangPairSynergy {
  patch: string
  championId: number
  method: string | null
  pairs: HaidoubangAugmentPair[]
}

export interface HaidoubangRateRow {
  id: number
  games: number | null
  wins: number | null
  winRate: number | null
  pickRate: number | null
  lowSample: boolean
}

export interface HaidoubangChampionRow extends HaidoubangRateRow {
  championId: number
}

export interface HaidoubangCohort {
  championId: number
  summary: HaidoubangRateRow
  items: HaidoubangRateRow[]
  boots: HaidoubangRateRow[]
  augments: HaidoubangRateRow[]
  summonerSpells: Array<HaidoubangRateRow & { spellIds: number[] }>
  coreBuilds: Array<HaidoubangRateRow & { itemIds: number[] }>
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asArray(value: unknown) {
  return Array.isArray(value) ? value : []
}

function asNumber(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value)))
    return Number(value)
  return null
}

function asId(value: unknown) {
  const parsed = asNumber(value)
  return parsed !== null && parsed > 0 ? parsed : null
}

function asText(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function rateRow(record: Record<string, unknown>, id: number): HaidoubangRateRow {
  return {
    id,
    games: asNumber(record.games),
    wins: asNumber(record.wins),
    winRate: asNumber(record.winRate),
    pickRate: asNumber(record.pickRate),
    lowSample: record.lowSample === true
  }
}

function usablePickRate(value: number | null) {
  return value !== null && value > 0 && value < 1 ? value : null
}

export function parseHaidoubangIndex(response: unknown): HaidoubangIndex {
  const patches = asArray(asRecord(response)?.patches).flatMap((item) => {
    const record = asRecord(item)
    const patch = record ? asText(record.patch) : null
    const generation = record ? asText(record.generation) : null
    if (!patch || !generation) return []
    return [{ patch, generation, updatedAt: asText(record?.updatedAt) }]
  })
  const derived: Record<string, HaidoubangDerivedRecord> = {}
  for (const [patch, value] of Object.entries(asRecord(asRecord(response)?.derived) ?? {})) {
    const record = asRecord(value)
    const generation = record ? asText(record.generation) : null
    const id = record ? asText(record.id) : null
    if (!generation || !id) continue
    derived[patch] = {
      generation,
      id,
      kinds: asArray(record?.kinds).flatMap((kind) => (typeof kind === 'string' ? [kind] : []))
    }
  }
  return { patches: [...patches].reverse(), derived }
}

/** Parses `pair-synergy/heroes/{championId}.json` (`all` map of "a-b": [effect, low, high, raw]). */
export function parseHaidoubangPairSynergy(
  response: unknown,
  expectedPatch: string,
  championId: number
): HaidoubangPairSynergy | null {
  const record = asRecord(response)
  const meta = asRecord(record?.meta)
  if (!record || !meta || asText(meta.patch) !== expectedPatch) return null

  const pairs: HaidoubangAugmentPair[] = []
  for (const [key, value] of Object.entries(asRecord(record.all) ?? {})) {
    const match = /^(\d+)-(\d+)$/.exec(key)
    if (!match || !Array.isArray(value)) continue
    const effect = asNumber(value[0])
    const low = asNumber(value[1])
    const high = asNumber(value[2])
    if (effect === null || low === null || high === null) continue
    pairs.push({ augmentA: Number(match[1]), augmentB: Number(match[2]), effect, low, high })
  }

  return { patch: expectedPatch, championId, method: asText(meta.method), pairs }
}

export function parseHaidoubangHeroBoard(response: unknown): HaidoubangChampionRow[] {
  return asArray(asRecord(response)?.heroEntries).flatMap((item) => {
    const record = asRecord(item)
    const championId = record ? asId(record.championId) : null
    if (!record || championId === null) return []
    return [{ ...rateRow(record, championId), championId, pickRate: null }]
  })
}

export function parseHaidoubangAugmentBoard(response: unknown): HaidoubangRateRow[] {
  return asArray(asRecord(response)?.entries).flatMap((item) => {
    const record = asRecord(item)
    const id = record ? asId(record.id) : null
    if (!record || id === null) return []
    const row = rateRow(record, id)
    return [{ ...row, pickRate: usablePickRate(row.pickRate) }]
  })
}

export function parseHaidoubangBuildOrders(response: unknown, championId: number) {
  const hero = asRecord(asRecord(asRecord(response)?.heroes)?.[String(championId)])
  return asArray(hero?.routes).flatMap((item) => {
    const record = asRecord(item)
    if (!record) return []
    const itemIds = asArray(record.items).flatMap((id) => {
      const parsed = asId(id)
      return parsed === null ? [] : [parsed]
    })
    if (itemIds.length === 0) return []
    return [{ ...rateRow(record, championId), itemIds }]
  })
}

export function parseHaidoubangCohort(
  response: unknown,
  coreBuilds: HaidoubangCohort['coreBuilds']
) {
  const record = asRecord(response)
  const championId = record ? asId(record.championId) : null
  const summaryRecord = asRecord(record?.summary)
  const groups = asRecord(asRecord(record?.detail)?.groups)
  if (!record || championId === null || !summaryRecord) return null
  const readGroup = (key: string) =>
    asArray(groups?.[key]).flatMap((item) => {
      const groupRecord = asRecord(item)
      const id = groupRecord ? asId(groupRecord.id) : null
      if (!groupRecord || id === null) return []
      const row = rateRow(groupRecord, id)
      return [{ ...row, pickRate: usablePickRate(row.pickRate) }]
    })
  const spells = asArray(asRecord(record.spells)?.pairs).flatMap((item) => {
    const spell = asRecord(item)
    if (!spell) return []
    const spellIds = asArray(spell.spellIds).flatMap((id) => {
      const parsed = asId(id)
      return parsed === null ? [] : [parsed]
    })
    if (spellIds.length === 0) return []
    return [
      {
        ...rateRow(spell, championId),
        spellIds,
        pickRate: usablePickRate(asNumber(spell.pickRate))
      }
    ]
  })
  return {
    championId,
    summary: { ...rateRow(summaryRecord, championId), pickRate: null },
    items: readGroup('items'),
    boots: readGroup('boots'),
    augments: [...readGroup('kPrismatic'), ...readGroup('kGold'), ...readGroup('kSilver')],
    summonerSpells: spells,
    coreBuilds
  } satisfies HaidoubangCohort
}

function metadata(patch: string | null, updatedAt: string | null): ChampionDataMetadata {
  return {
    source: 'haidoubang',
    mode: 'aram_mayhem',
    patch,
    dataDate: updatedAt,
    updatedAt
  }
}

function recommendation(row: HaidoubangRateRow) {
  return {
    games: row.lowSample ? null : row.games,
    wins: row.lowSample ? null : row.wins,
    winRate: row.lowSample ? null : row.winRate,
    pickRate: row.pickRate,
    rank: null,
    averagePlacement: null,
    firstPlaceRate: null
  }
}

function ranked<T extends { winRate: number | null }>(rows: T[]) {
  return [...rows].sort((left, right) => (right.winRate ?? -1) - (left.winRate ?? -1))
}

export function adaptHaidoubangOverview(input: {
  patch: string
  updatedAt: string | null
  champions: HaidoubangChampionRow[]
  augments: HaidoubangRateRow[]
}): ChampionDataOverview {
  const champions = ranked(input.champions)
  const augments = ranked(input.augments)
  return {
    metadata: metadata(input.patch, input.updatedAt),
    sections: {
      champions: champions.map((champion, index): ChampionOverviewItem => ({
        championId: champion.championId,
        position: 'none',
        performance: {
          ...recommendation(champion),
          banRate: null,
          kda: null,
          rank: index + 1,
          rankChange: null,
          strengthTier: null,
          averagePlacement: null,
          firstPlaceRate: null
        },
        counterChampionIds: []
      })),
      ...(augments.length
        ? {
            augments: augments.map((augment, index): ChampionAugment => ({
              augmentId: augment.id,
              tier: null,
              rank: index + 1,
              rankChange: null,
              performanceScore: null,
              performance: recommendation(augment),
              popularity: augment.pickRate,
              bestChampionIds: []
            }))
          }
        : {})
    }
  }
}

export function adaptHaidoubangDetails(
  cohort: HaidoubangCohort,
  patch: string,
  updatedAt: string | null
): ChampionDataDetails {
  const overview = adaptHaidoubangOverview({
    patch,
    updatedAt,
    champions: [{ ...cohort.summary, championId: cohort.championId }],
    augments: []
  })
  const itemBuilds: ChampionItemBuildSlot[] = [
    ...(cohort.coreBuilds.length
      ? [
          {
            slot: 'core' as const,
            options: cohort.coreBuilds.map((option) => ({
              itemIds: option.itemIds,
              performance: recommendation(option)
            }))
          }
        ]
      : []),
    ...(cohort.boots.length
      ? [
          {
            slot: 'boots' as const,
            options: cohort.boots.map((option) => ({
              itemIds: [option.id],
              performance: recommendation(option)
            }))
          }
        ]
      : []),
    ...(cohort.items.length
      ? [
          {
            slot: 'last' as const,
            options: cohort.items.slice(0, 8).map((option) => ({
              itemIds: [option.id],
              performance: recommendation(option)
            }))
          }
        ]
      : [])
  ]
  const augments = ranked(cohort.augments)
  return {
    metadata: metadata(patch, updatedAt),
    championId: cohort.championId,
    summary: overview.sections.champions[0],
    sections: {
      ...(augments.length
        ? {
            augments: augments.map((augment, index) => ({
              augmentId: augment.id,
              tier: null,
              rank: index + 1,
              rankChange: null,
              performanceScore: null,
              performance: recommendation(augment),
              popularity: augment.pickRate,
              bestChampionIds: []
            }))
          }
        : {}),
      ...(itemBuilds.length ? { itemBuilds } : {}),
      ...(cohort.summonerSpells.length
        ? {
            summonerSpells: cohort.summonerSpells.map((option) => ({
              spellIds: option.spellIds,
              performance: recommendation(option)
            }))
          }
        : {})
    }
  }
}
