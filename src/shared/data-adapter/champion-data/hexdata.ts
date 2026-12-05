import type {
  ChampionAugment,
  ChampionDataDetails,
  ChampionDataMetadata,
  ChampionDataOverview,
  ChampionItemBuildSlot,
  ChampionOverviewItem,
  ChampionSummonerSpellRecommendation
} from './types'
import {
  type HexdataDerivedAugment,
  parseHexdataHeroAugmentItems
} from './hexdata-hero-items'

export interface HexdataMeta {
  patch: string
  dataDate: string | null
  buildId: string | null
  attribution: string
  site: string
}

export interface HexdataChampionRow {
  championId: number
  path: string
  name: string | null
  winRate: number | null
  games: number | null
  pickRate: number | null
  strengthTier: string | null
}

export interface HexdataAugmentStageStats {
  /** 1-based offer round (第几手 / Hexdata `stages[].stage`). */
  stage: number
  hexScore: number | null
  winRate: number | null
  deltaWinRate: number | null
  games: number | null
}

export interface HexdataAugmentRow {
  augmentId: number
  path: string
  name: string | null
  winRate: number | null
  games: number | null
  pickRate: number | null
  hexScore: number | null
  rank?: number | null
  /** Per-round HexScore / WR from Hexdata `stages` when present. */
  stages?: HexdataAugmentStageStats[]
}

export interface HexdataItemRow {
  itemId: number
  path: string
  name: string | null
  winRate: number | null
  games: number | null
  pickRate?: number | null
  hexScore: number | null
}

