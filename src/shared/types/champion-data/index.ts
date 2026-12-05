import type {
  OpggChampionDataMode,
  OpggRankedPosition,
  OpggRegion,
  OpggTierFilter
} from '@shared/types/opgg'

export const CHAMPION_DATA_OPGG_FEATURE_GATE = 'champion-data.opgg'
export const CHAMPION_DATA_QQ101_FEATURE_GATE = 'champion-data.qq101'
export const CHAMPION_DATA_ARAMKIT_FEATURE_GATE = 'champion-data.aramkit'
export const CHAMPION_DATA_ARAMMETA_FEATURE_GATE = 'champion-data.arammeta'
export const CHAMPION_DATA_HAIDOUBANG_FEATURE_GATE = 'champion-data.haidoubang'
export const CHAMPION_DATA_HEXDATA_FEATURE_GATE = 'champion-data.hexdata'

export const CHAMPION_DATA_SOURCE_ORDER = [
  'opgg',
  'qq101',
  'aramkit',
  'arammeta',
  'haidoubang',
  'hexdata'
] as const

export type ChampionDataSourceId = (typeof CHAMPION_DATA_SOURCE_ORDER)[number]

/**
 * Sources shown as tabs in the secondary window. arammeta stays in
 * CHAMPION_DATA_SOURCE_ORDER for overlay/advisor compatibility, but is not
 * listed here so the window never opens or fetches that slow source.
 */
export const CHAMPION_DATA_SECONDARY_WINDOW_SOURCES = [
  'opgg',
  'qq101',
  'aramkit',
  'haidoubang',
  'hexdata'
] as const satisfies readonly ChampionDataSourceId[]

export type FlashPosition = 'auto' | 'd' | 'f'

export interface ChampionDataSourcePreferences {
  enabled: Record<ChampionDataSourceId, boolean>
  defaultSource: ChampionDataSourceId | null
}

export interface OpggChampionDataPreferences {
  mode: OpggChampionDataMode
  position: 'all' | OpggRankedPosition
  region: OpggRegion
  tier: OpggTierFilter
}

export type Qq101ChampionDataMode = 'ranked' | 'classic' | 'aram' | 'aram_mayhem'
export type Qq101ChampionDataPosition = 'all' | 'top' | 'jungle' | 'middle' | 'bottom' | 'utility'

export interface Qq101ChampionDataPreferences {
  mode: Qq101ChampionDataMode
  position: Qq101ChampionDataPosition
  patch: string | null
  tier: number
}
