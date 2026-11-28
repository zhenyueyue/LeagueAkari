import type {
  ChampionAugment,
  ChampionDataDetails,
  ChampionDataMetadata,
  ChampionDataOverview,
  ChampionOverviewItem
} from './types'

export interface AramMayhemPatchRecord {
  patch: string
  statsDate: string | null
  championsUrl: string | null
  augmentsUrl: string | null
  combosUrl: string | null
}

export interface AramMayhemIndex {
  latestPatch: string | null
  patches: AramMayhemPatchRecord[]
}

export interface AramMayhemChampionRow {
  championKey: string
  pickRatePercent: number | null
  pickRateRank: number | null
  pickRateRankChange: number | null
}

export interface AramMayhemAugmentRow {
  augmentKey: string
  name: string | null
  rarity: string | null
  pickRatePercent: number | null
  pickRateRank: number | null
  pickRateRankChange: number | null
}

export interface AramMayhemComboRow {
  championKey: string
  augmentKeys: string[]
}

export interface AramMayhemCatalogAugment {
  id: number
  nameId: string
  name: string
  rarity: string
}

export interface AramMayhemCatalog {
  championIdsByKey: ReadonlyMap<string, number>
  augmentsByName: ReadonlyMap<string, readonly AramMayhemCatalogAugment[]>
  augmentsByNameId: ReadonlyMap<string, readonly AramMayhemCatalogAugment[]>
}

export interface AramMayhemBundle {
  patch: string
  dataDate: string | null
  champions: AramMayhemChampionRow[]
  augments: AramMayhemAugmentRow[]
  combos: AramMayhemComboRow[]
  catalog: AramMayhemCatalog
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

function asText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function fileUrl(files: Record<string, unknown> | null, name: string) {
  const entry = asRecord(files?.[name])
  return asText(entry?.json)
}

export function normalizeAramMayhemKey(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '')
}

function normalizeRarity(value: string | null | undefined) {
  const text = (value ?? '').toLowerCase()
  if (text.includes('pris')) return 'prismatic'
  if (text.includes('gold')) return 'gold'
  if (text.includes('silver')) return 'silver'
  if (text.includes('bronze')) return 'bronze'
  return ''
}

function preferAram(candidates: AramMayhemCatalogAugment[]) {
  const aram = candidates.filter((item) => item.nameId.startsWith('ARAM_'))
  if (aram.length === 1) return aram[0]
  return candidates.length === 1 ? candidates[0] : null
}

function pickAugment(
  candidates: AramMayhemCatalogAugment[],
  rarity: string
): AramMayhemCatalogAugment | null {
  if (candidates.length === 0) return null
  const sameRarity = candidates.filter((item) => normalizeRarity(item.rarity) === rarity)
  return preferAram(sameRarity.length ? sameRarity : candidates)
}

export function buildAramMayhemCatalog(champions: unknown, augments: unknown): AramMayhemCatalog {
  const championIdsByKey = new Map<string, number>()
  for (const item of asArray(champions)) {
    const record = asRecord(item)
    const alias = record ? asText(record.alias) : null
    const id = record ? asNumber(record.id) : null
    if (!alias || id === null || id <= 0) continue
    championIdsByKey.set(normalizeAramMayhemKey(alias), id)
  }

  const catalogAugments: AramMayhemCatalogAugment[] = asArray(augments).flatMap((item) => {
    const record = asRecord(item)
    const id = record ? asNumber(record.id) : null
    const nameId = record ? asText(record.augmentNameId) : null
    const name = record ? asText(record.nameTRA) : null
    if (!record || id === null || id <= 0 || !nameId || !name) return []
    return [{ id, nameId, name, rarity: asText(record.rarity) ?? '' }]
  })

  const byNameId = new Map<string, AramMayhemCatalogAugment[]>()
  const byName = new Map<string, AramMayhemCatalogAugment[]>()
  for (const augment of catalogAugments) {
    const nameIdKey = normalizeAramMayhemKey(
      augment.nameId.startsWith('ARAM_') ? augment.nameId.slice('ARAM_'.length) : augment.nameId
    )
    const nameKey = normalizeAramMayhemKey(augment.name)
    byNameId.set(nameIdKey, [...(byNameId.get(nameIdKey) ?? []), augment])
    byName.set(nameKey, [...(byName.get(nameKey) ?? []), augment])
  }

  return {
    championIdsByKey,
    augmentsByName: byName,
    augmentsByNameId: byNameId
  }
}

export function resolveAramMayhemAugmentId(
  catalog: AramMayhemCatalog,
  augment: Pick<AramMayhemAugmentRow, 'augmentKey' | 'name' | 'rarity'>
) {
  const rarity = normalizeRarity(augment.rarity)
  const byPublishedName = pickAugment(
    [...(catalog.augmentsByName.get(normalizeAramMayhemKey(augment.name ?? '')) ?? [])],
    rarity
  )
  if (byPublishedName) return byPublishedName.id
  return (
    pickAugment(
      [...(catalog.augmentsByNameId.get(normalizeAramMayhemKey(augment.augmentKey)) ?? [])],
      rarity
    )?.id ?? null
  )
}

