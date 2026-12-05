import { Dep, type IAkariShardInitDispose, Shard } from '@shared/akari-shard'
import type { AugmentAdvisorMode } from '@shared/data-adapter/augment-advisor'

import { AkariIpcRenderer } from '../ipc'
import { PiniaMobxUtilsRenderer } from '../pinia-mobx-utils'
import { SettingUtilsRenderer } from '../setting-utils'
import { useAugmentAdvisorStore } from './store'

export const MAIN_SHARD_NAMESPACE = 'augment-advisor-main'

@Shard(AugmentAdvisorRenderer.id)
export class AugmentAdvisorRenderer implements IAkariShardInitDispose {
  static id = 'augment-advisor-renderer'
  static SCAN_SHORTCUT_TARGET_ID = `${MAIN_SHARD_NAMESPACE}/scan-now`

  constructor(
    @Dep(AkariIpcRenderer) private readonly _ipc: AkariIpcRenderer,
    @Dep(PiniaMobxUtilsRenderer) private readonly _piniaMobxUtils: PiniaMobxUtilsRenderer,
    @Dep(SettingUtilsRenderer) private readonly _settingUtils: SettingUtilsRenderer
  ) {}

  async onInit() {
    const store = useAugmentAdvisorStore()
    await this._piniaMobxUtils.sync(MAIN_SHARD_NAMESPACE, 'settings', store.settings)
    await this._piniaMobxUtils.sync(MAIN_SHARD_NAMESPACE, 'state', store)
  }

  setEnabled(value: boolean) {
    return this._settingUtils.set(MAIN_SHARD_NAMESPACE, 'enabled', value)
  }

  setAutoOcrEnabled(value: boolean) {
    return this._settingUtils.set(MAIN_SHARD_NAMESPACE, 'autoOcrEnabled', value)
  }

  setTencentLogEnabled(value: boolean) {
    return this._settingUtils.set(MAIN_SHARD_NAMESPACE, 'tencentLogEnabled', value)
  }

  setOcrPollIntervalMs(value: number) {
    return this._settingUtils.set(MAIN_SHARD_NAMESPACE, 'ocrPollIntervalMs', value)
  }

  setAutoShowOverlay(value: boolean) {
    return this._settingUtils.set(MAIN_SHARD_NAMESPACE, 'autoShowOverlay', value)
  }

  setScanShortcut(value: string | null) {
    return this._settingUtils.set(MAIN_SHARD_NAMESPACE, 'scanShortcut', value)
  }

  scanNow(): Promise<boolean> {
    return this._ipc.call(MAIN_SHARD_NAMESPACE, 'scanNow')
  }

  setSelectedAugments(ids: number[]) {
    return this._ipc.call(MAIN_SHARD_NAMESPACE, 'setSelectedAugments', ids)
  }

  toggleSelectedAugment(augmentId: number) {
    return this._ipc.call(MAIN_SHARD_NAMESPACE, 'toggleSelectedAugment', augmentId)
  }

  clearOffers() {
    return this._ipc.call(MAIN_SHARD_NAMESPACE, 'clearOffers')
  }

  resetSeenAugments() {
    return this._ipc.call(MAIN_SHARD_NAMESPACE, 'resetSeenAugments')
  }

  startPreview(mode: AugmentAdvisorMode = 'aram_mayhem') {
    return this._ipc.call(MAIN_SHARD_NAMESPACE, 'startPreview', mode)
  }

  stopPreview() {
    return this._ipc.call(MAIN_SHARD_NAMESPACE, 'stopPreview')
  }
}
