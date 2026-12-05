import { describe, expect, it } from 'vitest'

import kiwiNames from './__fixtures__/kiwi-augment-names.json'
import { buildTencentAugmentKeyIndex } from './catalog'
import { OfferStabilizer } from './offer-stabilizer'
import { shouldSuggestReroll } from './scorer'

const read = (augmentId: number, anchorX: number, matchConfidence = 1) => ({
  augmentId,
  anchorX,
  matchConfidence
})
const ids = (offers: Array<{ augmentId: number }>) => offers.map((offer) => offer.augmentId)

describe('OfferStabilizer', () => {
  it('shows a first read immediately', () => {
    const s = new OfferStabilizer()
    expect(ids(s.update([read(1, 0.17), read(2, 0.5), read(3, 0.83)], 0))).toEqual([1, 2, 3])
  })

  it('keeps a card that one read missed for up to 10 s', () => {
    const s = new OfferStabilizer()
    s.update([read(1, 0.17), read(2, 0.5), read(3, 0.83)], 0)
    expect(ids(s.update([read(1, 0.17), read(3, 0.83)], 400))).toEqual([1, 2, 3])
    expect(ids(s.update([read(1, 0.17), read(3, 0.83)], 9_000))).toEqual([1, 2, 3])
    expect(ids(s.update([read(1, 0.17), read(3, 0.83)], 10_500))).toEqual([1, 3])
  })

  it('switches a slot only after two matching reads within 4 s', () => {
    const s = new OfferStabilizer()
    s.update([read(1, 0.17), read(2, 0.5), read(3, 0.83)], 0)
    // one misread: unchanged
    expect(ids(s.update([read(1, 0.17), read(9, 0.5), read(3, 0.83)], 350))).toEqual([1, 2, 3])
    // confirmed reroll
    expect(ids(s.update([read(1, 0.17), read(9, 0.51), read(3, 0.83)], 700))).toEqual([1, 9, 3])
  })

  it('does not confirm reads that are too far apart or alternate', () => {
    const s = new OfferStabilizer()
    s.update([read(1, 0.17), read(2, 0.5)], 0)
    s.update([read(1, 0.17), read(9, 0.5)], 100)
    expect(ids(s.update([read(1, 0.17), read(9, 0.5)], 5_000))).toEqual([1, 2])
    s.update([read(1, 0.17), read(8, 0.5)], 5_100)
    expect(ids(s.update([read(1, 0.17), read(9, 0.5)], 5_200))).toEqual([1, 2])
  })

  it('drops duplicate augments within a round', () => {
    const s = new OfferStabilizer()
    expect(ids(s.update([read(1, 0.17), read(1, 0.5, 0.7), read(3, 0.83)], 0))).toEqual([1, 3])
  })

  it('resets', () => {
    const s = new OfferStabilizer()
    s.update([read(1, 0.17), read(2, 0.5)], 0)
    s.reset()
    expect(ids(s.update([read(5, 0.17), read(6, 0.5)], 10))).toEqual([5, 6])
  })
})

describe('reroll hint', () => {
  it('suggests a reroll only for a card well below the remaining pool that most cards beat', () => {
    const base = { recommended: false, rerollUpgradeChance: 0.7 }
    expect(shouldSuggestReroll({ ...base, score: 40 }, 55)).toBe(true)
    expect(shouldSuggestReroll({ ...base, score: 50 }, 55)).toBe(false)
    expect(shouldSuggestReroll({ ...base, score: 40, rerollUpgradeChance: 0.3 }, 55)).toBe(false)
    expect(shouldSuggestReroll({ ...base, score: 40, recommended: true }, 55)).toBe(false)
    expect(shouldSuggestReroll({ ...base, score: null }, 55)).toBe(false)
    expect(shouldSuggestReroll({ ...base, score: 40 }, null)).toBe(false)
  })
})

describe('Tencent augment key index', () => {
  const kiwi = kiwiNames.map((entry) => ({ augmentID: entry.id, name_en: entry.names[1] }))

  it('maps log keys to kiwi ids', () => {
    const resolve = buildTencentAugmentKeyIndex(kiwi)
    expect(resolve('ARAM_BluntForce')).toBe(1007)
    expect(resolve('WeaponOfDestiny')).toBe(3081)
    expect(resolve('aram_bluntforce')).toBe(1007)
    expect(resolve('ARAM_DoesNotExist')).toBeNull()
    expect(resolve('')).toBeNull()
  })

  it('refuses ambiguous keys', () => {
    const resolve = buildTencentAugmentKeyIndex([
      { augmentID: 1, name_en: 'Dup' },
      { augmentID: 2, name_en: 'Dup' }
    ])
    expect(resolve('Dup')).toBeNull()
  })
})
