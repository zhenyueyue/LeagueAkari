import type {
  ChampionDataDetails,
  ChampionDataLoadResult,
  ChampionDataOverview,
  ChampionDataQuery,
  ChampionDataSourceId
} from '@shared/data-adapter/champion-data'
import {
  CHAMPION_DATA_ARAMKIT_FEATURE_GATE,
  CHAMPION_DATA_ARAMMETA_FEATURE_GATE,
  CHAMPION_DATA_HAIDOUBANG_FEATURE_GATE,
  CHAMPION_DATA_HEXDATA_FEATURE_GATE,
  CHAMPION_DATA_OPGG_FEATURE_GATE,
  CHAMPION_DATA_QQ101_FEATURE_GATE
} from '@shared/types/champion-data'

import type { FeatureGatingMain } from '../feature-gating'
import type { AkariLogger } from '../logger-factory'
import type { SetterSettingService } from '../setting-factory/setter-setting-service'
import type { ChampionDataSettings, ChampionDataState } from './state'

export const CHAMPION_DATA_MAIN_NAMESPACE = 'champion-data-main'
export const CHAMPION_DATA_OPGG_NAMESPACE = `${CHAMPION_DATA_MAIN_NAMESPACE}/opgg`
export {
  CHAMPION_DATA_ARAMKIT_FEATURE_GATE,
  CHAMPION_DATA_ARAMMETA_FEATURE_GATE,
  CHAMPION_DATA_HAIDOUBANG_FEATURE_GATE,
  CHAMPION_DATA_HEXDATA_FEATURE_GATE,
  CHAMPION_DATA_OPGG_FEATURE_GATE,
  CHAMPION_DATA_QQ101_FEATURE_GATE
}

export interface ChampionDataMainContext {
  namespace: string
  featureGating: FeatureGatingMain
  logger: AkariLogger
  settingService: SetterSettingService<ChampionDataSettings>
  settings: ChampionDataSettings
  state: ChampionDataState
}

export interface ChampionDataLoadOptions {
  signal?: AbortSignal
}

export interface ChampionDataSourceLoader {
  loadPatches(
    source: ChampionDataSourceId,
    query: ChampionDataQuery,
    options?: ChampionDataLoadOptions
  ): Promise<string[]>
  loadOverview(
    source: ChampionDataSourceId,
    query: ChampionDataQuery,
    options?: ChampionDataLoadOptions
  ): Promise<ChampionDataOverview>
  loadDetails(
    source: ChampionDataSourceId,
    query: ChampionDataQuery,
    championId: number,
    options?: ChampionDataLoadOptions
  ): Promise<ChampionDataDetails | null>
}

export interface ChampionDataService {
  loadPatches(
    query: ChampionDataQuery,
    options?: ChampionDataLoadOptions
  ): Promise<ChampionDataLoadResult<string[]>>
  loadOverview(
    query: ChampionDataQuery,
    options?: ChampionDataLoadOptions
  ): Promise<ChampionDataLoadResult<ChampionDataOverview>>
  loadDetails(
    query: ChampionDataQuery,
    championId: number,
    options?: ChampionDataLoadOptions
  ): Promise<ChampionDataLoadResult<ChampionDataDetails>>
}
