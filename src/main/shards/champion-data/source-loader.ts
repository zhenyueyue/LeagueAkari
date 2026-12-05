import {
  type ChampionDataDetails,
  type ChampionDataOverview,
  type ChampionDataQuery,
  type ChampionDataSourceId,
  type Qq101MayhemInput,
  type Qq101RankedDetailsInput,
  adaptAramKitDetails,
  adaptAramKitOverview,
  adaptArammetaDetails,
  adaptArammetaOverview,
  adaptHaidoubangDetails,
  adaptHaidoubangOverview,
  adaptHexdataDetails,
  adaptHexdataOverview,
  adaptOpggMayhemDetails,
  adaptOpggMayhemOverview,
  buildMayhemAramFallback,
  mergeMayhemAramFallback,
  adaptQq101ClassicOverview,
  adaptQq101MayhemDetails,
  adaptQq101MayhemOverview,
  adaptQq101RankedDetails,
  adaptQq101RankedOverview,
  parseQq101Build,
  parseQq101ClassicTierList,
  parseQq101Durations,
  parseQq101Matchups,
  parseQq101MayhemAugments,
  parseQq101MayhemChampionBuild,
  parseQq101MayhemChampions,
  parseQq101MayhemPairSynergies,
  parseQq101Patches,
  parseQq101Positions,
  parseQq101Runes,
  parseQq101SkillOrder,
  parseQq101SummonerSpells,
  parseQq101Synergies,
  parseQq101TierList,
  parseQq101TierStats,
  parseQq101Trend,
  toQq101ClassicPosition,
  toQq101Position,
  toQq101Tier
} from '@shared/data-adapter/champion-data'
import type {
  AramKitDataset,
  AramKitHttpApiAxiosHelper
} from '@shared/http-api-axios-helper/aramkit'
import type { ArammetaHttpApiAxiosHelper } from '@shared/http-api-axios-helper/arammeta'
import type { HaidoubangHttpApiAxiosHelper } from '@shared/http-api-axios-helper/haidoubang'
import type { HexdataHttpApiAxiosHelper } from '@shared/http-api-axios-helper/hexdata'
import type { OpggHttpApiAxiosHelper } from '@shared/http-api-axios-helper/opgg'
import type { Qq101HttpApiAxiosHelper, Qq101RiftQuery } from '@shared/http-api-axios-helper/qq101'
import type { OpggChampionApiMode, OpggRegion } from '@shared/types/opgg'
import { formatError } from '@shared/utils/errors'
import dayjs from 'dayjs'
import type { AkariLogger } from '../logger-factory'
import type { ChampionDataLoadOptions, ChampionDataSourceLoader } from './context'

const OPGG_VERSION_MODES = new Set<string>([
  'ranked',
  'flex',
  'aram',
  'arena',
  'nexus_blitz',
  'urf'
])

function toOpggChampionApiMode(mode: string): OpggChampionApiMode | null {
  return OPGG_VERSION_MODES.has(mode) ? (mode as OpggChampionApiMode) : null
}

export class ChampionDataMainSourceLoader implements ChampionDataSourceLoader {
  constructor(
    private readonly _logger: AkariLogger,
    private readonly _opggApi: OpggHttpApiAxiosHelper,
    private readonly _qq101Api: Qq101HttpApiAxiosHelper,
    private readonly _aramkitApi: AramKitHttpApiAxiosHelper,
    private readonly _arammetaApi: ArammetaHttpApiAxiosHelper,
    private readonly _haidoubangApi: HaidoubangHttpApiAxiosHelper,
    private readonly _hexdataApi: HexdataHttpApiAxiosHelper
  ) {}

  private async _qq101Patches(options: ChampionDataLoadOptions) {
    const response = await this._qq101Api.getPatches(options)
    return parseQq101Patches(response.data)
  }

  private async _latestQq101Patch(options: ChampionDataLoadOptions) {
    const patches = await this._qq101Patches(options)
    if (!patches[0]) throw new Error('QQ101 patch list is empty')
    return patches[0].name
  }

  private async _resolveQq101RiftQuery(
    query: ChampionDataQuery,
    options: ChampionDataLoadOptions
  ): Promise<Qq101RiftQuery> {
    return {
      patch: query.patch ?? (await this._latestQq101Patch(options)),
      tier: toQq101Tier(query.tier),
      position: toQq101Position(query.position)
    }
  }

