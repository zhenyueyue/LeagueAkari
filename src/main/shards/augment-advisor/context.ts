import type { ChampionDataMain } from '../champion-data'
import type { ExtraAssetsMain } from '../extra-assets'
import type { GameClientMain } from '../game-client'
import type { AkariIpcMain } from '../ipc'
import type { KeyboardShortcutsMain } from '../keyboard-shortcuts'
import type { LeagueClientMain } from '../league-client'
import type { AkariLogger } from '../logger-factory'
import type { MobxUtilsMain } from '../mobx-utils'
import type { SetterSettingService } from '../setting-factory/setter-setting-service'
import type { AugmentAdvisorSettings, AugmentAdvisorState } from './state'

export const AUGMENT_ADVISOR_MAIN_NAMESPACE = 'augment-advisor-main'

export interface AugmentAdvisorMainContext {
  namespace: string
  logger: AkariLogger
  settings: AugmentAdvisorSettings
  state: AugmentAdvisorState
  settingService: SetterSettingService<AugmentAdvisorSettings>
  ipc: AkariIpcMain
  mobxUtils: MobxUtilsMain
  leagueClient: LeagueClientMain
  gameClient: GameClientMain
  championData: ChampionDataMain
  extraAssets: ExtraAssetsMain
  keyboardShortcuts: KeyboardShortcutsMain
}
