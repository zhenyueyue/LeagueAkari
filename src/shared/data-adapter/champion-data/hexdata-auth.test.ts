import { describe, expect, it } from 'vitest'

import fullFixture from './__fixtures__/hexdata-hero-157-full.json'
import summaryFixture from './__fixtures__/hexdata-hero-157-summary.json'
import formulaFixture from './__fixtures__/hexdata-hero-formula-157.json'
import pairsFixture from './__fixtures__/hexdata-augment-pairs-1058.json'
import { adaptHexdataDetails } from './hexdata'
import {
  hexdataDetailFromAuthenticatedHero,
  parseHexdataAccountEnvelope,
  parseHexdataAugmentPairs,
  parseHexdataFormulaBuild
} from './hexdata-auth'

describe('hexdata authenticated account API parsers', () => {
  it('reads access envelopes without leaking secrets', () => {
    const envelope = parseHexdataAccountEnvelope(fullFixture)
    expect(envelope?.access).toBe('full')
    expect(JSON.stringify(fullFixture).toLowerCase()).not.toMatch(/hexbox_session|bearer|cookie=/)
  })

  it('maps official HexScore, boots, featured formula items, and summoner spells', () => {
    const detail = hexdataDetailFromAuthenticatedHero({
      championId: 157,
      full: fullFixture,
      summary: summaryFixture,
      formula: formulaFixture
    })
    expect(detail).not.toBeNull()
    expect(detail!.augments[0].hexScore).toBeGreaterThan(90)
    // stages may be absent on older fixtures; when present they carry per-round HexScore
    expect(detail!.bootItems?.length).toBeGreaterThan(0)
    expect(detail!.bootItems?.some((item) => (item.pickRate ?? 0) > 0)).toBe(true)
    expect(detail!.terminalItemTrios?.some((trio) => (trio.pickRate ?? 0) > 0)).toBe(true)
    expect(detail!.featuredItemIds?.length).toBeGreaterThan(0)
    expect(detail!.summonerSpells?.length).toBeGreaterThan(0)

    const adapted = adaptHexdataDetails(detail!, {
      patch: '16.23',
      dataDate: '2026-12-05',
      buildId: null,
      attribution: 'Hexdata',
      site: 'https://hexdata.com.cn'
    })
    expect(adapted.sections.augments?.[0].performanceScore).toBe(detail!.augments[0].hexScore)
    expect(adapted.sections.itemBuilds?.some((slot) => slot.slot === 'boots')).toBe(true)
    const boots = adapted.sections.itemBuilds?.find((slot) => slot.slot === 'boots')
    expect(boots?.options.some((opt) => (opt.performance.pickRate ?? 0) > 0)).toBe(true)
    const core = adapted.sections.itemBuilds?.find((slot) => slot.slot === 'core')
    expect(core?.options.some((opt) => (opt.performance.pickRate ?? 0) > 0)).toBe(true)
    expect(adapted.sections.summonerSpells?.[0].spellIds.length).toBeGreaterThanOrEqual(2)
  })

  it('parses formula builds and augment-pair interactions', () => {
    const formula = parseHexdataFormulaBuild(formulaFixture, 157)
    expect(formula?.starterItemIds.length || formula?.coreItemIds.length).toBeTruthy()

    const pairs = parseHexdataAugmentPairs(pairsFixture, 1058)
    expect(pairs.length).toBeGreaterThan(0)
    expect(pairs[0]).toEqual(
      expect.objectContaining({
        augmentA: expect.any(Number),
        augmentB: expect.any(Number),
        effect: expect.any(Number),
        low: expect.any(Number),
        high: expect.any(Number)
      })
    )
    expect(pairs.every((pair) => pair.augmentA === 1058 || pair.augmentB === 1058)).toBe(true)
  })


  it('accepts raw high-tier member payloads without an access envelope', () => {
    const full = {
      augments: [
        {
          augmentId: '1058',
          hexScore: 91,
          pickRate: 0.02,
          pairWinRate: 0.55,
          games: 1000,
          wins: 550,
          winRate: 0.55
        }
      ],
      items: [
        {
          itemId: '3031',
          itemName: '无尽之刃',
          pickRate: 0.4,
          games: 800,
          wins: 440,
          winRate: 0.55,
          hexScore: 88
        }
      ],
      terminalItemTrios: [],
      summonerSpellPairs: []
    }
    const detail = hexdataDetailFromAuthenticatedHero({ championId: 157, full })
    expect(detail).not.toBeNull()
    expect(detail!.augments[0].hexScore).toBe(91)
    expect(detail!.items[0].pickRate).toBe(0.4)
  })


  it('maps Hexdata stages[] into per-round HexScore rows', () => {
    const full = {
      augments: [
        {
          augmentId: '2123',
          hexScore: 94.9,
          pairWinRate: 0.6,
          games: 1000,
          wins: 600,
          stages: [
            { stage: 1, games: 100, wins: 70, winRate: 0.7, hexScore: 100, deltaWinRate: 0.2 },
            { stage: 2, games: 80, wins: 40, winRate: 0.5, hexScore: 70, deltaWinRate: 0.05 }
          ]
        }
      ],
      items: [],
      terminalItemTrios: [],
      summonerSpellPairs: []
    }
    const detail = hexdataDetailFromAuthenticatedHero({ championId: 246, full })
    expect(detail!.augments[0].stages?.map((s) => s.stage)).toEqual([1, 2])
    expect(detail!.augments[0].stages?.[0].hexScore).toBe(100)
    const adapted = adaptHexdataDetails(detail!, {
      patch: '16.23',
      dataDate: '2026-12-05',
      buildId: null,
      attribution: 'Hexdata',
      site: 'https://hexdata.com.cn'
    })
    expect(adapted.sections.augments?.[0].stageScores?.[1]).toBe(100)
    expect(adapted.sections.augments?.[0].stageScores?.[2]).toBe(70)
  })

  it('returns null when the authenticated envelope is missing', () => {
    expect(
      hexdataDetailFromAuthenticatedHero({ championId: 157, full: { access: 'denied' } })
    ).toBeNull()
  })
})