  async loadPatches(
    source: ChampionDataSourceId,
    query: ChampionDataQuery,
    options: ChampionDataLoadOptions = {}
  ) {
    switch (source) {
      case 'opgg': {
        const mode = toOpggChampionApiMode(query.mode)
        if (!mode) return []
        const response = await this._opggApi.getChampionVersions(
          (query.region ?? 'global') as OpggRegion,
          mode,
          options
        )
        return response.data.data
      }
      case 'qq101': {
        if (query.mode === 'classic') return []
        const patches = await this._qq101Patches(options)
        return patches.map((patch) => patch.name)
      }
      case 'aramkit':
        return (await this._aramkitApi.getVersions(options)).map((version) => version.version)
      case 'arammeta':
        return []
      case 'haidoubang':
        return (await this._haidoubangApi.getIndex(options)).patches.map((patch) => patch.patch)
      case 'hexdata':
        return []
    }
  }

  async loadOverview(
    source: ChampionDataSourceId,
    query: ChampionDataQuery,
    options: ChampionDataLoadOptions = {}
  ) {
    switch (source) {
      case 'opgg':
        return this._loadOpggOverview(query, options)
      case 'qq101':
        return this._loadQq101Overview(query, options)
      case 'aramkit':
        return this._loadAramkitOverview(query, options)
      case 'arammeta':
        return this._loadArammetaOverview(query, options)
      case 'haidoubang':
        return this._loadHaidoubangOverview(query, options)
      case 'hexdata':
        return this._loadHexdataOverview(query, options)
    }
  }

  async loadDetails(
    source: ChampionDataSourceId,
    query: ChampionDataQuery,
    championId: number,
    options: ChampionDataLoadOptions = {}
  ) {
    switch (source) {
      case 'opgg':
        return this._loadOpggDetails(query, championId, options)
      case 'qq101':
        return this._loadQq101Details(query, championId, options)
      case 'aramkit':
        return this._loadAramkitDetails(query, championId, options)
      case 'arammeta':
        return this._loadArammetaDetails(query, championId, options)
      case 'haidoubang':
        return this._loadHaidoubangDetails(query, championId, options)
      case 'hexdata':
        return this._loadHexdataDetails(query, championId, options)
    }
  }

  private _aramKitDataset(query: ChampionDataQuery): AramKitDataset {
    return String(query.tier) === 'high' ? 'high' : 'all'
  }

  private async _loadAramkitOverview(
    query: ChampionDataQuery,
    options: ChampionDataLoadOptions
  ): Promise<ChampionDataOverview> {
    const dataset = this._aramKitDataset(query)
    const [champions, augments] = await Promise.allSettled([
      this._aramkitApi.getChampionRankings(query.patch, dataset, options),
      this._aramkitApi.getAugmentRankings(query.patch, dataset, options)
    ])
    if (champions.status === 'rejected') throw champions.reason
    this._logPartialFailure('ARAMKit augments', augments)
    return adaptAramKitOverview({
      version: champions.value.version,
      dataDate: champions.value.dataDate,
      champions: champions.value.rows,
      ...(augments.status === 'fulfilled' ? { augments: augments.value.rows } : {})
    })
  }

  private async _loadAramkitDetails(
    query: ChampionDataQuery,
    championId: number,
    options: ChampionDataLoadOptions
  ): Promise<ChampionDataDetails | null> {
    const result = await this._aramkitApi.getChampionDetail(
      query.patch,
      this._aramKitDataset(query),
      championId,
      options
    )
    if (!result) return null
    return this._withMayhemAramFallback(
      adaptAramKitDetails(result.detail, result.version, result.dataDate),
      championId,
      options
    )
  }

  private _arammetaOptions(query: ChampionDataQuery, options: ChampionDataLoadOptions) {
    return { ...options, bypassCache: query.bypassCache }
  }

  private async _loadArammetaOverview(query: ChampionDataQuery, options: ChampionDataLoadOptions) {
    const tierList = await this._arammetaApi.getTierList(this._arammetaOptions(query, options))
    return adaptArammetaOverview(tierList)
  }

