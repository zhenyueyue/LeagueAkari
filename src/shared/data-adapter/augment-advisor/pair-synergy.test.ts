import { describe, expect, it } from 'vitest'

import pairFixture from '../champion-data/__fixtures__/haidoubang-pair-synergy-86.json'
import { parseHaidoubangPairSynergy } from '../champion-data/haidoubang'
import {
  PAIR_BONUS_LIMIT,
  PAIR_EFFECT_SCORE_SCALE,
  buildAugmentAdvisorResult,
  buildPairSynergyIndex,
  computeCardPairSynergy,
  isSignificantPair
} from './index'

const index = buildPairSynergyIndex(parseHaidoubangPairSynergy(pairFixture, '16.23', 86)!.pairs)

describe('pair synergy for offered cards', () => {
  it('boosts a card that has a measured synergy with an owned augment', () => {
    const result = computeCardPairSynergy(index, [1029], [[1058]])
    expect(result.ownedEffect).toBe(0.06025)
    expect(result.links[0]).toEqual({ withAugmentId: 1058, effect: 0.06025, owned: true })
    expect(result.bonus).toBe(
      Number(Math.min(PAIR_BONUS_LIMIT, 0.06025 * PAIR_EFFECT_SCORE_SCALE).toFixed(1))
    )
  })

  it('penalizes a measured conflict with an owned augment (命运之武器 3081 + 3058 for Garen)', () => {
    const result = computeCardPairSynergy(index, [3081], [[3058]])
    expect(result.ownedEffect).toBeLessThan(0)
    expect(result.bonus).toBeLessThan(0)
    expect(result.links[0]).toMatchObject({ withAugmentId: 3058, owned: true })
  })

  it('ignores owned pairs whose interval spans zero', () => {
    // 1006-1007 for Garen: [-0.00115, -0.00811, 0.00582] is not significant.
    expect(isSignificantPair({ low: -0.00811, high: 0.00582 })).toBe(false)
    const result = computeCardPairSynergy(index, [1007], [[1006]])
    expect(result.ownedEffect).toBeNull()
    expect(result.bonus).toBe(0)
  })

  it('lists the strongest significant partners even when none is owned (可联动)', () => {
    const result = computeCardPairSynergy(index, [1029], [])
    expect(result.links.length).toBeGreaterThan(0)
    expect(result.links.length).toBeLessThanOrEqual(3)
    expect(result.links.every((link) => !link.owned && link.effect > 0)).toBe(true)
    expect(result.links[0].withAugmentId).toBe(1058)
    expect(result.bonus).toBe(0)
  })

  it('has no links for an augment without pair data', () => {
    expect(computeCardPairSynergy(index, [999999], [[1058]])).toEqual({
      links: [],
      ownedEffect: null,
      bonus: 0
    })
  })

  it('replaces the keyword heuristic in the scorer and passes recommended items through', () => {
    const result = buildAugmentAdvisorResult({
      mode: 'aram_mayhem',
      championId: 86,
      detectionSource: 'ocr',
      offers: [
        {
          slotIndex: 0,
          augmentId: 1029,
          pairSynergy: computeCardPairSynergy(index, [1029], [[1058]])
        },
        {
          slotIndex: 1,
          augmentId: 3081,
          recommendedItemIds: [6631, 3046],
          recommendedItemSource: 'arammeta'
        }
      ],
      selectedAugmentIds: [1058],
      details: null,
      source: null
    })
    expect(result.offers[0].pairLinks?.[0]).toMatchObject({ withAugmentId: 1058, owned: true })
    expect(result.offers[0].synergyBonus).toBeGreaterThan(0)
    expect(result.offers[0].synergyMatches).toEqual([])
    expect(result.offers[1].pairLinks).toBeUndefined()
    expect(result.offers[1].recommendedItemIds).toEqual([6631, 3046])
  })
})
