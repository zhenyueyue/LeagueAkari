import { AkariProtocolRenderer } from '@renderer-shared/shards/akari-protocol'
import { AkariIpcRenderer } from '@renderer-shared/shards/ipc'
import { LoggerRenderer } from '@renderer-shared/shards/logger'
import { PiniaMobxUtilsRenderer } from '@renderer-shared/shards/pinia-mobx-utils'
import { Dep, IAkariShardInitDispose, Shard } from '@shared/akari-shard'
import type { ChampionDataAutomationSettings } from '@shared/shards/champion-data/automation'
import type { ChampionDataSourcePreferences, FlashPosition } from '@shared/types/champion-data'
import type {
  ChampionDataQuery,
  ChampionDataSourceId
} from '@shared/data-adapter/champion-data'
import type { ArammetaRouteOrder } from '@shared/http-api-axios-helper/arammeta'

import {
  CHAMPION_DATA_MAIN_NAMESPACE,
  CHAMPION_DATA_RENDERER_NAMESPACE,
  type ChampionDataRendererContext
} from './context'
import { createChampionDataApis } from './http-api'
import { ChampionDataRendererLoader } from './data-loader'
import { syncChampionDataState } from './state-sync'
import type { ChampionDataRendererRequestOptions } from './context'

@Shard(ChampionDataRenderer.id)
export class ChampionDataRenderer implements IAkariShardInitDispose {
  static id = CHAMPION_DATA_RENDERER_NAMESPACE

  public readonly context: ChampionDataRendererContext
  public readonly api: ReturnType<typeof createChampionDataApis>
  private readonly _loader: ChampionDataRendererLoader

  constructor(
    @Dep(AkariIpcRenderer) ipc: AkariIpcRenderer,
    @Dep(PiniaMobxUtilsRenderer) piniaMobxUtils: PiniaMobxUtilsRenderer,
    @Dep(AkariProtocolRenderer) protocol: AkariProtocolRenderer,
    @Dep(LoggerRenderer) logger: LoggerRenderer
  ) {
    this.context = { ipc, piniaMobxUtils, logger }
    this.api = createChampionDataApis(protocol)
    this._loader = new ChampionDataRendererLoader(this.context)
  }

  async onInit() {
    await syncChampionDataState(this.context)
  }

  async onDispose() {}

  setAutomation(settings: ChampionDataAutomationSettings): Promise<void> {
    return this.context.ipc.call(CHAMPION_DATA_MAIN_NAMESPACE, 'setAutomation', settings)
  }

  setFlashPosition(value: FlashPosition): Promise<void> {
    return this.context.ipc.call(CHAMPION_DATA_MAIN_NAMESPACE, 'setFlashPosition', value)
  }

  setSourcePreferences(preferences: ChampionDataSourcePreferences): Promise<void> {
    return this.context.ipc.call(CHAMPION_DATA_MAIN_NAMESPACE, 'setSourcePreferences', preferences)
  }

  loadPatches(query: ChampionDataQuery, options?: ChampionDataRendererRequestOptions) {
    return this._loader.loadPatches(query, options)
  }

  loadOverview(query: ChampionDataQuery, options?: ChampionDataRendererRequestOptions) {
    return this._loader.loadOverview(query, options)
  }

  loadDetails(
    query: ChampionDataQuery,
    championId: number,
    options?: ChampionDataRendererRequestOptions
  ) {
    return this._loader.loadDetails(query, championId, options)
  }

  setPreferredSource(source: ChampionDataSourceId) {
    return this.context.ipc.call(CHAMPION_DATA_MAIN_NAMESPACE, 'setPreferredSource', source)
  }

  setArammetaRouteOrder(order: ArammetaRouteOrder) {
    return this.context.ipc.call(CHAMPION_DATA_MAIN_NAMESPACE, 'setArammetaRouteOrder', order)
  }

  setHexdataSessionCookie(cookie: string) {
    return this.context.ipc.call(
      CHAMPION_DATA_MAIN_NAMESPACE,
      'setHexdataSessionCookie',
      cookie
    )
  }

  setMayhemAugmentHintEnabled(enabled: boolean) {
    return this.context.ipc.call(
      CHAMPION_DATA_MAIN_NAMESPACE,
      'setMayhemAugmentHintEnabled',
      enabled
    )
  }
}
