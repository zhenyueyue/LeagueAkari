import { Dep, IAkariShardInitDispose, Shard } from '@shared/akari-shard'
import { AramKitHttpApiAxiosHelper } from '@shared/http-api-axios-helper/aramkit'
import { ArammetaHttpApiAxiosHelper } from '@shared/http-api-axios-helper/arammeta'
import { ArammetaFileCache } from '@shared/http-api-axios-helper/arammeta/cache'
import { HaidoubangHttpApiAxiosHelper } from '@shared/http-api-axios-helper/haidoubang'
import { HexdataHttpApiAxiosHelper } from '@shared/http-api-axios-helper/hexdata'
import { OpggHttpApiAxiosHelper } from '@shared/http-api-axios-helper/opgg'
import { Qq101HttpApiAxiosHelper } from '@shared/http-api-axios-helper/qq101'
import { championDataAutomationSettingsSchema } from '@shared/shards/champion-data/automation'
import {
  championDataSourcePreferencesSchema,
  isChampionDataSourceAllowed
} from '@shared/shards/champion-data/source-preferences'
import type {
  OpggChampionDataPreferences,
  Qq101ChampionDataPreferences
} from '@shared/types/champion-data'
import {
  OPGG_CHAMPION_DATA_MODES,
  OPGG_RANKED_POSITIONS,
  OPGG_REGIONS,
  OPGG_TIER_FILTERS
} from '@shared/types/opgg'
import { app } from 'electron'
import path from 'node:path'
import * as rax from 'retry-axios'
import { z } from 'zod'

import { AkariProtocolMain } from '../akari-protocol'
import { FeatureGatingMain } from '../feature-gating'
import { GameClientMain } from '../game-client'
import { AkariIpcMain } from '../ipc'
import { LeagueClientMain } from '../league-client'
import { type AkariLogger, LoggerFactoryMain } from '../logger-factory'
import { MobxUtilsMain } from '../mobx-utils'
import { NetworkMain } from '../network'
import { closeResponseStreamBeforeRetry } from '../network/axios-client'
import { SettingFactoryMain } from '../setting-factory'
import type { SetterSettingService } from '../setting-factory/setter-setting-service'
import type { WindowManagerMain } from '../window-manager'
import { WINDOW_MANAGER_MAIN_NAMESPACE } from '../window-manager/context'
import {
  CHAMPION_DATA_ARAMKIT_FEATURE_GATE,
  CHAMPION_DATA_ARAMMETA_FEATURE_GATE,
  CHAMPION_DATA_HAIDOUBANG_FEATURE_GATE,
  CHAMPION_DATA_HEXDATA_FEATURE_GATE,
  CHAMPION_DATA_MAIN_NAMESPACE,
  CHAMPION_DATA_OPGG_FEATURE_GATE,
  CHAMPION_DATA_OPGG_NAMESPACE,
  CHAMPION_DATA_QQ101_FEATURE_GATE,
  CHAMPION_DATA_QQ101_NAMESPACE,
  type ChampionDataMainContext
} from './context'
import { ChampionDataIpcHandlers } from './ipc-handlers'
import { MayhemAugmentOfferController } from './mayhem-augment-offer-controller'
import { ChampionDataProtocolController } from './protocol-controller'
import { ChampionDataServiceController } from './service-controller'
import { ChampionDataMainSourceLoader } from './source-loader'
import { ChampionDataSettings, ChampionDataState } from './state'

const opggPreferencesSchema: z.ZodType<OpggChampionDataPreferences> = z.object({
  mode: z.enum(OPGG_CHAMPION_DATA_MODES),
  position: z.enum(['all', ...OPGG_RANKED_POSITIONS]),
  region: z.enum(OPGG_REGIONS),
  tier: z.enum(OPGG_TIER_FILTERS)
})

const qq101PreferencesSchema: z.ZodType<Qq101ChampionDataPreferences> = z.object({
  mode: z.enum(['ranked', 'classic', 'aram', 'aram_mayhem']),
  position: z.enum(['all', 'top', 'jungle', 'middle', 'bottom', 'utility']),
  patch: z.string().min(1).nullable(),
  tier: z.number().int()
})

@Shard(ChampionDataMain.id)
export class ChampionDataMain implements IAkariShardInitDispose {
  static id = CHAMPION_DATA_MAIN_NAMESPACE

  public readonly settings = new ChampionDataSettings()
  public readonly state: ChampionDataState

  private readonly _logger: AkariLogger
  private readonly _settingService: SetterSettingService<ChampionDataSettings>
  private readonly _context: ChampionDataMainContext
  private readonly _ipcHandlers: ChampionDataIpcHandlers
  private readonly _sourceLoader: ChampionDataMainSourceLoader
  private readonly _service: ChampionDataServiceController
  private readonly _augmentOffers: MayhemAugmentOfferController
  private readonly _haidoubangApi: HaidoubangHttpApiAxiosHelper
  private readonly _hexdataApi: HexdataHttpApiAxiosHelper
  private readonly _protocolController: ChampionDataProtocolController

