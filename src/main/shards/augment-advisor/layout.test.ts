import { describe, expect, it } from 'vitest'

import {
  AUGMENT_CARD_BOTTOM_Y,
  AUGMENT_CARD_TOP_Y,
  AUGMENT_PLAQUE_BOTTOM_Y,
  AUGMENT_PLAQUE_HEIGHT_Y,
  AUGMENT_PLAQUE_TOP_Y,
  AUGMENT_SLOT_CENTERS_IN_BAND,
  DEFAULT_AUGMENT_CAPTURE_BAND,
  OVERLAY_STATUS_STRIP_HEIGHT,
  augmentSlotAnchors,
  computeAugmentCaptureBand,
  computeAugmentOverlayBounds,
  computeAugmentPlaqueBlockHeight
} from './layout'

/** Calibration shot (CN Mayhem, 穿针引线 / 杀戮时间到了 / 狙神飞星), client 2048×1152. */
const CALIBRATION = {
  width: 2048,
  height: 1152,
  // Card chrome from the CN Mayhem shot; plaque band extended to fill the card bottom.
  cardTopY: 205,
  cardBottomY: 748,
  plaqueBoxTopY: 576,
  plaqueBoxBottomY: 740,
  descriptionTextBottomY: 552
}

describe('augment overlay layout (recalibrated from CN Mayhem screenshot)', () => {
  it('keeps the measured card / plaque fractions inside the marked description box', () => {
    const { height } = CALIBRATION
    // Card chrome top ≈ 0.178; bottom gold bar ≈ 0.650.
    expect(AUGMENT_CARD_TOP_Y).toBeCloseTo(CALIBRATION.cardTopY / height, 2)
    expect(AUGMENT_CARD_BOTTOM_Y).toBeCloseTo(CALIBRATION.cardBottomY / height, 2)
    // Plaque fills the lower card body (below description text, above cost control).
    expect(AUGMENT_PLAQUE_TOP_Y).toBeCloseTo(CALIBRATION.plaqueBoxTopY / height, 2)
    expect(AUGMENT_PLAQUE_BOTTOM_Y).toBeCloseTo(CALIBRATION.plaqueBoxBottomY / height, 2)
    expect(AUGMENT_PLAQUE_TOP_Y).toBeGreaterThan(CALIBRATION.descriptionTextBottomY / height)
    expect(AUGMENT_PLAQUE_BOTTOM_Y).toBeLessThan(AUGMENT_CARD_BOTTOM_Y)
    expect(AUGMENT_PLAQUE_HEIGHT_Y).toBeCloseTo(AUGMENT_PLAQUE_BOTTOM_Y - AUGMENT_PLAQUE_TOP_Y, 5)
  })

  it('covers from the card top down through plaques and a bottom status-crest strip', () => {
    const bounds = computeAugmentOverlayBounds({ x: 0, y: 0, width: 1920, height: 1080 })!
    const band = computeAugmentCaptureBand(1920, 1080)!
    expect(bounds.x).toBe(band.x)
    expect(bounds.width).toBe(band.width)
    expect(bounds.y).toBe(Math.round(1080 * AUGMENT_CARD_TOP_Y))
    // Window ends below the card bottom enough for the crest, still above deep HUD chrome.
    expect(bounds.y + bounds.height).toBeGreaterThan(Math.round(1080 * AUGMENT_PLAQUE_BOTTOM_Y))
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(
      Math.round(1080 * AUGMENT_CARD_BOTTOM_Y) + OVERLAY_STATUS_STRIP_HEIGHT
    )
  })

  it('places the plaque block inside the empty description area, below the OCR title band', () => {
    for (const height of [1080, 1152, 1440]) {
      const bounds = computeAugmentOverlayBounds({ x: 0, y: 0, width: 1920, height })!
      const plaqueHeight = computeAugmentPlaqueBlockHeight(height)
      const inset = bounds.y + bounds.height - Math.round(height * AUGMENT_PLAQUE_BOTTOM_Y)
      const plaqueBottom = bounds.y + bounds.height - inset
      const plaqueTop = plaqueBottom - plaqueHeight

      expect(plaqueTop).toBeGreaterThanOrEqual(Math.round(height * AUGMENT_PLAQUE_TOP_Y) - 2)
      expect(plaqueBottom).toBe(Math.round(height * AUGMENT_PLAQUE_BOTTOM_Y))

      const bandBottom = (DEFAULT_AUGMENT_CAPTURE_BAND.y + DEFAULT_AUGMENT_CAPTURE_BAND.h) * height
      expect(plaqueTop).toBeGreaterThan(bandBottom)
      expect(plaqueTop).toBeGreaterThan(
        (CALIBRATION.descriptionTextBottomY / CALIBRATION.height) * height
      )
    }
  })

  it('is a pure function of the display, so repeated calls never move the window', () => {
    const display = { x: 1920, y: 0, width: 2560, height: 1440 }
    expect(computeAugmentOverlayBounds(display)).toEqual(computeAugmentOverlayBounds(display))
    expect(computeAugmentOverlayBounds(display)!.x).toBeGreaterThanOrEqual(1920)
  })

  it('matches the calibration shot plaque box within a few pixels', () => {
    const { width, height, plaqueBoxTopY, plaqueBoxBottomY } = CALIBRATION
    const bounds = computeAugmentOverlayBounds({ x: 0, y: 0, width, height })!
    const plaqueHeight = computeAugmentPlaqueBlockHeight(height)
    const inset = bounds.y + bounds.height - Math.round(height * AUGMENT_PLAQUE_BOTTOM_Y)
    const plaqueBottom = bounds.y + bounds.height - inset
    const plaqueTop = plaqueBottom - plaqueHeight
    expect(Math.abs(plaqueTop - plaqueBoxTopY)).toBeLessThanOrEqual(12)
    expect(Math.abs(plaqueBottom - plaqueBoxBottomY)).toBeLessThanOrEqual(8)
  })
})

