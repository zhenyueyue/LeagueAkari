import { IAkariShardInitDispose, Shard } from '@shared/akari-shard'
import {
  CHAMPION_DATA_SOURCE_IDS,
  type ChampionDataPreferences,
  coerceChampionDataSourceId
} from '@shared/data-adapter/champion-data'
import { AramKitHttpApiAxiosHelper } from '@shared/http-api-axios-helper/aramkit'
import { ArammetaHttpApiAxiosHelper } from '@shared/http-api-axios-helper/arammeta'
import { ArammetaFileCache } from '@shared/http-api-axios-helper/arammeta/cache'
import { HaidoubangHttpApiAxiosHelper } from '@shared/http-api-axios-helper/haidoubang'
import { OpggHttpApiAxiosHelper } from '@shared/http-api-axios-helper/opgg'
import { Qq101HttpApiAxiosHelper } from '@shared/http-api-axios-helper/qq101'
import type { AxiosInstance } from 'axios'
import type { AxiosRetry } from 'axios-retry'
import { app } from 'electron'
import path from 'node:path'
import { z } from 'zod'

import { FeatureGatingMain } from '../feature-gating'
import { GameClientMain } from '../game-client'
import { AkariIpcMain } from '../ipc'
import { LeagueClientMain } from '../league-client'
import { type AkariLogger, LoggerFactoryMain } from '../logger-factory'
import { MobxUtilsMain } from '../mobx-utils'
import { NetworkMain } from '../network'
import type { NetworkAxiosFetchOptions } from '../network/axios-client'
import { SettingFactoryMain } from '../setting-factory'
import type { SetterSettingService } from '../setting-factory/setter-setting-service'
import {
  CHAMPION_DATA_ARAMKIT_FEATURE_GATE,
  CHAMPION_DATA_ARAMMETA_FEATURE_GATE,
  CHAMPION_DATA_HAIDOUBANG_FEATURE_GATE,
  CHAMPION_DATA_MAIN_NAMESPACE,
  CHAMPION_DATA_OPGG_FEATURE_GATE,
  CHAMPION_DATA_QQ101_FEATURE_GATE,
  type ChampionDataMainContext,
  resolveChampionDataSourceGateAvailability
} from './context'
import { ChampionDataIpcHandlers } from './ipc-handlers'
import { MayhemAugmentOfferController } from './mayhem-augment-offer-controller'
import { ChampionDataServiceController } from './service-controller'
import { ChampionDataMainSourceLoader } from './source-loader'
import { ChampionDataSettings, ChampionDataState } from './state'

const axiosRetry = require('axios-retry').default as AxiosRetry

const preferencesSchema: z.ZodType<ChampionDataPreferences> = z.object({
  mode: z.enum(['ranked', 'classic', 'aram', 'aram_mayhem', 'arena', 'nexus_blitz', 'urf']),
  position: z.enum(['all', 'top', 'jungle', 'middle', 'bottom', 'utility', 'none']),
  region: z.string().min(1),
  tier: z.union([z.string(), z.number()])
})

@Shard(ChampionDataMain.id)
export class ChampionDataMain implements IAkariShardInitDispose {
  static id = CHAMPION_DATA_MAIN_NAMESPACE

  public readonly settings = new ChampionDataSettings()
  public readonly state = new ChampionDataState()

  private readonly _logger: AkariLogger
  private readonly _settingService: SetterSettingService<ChampionDataSettings>
  private readonly _context: ChampionDataMainContext
  private readonly _opggHttpClient: AxiosInstance
  private readonly _qq101HttpClient: AxiosInstance
  private readonly _aramkitHttpClient: AxiosInstance
  private readonly _haidoubangHttpClient: AxiosInstance
  private readonly _sourceLoader: ChampionDataMainSourceLoader
  private readonly _service: ChampionDataServiceController
  private readonly _ipcHandlers: ChampionDataIpcHandlers
  private readonly _augmentOffers: MayhemAugmentOfferController