  constructor(
    private readonly _network: NetworkMain,
    private readonly _protocol: AkariProtocolMain,
    private readonly _featureGating: FeatureGatingMain,
    private readonly _ipc: AkariIpcMain,
    private readonly _gameClient: GameClientMain,
    private readonly _leagueClient: LeagueClientMain,
    loggerFactory: LoggerFactoryMain,
    private readonly _mobxUtils: MobxUtilsMain,
    settingFactory: SettingFactoryMain,
    // Declared by id: window-manager -> augment-advisor -> champion-data is an import cycle, so the
    // bundled build can evaluate this module before WindowManagerMain exists and emit Object
    // instead of the class in design:paramtypes, leaving this argument undefined.
    @Dep(WINDOW_MANAGER_MAIN_NAMESPACE) windowManager: WindowManagerMain
  ) {
    this.state = new ChampionDataState(this.settings, windowManager.secondaryWindow)

    this._logger = loggerFactory.create(ChampionDataMain.id)
    this._settingService = settingFactory.register(
      ChampionDataMain.id,
      {
        automation: {
          default: this.settings.automation,
          schema: championDataAutomationSettingsSchema
        },
        sourcePreferences: {
          default: this.settings.sourcePreferences,
          schema: championDataSourcePreferencesSchema
        },
        flashPosition: {
          default: this.settings.flashPosition,
          schema: z.enum(['auto', 'd', 'f'])
        },
        opggPreferences: {
          default: this.settings.opggPreferences,
          schema: opggPreferencesSchema
        },
        qq101Preferences: {
          default: this.settings.qq101Preferences,
          schema: qq101PreferencesSchema
        },
        arammetaRouteOrder: {
          default: this.settings.arammetaRouteOrder,
          schema: z.enum(['direct-first', 'proxy-first'])
        },
        mayhemAugmentHintEnabled: {
          default: this.settings.mayhemAugmentHintEnabled,
          schema: z.boolean()
        },
        hexdataSessionCookie: {
          default: this.settings.hexdataSessionCookie,
          schema: z.string().max(8192)
        }
      },
      this.settings
    )

    const opggApi = new OpggHttpApiAxiosHelper(this._createHttpClient())
    const qq101Api = new Qq101HttpApiAxiosHelper(
      this._createHttpClient({
        headers: {
          Accept: 'application/json, text/plain, */*',
          Referer: 'https://101.qq.com/',
          'User-Agent': 'LeagueAkari'
        }
      })
    )
    const aramkitApi = new AramKitHttpApiAxiosHelper(
      this._createHttpClient({
        timeout: 12_000,
        headers: {
          Accept: 'application/json, text/plain, */*',
          Referer: 'https://aramkit.cn/',
          'User-Agent': 'LeagueAkari'
        }
      })
    )
    const arammetaHeaders = {
      Accept: 'application/json, text/plain, */*',
      Referer: 'https://arammeta.com/zh-cn/',
      'User-Agent': 'LeagueAkari'
    }
    const arammetaFetch = { referrerPolicy: 'no-referrer' as const }
    const arammetaDirectClient = this._network.createDirectAxiosClient(
      { timeout: 20_000, headers: arammetaHeaders },
      arammetaFetch
    )
    const arammetaProxyClient = this._network.createAxiosClient(
      { timeout: 20_000, headers: arammetaHeaders },
      arammetaFetch
    )
    const haidoubangApi = new HaidoubangHttpApiAxiosHelper(
      this._createHttpClient({
        timeout: 12_000,
        headers: {
          Accept: 'application/json, text/plain, */*',
          Referer: 'https://haidoubang.com/',
          'User-Agent': 'LeagueAkari'
        }
      })
    )
    this._hexdataApi = new HexdataHttpApiAxiosHelper(
      this._createHttpClient({
        timeout: 15_000,
        headers: {
          Accept: 'text/html,application/json;q=0.9,*/*;q=0.8',
          Referer: 'https://hexdata.com.cn/',
          'User-Agent': 'LeagueAkari'
        }
      }),
      () => this.settings.hexdataSessionCookie
    )
    const arammetaApi = new ArammetaHttpApiAxiosHelper(
      { direct: arammetaDirectClient, proxy: arammetaProxyClient },
      new ArammetaFileCache(path.join(app.getPath('userData'), 'champion-data', 'arammeta')),
      () => this.settings.arammetaRouteOrder
    )

    this._haidoubangApi = haidoubangApi
    this._sourceLoader = new ChampionDataMainSourceLoader(
      this._logger,
      opggApi,
      qq101Api,
      aramkitApi,
      arammetaApi,
      haidoubangApi,
      this._hexdataApi
    )

    this._context = {
      namespace: ChampionDataMain.id,
      featureGating: this._featureGating,
      logger: this._logger,
      settingService: this._settingService,
      settings: this.settings,
      state: this.state
    }

    this._service = new ChampionDataServiceController(this._context, this._sourceLoader)
    this._protocolController = new ChampionDataProtocolController(
      this._context,
      this._protocol,
      this._network
    )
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
    this._watchFeatureGates()

    this._mobxUtils.propSync(ChampionDataMain.id, 'settings', this.settings, [
      'automation',
      'sourcePreferences',
      'flashPosition',
      'opggPreferences',
      'qq101Preferences',
      'arammetaRouteOrder',
      'mayhemAugmentHintEnabled',
      'hexdataSessionCookie'
    ])
    this._mobxUtils.propSync(CHAMPION_DATA_OPGG_NAMESPACE, 'state', this.state.opgg, 'enabled')
    this._mobxUtils.propSync(CHAMPION_DATA_QQ101_NAMESPACE, 'state', this.state.qq101, 'enabled')
    this._mobxUtils.propSync(ChampionDataMain.id, 'state', this.state, [
      'availability',
      'lastEffectiveSource',
      'lastFallbackReason',
      'mayhemAugmentOffers'
    ])
    this._mobxUtils.propSync(
      ChampionDataMain.id,
      'automationStatus',
      this.state,
      'canAutoApplyRunes'
    )

    this._mobxUtils.reaction(
      () => this.settings.hexdataSessionCookie,
      () => this._hexdataApi.clearCaches()
    )

    this._ipcHandlers.register()
    this._protocolController.register()
    this._augmentOffers.start()
  }

