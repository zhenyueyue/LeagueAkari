import { describe, expect, it } from 'vitest'

import fixture from './__fixtures__/hexdata-hero-augment-items-157.json'
import { adaptHexdataDetails, hexdataDetailFromHeroAugmentItems } from './hexdata'
import {
  approximateHexScore,
  compareHexdataAugmentRows,
  hexdataRecommendationLabel,
  isHexdataLowSample,
  parseHexdataHeroAugmentItems
} from './hexdata-hero-items'

describe('hexdata hero-augment-items', () => {
  it('parses overall augment win rates, deltas, HexScore ranks and featured items', () => {
    const parsed = parseHexdataHeroAugmentItems(fixture)
    expect(parsed?.championId).toBe(157)
    expect(parsed?.baselineWinRate).toBeCloseTo(0.584, 3)
    expect(parsed?.augments[0]?.recommendationLabel).toBe('强推')
    expect(parsed?.augments[0]?.rank).toBe(1)
    expect(parsed?.terminalItemTrios[0]?.itemIds).toHaveLength(3)
    expect(parsed?.featuredItemIds.length).toBeGreaterThan(0)
    expect(parsed?.bootItems).toEqual([])
  })

  it('adapts champion details for the secondary window and overlay', () => {
    const detail = hexdataDetailFromHeroAugmentItems(fixture)
    expect(detail?.augments[0].hexScore).toBeNull()
    const adapted = adaptHexdataDetails(detail!, {
      patch: '16.23',
      dataDate: '2026-11-29',
      buildId: 'test',
      attribution: '数据来源：Hexdata（hexdata.com.cn）',
      site: 'https://hexdata.com.cn'
    })
    expect(adapted.sections.augments?.[0].performance.winRate).toBeGreaterThan(0.6)
    expect(adapted.sections.augments?.[0].performanceScore).toBeNull()
    expect(adapted.sections.itemBuilds?.some((slot) => slot.slot === 'starting')).toBe(true)
    expect(adapted.sections.itemBuilds?.some((slot) => slot.slot === 'core')).toBe(true)
    expect(adapted.sections.itemBuilds?.some((slot) => slot.options[0].itemIds.length === 3)).toBe(
      true
    )
  })

  it('maps official Hexdata boot ids onto the boots slot when itemStats include them', () => {
    const withBoots = {
      ...fixture,
      itemStats: [...fixture.itemStats, { itemId: '3006', games: 12000, wins: 7200 }]
    }
    const detail = hexdataDetailFromHeroAugmentItems(withBoots)
    const adapted = adaptHexdataDetails(detail!, {
      patch: '16.23',
      dataDate: '2026-11-29',
      buildId: 'test',
      attribution: '数据来源：Hexdata（hexdata.com.cn）',
      site: 'https://hexdata.com.cn'
    })
    const boots = adapted.sections.itemBuilds?.find((slot) => slot.slot === 'boots')
    expect(boots?.options[0].itemIds).toEqual([3006])
    expect(boots?.options[0].performance.winRate).toBeCloseTo(0.6)
  })

  it('keeps HexScore / label helpers stable', () => {
    expect(approximateHexScore(0.72, 0.58, 300_000)).toBeGreaterThan(90)
    expect(hexdataRecommendationLabel(0.05, '高')).toBe('强推')
    expect(hexdataRecommendationLabel(-0.08, '高')).toBe('避坑')
  })

  it('demotes 低样本 (<250 games) below high-sample HexScore rows', () => {
    expect(isHexdataLowSample(249)).toBe(true)
    expect(isHexdataLowSample(250)).toBe(false)
    expect(isHexdataLowSample(null)).toBe(false)

    const tinyStrong = { hexScore: 99, games: 40, winRate: 0.8 }
    const solid = { hexScore: 83, games: 5481, winRate: 0.58 }
    const mid = { hexScore: 90, games: 400, winRate: 0.62 }
    const ordered = [tinyStrong, solid, mid].sort(compareHexdataAugmentRows)
    expect(ordered.map((row) => row.hexScore)).toEqual([90, 83, 99])
  })
})
