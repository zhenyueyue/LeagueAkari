import { computeAugmentOverlayBounds } from '@main/shards/augment-advisor/layout'
import icon from '@resources/LA_ICON.ico?asset&asarUnpack'
import { screen } from 'electron'
import { compareShallow, computed } from 'mobx'
import { z } from 'zod'

import { BaseAkariWindow } from '../base-akari-window'
import type { WindowManagerMainContext } from '../context'
import { AugmentOverlayWindowSettings, AugmentOverlayWindowState } from './state'

export class AkariAugmentOverlayWindow extends BaseAkariWindow<
  AugmentOverlayWindowState,
  AugmentOverlayWindowSettings
> {
  static readonly NAMESPACE_SUFFIX = 'augment-overlay-window'
  static readonly HTML_ENTRY = 'augment-overlay-window.html'
  static readonly TITLE = 'Augment Advisor'
  static readonly BASE_WIDTH = 920
  static readonly FOUR_CARD_WIDTH = 1160
  static readonly BASE_HEIGHT = 336
  static readonly MIN_WIDTH = 640
  static readonly MIN_HEIGHT = 140

  public readonly shortcutTargetId: string

  constructor(_context: WindowManagerMainContext) {
    const state = new AugmentOverlayWindowState()
    const settings = new AugmentOverlayWindowSettings()

    super(_context, AkariAugmentOverlayWindow.NAMESPACE_SUFFIX, state, settings, {
      baseWidth: AkariAugmentOverlayWindow.BASE_WIDTH,
      baseHeight: AkariAugmentOverlayWindow.BASE_HEIGHT,
      minWidth: AkariAugmentOverlayWindow.MIN_WIDTH,
      minHeight: AkariAugmentOverlayWindow.MIN_HEIGHT,
      htmlEntry: AkariAugmentOverlayWindow.HTML_ENTRY,
      rememberPosition: true,
      rememberSize: false,
      repositionWindowIfInvisible: true,
      settingSchema: {
        enabled: { default: settings.enabled, schema: z.boolean() },
        pinned: {
          default: settings.pinned,
          schema: z.boolean(),
          transform: () => true
        },
        clickThrough: { default: settings.clickThrough, schema: z.boolean() },
        alignToCards: { default: settings.alignToCards, schema: z.boolean() },
        showShortcut: { default: settings.showShortcut, schema: z.string().nullable() }
      },
      browserWindowOptions: {
        title: AkariAugmentOverlayWindow.TITLE,
        icon,
        show: false,
        frame: false,
        resizable: false,
        focusable: false,
        type: 'panel',
        alwaysOnTop: true,
        maximizable: false,
        minimizable: false,
        fullscreenable: false,
        transparent: true,
        skipTaskbar: true,
        roundedCorners: false,
        hasShadow: false,
        autoHideMenuBar: true,
        backgroundColor: '#00000000',
        webPreferences: {
          backgroundThrottling: false
        },
        titleBarStyle: 'hidden'
      }
    })

    this.shortcutTargetId = `${this._namespace}/show`
  }

  private _applyOverlayBehavior() {
    if (!this._window || this._window.isDestroyed()) {
      return
    }

    this._window.setSkipTaskbar(true)
    this._window.setAlwaysOnTop(true, 'screen-saver', 1)

    // Avoid `{ forward: true }` because forwarding mouse events on a transparent always-on-top
    // window installs a low-level mouse hook on Windows that causes cursor micro-stutter.
    const shouldIgnoreMouse =
      this.settings.clickThrough && !this._context.augmentAdvisor.state.previewActive
    if (shouldIgnoreMouse) {
      this._window.setIgnoreMouseEvents(true)
    } else {
      this._window.setIgnoreMouseEvents(false)
    }
  }

  private _watchAugmentOverlay() {
    this._mobxUtils.reaction(
      () => this.state.ready,
      (ready) => {
        if (!ready) return
        this._applyOverlayBehavior()

        this._window?.on('show', () => {
          this._applyOverlayBehavior()
        })

        this._window?.on('system-context-menu', (event) => {
          event.preventDefault()
        })
      },
      { fireImmediately: true, equals: compareShallow }
    )

    this._mobxUtils.reaction(
      () =>
        [
          this.state.ready,
          this.settings.clickThrough,
          this._context.augmentAdvisor.state.previewActive
        ] as const,
      ([ready]) => {
        if (ready) {
          this._applyOverlayBehavior()
        }
      },
      { fireImmediately: true, equals: compareShallow }
    )

    this._mobxUtils.reaction(
      () =>
        [
          this.settings.enabled,
          this._context.augmentAdvisor.settings.enabled,
          this._windowManager.state.isManagerFinishedInit
        ] as const,
      ([overlayEnabled, advisorEnabled, finishedInit]) => {
        if (!finishedInit) return

        if (overlayEnabled && advisorEnabled) {
          this.createWindow()
        } else {
          this.close(true)
        }
      },
      { fireImmediately: true, equals: compareShallow, delay: 400 }
    )

    this._mobxUtils.reaction(
      () => this.settings.showShortcut,
      (shortcut) => {
        this._keyboardShortcuts.unregisterByTargetId(this.shortcutTargetId)
        if (!shortcut) return

        try {
          this._keyboardShortcuts.register(this.shortcutTargetId, shortcut, 'normal', () => {
            if (this.state.show) {
              this.hide()
            } else {
              this.show(true)
              this._applyOverlayBehavior()
            }
          })
        } catch {
          this._logger.warn(`Failed to register augment-overlay shortcut: ${shortcut}`)
          this._settingService.set('showShortcut', null)
        }
      },
      { fireImmediately: true }
    )

    const shouldAutoShow = computed(() => {
      if (
        !this.state.ready ||
        !this.settings.enabled ||
        !this._context.augmentAdvisor.settings.enabled
      ) {
        return false
      }

      if (this._context.augmentAdvisor.state.previewActive) {
        return true
      }

      if (!this._context.augmentAdvisor.settings.autoShowOverlay) {
        return false
      }

      // Only while the League game is in front AND the Hextech card selection UI is up.
      // A leftover result after the picker closes must not float over combat (t290u fig2).
      if (!this._context.augmentAdvisor.state.gameForeground) {
        return false
      }
      if (!this._context.augmentAdvisor.state.selectionUiVisible) {
        return false
      }

      const result = this._context.augmentAdvisor.state.result
      return Boolean(result && result.offers.length > 0)
    })

    this._mobxUtils.reaction(
      () => shouldAutoShow.get(),
      (shouldShow) => {
        if (shouldShow) {
          this._logger.info('Augment overlay shouldAutoShow=true → show')
          this._syncWindowPlacement()
          this.show(true)
          this._applyOverlayBehavior()
        } else {
          const advisor = this._context.augmentAdvisor.state
          if (advisor.result?.offers.length && !advisor.gameForeground) {
            this._logger.info(
              'Augment overlay shouldAutoShow=false (gameForeground=false; offers present)'
            )
          } else if (advisor.result?.offers.length && !advisor.selectionUiVisible) {
            this._logger.info(
              'Augment overlay shouldAutoShow=false (selectionUiVisible=false; offers present)'
            )
          } else if (advisor.result?.offers.length) {
            this._logger.info(
              `Augment overlay shouldAutoShow=false (fg=${advisor.gameForeground}; ui=${advisor.selectionUiVisible}; offers=${advisor.result.offers.length}; ready=${this.state.ready})`
            )
          }
          this.hide()
        }
      },
      { fireImmediately: true }
    )

    this._mobxUtils.reaction(
      () =>
        [
          this._context.augmentAdvisor.state.result,
          this.settings.alignToCards,
          this._context.augmentAdvisor.state.previewActive
        ] as const,
      ([result]) => {
        if (result && result.offers.length > 0) {
          this._syncWindowPlacement()
        }
      }
    )
  }

  private _syncWindowPlacement() {
    if (!this._window || this._window.isDestroyed()) return
    const result = this._context.augmentAdvisor.state.result
    const isPreview = this._context.augmentAdvisor.state.previewActive

    // When alignToCards is enabled and every offer has an anchor, lay the transparent overlay window
    // over the card row: it spans the card band horizontally and runs from the card top down through
    // the plaque band plus a bottom status-crest strip (under the cards, above C / reroll),
    // so plaques hug the description box and the crest sits below. The rect is derived from the display size and fixed layout fractions
    // only — never from per-frame OCR boxes — so it cannot jump. Anchors alone are enough (a Tencent
    // log round may not carry captureBand yet).
    const canAlign =
      this.settings.alignToCards &&
      !isPreview &&
      !!result?.offers.length &&
      result.offers.every((offer) => typeof offer.anchorX === 'number')
    if (canAlign) {
      const display = screen.getPrimaryDisplay()
      const target = computeAugmentOverlayBounds(display.bounds)
      if (target) {
        this._setBoundsSafely(target)
        return
      }
    }

    const offerCount = result?.offers.length ?? 3
    const targetWidth =
      offerCount >= 4
        ? AkariAugmentOverlayWindow.FOUR_CARD_WIDTH
        : AkariAugmentOverlayWindow.BASE_WIDTH
    const bounds = this._window.getBounds()
    if (bounds.width === targetWidth && bounds.height === AkariAugmentOverlayWindow.BASE_HEIGHT) {
      return
    }
    const nextX = Math.round(bounds.x + (bounds.width - targetWidth) / 2)
    this._setBoundsSafely({
      x: nextX,
      y: bounds.y,
      width: targetWidth,
      height: AkariAugmentOverlayWindow.BASE_HEIGHT
    })
  }

  private _setBoundsSafely(bounds: { x: number; y: number; width: number; height: number }) {
    if (!this._window || this._window.isDestroyed()) return

    const target = {
      x: Math.round(bounds.x),
      y: Math.round(bounds.y),
      width: Math.round(bounds.width),
      height: Math.round(bounds.height)
    }

    // Re-applying identical bounds is not free on Windows: setBounds on a DPI-scaled transparent
    // window rounds DIP<->pixel and can nudge the window by a pixel or two on every call. Only move
    // the window when it really differs (tolerate 1px of rounding drift).
    const current = this._window.getBounds()
    if (
      Math.abs(current.x - target.x) <= 1 &&
      Math.abs(current.y - target.y) <= 1 &&
      Math.abs(current.width - target.width) <= 1 &&
      Math.abs(current.height - target.height) <= 1
    ) {
      return
    }

    this._window.setResizable(true)
    this._window.setBounds(target)
    this._window.setResizable(false)
  }

  override async onInit() {
    await super.onInit()

    this._watchAugmentOverlay()
  }

  override showOrRestore(_inactive = false) {
    super.showOrRestore(true)
    this._syncWindowPlacement()
    this._applyOverlayBehavior()
  }

  override show(_inactive = false) {
    super.show(true)
    this._syncWindowPlacement()
    this._applyOverlayBehavior()
  }

  protected override getSettingPropKeys() {
    return ['enabled', 'clickThrough', 'alignToCards', 'showShortcut'] as const
  }
}
