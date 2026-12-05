import type { ChampionDataAutomationSettings } from '@shared/shards/champion-data/automation'
import type {
  ChampionDataQuery,
  ChampionDataSourceId
} from '@shared/data-adapter/champion-data'
import type { ArammetaRouteOrder } from '@shared/http-api-axios-helper/arammeta'
import type {
  ChampionDataSourcePreferences,
  FlashPosition,
  OpggChampionDataPreferences,
  Qq101ChampionDataPreferences
} from '@shared/types/champion-data'
import { CHAMPION_DATA_CAPABILITIES } from '@shared/data-adapter/champion-data'

import type { AkariIpcMain } from '../ipc'
import type { ChampionDataMainContext, ChampionDataService } from './context'
import { ChampionDataRequestController } from './request-controller'

export class ChampionDataIpcHandlers {
  private readonly _requests = new ChampionDataRequestController()

  constructor(
    private readonly _context: ChampionDataMainContext,
    private readonly _ipc: AkariIpcMain,
    private readonly _service: ChampionDataService
  ) {}

  register() {
    const { namespace, settingService, state } = this._context

    this._ipc.onCall(
      namespace,
      'setAutomation',
      (_, value: ChampionDataAutomationSettings) => settingService.set('automation', value)
    )
    this._ipc.onCall(
      namespace,
      'setSourcePreferences',
      (_, value: ChampionDataSourcePreferences) => settingService.set('sourcePreferences', value)
    )
    this._ipc.onCall(
      namespace,
      'setOpggPreferences',
      (_, value: OpggChampionDataPreferences) => settingService.set('opggPreferences', value)
    )
    this._ipc.onCall(namespace, 'setFlashPosition', (_, value: FlashPosition) =>
      settingService.set('flashPosition', value)
    )
    this._ipc.onCall(
      namespace,
      'setQq101Preferences',
      (_, value: Qq101ChampionDataPreferences) => settingService.set('qq101Preferences', value)
    )

    this._ipc.onCall(namespace, 'getAvailability', () => state.availability)
    this._ipc.onCall(namespace, 'getCapabilities', () => CHAMPION_DATA_CAPABILITIES)
    this._ipc.onCall(
      namespace,
      'loadPatches',
      (event, requestId: string, query: ChampionDataQuery) =>
        this._requests.run(event.sender.id, requestId, (signal) =>
          this._service.loadPatches(query, { signal })
        )
    )
    this._ipc.onCall(
      namespace,
      'loadOverview',
      (event, requestId: string, query: ChampionDataQuery) =>
        this._requests.run(event.sender.id, requestId, (signal) =>
          this._service.loadOverview(query, { signal })
        )
    )
    this._ipc.onCall(
      namespace,
      'loadDetails',
      (event, requestId: string, query: ChampionDataQuery, championId: number) =>
        this._requests.run(event.sender.id, requestId, (signal) =>
          this._service.loadDetails(query, championId, { signal })
        )
    )
    this._ipc.onCall(namespace, 'cancelRequest', (event, requestId: string) =>
      this._requests.cancel(event.sender.id, requestId)
    )
    this._ipc.onCall(namespace, 'setPreferredSource', async (_, source: ChampionDataSourceId) => {
      const preferences = this._context.settings.sourcePreferences
      await settingService.set('sourcePreferences', { ...preferences, defaultSource: source })
    })
    this._ipc.onCall(
      namespace,
      'setArammetaRouteOrder',
      async (_, order: ArammetaRouteOrder) => {
        await settingService.set('arammetaRouteOrder', order)
      }
    )
    this._ipc.onCall(namespace, 'setMayhemAugmentHintEnabled', async (_, enabled: boolean) => {
      await settingService.set('mayhemAugmentHintEnabled', enabled)
    })
    this._ipc.onCall(namespace, 'setHexdataSessionCookie', async (_, cookie: string) => {
      const value = typeof cookie === 'string' ? cookie.trim() : ''
      await settingService.set('hexdataSessionCookie', value)
    })
  }

  dispose() {
    this._requests.cancelAll()
  }
}