  async onDispose() {
    this._augmentOffers.stop()
    this._ipcHandlers.dispose()
    this._protocolController.unregister()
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

  /**
   * Prefer Hexdata authenticated augment-pair interactions when a local session cookie is set and
   * `augmentIds` are provided; otherwise fall back to 海斗榜 per-champion 海克斯联动.
   * Never logs cookie values.
   */
  async loadAugmentPairSynergy(
    championId: number,
    options: { signal?: AbortSignal; augmentIds?: number[] } = {}
  ) {
    const augmentIds = [...new Set((options.augmentIds ?? []).filter((id) => id > 0))].slice(0, 24)
    if (this._hexdataApi.hasSessionCookie() && augmentIds.length) {
      try {
        const lists = await Promise.all(
          augmentIds.map((id) =>
            this._hexdataApi.getAugmentPairs(id, { signal: options.signal }).catch(() => [])
          )
        )
        const seen = new Set<string>()
        const pairs = lists.flat().filter((pair) => {
          const key = `${pair.augmentA}:${pair.augmentB}`
          if (seen.has(key)) return false
          seen.add(key)
          return true
        })
        if (pairs.length) {
          return {
            patch: 'hexdata',
            championId,
            method: 'hexdata-interaction',
            pairs
          }
        }
      } catch (error) {
        // Fall through to 海斗榜; cookie/network issues must not block the overlay.
        if (options.signal?.aborted) throw error
      }
    }
    return this._haidoubangApi.getPairSynergy(undefined, championId, options)
  }

  private _createHttpClient(defaults: Parameters<NetworkMain['createAxiosClient']>[0] = {}) {
    const http = this._network.createAxiosClient({
      timeout: 8_000,
      ...defaults,
      raxConfig: { retry: 1, onRetryAttempt: closeResponseStreamBeforeRetry }
    })
    rax.attach(http)
    return http
  }

  private _watchFeatureGates() {
    const bind = (
      gate: string,
      source: 'opgg' | 'qq101' | 'aramkit' | 'arammeta' | 'haidoubang' | 'hexdata'
    ) => {
      this._mobxUtils.reaction(
        () => this._featureGating.getEvaluation(gate, true),
        (evaluation) => {
          const enabled = isChampionDataSourceAllowed(evaluation)
          if (source === 'opgg') this.state.opgg.enabled = enabled
          if (source === 'qq101') this.state.qq101.enabled = enabled
          this.state.setAvailability({
            preferredSource: this.settings.preferredSource,
            sources: {
              ...this.state.availability.sources,
              [source]: { enabled }
            }
          })
        },
        { fireImmediately: true }
      )
    }

    bind(CHAMPION_DATA_OPGG_FEATURE_GATE, 'opgg')
    bind(CHAMPION_DATA_QQ101_FEATURE_GATE, 'qq101')
    bind(CHAMPION_DATA_ARAMKIT_FEATURE_GATE, 'aramkit')
    bind(CHAMPION_DATA_ARAMMETA_FEATURE_GATE, 'arammeta')
    bind(CHAMPION_DATA_HAIDOUBANG_FEATURE_GATE, 'haidoubang')
    bind(CHAMPION_DATA_HEXDATA_FEATURE_GATE, 'hexdata')
  }
}
