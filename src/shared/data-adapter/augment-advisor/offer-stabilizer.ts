/**
 * Slot-level hysteresis for OCR-detected offers, so one misread frame neither drops nor swaps a
 * card:
 * - a slot that is missing from an otherwise successful read is kept for `keepMissingMs`;
 * - a slot only switches to a different augment after `confirmReads` identical reads within
 *   `confirmWindowMs` (a reroll therefore shows after about one extra OCR pass);
 * - a slot seen for the first time is shown immediately;
 * - one augment can only occupy one slot per round (duplicate reads are dropped).
 * Exact sources (Live API, Tencent log) do not go through this.
 */

export interface StabilizableOffer {
  augmentId: number
  anchorX?: number | null
  matchConfidence?: number | null
}

export interface OfferStabilizerOptions {
  keepMissingMs?: number
  confirmReads?: number
  confirmWindowMs?: number
  /** Max horizontal distance (fraction of the capture band) for two reads to be one slot. */
  slotMatchDistance?: number
}

interface Slot<T extends StabilizableOffer> {
  offer: T
  anchorX: number | null
  lastSeenAt: number
  candidate: { offer: T; count: number; firstAt: number } | null
}

export class OfferStabilizer<T extends StabilizableOffer> {
  private _slots: Slot<T>[] = []
  private readonly _keepMissingMs: number
  private readonly _confirmReads: number
  private readonly _confirmWindowMs: number
  private readonly _slotMatchDistance: number

  constructor(options: OfferStabilizerOptions = {}) {
    this._keepMissingMs = options.keepMissingMs ?? 10_000
    this._confirmReads = Math.max(1, options.confirmReads ?? 2)
    this._confirmWindowMs = options.confirmWindowMs ?? 4_000
    this._slotMatchDistance = options.slotMatchDistance ?? 0.06
  }

  reset() {
    this._slots = []
  }

  get size() {
    return this._slots.length
  }

  /** Feeds one successful read; returns the stabilized offers ordered left to right. */
  update(reads: readonly T[], now: number): T[] {
    const unique = dedupeByAugment(reads)
    const claimed = new Set<Slot<T>>()

    for (const [readIndex, read] of unique.entries()) {
      const anchor = typeof read.anchorX === 'number' ? read.anchorX : null
      const slot = this._findSlot(anchor, readIndex, claimed)

      if (!slot) {
        const created: Slot<T> = { offer: read, anchorX: anchor, lastSeenAt: now, candidate: null }
        this._slots.push(created)
        claimed.add(created)
        continue
      }

      claimed.add(slot)
      slot.lastSeenAt = now
      if (anchor !== null) slot.anchorX = anchor

      if (slot.offer.augmentId === read.augmentId) {
        slot.offer = read
        slot.candidate = null
        continue
      }

      const candidate = slot.candidate
      if (
        candidate &&
        candidate.offer.augmentId === read.augmentId &&
        now - candidate.firstAt <= this._confirmWindowMs
      ) {
        candidate.count++
        candidate.offer = read
      } else {
        slot.candidate = { offer: read, count: 1, firstAt: now }
      }
      if (slot.candidate!.count >= this._confirmReads) {
        slot.offer = slot.candidate!.offer
        slot.candidate = null
      }
    }

    this._slots = this._slots.filter(
      (slot) => claimed.has(slot) || now - slot.lastSeenAt <= this._keepMissingMs
    )

    // One augment per round: if a kept slot still shows an augment that a fresher slot now shows,
    // drop the stale one.
    const byAugment = new Map<number, Slot<T>>()
    for (const slot of this._slots) {
      const other = byAugment.get(slot.offer.augmentId)
      if (!other) {
        byAugment.set(slot.offer.augmentId, slot)
      } else if (slot.lastSeenAt > other.lastSeenAt) {
        byAugment.set(slot.offer.augmentId, slot)
      }
    }
    this._slots = this._slots.filter((slot) => byAugment.get(slot.offer.augmentId) === slot)

    this._slots.sort((a, b) => (a.anchorX ?? Infinity) - (b.anchorX ?? Infinity))
    return this._slots.map((slot) => ({ ...slot.offer, anchorX: slot.anchorX }))
  }

  private _findSlot(anchor: number | null, readIndex: number, claimed: Set<Slot<T>>) {
    const free = this._slots.filter((slot) => !claimed.has(slot))
    if (anchor === null) {
      // Without positions fall back to the slot order.
      const ordered = this._slots.filter((slot) => slot.anchorX === null)
      const slot = ordered[readIndex]
      return slot && !claimed.has(slot) ? slot : null
    }
    let best: Slot<T> | null = null
    let bestDistance = Infinity
    for (const slot of free) {
      if (slot.anchorX === null) continue
      const distance = Math.abs(slot.anchorX - anchor)
      if (distance <= this._slotMatchDistance && distance < bestDistance) {
        best = slot
        bestDistance = distance
      }
    }
    return best
  }
}

function dedupeByAugment<T extends StabilizableOffer>(reads: readonly T[]): T[] {
  const best = new Map<number, T>()
  for (const read of reads) {
    const existing = best.get(read.augmentId)
    if (!existing || (read.matchConfidence ?? 0) > (existing.matchConfidence ?? 0)) {
      best.set(read.augmentId, read)
    }
  }
  return reads.filter((read) => best.get(read.augmentId) === read)
}
