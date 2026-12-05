/**
 * Fixed layout of the augment selection screen, as fractions of the game client size. Everything the
 * overlay needs (OCR capture band, overlay window rect, plaque band) is derived from these constants
 * and the display size only, never from per-frame OCR bounding boxes, so the overlay cannot jump.
 *
 * Fractions were recalibrated from a real CN Mayhem offer screenshot (2048×1152 client): three cards
 * 穿针引线 / 杀戮时间到了 / 狙神飞星, with the empty description area of the first card marked as the
 * plaque target (below the body text, above the bottom gold bar / cost control).
 */

export interface NormalizedRoi {
  /** Left offset relative to the centered 16:9 HUD box (0..1). */
  x: number
  /** Top offset relative to the HUD height (0..1). */
  y: number
  /** Width relative to the centered 16:9 HUD width (0..1). */
  w: number
  /** Height relative to the HUD height (0..1). */
  h: number
}

export interface PixelRoi {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Single wide horizontal band covering all 3-card and 4-card augment title positions
 * in the centered 16:9 League HUD coordinate space.
 */
export const DEFAULT_AUGMENT_CAPTURE_BAND: NormalizedRoi = {
  x: 0.07,
  y: 0.36,
  w: 0.86,
  h: 0.11
}

/**
 * Top edge of the augment card chrome (fraction of client height).
 * Measured ≈ 205/1152 ≈ 0.178 on the calibration shot.
 */
export const AUGMENT_CARD_TOP_Y = 0.178

/**
 * Bottom edge of the augment card frame / gold bar (fraction of client height).
 * Measured ≈ 748/1152 ≈ 0.650. The cost / reroll control sits just below this.
 */
export const AUGMENT_CARD_BOTTOM_Y = 0.65

/**
 * Top of the plaque area inside the card (below the body text "获得…").
 * Recalibrated for fuller plaques: ≈ 0.500 (was 0.522 / 601px on 1152).
 * Still below the description text bottom (~0.479) so name/body stay readable.
 */
export const AUGMENT_PLAQUE_TOP_Y = 0.5

/**
 * Bottom of the plaque area, hugging the card frame above the C / cost control.
 * Recalibrated ≈ 0.642 (was 0.635); card bottom remains 0.650.
 */
export const AUGMENT_PLAQUE_BOTTOM_Y = 0.642

/**
 * Room below the plaque band for the status crest (mode / HEXDATA / pool), in DIPs.
 * Crest sits under the card row, above the C / reroll controls — not above the cards.
 * Per-card plaques stay INSIDE the description area (see AUGMENT_PLAQUE_*_Y).
 */
export const OVERLAY_STATUS_STRIP_HEIGHT = 36

/**
 * Horizontal center of each augment card as a fraction of the OCR / overlay capture band (0 = band
 * left, 1 = band right). Measured from real CN Mayhem screenshots on 16:9:
 * - 3-card (2048×1152): screen centers ≈ 0.309 / 0.500 / 0.692
 * - 4-card (2560×1440): screen centers ≈ 0.213 / 0.404 / 0.596 / 0.787
 * Converted through DEFAULT_AUGMENT_CAPTURE_BAND (x=0.07, w=0.86). Card width ≈ 0.145 of the
 * client (≈ 0.169 of the band) in both layouts; only the span changes.
 *
 * Plaques must use these fixed slots. `(i + 0.5) / N` across the full band is wrong: it pulls the
 * outer plaques toward the band edges and misses the cards (seen on the 4-card misaligned shot).
 */
export const AUGMENT_SLOT_CENTERS_IN_BAND: Readonly<Record<number, readonly number[]>> = {
  2: [0.278, 0.722],
  3: [0.278, 0.5, 0.723],
  4: [0.166, 0.389, 0.611, 0.834]
}

/** Band-relative anchors for an N-card offer, or null when N is not a known layout. */
export function augmentSlotAnchors(count: number): number[] | null {
  const centers = AUGMENT_SLOT_CENTERS_IN_BAND[count]
  return centers ? centers.map((value) => Number(value.toFixed(4))) : null
}

/** Plaque band height as a fraction of client height (description empty area). */
export const AUGMENT_PLAQUE_HEIGHT_Y = AUGMENT_PLAQUE_BOTTOM_Y - AUGMENT_PLAQUE_TOP_Y

export function computeAugmentCaptureBand(
  clientWidth: number,
  clientHeight: number,
  roi: NormalizedRoi = DEFAULT_AUGMENT_CAPTURE_BAND
): PixelRoi | null {
  if (clientWidth <= 0 || clientHeight <= 0) {
    return null
  }

  // League centers its 16:9 HUD horizontally on ultrawide monitors.
  const hudWidth = Math.min(clientWidth, Math.round((clientHeight * 16) / 9))
  const hudOffsetX = Math.round((clientWidth - hudWidth) / 2)

  const x = Math.max(0, Math.min(clientWidth - 1, hudOffsetX + Math.round(roi.x * hudWidth)))
  const y = Math.max(0, Math.min(clientHeight - 1, Math.round(roi.y * clientHeight)))
  const width = Math.max(1, Math.min(clientWidth - x, Math.round(roi.w * hudWidth)))
  const height = Math.max(1, Math.min(clientHeight - y, Math.round(roi.h * clientHeight)))
  return { x, y, width, height }
}

/**
 * Overlay window rect (in DIPs, absolute screen coordinates) for the aligned mode.
 * Horizontally it spans the card band (so per-card `anchorX` fractions map onto the window width);
 * vertically it runs from the card top down through the plaque band and a bottom status-crest
 * strip (below the cards, above the C / reroll controls).
 */
export function computeAugmentOverlayBounds(display: {
  x: number
  y: number
  width: number
  height: number
}): PixelRoi | null {
  const band = computeAugmentCaptureBand(display.width, display.height)
  if (!band) return null

  const top = Math.round(display.height * AUGMENT_CARD_TOP_Y)
  // Crest rides under the cards; keep it above typical C-key / reroll controls (~card bottom + a few px).
  const bottom = Math.min(
    Math.round(display.height * AUGMENT_CARD_BOTTOM_Y) + OVERLAY_STATUS_STRIP_HEIGHT,
    Math.round(display.height * (AUGMENT_CARD_BOTTOM_Y + 0.028))
  )
  const y = Math.max(0, top)
  return {
    x: display.x + band.x,
    y: display.y + y,
    width: band.width,
    height: Math.max(1, bottom - y)
  }
}

/**
 * Height in DIPs of the per-card plaque block inside the overlay window, matching the empty
 * description area. Clamped so short clients still get a usable plaque and tall clients do not grow
 * past the measured box.
 */
export function computeAugmentPlaqueBlockHeight(clientHeight: number): number {
  const raw = Math.round(clientHeight * AUGMENT_PLAQUE_HEIGHT_Y)
  // Taller clamp so WR + HexScore + pick + synergy/items fit when filling the card bottom.
  return Math.max(110, Math.min(220, raw))
}

/**
 * CSS `bottom` inset (DIPs) of the plaque block within the overlay window so its bottom edge lands
 * on AUGMENT_PLAQUE_BOTTOM_Y. With the window ending at that same Y, the inset is 0; kept as a
 * helper so a future window that extends to the card frame bottom can still pin the plaque.
 */
export function computeAugmentPlaqueBottomInset(clientHeight: number): number {
  const boundsBottom =
    Math.min(
      Math.round(clientHeight * AUGMENT_CARD_BOTTOM_Y) + OVERLAY_STATUS_STRIP_HEIGHT,
      Math.round(clientHeight * (AUGMENT_CARD_BOTTOM_Y + 0.028))
    )
  const plaqueBottom = Math.round(clientHeight * AUGMENT_PLAQUE_BOTTOM_Y)
  return Math.max(0, boundsBottom - plaqueBottom)
}