export interface HexdataChampionDetail {
  championId: number
  summary: HexdataChampionRow
  augments: HexdataAugmentRow[]
  items: HexdataItemRow[]
  /** Win-rate delta vs the champion baseline, when known (hero-augment-items). */
  augmentDeltas?: Record<number, number>
  /** 优先拿 / 谨慎拿 style labels keyed by augment id. */
  augmentLabels?: Record<number, string>
  featuredItemIds?: number[]
  /** Featured / formula starters with real sample stats when known. */
  featuredItems?: HexdataItemRow[]
  terminalItemTrios?: Array<{
    itemIds: number[]
    games: number
    wins: number
    winRate: number
    pickRate?: number | null
  }>
  bootItems?: HexdataItemRow[]
  /** Present only when `/data/heroes/{id}.json` is reachable (usually login-walled). */
  summonerSpells?: ChampionSummonerSpellRecommendation[]
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asText(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function decodeHtml(value: string) {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
}

function stripTags(value: string) {
  return decodeHtml(value.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
}

function parsePercent(text: string) {
  const match = text.match(/(\d+(?:\.\d+)?)\s*%/)
  return match ? Number(match[1]) / 100 : null
}

function parseCount(text: string) {
  const match = text.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/)
  return match ? Number(match[1]) : null
}

function parseGames(text: string) {
  const match = text.replace(/,/g, '').match(/样本\s*([\d.]+)|([\d.]+)\s*场/)
  if (!match) return parseCount(text)
  return Number(match[1] ?? match[2])
}

function tableRows(html: string) {
  return [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((match) => match[1])
}

function rowCells(rowHtml: string) {
  return [...rowHtml.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((match) =>
    stripTags(match[1])
  )
}

function firstHref(rowHtml: string, pattern: RegExp) {
  const match = pattern.exec(rowHtml)
  return match ? decodeHtml(match[1]) : null
}

export function parseHexdataAiSummaryMeta(response: unknown): HexdataMeta {
  const record = asRecord(response)
  const citation = asRecord(record?.citationPolicy)
  return {
    patch: asText(record?.reportPatch) ?? '',
    dataDate: asText(record?.reportDate),
    buildId: asText(record?.buildId),
    attribution:
      asText(citation?.creditText) ??
      asText(citation?.creditTextEn) ??
      '数据来源：Hexdata（hexdata.com.cn）',
    site: asText(record?.site) ?? 'https://hexdata.com.cn'
  }
}

export function parseHexdataHeroesHtml(html: string): HexdataChampionRow[] {
  return tableRows(html).flatMap((row) => {
    const path = firstHref(row, /href="(\/hero\/\d+-[^"]+)"/i)
    if (!path) return []
    const idMatch = /\/hero\/(\d+)-/.exec(path)
    if (!idMatch) return []
    const cells = rowCells(row)
    const metrics = cells[1] ?? ''
    const name = cells[0] || null
    const tierMatch = metrics.match(/\bT(\d+)\b/i)
    return [
      {
        championId: Number(idMatch[1]),
        path,
        name,
        winRate: parsePercent(metrics),
        games: parseGames(metrics),
        pickRate: null,
        strengthTier: tierMatch ? `T${tierMatch[1]}` : null
      }
    ]
  })
}

export function parseHexdataAugmentsHtml(html: string): HexdataAugmentRow[] {
  return tableRows(html).flatMap((row) => {
    const path = firstHref(row, /href="(\/augment\/\d+-[^"]+)"/i)
    if (!path) return []
    const idMatch = /\/augment\/(\d+)-/.exec(path)
    if (!idMatch) return []
    const cells = rowCells(row)
    const metrics = cells[1] ?? ''
    const scoreMatch = metrics.match(/综合评分\s*([\d.]+)|HexScore\s*([\d.]+)/i)
    return [
      {
        augmentId: Number(idMatch[1]),
        path,
        name: cells[0] || null,
        winRate: parsePercent(metrics),
        games: parseGames(metrics),
        pickRate: null,
        hexScore: scoreMatch ? Number(scoreMatch[1] ?? scoreMatch[2]) : null
      }
    ]
  })
}

export function parseHexdataItemsHtml(html: string): HexdataItemRow[] {
  return tableRows(html).flatMap((row) => {
    const path = firstHref(row, /href="(\/item\/\d+)"/i)
    if (!path) return []
    const idMatch = /\/item\/(\d+)/.exec(path)
    if (!idMatch) return []
    const cells = rowCells(row)
    const metrics = cells[1] ?? ''
    const scoreMatch = metrics.match(/HexScore\s*([\d.]+)/i)
    return [
      {
        itemId: Number(idMatch[1]),
        path,
        name: cells[0] || null,
        winRate: parsePercent(metrics),
        games: parseGames(metrics),
        hexScore: scoreMatch ? Number(scoreMatch[1]) : null
      }
    ]
  })
}

export function parseHexdataHeroHtml(
  html: string,
  championId: number
): HexdataChampionDetail | null {
  const dataset = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)]
    .map((match) => {
      try {
        return JSON.parse(match[1]) as unknown
      } catch {
        return null
      }
    })
    .map(asRecord)
    .find((record) => record?.['@type'] === 'Dataset')

  const description = asText(dataset?.description) ?? ''
  const winRate = parsePercent(description.match(/胜率\s*([\d.]+%)/)?.[0] ?? description)
  const pickRate = parsePercent(description.match(/选取率\s*([\d.]+%)/)?.[0] ?? '')
  const games = parseGames(description)
  const tierMatch = description.match(/\bT(\d+)\b/)
  const pathMatch = /\/hero\/\d+-[a-z0-9-]+/i.exec(html)
  const name =
    asText(asRecord(dataset)?.name)?.replace(/海克斯大乱斗.*/, '').replace(/·.*/, '').trim() ||
    null

  const tables = [...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)].map((match) => match[1])
  let augments: HexdataAugmentRow[] = []
  let items: HexdataItemRow[] = []

  for (const table of tables) {
    if (/推荐海克斯|强化符文/.test(table) || /\/augment\//i.test(table)) {
      augments = parseHexdataAugmentsHtml(`<table>${table}</table>`)
    } else if (/装备|出装/.test(table) || /\/item\//i.test(table)) {
      items = parseHexdataItemsHtml(`<table>${table}</table>`)
    }
  }

  return {
    championId,
    summary: {
      championId,
      path: pathMatch?.[0] ?? `/hero/${championId}`,
      name,
      winRate,
      games,
      pickRate,
      strengthTier: tierMatch ? `T${tierMatch[1]}` : null
    },
    augments,
    items
  }
}

