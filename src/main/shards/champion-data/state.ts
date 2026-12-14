import { createChampionDataAutomationSettings } from '@shared/shards/champion-data/automation'
import {
  createChampionDataSourcePreferences,
  getChampionDataSourceStates
} from '@shared/shards/champion-data/source-preferences'
import type {
  ChampionDataFallbackReason,
  ChampionDataSourceAvailability,
  ChampionDataSourceId,
  MayhemAugmentOffers
} from '@shared/data-adapter/champion-data'
import type { ArammetaRouteOrder } from '@shared/http-api-axios-helper/arammeta'
import type {
  FlashPosition,
  OpggChampionDataPreferences,
  Qq101ChampionDataPreferences
} from '@shared/types/champion-data'
import { computed, makeAutoObservable, makeObservable, observable, observableRef } from 'mobx'

import type { AkariSecondaryWindow } from '../window-manager/secondary-window/window'

export class ChampionDataSettings {
  automation = createChampionDataAutomationSettings()
  sourcePreferences = createChampionDataSourcePreferences()
  flashPosition: FlashPosition = 'auto'
  opggPreferences: OpggChampionDataPreferences = {
    mode: 'ranked',
    position: 'all',
    region: 'global',
    tier: 'all'
  }
  qq101Preferences: Qq101ChampionDataPreferences = {
    mode: 'ranked',
    position: 'all',
    patch: null,
    tier: 255
  }
  arammetaRouteOrder: ArammetaRouteOrder = 'direct-first'
  mayhemAugmentHintEnabled = true
  /** Browser Cookie header for Hexdata account API; local only, never defaulted. */
  hexdataSessionCookie = ''

  get preferredSource(): ChampionDataSourceId {
    return this.sourcePreferences.defaultSource ?? 'opgg'
  }

  constructor() {
    makeAutoObservable(this, {
      automation: observableRef,
      sourcePreferences: observableRef,
      opggPreferences: observableRef,
      qq101Preferences: observableRef
    })
  }

  setOpggPreferences(preferences: OpggChampionDataPreferences) {
    this.opggPreferences = preferences
  }

  setQq101Preferences(preferences: Qq101ChampionDataPreferences) {
    this.qq101Preferences = preferences
  }
}

export class ChampionDataState {
  readonly opgg = { enabled: true }
  readonly qq101 = { enabled: true }

  availability: ChampionDataSourceAvailability = {
    preferredSource: 'opgg',
    sources: {
      opgg: { enabled: true },
      qq101: { enabled: true },
      aramkit: { enabled: true },
      arammeta: { enabled: true },
      haidoubang: { enabled: true },
      hexdata: { enabled: true }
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

  constructor(
    private readonly _settings: ChampionDataSettings,
    private readonly _window: Pick<AkariSecondaryWindow, 'settings' | 'state'>
  ) {
    makeObservable(this, {
      opgg: observable,
      qq101: observable,
      canAutoApplyRunes: computed,
      availability: observableRef,
      lastEffectiveSource: observable,
      lastFallbackReason: observable,
      mayhemAugmentOffers: observableRef
    })
  }

  get canAutoApplyRunes() {
    const { settings, state } = this._window
    if (!settings.enabled || !state.ready || !state.show || !this._settings.automation.enabled) {
      return false
    }

    // Upstream only weighs OP.GG / QQ101 here; the extra Mayhem sources keep our defaults.
    const sources = getChampionDataSourceStates(this._settings.sourcePreferences, {
      opgg: this.opgg,
      qq101: this.qq101,
      aramkit: { enabled: true },
      arammeta: { enabled: true },
      haidoubang: { enabled: true },
      hexdata: { enabled: true }
    })
    return Object.values(sources).some((source) => source.canRequest)
  }
}
