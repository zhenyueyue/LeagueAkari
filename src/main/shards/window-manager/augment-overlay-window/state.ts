import type { Rectangle } from 'electron'
import { makeAutoObservable, observableRef } from 'mobx'

export class AugmentOverlayWindowSettings {
  enabled = true
  pinned = true
  opacity = 0.94
  clickThrough = true
  alignToCards = true
  showShortcut: string | null = 'Alt+A'

  setEnabled(enabled: boolean) {
    this.enabled = enabled
  }

  setPinned(pinned: boolean) {
    this.pinned = pinned
  }

  setOpacity(opacity: number) {
    this.opacity = opacity
  }

  setClickThrough(clickThrough: boolean) {
    this.clickThrough = clickThrough
  }

  setAlignToCards(alignToCards: boolean) {
    this.alignToCards = alignToCards
  }

  setShowShortcut(showShortcut: string | null) {
    this.showShortcut = showShortcut
  }

  constructor() {
    makeAutoObservable(this)
  }
}

export class AugmentOverlayWindowState {
  status: 'normal' | 'maximized' | 'minimized' = 'normal'
  focus: 'focused' | 'blurred' = 'blurred'
  ready = false
  show = false
  trackedBounds: Rectangle | null = null

  setStatus(status: 'normal' | 'maximized' | 'minimized') {
    this.status = status
  }

  setFocus(focus: 'focused' | 'blurred') {
    this.focus = focus
  }

  setReady(ready: boolean) {
    this.ready = ready
  }

  setShow(show: boolean) {
    this.show = show
  }

  setTrackedBounds(bounds: Rectangle | null) {
    this.trackedBounds = bounds
  }

  constructor() {
    makeAutoObservable(this, {
      trackedBounds: observableRef
    })
  }
}
