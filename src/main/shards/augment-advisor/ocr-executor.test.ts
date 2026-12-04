import { describe, expect, it } from 'vitest'

import { computeAugmentCaptureBand } from './ocr-executor'
import { isAugmentOcrSupportedPlatform } from './platform'

describe('augment-advisor OCR helpers', () => {
  it('computes a single wide capture band within 16:9 and ultrawide HUD bounds', () => {
    const standard = computeAugmentCaptureBand(1920, 1080)
    expect(standard).not.toBeNull()
    expect(standard!.x).toBeGreaterThan(0)
    expect(standard!.x + standard!.width).toBeLessThan(1920)
    expect(standard!.width).toBeGreaterThan(1500)

    const ultrawide = computeAugmentCaptureBand(3440, 1440)
    expect(ultrawide).not.toBeNull()
    // Centered 16:9 HUD on 3440x1440 starts at x = 440 and ends at x = 3000.
    expect(ultrawide!.x).toBeGreaterThan(440)
    expect(ultrawide!.x + ultrawide!.width).toBeLessThan(3000)
  })

  it('guards OCR to win32 platform', () => {
    expect(isAugmentOcrSupportedPlatform('win32')).toBe(true)
    expect(isAugmentOcrSupportedPlatform('darwin')).toBe(false)
    expect(isAugmentOcrSupportedPlatform('linux')).toBe(false)
  })
})
