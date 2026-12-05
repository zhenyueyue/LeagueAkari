import icon from '@resources/LA_ICON.ico?asset&asarUnpack'
import {
  SECONDARY_WINDOW_AUTO_SHOW_STAGES,
  type SecondaryWindowAutoShowStage
} from '@shared/shards/window-manager'
import { isInActiveGame } from '@shared/types/league-client/gameflow'
import { compareShallow, computed } from 'mobx'
import { z } from 'zod'

import { BaseAkariWindow } from '../base-akari-window'
import type { WindowManagerMainContext } from '../context'
import { repositionToAlignLeagueClientUx } from '../window-position-service'
import { SecondaryWindowSettings, SecondaryWindowState } from './state'

const FOREGROUND_POLL_INTERVAL_MS = 500
/** Auto-show never fires for in-game; the user opens the window themselves after a match starts. */
const AUTO_SHOW_STAGES = ['lobby', 'champ-select'] as const satisfies readonly SecondaryWindowAutoShowStage[]

export class AkariSecondaryWindow extends BaseAkariWindow<
  SecondaryWindowState,
  SecondaryWindowSettings
> {
  static readonly NAMESPACE_SUFFIX = 'secondary-window'
  static readonly HTML_ENTRY = 'secondary-window.html'
  static readonly TITLE = 'League Akari - Secondary'
  static readonly BASE_WIDTH = 530
  static readonly BASE_HEIGHT = 720
  static readonly MIN_WIDTH = 530
  static readonly MIN_HEIGHT = 530

  public shortcutTargetId: string
  private _foregroundTimer: ReturnType<typeof setInterval> | null = null
  private _checkingForeground = false

  constructor(_context: WindowManagerMainContext) {
    const state = new SecondaryWindowState()
    const settings = new SecondaryWindowSettings()

    super(_context, AkariSecondaryWindow.NAMESPACE_SUFFIX, state, settings, {
      baseWidth: AkariSecondaryWindow.BASE_WIDTH,
      baseHeight: AkariSecondaryWindow.BASE_HEIGHT,
      minWidth: AkariSecondaryWindow.MIN_WIDTH,
      minHeight: AkariSecondaryWindow.MIN_HEIGHT,
      htmlEntry: AkariSecondaryWindow.HTML_ENTRY,
      rememberPosition: true,
      rememberSize: true,
      repositionWindowIfInvisible: true,
      settingSchema: {
        enabled: { default: settings.enabled, schema: z.boolean() },
        autoShowStages: {
          default: settings.autoShowStages,
          schema: z.array(z.enum(SECONDARY_WINDOW_AUTO_SHOW_STAGES))
        },
        showShortcut: { default: settings.showShortcut, schema: z.string().nullable() },
        showSkinSelector: { default: settings.showSkinSelector, schema: z.boolean() }
      },
      browserWindowOptions: {
        title: AkariSecondaryWindow.TITLE,
        icon: icon,
        show: false,
        fullscreenable: false,
        frame: false,
        maximizable: false,
        titleBarStyle: 'hidden',
        trafficLightPosition: { x: 8, y: 8 }
      }
    })

    this.shortcutTargetId = `${this._namespace}/show`
  }

  private _watchSecondaryWindow() {
    const currentStage = computed<SecondaryWindowAutoShowStage | null>(() => {
      const { phase } = this._leagueClient.data.gameflow
      if (isInActiveGame(phase)) {
        return 'in-game'
      }

      switch (phase) {
        case 'Lobby':
        case 'Matchmaking':
        case 'ReadyCheck':
          return 'lobby'
        case 'ChampSelect':
          return this._leagueClient.data.champSelect.session?.isSpectating === false
            ? 'champ-select'
            : null
        default:
          return null
      }
    })

    this._context.mobxUtils.reaction(
      () => {
        if (!this.settings.enabled || !this.state.ready || !this._leagueClient.state.isConnected) {
          return null
        }

        const stage = currentStage.get()
        if (!stage || stage === 'in-game') return null
        if (!(AUTO_SHOW_STAGES as readonly string[]).includes(stage)) return null
        return this.settings.autoShowStages.includes(stage) ? stage : null
      },
      (stage) => {
        if (stage) {
          this.showOrRestore()
        }
      },
      { fireImmediately: true }
    )

    this._context.mobxUtils.reaction(
      () =>
        [this.settings.enabled, this._context.windowManager.state.isManagerFinishedInit] as const,
      ([enabled, finishedInit]) => {
        if (!finishedInit) {
          return
        }

        if (enabled) {
          this.createWindow()
        } else {
          this.close(true)
        }
      },
      { fireImmediately: true, delay: 500, equals: compareShallow }
    )

    this._ipc.onCall(this._namespace, 'repositionToAlignLeagueClientUx', (_, placement) => {
      if (this._window) {
        repositionToAlignLeagueClientUx(this._window, placement)
      }
    })

    this._mobxUtils.reaction(
      () => this.settings.showShortcut,
      (shortcut) => {
        if (shortcut) {
          try {
            this._keyboardShortcuts.register(
              this.shortcutTargetId,
              shortcut,
              'normal',
              async () => {
                if (this.state.show) {
                  this.hide()
                } else {
                  this.show()
                }
              }
            )
          } catch {
            this._logger.warn('Failed to register secondary window shortcut')
            this._settingService.set('showShortcut', null)
          }
        } else {
          this._logger.debug('Unregister secondary window shortcut')
          this._keyboardShortcuts.unregisterByTargetId(this.shortcutTargetId)
        }
      },
      { fireImmediately: true }
    )
  }

  protected override _shouldBeAlwaysOnTop() {
    // Pin on the desktop / other apps; drop always-on-top while the game covers the screen.
    return this.settings.pinned && !this.state.gameForeground
  }

  private _startGameForegroundPolling() {
    if (this._foregroundTimer) return
    this._foregroundTimer = setInterval(
      () => void this._refreshGameForeground(),
      FOREGROUND_POLL_INTERVAL_MS
    )
    void this._refreshGameForeground()
  }

  private _stopGameForegroundPolling() {
    if (this._foregroundTimer) {
      clearInterval(this._foregroundTimer)
      this._foregroundTimer = null
    }
  }

  private async _refreshGameForeground() {
    if (this._checkingForeground) return
    this._checkingForeground = true
    try {
      const foreground = await this._context.gameClient.isGameClientForegroundCached()
      if (foreground !== this.state.gameForeground) {
        this.state.setGameForeground(foreground)
      }
    } catch (error) {
      this._logger.warn(`Failed to check game foreground for secondary window: ${String(error)}`)
    } finally {
      this._checkingForeground = false
    }
  }

  override async onInit() {
    await super.onInit()

    this._watchSecondaryWindow()
    this._startGameForegroundPolling()
  }

  override async onDispose() {
    this._stopGameForegroundPolling()
    await super.onDispose()
  }

  protected override getSettingPropKeys() {
    return ['enabled', 'autoShowStages', 'showShortcut', 'showSkinSelector'] as const
  }
}
