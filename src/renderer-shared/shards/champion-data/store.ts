import type {
  ChampionDataFallbackReason,
  ChampionDataPreferences,
  ChampionDataSourceAvailability,
  ChampionDataSourceId,
  MayhemAugmentOffers
} from '@shared/data-adapter/champion-data'
import { defineStore } from 'pinia'
import { shallowReactive, shallowRef } from 'vue'

export const useChampionDataStore = defineStore('shard:champion-data-renderer', () => {
  const settings = shallowReactive({
    preferredSource: 'opgg' as ChampionDataSourceId,
    arammetaRouteOrder: 'direct-first' as 'direct-first' | 'proxy-first',
    mayhemAugmentHintEnabled: true,
    preferences: {
      mode: 'ranked',
      position: 'top',
      region: 'global',
      tier: 'all'
    } as ChampionDataPreferences
  })
  const availability = shallowRef<ChampionDataSourceAvailability>({
    preferredSource: 'opgg',
    sources: {
      opgg: { enabled: true },
      qq101: { enabled: false },
      aramkit: { enabled: true },
      arammeta: { enabled: true },
      haidoubang: { enabled: true }
    }
  })
  const lastEffectiveSource = shallowRef<ChampionDataSourceId | null>(null)
  const lastFallbackReason = shallowRef<ChampionDataFallbackReason | null>(null)
  const mayhemAugmentOffers = shallowRef<MayhemAugmentOffers | null>(null)

  return {
    settings,
    availability,
    lastEffectiveSource,
    lastFallbackReason,
    mayhemAugmentOffers
  }
})
