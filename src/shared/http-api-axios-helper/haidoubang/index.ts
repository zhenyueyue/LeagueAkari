import {
  type HaidoubangCohort,
  type HaidoubangIndex,
  parseHaidoubangAugmentBoard,
  parseHaidoubangBuildOrders,
  parseHaidoubangCohort,
  parseHaidoubangHeroBoard,
  parseHaidoubangIndex
} from '@shared/data-adapter/champion-data/haidoubang'
import axios, { type AxiosInstance } from 'axios'

export interface HaidoubangRequestOptions {
  signal?: AbortSignal
}

const BASE_URLS = ['https://haidoubang.com', 'https://mayhemtier.com']

export class HaidoubangHttpApiAxiosHelper {
  static BASE_URL = BASE_URLS[0]

  private _index: Promise<HaidoubangIndex> | null = null
  private readonly _cohorts = new Map<string, Promise<HaidoubangCohort | null>>()

  constructor(private readonly _http: AxiosInstance) {}

  private async _get(path: string, options: HaidoubangRequestOptions) {
    let lastError: unknown
    for (const baseUrl of BASE_URLS) {
      try {
        const response = await this._http.get<unknown>(`${baseUrl}${path}`, {
          signal: options.signal
        })
        return response.data
      } catch (error) {
        if (axios.isCancel(error) || options.signal?.aborted) throw error
        lastError = error
      }
    }
    throw lastError instanceof Error ? lastError : new Error('海斗榜 request failed')
  }

  async getIndex(options: HaidoubangRequestOptions = {}) {
    if (!this._index) {
      this._index = this._get('/snapshots/current.json?schema=2', options)
        .then((data) => {
          const index = parseHaidoubangIndex(data)
          if (index.patches.length === 0) throw new Error('海斗榜 patch list is empty')
          return index
        })
        .catch((error) => {
          this._index = null
          throw error
        })
    }
    return this._index
  }

  private async _resolvePatch(patch: string | undefined, options: HaidoubangRequestOptions) {
    const index = await this.getIndex(options)
    const match = patch ? index.patches.find((item) => item.patch === patch) : index.patches[0]
    if (!match) throw new Error(`海斗榜 has no snapshot for ${patch ?? 'latest'}`)
    return match
  }

  /**
   * 海斗榜 moved the hero board from `/snapshots/{generation}/{patch}/board.json` to
   * `/snapshots/{generation}/views/board-v1/{patch}/board.json`. Try the current location first and
   * fall back to the old one for older snapshots.
   */
  private async _getBoard(
    resolved: { generation: string; patch: string },
    options: HaidoubangRequestOptions
  ) {
    const generation = encodeURIComponent(resolved.generation)
    const patch = encodeURIComponent(resolved.patch)

    try {
      return await this._get(`/snapshots/${generation}/views/board-v1/${patch}/board.json`, options)
    } catch (error) {
      if (axios.isCancel(error) || options.signal?.aborted) throw error
      return this._get(`/snapshots/${resolved.generation}/${resolved.patch}/board.json`, options)
    }
  }

  async getOverview(patch: string | undefined, options: HaidoubangRequestOptions = {}) {
    const resolved = await this._resolvePatch(patch, options)
    const root = `/snapshots/${resolved.generation}/${resolved.patch}`
    const [board, augments] = await Promise.all([
      this._getBoard(resolved, options),
      this._get(`${root}/augment-board.json`, options)
    ])
    return {
      patch: resolved.patch,
      updatedAt: resolved.updatedAt,
      champions: parseHaidoubangHeroBoard(board),
      augments: parseHaidoubangAugmentBoard(augments)
    }
  }

  async getCohort(
    patch: string | undefined,
    championId: number,
    options: HaidoubangRequestOptions = {}
  ) {
    const resolved = await this._resolvePatch(patch, options)
    const key = `${resolved.generation}:${resolved.patch}:${championId}`
    const cached = this._cohorts.get(key)
    if (cached) return cached
    const request = (async () => {
      const root = `/snapshots/${resolved.generation}/${resolved.patch}`
      const [cohort, builds] = await Promise.all([
        this._get(`${root}/hero-cohorts/${championId}/all.json`, options),
        this._get(`${root}/build-orders.json`, options).catch((error) => {
          if (axios.isCancel(error) || options.signal?.aborted) throw error
          return null
        })
      ])
      const coreBuilds = builds ? parseHaidoubangBuildOrders(builds, championId) : []
      return parseHaidoubangCohort(cohort, coreBuilds)
    })().catch((error) => {
      this._cohorts.delete(key)
      throw error
    })
    this._cohorts.set(key, request)
    return request
  }
}
