import type { AugmentAdvisorMode, AugmentAdvisorResult } from '@shared/data-adapter/augment-advisor'
import { makeAutoObservable, observableRef } from 'mobx'

export class AugmentAdvisorSettings {
  enabled = true
  autoOcrEnabled = true
  /** CN server: read offers/picks from the Tencent client-assistant log before OCR. */
  tencentLogEnabled = true
  ocrPollIntervalMs = 2500
  autoShowOverlay = true
  scanShortcut: string | null = 'Alt+X'

  setEnabled(value: boolean) {
    this.enabled = value
  }

  setAutoOcrEnabled(value: boolean) {
    this.autoOcrEnabled = value
  }

  setTencentLogEnabled(value: boolean) {
    this.tencentLogEnabled = value
  }

  setOcrPollIntervalMs(value: number) {
    this.ocrPollIntervalMs = value
  }

  setAutoShowOverlay(value: boolean) {
    this.autoShowOverlay = value
  }

  setScanShortcut(value: string | null) {
    this.scanShortcut = value
  }

  constructor() {
    makeAutoObservable(this)
  }
}

export class AugmentAdvisorState {
  activeMode: AugmentAdvisorMode | null = null
  championId: number | null = null
  selectedAugmentIds: number[] = []
  seenAugmentIds: number[] = []
  result: AugmentAdvisorResult | null = null
  isScanning = false
  ocrAvailable = false
  previewActive = false
  /** Whether the League of Legends game window is currently the foreground window. */
  gameForeground = false
  /**
   * True only while we believe the in-game Hextech *card selection UI* is up.
   * shouldAutoShow requires this so a leftover result cannot float over combat (t290u fig2).
   */
  selectionUiVisible = false
  lastOcrDurationMs: number | null = null
  lastError: string | null = null

  setActiveMode(mode: AugmentAdvisorMode | null) {
    this.activeMode = mode
  }

  setChampionId(championId: number | null) {
    this.championId = championId
  }

  setSelectedAugmentIds(ids: number[]) {
    this.selectedAugmentIds = ids
  }

  setSeenAugmentIds(ids: number[]) {
    this.seenAugmentIds = ids
  }

  setResult(result: AugmentAdvisorResult | null) {
    this.result = result
  }

  setIsScanning(scanning: boolean) {
    this.isScanning = scanning
  }

  setOcrAvailable(available: boolean) {
    this.ocrAvailable = available
  }

  setPreviewActive(active: boolean) {
    this.previewActive = active
  }

  setGameForeground(foreground: boolean) {
    this.gameForeground = foreground
  }

  setSelectionUiVisible(visible: boolean) {
    this.selectionUiVisible = visible
  }

  setLastOcrDurationMs(durationMs: number | null) {
    this.lastOcrDurationMs = durationMs
  }

  setLastError(error: string | null) {
    this.lastError = error
  }

  constructor() {
    makeAutoObservable(this, {
      selectedAugmentIds: observableRef,
      seenAugmentIds: observableRef,
      result: observableRef
    })
  }
}
