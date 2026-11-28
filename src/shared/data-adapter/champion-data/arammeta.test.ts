import { describe, expect, it } from 'vitest'

import {
  adaptArammetaDetails,
  adaptArammetaOverview,
  assignArammetaTier,
  parseArammetaChampionDetail,
  parseArammetaTierList
} from './arammeta'

describe('arammeta champion data adapter', () => {
  it('uses the published Bayesian tier cutoffs', () => {
    expect(assignArammetaTier(0.55)).toBe('OP')
    expect(assignArammetaTier(0.547)).toBe('T1')
    expect(assignArammetaTier(0.459)).toBe('T5')
  })

  it('maps champions, augments, items, spells and teammate pairs', () => {
    const tierList = parseArammetaTierList({
      patch_prefix: '16.23',
      champs: {
        '157': { wr: 0.547, g: 245204, pairs: [{ id: 22, g: 100, wr: 0.6 }] }
      },
      augs: { '1048': { wr: 0.49, g: 1000, pick: 0.2, lift: -0.01 } }
    })
    const overview = adaptArammetaOverview(tierList)
    expect(overview.metadata).toMatchObject({ source: 'arammeta', patch: '16.23' })
    expect(overview.sections.champions[0]).toMatchObject({
      championId: 157,
      performance: { winRate: 0.547, strengthTier: 'T1', games: 245204 }
    })
    expect(overview.sections.augments?.[0].augmentId).toBe(1048)

    const detail = parseArammetaChampionDetail(
      {
        poolAugments: [{ id: 3048, g: 900, wr: 0.5, pick: 0.04 }],
        items: { top: [{ g: 80, wr: 0.6, pick: 0.1, items: [{ id: 3032 }, { id: 123430 }] }] },
        boots: { top: [{ g: 40, wr: 0.58, pick: 0.2, items: [{ id: 3008 }] }] },
        spells: { top: [{ g: 200, wr: 0.55, pick: 0.8, items: [{ id: 4 }, { id: 32 }] }] }
      },
      tierList.champions[0]
    )
    const adapted = adaptArammetaDetails(detail, '16.23')
    expect(adapted.sections.augments?.[0]).toMatchObject({
      augmentId: 3048,
      performance: { winRate: 0.5 }
    })
    expect(
      adapted.sections.itemBuilds?.find((slot) => slot.slot === 'core')?.options[0].itemIds
    ).toEqual([3032, 123430])
    expect(adapted.sections.summonerSpells?.[0].spellIds).toEqual([4, 32])
    expect(adapted.sections.synergies?.[0].championIds).toEqual([157, 22])
    expect(adapted.sections.runePages).toBeUndefined()
  })
})
