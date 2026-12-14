import { describe, expect, it } from 'vitest'

import type { ChampionDataDetails } from '../champion-data/types'
import {
  type AugmentCatalogEntry,
  buildAugmentAdvisorResult,
  inferPickedAugmentFromCursor,
  matchAugmentFromText,
  matchAugmentOffersFromOcrLines,
  matchAugmentOffersFromOcrTexts
} from './index'

const CATALOG: AugmentCatalogEntry[] = [
  {
    id: 101,
    names: ['珠光护手', 'Jeweled Gauntlet'],
    description: '你的技能可以造成暴击，并提供额外暴击几率。'
  },
  {
    id: 102,
    names: ['炼狱导管', 'Infernal Conduit'],
    description: '你的技能会施加可叠加的灼烧效果，灼烧伤害会缩短所有基础技能冷却时间。'
  },
  {
    id: 103,
    names: ['心灵净化', 'Mind to Matter'],
    description: '根据最大法力值提供额外最大生命值。'
  },
  {
    id: 104,
    names: ['暴击律动', 'Crit Rhythm'],
    description: '暴击时提供额外攻击速度与暴击伤害。'
  }
]

const CATALOG_BY_ID = Object.fromEntries(CATALOG.map((entry) => [entry.id, entry]))

function makeDetails(
  mode: 'aram_mayhem' | 'arena',
  augments: ChampionDataDetails['sections']['augments'],
  overrides?: { winRate?: number | null; averagePlacement?: number | null }
): ChampionDataDetails {
  return {
    metadata: {
      source: mode === 'arena' ? 'opgg' : 'arammeta',
      mode,
      patch: '15.1',
      dataDate: null,
      updatedAt: null
    },
    championId: 222,
    summary: {
      championId: 222,
      position: 'none',
      counterChampionIds: [],
      performance: {
        games: 5000,
        wins: 2600,
        winRate: overrides?.winRate ?? 0.52,
        pickRate: 0.08,
        banRate: null,
        kda: 3.1,
        rank: 10,
        rankChange: 0,
        strengthTier: 1,
        averagePlacement: overrides?.averagePlacement ?? (mode === 'arena' ? 4.3 : null),
        firstPlaceRate: mode === 'arena' ? 0.14 : null
      }
    },
    sections: {
      augments
    }
  }
}

describe('augment-advisor matcher', () => {
  it('matches noisy Chinese and English OCR card titles', () => {
    const zh = matchAugmentFromText('珠光护手！\n技能可以暴击', CATALOG)
    expect(zh?.augmentId).toBe(101)
    expect(zh?.confidence).toBeGreaterThanOrEqual(0.8)

    const en = matchAugmentFromText('Infernal Condut', CATALOG)
    expect(en?.augmentId).toBe(102)
    expect(en?.confidence).toBeGreaterThanOrEqual(0.8)
  })

  it('deduplicates conflicting OCR slots by keeping the higher confidence match', () => {
    const matched = matchAugmentOffersFromOcrTexts(['珠光护手', '珠光护', '炼狱导管'], CATALOG)
    expect(matched[0]?.augmentId).toBe(101)
    expect(matched[1]).toBeNull()
    expect(matched[2]?.augmentId).toBe(102)
  })

  it('clusters positioned OCR lines into 4 left-to-right cards automatically', () => {
    const matched = matchAugmentOffersFromOcrLines(
      [
        { text: '暴击律动', centerX: 0.87, centerY: 0.45 },
        { text: '珠光', centerX: 0.12, centerY: 0.4 },
        { text: '护手', centerX: 0.13, centerY: 0.55 },
        { text: '心灵净化', centerX: 0.62, centerY: 0.45 },
        { text: '炼狱导管', centerX: 0.37, centerY: 0.45 }
      ],
      CATALOG
    )

    expect(matched.map((item) => item.augmentId)).toEqual([101, 102, 103, 104])
  })

  it('infers picked augment from cursor position while ignoring bottom collapse button', () => {
    const offers = [
      { augmentId: 101, anchorX: 0.277 },
      { augmentId: 102, anchorX: 0.499 },
      { augmentId: 103, anchorX: 0.722 }
    ]

    expect(inferPickedAugmentFromCursor(offers, 0.51, 0.45)).toBe(102)
    expect(inferPickedAugmentFromCursor(offers, 0.26, 0.52)).toBe(101)
    // Clicking the bottom hide/collapse button (y ≈ 0.78) must not record a pick.
    expect(inferPickedAugmentFromCursor(offers, 0.5, 0.78)).toBeNull()
    // Clicking far outside any card column must not record a pick.
    expect(inferPickedAugmentFromCursor(offers, 0.95, 0.45)).toBeNull()
  })
})

