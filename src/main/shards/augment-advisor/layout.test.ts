import { describe, expect, it } from 'vitest'

import {
  AUGMENT_CARD_BOTTOM_Y,
  AUGMENT_CARD_TOP_Y,
  DEFAULT_AUGMENT_CAPTURE_BAND,
  OVERLAY_STATUS_STRIP_HEIGHT,
  computeAugmentCaptureBand,
  computeAugmentOverlayBounds
} from './layout'

describe('augment overlay layout', () => {
  it('covers the card row from just above the card top to the card bottom edge', () => {
    const bounds = computeAugmentOverlayBounds({ x: 0, y: 0, width: 1920, height: 1080 })!
    const band = computeAugmentCaptureBand(1920, 1080)!
    expect(bounds.x).toBe(band.x)
    expect(bounds.width).toBe(band.width)
    expect(bounds.y).toBe(Math.round(1080 * AUGMENT_CARD_TOP_Y) - OVERLAY_STATUS_STRIP_HEIGHT)
    expect(bounds.y + bounds.height).toBe(Math.round(1080 * AUGMENT_CARD_BOTTOM_Y))
  })

  it('is a pure function of the display, so repeated calls never move the window', () => {
    const display = { x: 1920, y: 0, width: 2560, height: 1440 }
    expect(computeAugmentOverlayBounds(display)).toEqual(computeAugmentOverlayBounds(display))
    expect(computeAugmentOverlayBounds(display)!.x).toBeGreaterThanOrEqual(1920)
  })

  it('keeps the plaques (card bottom) clear of the OCR title band', () => {
    const height = 1080
    const bounds = computeAugmentOverlayBounds({ x: 0, y: 0, width: 1920, height })!
    const plaqueBlockHeight = 116 + 12
    const plaqueTop = bounds.y + bounds.height - plaqueBlockHeight
    const bandBottom = (DEFAULT_AUGMENT_CAPTURE_BAND.y + DEFAULT_AUGMENT_CAPTURE_BAND.h) * height
    expect(plaqueTop).toBeGreaterThan(bandBottom)
  })
})
