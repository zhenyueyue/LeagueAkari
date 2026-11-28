import { describe, expect, it } from 'vitest'

import { adaptAramKitDetails, adaptAramKitOverview, parseAramKitChampionDetail } from './aramkit'

const detailResponse = {
  champion: {
    id: 157,
    rank: 1,
    tier: 'S',
    stats: {
      sampleCount: 1000,
      winRate: 0.58,
      pickRate: 0.11,
      damageShare: 0.21,
      killParticipation: 0.6
    }
  },
  summoners: [
    { rank: 1, spells: [{ id: 4 }, { id: 32 }], sampleCount: 900, pickRate: 0.9, winRate: 0.59 }
  ],
  skills: [{ rank: 1, order: 'E>Q>W', sampleCount: 400, pickRate: 0.4, winRate: 0.62 }],
  augments: {
    all: [{ id: 3048, rank: 1, tier: 'S', sampleCount: 80, pickRate: 0.04, winRate: 0.7 }]
  },
  builds: {
    filtered: {
      archetypes: [
        {
          profiles: [
            {
              rank: 1,
              sampleCount: 200,
              pickRate: 0.2,
              winRate: 0.66,
              itemSet: [{ id: 3032 }, { id: 123430 }, { id: 6333 }],
              routes: [
                {
                  starters: [
                    {
                      rank: 1,
                      sampleCount: 50,
                      pickRate: 0.5,
                      winRate: 0.66,
                      items: [{ id: 1038 }]
                    }
                  ],
                  boots: [
                    { rank: 1, sampleCount: 20, pickRate: 0.1, winRate: 0.67, item: { id: 3008 } }
                  ]
                }
              ]
            }
          ]
        }
      ]
    }
  },
  items: {
    filtered: {
      slots: {
        '4': [{ rank: 1, id: 3031, sampleCount: 10, pickRate: 0.1, winRate: 0.6 }]
      }
    }
  }
}

describe('ARAMKit champion data adapter', () => {
  it('maps champion and augment rankings without inventing missing sections', () => {
    const overview = adaptAramKitOverview({
      version: '16.23',
      dataDate: '2026-11-27',
      champions: [{ id: 157, rank: 1, tier: 'S', games: 1000, winRate: 0.58, pickRate: 0.11 }],
      augments: [{ id: 1095, rank: 2, tier: 'A', games: 80, winRate: 0.57, pickRate: 0.02 }]
    })

    expect(overview.metadata).toMatchObject({
      source: 'aramkit',
      mode: 'aram_mayhem',
      patch: '16.23'
    })
    expect(overview.sections.champions[0]).toMatchObject({
      championId: 157,
      performance: { winRate: 0.58, pickRate: 0.11, strengthTier: 'S', rank: 1 }
    })
    expect(overview.sections.augments?.[0]).toMatchObject({ augmentId: 1095, tier: 1, rank: 2 })
    expect(overview.sections.synergies).toBeUndefined()
  })

  it('maps skills, summoner spells and item builds from a champion detail document', () => {
    const parsed = parseAramKitChampionDetail(detailResponse)
    expect(parsed?.skills[0].order).toEqual(['E', 'Q', 'W'])
    const details = adaptAramKitDetails(parsed!, '16.23', '2026-11-27')

    expect(details.sections.summonerSpells?.[0].spellIds).toEqual([4, 32])
    expect(details.sections.abilityBuilds?.[0]).toMatchObject({
      abilityPriority: ['E', 'Q', 'W'],
      levelOrder: []
    })
    expect(
      details.sections.itemBuilds?.find((slot) => slot.slot === 'core')?.options[0].itemIds
    ).toEqual([3032, 123430, 6333])
    expect(
      details.sections.itemBuilds?.find((slot) => slot.slot === 'starting')?.options[0].itemIds
    ).toEqual([1038])
    expect(
      details.sections.itemBuilds?.find((slot) => slot.slot === 'boots')?.options[0].itemIds
    ).toEqual([3008])
    expect(details.sections.runePages).toBeUndefined()
    expect(details.summary.performance.winRate).toBe(0.58)
    expect(details.summary.mayhem?.damageShare).toBe(0.21)
  })
})