  constructor(
    private readonly _network: NetworkMain,
    private readonly _featureGating: FeatureGatingMain,
    private readonly _ipc: AkariIpcMain,
    private readonly _gameClient: GameClientMain,
    private readonly _leagueClient: LeagueClientMain,
    loggerFactory: LoggerFactoryMain,
    private readonly _mobxUtils: MobxUtilsMain,
    settingFactory: SettingFactoryMain
  ) {
    this._logger = loggerFactory.create(ChampionDataMain.id)
    this._settingService = settingFactory.register(
      ChampionDataMain.id,
      {
        preferredSource: {
          default: this.settings.preferredSource,
          schema: z.preprocess(coerceChampionDataSourceId, z.enum(CHAMPION_DATA_SOURCE_IDS))
        },
        arammetaRouteOrder: {
          default: this.settings.arammetaRouteOrder,
          schema: z.enum(['direct-first', 'proxy-first'])
        },
        mayhemAugmentHintEnabled: {
          default: this.settings.mayhemAugmentHintEnabled,
          schema: z.boolean()
        },
        preferences: { default: this.settings.preferences, schema: preferencesSchema }
      },
      this.settings
    )
    this._opggHttpClient = this._createHttpClient()
    this._qq101HttpClient = this._createHttpClient({
      Accept: 'application/json, text/plain, */*',
      Referer: 'https://101.qq.com/',
      'User-Agent': 'LeagueAkari'
    })
    this._aramkitHttpClient = this._createHttpClient(
      {
        Accept: 'application/json, text/plain, */*',
        Referer: 'https://aramkit.cn/',
        'User-Agent': 'LeagueAkari'
      },
      12_000
    )
    const opggApi = new OpggHttpApiAxiosHelper(this._opggHttpClient)
    const qq101Api = new Qq101HttpApiAxiosHelper(this._qq101HttpClient)
    const aramkitApi = new AramKitHttpApiAxiosHelper(this._aramkitHttpClient)
    const arammetaHeaders = {
      Accept: 'application/json, text/plain, */*',
      Referer: 'https://arammeta.com/zh-cn/',
      'User-Agent': 'LeagueAkari'
    }
    const arammetaFetch = { referrerPolicy: 'no-referrer' as const }
    const arammetaDirectClient = this._createDirectHttpClient(
      arammetaHeaders,
      20_000,
      arammetaFetch
    )
    const arammetaProxyClient = this._createHttpClient(
      arammetaHeaders,
      20_000,
      false,
      arammetaFetch
    )
    this._haidoubangHttpClient = this._createHttpClient(
      {
        Accept: 'application/json, text/plain, */*',
        Referer: 'https://haidoubang.com/',
        'User-Agent': 'LeagueAkari'
      },
      12_000
    )
    const arammetaApi = new ArammetaHttpApiAxiosHelper(
      { direct: arammetaDirectClient, proxy: arammetaProxyClient },
      new ArammetaFileCache(path.join(app.getPath('userData'), 'champion-data', 'arammeta')),
      () => this.settings.arammetaRouteOrder
    )
    const haidoubangApi = new HaidoubangHttpApiAxiosHelper(this._haidoubangHttpClient)
    this._sourceLoader = new ChampionDataMainSourceLoader(
      this._logger,
      opggApi,
      qq101Api,
      aramkitApi,
      arammetaApi,
      haidoubangApi
    )
    this._context = {
      namespace: ChampionDataMain.id,
      logger: this._logger,
      mobxUtils: this._mobxUtils,
      settings: this.settings,
      state: this.state,
      settingService: this._settingService
    }
    this._service = new ChampionDataServiceController(this._context, this._sourceLoader)
    this._ipcHandlers = new ChampionDataIpcHandlers(this._context, this._ipc, this._service)
    this._augmentOffers = new MayhemAugmentOfferController(
      this._logger,
      this.settings,
      this.state,
      this._gameClient,
      this._leagueClient,
      this._sourceLoader
    )
  }

