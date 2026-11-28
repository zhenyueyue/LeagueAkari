import type {
  ChampionDataFallbackReason,
  ChampionDataPreferences,
  ChampionDataSourceAvailability,
  ChampionDataSourceId,
  MayhemAugmentOffers
} from '@shared/data-adapter/champion-data'
import type { ArammetaRouteOrder } from '@shared/http-api-axios-helper/arammeta'
import { makeAutoObservable, observableRef } from 'mobx'

export class ChampionDataSettings {
  preferredSource: ChampionDataSourceId = 'opgg'
  arammetaRouteOrder: ArammetaRouteOrder = 'direct-first'
  mayhemAugmentHintEnabled: boolean = true
  preferences: ChampionDataPreferences = {
    mode: 'ranked',
    position: 'top',
    region: 'global',
    tier: 'all'
  }

  setPreferredSource(source: ChampionDataSourceId) {
    this.preferredSource = source
  }

  setMayhemAugmentHintEnabled(enabled: boolean) {
    this.mayhemAugmentHintEnabled = enabled
  }

  setPreferences(preferences: ChampionDataPreferences) {
    this.preferences = preferences
  }

  constructor() {
    makeAutoObservable(this, {
      preferences: observableRef
    })
  }
}

export class ChampionDataState {
  availability: ChampionDataSourceAvailability = {
    preferredSource: 'opgg',
    sources: {
      opgg: { enabled: true },
      qq101: { enabled: false },
      aramkit: { enabled: true },
      arammeta: { enabled: true },
      haidoubang: { enabled: true }
    }
  }
  lastEffectiveSource: ChampionDataSourceId | null = null
  lastFallbackReason: ChampionDataFallbackReason | null = null
  mayhemAugmentOffers: MayhemAugmentOffers | null = null

  setAvailability(availability: ChampionDataSourceAvailability) {
    this.availability = availability
  }

  setMayhemAugmentOffers(offers: MayhemAugmentOffers | null) {
    this.mayhemAugmentOffers = offers
  }

  setLastResolution(
    effectiveSource: ChampionDataSourceId | null,
    fallbackReason: ChampionDataFallbackReason | null
  ) {
    this.lastEffectiveSource = effectiveSource
    this.lastFallbackReason = fallbackReason
  }

  constructor() {
    makeAutoObservable(this, {
      availability: observableRef,
      mayhemAugmentOffers: observableRef
    })
  }
}
