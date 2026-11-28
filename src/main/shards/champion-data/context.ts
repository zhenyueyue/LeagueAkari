import type {
  ChampionDataDetails,
  ChampionDataLoadResult,
  ChampionDataOverview,
  ChampionDataQuery,
  ChampionDataSourceId
} from '@shared/data-adapter/champion-data'

import type { AkariLogger } from '../logger-factory'
import type { MobxUtilsMain } from '../mobx-utils'
import type { SetterSettingService } from '../setting-factory/setter-setting-service'
import type { ChampionDataSettings, ChampionDataState } from './state'

export const CHAMPION_DATA_MAIN_NAMESPACE = 'champion-data-main'
export const CHAMPION_DATA_OPGG_FEATURE_GATE = 'champion-data.source.opgg'
export const CHAMPION_DATA_QQ101_FEATURE_GATE = 'champion-data.source.qq101'
export const CHAMPION_DATA_ARAMKIT_FEATURE_GATE = 'champion-data.source.aramkit'
export const CHAMPION_DATA_ARAMMAYHEM_FEATURE_GATE = 'champion-data.source.arammayhem'
export const CHAMPION_DATA_ARAMMETA_FEATURE_GATE = 'champion-data.source.arammeta'
export const CHAMPION_DATA_HAIDOUBANG_FEATURE_GATE = 'champion-data.source.haidoubang'

export function resolveChampionDataSourceGateAvailability(options: {
  opggConfigured: boolean
  qq101Configured: boolean
  opggEnabled: boolean
  qq101Enabled: boolean
  aramkitConfigured?: boolean
  aramkitEnabled?: boolean
  arammayhemConfigured?: boolean
  arammayhemEnabled?: boolean
  arammetaConfigured?: boolean
  arammetaEnabled?: boolean
  haidoubangConfigured?: boolean
  haidoubangEnabled?: boolean
}) {
  const legacyPublished = options.opggConfigured || options.qq101Configured
  return {
    opgg: legacyPublished ? options.opggEnabled : true,
    qq101: legacyPublished ? options.qq101Enabled : true,
    aramkit: options.aramkitConfigured ? Boolean(options.aramkitEnabled) : true,
    arammayhem: options.arammayhemConfigured ? Boolean(options.arammayhemEnabled) : true,
    arammeta: options.arammetaConfigured ? Boolean(options.arammetaEnabled) : true,
    haidoubang: options.haidoubangConfigured ? Boolean(options.haidoubangEnabled) : true
  }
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

export interface ChampionDataLoadOptions {
  signal?: AbortSignal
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

export interface ChampionDataMainContext {
  namespace: string
  logger: AkariLogger
  mobxUtils: MobxUtilsMain
  settings: ChampionDataSettings
  state: ChampionDataState
  settingService: SetterSettingService<ChampionDataSettings>
}
