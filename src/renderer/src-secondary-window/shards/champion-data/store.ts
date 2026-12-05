import { createChampionDataAutomationSettings } from '@shared/shards/champion-data/automation'
import { createChampionDataSourcePreferences } from '@shared/shards/champion-data/source-preferences'
import {
  CHAMPION_DATA_SECONDARY_WINDOW_SOURCES,
  CHAMPION_DATA_SOURCE_ORDER,
  type FlashPosition,
  type OpggChampionDataPreferences,
  type Qq101ChampionDataPreferences
} from '@shared/types/champion-data'
import type {
  ChampionDataSourceAvailability,
  MayhemAugmentOffers
} from '@shared/data-adapter/champion-data'
import type { ArammetaRouteOrder } from '@shared/http-api-axios-helper/arammeta'
import { defineStore } from 'pinia'
import { computed, shallowReactive, shallowRef } from 'vue'

export type LoadoutKind = 'runes' | 'spells' | 'items'

export const useChampionDataStore = defineStore('shard:champion-data-renderer', () => {
  const applying = shallowReactive<Record<LoadoutKind, boolean>>({
    runes: false,
    spells: false,
    items: false
  })

  const settings = shallowReactive({
    automation: createChampionDataAutomationSettings(),
    sourcePreferences: createChampionDataSourcePreferences(),
    flashPosition: 'auto' as FlashPosition,
    opggPreferences: {
      mode: 'ranked',
      position: 'all',
      region: 'global',
      tier: 'all'
    } as OpggChampionDataPreferences,
    qq101Preferences: {
      mode: 'ranked',
      position: 'all',
      patch: null,
      tier: 255
    } as Qq101ChampionDataPreferences,
    arammetaRouteOrder: 'direct-first' as ArammetaRouteOrder,
    mayhemAugmentHintEnabled: true,
    hexdataSessionCookie: ''
  })

  // Only cloud availability is synced from the main process.
  const opgg = shallowReactive({ enabled: true })
  const qq101 = shallowReactive({ enabled: true })
  const availability = shallowReactive<ChampionDataSourceAvailability>({
    preferredSource: 'opgg',
    sources: {
      opgg: { enabled: true },
      qq101: { enabled: true },
      aramkit: { enabled: true },
      arammeta: { enabled: true },
      haidoubang: { enabled: true },
      hexdata: { enabled: true }
    }
  })
  const mayhemAugmentOffers = shallowRef<MayhemAugmentOffers | null>(null)

  const cloudEnabled = (source: (typeof CHAMPION_DATA_SOURCE_ORDER)[number]) => {
    if (source === 'opgg') return opgg.enabled
    if (source === 'qq101') return qq101.enabled
    return availability.sources[source]?.enabled ?? true
  }

  const sourceStates = computed(() => {
    const states = {} as Record<
      (typeof CHAMPION_DATA_SOURCE_ORDER)[number],
      { visible: boolean; enabled: boolean; canRequest: boolean }
    >
    for (const source of CHAMPION_DATA_SOURCE_ORDER) {
      // arammeta is too slow for the secondary window; keep the id for overlay use only.
      const visible =
        (CHAMPION_DATA_SECONDARY_WINDOW_SOURCES as readonly string[]).includes(source) &&
        cloudEnabled(source)
      const enabled = settings.sourcePreferences.enabled[source]
      states[source] = {
        visible,
        enabled,
        canRequest: visible && enabled
      }
    }
    return states
  })

  const visibleSources = computed(() =>
    CHAMPION_DATA_SOURCE_ORDER.filter((source) => sourceStates.value[source].visible)
  )

  const requestableSources = computed(() =>
    visibleSources.value.filter((source) => sourceStates.value[source].canRequest)
  )

  const effectiveDefaultSource = computed(() => {
    const preferred = settings.sourcePreferences.defaultSource

    if (preferred && requestableSources.value.includes(preferred)) {
      return preferred
    }

    return requestableSources.value[0] ?? null
  })

  return {
    applying,
    settings,
    sourceStates,
    visibleSources,
    requestableSources,
    effectiveDefaultSource,
    opgg,
    qq101,
    availability,
    mayhemAugmentOffers
  }
})
