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
import {
  hexdataDetailFromAuthenticatedHero,
  parseHexdataAugmentPairs
} from '@shared/data-adapter/champion-data/hexdata-auth'
import axios, { type AxiosInstance } from 'axios'

export interface HexdataRequestOptions {
  signal?: AbortSignal
}

const SITE_URL = 'https://hexdata.com.cn'
/** Account API the SPA uses for logged-in `view=full` hero dumps. */
const ACCOUNT_API_URL = 'https://box.hexdata.com.cn'

export type HexdataSessionCookieProvider = () => string | null | undefined

/**
 * Hexdata client.
 *
 * Public / logged-out (全量): homepage `hexpage` + `/data/hero-augment-items/{id}.json`, HTML lists.
 * Logged-in Cookie (高分段): member API
 * `box.hexdata.com.cn/v1/member/hexdata/high-tier/...` with `view=full|summary`.
 * Never logs cookie values.
 */
export class HexdataHttpApiAxiosHelper {
  static BASE_URL = SITE_URL
  static ACCOUNT_API_URL = ACCOUNT_API_URL

  private _meta: Promise<HexdataMeta> | null = null
  private _heroes: Promise<HexdataChampionRow[]> | null = null
  private _augments: Promise<HexdataAugmentRow[]> | null = null
  private _items: Promise<HexdataItemRow[]> | null = null
  private readonly _details = new Map<number, Promise<HexdataChampionDetail | null>>()
  private _session: Promise<void> | null = null
  private _hexpageCookie: string | null = null
  private _formula: Promise<unknown> | null = null

  constructor(
    private readonly _http: AxiosInstance,
    private readonly _getSessionCookie: HexdataSessionCookieProvider = () => null
  ) {}

  /** True when the user saved a Hexdata Cookie string in local settings. */
  hasSessionCookie() {
    return Boolean(this._normalizedSessionCookie())
  }

  clearCaches() {
    this._meta = null
    this._heroes = null
    this._augments = null
    this._items = null
    this._details.clear()
    this._session = null
    this._hexpageCookie = null
    this._formula = null
  }

  private _normalizedSessionCookie() {
    const raw = this._getSessionCookie()?.trim()
    return raw ? raw : null
  }

  private async _ensurePublicSession(options: HexdataRequestOptions) {
    if (this._hexpageCookie || this._normalizedSessionCookie()) return
    if (!this._session) {
      this._session = (async () => {
        const response = await this._http.get<string>(`${SITE_URL}/`, {
          signal: options.signal,
          responseType: 'text',
          headers: {
            Accept: 'text/html,application/xhtml+xml',
            Referer: `${SITE_URL}/`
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
        if (!this._hexpageCookie) {
          const raw =
            typeof response.headers?.['set-cookie'] === 'string'
              ? response.headers['set-cookie']
              : ''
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

  private _cookieHeader() {
    return this._normalizedSessionCookie() ?? this._hexpageCookie
  }

  private _cookieHeaders() {
    const cookie = this._cookieHeader()
    return cookie ? { Cookie: cookie } : {}
  }

  private async _getText(path: string, options: HexdataRequestOptions) {
    const response = await this._http.get<string>(`${SITE_URL}${path}`, {
      signal: options.signal,
      responseType: 'text',
      headers: {
        Accept: 'text/html,application/json;q=0.9,*/*;q=0.8',
        Referer: `${SITE_URL}/`,
        ...this._cookieHeaders()
      },
      transformResponse: [(data) => data]
    })
    return typeof response.data === 'string' ? response.data : String(response.data ?? '')
  }

  private async _getSiteJson(path: string, options: HexdataRequestOptions) {
    const response = await this._http.get<unknown>(`${SITE_URL}${path}`, {
      signal: options.signal,
      headers: {
        Accept: 'application/json',
        Referer: `${SITE_URL}/`,
        ...this._cookieHeaders()
      }
    })
    return response.data
  }

  /**
   * Logged-in dataset: Hexdata SPA uses `/v1/member/hexdata/high-tier/...` for 高分段.
   * `/v1/web/hexdata/standard/...` is 全量 and is not used while a Cookie is configured.
   */
  private _authenticatedDatasetBase() {
    return `${ACCOUNT_API_URL}/v1/member/hexdata/high-tier`
  }

  private async _getAccountJson(path: string, view: 'full' | 'summary', options: HexdataRequestOptions) {
    const cookie = this._normalizedSessionCookie()
    if (!cookie) throw new Error('Hexdata session cookie is not configured')
    const response = await this._http.get<unknown>(
      `${this._authenticatedDatasetBase()}/${path}?view=${view}`,
      {
        signal: options.signal,
        headers: {
          Accept: 'application/json',
          Origin: SITE_URL,
          Referer: `${SITE_URL}/`,
          Cookie: cookie
        }
      }
    )
    return response.data
  }

  async getMeta(options: HexdataRequestOptions = {}) {
    if (!this._meta) {
      this._meta = this._getSiteJson('/data/ai-summary.json', options)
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

  private async _getFormula(options: HexdataRequestOptions) {
    if (!this._formula) {
      this._formula = this._getAccountJson('hero_formula_items.json', 'full', options).catch(
        (error) => {
          this._formula = null
          throw error
        }
      )
    }
    return this._formula
  }

  async getAugmentPairs(augmentId: number, options: HexdataRequestOptions = {}) {
    if (!this.hasSessionCookie()) return []
    const payload = await this._getAccountJson(`augment-pairs/${augmentId}.json`, 'full', options)
    return parseHexdataAugmentPairs(payload, augmentId)
  }

  async getChampionDetail(championId: number, options: HexdataRequestOptions = {}) {
    const cached = this._details.get(championId)
    if (cached) return cached

    const request = (async () => {
      const heroes = await this.getHeroes(options).catch(() => [] as HexdataChampionRow[])
      const hero = heroes.find((item) => item.championId === championId) ?? null

      if (this.hasSessionCookie()) {
        try {
          const [full, summary, formula] = await Promise.all([
            this._getAccountJson(`heroes/${championId}.json`, 'full', options),
            this._getAccountJson(`heroes/${championId}.json`, 'summary', options).catch(() => null),
            this._getFormula(options).catch(() => null)
          ])
          const detail = hexdataDetailFromAuthenticatedHero({
            championId,
            full,
            summary: summary ?? undefined,
            formula: formula ?? undefined,
            summaryHero: hero
          })
          if (detail) return detail
        } catch (error) {
          if (axios.isCancel(error) || options.signal?.aborted) throw error
          // High-tier member path failed: fall through to public 全量 HAI / HTML.
        }
      }

      await this._ensurePublicSession(options)
      try {
        const payload = await this._getSiteJson(
          `/data/hero-augment-items/${championId}.json`,
          options
        )
        const fromHai = hexdataDetailFromHeroAugmentItems(payload, hero)
        if (fromHai) return fromHai
      } catch (error) {
        if (axios.isCancel(error) || options.signal?.aborted) throw error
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