  private async _loadArammetaDetails(
    query: ChampionDataQuery,
    championId: number,
    options: ChampionDataLoadOptions
  ) {
    const request = this._arammetaOptions(query, options)
    const [tierList, detail] = await Promise.all([
      this._arammetaApi.getTierList(request),
      this._arammetaApi.getChampionDetail(championId, request)
    ])
    if (!detail) return null
    return this._withMayhemAramFallback(
      adaptArammetaDetails(detail, tierList.patch),
      championId,
      options
    )
  }

  private async _loadHaidoubangOverview(
    query: ChampionDataQuery,
    options: ChampionDataLoadOptions
  ) {
    return adaptHaidoubangOverview(await this._haidoubangApi.getOverview(query.patch, options))
  }

  private async _loadHaidoubangDetails(
    query: ChampionDataQuery,
    championId: number,
    options: ChampionDataLoadOptions
  ) {
    const cohort = await this._haidoubangApi.getCohort(query.patch, championId, options)
    if (!cohort) return null
    const index = await this._haidoubangApi.getIndex(options)
    const patch = index.patches.find((item) => item.patch === query.patch) ?? index.patches[0]
    return this._withMayhemAramFallback(
      adaptHaidoubangDetails(cohort, patch.patch, patch.updatedAt),
      championId,
      options
    )
  }

  private async _loadOpggOverview(
    query: ChampionDataQuery,
    options: ChampionDataLoadOptions
  ): Promise<ChampionDataOverview> {
    if (query.mode === 'aram_mayhem') {
      const response = await this._opggApi.getAramMayhemTiers(options)
      return adaptOpggMayhemOverview(response.data, { dataDate: null })
    }

    throw new Error('OP.GG non-mayhem overview is served by the secondary-window protocol')
  }

  private async _loadOpggDetails(
    query: ChampionDataQuery,
    championId: number,
    options: ChampionDataLoadOptions
  ): Promise<ChampionDataDetails | null> {
    if (query.mode === 'aram_mayhem') {
      const [tiers, augments] = await Promise.all([
        this._opggApi.getAramMayhemTiers(options),
        this._opggApi.getAramMayhemChampionAugments(championId, options)
      ])
      const tierItem = tiers.data.data.find((item) => item.champion_id === championId)
      if (!tierItem) return null
      return this._withMayhemAramFallback(
        adaptOpggMayhemDetails(tierItem, augments.data, { dataDate: null }),
        championId,
        options
      )
    }

    throw new Error('OP.GG non-mayhem details are served by the secondary-window protocol')
  }

  private async _loadQq101Overview(
    query: ChampionDataQuery,
    options: ChampionDataLoadOptions
  ): Promise<ChampionDataOverview> {
    if (query.mode === 'classic') {
      const position = toQq101ClassicPosition(query.position)
      const response = await this._qq101Api.getClassicTierList(position, options)
      return adaptQq101ClassicOverview(parseQq101ClassicTierList(response.data, position))
    }

    if (query.mode === 'ranked') {
      const riftQuery = await this._resolveQq101RiftQuery(query, options)
      let response = await this._qq101Api.getTierList(riftQuery, options)
      let result = parseQq101TierList(response.data, riftQuery.patch)
      if (result.champions.length === 0 && !query.patch) {
        const patches = await this._qq101Patches(options)
        if (patches[1]) {
          response = await this._qq101Api.getTierList(
            { ...riftQuery, patch: patches[1].name },
            options
          )
          result = parseQq101TierList(response.data, patches[1].name)
        }
      }
      return adaptQq101RankedOverview(result)
    }

    const date = dayjs().subtract(1, 'day').format('YYYYMMDD')
    const [champions, augments, synergies] = await Promise.allSettled([
      this._qq101Api.getMayhemChampions(date, options),
      this._qq101Api.getMayhemAugments(options),
      this._qq101Api.getMayhemPairSynergies(
        { championId: 255, firstRole: 'all', secondRole: 'all' },
        options
      )
    ])
    if (champions.status === 'rejected') throw champions.reason
    this._logPartialFailure('QQ101 Mayhem augments', augments)
    this._logPartialFailure('QQ101 Mayhem synergies', synergies)
    const parsedChampions = parseQq101MayhemChampions(champions.value.data, date)
    const parsedAugments =
      augments.status === 'fulfilled'
        ? parseQq101MayhemAugments(augments.value.data, date)
        : null
    const parsedSynergies =
      synergies.status === 'fulfilled'
        ? parseQq101MayhemPairSynergies(synergies.value.data)
        : null
    const input: Qq101MayhemInput = {
      date: parsedChampions.date,
      champions: parsedChampions.champions,
      ...(parsedAugments ? { augments: parsedAugments.augments } : {}),
      ...(parsedSynergies ? { synergies: parsedSynergies.synergies } : {})
    }
    return adaptQq101MayhemOverview(input)
  }

