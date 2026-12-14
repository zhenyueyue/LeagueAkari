import {
  CHAMPION_DATA_SOURCE_ORDER,
  type ChampionDataSourceId,
  type ChampionDataSourcePreferences
} from '@shared/types/champion-data'
import { z } from 'zod'

import type { FeatureGateEvaluationResult } from '../feature-gating'

export function isChampionDataSourceAllowed(evaluation: FeatureGateEvaluationResult) {
  // Missing snapshots and unconfigured keys both leave these sources available.
  return !evaluation.configured || evaluation.enabled
}

export function createChampionDataSourcePreferences(): ChampionDataSourcePreferences {
  return {
    enabled: {
      opgg: true,
      qq101: true,
      aramkit: true,
      arammeta: true,
      haidoubang: true,
      hexdata: true
    },
    defaultSource: 'opgg'
  }
}

export function getChampionDataSourceStates(
  preferences: ChampionDataSourcePreferences,
  availability: Record<ChampionDataSourceId, { enabled: boolean }>
) {
  const sourceState = (id: ChampionDataSourceId) => {
    const visible = availability[id].enabled
    const enabled = preferences.enabled[id]

    return { visible, enabled, canRequest: visible && enabled }
  }

  return { opgg: sourceState('opgg'), qq101: sourceState('qq101') }
}

export const championDataSourcePreferencesSchema = z.object({
  enabled: z.object({
    opgg: z.boolean(),
    qq101: z.boolean(),
    aramkit: z.boolean().default(true),
    arammeta: z.boolean().default(true),
    haidoubang: z.boolean().default(true),
    hexdata: z.boolean().default(true)
  }),
  defaultSource: z.enum(CHAMPION_DATA_SOURCE_ORDER).nullable()
})
