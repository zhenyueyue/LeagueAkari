import { NATIVE_SUPPORT } from '@main/native'
import {
  type AugmentAdvisorMode,
  type AugmentCatalogEntry,
  type AugmentDetectionSource,
  type AugmentScreenBand,
  type OfferInput,
  OfferStabilizer,
  type PairSynergyIndex,
  buildAugmentAdvisorResult,
  buildAugmentCatalog,
  buildPairSynergyIndex,
  buildTencentAugmentKeyIndex,
  computeCardPairSynergy,
  countOcrColumns,
  matchAugmentOffersFromOcrLines,
  normalizeAugmentText,
  ocrColumnCenters,
  snapAnchorsToPrevious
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
import { augmentSlotAnchors } from './layout'
import type { AugmentOcrExecutor } from './ocr-executor'
import {
  TENCENT_LOG_OFFER_TTL_MS,
  TencentLogAugmentSource,
  type TencentLogOffers,
  type TencentLogPick
} from './tencent-log/source'

const LIVE_POLL_INTERVAL_MS = 2_000
const OCR_ACTIVE_OFFER_INTERVAL_MS = 350
const OCR_IDLE_INTERVAL_MS = 800
const FOREGROUND_POLL_INTERVAL_MS = 400
const MAX_AUTO_SELECTED_AUGMENTS = 4
/** Consecutive failed live-API polls tolerated before the advisor drops its live state. */
const POLL_FAILURES_BEFORE_CLEAR = 3
/** Live API calls can be slow while the augment screen is up; do not treat that as "game gone". */
const POLL_TIMEOUT_MS = 2_500
/** Extra frame-diff-free OCR passes after a miss on a screen that looks like offers. */
const OFFER_MISS_RETRIES = 4
/** Max time one evaluation waits for champion-data (network) before publishing without it. */
const DATA_LOAD_BUDGET_MS = 3_000
/** A single card must match at least this well to be accepted when it is the only match. */
const SINGLE_MATCH_MIN_CONFIDENCE = 0.95
const TIMED_OUT = Symbol('timed-out')
/** Max time one evaluation waits for 海斗榜 pair synergy before publishing without it. */
const PAIR_SYNERGY_BUDGET_MS = 1_500
/** Normalized names of augments whose card should show the champion's recommended items. */
const ITEM_AUGMENT_NAMES = new Set(['命运之武器', 'weaponofdestiny'])
const MAX_RECOMMENDED_ITEMS = 3
/** After the log reports a pick, ignore OCR while the selection panel animates away. */
const LOG_PICK_OCR_SUPPRESS_MS = 1_500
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

export class AugmentAdvisorController {
  private _pollTimer: ReturnType<typeof setInterval> | null = null
  private _foregroundTimer: ReturnType<typeof setInterval> | null = null
  private _checkingForeground = false
  private _ocrTimer: ReturnType<typeof setTimeout> | null = null
  private _polling = false
  private _ocrScanning = false
  /** True after stop(); guards the background OCR availability check. */
  private _stopped = false
  private _lastApiOffersAt = 0
  private _lastPublishedSignature = ''
  private _publishedAnchors: number[] = []
  private _ocrRetriesLeft = 0
  private _offerMissStreak = 0
  private _pollFailures = 0
  private readonly _lateRefreshPromises = new WeakSet<Promise<unknown>>()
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

  /** Exact offers of the current round from the CN Tencent log; null when none / consumed. */
  private _logOffers: TencentLogOffers | null = null
  /** Wall time of the last pick / game-end clear; FG must not resurrect older log offers. */
  private _panelDismissedAt = 0
  private _logPickSuppressUntil = 0
  /** Bumped to drop in-flight publishes after a pick or newer offer round. */
  private _publishSeq = 0
  private readonly _tencentLog: TencentLogAugmentSource
  private _tencentKeyIndex: {
    source: unknown
    resolve: (key: string) => number | null
  } | null = null
  /** Slot-level hysteresis for OCR reads (exact sources bypass it). */
  private readonly _stabilizer = new OfferStabilizer<OfferInput>()

  private readonly _pairSynergyCache = new Map<number, Promise<PairSynergyIndex | null>>()
  private readonly _detailsBySourceCache = new Map<string, Promise<ChampionDataDetails | null>>()
  private readonly _overviewBySourceCache = new Map<string, Promise<ChampionDataOverview | null>>()

  constructor(
    private readonly _context: AugmentAdvisorMainContext,
    private readonly _ocrExecutor: AugmentOcrExecutor,
    tencentLog?: TencentLogAugmentSource
  ) {
    this._tencentLog =
      tencentLog ??
      new TencentLogAugmentSource({
        logger: this._context.logger,
        isEnabled: () => this._context.settings.enabled && this._context.settings.tencentLogEnabled,
        getRegion: () => this._context.leagueClient.state?.auth?.region ?? null,
        getPuuid: () => this._context.leagueClient.data.summoner.me?.puuid ?? null,
        resolveKey: (key) => this._resolveTencentKey(key),
        onOffers: (offers) => this._handleLogOffers(offers),
        onPicked: (pick) => this._handleLogPick(pick)
      })
  }

  async start() {
    this._stopped = false
    this._setupShortcuts()
    this._watchSettings()
    this._watchTencentLog()
    // Do not block shard init (and therefore main-window creation) on the PowerShell OCR ping.
    void this._runOcrAvailabilityCheck()
    this._startPolling()
    this._startForegroundPolling()
  }

  private async _runOcrAvailabilityCheck() {
    try {
      await this._checkOcrAvailability()
    } catch (error) {
      this._context.logger.warn(
        `Augment advisor OCR availability check failed: ${formatError(error)}`
      )
      return
    }
    if (this._stopped) return
    if (!this._context.state.ocrAvailable) return

    // The live-client poll would otherwise start the OCR loop only on its next tick (or later,
    // when an API offer made it return early).
    this._ensureOcrLoop()
    if (this._context.settings.enabled && this._context.state.activeMode) {
      void this._probeForegroundNow('ocr-available', {
        uncached: this._context.state.gameForeground !== true
      })
    }
  }

  stop() {
    this._stopped = true
    if (this._pollTimer) {
      clearInterval(this._pollTimer)
      this._pollTimer = null
    }
    if (this._foregroundTimer) {
      clearInterval(this._foregroundTimer)
      this._foregroundTimer = null
    }
    this._stopOcrLoop()
    this._tencentLog.stop()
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
    this._publishedAnchors = []
    this._logOffers = null
    this._stabilizer.reset()
    this._resetOfferMissTracking()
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
        if (phase === 'InProgress' && !this._context.state.previewActive) {
          // New game: re-arm mode from LCU (if known) and flush any 693 that arrived during load
          // before the live client poll started — otherwise game 2+ can miss the first offer.
          const mode = this._resolveModeFromLcu()
          if (mode && mode !== this._context.state.activeMode) {
            this._context.state.setActiveMode(mode)
          }
          if ((mode ?? this._context.state.activeMode) === 'aram_mayhem') {
            this._flushPendingLogOffers()
          }
          // Remake starts a new League of Legends.exe — drop stale PIDs and probe immediately.
          this._context.gameClient?.invalidateGameClientPidCache?.()
          void this._probeForegroundNow('in-progress', { uncached: true })
          return
        }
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
          this._publishedAnchors = []
          this._pollFailures = 0
          this._logOffers = null
          this._logPickSuppressUntil = 0
          this._stabilizer.reset()
          this._resetOfferMissTracking()
          this._stopOcrLoop()
          this._ocrExecutor.resetFrameCache()
          this._context.state.setResult(null)
          this._context.state.setGameForeground(false)
          this._context.state.setSelectionUiVisible(false)
          this._panelDismissedAt = Date.now()
        }
      }
    )
  }

  /**
   * Keep the Tencent log tailed whenever the advisor is enabled (CN checks stay inside the source).
   * Stopping it between Mayhem games seeks to EOF and drops the next game's first 693 offers —
   * that was a common "only the first game/round shows the overlay" failure, especially with OCR off.
   */
  private _watchTencentLog() {
    this._context.mobxUtils.reaction(
      () => this._context.settings.enabled,
      (enabled) => {
        if (enabled) {
          this._tencentLog.start()
        } else {
          this._tencentLog.stop()
          this._logOffers = null
        }
      },
      { fireImmediately: true }
    )

    this._context.mobxUtils.reaction(
      () => this._context.state.activeMode,
      (mode) => {
        if (mode === 'aram_mayhem') {
          this._flushPendingLogOffers()
        }
      }
    )
  }

  /** Publish log offers that arrived before live mode was set, or that sat unseen after a restart. */
  private _flushPendingLogOffers() {
    if (this._context.state.previewActive) return
    if (this._context.state.activeMode !== 'aram_mayhem') return
    const pending =
      this._freshLogOffers() ??
      this._tencentLog.currentOffers
    if (!pending?.augmentIds.length) return
    this._logOffers = pending
    void this._publishLogOffers(
      pending,
      'aram_mayhem',
      this._context.state.championId,
      [],
      [],
      null
    ).catch((error) => this._context.state.setLastError(formatError(error)))
  }

  private _resolveTencentKey(key: string): number | null {
    const kiwi = this._context.extraAssets.gtimg.kiwiAugments
    if (!this._tencentKeyIndex || this._tencentKeyIndex.source !== kiwi) {
      this._tencentKeyIndex = { source: kiwi, resolve: buildTencentAugmentKeyIndex(kiwi) }
    }
    return this._tencentKeyIndex.resolve(key)
  }

  private _freshLogOffers(): TencentLogOffers | null {
    if (!this._logOffers) return null
    // Prefer the controller stash: log rotation / identity pause can clear the source's
    // currentOffers while a still-fresh 693 is waiting for Mayhem mode to engage (game 2+).
    if (Date.now() - this._logOffers.at > TENCENT_LOG_OFFER_TTL_MS) {
      this._logOffers = null
      return null
    }
    const current = this._tencentLog.currentOffers
    if (
      current &&
      current.augmentIds.length === this._logOffers.augmentIds.length &&
      current.augmentIds.every((id, index) => id === this._logOffers!.augmentIds[index])
    ) {
      this._logOffers = current
      return current
    }
    return this._logOffers
  }

  /** New exact offers (a new round or a reroll) from the Tencent log. */
  private _handleLogOffers(offers: TencentLogOffers | null) {
    // null = source dropped its current offers (rotation / pause / TTL). Keep a still-fresh
    // stash so game-2 flush is not wiped by a main.log replace between 693 and mode engage.
    if (!offers) {
      return
    }
    this._logOffers = offers
    if (this._context.state.previewActive) return
    this._logPickSuppressUntil = 0
    this._publishSeq++

    let mode = this._context.state.activeMode ?? this._resolveModeFromLcu()
    if (mode && mode !== this._context.state.activeMode) {
      this._context.state.setActiveMode(mode)
    }
    // Mayhem overlay is the primary consumer of 693/694. Stash until live mode is known.
    if (mode !== 'aram_mayhem') {
      this._context.logger.info(
        `Tencent log 693 stashed (mode=${mode ?? 'null'}); waiting for Mayhem engage`
      )
      return
    }

    // Always publish exact log ids. Visibility is gated by shouldAutoShow (gameForeground).
    // Waiting for FG/OCR here left game-2 remakes blank: OCR scans set FG without calling
    // _onGameBecameForeground, and the FG poller skipped while the OCR timer was armed, so a
    // 693 never became a result before the 694 cleared the stash (see t286u 19:31:59→19:32:25).
    // Ignore log offers that are not newer than the last panel dismiss (stale replay / FG resurrect).
    if (this._panelDismissedAt && offers.at < this._panelDismissedAt) {
      this._context.logger.info(
        `Tencent log 693 ignored (at=${offers.at} < dismissedAt=${this._panelDismissedAt})`
      )
      return
    }

    const fgBefore = this._context.state.gameForeground === true
    this._context.logger.info(
      `Tencent log 693 publishing ${offers.augmentIds.length} offers (fg=${fgBefore})`
    )
    this._showSelectionUi('tencent-log-693')
    void this._publishLogOffers(offers, mode, this._context.state.championId, [], [], null).catch(
      (error) => this._context.state.setLastError(formatError(error))
    )
    const ocrUsable =
      this._context.settings.autoOcrEnabled &&
      this._context.state.ocrAvailable &&
      this._ocrExecutor.isSupported()
    if (ocrUsable) this._ocrRetriesLeft = Math.max(this._ocrRetriesLeft, 2)

    // t287u: remake left fg=false for the whole offer; do not wait for the next 400ms poll.
    if (!fgBefore) {
      this._context.gameClient?.invalidateGameClientPidCache?.()
      void this._probeForegroundNow('log-693', { uncached: true }).then((fg) => {
        if (fg !== true && this._context.state.result?.offers.length) {
          this._context.logger.info(
            'Augment shouldAutoShow blocked: gameForeground still false after 693 probe (offers present)'
          )
        }
      })
    }
  }

  /** The Tencent log reported which slot was picked: exact, replaces the cursor guess. */
  private _handleLogPick(pick: TencentLogPick) {
    this._logOffers = null
    this._publishSeq++
    if (this._context.state.previewActive) return
    if (pick.augmentId !== null) {
      this._commitAutoPickedAugment(pick.augmentId, 'Tencent log')
    } else {
      this._context.logger.info(
        `Tencent log 694 pick index=${pick.index} with no matching offers (overlay may never have published)`
      )
    }
    this._logPickSuppressUntil = Date.now() + LOG_PICK_OCR_SUPPRESS_MS
    this._stabilizer.reset()
    this._resetOfferMissTracking()
    this._clearPendingOffers('tencent-log-694')
  }

  private async _publishLogOffers(
    logOffers: TencentLogOffers,
    mode: AugmentAdvisorMode,
    championId: number | null,
    ocrOffers: readonly OfferInput[],
    columnCenters: readonly number[],
    band: AugmentScreenBand | null
  ) {
    const publishSeq = this._publishSeq
    const ids = logOffers.augmentIds
    const count = ids.length
    const ocrAnchorById = new Map<number, number>()
    for (const offer of ocrOffers) {
      if (typeof offer.anchorX === 'number') ocrAnchorById.set(offer.augmentId, offer.anchorX)
    }

    // Horizontal positions come from the fixed Mayhem card layout (3/4-card slot centers), not
    // from `(i+0.5)/N` across the band (that pulls outer plaques off the cards). OCR only confirms
    // which names sit in which left-to-right slot when the column count matches.
    const layoutAnchors = augmentSlotAnchors(count)
    let anchors: number[]
    if (layoutAnchors) {
      anchors = layoutAnchors
    } else if (columnCenters.length === count) {
      anchors = [...columnCenters]
    } else if (ids.every((id) => ocrAnchorById.has(id))) {
      anchors = ids.map((id) => ocrAnchorById.get(id)!)
    } else if (this._publishedAnchors.length === count) {
      anchors = [...this._publishedAnchors]
    } else {
      anchors = ids.map((_, index) => Number(((index + 0.5) / count).toFixed(4)))
    }

    const offers: OfferInput[] = ids.map((augmentId, slotIndex) => ({
      slotIndex,
      augmentId,
      matchConfidence: 1,
      anchorX: anchors[slotIndex] ?? null
    }))
    const captureBand =
      band ?? this._context.state.result?.captureBand ?? this._lastOffers?.captureBand ?? null
    this._stabilizer.reset()
    await this._evaluateAndPublish(mode, championId, 'log', offers, captureBand, publishSeq)
  }

  private async _checkOcrAvailability() {
    if (!this._ocrExecutor.isSupported()) {
      if (this._stopped) return
      this._context.state.setOcrAvailable(false)
      return
    }
    const available = await this._ocrExecutor.checkAvailability()
    // A late result after stop()/dispose must not touch state (dispose already killed the worker).
    if (this._stopped) return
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
    if (!this._context.settings.enabled || !this._context.state.activeMode) {
      if (this._context.state.gameForeground) {
        this._context.logger.info('Augment FG true→false (no activeMode / disabled)')
        this._context.state.setGameForeground(false)
      }
      return
    }
    // When FG is already false (typical after TerminatedInError), force a fresh PID list —
    // a stale cached game-1 PID can make every poll return false until remake cache empties.
    const uncached = this._context.state.gameForeground !== true
    await this._probeForegroundNow('poll', { uncached })
  }

  /**
   * One FG probe. Used by the poller, InProgress re-arm, and immediately after a 693 that
   * published while fg was still false (t287u 19:44:35).
   */
  private async _probeForegroundNow(
    reason: string,
    options: { uncached?: boolean } = {}
  ): Promise<boolean | null> {
    if (this._checkingForeground) {
      this._context.logger.info(`Augment FG probe skipped (busy; reason=${reason})`)
      return null
    }
    this._checkingForeground = true
    try {
      const { foreground, source } = await this._detectGameForeground(options)
      if (foreground === null) {
        this._context.logger.info(
          `Augment FG probe null (source=${source}; reason=${reason}; state=${this._context.state.gameForeground})`
        )
        return null
      }
      if (foreground !== this._context.state.gameForeground) {
        const wasInFront = this._context.state.gameForeground === true
        this._context.state.setGameForeground(foreground)
        this._context.logger.info(
          `Augment FG ${wasInFront ? 'true' : 'false'}→${foreground ? 'true' : 'false'} (source=${source}; reason=${reason})`
        )
        if (foreground && !wasInFront) {
          this._onGameBecameForeground()
        }
      }
      return foreground
    } catch (error) {
      this._context.logger.warn(`Failed to check game foreground: ${formatError(error)}`)
      return null
    } finally {
      this._checkingForeground = false
    }
  }

  /** League game window just came to the front: surface any offers already known for this round. */
  private _onGameBecameForeground() {
    if (this._context.state.previewActive) return
    const mode = this._context.state.activeMode
    if (!mode) return

    const hasResult = Boolean(this._context.state.result?.offers.length)
    const logOffers = this._freshLogOffers()
    // Never resurrect offers from before a real dismiss (694 / game end).
    const canRepublishLog =
      Boolean(logOffers?.augmentIds.length) &&
      (!this._panelDismissedAt || logOffers!.at >= this._panelDismissedAt)
    const uiVisible = this._context.state.selectionUiVisible
    this._context.logger.info(
      `Augment FG rose: hasResult=${hasResult}; selectionUi=${uiVisible}; pendingLog=${canRepublishLog}`
    )
    // In-game picker hide is independent of alt-tab. Do not force selectionUiVisible here —
    // only refresh/publish when the picker was already considered visible (e.g. 693 while FG false).
    if (canRepublishLog && logOffers && uiVisible) {
      void this._publishLogOffers(logOffers, mode, this._context.state.championId, [], [], null).catch(
        (error) => this._context.state.setLastError(formatError(error))
      )
    } else if (canRepublishLog && logOffers && !hasResult) {
      // 693 stashed data with no published result yet: publish + arm UI (same as first 693).
      this._showSelectionUi('fg-rise-log')
      void this._publishLogOffers(logOffers, mode, this._context.state.championId, [], [], null).catch(
        (error) => this._context.state.setLastError(formatError(error))
      )
    }

    const ocrUsable =
      this._context.settings.autoOcrEnabled &&
      this._context.state.ocrAvailable &&
      this._ocrExecutor.isSupported()
    // Keep OCR hunting while offers are pending so a re-shown picker can restore the overlay.
    if (ocrUsable && (uiVisible || hasResult || canRepublishLog)) {
      this._ocrRetriesLeft = Math.max(this._ocrRetriesLeft, 2)
      void this._runOcrScan(mode, this._context.state.championId, false).catch((error) =>
        this._context.state.setLastError(formatError(error))
      )
    }
  }

  private async _detectGameForeground(
    options: { uncached?: boolean } = {}
  ): Promise<{ foreground: boolean | null; source: string }> {
    if (NATIVE_SUPPORT.isProcessForeground.available && this._context.gameClient) {
      if (options.uncached && this._context.gameClient.isGameClientForegroundUncached) {
        const foreground = await this._context.gameClient.isGameClientForegroundUncached()
        return { foreground, source: 'native-uncached' }
      }
      const foreground = await this._context.gameClient.isGameClientForegroundCached()
      return { foreground, source: 'native-cached' }
    }

    if (this._ocrExecutor.isSupported() && this._context.state.ocrAvailable) {
      // Prefer a lightweight foreground IPC even while a scan is finishing: if the worker is
      // busy we get null and retry on the next poll / post-693 probe instead of writing false.
      if (this._ocrScanning) {
        return { foreground: null, source: 'ocr-scanning' }
      }
      const foreground = await this._ocrExecutor.isGameForeground()
      return { foreground, source: 'ocr' }
    }

    return { foreground: true, source: 'fallback-allow' }
  }

  private async _poll() {
    if (this._polling) return
    if (!this._context.settings.enabled || this._context.state.previewActive) return

    this._polling = true
    const abort = new AbortController()
    const timeout = setTimeout(() => abort.abort(), POLL_TIMEOUT_MS)
    try {
      const stats = await this._context.gameClient.api.getGameStats({ signal: abort.signal })
      const mode = mapGameModeToAdvisorMode(stats.data.gameMode)
      if (!mode) {
        this._pollFailures = 0
        this._clearLiveState()
        return
      }

      const modeChanged = mode !== this._context.state.activeMode
      this._context.state.setActiveMode(mode)
      if (modeChanged && mode === 'aram_mayhem') {
        this._flushPendingLogOffers()
        this._context.gameClient?.invalidateGameClientPidCache?.()
        void this._probeForegroundNow('live-mode-engage', { uncached: true })
      }

      const game = await this._context.gameClient.api.getAllGameData({ signal: abort.signal })
      this._pollFailures = 0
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
        const layoutAnchors = augmentSlotAnchors(apiOfferIds.length)
        const offers: OfferInput[] = apiOfferIds.map((augmentId, slotIndex) => ({
          slotIndex,
          augmentId,
          anchorX: layoutAnchors?.[slotIndex] ?? null
        }))
        await this._evaluateAndPublish(mode, championId, 'api', offers)
        return
      }

      // 2. Ensure the dedicated fast OCR loop is running while in KIWI / CHERRY.
      this._pollFailures = 0
      this._ensureOcrLoop()
    } catch {
      // The live client API is slow or briefly unavailable while the augment screen is up. Only
      // drop the live state (stops OCR, removes the overlay) after several failures in a row, or a
      // single hiccup would wipe the offers of the current round.
      this._pollFailures++
      if (this._pollFailures >= POLL_FAILURES_BEFORE_CLEAR) {
        this._clearLiveState()
      }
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
      const pendingOffers = Boolean(
        this._context.state.result?.offers.length || this._freshLogOffers()
      )
      const nextDelay =
        pendingOffers || this._ocrRetriesLeft > 0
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
    // The log just reported the pick: the closing panel must not be re-read as new offers.
    if (!isManualTrigger && Date.now() < this._logPickSuppressUntil) return false

    this._ocrScanning = true
    this._context.state.setIsScanning(true)
    this._context.state.setLastError(null)

    // After a miss on a static offer screen the frame never changes again, so the frame-diff skip
    // would swallow every later scan. Also bypass frame-diff while hunting for a re-shown picker
    // (hidden panel with offers still pending) so an empty→cards transition is never skipped.
    const huntingPanelReshow =
      !isManualTrigger &&
      !this._context.state.selectionUiVisible &&
      Boolean(this._context.state.result?.offers.length || this._freshLogOffers())
    const ignoreFrameDiff =
      (!isManualTrigger && this._ocrRetriesLeft > 0) || huntingPanelReshow
    if (!isManualTrigger && this._ocrRetriesLeft > 0) this._ocrRetriesLeft--

    try {
      const scan = await this._ocrExecutor.scanAugmentCards({
        forceOcr: isManualTrigger,
        ignoreFrameDiff
      })
      this._context.state.setLastOcrDurationMs(scan.durationMs)

      if (
        typeof scan.gameForeground === 'boolean' &&
        !NATIVE_SUPPORT.isProcessForeground.available
      ) {
        const wasInFront = this._context.state.gameForeground === true
        if (scan.gameForeground !== wasInFront) {
          this._context.state.setGameForeground(scan.gameForeground)
          this._context.logger.info(
            `Augment FG ${wasInFront ? 'true' : 'false'}→${scan.gameForeground ? 'true' : 'false'} (source=ocr-scan)`
          )
          if (scan.gameForeground && !wasInFront) {
            this._onGameBecameForeground()
          }
        }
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
          this._handleOfferMiss(scan, false, ignoreFrameDiff)
        }
        return false
      }

      const catalog = this._buildCatalog()
      const matched = matchAugmentOffersFromOcrLines(scan.lines, catalog)
      const layoutAnchors = augmentSlotAnchors(matched.length)
      const validOffers: OfferInput[] = matched.map((item, slotIndex) => ({
        slotIndex,
        augmentId: item.augmentId,
        matchedName: item.matchedName,
        matchConfidence: item.confidence,
        // Prefer fixed slot centers so 3-card and 4-card plaques stay on the cards; OCR order is
        // left-to-right, OCR x is only a fallback for unknown counts.
        anchorX: layoutAnchors?.[slotIndex] ?? item.anchorX ?? null
      }))

      // Automatic polling wants 2+ recognized cards so random HUD text during combat cannot pop the
      // overlay. A lone card is still accepted when it is an (almost) exact name hit and the band
      // shows 2+ text columns: a round where the other cards are unknown, rare or misread by the
      // OCR must not lose the whole overlay. Manual trigger accepts 1+ card.
      const columns = countOcrColumns(scan.lines)

      // CN Tencent log offers are exact. If OCR sees the card band again, re-show the picker
      // overlay for the same pending offers (hide/show toggle — not a new 693).
      const logOffers = this._freshLogOffers()
      const logPending =
        Boolean(logOffers?.augmentIds.length) &&
        (!this._panelDismissedAt || logOffers!.at >= this._panelDismissedAt)
      const uiVisible = this._context.state.selectionUiVisible
      // While the picker is up, column count alone can confirm it is still on screen.
      // While hunting for a re-show after hide, require real card matches so combat HUD
      // text in the band cannot resurrect the overlay.
      const cardsVisible = uiVisible
        ? validOffers.length > 0 || columns >= 2
        : validOffers.length >= 2 ||
          (validOffers.length === 1 &&
            columns >= 2 &&
            (validOffers[0].matchConfidence ?? 0) >= SINGLE_MATCH_MIN_CONFIDENCE)
      if (logOffers && logPending && cardsVisible) {
        this._resetOfferMissTracking()
        this._showSelectionUi('ocr-panel-visible')
        await this._publishLogOffers(
          logOffers,
          mode,
          championId,
          validOffers,
          ocrColumnCenters(scan.lines),
          scan.bandRect
        )
        return true
      }

      const accepted =
        isManualTrigger ||
        validOffers.length >= 2 ||
        (validOffers.length === 1 &&
          columns >= 2 &&
          (validOffers[0].matchConfidence ?? 0) >= SINGLE_MATCH_MIN_CONFIDENCE)

      if (!accepted || !validOffers.length) {
        if (!isManualTrigger) {
          this._handleOfferMiss(scan, columns >= 2, ignoreFrameDiff)
        }
        return false
      }

      this._resetOfferMissTracking()
      // Slot-level hysteresis: keep briefly missed cards, confirm slot changes over two reads.
      if (isManualTrigger || this._context.state.result?.detectionSource !== 'ocr') {
        this._stabilizer.reset()
      }
      const stableOffers = this._stabilizer
        .update(validOffers, Date.now())
        .map((offer, slotIndex) => ({ ...offer, slotIndex }))
      this._showSelectionUi('ocr-match')
      await this._evaluateAndPublish(mode, championId, 'ocr', stableOffers, scan.bandRect)
      return true
    } catch (error) {
      this._context.state.setLastError(formatError(error))
      return false
    } finally {
      this._ocrScanning = false
      this._context.state.setIsScanning(false)
    }
  }

  private _resetOfferMissTracking() {
    this._offerMissStreak = 0
    this._ocrRetriesLeft = 0
  }

  /**
   * An OCR pass did not yield enough recognized cards.
   * - With pending offers and the picker marked visible: hide the overlay only (picker toggle).
   *   Offers stay until 694 / game end so a re-show can bring the same plaques back.
   * - With no pending offers: if the band looks like an offer screen (2+ text columns), retry a
   *   few times in case the OCR was run mid-animation or misread a title.
   */
  private _handleOfferMiss(
    _scan: { cursorBandX: number | null; cursorScreenY: number | null },
    looksLikeOffers: boolean,
    wasRetry: boolean
  ) {
    const previous = this._context.state.result
    const pending =
      previous &&
      (previous.detectionSource === 'ocr' || previous.detectionSource === 'log') &&
      previous.offers.length
    if (pending) {
      // Already hidden for a toggle: keep hunting via OCR loop; do not treat as a pick.
      if (!this._context.state.selectionUiVisible) {
        return
      }
      this._offerMissStreak++
      // One clean miss is enough to treat the picker as hidden; keep offers for re-show.
      if (this._offerMissStreak >= 1) {
        this._resetOfferMissTracking()
        this._hideSelectionUi('ocr-panel-hidden')
      } else {
        this._ocrRetriesLeft = Math.max(this._ocrRetriesLeft, 1)
      }
      return
    }

    this._offerMissStreak = 0
    if (looksLikeOffers && !wasRetry) {
      this._ocrRetriesLeft = OFFER_MISS_RETRIES
    }
  }

  private _commitAutoPickedAugment(pickedId: number, origin = 'card selection') {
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
    this._context.logger.info(`Auto-recorded picked augment #${pickedId} from ${origin}`)
  }

  private async _evaluateAndPublish(
    mode: AugmentAdvisorMode,
    championId: number | null,
    detectionSource: AugmentDetectionSource,
    offers: OfferInput[],
    captureBand: AugmentScreenBand | null = null,
    publishSeq: number | null = null
  ) {
    // Keep each plaque where it already is while OCR only wobbles by a few pixels.
    const snappedAnchors = snapAnchorsToPrevious(
      offers.map((offer) => offer.anchorX ?? null),
      this._publishedAnchors
    )
    offers = offers.map((offer, index) => ({ ...offer, anchorX: snappedAnchors[index] }))
    const stableAnchors = snappedAnchors.filter((anchor): anchor is number => anchor !== null)
    if (stableAnchors.length) {
      this._publishedAnchors = stableAnchors
    }

    this._lastOffers = { mode, championId, detectionSource, offers, captureBand }
    const catalog = this._buildCatalog()
    const catalogById = Object.fromEntries(catalog.map((entry) => [entry.id, entry]))

    const { details, source, enrichedOffers, overviewAugments, allDetails } =
      await this._resolveOffersAcrossSources(mode, championId, offers, catalog, catalogById)

    await this._attachPairSynergyAndItems(
      mode,
      championId,
      enrichedOffers,
      allDetails,
      catalog,
      catalogById
    )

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
        isGlobalFallback: o.isGlobalFallback,
        pairLinks: o.pairLinks,
        recommendedItemIds: o.recommendedItemIds
      }))
    })

    if (publishSeq !== null && publishSeq !== this._publishSeq) {
      // A newer offer round or a pick landed while data was still loading — do not revive a stale panel.
      return
    }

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

  private _loadPairSynergy(
    championId: number,
    augmentIds: number[]
  ): Promise<PairSynergyIndex | null> {
    const useHexdata =
      this._context.championData.settings.hexdataSessionCookie.trim().length > 0 &&
      this._context.championData.state.availability.sources.hexdata?.enabled !== false
    // Hexdata pairs are offer-scoped; only cache the champion-scoped 海斗榜 fallback.
    if (!useHexdata) {
      const cached = this._pairSynergyCache.get(championId)
      if (cached) return cached
    }

    const promise = this._context.championData
      .loadAugmentPairSynergy(championId, { augmentIds })
      .then((table) => (table?.pairs.length ? buildPairSynergyIndex(table.pairs) : null))
      .catch((error) => {
        this._context.logger.warn(
          `Failed to load augment pair synergy for ${championId}`,
          formatError(error)
        )
        return null
      })
      .then((index) => {
        if (!useHexdata) {
          if (!index) this._pairSynergyCache.delete(championId)
        }
        return index
      })

    if (!useHexdata) this._pairSynergyCache.set(championId, promise)
    return promise
  }

  /**
   * Adds real 海克斯联动 data (Hexdata interactions when cookie set, else 海斗榜) to every offer, scored against the
   * augments the player already owns, and recommended core items to item-granting augments such as
   * 命运之武器. Without data nothing is attached and the scorer keeps its previous behavior.
   */
  private async _attachPairSynergyAndItems(
    mode: AugmentAdvisorMode,
    championId: number | null,
    offers: OfferInput[],
    allDetails: ReadonlyArray<{ source: ChampionDataSourceId; details: ChampionDataDetails }>,
    catalog: readonly AugmentCatalogEntry[],
    catalogById: Readonly<Record<number, AugmentCatalogEntry>>
  ) {
    const ownedGroups = this._context.state.selectedAugmentIds.map((id) =>
      this._collectCandidateIds({ slotIndex: -1, augmentId: id }, catalog, catalogById)
    )

    const pairAugmentIds = [
      ...new Set([
        ...offers.flatMap((offer) => this._collectCandidateIds(offer, catalog, catalogById)),
        ...ownedGroups.flat()
      ])
    ]

    const pairEnabled =
      mode === 'aram_mayhem' &&
      championId !== null &&
      (this._context.championData.state.availability.sources.haidoubang?.enabled !== false ||
        (this._context.championData.settings.hexdataSessionCookie.trim().length > 0 &&
          this._context.championData.state.availability.sources.hexdata?.enabled !== false))
    const pairIndex = pairEnabled
      ? await this._withinBudget(
          this._loadPairSynergy(championId!, pairAugmentIds),
          Date.now() + PAIR_SYNERGY_BUDGET_MS
        )
      : null

    const itemSource = allDetails.find((entry) =>
      entry.details.sections.itemBuilds?.some(
        (slot) => slot.slot === 'core' && slot.options.length > 0
      )
    )
    const recommendedItemIds: number[] = []
    for (const slot of itemSource?.details.sections.itemBuilds ?? []) {
      if (slot.slot !== 'core') continue
      for (const option of slot.options) {
        for (const itemId of option.itemIds) {
          if (recommendedItemIds.length >= MAX_RECOMMENDED_ITEMS) break
          if (!recommendedItemIds.includes(itemId)) recommendedItemIds.push(itemId)
        }
      }
    }

    for (let i = 0; i < offers.length; i++) {
      const offer = offers[i]
      const candidateIds = this._collectCandidateIds(offer, catalog, catalogById)

      if (pairIndex) {
        const owned = ownedGroups.filter((group) => !group.some((id) => candidateIds.includes(id)))
        offers[i] = {
          ...offers[i],
          pairSynergy: computeCardPairSynergy(pairIndex, candidateIds, owned)
        }
      }

      const grantsItem =
        candidateIds.some((id) =>
          (catalogById[id]?.names ?? []).some((name) =>
            ITEM_AUGMENT_NAMES.has(normalizeAugmentText(name))
          )
        ) ||
        (offer.matchedName
          ? ITEM_AUGMENT_NAMES.has(normalizeAugmentText(offer.matchedName))
          : false)
      if (grantsItem && recommendedItemIds.length) {
        offers[i] = {
          ...offers[i],
          recommendedItemIds: [...recommendedItemIds],
          recommendedItemSource: itemSource?.source ?? null
        }
      }
    }
  }

  private async _withinBudget<T>(promise: Promise<T | null>, deadline: number): Promise<T | null> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<typeof TIMED_OUT>((resolve) => {
      timer = setTimeout(() => resolve(TIMED_OUT), Math.max(0, deadline - Date.now()))
    })
    try {
      const value = await Promise.race([promise, timeout])
      if (value !== TIMED_OUT) return value as T | null

      if (!this._lateRefreshPromises.has(promise)) {
        this._lateRefreshPromises.add(promise)
        void promise.then((late) => {
          if (late) void this._recomputeLastOffers()
        })
      }
      return null
    } finally {
      clearTimeout(timer)
    }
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
    allDetails: Array<{ source: ChampionDataSourceId; details: ChampionDataDetails }>
  }> {
    const sources = this._getOrderedSources(mode)
    if (!sources.length) {
      return {
        details: null,
        source: null,
        enrichedOffers: [...offers],
        overviewAugments: [],
        allDetails: []
      }
    }

    // Champion data may need a network round trip. Never hold the overlay back for longer than the
    // budget: publish with what is available now and refresh once the data arrives.
    const deadline = Date.now() + DATA_LOAD_BUDGET_MS

    let primaryDetails: ChampionDataDetails | null = null
    let primarySource: ChampionDataSourceId | null = null
    const loadedDetails = new Map<ChampionDataSourceId, ChampionDataDetails | null>()

    if (championId !== null) {
      for (const source of sources) {
        const details = await this._withinBudget(
          this._loadDetailsForSource(mode, source, championId),
          deadline
        )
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
            : await this._withinBudget(
                this._loadDetailsForSource(mode, source, championId),
                deadline
              )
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
      const overview = await this._withinBudget(this._loadOverviewForSource(mode, source), deadline)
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

    const allDetails: Array<{ source: ChampionDataSourceId; details: ChampionDataDetails }> = []
    if (primaryDetails && primarySource) {
      allDetails.push({ source: primarySource, details: primaryDetails })
    }
    for (const [loadedSource, loaded] of loadedDetails) {
      if (loaded && loadedSource !== primarySource) {
        allDetails.push({ source: loadedSource, details: loaded })
      }
    }

    return {
      details: primaryDetails,
      source: primarySource,
      enrichedOffers,
      overviewAugments,
      allDetails
    }
  }

  private _buildCatalog(): AugmentCatalogEntry[] {
    return buildAugmentCatalog(
      Object.values(this._context.leagueClient.data.gameData.augments),
      this._context.extraAssets.gtimg.kiwiAugments
    )
  }

  private _resolveModeFromLcu(): AugmentAdvisorMode | null {
    const gameMode =
      this._context.leagueClient.data.gameflow?.session?.gameData?.queue?.gameMode ?? null
    return mapGameModeToAdvisorMode(gameMode)
  }

  private _resolveChampionIdFromLcu(): number | null {
    const session = this._context.leagueClient.data.champSelect.session
    if (!session) return null
    const self = session.myTeam.find((member) => member.cellId === session.localPlayerCellId)
    return self && self.championId > 0 ? self.championId : null
  }

  /** Picker toggled off (or not on screen): hide overlay but keep pending offers for re-show. */
  private _hideSelectionUi(reason: string) {
    if (this._context.state.selectionUiVisible) {
      this._context.logger.info(`Augment selection UI hidden (${reason}); keeping pending offers`)
    }
    this._context.state.setSelectionUiVisible(false)
  }

  /** Picker on screen again (or new 693): allow shouldAutoShow while offers are still pending. */
  private _showSelectionUi(reason: string) {
    if (!this._context.state.selectionUiVisible) {
      this._context.logger.info(`Augment selection UI shown (${reason})`)
    }
    this._context.state.setSelectionUiVisible(true)
  }

  /** Real end of the round: pick (694) or leaving the game — clear offers so they cannot resurrect. */
  private _clearPendingOffers(reason: string) {
    this._context.logger.info(`Augment pending offers cleared (${reason})`)
    this._context.state.setSelectionUiVisible(false)
    this._panelDismissedAt = Date.now()
    this._logOffers = null
    this._clearOffersOnly()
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
    // The screen may still show the same offers when the loop restarts: make the first scans
    // bypass the frame-diff shortcut or the unchanged frame would never be re-recognized.
    this._ocrRetriesLeft = 2
    if (this._context.state.activeMode !== null) {
      this._context.state.setActiveMode(null)
    }
    this._clearOffersOnly()
  }
}
