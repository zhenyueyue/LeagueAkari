import {
  type ChampionDataDetails,
  type ChampionDataSourceId,
  type MayhemAugmentOffers,
  extractMayhemAugmentOffers,
  isMayhemAugmentTrap,
  mayhemAugmentWinRateSourceOrder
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

function championIdFromAlias(
  champions: Record<number, { alias?: string }>,
  championName: string | null
) {
  if (!championName) return null
  const normalized = championName.toLowerCase().replace(/[^a-z0-9]/g, '')
  const alias = normalized.replace(/^gamecharacterdisplayname/, '')
  for (const [id, champion] of Object.entries(champions)) {
    const candidate = (champion.alias ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
    if (candidate && (candidate === normalized || candidate === alias)) return Number(id)
  }
  return null
}

export class MayhemAugmentOfferController {
  private _timer: ReturnType<typeof setInterval> | null = null
  private _polling = false
  private _signature = ''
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
    this._state.setMayhemAugmentOffers(null)
  }

  private async _poll() {
    if (this._polling) return
    this._polling = true
    const abort = new AbortController()
    const timeout = setTimeout(() => abort.abort(), 1_500)
    try {
      const stats = await this._gameClient.api.getGameStats({ signal: abort.signal })
      if (stats.data.gameMode !== 'KIWI') {
        this._publish(null)
        return
      }
      const game = await this._gameClient.api.getAllGameData({ signal: abort.signal })
      const offerIds = extractMayhemAugmentOffers(game.data)
      if (!offerIds?.length) {
        this._publish(null)
        return
      }
      const championId = championIdFromAlias(
        this._leagueClient.data.gameData.champions,
        liveChampionName(game.data)
      )
      const offers = await this._resolveOffers(championId, offerIds)
      this._publish(offers)
    } catch {
      this._publish(null)
    } finally {
      clearTimeout(timeout)
      this._polling = false
    }
  }

  private _publish(offers: MayhemAugmentOffers | null) {
    const signature = JSON.stringify(offers)
    if (signature === this._signature) return
    this._signature = signature
    this._state.setMayhemAugmentOffers(offers)
  }

  private async _resolveOffers(
    championId: number | null,
    offerIds: number[]
  ): Promise<MayhemAugmentOffers> {
    if (championId === null) {
      return {
        championId: null,
        baselineWinRate: null,
        source: null,
        offers: blankOffers(offerIds)
      }
    }

    for (const source of mayhemAugmentWinRateSourceOrder(this._settings.preferredSource)) {
      if (!this._state.availability.sources[source]?.enabled) continue
      const details = await this._loadDetails(source, championId)
      if (!details?.sections.augments?.length) continue
      const cards = offerIds.map((augmentId) => {
        const augment = details.sections.augments?.find((item) => item.augmentId === augmentId)
        const winRate = augment?.performance.winRate ?? null
        const games = augment?.performance.games ?? null
        const baselineWinRate = details.summary.performance.winRate
        return {
          augmentId,
          winRate,
          games,
          trap: isMayhemAugmentTrap({ winRate, games, baselineWinRate }),
          source
        }
      })
      if (cards.some((card) => card.winRate !== null)) {
        return {
          championId,
          baselineWinRate: details.summary.performance.winRate,
          source,
          offers: cards
        }
      }
    }

    return {
      championId,
      baselineWinRate: null,
      source: null,
      offers: blankOffers(offerIds)
    }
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

function blankOffers(offerIds: number[]): MayhemAugmentOffers['offers'] {
  return offerIds.map((augmentId) => ({
    augmentId,
    winRate: null,
    games: null,
    trap: false,
    source: null
  }))
}
