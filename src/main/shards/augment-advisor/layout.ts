/**
 * Fixed layout of the augment selection screen, as fractions of the game client size. Everything the
 * overlay needs (OCR capture band, overlay window rect) is derived from these constants and the
 * display size only, never from per-frame OCR bounding boxes, so the overlay cannot jump around.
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

/** Top edge of the augment cards (fraction of client height). */
export const AUGMENT_CARD_TOP_Y = 0.175
/** Bottom edge of the augment cards (fraction of client height); the collapse button sits below. */
export const AUGMENT_CARD_BOTTOM_Y = 0.68
/**
 * Room above the card top reserved for the status crest, in DIPs. Per-card plaques sit INSIDE the
 * bottom of each card, so they never overlap the OCR title band (y 0.36..0.47).
 */
export const OVERLAY_STATUS_STRIP_HEIGHT = 40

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
 * vertically it runs from just above the card top (status crest) down to the card bottom edge, so
 * the plaques hug the inside bottom of the cards.
 */
export function computeAugmentOverlayBounds(display: {
  x: number
  y: number
  width: number
  height: number
}): PixelRoi | null {
  const band = computeAugmentCaptureBand(display.width, display.height)
  if (!band) return null

  const top = Math.round(display.height * AUGMENT_CARD_TOP_Y) - OVERLAY_STATUS_STRIP_HEIGHT
  const bottom = Math.round(display.height * AUGMENT_CARD_BOTTOM_Y)
  const y = Math.max(0, top)
  return {
    x: display.x + band.x,
    y: display.y + y,
    width: band.width,
    height: Math.max(1, bottom - y)
  }
}
