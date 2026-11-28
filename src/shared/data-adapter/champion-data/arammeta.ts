import type {
  ChampionAugment,
  ChampionDataDetails,
  ChampionDataMetadata,
  ChampionDataOverview,
  ChampionItemBuildSlot,
  ChampionOverviewItem,
  ChampionSynergy
} from './types'

/**
 * Published cutoffs from arammeta `assign_tier()` in scripts/tierlist_engine.py.
 * `wr` in the public JSON is already the Bayesian win rate those cutoffs use.
 */
export function assignArammetaTier(winRate: number | null) {
  if (winRate === null) return null
  if (winRate >= 0.55) return 'OP'
  if (winRate >= 0.52) return 'T1'
  if (winRate >= 0.5) return 'T2'
  if (winRate >= 0.48) return 'T3'
  if (winRate >= 0.46) return 'T4'
  return 'T5'
}

export interface ArammetaChampionRow {
  championId: number
  games: number | null
  winRate: number | null
  pairs: Array<{ championId: number; games: number | null; winRate: number | null }>
}

export interface ArammetaAugmentRow {
  augmentId: number
  games: number | null
  winRate: number | null
  pickRate: number | null
  lift: number | null
}

export interface ArammetaBuildOption {
  itemIds: number[]
  games: number | null
  winRate: number | null
  pickRate: number | null
}

export interface ArammetaChampionDetail {
  champion: ArammetaChampionRow
  augments: ArammetaAugmentRow[]
  coreItems: ArammetaBuildOption[]
  boots: ArammetaBuildOption[]
  summonerSpells: ArammetaBuildOption[]
  cached?: boolean
}

