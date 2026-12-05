import { describe, expect, it } from 'vitest'

import pairFixture from './__fixtures__/haidoubang-pair-synergy-86.json'
import { parseHaidoubangIndex, parseHaidoubangPairSynergy } from './haidoubang'

describe('海斗榜 海克斯联动 (pair synergy)', () => {
  it('reads the derived snapshot record that hosts pair-synergy per patch', () => {
    const index = parseHaidoubangIndex({
      patches: [{ patch: '16.23', generation: '20261202T235430Z-6bd96eab' }],
      derived: {
        '16.23': {
          generation: '20261202T235430Z-6bd96eab',
          id: '20261204T093557Z-a01bea6d',
          kinds: ['rune-filters', 'pair-synergy', 'build-orders']
        },
        broken: { id: 'x' }
      }
    })
    expect(index.derived['16.23']).toEqual({
      generation: '20261202T235430Z-6bd96eab',
      id: '20261204T093557Z-a01bea6d',
      kinds: ['rune-filters', 'pair-synergy', 'build-orders']
    })
    expect(index.derived.broken).toBeUndefined()
    expect(parseHaidoubangIndex({ patches: [] }).derived).toEqual({})
  })

  it('parses the real Garen (86) pair table: effect plus 90% interval per augment pair', () => {
    const table = parseHaidoubangPairSynergy(pairFixture, '16.23', 86)!
    expect(table.pairs.length).toBe(Object.keys(pairFixture.all).length)
    // 虚幻武器 (1029) + 1058 is the strongest measured pair for Garen on 16.23.
    expect(table.pairs.find((p) => p.augmentA === 1029 && p.augmentB === 1058)).toEqual({
      augmentA: 1029,
      augmentB: 1058,
      effect: 0.06025,
      low: 0.05299,
      high: 0.0675
    })
  })

  it('rejects a table from another patch', () => {
    expect(parseHaidoubangPairSynergy(pairFixture, '16.22', 86)).toBeNull()
    expect(parseHaidoubangPairSynergy(null, '16.23', 86)).toBeNull()
  })
})
