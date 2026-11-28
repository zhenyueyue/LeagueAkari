import {
  type AramKitChampionDetail,
  type AramKitRankedEntry,
  type AramKitVersionRecord,
  parseAramKitAugmentRankings,
  parseAramKitChampionDetail,
  parseAramKitRankings,
  parseAramKitVersions
} from '@shared/data-adapter/champion-data/aramkit'
import axios, { type AxiosInstance } from 'axios'

export interface AramKitRequestOptions {
  signal?: AbortSignal
}

export type AramKitDataset = 'all' | 'high'

export interface AramKitRankingResult {
  version: string
  dataDate: string | null
  rows: AramKitRankedEntry[]
}

const BASE_URLS = ['https://data.aramkit.cn', 'https://data.aramkit.com']

export class AramKitHttpApiAxiosHelper {
  static BASE_URL = BASE_URLS[0]

  private _versions: Promise<AramKitVersionRecord[]> | null = null

  constructor(private readonly _http: AxiosInstance) {}

  private async _get(path: string, options: AramKitRequestOptions) {
    let lastError: unknown
    for (const baseUrl of BASE_URLS) {
      try {
        const response = await this._http.get<unknown>(`${baseUrl}/${path.replace(/^\/+/, '')}`, {
          signal: options.signal
        })
        return response.data
      } catch (error) {
        if (axios.isCancel(error) || options.signal?.aborted) throw error
        lastError = error
      }
    }
    throw lastError instanceof Error ? lastError : new Error('ARAMKit request failed')
  }

  async getVersions(options: AramKitRequestOptions = {}) {
    if (!this._versions) {
      this._versions = this._get('data/versions.json', options)
        .then((data) => {
          const versions = parseAramKitVersions(data)
          if (versions.length === 0) throw new Error('ARAMKit version list is empty')
          return versions
        })
        .catch((error) => {
          this._versions = null
          throw error
        })
    }
    return this._versions
  }

  private async _resolveVersion(version: string | undefined, options: AramKitRequestOptions) {
    const versions = await this.getVersions(options)
    const match = version ? versions.find((item) => item.version === version) : versions[0]
    if (!match) throw new Error(`ARAMKit has no data for version ${version ?? 'latest'}`)
    return match
  }

  async getChampionRankings(
    version: string | undefined,
    dataset: AramKitDataset,
    options: AramKitRequestOptions = {}
  ): Promise<AramKitRankingResult> {
    const resolved = await this._resolveVersion(version, options)
    const data = await this._get(
      `${resolved.dataPath}/stats/${dataset}/champion-rankings.json`,
      options
    )
    return {
      version: resolved.version,
      dataDate: resolved.dataDate,
      rows: parseAramKitRankings(data)
    }
  }

  async getAugmentRankings(
    version: string | undefined,
    dataset: AramKitDataset,
    options: AramKitRequestOptions = {}
  ): Promise<AramKitRankingResult> {
    const resolved = await this._resolveVersion(version, options)
    const data = await this._get(
      `${resolved.dataPath}/stats/${dataset}/augment-rankings.json`,
      options
    )
    return {
      version: resolved.version,
      dataDate: resolved.dataDate,
      rows: parseAramKitAugmentRankings(data)
    }
  }

  async getChampionDetail(
    version: string | undefined,
    dataset: AramKitDataset,
    championId: number,
    options: AramKitRequestOptions = {}
  ): Promise<{ version: string; dataDate: string | null; detail: AramKitChampionDetail } | null> {
    const resolved = await this._resolveVersion(version, options)
    const data = await this._get(
      `${resolved.dataPath}/stats/${dataset}/champion-details/${championId}.json`,
      options
    )
    const detail = parseAramKitChampionDetail(data)
    return detail ? { version: resolved.version, dataDate: resolved.dataDate, detail } : null
  }
}
