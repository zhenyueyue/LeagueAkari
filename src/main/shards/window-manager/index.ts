import { IAkariShardInitDispose, Shard, SharedGlobalShard } from '@shared/akari-shard'
import { z } from 'zod'

import { AkariProtocolMain } from '../akari-protocol'
import { AppCommonMain } from '../app-common'
import type { AugmentAdvisorMain } from '../augment-advisor'
import { AUGMENT_ADVISOR_MAIN_NAMESPACE } from '../augment-advisor/context'
import { GameClientMain } from '../game-client'
import { AkariIpcMain } from '../ipc'
import { KeyboardShortcutsMain } from '../keyboard-shortcuts'
import { LeagueClientMain } from '../league-client'
import { AkariLogger, LoggerFactoryMain } from '../logger-factory'
import { MobxUtilsMain } from '../mobx-utils'
import { SelfUpdateMain } from '../self-update'
import { SettingFactoryMain } from '../setting-factory'
import { SetterSettingService } from '../setting-factory/setter-setting-service'
import { AkariAugmentOverlayWindow } from './augment-overlay-window/window'
import { AkariCdTimerWindow } from './cd-timer-window/windows'
import { WINDOW_MANAGER_MAIN_NAMESPACE, type WindowManagerMainContext } from './context'
import { WindowManagerLifecycleController } from './lifecycle-controller'
import { AkariMainWindow } from './main-window/window'
import { AkariOngoingGameWindow } from './ongoing-game-window/window'
import { AkariSecondaryWindow } from './secondary-window/window'
import { WindowManagerSettings, WindowManagerState } from './state'

@Shard(WindowManagerMain.id)
export class WindowManagerMain implements IAkariShardInitDispose {
  static id = WINDOW_MANAGER_MAIN_NAMESPACE

  private readonly _logger: AkariLogger
  private readonly _settingService: SetterSettingService
  private readonly _context: WindowManagerMainContext
  private readonly _lifecycleController: WindowManagerLifecycleController

  public readonly settings = new WindowManagerSettings()
  public readonly state = new WindowManagerState()

  public readonly mainWindow: AkariMainWindow
  public readonly secondaryWindow: AkariSecondaryWindow
  public readonly ongoingGameWindow: AkariOngoingGameWindow
  public readonly cdTimerWindow: AkariCdTimerWindow
  public readonly augmentOverlayWindow: AkariAugmentOverlayWindow

  constructor(
    private readonly _ipc: AkariIpcMain,
    private readonly _mobxUtils: MobxUtilsMain,
    private readonly _loggerFactory: LoggerFactoryMain,
    private readonly _settingFactory: SettingFactoryMain,
    private readonly _leagueClient: LeagueClientMain,
    private readonly _shared: SharedGlobalShard,
    private readonly _protocol: AkariProtocolMain,
    private readonly _keyboardShortcuts: KeyboardShortcutsMain,
    private readonly _appCommon: AppCommonMain,
    private readonly _gameClient: GameClientMain,
    private readonly _selfUpdate: SelfUpdateMain
  ) {
    this._logger = _loggerFactory.create(WindowManagerMain.id)
    this._settingService = _settingFactory.register(
      WindowManagerMain.id,
      {
        backgroundMaterial: {
          default: this.settings.backgroundMaterial,
          schema: z.enum(['system', 'none'])
        },
        contentProtection: { default: this.settings.contentProtection, schema: z.boolean() }
      },
      this.settings
    )

    this._context = this.getContext()
    this.mainWindow = new AkariMainWindow(this._context)
    this.secondaryWindow = new AkariSecondaryWindow(this._context)
    this.ongoingGameWindow = new AkariOngoingGameWindow(this._context)
    this.cdTimerWindow = new AkariCdTimerWindow(this._context)
    this.augmentOverlayWindow = new AkariAugmentOverlayWindow(this._context)
    this._lifecycleController = new WindowManagerLifecycleController(this._context, {
      mainWindow: this.mainWindow,
      secondaryWindow: this.secondaryWindow,
      ongoingGameWindow: this.ongoingGameWindow,
      cdTimerWindow: this.cdTimerWindow,
      augmentOverlayWindow: this.augmentOverlayWindow
    })
  }

  getContext(): WindowManagerMainContext {
    const shared = this._shared

    return {
      namespace: WindowManagerMain.id,
      windowManagerClass: WindowManagerMain,
      appCommon: this._appCommon,
      windowManager: this,
      // Resolved lazily: augment-advisor depends on champion-data, which depends on this shard, so a
      // constructor dependency here would be an initialization cycle. The overlay only reads the
      // advisor at runtime, after every shard has been constructed.
      get augmentAdvisor(): AugmentAdvisorMain {
        return shared.manager.getInstance(AUGMENT_ADVISOR_MAIN_NAMESPACE) as AugmentAdvisorMain
      },
      ipc: this._ipc,
      settingService: this._settingService,
      settingFactory: this._settingFactory,
      loggerFactory: this._loggerFactory,
      leagueClient: this._leagueClient,
      protocol: this._protocol,
      mobxUtils: this._mobxUtils,
      logger: this._logger,
      gameClient: this._gameClient,
      keyboardShortcuts: this._keyboardShortcuts,
      selfUpdate: this._selfUpdate,
      shared: this._shared
    }
  }

  async onInit() {
    await this._lifecycleController.init()
  }

  async onFinish() {
    this._lifecycleController.finish()
  }
}
