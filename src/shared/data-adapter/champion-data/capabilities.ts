import type {
  ChampionDataFeature,
  ChampionDataFilter,
  ChampionDataMode,
  ChampionDataSourceId
} from './types'

export interface ChampionDataModeCapability {
  mode: ChampionDataMode
  filters: readonly ChampionDataFilter[]
  features: readonly ChampionDataFeature[]
  /**
   * Rank values this mode actually accepts. When set, the window uses these options instead of the
   * OP.GG tier list and keeps the selection off the persisted ranked tier.
   */
  tierValues?: readonly string[]
}

const STANDARD_BUILD_FEATURES = [
  'champion-overview',
  'champion-summary',
  'matchups',
  'synergies',
  'summoner-spells',
  'ability-builds',
  'item-builds',
  'rune-pages',
  'position-stats',
  'patch-trends',
  'duration-stats'
] as const satisfies readonly ChampionDataFeature[]

export const CHAMPION_DATA_CAPABILITIES: Readonly<
  Record<ChampionDataSourceId, readonly ChampionDataModeCapability[]>
> = {
  opgg: [
    {
      mode: 'ranked',
      filters: ['region', 'patch', 'tier', 'position'],
      features: STANDARD_BUILD_FEATURES
    },
    {
      mode: 'aram',
      filters: ['region', 'patch', 'tier'],
      features: STANDARD_BUILD_FEATURES
    },
    {
      mode: 'aram_mayhem',
      filters: [],
      features: [
        'champion-overview',
        'champion-summary',
        'champion-augments',
        'summoner-spells',
        'ability-builds',
        'item-builds'
      ]
    },
    {
      mode: 'arena',
      filters: ['region', 'patch'],
      features: [
        'champion-overview',
        'champion-summary',
        'item-builds',
        'champion-augments',
        'synergies'
      ]
    },
    {
      mode: 'nexus_blitz',
      filters: ['region', 'patch', 'tier'],
      features: STANDARD_BUILD_FEATURES
    },
    {
      mode: 'urf',
      filters: ['region', 'patch', 'tier'],
      features: STANDARD_BUILD_FEATURES
    }
  ],
  qq101: [
    {
      mode: 'ranked',
      filters: ['patch', 'tier', 'position'],
      features: [...STANDARD_BUILD_FEATURES, 'tier-stats']
    },
    {
      mode: 'classic',
      filters: ['position'],
      features: ['champion-overview']
    },
    {
      mode: 'aram_mayhem',
      filters: [],
      features: [
        'champion-overview',
        'champion-summary',
        'champion-augments',
        'augment-overview',
        'item-builds',
        'ability-builds',
        'synergy-overview',
        'synergies'
      ]
    }
  ],
  aramkit: [
    {
      mode: 'aram_mayhem',
      filters: ['patch', 'tier'],
      tierValues: ['all', 'high'],
      features: [
        'champion-overview',
        'champion-summary',
        'champion-augments',
        'augment-overview',
        'summoner-spells',
        'ability-builds',
        'item-builds'
      ]
    }
  ],
  arammeta: [
    {
      mode: 'aram_mayhem',
      filters: [],
      features: [
        'champion-overview',
        'champion-summary',
        'champion-augments',
        'augment-overview',
        'item-builds',
        'summoner-spells',
        'ability-builds',
        'synergies'
      ]
    }
  ],
  haidoubang: [
    {
      mode: 'aram_mayhem',
      filters: ['patch'],
      features: [
        'champion-overview',
        'champion-summary',
        'champion-augments',
        'augment-overview',
        'item-builds',
        'summoner-spells',
        'ability-builds'
      ]
    }
  ],
  hexdata: [
    {
      mode: 'aram_mayhem',
      filters: [],
      features: [
        'champion-overview',
        'champion-summary',
        'champion-augments',
        'augment-overview',
        'item-builds',
        'summoner-spells',
        'ability-builds'
      ]
    }
  ]
}

export function getChampionDataCapability(
  source: ChampionDataSourceId,
  mode: ChampionDataMode
): ChampionDataModeCapability | null {
  return CHAMPION_DATA_CAPABILITIES[source].find((item) => item.mode === mode) ?? null
}

export function supportsChampionDataFeature(
  source: ChampionDataSourceId,
  mode: ChampionDataMode,
  feature: ChampionDataFeature
) {
  return getChampionDataCapability(source, mode)?.features.some((item) => item === feature) ?? false
}
