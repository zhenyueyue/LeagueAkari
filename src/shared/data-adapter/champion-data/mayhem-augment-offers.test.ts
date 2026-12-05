import { describe, expect, it } from 'vitest'

import {
  augmentIdsMatchingNames,
  buildMayhemAugmentHint,
  championIdFromLiveName,
  extractMayhemAugmentOfferNames,
  extractMayhemAugmentOffers,
  formatMayhemRatio,
  isMayhemAugmentTrap,
  mayhemAugmentCombatStarted,
  mayhemAugmentHintPhase,
  mayhemAugmentHintSourceOrder,
  mayhemAugmentWinRateSourceOrder,
  rankMayhemAugmentRecommendations
} from './mayhem-augment-offers'
import type { ChampionAugment } from './types'

function augment(input: {
  augmentId: number
  pickRate?: number | null
  winRate?: number | null
  games?: number | null
  tier?: number | null
}): ChampionAugment {
  return {
    augmentId: input.augmentId,
    tier: input.tier ?? null,
    rank: null,
    rankChange: null,
    performanceScore: null,
    performance: {
      games: input.games ?? null,
      wins: null,
      winRate: input.winRate ?? null,
      pickRate: input.pickRate ?? null,
      rank: null,
      averagePlacement: null,
      firstPlaceRate: null
    },
    popularity: input.pickRate ?? null,
    bestChampionIds: []
  }
}

