import { describe, expect, it } from 'vitest'

import type { OpggAramChampionDetails } from '@shared/types/opgg'

import {
  buildMayhemAramFallback,
  mergeMayhemAramFallback
} from './mayhem-aram-fallback'
import type { ChampionDataDetails } from './types'

function aramDetails(): OpggAramChampionDetails {
  return {
    summary: {
      id: 134,
      is_rotation: false,
      is_rip: false,
      average_stats: null,
      positions: null,
      roles: []
    },
    summoner_spells: [{ ids: [4, 6], play: 10, win: 6, pick_rate: 0.5 }],
    core_items: [{ ids: [6655, 4645], play: 8, win: 5, pick_rate: 0.4 }],
    mythic_items: [],
    boots: [{ ids: [3020], play: 7, win: 4, pick_rate: 0.3 }],
    starter_items: [{ ids: [1056], play: 9, win: 5, pick_rate: 0.6 }],
    last_items: [{ ids: [3089], play: 3, win: 2, pick_rate: 0.1 }],
    rune_pages: [],
    runes: [],
    skill_masteries: [
      {
        ids: ['Q', 'W', 'E'],
        play: 5,
        win: 3,
        pick_rate: 0.5,
        builds: [{ order: ['Q', 'W', 'E', 'Q'], play: 5, win: 3, pick_rate: 0.5 }]
      }
    ],
    skills: [],
    skill_evolves: [],
    trends: { total_rank: 1, total_position_rank: 1, win: [], pick: [], ban: [] },
    game_lengths: [],
    counters: []
  } as OpggAramChampionDetails
}

function baseDetails(sections: ChampionDataDetails['sections'] = {}): ChampionDataDetails {
  return {
    metadata: {
      source: 'haidoubang',
      mode: 'aram_mayhem',
      patch: '16.23',
      dataDate: null,
      updatedAt: null
    },
    championId: 134,
    summary: {
      championId: 134,
      position: 'none',
      performance: {
        games: 1,
        wins: 1,
        winRate: 0.5,
        pickRate: null,
        banRate: null,
        kda: null,
        rank: 1,
        rankChange: null,
        strengthTier: null,
        averagePlacement: null,
        firstPlaceRate: null
      },
      counterChampionIds: []
    },
    sections
  }
}

describe('mayhem ARAM Emerald+ fallback', () => {
  it('fills only missing Mayhem sections from ARAM', () => {
    const fallback = buildMayhemAramFallback(aramDetails())
    const merged = mergeMayhemAramFallback(
      baseDetails({
        summonerSpells: [
          {
            spellIds: [4, 1],
            performance: {
              games: 100,
              wins: 50,
              winRate: 0.5,
              pickRate: 0.7,
              rank: null,
              averagePlacement: null,
              firstPlaceRate: null
            }
          }
        ],
        itemBuilds: [
          {
            slot: 'core',
            options: [
              {
                itemIds: [6655],
                performance: {
                  games: 20,
                  wins: 10,
                  winRate: 0.5,
                  pickRate: 0.2,
                  rank: null,
                  averagePlacement: null,
                  firstPlaceRate: null
                }
              }
            ]
          }
        ]
      }),
      fallback
    )

    expect(merged.sections.summonerSpells?.[0].spellIds).toEqual([4, 1])
    expect(merged.sections.abilityBuilds?.[0].abilityPriority).toEqual(['Q', 'W', 'E'])
    expect(merged.sections.itemBuilds?.map((slot) => slot.slot)).toEqual([
      'starting',
      'boots',
      'core',
      'last'
    ])
    expect(merged.sections.itemBuilds?.find((slot) => slot.slot === 'core')?.options[0].itemIds).toEqual([
      6655
    ])
  })

  it('leaves details unchanged when fallback is null', () => {
    const details = baseDetails({ augments: [] })
    expect(mergeMayhemAramFallback(details, null)).toBe(details)
  })
})
