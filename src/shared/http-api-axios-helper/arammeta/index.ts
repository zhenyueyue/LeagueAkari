import {
  type ArammetaChampionDetail,
  type ArammetaChampionRow,
  type ArammetaOverviewInput,
  parseArammetaChampionDetail,
  parseArammetaTierList
} from '@shared/data-adapter/champion-data/arammeta'
import axios, { type AxiosInstance } from 'axios'

import { type ArammetaResponseCache, type ArammetaStoredResponse } from './cache'

export type ArammetaRoute = 'direct' | 'proxy'
export type ArammetaRouteOrder = 'direct-first' | 'proxy-first'

export interface ArammetaRequestOptions {
  signal?: AbortSignal
  bypassCache?: boolean
}

export interface ArammetaTierList extends ArammetaOverviewInput {
  cached: boolean
}

/** GitHub Pages keeps this response for 10 minutes. Skip a repeat download for a bit longer. */
export const ARAMMETA_FRESH_MS = 30 * 60 * 1000
export const ARAMMETA_TIMEOUT_MS = 20_000

/**
 * arammeta.com is the GitHub Pages site. jsDelivr serves the same files from
 * Lanternko/arammeta main:docs/api, which is reachable when Pages is slow.
 */
export const ARAMMETA_ORIGINS = [
  'https://arammeta.com',
  'https://cdn.jsdelivr.net/gh/Lanternko/arammeta@main/docs'
] as const

export function arammetaRouteSequence(order: ArammetaRouteOrder): ArammetaRoute[] {
  return order === 'proxy-first' ? ['proxy', 'direct'] : ['direct', 'proxy']
}

export function isArammetaBlockedByClient(error: unknown) {
  const cause = error instanceof Error && 'cause' in error ? String(error.cause ?? '') : ''
  const message = error instanceof Error ? error.message : String(error)
  return `${message} ${cause}`.includes('ERR_BLOCKED_BY_CLIENT')
}

export class ArammetaHttpApiAxiosHelper {
  private _tierList: Promise<ArammetaTierList> | null = null
  private readonly _details = new Map<number, Promise<ArammetaChampionDetail | null>>()

  constructor(
    private readonly _clients: Record<ArammetaRoute, AxiosInstance>,
    private readonly _cache: ArammetaResponseCache | null = null,
    private readonly _routeOrder: () => ArammetaRouteOrder = () => 'direct-first',
    private readonly _now: () => number = Date.now,
    private readonly _sleep: (ms: number) => Promise<void> = (ms) =>
      new Promise((resolve) => setTimeout(resolve, ms))
  ) {}

  async getTierList(options: ArammetaRequestOptions = {}) {
    if (!options.bypassCache && this._tierList) return this._tierList
    const request = this._loadTierList(options).catch((error) => {
      if (this._tierList === request) this._tierList = null
      throw error
    })
    this._tierList = request
    return request
  }

  async getChampionDetail(championId: number, options: ArammetaRequestOptions = {}) {
    if (!options.bypassCache) {
      const cached = this._details.get(championId)
      if (cached) return cached
    }
    const request = this.getTierList(options)
      .then(async (tierList) => {
        const champion = tierList.champions.find((item) => item.championId === championId)
        if (!champion) return null
        try {
          return await this._loadChampion(tierList, champion, options)
        } catch (error) {
          if (this._isAbort(error, options.signal)) throw error
          return {
            champion,
            augments: [],
            coreItems: [],
            boots: [],
            summonerSpells: [],
            cached: tierList.cached
          } satisfies ArammetaChampionDetail
        }
      })
      .catch((error) => {
        this._details.delete(championId)
        throw error
      })
    this._details.set(championId, request)
    return request
  }

  findChampion(champions: ArammetaChampionRow[], championId: number) {
    return champions.find((item) => item.championId === championId) ?? null
  }

  private async _loadTierList(options: ArammetaRequestOptions): Promise<ArammetaTierList> {
    const stored = options.bypassCache ? null : await this._cache?.readTierList()
    if (stored && this._isFresh(stored)) {
      return this._tierListFromStored(stored, false)
    }

    try {
      const body = await this._get('/api/tier-list.json', options)
      const parsed = parseArammetaTierList(body)
      if (parsed.champions.length === 0) throw new Error('arammeta champion list is empty')
      const savedAt = this._now()
      await this._cache?.writeTierList({ savedAt, patch: parsed.patch, body })
      return { ...parsed, cached: false }
    } catch (error) {
      if (this._isAbort(error, options.signal)) throw error
      if (!stored) throw error
      return this._tierListFromStored(stored, true)
    }
  }

  private async _loadChampion(
    tierList: ArammetaTierList,
    champion: ArammetaChampionRow,
    options: ArammetaRequestOptions
  ) {
    const stored = options.bypassCache
      ? null
      : await this._cache?.readChampion(tierList.patch, champion.championId)
    if (stored && (this._isFresh(stored) || tierList.cached)) {
      return { ...parseArammetaChampionDetail(stored.body, champion), cached: tierList.cached }
    }

    try {
      const body = await this._get(`/api/champions/${champion.championId}.json`, options)
      await this._cache?.writeChampion(tierList.patch, champion.championId, {
        savedAt: this._now(),
        patch: tierList.patch,
        body
      })
      return { ...parseArammetaChampionDetail(body, champion), cached: false }
    } catch (error) {
      if (this._isAbort(error, options.signal) || !stored) throw error
      return { ...parseArammetaChampionDetail(stored.body, champion), cached: true }
    }
  }

  private _tierListFromStored(stored: ArammetaStoredResponse, cached: boolean): ArammetaTierList {
    const parsed = parseArammetaTierList(stored.body)
    if (parsed.champions.length === 0) throw new Error('arammeta champion list is empty')
    return { ...parsed, cached }
  }

  private _isFresh(stored: ArammetaStoredResponse) {
    return this._now() - stored.savedAt < ARAMMETA_FRESH_MS
  }

  private async _get(path: string, options: ArammetaRequestOptions) {
    let lastError: unknown
    for (const route of arammetaRouteSequence(this._routeOrder())) {
      for (const origin of ARAMMETA_ORIGINS) {
        for (let attempt = 0; attempt < 2; attempt += 1) {
          options.signal?.throwIfAborted()
          if (attempt > 0) await this._sleep(1_000)
          try {
            const response = await this._clients[route].get<unknown>(`${origin}${path}`, {
              signal: options.signal,
              timeout: ARAMMETA_TIMEOUT_MS
            })
            return response.data
          } catch (error) {
            if (this._isAbort(error, options.signal)) throw error
            lastError = error
            if (isArammetaBlockedByClient(error)) break
          }
        }
      }
    }
    throw lastError instanceof Error ? lastError : new Error('arammeta request failed')
  }

  private _isAbort(error: unknown, signal?: AbortSignal) {
    return Boolean(signal?.aborted) || axios.isCancel(error)
  }
}