  private async _loadQq101Details(
    query: ChampionDataQuery,
    championId: number,
    options: ChampionDataLoadOptions
  ): Promise<ChampionDataDetails | null> {
    if (query.mode === 'classic') return null

    if (query.mode === 'aram_mayhem') {
      const date = dayjs().subtract(1, 'day').format('YYYYMMDD')
      const [champions, augments, build] = await Promise.allSettled([
        this._qq101Api.getMayhemChampions(date, options),
        this._qq101Api.getMayhemAugments(options),
        this._qq101Api.getMayhemDetails(championId, options)
      ])
      if (champions.status === 'rejected') throw champions.reason
      this._logPartialFailure('QQ101 Mayhem augments', augments)
      this._logPartialFailure('QQ101 Mayhem champion build', build)
      const parsedChampions = parseQq101MayhemChampions(champions.value.data, date)
      const parsedAugments =
        augments.status === 'fulfilled'
          ? parseQq101MayhemAugments(augments.value.data, date)
          : null
      const parsedBuild =
        build.status === 'fulfilled' ? parseQq101MayhemChampionBuild(build.value.data) : null
      return adaptQq101MayhemDetails(
        {
          date: parsedChampions.date,
          champions: parsedChampions.champions,
          ...(parsedAugments ? { augments: parsedAugments.augments } : {})
        },
        championId,
        parsedBuild
      )
    }

    const riftQuery = await this._resolveQq101RiftQuery(query, options)
    const overviewResponse = await this._qq101Api.getTierList(riftQuery, options)
    const overview = parseQq101TierList(overviewResponse.data, riftQuery.patch)
    const champion = overview.champions.find((item) => item.championId === championId)
    if (!champion) return null

    const results = await Promise.allSettled([
      this._qq101Api.getMatchups(riftQuery, championId, options),
      this._qq101Api.getSynergies(riftQuery, championId, options),
      this._qq101Api.getSummonerSpells(riftQuery, championId, options),
      this._qq101Api.getSkillOrder(riftQuery, championId, options),
      this._qq101Api.getBuild(riftQuery, championId, options),
      this._qq101Api.getRunes(riftQuery, championId, options),
      this._qq101Api.getPositions(riftQuery, championId, options),
      this._qq101Api.getTrend(riftQuery, championId, options),
      this._qq101Api.getTierStats(riftQuery, championId, options),
      this._qq101Api.getDurations(riftQuery, championId, options)
    ] as const)
    const labels = [
      'matchups',
      'synergies',
      'summoner spells',
      'skill order',
      'build',
      'runes',
      'positions',
      'trend',
      'tier stats',
      'durations'
    ]
    results.forEach((result, index) => this._logPartialFailure(`QQ101 ${labels[index]}`, result))
    const body = (index: number) =>
      results[index].status === 'fulfilled'
        ? (results[index] as PromiseFulfilledResult<{ data: unknown }>).value.data
        : undefined
    const matchupsBody = body(0)
    const synergiesBody = body(1)
    const spellsBody = body(2)
    const skillsBody = body(3)
    const buildBody = body(4)
    const runesBody = body(5)
    const positionsBody = body(6)
    const trendBody = body(7)
    const tiersBody = body(8)
    const durationsBody = body(9)
    const matchups = matchupsBody === undefined ? undefined : parseQq101Matchups(matchupsBody, championId)
    const synergies = synergiesBody === undefined ? undefined : parseQq101Synergies(synergiesBody, championId)
    const spells = spellsBody === undefined ? undefined : parseQq101SummonerSpells(spellsBody, championId)
    const skills = skillsBody === undefined ? undefined : parseQq101SkillOrder(skillsBody, championId)
    const build = buildBody === undefined ? undefined : parseQq101Build(buildBody, championId)
    const runes = runesBody === undefined ? undefined : parseQq101Runes(runesBody, championId)
    const positions = positionsBody === undefined ? undefined : parseQq101Positions(positionsBody, championId)
    const trend = trendBody === undefined ? undefined : parseQq101Trend(trendBody, championId)
    const tiers = tiersBody === undefined ? undefined : parseQq101TierStats(tiersBody, championId)
    const durations = durationsBody === undefined ? undefined : parseQq101Durations(durationsBody, championId)
    const input: Qq101RankedDetailsInput = {
      date: overview.date,
      patch: overview.patch,
      champion,
      ...(matchups
        ? { matchups: { favorable: matchups.favorable, unfavorable: matchups.unfavorable } }
        : {}),
      ...(synergies ? { synergies: synergies.synergies } : {}),
      ...(spells ? { summonerSpells: spells.recommendations } : {}),
      ...(skills ? { abilityBuild: skills } : {}),
      ...(build ? { itemBuild: build } : {}),
      ...(runes ? { runes } : {}),
      ...(positions ? { positions: positions.positions } : {}),
      ...(trend ? { trends: trend.points } : {}),
      ...(tiers ? { tiers: tiers.tiers } : {}),
      ...(durations ? { durations: durations.durations } : {})
    }
    return adaptQq101RankedDetails(input)
  }

