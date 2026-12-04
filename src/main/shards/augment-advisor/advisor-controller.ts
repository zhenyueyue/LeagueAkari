import { NATIVE_SUPPORT } from '@main/native'
import {
  type AugmentAdvisorMode,
  type AugmentCatalogEntry,
  type AugmentDetectionSource,
  type AugmentScreenBand,
  type OfferInput,
  buildAugmentAdvisorResult,
  inferPickedAugmentFromCursor,
  matchAugmentOffersFromOcrLines,
  normalizeAugmentText
} from '@shared/data-adapter/augment-advisor'
import {
  type ChampionAugment,
  type ChampionDataDetails,
  type ChampionDataOverview,
  type ChampionDataSourceId,
  championIdFromLiveName,
  extractMayhemAugmentOffers,
  mayhemAugmentWinRateSourceOrder
} from '@shared/data-adapter/champion-data'
import { formatError } from '@shared/utils/errors'

import type { AugmentAdvisorMainContext } from './context'
import type { AugmentOcrExecutor } from './ocr-executor'

const LIVE_POLL_INTERVAL_MS = 2_000
const OCR_ACTIVE_OFFER_INTERVAL_MS = 350
const OCR_IDLE_INTERVAL_MS = 800
const FOREGROUND_POLL_INTERVAL_MS = 400
const MAX_AUTO_SELECTED_AUGMENTS = 4
const ARENA_SOURCE_ORDER: readonly ChampionDataSourceId[] = ['opgg']

const SELECTED_AUGMENT_KEYS = [
  'augments',
  'selectedAugments',
  'playerAugments',
  'equippedAugments'
] as const

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function mapGameModeToAdvisorMode(gameMode: string | null | undefined): AugmentAdvisorMode | null {
  if (!gameMode) return null
  const upper = gameMode.toUpperCase()
  if (upper === 'KIWI') return 'aram_mayhem'
  if (upper === 'CHERRY') return 'arena'
  return null
}

function liveChampionName(payload: unknown): string | null {
  const record = asRecord(payload)
  const active = asRecord(record?.activePlayer)
  const summonerName = asText(active?.summonerName) ?? asText(active?.riotId)
  const players = Array.isArray(record?.allPlayers) ? record.allPlayers : []
  const self = players.find((player) => {
    const entry = asRecord(player)
    return (
      asText(entry?.summonerName) === summonerName ||
      asText(entry?.riotId) === summonerName ||
      asText(entry?.riotIdGameName) === summonerName
    )
  })
  const matched = asRecord(self)
  return asText(matched?.rawChampionName) ?? asText(matched?.championName)
}

function extractSelectedAugmentIds(payload: unknown): number[] {
  const record = asRecord(payload)
  const active = asRecord(record?.activePlayer)
  if (!active) return []

  for (const key of SELECTED_AUGMENT_KEYS) {
    const value = active[key]
    if (!Array.isArray(value)) continue
    const ids = value
      .map((item) => {
        if (typeof item === 'number') return item
        const obj = asRecord(item)
        const raw = obj?.id ?? obj?.augmentId ?? obj?.augmentID
        return typeof raw === 'number' ? raw : Number(raw)
      })
      .filter((id) => Number.isInteger(id) && id > 0)
    if (ids.length) return [...new Set(ids)]
  }
  return []
}