function metadata(meta: HexdataMeta): ChampionDataMetadata {
  return {
    source: 'hexdata',
    mode: 'aram_mayhem',
    patch: meta.patch || null,
    dataDate: meta.dataDate,
    updatedAt: meta.dataDate
  }
}

function recommendation(input: {
  games: number | null
  winRate: number | null
  pickRate?: number | null
  hexScore?: number | null
}): ChampionAugment['performance'] {
  return {
    games: input.games,
    wins:
      input.games !== null && input.winRate !== null
        ? Math.round(input.games * input.winRate)
        : null,
    winRate: input.winRate,
    pickRate: input.pickRate ?? null,
    rank: null,
    averagePlacement: null,
    firstPlaceRate: null
  }
}

function overviewItem(row: HexdataChampionRow, rank: number | null): ChampionOverviewItem {
  return {
    championId: row.championId,
    position: 'none',
    performance: {
      ...recommendation(row),
      banRate: null,
      kda: null,
      rank,
      rankChange: null,
      strengthTier: row.strengthTier,
      averagePlacement: null,
      firstPlaceRate: null
    },
    counterChampionIds: []
  }
}

export function adaptHexdataOverview(input: {
  meta: HexdataMeta
  champions: HexdataChampionRow[]
  augments: HexdataAugmentRow[]
}): ChampionDataOverview {
  const champions = [...input.champions].sort(
    (left, right) => (right.winRate ?? -1) - (left.winRate ?? -1)
  )
  const augments = [...input.augments].sort(
    (left, right) => (right.hexScore ?? right.winRate ?? -1) - (left.hexScore ?? left.winRate ?? -1)
  )
  return {
    metadata: metadata(input.meta),
    sections: {
      champions: champions.map((champion, index) => overviewItem(champion, index + 1)),
      ...(augments.length
        ? {
            augments: augments.map((augment, index): ChampionAugment => ({
              augmentId: augment.augmentId,
              tier: null,
              rank: index + 1,
              rankChange: null,
              performanceScore: augment.hexScore,
              performance: recommendation(augment),
              popularity: augment.pickRate,
              bestChampionIds: []
            }))
          }
        : {})
    }
  }
}

function labelToTier(label: string | undefined): number | null {
  switch (label) {
    case '强推':
      return 1
    case '可选':
      return 2
    case '观察':
      return 3
    case '谨慎':
      return 4
    case '避坑':
      return 5
    default:
      return null
  }
}

