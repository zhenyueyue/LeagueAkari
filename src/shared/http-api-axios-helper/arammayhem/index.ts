import {
  type AramMayhemAugmentRow,
  type AramMayhemBundle,
  type AramMayhemCatalog,
  type AramMayhemChampionRow,
  type AramMayhemComboRow,
  type AramMayhemIndex,
  buildAramMayhemCatalog,
  parseAramMayhemAugments,
  parseAramMayhemChampions,
  parseAramMayhemCombos,
  parseAramMayhemIndex
} from '@shared/data-adapter/champion-data/arammayhem'
import axios, { type AxiosInstance } from 'axios'

export interface AramMayhemRequestOptions {
  signal?: AbortSignal
}

const DATA_ROOT = 'https://arammayhem.com/data/v1'
const CHAMPION_CATALOG_URL =
  'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/champion-summary.json'
const AUGMENT_CATALOG_URL =
  'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/cherry-augments.json'

export class AramMayhemHttpApiAxiosHelper {
  static DATA_ROOT = DATA_ROOT

  private _index: Promise<AramMayhemIndex> | null = null
  private _catalog: Promise<AramMayhemCatalog> | null = null

  constructor(private readonly _http: AxiosInstance) {}

  private async _get(url: string, options: AramMayhemRequestOptions) {
    const response = await this._http.get<unknown>(url, { signal: options.signal })
    return response.data
  }

  private async _getOptional(url: string, options: AramMayhemRequestOptions) {
    try {
      return await this._get(url, options)
    } catch (error) {
      if (axios.isCancel(error) || options.signal?.aborted) throw error
      if (axios.isAxiosError(error) && error.response?.status === 404) return null
      throw error
    }
  }

  async getIndex(options: AramMayhemRequestOptions = {}) {
    if (!this._index) {
      this._index = this._get(`${DATA_ROOT}/index.json`, options)
        .then((data) => {
          const index = parseAramMayhemIndex(data)
          if (index.patches.length === 0) throw new Error('ARAMMayhem patch index is empty')
          return index
        })
        .catch((error) => {
          this._index = null
          throw error
        })
    }
    return this._index
  }

  async getCatalog(options: AramMayhemRequestOptions = {}) {
    if (!this._catalog) {
      this._catalog = Promise.all([
        this._get(CHAMPION_CATALOG_URL, options),
        this._get(AUGMENT_CATALOG_URL, options)
      ])
        .then(([champions, augments]) => {
          const catalog = buildAramMayhemCatalog(champions, augments)
          if (catalog.championIdsByKey.size === 0) {
            throw new Error('ARAMMayhem champion id catalog is empty')
          }
          return catalog
        })
        .catch((error) => {
          this._catalog = null
          throw error
        })
    }
    return this._catalog
  }

  async loadBundle(
    patch: string | undefined,
    options: AramMayhemRequestOptions = {}
  ): Promise<AramMayhemBundle> {
    const index = await this.getIndex(options)
    const selected =
      (patch ? index.patches.find((item) => item.patch === patch) : undefined) ??
      index.patches.find((item) => item.patch === index.latestPatch) ??
      index.patches[0]
    if (!selected?.championsUrl) throw new Error('ARAMMayhem champion file is missing')

    const [catalog, championsResponse, augmentsResponse, combosResponse] = await Promise.all([
      this.getCatalog(options),
      this._get(selected.championsUrl, options),
      selected.augmentsUrl
        ? this._getOptional(selected.augmentsUrl, options)
        : Promise.resolve(null),
      selected.combosUrl ? this._getOptional(selected.combosUrl, options) : Promise.resolve(null)
    ])

    const champions: AramMayhemChampionRow[] = parseAramMayhemChampions(championsResponse)
    const augments: AramMayhemAugmentRow[] = augmentsResponse
      ? parseAramMayhemAugments(augmentsResponse)
      : []
    const combos: AramMayhemComboRow[] = combosResponse ? parseAramMayhemCombos(combosResponse) : []
    if (champions.length === 0) throw new Error('ARAMMayhem champion file has no rows')

    return {
      patch: selected.patch,
      dataDate: selected.statsDate,
      champions,
      augments,
      combos,
      catalog
    }
  }
}