  /**
   * Same documented fallback OP.GG uses for Mayhem: fill missing spells / skills / items from
   * ARAM Emerald+. Source-native sections always win.
   */
  private async _loadMayhemAramFallback(
    championId: number,
    options: ChampionDataLoadOptions
  ) {
    try {
      const response = await this._opggApi.getAramChampion('global', championId, {
        tier: 'emerald_plus',
        signal: options.signal
      })
      return buildMayhemAramFallback(response.data.data)
    } catch (error) {
      if (options.signal?.aborted) throw error
      this._logger.warn(
        `Failed to load OP.GG ARAM Emerald+ fallback for Mayhem champion ${championId}`,
        formatError(error)
      )
      return null
    }
  }

  private async _withMayhemAramFallback(
    details: ChampionDataDetails,
    championId: number,
    options: ChampionDataLoadOptions
  ) {
    const needsFallback =
      !(details.sections.summonerSpells && details.sections.summonerSpells.length) ||
      !(details.sections.abilityBuilds && details.sections.abilityBuilds.length) ||
      !(details.sections.itemBuilds && details.sections.itemBuilds.some((slot) => slot.slot === 'starting')) ||
      !(details.sections.itemBuilds && details.sections.itemBuilds.some((slot) => slot.slot === 'core'))

    if (!needsFallback) return details
    return mergeMayhemAramFallback(details, await this._loadMayhemAramFallback(championId, options))
  }

  private async _loadHexdataOverview(
    _query: ChampionDataQuery,
    options: ChampionDataLoadOptions
  ): Promise<ChampionDataOverview> {
    const [meta, champions, augments] = await Promise.all([
      this._hexdataApi.getMeta(options),
      this._hexdataApi.getHeroes(options),
      this._hexdataApi.getAugments(options).catch((error) => {
        if (options.signal?.aborted) throw error
        this._logger.warn('Hexdata augments failed; continuing without them', formatError(error))
        return []
      })
    ])
    return adaptHexdataOverview({ meta, champions, augments })
  }

  private async _loadHexdataDetails(
    _query: ChampionDataQuery,
    championId: number,
    options: ChampionDataLoadOptions
  ) {
    const [meta, detail] = await Promise.all([
      this._hexdataApi.getMeta(options),
      this._hexdataApi.getChampionDetail(championId, options)
    ])
    if (!detail) return null
    return this._withMayhemAramFallback(adaptHexdataDetails(detail, meta), championId, options)
  }

    private _logPartialFailure(label: string, result: PromiseSettledResult<unknown>) {
    if (result.status === 'rejected') {
      this._logger.warn(`${label} failed; continuing with partial data`, formatError(result.reason))
    }
  }
}
