import { describe, expect, it } from 'vitest'

import {
  AUGMENT_CARD_BOTTOM_Y,
  AUGMENT_CARD_TOP_Y,
  AUGMENT_PLAQUE_BOTTOM_Y,
  AUGMENT_PLAQUE_HEIGHT_Y,
  AUGMENT_PLAQUE_TOP_Y,
  DEFAULT_AUGMENT_CAPTURE_BAND,
  OVERLAY_STATUS_STRIP_HEIGHT,
  computeAugmentCaptureBand,
  computeAugmentOverlayBounds,
  computeAugmentPlaqueBlockHeight
} from './layout'

/** Calibration shot (CN Mayhem, 穿针引线 / 杀戮时间到了 / 狙神飞星), client 2048×1152. */
const CALIBRATION = {
  width: 2048,
  height: 1152,
  // Pixel measurements from overlay-desired-region.png (dashed box on the empty description area).
  cardTopY: 205,
  cardBottomY: 748,
  plaqueBoxTopY: 601,
  plaqueBoxBottomY: 732,
  descriptionTextBottomY: 552
}

describe('augment overlay layout (recalibrated from CN Mayhem screenshot)', () => {
  it('keeps the measured card / plaque fractions inside the marked description box', () => {
    const { height } = CALIBRATION
    // Card chrome top ≈ 0.178; bottom gold bar ≈ 0.650.
    expect(AUGMENT_CARD_TOP_Y).toBeCloseTo(CALIBRATION.cardTopY / height, 2)
    expect(AUGMENT_CARD_BOTTOM_Y).toBeCloseTo(CALIBRATION.cardBottomY / height, 2)
    // Empty description box (user dashed region) ≈ 0.522 .. 0.635.
    expect(AUGMENT_PLAQUE_TOP_Y).toBeCloseTo(CALIBRATION.plaqueBoxTopY / height, 2)
    expect(AUGMENT_PLAQUE_BOTTOM_Y).toBeCloseTo(CALIBRATION.plaqueBoxBottomY / height, 2)
    expect(AUGMENT_PLAQUE_TOP_Y).toBeGreaterThan(CALIBRATION.descriptionTextBottomY / height)
    expect(AUGMENT_PLAQUE_BOTTOM_Y).toBeLessThan(AUGMENT_CARD_BOTTOM_Y)
    expect(AUGMENT_PLAQUE_HEIGHT_Y).toBeCloseTo(AUGMENT_PLAQUE_BOTTOM_Y - AUGMENT_PLAQUE_TOP_Y, 5)
  })

  it('covers from the status crest above the cards down to the plaque-area bottom', () => {
    const bounds = computeAugmentOverlayBounds({ x: 0, y: 0, width: 1920, height: 1080 })!
    const band = computeAugmentCaptureBand(1920, 1080)!
    expect(bounds.x).toBe(band.x)
    expect(bounds.width).toBe(band.width)
    expect(bounds.y).toBe(Math.round(1080 * AUGMENT_CARD_TOP_Y) - OVERLAY_STATUS_STRIP_HEIGHT)
    expect(bounds.y + bounds.height).toBe(Math.round(1080 * AUGMENT_PLAQUE_BOTTOM_Y))
    // Window must end above the card frame bottom / cost control.
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(Math.round(1080 * AUGMENT_CARD_BOTTOM_Y))
  })

  it('places the plaque block inside the empty description area, below the OCR title band', () => {
    for (const height of [1080, 1152, 1440]) {
      const bounds = computeAugmentOverlayBounds({ x: 0, y: 0, width: 1920, height })!
      const plaqueHeight = computeAugmentPlaqueBlockHeight(height)
      const plaqueTop = bounds.y + bounds.height - plaqueHeight
      const plaqueBottom = bounds.y + bounds.height

      expect(plaqueTop).toBeGreaterThanOrEqual(Math.round(height * AUGMENT_PLAQUE_TOP_Y) - 2)
      expect(plaqueBottom).toBe(Math.round(height * AUGMENT_PLAQUE_BOTTOM_Y))

      const bandBottom = (DEFAULT_AUGMENT_CAPTURE_BAND.y + DEFAULT_AUGMENT_CAPTURE_BAND.h) * height
      expect(plaqueTop).toBeGreaterThan(bandBottom)
      // Must sit below the description text of the calibration shot (scaled).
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

  it('matches the calibration shot pixel box within a few pixels', () => {
    const { width, height, plaqueBoxTopY, plaqueBoxBottomY } = CALIBRATION
    const bounds = computeAugmentOverlayBounds({ x: 0, y: 0, width, height })!
    const plaqueHeight = computeAugmentPlaqueBlockHeight(height)
    const plaqueTop = bounds.y + bounds.height - plaqueHeight
    const plaqueBottom = bounds.y + bounds.height
    expect(Math.abs(plaqueTop - plaqueBoxTopY)).toBeLessThanOrEqual(8)
    expect(Math.abs(plaqueBottom - plaqueBoxBottomY)).toBeLessThanOrEqual(4)
  })
})
