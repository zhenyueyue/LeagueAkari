/**
 * Parsers for Hexdata authenticated dumps:
 * - 全量 / standard (web): `box.hexdata.com.cn/v1/web/hexdata/standard/...` (`access` + `data`)
 * - 高分段 / high-tier (member): `box.hexdata.com.cn/v1/member/hexdata/high-tier/...` (raw JSON)
 * Direct `/data/heroes/*.json` on hexdata.com.cn stays `data_closed` even with a browser session.
 */

import type { HaidoubangAugmentPair } from './haidoubang'
import { HEXDATA_BOOT_ITEM_IDS } from './hexdata-hero-items'
import type {
  HexdataAugmentRow,
  HexdataChampionDetail,
  HexdataChampionRow,
  HexdataItemRow,
  HexdataMeta
} from './hexdata'

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asText(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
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

function envelopeData(payload: unknown): Record<string, unknown> | null {
  const record = asRecord(payload)
  if (!record) return null
  const data = asRecord(record.data)
  return data
}

/** Web envelopes (`data`) or raw member/high-tier hero dumps. */
function unwrapHexdataPayload(payload: unknown): Record<string, unknown> | null {
  const enveloped = envelopeData(payload)
  if (enveloped) return enveloped
  const record = asRecord(payload)
  if (!record) return null
  // Raw high-tier hero payloads expose augments/items directly (no access envelope).
  if (
    'augments' in record ||
    'items' in record ||
    'terminalItemTrios' in record ||
    'summonerSpellPairs' in record
  ) {
    return record
  }
  return null
}

export interface HexdataFormulaBuild {
  heroId: number
  starterItemIds: number[]
  coreItemIds: number[]
}

export function parseHexdataAccountEnvelope<T = unknown>(
  payload: unknown
): { access: 'full' | 'summary' | string; data: T } | null {
  const record = asRecord(payload)
  if (!record || !('data' in record)) return null
  const access = asText(record.access) ?? 'unknown'
  return { access, data: record.data as T }
}

export function parseHexdataFormulaBuild(
  payload: unknown,
  championId: number
): HexdataFormulaBuild | null {
  const data = envelopeData(payload) ?? asRecord(payload)
  if (!data) return null
  const items = Array.isArray(data.items) ? data.items : []
  const row = items
    .map(asRecord)
    .find((item) => item && asId(item.heroId) === championId)
  if (!row) return null
  const starters = Array.isArray(row.starterItems) ? row.starterItems : []
  const cores = Array.isArray(row.coreItems) ? row.coreItems : []
  const starterItemIds = starters
    .map((item) => asId(asRecord(item)?.id))
    .filter((id): id is number => id !== null)
  const coreItemIds = cores
    .map((item) => asId(asRecord(item)?.id))
    .filter((id): id is number => id !== null)
  if (!starterItemIds.length && !coreItemIds.length) return null
  return { heroId: championId, starterItemIds, coreItemIds }
}

/** Map Hexdata augment-pair interactions onto the overlay pair-synergy shape. */
export function parseHexdataAugmentPairs(
  payload: unknown,
  baseAugmentId?: number
): HaidoubangAugmentPair[] {
  const data = envelopeData(payload) ?? asRecord(payload)
  if (!data) return []
  const rootId = baseAugmentId ?? asId(data.augmentId)
  if (rootId === null) return []

  const pairs: HaidoubangAugmentPair[] = []
  for (const key of ['significantHigh', 'significantLow', 'commonTraps'] as const) {
    const rows = Array.isArray(data[key]) ? data[key] : []
    for (const entry of rows) {
      const row = asRecord(entry)
      if (!row) continue
      const partner = asId(row.partnerAugmentId)
      const effect = asNumber(row.interactionWinRate)
      const low = asNumber(row.interactionConfidenceLow)
      const high = asNumber(row.interactionConfidenceHigh)
      if (partner === null || effect === null || low === null || high === null) continue
      pairs.push({
        augmentA: Math.min(rootId, partner),
        augmentB: Math.max(rootId, partner),
        effect,
        low,
        high
      })
    }
  }
  return pairs
}

function mapAugmentStages(row: Record<string, unknown>): HexdataAugmentRow['stages'] {
  if (!Array.isArray(row.stages)) return undefined
  const stages = row.stages.flatMap((entry) => {
    const stageRow = asRecord(entry)
    if (!stageRow) return []
    const stage = asNumber(stageRow.stage)
    if (stage === null || !Number.isInteger(stage) || stage < 1) return []
    return [
      {
        stage,
        hexScore: asNumber(stageRow.hexScore),
        winRate: asNumber(stageRow.winRate),
        deltaWinRate: asNumber(stageRow.deltaWinRate),
        games: asNumber(stageRow.games)
      }
    ]
  })
  return stages.length ? stages : undefined
}

function mapAugment(row: Record<string, unknown>): HexdataAugmentRow | null {
  const augmentId = asId(row.augmentId)
  if (augmentId === null) return null
  const games = asNumber(row.games)
  const wins = asNumber(row.wins)
  const winRate =
    asNumber(row.pairWinRate) ??
    asNumber(row.winRate) ??
    (games !== null && wins !== null && games > 0 ? wins / games : null)
  const stages = mapAugmentStages(row)
  return {
    augmentId,
    path: `/augment/${augmentId}`,
    name: asText(row.augmentName),
    winRate,
    games,
    pickRate: asNumber(row.pickRate),
    hexScore: asNumber(row.hexScore),
    rank: null,
    ...(stages ? { stages } : {})
  }
}

function mapItem(row: Record<string, unknown>): HexdataItemRow | null {
  const itemId = asId(row.itemId)
  if (itemId === null) return null
  return {
    itemId,
    path: `/item/${itemId}`,
    name: asText(row.itemName),
    winRate: asNumber(row.winRate),
    games: asNumber(row.games),
    pickRate: asNumber(row.pickRate),
    hexScore: asNumber(row.hexScore)
  }
}

/**
 * Build a champion detail from authenticated full + summary envelopes and optional formula build.
 * Prefers official HexScore from the full dump; featured path from formula / summary primaryItem.
 */
export function hexdataDetailFromAuthenticatedHero(input: {
  championId: number
  full: unknown
  summary?: unknown
  formula?: unknown
  summaryHero?: HexdataChampionRow | null
}): HexdataChampionDetail | null {
  const fullData = unwrapHexdataPayload(input.full)
  if (!fullData) return null
  const summaryData = input.summary ? unwrapHexdataPayload(input.summary) : null

  const augmentRows = Array.isArray(fullData.augments) ? fullData.augments : []
  const augments = augmentRows
    .map((row) => mapAugment(asRecord(row) ?? {}))
    .filter((row): row is HexdataAugmentRow => row !== null)
    .sort(
      (left, right) =>
        (right.hexScore ?? right.winRate ?? -1) - (left.hexScore ?? left.winRate ?? -1)
    )
  augments.forEach((row, index) => {
    row.rank = index + 1
  })

  const labels: Record<number, string> = {}
  const deltas: Record<number, number> = {}
  for (const raw of augmentRows) {
    const row = asRecord(raw)
    if (!row) continue
    const id = asId(row.augmentId)
    const delta = asNumber(row.deltaWinRate)
    if (id === null) continue
    if (delta !== null) deltas[id] = delta
  }
  const decision = Array.isArray(summaryData?.decisionAugments)
    ? summaryData!.decisionAugments
    : []
  for (const raw of decision) {
    const row = asRecord(raw)
    if (!row) continue
    const id = asId(row.augmentId)
    const delta = asNumber(row.deltaWinRate)
    if (id === null || delta === null) continue
    // Same SPA thresholds as the public 优先拿 / 谨慎拿 labels.
    const games = asNumber(row.games) ?? 0
    const sample = games >= 1000 ? '高' : games >= 250 ? '中' : '低'
    labels[id] =
      delta < -0.04 && sample !== '低'
        ? '避坑'
        : delta < 0
          ? '谨慎'
          : delta >= 0.04 && sample === '高'
            ? '强推'
            : delta >= 0.02 && sample !== '低'
              ? '可选'
              : '观察'
  }

  const itemRows = Array.isArray(fullData.items) ? fullData.items : []
  const items = itemRows
    .map((row) => mapItem(asRecord(row) ?? {}))
    .filter((row): row is HexdataItemRow => row !== null)

  const bootItems = itemRows
    .map((row) => asRecord(row))
    .filter((row): row is Record<string, unknown> => row !== null)
    .filter((row) => {
      const id = asId(row.itemId)
      return id !== null && HEXDATA_BOOT_ITEM_IDS.has(id) && id !== 1001
    })
    .map((row) => mapItem(row))
    .filter((row): row is HexdataItemRow => row !== null)
    .sort(
      (left, right) =>
        (right.hexScore ?? right.winRate ?? -1) - (left.hexScore ?? left.winRate ?? -1)
    )

  // Optional "不穿鞋" derived like the SPA when bootTotals is present.
  const bootTotals = asRecord(summaryData?.bootTotals)
  if (bootTotals) {
    // bootTotals alone is not enough without hero games; skip synthetic no-boots row.
  }

  const itemNameToId = new Map<string, number>()
  for (const raw of itemRows) {
    const row = asRecord(raw)
    if (!row) continue
    const id = asId(row.itemId)
    const name = asText(row.itemName)
    if (id !== null && name) itemNameToId.set(name, id)
  }

  const formula = input.formula
    ? parseHexdataFormulaBuild(input.formula, input.championId)
    : null
  const featuredItemIds: number[] = []
  if (formula) {
    // Formula rows sometimes use short ids (e.g. 3430); prefer the live item id matched by name.
    const resolve = (id: number, nameHint?: string | null) => {
      if (nameHint && itemNameToId.has(nameHint)) return itemNameToId.get(nameHint)!
      return id
    }
    const formulaData = envelopeData(input.formula) ?? asRecord(input.formula)
    const formulaRow = Array.isArray(formulaData?.items)
      ? formulaData!.items.map(asRecord).find((row) => row && asId(row.heroId) === input.championId)
      : null
    const starters = Array.isArray(formulaRow?.starterItems) ? formulaRow!.starterItems : []
    const cores = Array.isArray(formulaRow?.coreItems) ? formulaRow!.coreItems : []
    for (const entry of [...starters, ...cores]) {
      const row = asRecord(entry)
      if (!row) continue
      const id = asId(row.id)
      if (id === null) continue
      featuredItemIds.push(resolve(id, asText(row.name)))
    }
  } else {
    const primary = asRecord(summaryData?.primaryItem)
    const primaryId = primary ? asId(primary.itemId) : null
    if (primaryId !== null) featuredItemIds.push(primaryId)
  }

  const triosRaw = Array.isArray(fullData.terminalItemTrios)
    ? fullData.terminalItemTrios
    : Array.isArray(summaryData?.terminalItemTrios)
      ? summaryData!.terminalItemTrios
      : []
  const terminalItemTrios = triosRaw.flatMap((entry) => {
    const row = asRecord(entry)
    if (!row || !Array.isArray(row.itemIds)) return []
    const itemIds = row.itemIds.map(asId).filter((id): id is number => id !== null)
    const games = asNumber(row.games)
    const wins = asNumber(row.wins)
    const winRate = asNumber(row.winRate)
    if (itemIds.length < 3 || games === null || wins === null) return []
    return [
      {
        itemIds: itemIds.slice(0, 3),
        games,
        wins,
        winRate: winRate ?? (games > 0 ? wins / games : 0),
        pickRate: asNumber(row.pickRate)
      }
    ]
  })

  const featuredTrio = asRecord(summaryData?.featuredTerminalItemTrio)
  if (featuredTrio && Array.isArray(featuredTrio.itemIds) && !formula) {
    for (const id of featuredTrio.itemIds.map(asId)) {
      if (id !== null && !featuredItemIds.includes(id)) featuredItemIds.push(id)
    }
  }

  const spellRows = Array.isArray(fullData.summonerSpellPairs)
    ? fullData.summonerSpellPairs
    : Array.isArray(summaryData?.summonerSpellPairs)
      ? summaryData!.summonerSpellPairs
      : []
  const summonerSpells = spellRows.flatMap((entry) => {
    const row = asRecord(entry)
    if (!row || !Array.isArray(row.spellIds)) return []
    const spellIds = row.spellIds.map(asId).filter((id): id is number => id !== null)
    if (spellIds.length < 2) return []
    const games = asNumber(row.games)
    const wins = asNumber(row.wins)
    const winRate = asNumber(row.winRate)
    return [
      {
        spellIds,
        performance: {
          games,
          wins,
          winRate,
          pickRate: asNumber(row.pickRate),
          rank: asNumber(row.tier),
          averagePlacement: null,
          firstPlaceRate: null
        }
      }
    ]
  })

  const baseline =
    asNumber(asRecord(augmentRows[0] ?? null)?.heroWinRate) ??
    input.summaryHero?.winRate ??
    null


  const featuredItems: HexdataItemRow[] = []
  const primary = asRecord(summaryData?.primaryItem)
  if (primary) {
    const mapped = mapItem(primary)
    if (mapped) featuredItems.push(mapped)
  }
  for (const id of featuredItemIds) {
    if (featuredItems.some((item) => item.itemId === id)) continue
    const fromItems = items.find((item) => item.itemId === id)
    if (fromItems) featuredItems.push(fromItems)
    else featuredItems.push({
      itemId: id,
      path: `/item/${id}`,
      name: null,
      winRate: null,
      games: null,
      pickRate: null,
      hexScore: null
    })
  }

  return {
    championId: input.championId,
    summary: input.summaryHero ?? {
      championId: input.championId,
      path: `/hero/${input.championId}`,
      name: asText(asRecord(augmentRows[0] ?? null)?.heroName),
      winRate: baseline,
      games: null,
      pickRate: null,
      strengthTier: null
    },
    augments,
    items,
    augmentDeltas: deltas,
    augmentLabels: labels,
    featuredItemIds,
    featuredItems,
    terminalItemTrios,
    bootItems,
    summonerSpells
  }
}

export function hexdataMetaFromAccountMeta(
  payload: unknown,
  fallback: HexdataMeta
): HexdataMeta {
  const data = envelopeData(payload) ?? asRecord(payload)
  if (!data) return fallback
  return {
    ...fallback,
    patch: asText(data.assetVersion)?.replace(/\.\d+$/, '') ?? fallback.patch,
    dataDate: asText(data.generatedAt)?.slice(0, 10) ?? fallback.dataDate,
    buildId: fallback.buildId
  }
}
