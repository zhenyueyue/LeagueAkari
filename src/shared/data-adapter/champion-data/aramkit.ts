import type {
  ChampionAbilityBuild,
  ChampionAugment,
  ChampionDataDetails,
  ChampionDataMetadata,
  ChampionDataOverview,
  ChampionItemBuildSlot,
  ChampionItemBuildSlotName,
  ChampionOverviewItem,
  ChampionRecommendationPerformance,
  ChampionSummonerSpellRecommendation
} from './types'

export interface AramKitVersionRecord {
  version: string
  dataPath: string
  dataDate: string | null
}

export interface AramKitRankedEntry {
  id: number
  rank: number | null
  tier: string | null
  games: number | null
  winRate: number | null
  pickRate: number | null
}

export interface AramKitItemOption {
  itemIds: number[]
  rank: number | null
  games: number | null
  winRate: number | null
  pickRate: number | null
}

export interface AramKitChampionDetail {
  champion: AramKitRankedEntry
  damageShare: number | null
  killParticipation: number | null
  summonerSpells: Array<
    AramKitRankedEntry & {
      spellIds: number[]
    }
  >
  skills: Array<
    AramKitRankedEntry & {
      order: string[]
    }
  >
  augments: AramKitRankedEntry[]
  items: Partial<Record<ChampionItemBuildSlotName, AramKitItemOption[]>>
}

export interface AramKitOverviewInput {
  version: string
  dataDate: string | null
  champions: AramKitRankedEntry[]
  augments?: AramKitRankedEntry[]
}

const ITEM_OPTION_LIMIT = 8
const LETTER_AUGMENT_TIER: Readonly<Record<string, number>> = {
  'S+': 0,
  S: 0,
  A: 1,
  B: 2,
  C: 3,
  D: 4,
  E: 5,
  F: 6
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value)))
    return Number(value)
  return null
}

function asId(value: unknown): number | null {
  const parsed = asNumber(value)
  return parsed !== null && parsed > 0 ? parsed : null
}

function asText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function readPerformance(record: Record<string, unknown>) {
  return {
    rank: asNumber(record.rank),
    games: asNumber(record.sampleCount),
    winRate: asNumber(record.winRate),
    pickRate: asNumber(record.pickRate)
  }
}

function readRankedEntry(value: unknown): AramKitRankedEntry | null {
  const record = asRecord(value)
  if (!record) return null
  const id = asId(record.id)
  if (id === null) return null
  return {
    id,
    tier: asText(record.tier),
    ...readPerformance(record)
  }
}

function recommendation(entry: {
  rank: number | null
  games: number | null
  winRate: number | null
  pickRate: number | null
}): ChampionRecommendationPerformance {
  return {
    games: entry.games,
    wins: null,
    winRate: entry.winRate,
    pickRate: entry.pickRate,
    rank: entry.rank,
    averagePlacement: null,
    firstPlaceRate: null
  }
}

function overviewItem(
  entry: AramKitRankedEntry,
  mayhem?: ChampionOverviewItem['mayhem']
): ChampionOverviewItem {
  return {
    championId: entry.id,
    position: 'none',
    performance: {
      games: entry.games,
      wins: null,
      winRate: entry.winRate,
      pickRate: entry.pickRate,
      banRate: null,
      kda: null,
      rank: entry.rank,
      rankChange: null,
      strengthTier: entry.tier,
      averagePlacement: null,
      firstPlaceRate: null
    },
    counterChampionIds: [],
    ...(mayhem ? { mayhem } : {})
  }
}

function augmentItem(entry: AramKitRankedEntry): ChampionAugment {
  const tier = entry.tier ? LETTER_AUGMENT_TIER[entry.tier.toUpperCase()] : undefined
  return {
    augmentId: entry.id,
    tier: tier ?? null,
    rank: entry.rank,
    rankChange: null,
    performanceScore: null,
    performance: recommendation(entry),
    popularity: entry.pickRate,
    bestChampionIds: []
  }
}