export function parseAramMayhemIndex(response: unknown): AramMayhemIndex {
  const record = asRecord(response)
  const latest = asRecord(record?.latest)
  const latestFiles = asRecord(latest?.files)
  const patches = asArray(record?.patches).flatMap((item): AramMayhemPatchRecord[] => {
    const patchRecord = asRecord(item)
    const patch = patchRecord ? asText(patchRecord.patch) : null
    const files = asRecord(patchRecord?.files)
    if (!patch) return []
    return [
      {
        patch,
        statsDate: asText(patchRecord?.statsDate),
        championsUrl: fileUrl(files, 'champions'),
        augmentsUrl: fileUrl(files, 'augments'),
        combosUrl: null
      }
    ]
  })
  const latestPatch = asText(record?.latestPatch) ?? asText(latest?.patch)
  if (latestPatch) {
    const current = patches.find((item) => item.patch === latestPatch)
    if (current) current.combosUrl = fileUrl(latestFiles, 'combos')
  }
  return { latestPatch, patches }
}

function readRows(response: unknown) {
  return asArray(asRecord(response)?.rows)
}

export function parseAramMayhemChampions(response: unknown): AramMayhemChampionRow[] {
  return readRows(response).flatMap((item) => {
    const record = asRecord(item)
    const championKey = record ? asText(record.championId) : null
    if (!championKey) return []
    return [
      {
        championKey,
        pickRatePercent: asNumber(record?.pickRate),
        pickRateRank: asNumber(record?.pickRateRank),
        pickRateRankChange: asNumber(record?.pickRateRankChange)
      }
    ]
  })
}

export function parseAramMayhemAugments(response: unknown): AramMayhemAugmentRow[] {
  return readRows(response).flatMap((item) => {
    const record = asRecord(item)
    const augmentKey = record ? asText(record.augmentId) : null
    if (!augmentKey) return []
    const name = asRecord(record?.name)
    return [
      {
        augmentKey,
        name: asText(name?.en),
        rarity: asText(record?.rarity),
        pickRatePercent: asNumber(record?.pickRate),
        pickRateRank: asNumber(record?.pickRateRank),
        pickRateRankChange: asNumber(record?.pickRateRankChange)
      }
    ]
  })
}

export function parseAramMayhemCombos(response: unknown): AramMayhemComboRow[] {
  return readRows(response).flatMap((item) => {
    const record = asRecord(item)
    const championKey = record ? asText(record.championId) : null
    if (!championKey) return []
    const augmentKeys = asArray(record?.augmentIds).flatMap((augmentId) => {
      const key = asText(augmentId)
      return key ? [key] : []
    })
    return [{ championKey, augmentKeys }]
  })
}

function fraction(percent: number | null) {
  return percent === null ? null : percent / 100
}

function metadata(patch: string, dataDate: string | null): ChampionDataMetadata {
  return {
    source: 'arammayhem',
    mode: 'aram_mayhem',
    patch,
    dataDate,
    updatedAt: null
  }
}

function championIdFor(catalog: AramMayhemCatalog, championKey: string) {
  return catalog.championIdsByKey.get(normalizeAramMayhemKey(championKey)) ?? null
}

function championItem(row: AramMayhemChampionRow, championId: number): ChampionOverviewItem {
  return {
    championId,
    position: 'none',
    performance: {
      games: null,
      wins: null,
      winRate: null,
      pickRate: fraction(row.pickRatePercent),
      banRate: null,
      kda: null,
      rank: row.pickRateRank,
      rankChange: row.pickRateRankChange,
      strengthTier: null,
      averagePlacement: null,
      firstPlaceRate: null
    },
    counterChampionIds: []
  }
}

function augmentItem(row: AramMayhemAugmentRow, augmentId: number): ChampionAugment {
  return {
    augmentId,
    tier: null,
    rank: row.pickRateRank,
    rankChange: row.pickRateRankChange,
    performanceScore: null,
    performance: {
      games: null,
      wins: null,
      winRate: null,
      pickRate: fraction(row.pickRatePercent),
      rank: row.pickRateRank,
      averagePlacement: null,
      firstPlaceRate: null
    },
    popularity: fraction(row.pickRatePercent),
    bestChampionIds: []
  }
}

function resolvedAugments(bundle: AramMayhemBundle) {
  const resolved = new Map<string, ChampionAugment>()
  for (const row of bundle.augments) {
    const augmentId = resolveAramMayhemAugmentId(bundle.catalog, row)
    if (augmentId === null || resolved.has(row.augmentKey)) continue
    resolved.set(row.augmentKey, augmentItem(row, augmentId))
  }
  return resolved
}

export function adaptAramMayhemOverview(bundle: AramMayhemBundle): ChampionDataOverview {
  const augments = [...resolvedAugments(bundle).values()]
  return {
    metadata: metadata(bundle.patch, bundle.dataDate),
    sections: {
      champions: bundle.champions.flatMap((row) => {
        const championId = championIdFor(bundle.catalog, row.championKey)
        return championId === null ? [] : [championItem(row, championId)]
      }),
      ...(augments.length ? { augments } : {})
    }
  }
}

export function adaptAramMayhemDetails(
  bundle: AramMayhemBundle,
  championId: number
): ChampionDataDetails | null {
  const champion = bundle.champions.find(
    (row) => championIdFor(bundle.catalog, row.championKey) === championId
  )
  if (!champion) return null
  const augmentsByKey = resolvedAugments(bundle)
  const seen = new Set<number>()
  const augments = bundle.combos.flatMap((combo) => {
    if (championIdFor(bundle.catalog, combo.championKey) !== championId) return []
    return combo.augmentKeys.flatMap((key) => {
      const augment = augmentsByKey.get(key)
      if (!augment || seen.has(augment.augmentId)) return []
      seen.add(augment.augmentId)
      return [augment]
    })
  })

  return {
    metadata: metadata(bundle.patch, bundle.dataDate),
    championId,
    summary: championItem(champion, championId),
    sections: {
      ...(augments.length ? { augments } : {})
    }
  }
}
