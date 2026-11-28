import {
  type ArammetaChampionDetail,
  type ArammetaChampionRow,
  parseArammetaChampionDetail,
  parseArammetaTierList
} from '@shared/data-adapter/champion-data/arammeta'
import axios, { type AxiosInstance } from 'axios'

export interface ArammetaRequestOptions {
  signal?: AbortSignal
}

export class ArammetaHttpApiAxiosHelper {
  static BASE_URL = 'https://arammeta.com'

  private _tierList: Promise<ReturnType<typeof parseArammetaTierList>> | null = null
  private readonly _details = new Map<number, Promise<ArammetaChampionDetail | null>>()

  constructor(private readonly _http: AxiosInstance) {}

  private async _get(path: string, options: ArammetaRequestOptions) {
    const response = await this._http.get<unknown>(
      `${ArammetaHttpApiAxiosHelper.BASE_URL}${path}`,
      {
        signal: options.signal
      }
    )
    return response.data
  }

  async getTierList(options: ArammetaRequestOptions = {}) {
    if (!this._tierList) {
      this._tierList = this._get('/api/tier-list.json', options)
        .then((data) => {
          const parsed = parseArammetaTierList(data)
          if (parsed.champions.length === 0) throw new Error('arammeta champion list is empty')
          return parsed
        })
        .catch((error) => {
          this._tierList = null
          throw error
        })
    }
    return this._tierList
  }

  async getChampionDetail(championId: number, options: ArammetaRequestOptions = {}) {
    const cached = this._details.get(championId)
    if (cached) return cached
    const request = this.getTierList(options)
      .then(async (tierList) => {
        const champion = tierList.champions.find((item) => item.championId === championId)
        if (!champion) return null
        try {
          const data = await this._get(`/api/champions/${championId}.json`, options)
          return parseArammetaChampionDetail(data, champion)
        } catch (error) {
          if (axios.isCancel(error) || options.signal?.aborted) throw error
          return {
            champion,
            augments: [],
            coreItems: [],
            boots: [],
            summonerSpells: []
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
}
