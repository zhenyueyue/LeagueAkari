import { type IAkariShardInitDispose, Shard } from '@shared/akari-shard'
import { z } from 'zod'

import { ChampionDataMain } from '../champion-data'
import { ExtraAssetsMain } from '../extra-assets'
import { GameClientMain } from '../game-client'
import { AkariIpcMain } from '../ipc'
import { KeyboardShortcutsMain } from '../keyboard-shortcuts'
import { LeagueClientMain } from '../league-client'
import { type AkariLogger, LoggerFactoryMain } from '../logger-factory'
import { MobxUtilsMain } from '../mobx-utils'
import { SettingFactoryMain } from '../setting-factory'
import type { SetterSettingService } from '../setting-factory/setter-setting-service'
import { AugmentAdvisorController } from './advisor-controller'
import { AUGMENT_ADVISOR_MAIN_NAMESPACE, type AugmentAdvisorMainContext } from './context'
import { AugmentAdvisorIpcHandlers } from './ipc-handlers'
import { AugmentOcrExecutor } from './ocr-executor'
import { AugmentAdvisorSettings, AugmentAdvisorState } from './state'

@Shard(AugmentAdvisorMain.id)
export class AugmentAdvisorMain implements IAkariShardInitDispose {
  static id = AUGMENT_ADVISOR_MAIN_NAMESPACE

  public readonly settings = new AugmentAdvisorSettings()
  public readonly state = new AugmentAdvisorState()

  private readonly _logger: AkariLogger
  private readonly _settingService: SetterSettingService<AugmentAdvisorSettings>
  private readonly _context: AugmentAdvisorMainContext
  private readonly _ocrExecutor: AugmentOcrExecutor
  private readonly _controller: AugmentAdvisorController
  private readonly _ipcHandlers: AugmentAdvisorIpcHandlers

  constructor(
    private readonly _ipc: AkariIpcMain,
    private readonly _mobxUtils: MobxUtilsMain,
    private readonly _leagueClient: LeagueClientMain,
    private readonly _gameClient: GameClientMain,
    private readonly _championData: ChampionDataMain,
    private readonly _extraAssets: ExtraAssetsMain,
    private readonly _keyboardShortcuts: KeyboardShortcutsMain,
    loggerFactory: LoggerFactoryMain,
    settingFactory: SettingFactoryMain
  ) {
    this._logger = loggerFactory.create(AugmentAdvisorMain.id)
    this._settingService = settingFactory.register(
      AugmentAdvisorMain.id,
      {
        enabled: { default: this.settings.enabled, schema: z.boolean() },
        autoOcrEnabled: { default: this.settings.autoOcrEnabled, schema: z.boolean() },
        tencentLogEnabled: { default: this.settings.tencentLogEnabled, schema: z.boolean() },
        ocrPollIntervalMs: {
          default: this.settings.ocrPollIntervalMs,
          schema: z.number().int().min(1000).max(10000)
        },
        autoShowOverlay: { default: this.settings.autoShowOverlay, schema: z.boolean() },
        scanShortcut: { default: this.settings.scanShortcut, schema: z.string().nullable() }
      },
      this.settings
    )

    this._context = {
      namespace: AugmentAdvisorMain.id,
      logger: this._logger,
      settings: this.settings,
      state: this.state,
      settingService: this._settingService,
      ipc: this._ipc,
      mobxUtils: this._mobxUtils,
      leagueClient: this._leagueClient,
      gameClient: this._gameClient,
      championData: this._championData,
      extraAssets: this._extraAssets,
      keyboardShortcuts: this._keyboardShortcuts
    }

    this._ocrExecutor = new AugmentOcrExecutor(this._logger)
    this._controller = new AugmentAdvisorController(this._context, this._ocrExecutor)
    this._ipcHandlers = new AugmentAdvisorIpcHandlers(this._context, this._controller)
  }

  async onInit() {
    await this._settingService.applyToState()

    this._mobxUtils.propSync(AugmentAdvisorMain.id, 'settings', this.settings, [
      'enabled',
      'autoOcrEnabled',
      'tencentLogEnabled',
      'ocrPollIntervalMs',
      'autoShowOverlay',
      'scanShortcut'
    ])

    this._mobxUtils.propSync(AugmentAdvisorMain.id, 'state', this.state, [
      'activeMode',
      'championId',
      'selectedAugmentIds',
      'seenAugmentIds',
      'result',
      'isScanning',
      'ocrAvailable',
      'previewActive',
      'gameForeground',
      'selectionUiVisible',
      'lastOcrDurationMs',
      'lastError'
    ])

    this._ipcHandlers.register()
    await this._controller.start()
  }

  async onDispose() {
    this._controller.stop()
  }

  scanNow() {
    return this._controller.scanNow(true)
  }

  startPreview(mode?: Parameters<AugmentAdvisorController['startPreview']>[0]) {
    return this._controller.startPreview(mode)
  }

  stopPreview() {
    this._controller.stopPreview()
  }
}