function itemIds(value: unknown): number[] {
  return asArray(value).flatMap((item) => {
    const record = asRecord(item)
    const id = record ? asId(record.id) : asId(item)
    return id === null ? [] : [id]
  })
}

function itemOption(record: Record<string, unknown>, ids: number[]): AramKitItemOption | null {
  if (ids.length === 0) return null
  return { itemIds: ids, ...readPerformance(record) }
}

function dedupeOptions(options: AramKitItemOption[]) {
  const seen = new Set<string>()
  return [...options]
    .sort(
      (left, right) =>
        (left.rank ?? Number.POSITIVE_INFINITY) - (right.rank ?? Number.POSITIVE_INFINITY)
    )
    .flatMap((option) => {
      const key = option.itemIds.join('-')
      if (seen.has(key)) return []
      seen.add(key)
      return [option]
    })
    .slice(0, ITEM_OPTION_LIMIT)
}

function buildGroup(value: unknown) {
  return asRecord(value)?.filtered ?? asRecord(value)?.unfiltered ?? null
}

function readItemBuilds(detail: Record<string, unknown>) {
  const itemsRoot = asRecord(buildGroup(detail.items))
  const buildsRoot = asRecord(buildGroup(detail.builds))
  const slots = asRecord(itemsRoot?.slots)
  const core: AramKitItemOption[] = []
  const starting: AramKitItemOption[] = []
  const boots: AramKitItemOption[] = []

  for (const archetype of asArray(buildsRoot?.archetypes)) {
    for (const profile of asArray(asRecord(archetype)?.profiles)) {
      const profileRecord = asRecord(profile)
      if (!profileRecord) continue
      const coreOption = itemOption(profileRecord, itemIds(profileRecord.itemSet))
      if (coreOption) core.push(coreOption)

      for (const route of asArray(profileRecord.routes)) {
        const routeRecord = asRecord(route)
        if (!routeRecord) continue
        for (const starter of asArray(routeRecord.starters)) {
          const starterRecord = asRecord(starter)
          const option = starterRecord
            ? itemOption(starterRecord, itemIds(starterRecord.items))
            : null
          if (option) starting.push(option)
        }
        for (const boot of asArray(routeRecord.boots)) {
          const bootRecord = asRecord(boot)
          const bootItem = asRecord(bootRecord?.item)
          const option = bootRecord && bootItem ? itemOption(bootRecord, itemIds([bootItem])) : null
          if (option) boots.push(option)
        }
      }
    }
  }

  const slotOptions = (slot: string) =>
    dedupeOptions(
      asArray(slots?.[slot]).flatMap((item) => {
        const record = asRecord(item)
        const option = record ? itemOption(record, itemIds([record])) : null
        return option ? [option] : []
      })
    )

  const result: Partial<Record<ChampionItemBuildSlotName, AramKitItemOption[]>> = {
    core: dedupeOptions(core),
    starting: dedupeOptions(starting),
    boots: dedupeOptions(boots),
    fourth: slotOptions('4'),
    fifth: slotOptions('5'),
    sixth: slotOptions('6')
  }
  return Object.fromEntries(
    Object.entries(result).filter(([, options]) => options && options.length > 0)
  ) as Partial<Record<ChampionItemBuildSlotName, AramKitItemOption[]>>
}

export function parseAramKitVersions(response: unknown): AramKitVersionRecord[] {
  const versions = asArray(asRecord(response)?.versions)
  return versions.flatMap((item) => {
    const record = asRecord(item)
    const version = record ? asText(record.version) : null
    const dataPath = record ? asText(record.dataPath) : null
    if (!record || !version || !dataPath) return []
    return [{ version, dataPath, dataDate: asText(record.dataDate) }]
  })
}

export function parseAramKitRankings(response: unknown): AramKitRankedEntry[] {
  return asArray(asRecord(response)?.rows).flatMap((item) => {
    const entry = readRankedEntry(item)
    return entry ? [entry] : []
  })
}

export function parseAramKitAugmentRankings(response: unknown): AramKitRankedEntry[] {
  return asArray(asRecord(response)?.all).flatMap((item) => {
    const entry = readRankedEntry(item)
    return entry ? [entry] : []
  })
}

