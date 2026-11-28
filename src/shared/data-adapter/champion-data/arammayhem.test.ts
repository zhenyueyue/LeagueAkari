import { describe, expect, it } from 'vitest'

import {
  adaptAramMayhemDetails,
  adaptAramMayhemOverview,
  buildAramMayhemCatalog,
  parseAramMayhemAugments,
  parseAramMayhemChampions,
  parseAramMayhemCombos,
  parseAramMayhemIndex
} from './arammayhem'

const catalog = buildAramMayhemCatalog(
  [
    { id: 22, alias: 'Ashe' },
    { id: 157, alias: 'Yasuo' }
  ],
  [
    {
      id: 1048,
      augmentNameId: 'ARAM_JeweledGauntlet',
      nameTRA: 'Jeweled Gauntlet',
      rarity: 'kPrismatic'
    },
    { id: 48, augmentNameId: 'JeweledGauntlet', nameTRA: 'Jeweled Gauntlet', rarity: 'kGold' },
    { id: 2139, augmentNameId: 'PinCushion', nameTRA: 'Porcupine', rarity: 'kGold' },
    { id: 2135, augmentNameId: 'Overkill', nameTRA: 'Pin Cushion', rarity: 'kPrismatic' }
  ]
)

describe('ARAMMayhem champion data adapter', () => {
  it('reads the published patch index and percent pick rates', () => {
    const index = parseAramMayhemIndex({
      latestPatch: '26.23',
      latest: {
        patch: '26.23',
        files: { combos: { json: 'https://arammayhem.com/data/v1/latest/combos.json' } }
      },
      patches: [
        {
          patch: '26.23',
          statsDate: '2026-11-26',
          files: {
            champions: { json: 'https://arammayhem.com/data/v1/26-23/champions.json' },
            augments: { json: 'https://arammayhem.com/data/v1/26-23/augments.json' }
          }
        }
      ]
    })

    expect(index.patches[0]).toMatchObject({
      patch: '26.23',
      statsDate: '2026-11-26',
      combosUrl: 'https://arammayhem.com/data/v1/latest/combos.json'
    })
    expect(
      parseAramMayhemChampions({
        rows: [{ championId: 'Ashe', pickRate: 16.21, pickRateRank: 1, pickRateRankChange: 0 }]
      })
    ).toEqual([
      { championKey: 'Ashe', pickRatePercent: 16.21, pickRateRank: 1, pickRateRankChange: 0 }
    ])
  })

  it('maps published keys onto numeric ids and omits win rate, tier and item builds', () => {
    const bundle = {
      patch: '26.23',
      dataDate: '2026-11-26',
      champions: parseAramMayhemChampions({
        rows: [
          {
            championId: 'Yasuo',
            pickRate: 10,
            pickRateRank: 4,
            previousPickRateRank: 5,
            pickRateRankChange: 1
          }
        ]
      }),
      augments: parseAramMayhemAugments({
        rows: [
          {
            augmentId: 'jeweled_gauntlet',
            name: { en: 'Jeweled Gauntlet' },
            rarity: 'prismatic',
            pickRate: 59.75,
            pickRateRank: 1,
            pickRateRankChange: 1
          },
          {
            augmentId: 'pin_cushion',
            name: { en: 'Pin Cushion' },
            rarity: 'prismatic',
            pickRate: 5,
            pickRateRank: 20,
            pickRateRankChange: 0
          },
          {
            augmentId: 'porcupine',
            name: { en: 'Porcupine' },
            rarity: 'gold',
            pickRate: 6,
            pickRateRank: 18,
            pickRateRankChange: 0
          }
        ]
      }),
      combos: parseAramMayhemCombos({
        rows: [{ championId: 'Yasuo', augmentIds: ['jeweled_gauntlet', 'porcupine'] }]
      }),
      catalog
    }

    const overview = adaptAramMayhemOverview(bundle)
    expect(overview.sections.champions[0]).toMatchObject({
      championId: 157,
      performance: { pickRate: 0.1, winRate: null, rank: 4, rankChange: 1, strengthTier: null }
    })
    expect(overview.sections.augments?.map((item) => item.augmentId)).toEqual([1048, 2135, 2139])
    expect(overview.sections.augments?.[0].performance.winRate).toBeNull()

    const details = adaptAramMayhemDetails(bundle, 157)
    expect(details?.sections.augments?.map((item) => item.augmentId)).toEqual([1048, 2139])
    expect(details?.sections.itemBuilds).toBeUndefined()
    expect(details?.sections.runePages).toBeUndefined()
  })
})