describe('augment-advisor scorer', () => {
  it('scores ARAM Mayhem offers, marks traps, and adds synergy bonus from selected augments', () => {
    const details = makeDetails('aram_mayhem', [
      {
        augmentId: 101,
        tier: 1,
        rank: 1,
        rankChange: 0,
        performanceScore: null,
        popularity: null,
        bestChampionIds: [],
        performance: {
          games: 800,
          wins: 472,
          winRate: 0.59,
          pickRate: 0.15,
          rank: 1,
          averagePlacement: null,
          firstPlaceRate: null
        }
      },
      {
        augmentId: 102,
        tier: 2,
        rank: 5,
        rankChange: 0,
        performanceScore: null,
        popularity: null,
        bestChampionIds: [],
        performance: {
          games: 600,
          wins: 324,
          winRate: 0.54,
          pickRate: 0.1,
          rank: 5,
          averagePlacement: null,
          firstPlaceRate: null
        }
      },
      {
        augmentId: 103,
        tier: 5,
        rank: 60,
        rankChange: 0,
        performanceScore: null,
        popularity: null,
        bestChampionIds: [],
        performance: {
          games: 500,
          wins: 225,
          winRate: 0.45,
          pickRate: 0.04,
          rank: 60,
          averagePlacement: null,
          firstPlaceRate: null
        }
      }
    ])

    const result = buildAugmentAdvisorResult({
      mode: 'aram_mayhem',
      championId: 222,
      detectionSource: 'ocr',
      offers: [
        { slotIndex: 0, augmentId: 101 },
        { slotIndex: 1, augmentId: 102 },
        { slotIndex: 2, augmentId: 103 }
      ],
      selectedAugmentIds: [104],
      details,
      source: 'arammeta',
      catalogById: CATALOG_BY_ID,
      now: 1000
    })

    expect(result.rerollAdvice).toBe('keep')
    expect(result.offers[0].recommended).toBe(true)
    expect(result.offers[0].grade).toBe('S')
    expect(result.offers[0].synergyBonus).toBeGreaterThan(0)
    expect(result.offers[0].synergyMatches[0]?.tag).toBe('crit')
    expect(result.offers[2].trap).toBe(true)
    expect(result.offers[2].recommended).toBe(false)
  })

  it('scores Arena offers using averagePlacement & firstPlaceRate and recommends reroll when all are weak', () => {
    const details = makeDetails('arena', [
      {
        augmentId: 101,
        tier: 4,
        rank: 45,
        rankChange: 0,
        performanceScore: null,
        popularity: null,
        bestChampionIds: [],
        performance: {
          games: 300,
          wins: 110,
          winRate: 0.37,
          pickRate: 0.05,
          rank: 45,
          averagePlacement: 5.05,
          firstPlaceRate: 0.06
        }
      },
      {
        augmentId: 102,
        tier: 5,
        rank: 52,
        rankChange: 0,
        performanceScore: null,
        popularity: null,
        bestChampionIds: [],
        performance: {
          games: 250,
          wins: 88,
          winRate: 0.35,
          pickRate: 0.03,
          rank: 52,
          averagePlacement: 5.2,
          firstPlaceRate: 0.05
        }
      }
    ])

    const result = buildAugmentAdvisorResult({
      mode: 'arena',
      championId: 222,
      detectionSource: 'ocr',
      offers: [
        { slotIndex: 0, augmentId: 101 },
        { slotIndex: 1, augmentId: 102 }
      ],
      details,
      source: 'opgg',
      catalogById: CATALOG_BY_ID
    })

    expect(result.offers[0].trap).toBe(true)
    expect(result.offers[1].trap).toBe(true)
    expect(result.rerollAdvice).toBe('recommended')
    expect(result.offers.every((offer) => !offer.recommended)).toBe(true)
  })



  it('recommends the higher overall HexScore even when that card is low-sample', () => {
    const details = makeDetails('aram_mayhem', [
      {
        augmentId: 101,
        tier: 1,
        rank: 1,
        rankChange: 0,
        performanceScore: 99,
        popularity: 0.01,
        bestChampionIds: [],
        performance: {
          games: 40,
          wins: 32,
          winRate: 0.8,
          pickRate: 0.01,
          rank: 1,
          averagePlacement: null,
          firstPlaceRate: null
        }
      },
      {
        augmentId: 102,
        tier: 2,
        rank: 2,
        rankChange: 0,
        performanceScore: 83,
        popularity: 0.2,
        bestChampionIds: [],
        performance: {
          games: 5481,
          wins: 3000,
          winRate: 0.55,
          pickRate: 0.2,
          rank: 2,
          averagePlacement: null,
          firstPlaceRate: null
        }
      }
    ])

    const result = buildAugmentAdvisorResult({
      mode: 'aram_mayhem',
      championId: 222,
      detectionSource: 'log',
      offers: [
        { slotIndex: 0, augmentId: 101 },
        { slotIndex: 1, augmentId: 102 }
      ],
      details,
      source: 'hexdata',
      catalogById: CATALOG_BY_ID
    })

    expect(result.offers[0].lowSample).toBe(true)
    expect(result.offers[0].score).toBe(99)
    expect(result.offers[0].recommended).toBe(true)
    expect(result.offers[1].lowSample).toBe(false)
    expect(result.offers[1].score).toBe(83)
    expect(result.offers[1].recommended).toBe(false)
  })

  it('scores from overall HexScore, not the current round stage HexScore, and keeps overall win rate', () => {
    const details = makeDetails('aram_mayhem', [
      {
        augmentId: 101,
        tier: 3,
        rank: 10,
        rankChange: 0,
        performanceScore: 80,
        popularity: 0.1,
        bestChampionIds: [],
        stageScores: { 1: 40, 2: 92, 3: 55 },
        stageStats: [
          {
            stage: 2,
            hexScore: 92,
            winRate: 0.7,
            deltaWinRate: 0.18,
            games: 80
          }
        ],
        performance: {
          games: 443,
          wins: 244,
          winRate: 0.551,
          pickRate: 0.1,
          rank: 10,
          averagePlacement: null,
          firstPlaceRate: null
        }
      },
      {
        augmentId: 102,
        tier: 4,
        rank: 40,
        rankChange: 0,
        performanceScore: 82,
        popularity: 0.05,
        bestChampionIds: [],
        stageScores: { 1: 35, 2: 70, 3: 40 },
        stageStats: [
          {
            stage: 2,
            hexScore: 70,
            winRate: 0.4,
            deltaWinRate: -0.12,
            games: 50
          }
        ],
        performance: {
          games: 168,
          wins: 95,
          winRate: 0.565,
          pickRate: 0.05,
          rank: 40,
          averagePlacement: null,
          firstPlaceRate: null
        }
      }
    ])

    // selectedAugmentIds length 1 => previous code treated this as round 2.
    const result = buildAugmentAdvisorResult({
      mode: 'aram_mayhem',
      championId: 222,
      detectionSource: 'log',
      offers: [
        { slotIndex: 0, augmentId: 101 },
        { slotIndex: 1, augmentId: 102 }
      ],
      selectedAugmentIds: [999],
      details,
      source: 'hexdata',
      catalogById: CATALOG_BY_ID
    })

    expect(result.offers[0].score).toBe(80)
    expect(result.offers[0].grade).toBe('S')
    expect(result.offers[0].winRate).toBe(0.551)
    expect(result.offers[0].games).toBe(443)
    expect(result.offers[1].score).toBe(82)
    expect(result.offers[1].grade).toBe('S')
    expect(result.offers[1].winRate).toBe(0.565)
    expect(result.offers[1].games).toBe(168)
    // 82 > 80, and 168 games is low-sample, but overall score still wins.
    expect(result.offers[0].recommended).toBe(false)
    expect(result.offers[1].recommended).toBe(true)
  })

  it('does not switch to a strong per-round stage HexScore when the overall score is weak', () => {
    const details = makeDetails('aram_mayhem', [
      {
        augmentId: 101,
        tier: 3,
        rank: 10,
        rankChange: 0,
        performanceScore: 40,
        popularity: 0.1,
        bestChampionIds: [],
        stageScores: { 1: 40, 2: 92, 3: 55 },
        performance: {
          games: 500,
          wins: 250,
          winRate: 0.5,
          pickRate: 0.1,
          rank: 10,
          averagePlacement: null,
          firstPlaceRate: null
        }
      },
      {
        augmentId: 102,
        tier: 4,
        rank: 40,
        rankChange: 0,
        performanceScore: 35,
        popularity: 0.05,
        bestChampionIds: [],
        stageScores: { 1: 35, 2: 38, 3: 40 },
        performance: {
          games: 400,
          wins: 180,
          winRate: 0.45,
          pickRate: 0.05,
          rank: 40,
          averagePlacement: null,
          firstPlaceRate: null
        }
      }
    ])

    const round2 = buildAugmentAdvisorResult({
      mode: 'aram_mayhem',
      championId: 222,
      detectionSource: 'log',
      offers: [
        { slotIndex: 0, augmentId: 101 },
        { slotIndex: 1, augmentId: 102 }
      ],
      selectedAugmentIds: [999],
      details,
      source: 'hexdata',
      catalogById: CATALOG_BY_ID
    })

    expect(round2.offers[0].score).toBe(40)
    expect(round2.offers[0].recommended).toBe(false)
  })

  it('uses per-card fallback stats when primary source omits an augment', () => {
    const primaryDetails = makeDetails('aram_mayhem', [
      {
        augmentId: 101,
        tier: 1,
        rank: 2,
        rankChange: 0,
        performanceScore: null,
        popularity: null,
        bestChampionIds: [],
        performance: {
          games: 600,
          wins: 342,
          winRate: 0.57,
          pickRate: 0.12,
          rank: 2,
          averagePlacement: null,
          firstPlaceRate: null
        }
      }
    ])

    const result = buildAugmentAdvisorResult({
      mode: 'aram_mayhem',
      championId: 222,
      detectionSource: 'ocr',
      offers: [
        { slotIndex: 0, augmentId: 101 },
        {
          slotIndex: 1,
          augmentId: 102,
          fallbackAugment: {
            augmentId: 102,
            tier: 2,
            rank: 8,
            rankChange: 0,
            performanceScore: null,
            popularity: null,
            bestChampionIds: [],
            performance: {
              games: 500,
              wins: 265,
              winRate: 0.53,
              pickRate: 0.08,
              rank: 8,
              averagePlacement: null,
              firstPlaceRate: null
            }
          },
          fallbackSource: 'haidoubang',
          fallbackBaselineWinRate: 0.5,
          isGlobalFallback: true
        }
      ],
      details: primaryDetails,
      source: 'aramkit',
      catalogById: CATALOG_BY_ID
    })

    expect(result.offers[0].source).toBe('aramkit')
    expect(result.offers[0].isGlobalFallback).toBe(false)
    expect(result.offers[1].source).toBe('haidoubang')
    expect(result.offers[1].isGlobalFallback).toBe(true)
    expect(result.offers[1].winRate).toBe(0.53)
    expect(result.offers[1].grade).not.toBeNull()
  })

  it('tracks seen/rerolled cards in the same rarity pool and computes reroll good-roll & upgrade probabilities', () => {
    const poolCatalog: AugmentCatalogEntry[] = [
      { id: 201, names: ['弱牌A'], rarity: 'kPrismatic' },
      { id: 202, names: ['弱牌B'], rarity: 'kPrismatic' },
      { id: 203, names: ['中等C'], rarity: 'kPrismatic' },
      { id: 204, names: ['已刷掉D'], rarity: 'kPrismatic' },
      { id: 205, names: ['池内S牌'], rarity: 'kPrismatic' },
      { id: 206, names: ['池内A牌'], rarity: 'kPrismatic' },
      { id: 207, names: ['池内B牌'], rarity: 'kPrismatic' },
      { id: 208, names: ['池内D牌'], rarity: 'kPrismatic' },
      { id: 301, names: ['白银无关牌'], rarity: 'kSilver' }
    ]
    const poolCatalogById = Object.fromEntries(poolCatalog.map((entry) => [entry.id, entry]))

    const makeAug = (id: number, winRate: number, tier: number) => ({
      augmentId: id,
      tier,
      rank: tier,
      rankChange: 0,
      performanceScore: null,
      popularity: null,
      bestChampionIds: [],
      performance: {
        games: 1000,
        wins: Math.round(1000 * winRate),
        winRate,
        pickRate: 0.1,
        rank: tier,
        averagePlacement: null,
        firstPlaceRate: null
      }
    })

    const details = makeDetails('aram_mayhem', [
      makeAug(201, 0.44, 5), // D (current offer)
      makeAug(202, 0.45, 5), // D (current offer)
      makeAug(203, 0.52, 3), // B (current offer)
      makeAug(204, 0.58, 1), // S (already rerolled/seen earlier -> excluded!)
      makeAug(205, 0.6, 1), // S (remaining)
      makeAug(206, 0.56, 2), // A (remaining)
      makeAug(207, 0.52, 3), // B (remaining)
      makeAug(208, 0.44, 5), // D (remaining)
      makeAug(301, 0.62, 1) // Silver -> different rarity, ignored
    ])

    const result = buildAugmentAdvisorResult({
      mode: 'aram_mayhem',
      championId: 222,
      detectionSource: 'ocr',
      offers: [
        { slotIndex: 0, augmentId: 201 },
        { slotIndex: 1, augmentId: 202 },
        { slotIndex: 2, augmentId: 203 }
      ],
      seenAugmentIds: [204],
      details,
      source: 'arammeta',
      catalogById: poolCatalogById
    })

    expect(result.poolStats).not.toBeNull()
    expect(result.poolStats!.rarity).toBe('kPrismatic')
    expect(result.poolStats!.totalInPool).toBe(8)
    expect(result.poolStats!.seenCount).toBe(4) // 201, 202, 203 (current) + 204 (rerolled)
    expect(result.poolStats!.remainingCount).toBe(4) // 205, 206, 207, 208
    expect(result.poolStats!.remainingSCount).toBe(1)
    expect(result.poolStats!.remainingACount).toBe(1)
    expect(result.poolStats!.sRollChance).toBe(0.25)
    expect(result.poolStats!.goodRollChance).toBe(0.5)
    // Weak card 201 (D) improves on 3 of the 4 remaining cards (205, 206, 207).
    expect(result.offers[0].rerollUpgradeChance).toBe(0.75)
    // Medium card 203 (B) improves on 2 of the 4 remaining cards (205, 206).
    expect(result.offers[2].rerollUpgradeChance).toBe(0.5)
  })
})