export interface ArammetaOverviewInput {
  patch: string | null
  champions: ArammetaChampionRow[]
  augments: ArammetaAugmentRow[]
  cached?: boolean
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

function performance(row: {
  games: number | null
  winRate: number | null
  pickRate?: number | null
}) {
  return {
    games: row.games,
    wins: null,
    winRate: row.winRate,
    pickRate: row.pickRate ?? null,
    rank: null,
    averagePlacement: null,
    firstPlaceRate: null
  }
}

function readBuildOptions(value: unknown, skipNegativeLift = false): ArammetaBuildOption[] {
  return asArray(value).flatMap((item) => {
    const record = asRecord(item)
    if (!record) return []
    if (skipNegativeLift && (asNumber(record.lift) ?? 0) < 0) return []
    const itemIds = asArray(record.items).flatMap((part) => {
      const id = asId(asRecord(part)?.id)
      return id === null ? [] : [id]
    })
    if (itemIds.length === 0) return []
    return [
      {
        itemIds,
        games: asNumber(record.g),
        winRate: asNumber(record.wr),
        pickRate: asNumber(record.pick)
      }
    ]
  })
}

export function parseArammetaTierList(response: unknown): {
  patch: string | null
  champions: ArammetaChampionRow[]
  augments: ArammetaAugmentRow[]
} {
  const record = asRecord(response)
  const champions = Object.entries(asRecord(record?.champs) ?? {}).flatMap(([key, value]) => {
    const championId = asId(key)
    const champion = asRecord(value)
    if (championId === null || !champion) return []
    const pairs = asArray(champion.pairs).flatMap((pair) => {
      const pairRecord = asRecord(pair)
      const id = pairRecord ? asId(pairRecord.id) : null
      if (!pairRecord || id === null) return []
      return [{ championId: id, games: asNumber(pairRecord.g), winRate: asNumber(pairRecord.wr) }]
    })
    return [
      {
        championId,
        games: asNumber(champion.g),
        winRate: asNumber(champion.wr),
        pairs
      }
    ]
  })
  const augments = Object.entries(asRecord(record?.augs) ?? {}).flatMap(([key, value]) => {
    const augmentId = asId(key)
    const augment = asRecord(value)
    if (augmentId === null || !augment) return []
    return [
      {
        augmentId,
        games: asNumber(augment.g),
        winRate: asNumber(augment.wr),
        pickRate: asNumber(augment.pick),
        lift: asNumber(augment.lift)
      }
    ]
  })
  return {
    patch: typeof record?.patch_prefix === 'string' ? record.patch_prefix : null,
    champions,
    augments
  }
}

export function parseArammetaChampionDetail(
  response: unknown,
  champion: ArammetaChampionRow
): ArammetaChampionDetail {
  const record = asRecord(response)
  const pool = asArray(record?.poolAugments).flatMap((item) => {
    const augment = asRecord(item)
    const augmentId = augment ? asId(augment.id) : null
    if (!augment || augmentId === null) return []
    const winRate = asNumber(augment.wr)
    return [
      {
        augmentId,
        games: asNumber(augment.g),
        winRate,
        pickRate: asNumber(augment.pick),
        lift: winRate === null || champion.winRate === null ? null : winRate - champion.winRate
      }
    ]
  })
  const items = asRecord(record?.items)
  const boots = asRecord(record?.boots)
  const spells = asRecord(record?.spells)
  return {
    champion,
    augments: pool,
    coreItems: readBuildOptions(items?.top),
    boots: readBuildOptions(boots?.top),
    summonerSpells: readBuildOptions(spells?.top)
  }
}

function metadata(patch: string | null, cached = false): ChampionDataMetadata {
  return {
    source: 'arammeta',
    mode: 'aram_mayhem',
    patch,
    dataDate: null,
    updatedAt: null,
    cached
  }
}

function ranked<T extends { winRate: number | null }>(rows: T[]) {
  return [...rows].sort((left, right) => (right.winRate ?? -1) - (left.winRate ?? -1))
}

export function adaptArammetaOverview(input: ArammetaOverviewInput): ChampionDataOverview {
  const champions = ranked(input.champions)
  const augments = ranked(input.augments)
  return {
    metadata: metadata(input.patch, input.cached),
    sections: {
      champions: champions.map((champion, index): ChampionOverviewItem => ({
        championId: champion.championId,
        position: 'none',
        performance: {
          games: champion.games,
          wins: null,
          winRate: champion.winRate,
          pickRate: null,
          banRate: null,
          kda: null,
          rank: index + 1,
          rankChange: null,
          strengthTier: assignArammetaTier(champion.winRate),
          averagePlacement: null,
          firstPlaceRate: null
        },
        counterChampionIds: []
      })),
      ...(augments.length
        ? {
            augments: augments.map((augment, index): ChampionAugment => ({
              augmentId: augment.augmentId,
              tier: null,
              rank: index + 1,
              rankChange: null,
              performanceScore: null,
              performance: performance(augment),
              popularity: augment.pickRate,
              bestChampionIds: []
            }))
          }
        : {})
    }
  }
}

export function adaptArammetaDetails(detail: ArammetaChampionDetail, patch: string | null) {
  const overview = adaptArammetaOverview({
    patch,
    champions: [detail.champion],
    augments: []
  })
  const itemBuilds: ChampionItemBuildSlot[] = [
    ...(detail.coreItems.length
      ? [
          {
            slot: 'core' as const,
            options: detail.coreItems.map((option) => ({
              itemIds: option.itemIds,
              performance: performance(option)
            }))
          }
        ]
      : []),
    ...(detail.boots.length
      ? [
          {
            slot: 'boots' as const,
            options: detail.boots.map((option) => ({
              itemIds: option.itemIds,
              performance: performance(option)
            }))
          }
        ]
      : [])
  ]
  const synergies: ChampionSynergy[] = detail.champion.pairs.map((pair) => ({
    championIds: [detail.champion.championId, pair.championId],
    performance: performance(pair)
  }))
  const details: ChampionDataDetails = {
    metadata: metadata(patch, detail.cached),
    championId: detail.champion.championId,
    summary: overview.sections.champions[0],
    sections: {
      ...(detail.augments.length
        ? {
            augments: ranked(detail.augments).map((augment, index) => ({
              augmentId: augment.augmentId,
              tier: null,
              rank: index + 1,
              rankChange: null,
              performanceScore: null,
              performance: performance(augment),
              popularity: augment.pickRate,
              bestChampionIds: []
            }))
          }
        : {}),
      ...(itemBuilds.length ? { itemBuilds } : {}),
      ...(detail.summonerSpells.length
        ? {
            summonerSpells: detail.summonerSpells.map((option) => ({
              spellIds: option.itemIds,
              performance: performance(option)
            }))
          }
        : {}),
      ...(synergies.length ? { synergies } : {})
    }
  }
  return details
}