function stripHtmlTags(raw: string | undefined | null): string {
  if (!raw) return ''
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export class AugmentAdvisorController {
  private _pollTimer: ReturnType<typeof setInterval> | null = null
  private _foregroundTimer: ReturnType<typeof setInterval> | null = null
  private _checkingForeground = false
  private _ocrTimer: ReturnType<typeof setTimeout> | null = null
  private _polling = false
  private _ocrScanning = false
  private _lastApiOffersAt = 0
  private _lastPublishedSignature = ''
  private _manualSelectedAugmentIds: number[] = []
  private _autoSelectedAugmentIds: number[] = []
  private _seenAugmentIds = new Set<number>()
  private _lastOffers: {
    mode: AugmentAdvisorMode
    championId: number | null
    detectionSource: AugmentDetectionSource
    offers: OfferInput[]
    captureBand: AugmentScreenBand | null
  } | null = null

  private readonly _detailsBySourceCache = new Map<string, Promise<ChampionDataDetails | null>>()
  private readonly _overviewBySourceCache = new Map<string, Promise<ChampionDataOverview | null>>()

  constructor(
    private readonly _context: AugmentAdvisorMainContext,
    private readonly _ocrExecutor: AugmentOcrExecutor
  ) {}

  async start() {
    this._setupShortcuts()
    this._watchSettings()
    await this._checkOcrAvailability()
    this._startPolling()
    this._startForegroundPolling()
  }

  stop() {
    if (this._pollTimer) {
      clearInterval(this._pollTimer)
      this._pollTimer = null
    }
    if (this._foregroundTimer) {
      clearInterval(this._foregroundTimer)
      this._foregroundTimer = null
    }
    this._stopOcrLoop()
    this._context.keyboardShortcuts.unregisterByTargetId(this._scanShortcutTargetId)
    this._ocrExecutor.dispose()
  }

  async scanNow(forceOcr = true): Promise<boolean> {
    if (this._context.state.previewActive) {
      return true
    }

    const mode = this._context.state.activeMode ?? this._resolveModeFromLcu() ?? 'aram_mayhem'
    const championId = this._context.state.championId ?? this._resolveChampionIdFromLcu()

    return this._runOcrScan(mode, championId, forceOcr)
  }

  async setSelectedAugments(ids: number[]) {
    const clean = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))]
    this._manualSelectedAugmentIds = clean
    this._autoSelectedAugmentIds = []
    this._context.state.setSelectedAugmentIds(clean)
    await this._recomputeLastOffers()
  }

  async toggleSelectedAugment(augmentId: number) {
    const current = new Set(this._context.state.selectedAugmentIds)
    if (current.has(augmentId)) {
      current.delete(augmentId)
    } else {
      current.add(augmentId)
    }
    await this.setSelectedAugments([...current])
  }

  clearOffers() {
    this._lastOffers = null
    this._lastPublishedSignature = ''
    this._context.state.setPreviewActive(false)
    this._context.state.setResult(null)
  }

  async resetSeenAugments() {
    this._seenAugmentIds.clear()
    this._context.state.setSeenAugmentIds([])
    await this._recomputeLastOffers()
  }

  async startPreview(mode: AugmentAdvisorMode = 'aram_mayhem') {
    const catalog = this._buildCatalog()
    const catalogById = Object.fromEntries(catalog.map((entry) => [entry.id, entry]))

    const prismaticCatalog = catalog.filter((entry) => entry.rarity === 'kPrismatic')
    const previewPoolEntries =
      prismaticCatalog.length >= 10 ? prismaticCatalog.slice(0, 12) : catalog.slice(0, 12)
    const fallbackIds = [101, 102, 103, 104, 105, 106, 107, 108, 109, 110]
    const poolIds =
      previewPoolEntries.length >= 6 ? previewPoolEntries.map((e) => e.id) : fallbackIds
    const sampleIds = poolIds.slice(0, 3)
    const selectedSample = poolIds.length >= 4 ? [poolIds[3]] : []
    const previewSeenIds = poolIds.slice(0, 5)

    // Ensure every preview pool entry has a rarity so poolStats computes accurately in preview mode.
    const previewCatalogById: Record<number, AugmentCatalogEntry> = { ...catalogById }
    for (const id of poolIds) {
      previewCatalogById[id] = {
        id,
        names: catalogById[id]?.names ?? [`Augment #${id}`],
        description: catalogById[id]?.description ?? null,
        rarity: catalogById[id]?.rarity ?? 'kPrismatic'
      }
    }

    const extraPoolAugments: ChampionAugment[] = poolIds.slice(3).map((augmentId, idx) => ({
      augmentId,
      tier: idx % 3 === 0 ? 1 : idx % 3 === 1 ? 2 : 3,
      rank: 4 + idx * 3,
      rankChange: 0,
      performanceScore: null,
      popularity: null,
      bestChampionIds: [],
      performance: {
        games: 700,
        wins: idx % 3 === 0 ? 413 : idx % 3 === 1 ? 385 : 350,
        winRate: idx % 3 === 0 ? 0.59 : idx % 3 === 1 ? 0.55 : 0.5,
        pickRate: 0.08,
        rank: 4 + idx * 3,
        averagePlacement:
          mode === 'arena' ? (idx % 3 === 0 ? 3.4 : idx % 3 === 1 ? 3.9 : 4.4) : null,
        firstPlaceRate: mode === 'arena' ? (idx % 3 === 0 ? 0.22 : 0.14) : null
      }
    }))

    const mockDetails: ChampionDataDetails = {
      metadata: {
        source: mode === 'arena' ? 'opgg' : 'arammeta',
        mode,
        patch: 'preview',
        dataDate: null,
        updatedAt: null
      },
      championId: 222,
      summary: {
        championId: 222,
        position: 'none',
        counterChampionIds: [],
        performance: {
          games: 8420,
          wins: 4378,
          winRate: 0.52,
          pickRate: 0.09,
          banRate: null,
          kda: 3.2,
          rank: 8,
          rankChange: 1,
          strengthTier: 1,
          averagePlacement: mode === 'arena' ? 4.25 : null,
          firstPlaceRate: mode === 'arena' ? 0.145 : null
        }
      },
      sections: {
        augments: [
          {
            augmentId: sampleIds[0],
            tier: 1,
            rank: 1,
            rankChange: 0,
            performanceScore: null,
            popularity: null,
            bestChampionIds: [],
            performance: {
              games: 1240,
              wins: 734,
              winRate: 0.592,
              pickRate: 0.16,
              rank: 1,
              averagePlacement: mode === 'arena' ? 3.35 : null,
              firstPlaceRate: mode === 'arena' ? 0.24 : null
            }
          },
          {
            augmentId: sampleIds[1],
            tier: 2,
            rank: 6,
            rankChange: 0,
            performanceScore: null,
            popularity: null,
            bestChampionIds: [],
            performance: {
              games: 760,
              wins: 407,
              winRate: 0.535,
              pickRate: 0.1,
              rank: 6,
              averagePlacement: mode === 'arena' ? 4.1 : null,
              firstPlaceRate: mode === 'arena' ? 0.15 : null
            }
          },
          {
            augmentId: sampleIds[2],
            tier: 5,
            rank: 54,
            rankChange: 0,
            performanceScore: null,
            popularity: null,
            bestChampionIds: [],
            performance: {
              games: 520,
              wins: 239,
              winRate: 0.46,
              pickRate: 0.04,
              rank: 54,
              averagePlacement: mode === 'arena' ? 5.05 : null,
              firstPlaceRate: mode === 'arena' ? 0.06 : null
            }
          },
          ...extraPoolAugments
        ]
      }
    }

    const result = buildAugmentAdvisorResult({
      mode,
      championId: 222,
      detectionSource: 'preview',
      offers: sampleIds.map((augmentId, slotIndex) => ({
        slotIndex,
        augmentId,
        matchedName: previewCatalogById[augmentId]?.names[0] ?? `Augment #${augmentId}`,
        matchConfidence: 1
      })),
      selectedAugmentIds: selectedSample,
      seenAugmentIds: previewSeenIds,
      details: mockDetails,
      source: mode === 'arena' ? 'opgg' : 'arammeta',
      catalogById: previewCatalogById
    })

    this._context.state.setPreviewActive(true)
    this._context.state.setActiveMode(mode)
    this._context.state.setChampionId(222)
    this._context.state.setSelectedAugmentIds(selectedSample)
    this._context.state.setSeenAugmentIds(previewSeenIds)
    this._context.state.setResult(result)
  }

  stopPreview() {
    if (!this._context.state.previewActive) return
    this._context.state.setPreviewActive(false)
    this._context.state.setResult(null)
    this._lastPublishedSignature = ''
  }

  private get _scanShortcutTargetId() {
    return `${this._context.namespace}/scan-now`
  }

  private _setupShortcuts() {
    this._context.mobxUtils.reaction(
      () => [this._context.settings.enabled, this._context.settings.scanShortcut] as const,
      ([enabled, shortcut]) => {
        this._context.keyboardShortcuts.unregisterByTargetId(this._scanShortcutTargetId)
        if (!enabled || !shortcut) return

        try {
          this._context.keyboardShortcuts.register(
            this._scanShortcutTargetId,
            shortcut,
            'normal',
            () => {
              void this.scanNow(true)
            }
          )
        } catch {
          this._context.logger.warn(`Failed to register augment scan shortcut: ${shortcut}`)
          this._context.settingService.set('scanShortcut', null)
        }
      },
      { fireImmediately: true }
    )
  }

  private _watchSettings() {
    this._context.mobxUtils.reaction(
      () => this._context.settings.enabled,
      (enabled) => {
        if (!enabled) {
          this.clearOffers()
        }
      }
    )

    this._context.mobxUtils.reaction(
      () => this._context.leagueClient.data.gameflow.phase,
      (phase) => {
        if (phase !== 'InProgress' && !this._context.state.previewActive) {
          this._manualSelectedAugmentIds = []
          this._autoSelectedAugmentIds = []
          this._seenAugmentIds.clear()
          this._context.state.setSelectedAugmentIds([])
          this._context.state.setSeenAugmentIds([])
          this._context.state.setActiveMode(null)
          this._context.state.setChampionId(null)
          this._lastOffers = null
          this._lastPublishedSignature = ''
          this._stopOcrLoop()
          this._ocrExecutor.resetFrameCache()
          this._context.state.setResult(null)
        }
      }
    )
  }

  private async _checkOcrAvailability() {
    if (!this._ocrExecutor.isSupported()) {
      this._context.state.setOcrAvailable(false)
      return
    }
    const available = await this._ocrExecutor.checkAvailability()
    this._context.state.setOcrAvailable(available)
    this._context.logger.info(`Augment advisor Windows OCR available: ${available}`)
  }

  private _startPolling() {
    if (this._pollTimer) return
    this._pollTimer = setInterval(() => void this._poll(), LIVE_POLL_INTERVAL_MS)
  }

  private _startForegroundPolling() {
    if (this._foregroundTimer) return
    this._foregroundTimer = setInterval(
      () => void this._refreshGameForeground(),
      FOREGROUND_POLL_INTERVAL_MS
    )
  }

  /**
   * Tracks whether the game window is in front, so the overlay only appears over the game and
   * never over the desktop or a browser after the player switches away.
   */
  private async _refreshGameForeground() {
    if (this._checkingForeground) return
    if (!this._context.settings.enabled || !this._context.state.activeMode) {
      if (this._context.state.gameForeground) {
        this._context.state.setGameForeground(false)
      }
      return
    }

    this._checkingForeground = true
    try {
      const foreground = await this._detectGameForeground()
      if (foreground !== null && foreground !== this._context.state.gameForeground) {
        this._context.state.setGameForeground(foreground)
      }
    } catch (error) {
      this._context.logger.warn(`Failed to check game foreground: ${formatError(error)}`)
    } finally {
      this._checkingForeground = false
    }
  }

  private async _detectGameForeground(): Promise<boolean | null> {
    if (NATIVE_SUPPORT.isProcessForeground.available) {
      return this._context.gameClient.isGameClientForegroundCached()
    }

    if (this._ocrExecutor.isSupported()) {
      // While the OCR loop runs, every scan already reports the foreground state.
      if (this._ocrTimer || this._ocrScanning) {
        return null
      }
      return this._ocrExecutor.isGameForeground()
    }

    // No way to tell on this platform: keep the previous always-allowed behavior.
    return true
  }

  private async _poll() {
    if (this._polling) return
    if (!this._context.settings.enabled || this._context.state.previewActive) return

    this._polling = true
    const abort = new AbortController()
    const timeout = setTimeout(() => abort.abort(), 1_500)
    try {
      const stats = await this._context.gameClient.api.getGameStats({ signal: abort.signal })
      const mode = mapGameModeToAdvisorMode(stats.data.gameMode)
      if (!mode) {
        this._clearLiveState()
        return
      }

      this._context.state.setActiveMode(mode)

      const game = await this._context.gameClient.api.getAllGameData({ signal: abort.signal })
      const championId = championIdFromLiveName(
        this._context.leagueClient.data.gameData.champions,
        liveChampionName(game.data)
      )
      this._context.state.setChampionId(championId)

      const apiSelectedIds = extractSelectedAugmentIds(game.data)
      if (apiSelectedIds.length) {
        const merged = [
          ...new Set([
            ...apiSelectedIds,
            ...this._autoSelectedAugmentIds,
            ...this._manualSelectedAugmentIds
          ])
        ]
        this._context.state.setSelectedAugmentIds(merged)
      }

      // 1. Prefer direct Live Client API offers when available.
      const apiOfferIds = extractMayhemAugmentOffers(game.data)
      if (apiOfferIds?.length) {
        this._lastApiOffersAt = Date.now()
        const offers: OfferInput[] = apiOfferIds.map((augmentId, slotIndex) => ({
          slotIndex,
          augmentId
        }))
        await this._evaluateAndPublish(mode, championId, 'api', offers)
        return
      }

      // 2. Ensure the dedicated fast OCR loop is running while in KIWI / CHERRY.
      this._ensureOcrLoop()
    } catch {
      // Game client is not running or not in an active match.
      this._clearLiveState()
    } finally {
      clearTimeout(timeout)
      this._polling = false
    }
  }

  private _ensureOcrLoop() {
    if (this._ocrTimer) return
    if (
      !this._context.settings.enabled ||
      !this._context.settings.autoOcrEnabled ||
      !this._context.state.ocrAvailable ||
      this._context.state.previewActive ||
      !this._context.state.activeMode
    ) {
      return
    }
    this._scheduleNextOcrTick(150)
  }

  private _stopOcrLoop() {
    if (this._ocrTimer) {
      clearTimeout(this._ocrTimer)
      this._ocrTimer = null
    }
  }

  private _scheduleNextOcrTick(delayMs: number) {
    this._stopOcrLoop()
    this._ocrTimer = setTimeout(() => {
      this._ocrTimer = null
      void this._runOcrLoopTick()
    }, delayMs)
  }

  private async _runOcrLoopTick() {
    const mode = this._context.state.activeMode
    if (
      !mode ||
      !this._context.settings.enabled ||
      !this._context.settings.autoOcrEnabled ||
      !this._context.state.ocrAvailable ||
      this._context.state.previewActive
    ) {
      return
    }

    // Pause OCR loop briefly if direct API offers were recently received.
    if (Date.now() - this._lastApiOffersAt >= 4_000) {
      await this._runOcrScan(mode, this._context.state.championId, false)
    }

    // Poll fast (350ms) while cards are visible so rerolls update near-instantly;
    // poll gently (800ms) during normal combat. Frame-diff skipping keeps idle overhead ~4ms.
    if (this._context.state.activeMode && this._context.settings.enabled) {
      const nextDelay = this._context.state.result
        ? OCR_ACTIVE_OFFER_INTERVAL_MS
        : OCR_IDLE_INTERVAL_MS
      this._scheduleNextOcrTick(nextDelay)
    }
  }

  private async _runOcrScan(
    mode: AugmentAdvisorMode,
    championId: number | null,
    isManualTrigger: boolean
  ): Promise<boolean> {
    if (!this._ocrExecutor.isSupported() || this._ocrScanning) return false

    this._ocrScanning = true
    this._context.state.setIsScanning(true)
    this._context.state.setLastError(null)

    try {
      const scan = await this._ocrExecutor.scanAugmentCards({ forceOcr: isManualTrigger })
      this._context.state.setLastOcrDurationMs(scan.durationMs)

      if (
        typeof scan.gameForeground === 'boolean' &&
        !NATIVE_SUPPORT.isProcessForeground.available
      ) {
        this._context.state.setGameForeground(scan.gameForeground)
      }

      // The game is not in front: do not treat the missing cards as "closed" (that would record a
      // fake pick), keep the last offers and let the overlay hide until the game is back in front.
      if (scan.gameForeground === false && !isManualTrigger) {
        return Boolean(this._context.state.result)
      }

      if (!scan.ok) {
        this._context.state.setLastError(scan.error ?? 'OCR scan failed')
        return false
      }

      // Frame pixels did not change since the previous scan; keep existing offers untouched.
      if (scan.unchanged && !isManualTrigger) {
        return Boolean(this._context.state.result)
      }

      if (!scan.foundWindow || !scan.lines.length) {
        if (!isManualTrigger) {
          this._recordAutoPickedAugmentIfClosing(scan.cursorBandX, scan.cursorScreenY)
          this._clearOffersOnly()
        }
        return false
      }

      const catalog = this._buildCatalog()
      const matched = matchAugmentOffersFromOcrLines(scan.lines, catalog)
      const validOffers: OfferInput[] = matched.map((item, slotIndex) => ({
        slotIndex,
        augmentId: item.augmentId,
        matchedName: item.matchedName,
        matchConfidence: item.confidence,
        anchorX: item.anchorX ?? null
      }))

      // Require at least 2 recognized cards during automatic polling to prevent false positives
      // from random HUD text during normal combat. Manual trigger accepts 1+ card.
      const minMatches = isManualTrigger ? 1 : 2
      if (validOffers.length < minMatches) {
        if (!isManualTrigger) {
          this._recordAutoPickedAugmentIfClosing(scan.cursorBandX, scan.cursorScreenY)
          this._clearOffersOnly()
        }
        return false
      }

      await this._evaluateAndPublish(mode, championId, 'ocr', validOffers, scan.bandRect)
      return true
    } catch (error) {
      this._context.state.setLastError(formatError(error))
      return false
    } finally {
      this._ocrScanning = false
      this._context.state.setIsScanning(false)
    }
  }

  private _recordAutoPickedAugmentIfClosing(
    cursorBandX: number | null,
    cursorScreenY: number | null
  ) {
    const previous = this._context.state.result
    if (!previous || previous.detectionSource !== 'ocr' || !previous.offers.length) {
      return
    }

    const pickedId = inferPickedAugmentFromCursor(previous.offers, cursorBandX, cursorScreenY)
    if (pickedId === null) {
      return
    }

    if (
      this._context.state.selectedAugmentIds.includes(pickedId) ||
      this._context.state.selectedAugmentIds.length >= MAX_AUTO_SELECTED_AUGMENTS
    ) {
      return
    }

    this._autoSelectedAugmentIds = [...new Set([...this._autoSelectedAugmentIds, pickedId])]
    const merged = [
      ...new Set([
        ...this._context.state.selectedAugmentIds,
        ...this._autoSelectedAugmentIds,
        ...this._manualSelectedAugmentIds
      ])
    ]
    this._context.state.setSelectedAugmentIds(merged)
    this._context.logger.info(`Auto-recorded picked augment #${pickedId} from card selection`)
  }

  private async _evaluateAndPublish(
    mode: AugmentAdvisorMode,
    championId: number | null,
    detectionSource: AugmentDetectionSource,
    offers: OfferInput[],
    captureBand: AugmentScreenBand | null = null
  ) {
    this._lastOffers = { mode, championId, detectionSource, offers, captureBand }
    const catalog = this._buildCatalog()
    const catalogById = Object.fromEntries(catalog.map((entry) => [entry.id, entry]))

    const { details, source, enrichedOffers, overviewAugments } =
      await this._resolveOffersAcrossSources(mode, championId, offers, catalog, catalogById)

    // Record all seen augments (including rerolled, skipped, picked, and current offers + alias IDs)
    // into this match's card tracker so the remaining pool stays accurate across rerolls & rounds.
    let seenChanged = false
    for (const offer of enrichedOffers) {
      const aliasIds = this._collectCandidateIds(offer, catalog, catalogById)
      for (const id of aliasIds) {
        if (!this._seenAugmentIds.has(id)) {
          this._seenAugmentIds.add(id)
          seenChanged = true
        }
      }
    }
    const seenList = [...this._seenAugmentIds]
    if (seenChanged) {
      this._context.state.setSeenAugmentIds(seenList)
    }

    const result = buildAugmentAdvisorResult({
      mode,
      championId,
      detectionSource,
      offers: enrichedOffers,
      selectedAugmentIds: this._context.state.selectedAugmentIds,
      seenAugmentIds: seenList,
      details,
      overviewAugments,
      source,
      catalogById,
      captureBand
    })

    const signature = JSON.stringify({
      mode: result.mode,
      championId: result.championId,
      source: result.source,
      selectedAugmentIds: result.selectedAugmentIds,
      seenCount: result.poolStats?.seenCount ?? 0,
      remainingCount: result.poolStats?.remainingCount ?? 0,
      captureBand: result.captureBand,
      offers: result.offers.map((o) => ({
        slotIndex: o.slotIndex,
        augmentId: o.augmentId,
        anchorX: o.anchorX,
        score: o.score,
        synergyBonus: o.synergyBonus,
        rerollUpgradeChance: o.rerollUpgradeChance,
        isGlobalFallback: o.isGlobalFallback
      }))
    })

    if (signature === this._lastPublishedSignature) {
      return
    }

    this._lastPublishedSignature = signature
    this._context.state.setResult(result)
  }

  private async _recomputeLastOffers() {
    if (!this._lastOffers) return
    const { mode, championId, detectionSource, offers, captureBand } = this._lastOffers
    await this._evaluateAndPublish(mode, championId, detectionSource, offers, captureBand)
  }

  private _getOrderedSources(mode: AugmentAdvisorMode): ChampionDataSourceId[] {
    const preferred = this._context.championData.settings.preferredSource
    const raw: ChampionDataSourceId[] =
      mode === 'arena'
        ? [...ARENA_SOURCE_ORDER]
        : [...mayhemAugmentWinRateSourceOrder(preferred), 'opgg']

    return [...new Set(raw)].filter(
      (source) => this._context.championData.state.availability.sources[source]?.enabled
    )
  }

  private _loadDetailsForSource(
    mode: AugmentAdvisorMode,
    source: ChampionDataSourceId,
    championId: number
  ): Promise<ChampionDataDetails | null> {
    const key = `${mode}:${source}:${championId}`
    const cached = this._detailsBySourceCache.get(key)
    if (cached) return cached

    const promise = this._context.championData
      .loadDetails({ mode, source }, championId)
      .then((loaded) =>
        loaded.status === 'success' && loaded.data.sections.augments?.length ? loaded.data : null
      )
      .catch((error) => {
        this._context.logger.warn(
          `Failed to load ${mode} augment details from ${source}`,
          formatError(error)
        )
        return null
      })
      .then((data) => {
        if (!data) this._detailsBySourceCache.delete(key)
        return data
      })

    this._detailsBySourceCache.set(key, promise)
    return promise
  }

  private _loadOverviewForSource(
    mode: AugmentAdvisorMode,
    source: ChampionDataSourceId
  ): Promise<ChampionDataOverview | null> {
    const key = `${mode}:${source}`
    const cached = this._overviewBySourceCache.get(key)
    if (cached) return cached

    const promise = this._context.championData
      .loadOverview({ mode, source })
      .then((loaded) =>
        loaded.status === 'success' && loaded.data.sections.augments?.length ? loaded.data : null
      )
      .catch((error) => {
        this._context.logger.warn(
          `Failed to load ${mode} augment overview from ${source}`,
          formatError(error)
        )
        return null
      })
      .then((data) => {
        if (!data) this._overviewBySourceCache.delete(key)
        return data
      })

    this._overviewBySourceCache.set(key, promise)
    return promise
  }

  /**
   * Collects all augment IDs that share the same normalized name in the catalog.
   * Handles augments that exist under separate IDs across Arena vs ARAM Mayhem (e.g. "属性！").
   */
  private _collectCandidateIds(
    offer: OfferInput,
    catalog: readonly AugmentCatalogEntry[],
    catalogById: Readonly<Record<number, AugmentCatalogEntry>>
  ): number[] {
    const ids = new Set<number>([offer.augmentId])
    const targetNames = new Set<string>()

    if (offer.matchedName) {
      const normalized = normalizeAugmentText(offer.matchedName)
      if (normalized) targetNames.add(normalized)
    }

    for (const name of catalogById[offer.augmentId]?.names ?? []) {
      const normalized = normalizeAugmentText(name)
      if (normalized) targetNames.add(normalized)
    }

    if (targetNames.size > 0) {
      for (const entry of catalog) {
        if (entry.names.some((name) => targetNames.has(normalizeAugmentText(name)))) {
          ids.add(entry.id)
        }
      }
    }

    return [...ids]
  }

  private _findAugmentInList(
    augments: readonly ChampionAugment[] | undefined,
    candidateIds: readonly number[]
  ): ChampionAugment | null {
    if (!augments?.length) return null
    for (const id of candidateIds) {
      const found = augments.find((item) => item.augmentId === id)
      if (found) return found
    }
    return null
  }

  /**
   * Three-layer augment stat resolution to eliminate "No stats" gaps:
   * 1. Alias-ID lookup in the primary hero details source.
   * 2. Per-card backfill from secondary hero details sources (e.g. arammeta/haidoubang/qq101/opgg).
   * 3. Mode-wide augment overview fallback (tagged with isGlobalFallback = true).
   */
  private async _resolveOffersAcrossSources(
    mode: AugmentAdvisorMode,
    championId: number | null,
    offers: readonly OfferInput[],
    catalog: readonly AugmentCatalogEntry[],
    catalogById: Readonly<Record<number, AugmentCatalogEntry>>
  ): Promise<{
    details: ChampionDataDetails | null
    source: ChampionDataSourceId | null
    enrichedOffers: OfferInput[]
    overviewAugments: ChampionAugment[]
  }> {
    const sources = this._getOrderedSources(mode)
    if (!sources.length) {
      return { details: null, source: null, enrichedOffers: [...offers], overviewAugments: [] }
    }

    let primaryDetails: ChampionDataDetails | null = null
    let primarySource: ChampionDataSourceId | null = null
    const loadedDetails = new Map<ChampionDataSourceId, ChampionDataDetails | null>()

    if (championId !== null) {
      for (const source of sources) {
        const details = await this._loadDetailsForSource(mode, source, championId)
        loadedDetails.set(source, details)
        if (details) {
          primaryDetails = details
          primarySource = source
          break
        }
      }
    }

    const enrichedOffers: OfferInput[] = offers.map((offer) => ({ ...offer }))

    // Layer 1: resolve direct or alias-ID match in primary source.
    for (let i = 0; i < enrichedOffers.length; i++) {
      const offer = enrichedOffers[i]
      const candidateIds = this._collectCandidateIds(offer, catalog, catalogById)
      const direct = this._findAugmentInList(primaryDetails?.sections.augments, candidateIds)
      if (direct) {
        enrichedOffers[i] = {
          ...offer,
          augmentId: direct.augmentId
        }
      }
    }

    // Layer 2: for any card still missing hero-specific stats, query remaining sources.
    if (championId !== null) {
      const missingIndices = enrichedOffers
        .map((offer, index) => {
          const hasPrimary = Boolean(
            primaryDetails?.sections.augments?.some((item) => item.augmentId === offer.augmentId)
          )
          return hasPrimary ? -1 : index
        })
        .filter((index) => index >= 0)

      if (missingIndices.length > 0) {
        for (const source of sources) {
          if (source === primarySource) continue
          const details = loadedDetails.has(source)
            ? (loadedDetails.get(source) ?? null)
            : await this._loadDetailsForSource(mode, source, championId)
          loadedDetails.set(source, details)
          if (!details?.sections.augments?.length) continue

          for (const index of missingIndices) {
            const current = enrichedOffers[index]
            if (current.fallbackAugment) continue
            const candidateIds = this._collectCandidateIds(current, catalog, catalogById)
            const match = this._findAugmentInList(details.sections.augments, candidateIds)
            if (match) {
              enrichedOffers[index] = {
                ...current,
                augmentId: match.augmentId,
                fallbackAugment: match,
                fallbackSource: source,
                fallbackBaselineWinRate: details.summary.performance.winRate,
                fallbackBaselinePlacement: details.summary.performance.averagePlacement,
                isGlobalFallback: false
              }
            }
          }

          if (missingIndices.every((index) => Boolean(enrichedOffers[index].fallbackAugment))) {
            break
          }
        }
      }
    }

    // Layer 3: fallback to mode-wide augment overview for missing cards AND pool completion.
    const stillMissingIndices = enrichedOffers
      .map((offer, index) => {
        const hasPrimary = Boolean(
          primaryDetails?.sections.augments?.some((item) => item.augmentId === offer.augmentId)
        )
        return hasPrimary || offer.fallbackAugment ? -1 : index
      })
      .filter((index) => index >= 0)

    let overviewAugments: ChampionAugment[] = []

    for (const source of sources) {
      const overview = await this._loadOverviewForSource(mode, source)
      if (!overview?.sections.augments?.length) continue

      if (!overviewAugments.length) {
        overviewAugments = overview.sections.augments
      }

      if (stillMissingIndices.length > 0) {
        for (const index of stillMissingIndices) {
          const current = enrichedOffers[index]
          if (current.fallbackAugment) continue
          const candidateIds = this._collectCandidateIds(current, catalog, catalogById)
          const match = this._findAugmentInList(overview.sections.augments, candidateIds)
          if (match) {
            enrichedOffers[index] = {
              ...current,
              augmentId: match.augmentId,
              fallbackAugment: match,
              fallbackSource: source,
              fallbackBaselineWinRate: 0.5,
              fallbackBaselinePlacement: 4.5,
              isGlobalFallback: true
            }
          }
        }
      }

      if (
        overviewAugments.length > 0 &&
        stillMissingIndices.every((index) => Boolean(enrichedOffers[index].fallbackAugment))
      ) {
        break
      }
    }

    return {
      details: primaryDetails,
      source: primarySource,
      enrichedOffers,
      overviewAugments
    }
  }

  private _buildCatalog(): AugmentCatalogEntry[] {
    const byId = new Map<number, { names: Set<string>; description?: string; rarity?: string }>()

    for (const augment of Object.values(this._context.leagueClient.data.gameData.augments)) {
      const existing = byId.get(augment.id) ?? { names: new Set<string>() }
      if (augment.nameTRA) existing.names.add(augment.nameTRA)
      existing.rarity = augment.rarity
      byId.set(augment.id, existing)
    }

    for (const augment of this._context.extraAssets.gtimg.kiwiAugments ?? []) {
      const existing = byId.get(augment.augmentID) ?? { names: new Set<string>() }
      if (augment.name_cn) existing.names.add(augment.name_cn)
      if (augment.name_en) existing.names.add(augment.name_en)
      const desc = stripHtmlTags(augment.desc || augment.tooltip)
      if (desc) existing.description = desc
      if (!existing.rarity && augment.level) existing.rarity = augment.level
      byId.set(augment.augmentID, existing)
    }

    return [...byId.entries()].map(([id, value]) => ({
      id,
      names: [...value.names],
      description: value.description ?? null,
      rarity: value.rarity ?? null
    }))
  }

  private _resolveModeFromLcu(): AugmentAdvisorMode | null {
    const gameMode = this._context.leagueClient.data.gameflow.session?.gameData.queue.gameMode
    return mapGameModeToAdvisorMode(gameMode)
  }

  private _resolveChampionIdFromLcu(): number | null {
    const session = this._context.leagueClient.data.champSelect.session
    if (!session) return null
    const self = session.myTeam.find((member) => member.cellId === session.localPlayerCellId)
    return self && self.championId > 0 ? self.championId : null
  }

  private _clearOffersOnly() {
    if (!this._context.state.result || this._context.state.previewActive) return
    this._lastOffers = null
    this._lastPublishedSignature = ''
    this._context.state.setResult(null)
  }

  private _clearLiveState() {
    if (this._context.state.previewActive) return
    this._stopOcrLoop()
    if (this._context.state.activeMode !== null) {
      this._context.state.setActiveMode(null)
    }
    this._clearOffersOnly()
  }
}
