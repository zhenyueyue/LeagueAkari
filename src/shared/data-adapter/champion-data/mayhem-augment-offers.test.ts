import { describe, expect, it } from 'vitest'

import {
  championIdFromLiveName,
  extractMayhemAugmentOffers,
  isMayhemAugmentTrap,
  mayhemAugmentWinRateSourceOrder
} from './mayhem-augment-offers'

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
      'arammeta',
      'haidoubang',
      'aramkit'
    ])
    expect(mayhemAugmentWinRateSourceOrder('opgg')[0]).toBe('arammeta')
    expect(mayhemAugmentWinRateSourceOrder('arammayhem')).not.toContain('arammayhem')
  })

  it('maps a live champion name onto the client champion id', () => {
    const champions = { 157: { alias: 'Yasuo', name: '亚索' } }
    expect(championIdFromLiveName(champions, 'Yasuo')).toBe(157)
    expect(championIdFromLiveName(champions, 'game_character_displayname_Yasuo')).toBe(157)
    expect(championIdFromLiveName(champions, 'Annie')).toBeNull()
  })
})
