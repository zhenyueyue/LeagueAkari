import { describe, expect, it } from 'vitest'

import {
  adaptHaidoubangDetails,
  adaptHaidoubangOverview,
  parseHaidoubangAugmentBoard,
  parseHaidoubangCohort,
  parseHaidoubangHeroBoard,
  parseHaidoubangIndex
} from './haidoubang'

describe('海斗榜 champion data adapter', () => {
  it('lists patches newest first and keeps champion win rates without a fake pick rate', () => {
    const index = parseHaidoubangIndex({
      patches: [
        { patch: '16.22', generation: 'old' },
        { patch: '16.23', generation: 'new', updatedAt: '2026-11-27T17:46:34Z' }
      ]
    })
    expect(index.patches.map((patch) => patch.patch)).toEqual(['16.23', '16.22'])
    const champions = parseHaidoubangHeroBoard({
      heroEntries: [
        { championId: 1, games: 100, wins: 55, winRate: 0.55, pickRate: 1, lowSample: false }
      ]
    })
    const augments = parseHaidoubangAugmentBoard({
      entries: [
        { id: '1402', games: 300, wins: 140, winRate: 0.49, pickRate: 0.0079, lowSample: false }
      ]
    })
    const overview = adaptHaidoubangOverview({
      patch: '16.23',
      updatedAt: '2026-11-27T17:46:34Z',
      champions,
      augments
    })
    expect(overview.sections.champions[0].performance.pickRate).toBeNull()
    expect(overview.sections.champions[0].performance.winRate).toBe(0.55)
    expect(overview.sections.augments?.[0].augmentId).toBe(1402)
    expect(overview.sections.champions[0].performance.strengthTier).toBeNull()
  })

  it('maps cohort augments, items, boots and summoner spells, and hides low-sample rates', () => {
    const cohort = parseHaidoubangCohort(
      {
        championId: 1,
        summary: { games: 100, wins: 55, winRate: 0.55, lowSample: false },
        detail: {
          groups: {
            items: [
              { id: '3118', games: 70, wins: 36, winRate: 0.51, pickRate: 0.7, lowSample: false }
            ],
            boots: [
              { id: '3020', games: 40, wins: 20, winRate: 0.5, pickRate: 0.4, lowSample: false }
            ],
            kPrismatic: [
              { id: '1030', games: 20, wins: 8, winRate: 0.4, pickRate: 0.15, lowSample: true }
            ],
            kGold: [],
            kSilver: []
          }
        },
        spells: {
          pairs: [
            {
              spellIds: [4, 32],
              games: 80,
              wins: 42,
              winRate: 0.52,
              pickRate: 0.78,
              lowSample: false
            }
          ]
        }
      },
      [
        {
          id: 1,
          itemIds: [3118, 6653],
          games: 30,
          wins: 16,
          winRate: 0.53,
          pickRate: 0.13,
          lowSample: false
        }
      ]
    )
    const details = adaptHaidoubangDetails(cohort!, '16.23', null)
    expect(
      details.sections.itemBuilds?.find((slot) => slot.slot === 'core')?.options[0].itemIds
    ).toEqual([3118, 6653])
    expect(
      details.sections.itemBuilds?.find((slot) => slot.slot === 'boots')?.options[0].itemIds
    ).toEqual([3020])
    expect(details.sections.augments?.[0]).toMatchObject({
      augmentId: 1030,
      performance: { winRate: null, games: null }
    })
    expect(details.sections.summonerSpells?.[0].spellIds).toEqual([4, 32])
    expect(details.sections.runePages).toBeUndefined()
  })
})
