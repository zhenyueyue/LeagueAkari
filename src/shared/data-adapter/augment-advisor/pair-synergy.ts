import type { HaidoubangAugmentPair } from '../champion-data/haidoubang'
import type { AugmentPairLink } from './types'

/**
 * Score points per 1.0 of win-rate interaction effect. Matches the scorer's own scale for a card's
 * win-rate delta (450 points per 1.0, blended at 0.78 with the tier score), so a +2% 联动 effect
 * moves a card by the same amount as a +2% better solo win rate.
 */
export const PAIR_EFFECT_SCORE_SCALE = 450 * 0.78
export const PAIR_BONUS_LIMIT = 12
/** Most partner augments listed on one card ("可联动"). */
export const MAX_PAIR_LINKS = 3

export interface PairSynergyIndex {
  partnersOf(augmentId: number): HaidoubangAugmentPair[]
}

export function buildPairSynergyIndex(pairs: readonly HaidoubangAugmentPair[]): PairSynergyIndex {
  const byAugment = new Map<number, HaidoubangAugmentPair[]>()
  for (const pair of pairs) {
    for (const id of [pair.augmentA, pair.augmentB]) {
      const list = byAugment.get(id) ?? []
      list.push(pair)
      byAugment.set(id, list)
    }
  }
  return { partnersOf: (augmentId) => byAugment.get(augmentId) ?? [] }
}

/** Only pairs whose 90% interval excludes zero are treated as real synergy (or real conflict). */
export function isSignificantPair(pair: Pick<HaidoubangAugmentPair, 'low' | 'high'>) {
  return pair.low > 0 || pair.high < 0
}

export interface CardPairSynergy {
  links: AugmentPairLink[]
  /** Sum of significant effects with already owned augments (win-rate units), null when none. */
  ownedEffect: number | null
  /** Score points derived from ownedEffect. */
  bonus: number
}

/**
 * Pair synergy for one offered card.
 * @param candidateIds the card's augment id plus same-name alias ids (Arena vs Mayhem ids).
 * @param ownedGroups one alias-id group per augment the player already owns.
 */
export function computeCardPairSynergy(
  index: PairSynergyIndex,
  candidateIds: readonly number[],
  ownedGroups: ReadonlyArray<readonly number[]>
): CardPairSynergy {
  const candidates = new Set(candidateIds)
  const partners = new Map<number, HaidoubangAugmentPair>()
  for (const id of candidates) {
    for (const pair of index.partnersOf(id)) {
      const partner = candidates.has(pair.augmentA) ? pair.augmentB : pair.augmentA
      if (candidates.has(partner)) continue
      const existing = partners.get(partner)
      if (!existing || Math.abs(pair.effect) > Math.abs(existing.effect)) {
        partners.set(partner, pair)
      }
    }
  }

  const ownedLinks: AugmentPairLink[] = []
  const ownedPartnerIds = new Set<number>()
  let ownedEffect: number | null = null

  for (const group of ownedGroups) {
    let best: { partner: number; pair: HaidoubangAugmentPair } | null = null
    for (const id of group) {
      const pair = partners.get(id)
      if (
        pair &&
        isSignificantPair(pair) &&
        (!best || Math.abs(pair.effect) > Math.abs(best.pair.effect))
      ) {
        best = { partner: id, pair }
      }
    }
    group.forEach((id) => ownedPartnerIds.add(id))
    if (!best) continue
    ownedEffect = (ownedEffect ?? 0) + best.pair.effect
    ownedLinks.push({ withAugmentId: best.partner, effect: round(best.pair.effect), owned: true })
  }

  const otherLinks: AugmentPairLink[] = [...partners.entries()]
    .filter(([partner, pair]) => !ownedPartnerIds.has(partner) && pair.low > 0)
    .sort((a, b) => b[1].effect - a[1].effect)
    .map(([partner, pair]) => ({
      withAugmentId: partner,
      effect: round(pair.effect),
      owned: false
    }))

  ownedLinks.sort((a, b) => b.effect - a.effect)
  const links = [...ownedLinks, ...otherLinks].slice(0, Math.max(MAX_PAIR_LINKS, ownedLinks.length))

  const bonus =
    ownedEffect === null
      ? 0
      : Number(
          Math.max(
            -PAIR_BONUS_LIMIT,
            Math.min(PAIR_BONUS_LIMIT, ownedEffect * PAIR_EFFECT_SCORE_SCALE)
          ).toFixed(1)
        )

  return { links, ownedEffect: ownedEffect === null ? null : round(ownedEffect), bonus }
}

function round(value: number) {
  return Number(value.toFixed(5))
}
