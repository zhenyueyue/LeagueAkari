import {
  type HexdataAugmentRow,
  type HexdataChampionDetail,
  type HexdataChampionRow,
  type HexdataItemRow,
  type HexdataMeta,
  hexdataDetailFromHeroAugmentItems,
  parseHexdataAiSummaryMeta,
  parseHexdataAugmentsHtml,
  parseHexdataHeroHtml,
  parseHexdataHeroesHtml,
  parseHexdataItemsHtml
} from '@shared/data-adapter/champion-data/hexdata'
import axios, { type AxiosInstance } from 'axios'

export interface HexdataRequestOptions {
  signal?: AbortSignal
}

const BASE_URL = 'https://hexdata.com.cn'

/**
 * Hexdata public client.
 *
 * robots.txt allows `/data/ai-summary.json` and `/api/hexdata/answer-cards`, and forbids bulk
 * crawler access to `/data/` + `/api/`. The SPA itself loads
 * `/data/hero-augment-items/{id}.json` after a `hexpage` cookie from the homepage; that is the
 * user-directed path we mirror for champion details (no login). Bulk `/data/heroes/*.json`
 * returns `data_closed` without an account and is not used.
 */
export class HexdataHttpApiAxiosHelper {
  static BASE_URL = BASE_URL

  private _meta: Promise<HexdataMeta> | null = null
  private _heroes: Promise<HexdataChampionRow[]> | null = null
  private _augments: Promise<HexdataAugmentRow[]> | null = null
  private _items: Promise<HexdataItemRow[]> | null = null
  private readonly _details = new Map<number, Promise<HexdataChampionDetail | null>>()
  private _session: Promise<void> | null = null
  private _hexpageCookie: string | null = null

  constructor(private readonly _http: AxiosInstance) {}

  private async _ensureSession(options: HexdataRequestOptions) {
    if (this._hexpageCookie) return
    if (!this._session) {
      this._session = (async () => {
        const response = await this._http.get<string>(`${BASE_URL}/`, {
          signal: options.signal,
          responseType: 'text',
          headers: {
            Accept: 'text/html,application/xhtml+xml',
            Referer: `${BASE_URL}/`
          },
          transformResponse: [(data) => data]
        })
        const setCookie = response.headers?.['set-cookie']
        const cookies = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : []
        for (const entry of cookies) {
          const match = /(?:^|,\s*)hexpage=([^;]+)/i.exec(entry)
          if (match) {
            this._hexpageCookie = `hexpage=${match[1]}`
            break
          }
        }
        // Some stacks expose a single combined header; also accept axios cookie jar side effects.
        if (!this._hexpageCookie) {
          const raw = typeof response.headers?.['set-cookie'] === 'string' ? response.headers['set-cookie'] : ''
          const match = /hexpage=([^;]+)/i.exec(raw)
          if (match) this._hexpageCookie = `hexpage=${match[1]}`
        }
      })().catch((error) => {
        this._session = null
        throw error
      })
    }
    await this._session
  }

  private _cookieHeaders() {
    return this._hexpageCookie ? { Cookie: this._hexpageCookie } : {}
  }

  private async _getText(path: string, options: HexdataRequestOptions) {
    const response = await this._http.get<string>(`${BASE_URL}${path}`, {
      signal: options.signal,
      responseType: 'text',
      headers: {
        Accept: 'text/html,application/json;q=0.9,*/*;q=0.8',
        Referer: `${BASE_URL}/`,
        ...this._cookieHeaders()
      },
      transformResponse: [(data) => data]
    })
    return typeof response.data === 'string' ? response.data : String(response.data ?? '')
  }

  private async _getJson(path: string, options: HexdataRequestOptions) {
    const response = await this._http.get<unknown>(`${BASE_URL}${path}`, {
      signal: options.signal,
      headers: {
        Accept: 'application/json',
        Referer: `${BASE_URL}/`,
        ...this._cookieHeaders()
      }
    })
    return response.data
  }

  async getMeta(options: HexdataRequestOptions = {}) {
    if (!this._meta) {
      this._meta = this._getJson('/data/ai-summary.json', options)
        .then((data) => {
          const meta = parseHexdataAiSummaryMeta(data)
          if (!meta.patch) throw new Error('Hexdata ai-summary is missing reportPatch')
          return meta
        })
        .catch((error) => {
          this._meta = null
          throw error
        })
    }
    return this._meta
  }

  async getHeroes(options: HexdataRequestOptions = {}) {
    if (!this._heroes) {
      this._heroes = this._getText('/heroes', options)
        .then((html) => {
          const rows = parseHexdataHeroesHtml(html)
          if (rows.length === 0) throw new Error('Hexdata heroes page parsed empty')
          return rows
        })
        .catch((error) => {
          this._heroes = null
          throw error
        })
    }
    return this._heroes
  }

  async getAugments(options: HexdataRequestOptions = {}) {
    if (!this._augments) {
      this._augments = this._getText('/augments', options)
        .then((html) => parseHexdataAugmentsHtml(html))
        .catch((error) => {
          this._augments = null
          throw error
        })
    }
    return this._augments
  }

  async getItems(options: HexdataRequestOptions = {}) {
    if (!this._items) {
      this._items = this._getText('/items', options)
        .then((html) => parseHexdataItemsHtml(html))
        .catch((error) => {
          this._items = null
          throw error
        })
    }
    return this._items
  }

  async getChampionDetail(championId: number, options: HexdataRequestOptions = {}) {
    const cached = this._details.get(championId)
    if (cached) return cached

    const request = (async () => {
      await this._ensureSession(options)
      const heroes = await this.getHeroes(options).catch(() => [] as HexdataChampionRow[])
      const hero = heroes.find((item) => item.championId === championId) ?? null

      // Prefer the SPA's hero-augment-items dump (cookie-gated, no login).
      try {
        const payload = await this._getJson(`/data/hero-augment-items/${championId}.json`, options)
        const fromHai = hexdataDetailFromHeroAugmentItems(payload, hero)
        if (fromHai) return fromHai
      } catch (error) {
        if (axios.isCancel(error) || options.signal?.aborted) throw error
        // Fall through to HTML.
      }

      if (!hero) return null
      const html = await this._getText(hero.path, options)
      return parseHexdataHeroHtml(html, championId)
    })().catch((error) => {
      this._details.delete(championId)
      if (axios.isCancel(error) || options.signal?.aborted) throw error
      throw error
    })

    this._details.set(championId, request)
    return request
  }
}