export function adaptHexdataDetails(
  detail: HexdataChampionDetail,
  meta: HexdataMeta
): ChampionDataDetails {
  const overview = adaptHexdataOverview({
    meta,
    champions: [detail.summary],
    augments: []
  })

  const itemBuilds: ChampionItemBuildSlot[] = []
  const featured = detail.featuredItemIds ?? []
  const trios = detail.terminalItemTrios ?? []

  const inferredHeroGames = (() => {
    if (detail.summary.games && detail.summary.games > 0) return detail.summary.games
    for (const item of detail.items) {
      if (item.pickRate && item.pickRate > 0 && item.games && item.games > 0) {
        return Math.round(item.games / item.pickRate)
      }
    }
    for (const trio of trios) {
      if (trio.pickRate && trio.pickRate > 0 && trio.games > 0) {
        return Math.round(trio.games / trio.pickRate)
      }
    }
    return null
  })()
  const derivedPickRate = (games: number | null | undefined) => {
    if (games == null || inferredHeroGames == null || inferredHeroGames <= 0 || games <= 0) {
      return null
    }
    return games / inferredHeroGames
  }

  const featuredRows = detail.featuredItems?.length
    ? detail.featuredItems
    : featured.map((itemId) => ({
        itemId,
        path: `/item/${itemId}`,
        name: null,
        winRate: null,
        games: null,
        pickRate: null,
        hexScore: null
      }))
  if (featuredRows.length) {
    itemBuilds.push({
      slot: 'starting',
      options: featuredRows.map((item) => ({
        itemIds: [item.itemId],
        performance: recommendation({
          games: item.games,
          winRate: item.winRate,
          pickRate: item.pickRate ?? derivedPickRate(item.games)
        })
      }))
    })
  }

  if (detail.bootItems?.length) {
    itemBuilds.push({
      slot: 'boots',
      options: detail.bootItems.slice(0, 6).map((item) => ({
        itemIds: [item.itemId],
        performance: recommendation({
          ...item,
          pickRate: item.pickRate ?? derivedPickRate(item.games)
        })
      }))
    })
  }

  if (trios.length) {
    itemBuilds.push({
      slot: 'core',
      options: trios.slice(0, 8).map((trio) => ({
        itemIds: trio.itemIds,
        performance: recommendation({
          games: trio.games,
          winRate: trio.winRate,
          pickRate: trio.pickRate ?? derivedPickRate(trio.games)
        })
      }))
    })
  } else if (detail.items.length) {
    itemBuilds.push({
      slot: 'core',
      options: detail.items.map((item) => ({
        itemIds: [item.itemId],
        performance: recommendation({
          ...item,
          pickRate: item.pickRate ?? derivedPickRate(item.games)
        })
      }))
    })
  }

  const augments = [...detail.augments].sort(
    (left, right) => (right.hexScore ?? right.winRate ?? -1) - (left.hexScore ?? left.winRate ?? -1)
  )

  return {
    metadata: metadata(meta),
    championId: detail.championId,
    summary: overview.sections.champions[0],
    sections: {
      ...(augments.length
        ? {
            augments: augments.map((augment, index) => ({
              augmentId: augment.augmentId,
              tier: labelToTier(detail.augmentLabels?.[augment.augmentId]),
              rank: augment.rank ?? index + 1,
              rankChange: null,
              performanceScore: augment.hexScore,
              performance: {
                ...recommendation(augment),
                rank: augment.rank ?? index + 1
              },
              popularity: augment.pickRate,
              bestChampionIds: [],
              ...(augment.stages?.length
                ? {
                    stageScores: Object.fromEntries(
                      augment.stages
                        .filter((stage) => stage.hexScore !== null)
                        .map((stage) => [stage.stage, stage.hexScore as number])
                    ),
                    stageStats: augment.stages
                  }
                : {})
            }))
          }
        : {}),
      ...(itemBuilds.length ? { itemBuilds } : {}),
      ...(detail.summonerSpells?.length ? { summonerSpells: detail.summonerSpells } : {})
    }
  }
}

export function hexdataDetailFromHeroAugmentItems(
  payload: unknown,
  summary?: HexdataChampionRow | null
): HexdataChampionDetail | null {
  const parsed = parseHexdataHeroAugmentItems(payload)
  if (!parsed) return null

  const augments: HexdataAugmentRow[] = parsed.augments.map((row: HexdataDerivedAugment) => ({
    augmentId: row.augmentId,
    path: `/augment/${row.augmentId}`,
    name: null,
    winRate: row.winRate,
    games: row.games,
    pickRate: row.pickRate,
    hexScore: row.hexScore,
    rank: row.rank
  }))

  const items: HexdataItemRow[] = parsed.overallItems.slice(0, 20).map((item) => ({
    itemId: item.itemId,
    path: `/item/${item.itemId}`,
    name: null,
    winRate: item.winRate,
    games: item.games || null,
    hexScore: null
  }))

  const bootItems: HexdataItemRow[] = parsed.bootItems.map((item) => ({
    itemId: item.itemId,
    path: `/item/${item.itemId}`,
    name: null,
    winRate: item.winRate,
    games: item.games,
    hexScore: null
  }))

  return {
    championId: parsed.championId,
    summary: summary ?? {
      championId: parsed.championId,
      path: `/hero/${parsed.championId}`,
      name: null,
      winRate: parsed.baselineWinRate,
      games: parsed.heroGames,
      pickRate: null,
      strengthTier: null
    },
    augments,
    items,
    augmentDeltas: Object.fromEntries(
      parsed.augments.map((row) => [row.augmentId, row.deltaWinRate])
    ),
    augmentLabels: Object.fromEntries(
      parsed.augments.map((row) => [row.augmentId, row.recommendationLabel])
    ),
    featuredItemIds: parsed.featuredItemIds,
    terminalItemTrios: parsed.terminalItemTrios,
    bootItems
  }
}
