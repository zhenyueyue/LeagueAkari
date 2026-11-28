import {
  type ChampionDataDetails,
  type ChampionDataSourceId,
  type MayhemAugmentOffers,
  augmentIdsMatchingNames,
  buildMayhemAugmentHint,
  championIdFromLiveName,
  extractMayhemAugmentOfferNames,
  extractMayhemAugmentOffers,
  mayhemAugmentCombatStarted,
  mayhemAugmentHintPhase,
  mayhemAugmentHintSourceOrder
} from '@shared/data-adapter/champion-data'
import { formatError } from '@shared/utils/errors'

import type { GameClientMain } from '../game-client'
import type { LeagueClientMain } from '../league-client'
import type { AkariLogger } from '../logger-factory'
import type { ChampionDataSourceLoader } from './context'
import type { ChampionDataSettings, ChampionDataState } from './state'

const POLL_INTERVAL_MS = 2_000

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null
}

function asText(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function liveChampionName(payload: unknown) {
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

export class MayhemAugmentOfferController {
  private _timer: ReturnType<typeof setInterval> | null = null
  private _polling = false
  private _signature = ''
  private _hadOffers = false
  private _lastGameTime = -1
  private readonly _details = new Map<string, Promise<ChampionDataDetails | null>>()

  constructor(
    private readonly _logger: AkariLogger,
    private readonly _settings: ChampionDataSettings,
    private readonly _state: ChampionDataState,
    private readonly _gameClient: GameClientMain,
    private readonly _leagueClient: LeagueClientMain,
    private readonly _loader: ChampionDataSourceLoader
  ) {}

  start() {
    if (this._timer) return
    this._timer = setInterval(() => void this._poll(), POLL_INTERVAL_MS)
  }

  stop() {
    if (this._timer) clearInterval(this._timer)
    this._timer = null
    this._resetGame()
    this._state.setMayhemAugmentOffers(null)
  }

  private _resetGame() {
    this._hadOffers = false
    this._lastGameTime = -1
  }

  private async _poll() {
    if (this._polling) return
    this._polling = true
    const abort = new AbortController()
    const timeout = setTimeout(() => abort.abort(), 1_500)
    try {
      if (!this._settings.mayhemAugmentHintEnabled) {
        this._publish(null)
        return
      }
      const stats = await this._gameClient.api.getGameStats({ signal: abort.signal })
      if (stats.data.gameMode !== 'KIWI') {
        this._resetGame()
        this._publish(null)
        return
      }
      if (this._lastGameTime >= 0 && stats.data.gameTime + 5 < this._lastGameTime) {
        this._hadOffers = false
      }
      this._lastGameTime = stats.data.gameTime

      const [gameResult, eventResult] = await Promise.allSettled([
        this._gameClient.api.getAllGameData({ signal: abort.signal }),
        this._gameClient.api.getEventData({ signal: abort.signal })
      ])
      const game = gameResult.status === 'fulfilled' ? gameResult.value.data : null
      const events = eventResult.status === 'fulfilled' ? eventResult.value.data : null
      const offerIds = extractMayhemAugmentOffers(game) ?? extractMayhemAugmentOffers(events)
      const offeredNames = [
        ...extractMayhemAugmentOfferNames(game),
        ...extractMayhemAugmentOfferNames(events)
      ]
      const phase = mayhemAugmentHintPhase({
        enabled: true,
        gameMode: stats.data.gameMode,
        gameTimeSeconds: stats.data.gameTime,
        offerIds,
        combatStarted: mayhemAugmentCombatStarted(events) || mayhemAugmentCombatStarted(game),
        previouslyHadOffers: this._hadOffers
      })
      if (offerIds && offerIds.length > 0) this._hadOffers = true
      if (phase === 'hidden') {
        this._publish(null)
        return
      }
      if (!game && !events) return

      const championId = championIdFromLiveName(
        this._leagueClient.data.gameData.champions,
        liveChampionName(game)
      )
      const matchedIds = augmentIdsMatchingNames(this._augmentNames(), offeredNames)
      const hint =
        phase === 'offered'
          ? await this._resolveOffers(championId, offerIds ?? [], matchedIds)
          : await this._resolveRecommendations(championId, matchedIds)
      this._publish(hint)
    } catch {
      this._publish(null)
    } finally {
      clearTimeout(timeout)
      this._polling = false
    }
  }

  private _augmentNames() {
    const names: Record<number, string> = {}
    for (const [id, augment] of Object.entries(this._leagueClient.data.gameData.augments)) {
      if (augment?.nameTRA) names[Number(id)] = augment.nameTRA
    }
    return names
  }

  private _publish(offers: MayhemAugmentOffers | null) {
    const signature = JSON.stringify(offers)
    if (signature === this._signature) return
    this._signature = signature
    this._state.setMayhemAugmentOffers(offers)
  }

  private async _resolveOffers(
    championId: number | null,
    offerIds: number[],
    matchedIds: ReadonlySet<number>
  ): Promise<MayhemAugmentOffers> {
    if (championId === null) {
      return buildMayhemAugmentHint({
        mode: 'offered',
        championId: null,
        baselineWinRate: null,
        source: null,
        offerIds,
        augments: [],
        matchedIds,
        groupByRarity: false
      })
    }

    for (const source of mayhemAugmentHintSourceOrder(this._settings.preferredSource)) {
      if (!this._state.availability.sources[source]?.enabled) continue
      const details = await this._loadDetails(source, championId)
      const augments = details?.sections.augments ?? []
      if (!augments.length) continue
      const hint = buildMayhemAugmentHint({
        mode: 'offered',
        championId,
        baselineWinRate: details?.summary.performance.winRate ?? null,
        source,
        offerIds,
        augments,
        matchedIds,
        groupByRarity: source === 'qq101'
      })
      if (hint.offers.some((card) => card.winRate !== null || card.pickRate !== null)) return hint
    }

    return buildMayhemAugmentHint({
      mode: 'offered',
      championId,
      baselineWinRate: null,
      source: null,
      offerIds,
      augments: [],
      matchedIds,
      groupByRarity: false
    })
  }

  private async _resolveRecommendations(
    championId: number | null,
    matchedIds: ReadonlySet<number>
  ): Promise<MayhemAugmentOffers | null> {
    if (championId === null) return null
    for (const source of mayhemAugmentHintSourceOrder(this._settings.preferredSource)) {
      if (!this._state.availability.sources[source]?.enabled) continue
      const details = await this._loadDetails(source, championId)
      const augments = details?.sections.augments ?? []
      if (!augments.length) continue
      const hint = buildMayhemAugmentHint({
        mode: 'recommendations',
        championId,
        baselineWinRate: details?.summary.performance.winRate ?? null,
        source,
        offerIds: [],
        augments,
        matchedIds,
        groupByRarity: source === 'qq101'
      })
      if (hint.offers.length > 0) return hint
    }
    return null
  }

  private _loadDetails(source: ChampionDataSourceId, championId: number) {
    const key = `${source}:${championId}`
    const cached = this._details.get(key)
    if (cached) return cached
    const request = this._loader
      .loadDetails(source, { mode: 'aram_mayhem', source }, championId)
      .catch((error) => {
        this._details.delete(key)
        this._logger.warn(`Mayhem augment rates failed for ${source}`, formatError(error))
        return null
      })
    this._details.set(key, request)
    return request
  }
}