describe('augment card slot centers (3-card and 4-card)', () => {
  const band = DEFAULT_AUGMENT_CAPTURE_BAND

  it('matches the measured 4-card screen centers through the capture band', () => {
    // overlay-four-cards-misaligned.png 2560×1440: 虹吸 / 侵蚀 / 台风 / 狂热者
    const screenCenters = [0.2129, 0.4043, 0.5957, 0.7871]
    const bandRelative = screenCenters.map((center) => (center - band.x) / band.w)
    const slots = AUGMENT_SLOT_CENTERS_IN_BAND[4]!
    expect(slots).toHaveLength(4)
    bandRelative.forEach((expected, index) => {
      expect(slots[index]).toBeCloseTo(expected, 2)
    })
    // Outer slots are NOT `(i+0.5)/4` (0.125 / 0.875) — that was the misalignment.
    expect(slots[0]).toBeGreaterThan(0.15)
    expect(slots[3]).toBeLessThan(0.85)
    expect(Math.abs(slots[0] - 0.125)).toBeGreaterThan(0.03)
  })

  it('matches the measured 3-card screen centers and keeps the prior vertical box', () => {
    // overlay-desired-region.png 2048×1152
    const screenCenters = [0.309, 0.5, 0.692]
    const bandRelative = screenCenters.map((center) => (center - band.x) / band.w)
    const slots = AUGMENT_SLOT_CENTERS_IN_BAND[3]!
    bandRelative.forEach((expected, index) => {
      expect(slots[index]).toBeCloseTo(expected, 2)
    })
    expect(AUGMENT_CARD_TOP_Y).toBeCloseTo(0.178, 3)
    expect(AUGMENT_PLAQUE_TOP_Y).toBeCloseTo(0.5, 3)
    expect(AUGMENT_PLAQUE_BOTTOM_Y).toBeCloseTo(0.642, 3)
    expect(AUGMENT_CARD_BOTTOM_Y).toBeCloseTo(0.65, 3)
  })

  it('returns typed anchors for 2/3/4 and null otherwise', () => {
    expect(augmentSlotAnchors(3)).toEqual([0.278, 0.5, 0.723])
    expect(augmentSlotAnchors(4)).toEqual([0.166, 0.389, 0.611, 0.834])
    expect(augmentSlotAnchors(2)).toHaveLength(2)
    expect(augmentSlotAnchors(5)).toBeNull()
  })
})
