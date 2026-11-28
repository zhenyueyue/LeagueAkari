import { describe, expect, it } from 'vitest'

import { resolveChampionDataTierSelection } from './source-tier'

describe('resolveChampionDataTierSelection', () => {
  it('keeps the persisted ranked tier for sources that use the OP.GG tier list', () => {
    expect(
      resolveChampionDataTierSelection({
        capabilityTierValues: undefined,
        persistedTier: 'emerald_plus',
        rememberedTier: 'high',
        requestedTier: undefined
      })
    ).toEqual({ queryTier: 'emerald_plus', rememberForSource: false })
  })

  it('uses a source rank bracket without replacing the persisted ranked tier', () => {
    expect(
      resolveChampionDataTierSelection({
        capabilityTierValues: ['all', 'high'],
        persistedTier: 'emerald_plus',
        rememberedTier: undefined,
        requestedTier: 'high'
      })
    ).toEqual({ queryTier: 'high', rememberForSource: true })
  })

  it('falls back to the first published bracket when the ranked tier does not apply', () => {
    expect(
      resolveChampionDataTierSelection({
        capabilityTierValues: ['all', 'high'],
        persistedTier: 'emerald_plus',
        rememberedTier: undefined,
        requestedTier: undefined
      }).queryTier
    ).toBe('all')
  })
})
