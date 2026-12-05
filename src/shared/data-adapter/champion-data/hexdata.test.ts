import { describe, expect, it } from 'vitest'

import {
  adaptHexdataDetails,
  adaptHexdataOverview,
  parseHexdataAiSummaryMeta,
  parseHexdataAugmentsHtml,
  parseHexdataHeroHtml,
  parseHexdataHeroesHtml,
  parseHexdataItemsHtml
} from './hexdata'

const heroesHtml = `
<table>
  <tr><th>名称</th><th>指标</th><th>入口</th></tr>
  <tr><td><a href="/hero/157-yasuo">疾风剑豪（亚索）</a></td><td>胜率 58.4% · 样本 4,914,391</td><td>查看详情</td></tr>
  <tr><td><a href="/hero/134-syndra">暗黑元首（辛德拉）</a></td><td>胜率 50.6% · 样本 2,293,045 · T2</td><td>查看详情</td></tr>
</table>
`

const augmentsHtml = `
<table>
  <tr><th>名称</th><th>指标</th><th>入口</th></tr>
  <tr><td><a href="/augment/1134-draw-your-sword">亮出你的剑</a></td><td>综合评分 85.7 · 胜率 58.5%</td><td>查看详情</td></tr>
</table>
`

const itemsHtml = `
<table>
  <tr><th>装备</th><th>综合表现</th></tr>
  <tr><td><a href="/item/6655">卢登的激荡</a></td><td>HexScore 84.0 · 胜率 58.2% · 样本 7,229,066</td></tr>
</table>
`

const heroHtml = `
<script type="application/ld+json">{"@type":"Dataset","name":"暗黑元首（辛德拉）海克斯大乱斗胜率、出装与海克斯推荐 · Patch 16.23 - Hexdata","description":"Patch 16.23 暗黑元首（辛德拉）海克斯大乱斗胜率 50.6%，选取率 5.8%，样本 2,293,045 场，层级 T2。"}</script>
<table>
  <tr><th>推荐海克斯</th><th>HexScore</th><th>胜率</th><th>样本</th></tr>
  <tr><td><a href="/augment/1004-back-to-basics">回归基本功</a></td><td>88.3</td><td>56.8%</td><td>110,190</td></tr>
</table>
<table>
  <tr><th>装备</th><th>HexScore</th><th>胜率</th><th>样本</th></tr>
  <tr><td><a href="/item/123430">毁坏仪式</a></td><td>84.4</td><td>55.2%</td><td>29,902</td></tr>
</table>
`

describe('hexdata public HTML / summary parsing', () => {
  it('parses ai-summary meta and ranking tables', () => {
    expect(
      parseHexdataAiSummaryMeta({
        reportPatch: '16.23',
        reportDate: '2026-11-29',
        buildId: 'hexdata-2026-11-29',
        citationPolicy: { creditText: '数据来源：Hexdata（hexdata.com.cn）' },
        site: 'https://hexdata.com.cn'
      })
    ).toMatchObject({ patch: '16.23', dataDate: '2026-11-29' })

    expect(parseHexdataHeroesHtml(heroesHtml)).toEqual([
      expect.objectContaining({ championId: 157, winRate: 0.584, games: 4914391 }),
      expect.objectContaining({ championId: 134, strengthTier: 'T2' })
    ])
    expect(parseHexdataAugmentsHtml(augmentsHtml)[0]).toMatchObject({
      augmentId: 1134,
      hexScore: 85.7,
      winRate: 0.585
    })
    expect(parseHexdataItemsHtml(itemsHtml)[0]).toMatchObject({ itemId: 6655, hexScore: 84 })
  })

  it('adapts champion details from hero HTML', () => {
    const detail = parseHexdataHeroHtml(heroHtml, 134)
    expect(detail?.summary.winRate).toBeCloseTo(0.506)
    expect(detail?.augments[0].augmentId).toBe(1004)
    expect(detail?.items[0].itemId).toBe(123430)

    const overview = adaptHexdataOverview({
      meta: {
        patch: '16.23',
        dataDate: '2026-11-29',
        buildId: null,
        attribution: '数据来源：Hexdata（hexdata.com.cn）',
        site: 'https://hexdata.com.cn'
      },
      champions: parseHexdataHeroesHtml(heroesHtml),
      augments: parseHexdataAugmentsHtml(augmentsHtml)
    })
    expect(overview.metadata.source).toBe('hexdata')
    expect(overview.sections.champions[0].championId).toBe(157)

    const details = adaptHexdataDetails(detail!, {
      patch: '16.23',
      dataDate: '2026-11-29',
      buildId: null,
      attribution: '数据来源：Hexdata（hexdata.com.cn）',
      site: 'https://hexdata.com.cn'
    })
    expect(details.sections.itemBuilds?.[0].options[0].itemIds).toEqual([123430])
    expect(details.sections.augments?.[0].augmentId).toBe(1004)
  })
})