describe('Mayhem augment offer parsing', () => {
  it('reads offered hex ids and ignores unrelated lists', () => {
    expect(
      extractMayhemAugmentOffers({
        activePlayer: { summonerName: 'Player' },
        events: { offeredAugments: [{ id: 1048 }, { augmentId: '3048' }, { id: 1048 }] }
      })
    ).toEqual([1048, 3048])
    expect(extractMayhemAugmentOffers({ allPlayers: [{ items: [{ itemID: 3031 }] }] })).toBeNull()
    expect(extractMayhemAugmentOffers({ augmentOffers: [] })).toEqual([])
  })

  it('labels a trap only from an explicit flag or a large win-rate gap', () => {
    expect(
      isMayhemAugmentTrap({
        winRate: 0.5,
        baselineWinRate: 0.55,
        games: 500
      })
    ).toBe(true)
    expect(
      isMayhemAugmentTrap({
        winRate: 0.54,
        baselineWinRate: 0.55,
        games: 5000
      })
    ).toBe(false)
    expect(
      isMayhemAugmentTrap({
        winRate: 0.4,
        baselineWinRate: 0.55,
        games: 50
      })
    ).toBe(false)
    expect(
      isMayhemAugmentTrap({
        explicitTrap: true,
        winRate: null,
        baselineWinRate: null,
        games: null
      })
    ).toBe(true)
    expect(
      isMayhemAugmentTrap({
        lowSample: true,
        winRate: 0.2,
        baselineWinRate: 0.55,
        games: 500
      })
    ).toBe(false)
  })

  it('prefers the selected win-rate source and skips sources that do not publish one', () => {
    expect(mayhemAugmentWinRateSourceOrder('qq101')).toEqual([
      'qq101',
      'hexdata',
      'haidoubang',
      'aramkit',
      'arammeta'
    ])
    expect(mayhemAugmentWinRateSourceOrder('opgg')[0]).toBe('hexdata')
  })

  it('reads offered card names without treating item lists as offers', () => {
    expect(
      extractMayhemAugmentOfferNames({
        augmentSelection: [{ id: 1, name: '拯救' }, { name: '鼓声暴起 低音轰鸣' }]
      })
    ).toEqual(['拯救', '鼓声暴起 低音轰鸣'])
    expect(
      extractMayhemAugmentOfferNames({
        allPlayers: [{ items: [{ displayName: 'Infinity Edge' }] }]
      })
    ).toEqual([])
  })

  it('shows recommendations only during the opening Mayhem choice', () => {
    expect(
      mayhemAugmentHintPhase({
        enabled: true,
        gameMode: 'KIWI',
        gameTimeSeconds: 12,
        offerIds: null,
        combatStarted: false,
        previouslyHadOffers: false
      })
    ).toBe('recommendations')
    expect(
      mayhemAugmentHintPhase({
        enabled: true,
        gameMode: 'KIWI',
        gameTimeSeconds: 12,
        offerIds: [1048],
        combatStarted: false,
        previouslyHadOffers: false
      })
    ).toBe('offered')
    expect(
      mayhemAugmentHintPhase({
        enabled: true,
        gameMode: 'KIWI',
        gameTimeSeconds: 20,
        offerIds: null,
        combatStarted: false,
        previouslyHadOffers: true
      })
    ).toBe('hidden')
    expect(
      mayhemAugmentHintPhase({
        enabled: true,
        gameMode: 'KIWI',
        gameTimeSeconds: 20,
        offerIds: null,
        combatStarted: true,
        previouslyHadOffers: false
      })
    ).toBe('hidden')
    expect(
      mayhemAugmentHintPhase({
        enabled: true,
        gameMode: 'KIWI',
        gameTimeSeconds: 120,
        offerIds: null,
        combatStarted: false,
        previouslyHadOffers: false
      })
    ).toBe('hidden')
    expect(
      mayhemAugmentHintPhase({
        enabled: false,
        gameMode: 'KIWI',
        gameTimeSeconds: 5,
        offerIds: [1],
        combatStarted: false,
        previouslyHadOffers: false
      })
    ).toBe('hidden')
    expect(
      mayhemAugmentHintPhase({
        enabled: true,
        gameMode: 'ARAM',
        gameTimeSeconds: 5,
        offerIds: null,
        combatStarted: false,
        previouslyHadOffers: false
      })
    ).toBe('hidden')
  })

  it('treats a champion kill as the end of the opening choice', () => {
    expect(
      mayhemAugmentCombatStarted({
        Events: [{ EventName: 'GameStart' }, { EventName: 'ChampionKill' }]
      })
    ).toBe(true)
    expect(mayhemAugmentCombatStarted({ Events: [{ EventName: 'GameStart' }] })).toBe(false)
  })

  it('ranks qq101 augments by pick rate inside each rarity and highlights a name match', () => {
    const augments = [
      augment({ augmentId: 1, tier: 1, pickRate: 0.4 }),
      augment({ augmentId: 2, tier: 1, pickRate: 0.1 }),
      augment({ augmentId: 3, tier: 3, pickRate: 0.05 }),
      augment({ augmentId: 4, tier: 3, pickRate: 0.2 }),
      augment({ augmentId: 5, tier: 2, pickRate: 0.3 })
    ]
    expect(rankMayhemAugmentRecommendations(augments, true).map((item) => item.augmentId)).toEqual([
      4, 3, 5, 1, 2
    ])
    const matched = augmentIdsMatchingNames({ 1: '拯救', 4: '鼓声暴起：低音轰鸣' }, [
      '拯救',
      '鼓声暴起 低音轰鸣'
    ])
    expect([...matched].sort()).toEqual([1, 4])
    const hint = buildMayhemAugmentHint({
      mode: 'recommendations',
      championId: 157,
      baselineWinRate: 0.52,
      source: 'qq101',
      offerIds: [],
      augments,
      matchedIds: matched,
      groupByRarity: true
    })
    expect(hint.offers.map((card) => card.augmentId).slice(0, 2)).toEqual([1, 4])
    expect(hint.offers.filter((card) => card.offered).map((card) => card.augmentId)).toEqual([1, 4])
    expect(hint.offers.find((card) => card.augmentId === 4)?.rarityTier).toBe(3)
  })

  it('keeps an OP.GG percent-style pick rate readable and prefers the selected source', () => {
    expect(formatMayhemRatio(0.552)).toBe('55.2%')
    expect(formatMayhemRatio(5.57)).toBe('5.6%')
    expect(mayhemAugmentHintSourceOrder('opgg')[0]).toBe('opgg')
    expect(mayhemAugmentHintSourceOrder('qq101')[0]).toBe('qq101')
    const ranked = rankMayhemAugmentRecommendations(
      [
        augment({ augmentId: 9, pickRate: 5.57, winRate: null }),
        augment({ augmentId: 8, pickRate: 0.2, winRate: 0.6 })
      ],
      false
    )
    expect(ranked.map((item) => item.augmentId)).toEqual([8, 9])
  })

  it('maps a live champion name onto the client champion id', () => {
    const champions = { 157: { alias: 'Yasuo', name: '亚索' } }
    expect(championIdFromLiveName(champions, 'Yasuo')).toBe(157)
    expect(championIdFromLiveName(champions, 'game_character_displayname_Yasuo')).toBe(157)
    expect(championIdFromLiveName(champions, 'Annie')).toBeNull()
  })
})