export function parseAramKitChampionDetail(response: unknown): AramKitChampionDetail | null {
  const detail = asRecord(response)
  const championRecord = asRecord(detail?.champion)
  const championStats = asRecord(championRecord?.stats)
  const champion = championRecord
    ? readRankedEntry({ ...(championStats ?? {}), ...championRecord })
    : null
  if (!detail || !champion) return null
  const stats = asRecord(championRecord?.stats)

  const summonerSpells = asArray(detail.summoners).flatMap((item) => {
    const record = asRecord(item)
    if (!record) return []
    const spellIds = asArray(record.spells).flatMap((spell) => {
      const id = asId(asRecord(spell)?.id)
      return id === null ? [] : [id]
    })
    if (spellIds.length === 0) return []
    return [{ id: champion.id, tier: null, spellIds, ...readPerformance(record) }]
  })

  const skills = asArray(detail.skills).flatMap((item) => {
    const record = asRecord(item)
    const order = asText(record?.order)
      ?.split('>')
      .map((skill) => skill.trim())
      .filter((skill) => skill.length > 0)
    if (!record || !order?.length) return []
    return [{ id: champion.id, tier: null, order, ...readPerformance(record) }]
  })

  const augmentRoot = asRecord(detail.augments)
  const augments = asArray(augmentRoot?.all).flatMap((item) => {
    const entry = readRankedEntry(item)
    return entry ? [entry] : []
  })

  return {
    champion,
    damageShare: asNumber(stats?.damageShare),
    killParticipation: asNumber(stats?.killParticipation),
    summonerSpells,
    skills,
    augments,
    items: readItemBuilds(detail)
  }
}

function metadata(version: string, dataDate: string | null): ChampionDataMetadata {
  return {
    source: 'aramkit',
    mode: 'aram_mayhem',
    patch: version,
    dataDate,
    updatedAt: null
  }
}

export function adaptAramKitOverview(input: AramKitOverviewInput): ChampionDataOverview {
  return {
    metadata: metadata(input.version, input.dataDate),
    sections: {
      champions: input.champions.map((champion) => overviewItem(champion)),
      ...(input.augments?.length ? { augments: input.augments.map(augmentItem) } : {})
    }
  }
}

function itemSlots(items: AramKitChampionDetail['items']): ChampionItemBuildSlot[] {
  return (Object.entries(items) as Array<[ChampionItemBuildSlotName, AramKitItemOption[]]>).flatMap(
    ([slot, options]) =>
      options.length
        ? [
            {
              slot,
              options: options.map((option) => ({
                itemIds: option.itemIds,
                performance: recommendation(option)
              }))
            }
          ]
        : []
  )
}

export function adaptAramKitDetails(
  detail: AramKitChampionDetail,
  version: string,
  dataDate: string | null
): ChampionDataDetails {
  const summonerSpells: ChampionSummonerSpellRecommendation[] = detail.summonerSpells.map(
    (item) => ({
      spellIds: item.spellIds,
      performance: recommendation(item)
    })
  )
  const abilityBuilds: ChampionAbilityBuild[] = detail.skills.map((item) => ({
    abilityPriority: item.order,
    levelOrder: [],
    performance: recommendation(item)
  }))
  const itemBuilds = itemSlots(detail.items)

  return {
    metadata: metadata(version, dataDate),
    championId: detail.champion.id,
    summary: overviewItem(detail.champion, {
      averageDeathTimeSeconds: null,
      killParticipationRate: detail.killParticipation,
      damageShare: detail.damageShare,
      damageTakenShare: null,
      lowestRankAugmentIds: []
    }),
    sections: {
      ...(summonerSpells.length ? { summonerSpells } : {}),
      ...(abilityBuilds.length ? { abilityBuilds } : {}),
      ...(itemBuilds.length ? { itemBuilds } : {}),
      ...(detail.augments.length ? { augments: detail.augments.map(augmentItem) } : {})
    }
  }
}
