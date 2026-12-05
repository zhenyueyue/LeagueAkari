import { describe, expect, it } from 'vitest'

import kiwiNames from './__fixtures__/kiwi-augment-names.json'
import {
  ANCHOR_STABLE_THRESHOLD,
  type AugmentCatalogEntry,
  buildAugmentCatalog,
  countOcrColumns,
  matchAugmentFromText,
  matchAugmentOffersFromOcrLines,
  snapAnchorsToPrevious
} from './index'

// Real augment name list from the Tencent ARAM Mayhem endpoint (kiwi_augments.json): id + zh/en names.
const CATALOG: AugmentCatalogEntry[] = buildAugmentCatalog(
  [],
  kiwiNames.map((entry) => ({
    augmentID: entry.id,
    name_cn: entry.names[0],
    name_en: entry.names[1],
    level: entry.rarity
  }))
)

const BLUNT_FORCE_ID = 1007 // 大力

describe('augment name matching against the real Mayhem catalog', () => {
  it('has 大力 in the catalog and resolves it from exact, spaced and decorated OCR text', () => {
    expect(CATALOG.find((entry) => entry.id === BLUNT_FORCE_ID)?.names).toContain('大力')

    for (const text of ['大力', '大 力', ' 大力 ', '大力\n', '·大力']) {
      expect(matchAugmentFromText(text, CATALOG)?.augmentId).toBe(BLUNT_FORCE_ID)
    }
  })

  it('resolves 大力 end-to-end from positioned OCR lines of a 3-card round', () => {
    const matched = matchAugmentOffersFromOcrLines(
      [
        { text: '大力', centerX: 0.17, centerY: 0.5 },
        { text: '珠光护手', centerX: 0.5, centerY: 0.5 },
        { text: '铁拳', centerX: 0.83, centerY: 0.5 }
      ],
      CATALOG
    )
    expect(matched.map((m) => m.augmentId)).toContain(BLUNT_FORCE_ID)
    expect(matched.find((m) => m.augmentId === BLUNT_FORCE_ID)?.anchorX).toBe(0.17)
  })

  it('recovers a short name with one misread character when the guess is unambiguous', () => {
    // Before: edit distance alone scored every 2-char name with one wrong glyph at ~0.33 (< 0.58).
    expect(matchAugmentFromText('犬力', CATALOG)?.augmentId).toBe(BLUNT_FORCE_ID)
  })

  it('rejects a one-off short name when two catalog names are equally close', () => {
    // 大办 is one glyph away from both 大力 and 大腕.
    expect(matchAugmentFromText('大办', CATALOG)).toBeNull()
  })

  it('still recognizes every 2-char augment name verbatim', () => {
    const twoChar = CATALOG.filter((entry) => entry.names[0].length === 2)
    expect(twoChar.length).toBeGreaterThan(20)
    for (const entry of twoChar) {
      expect(matchAugmentFromText(entry.names[0], CATALOG)?.augmentId).toBe(entry.id)
    }
  })

  it('counts separate text columns', () => {
    expect(
      countOcrColumns([
        { text: '大力', centerX: 0.17, centerY: 0.5 },
        { text: 'xxx', centerX: 0.5, centerY: 0.5 },
        { text: '??', centerX: 0.83, centerY: 0.5 }
      ])
    ).toBe(3)
    expect(countOcrColumns([])).toBe(0)
  })
})

describe('anchor stabilization', () => {
  it('keeps the previous anchor while OCR only wobbles within the threshold', () => {
    const previous = [0.17, 0.5, 0.83]
    const wobble = ANCHOR_STABLE_THRESHOLD - 0.005
    expect(snapAnchorsToPrevious([0.17 + wobble, 0.5 - wobble, 0.83], previous)).toEqual(previous)
  })

  it('moves to the new anchor when the card really moved, and uses each previous anchor once', () => {
    expect(snapAnchorsToPrevious([0.3], [0.17, 0.5])).toEqual([0.3])
    expect(snapAnchorsToPrevious([0.5, 0.51], [0.5])).toEqual([0.5, 0.51])
    expect(snapAnchorsToPrevious([null, 0.2], [0.2])).toEqual([null, 0.2])
  })
})