  async onInit() {
    await this._settingService.applyToState()
    this._mobxUtils.propSync(ChampionDataMain.id, 'settings', this.settings, [
      'preferredSource',
      'arammetaRouteOrder',
      'mayhemAugmentHintEnabled',
      'preferences'
    ])
    this._mobxUtils.propSync(ChampionDataMain.id, 'state', this.state, [
      'availability',
      'lastEffectiveSource',
      'lastFallbackReason',
      'mayhemAugmentOffers'
    ])
    this._watchAvailability()
    this._ipcHandlers.register()
    this._augmentOffers.start()
  }

  async onDispose() {
    this._augmentOffers.stop()
    this._ipcHandlers.dispose()
  }

  loadOverview(query: Parameters<ChampionDataServiceController['loadOverview']>[0]) {
    return this._service.loadOverview(query)
  }

  loadPatches(query: Parameters<ChampionDataServiceController['loadPatches']>[0]) {
    return this._service.loadPatches(query)
  }

  loadDetails(
    query: Parameters<ChampionDataServiceController['loadDetails']>[0],
    championId: number
  ) {
    return this._service.loadDetails(query, championId)
  }

  private _createHttpClient(
    headers?: Record<string, string>,
    timeout = 8_000,
    retry = true,
    fetchOptions?: NetworkAxiosFetchOptions
  ) {
    const client = this._network.createAxiosClient({ timeout, headers }, fetchOptions)
    if (retry) this._addRetry(client)
    return client
  }

  private _createDirectHttpClient(
    headers?: Record<string, string>,
    timeout = 8_000,
    fetchOptions?: NetworkAxiosFetchOptions
  ) {
    return this._network.createDirectAxiosClient({ timeout, headers }, fetchOptions)
  }

  private _addRetry(client: AxiosInstance) {
    axiosRetry(client, {
      retries: 1,
      shouldResetTimeout: true,
      retryDelay: axiosRetry.exponentialDelay,
      retryCondition: axiosRetry.isNetworkOrIdempotentRequestError
    })
  }

  private _watchAvailability() {
    this._mobxUtils.reaction(
      () => {
        const opggConfigured = this._featureGating.hasConfiguredGate(
          CHAMPION_DATA_OPGG_FEATURE_GATE
        )
        const qq101Configured = this._featureGating.hasConfiguredGate(
          CHAMPION_DATA_QQ101_FEATURE_GATE
        )
        const aramkitConfigured = this._featureGating.hasConfiguredGate(
          CHAMPION_DATA_ARAMKIT_FEATURE_GATE
        )
        const arammetaConfigured = this._featureGating.hasConfiguredGate(
          CHAMPION_DATA_ARAMMETA_FEATURE_GATE
        )
        const haidoubangConfigured = this._featureGating.hasConfiguredGate(
          CHAMPION_DATA_HAIDOUBANG_FEATURE_GATE
        )
        const sourceGates = resolveChampionDataSourceGateAvailability({
          opggConfigured,
          qq101Configured,
          aramkitConfigured,
          arammetaConfigured,
          haidoubangConfigured,
          opggEnabled: this._featureGating.isEnabled(CHAMPION_DATA_OPGG_FEATURE_GATE, false),
          qq101Enabled: this._featureGating.isEnabled(CHAMPION_DATA_QQ101_FEATURE_GATE, false),
          aramkitEnabled: this._featureGating.isEnabled(CHAMPION_DATA_ARAMKIT_FEATURE_GATE, false),
          arammetaEnabled: this._featureGating.isEnabled(
            CHAMPION_DATA_ARAMMETA_FEATURE_GATE,
            false
          ),
          haidoubangEnabled: this._featureGating.isEnabled(
            CHAMPION_DATA_HAIDOUBANG_FEATURE_GATE,
            false
          )
        })
        return {
          preferredSource: this.settings.preferredSource,
          ...sourceGates
        }
      },
      ({ preferredSource, opgg, qq101, aramkit, arammeta, haidoubang }) => {
        this.state.setAvailability({
          preferredSource,
          sources: {
            opgg: { enabled: opgg },
            qq101: { enabled: qq101 },
            aramkit: { enabled: aramkit },
            arammeta: { enabled: arammeta },
            haidoubang: { enabled: haidoubang }
          }
        })
      },
      { fireImmediately: true }
    )
  }
}
