import { HEXDATA_MINIMUM_GAMES } from '../champion-data/hexdata-hero-items'
import {
  MAYHEM_TRAP_MIN_GAMES,
  MAYHEM_TRAP_WIN_RATE_GAP,
  isMayhemAugmentTrap
} from '../champion-data/mayhem-augment-offers'
import type {
  ChampionAugment,
  ChampionDataDetails,
  ChampionDataSourceId
} from '../champion-data/types'
import type {
  AugmentAdvisorMode,
  AugmentAdvisorResult,
  AugmentCatalogEntry,
  AugmentDetectionSource,
  AugmentGrade,
  AugmentPairLink,
  AugmentPoolStats,
  AugmentRecommendationCard,
  AugmentRerollAdvice,
  AugmentScreenBand,
  AugmentSynergyMatch,
  AugmentSynergyTag
} from './types'

const ARENA_DEFAULT_BASELINE_PLACEMENT = 4.5
const ARENA_TRAP_MIN_GAMES = 100
const ARENA_TRAP_PLACEMENT_GAP = 0.45
/** Align with Hexdata 低样本 (<250). */
const LOW_SAMPLE_THRESHOLD_MAYHEM = HEXDATA_MINIMUM_GAMES
const LOW_SAMPLE_THRESHOLD_ARENA = 50
const PRIOR_WEIGHT = 120

const SYNERGY_TAG_KEYWORDS: Readonly<Record<AugmentSynergyTag, readonly RegExp[]>> = {
  crit: [/暴击|crit(?:ical)?/i],
  attack_speed: [/攻速|攻击速度|attack\s*speed|致命节奏|lethal\s*tempo/i],
  on_hit: [/攻击特效|命中特效|on[\s-]?hit|普攻额外|附带.*伤害/i],
  ability_haste: [/技能急速|冷却缩减|ability\s*haste|cooldown|刷新.*技能|无限/i],
  ap_burst: [/法术强度|法强|ability\s*power|技能可以暴击|spell\s*crit|魔法伤害/i],
  burn_dot: [/灼烧|燃烧|持续伤害|burn|ignite|infernal|dot|流血/i],
  shield_heal: [/护盾|治疗|回复|全能吸血|生命偷取|shield|heal|omnivamp|lifesteal/i],
  tank_hp: [/最大生命值|护甲|魔法抗性|双抗|体型|health|armor|magic\s*resist|tank/i],
  mobility: [/移速|移动速度|冲刺|位移|闪现|move(?:ment)?\s*speed|dash|blink|flash/i],
  summon: [/召唤物|宠物|炮台|分身|minion|pet|summon|turret/i],
  execute: [/斩杀|处决|低生命值|execute|missing\s*health/i]
}

const SYNERGY_BONUS_BY_TAG: Readonly<Record<AugmentSynergyTag, number>> = {
  crit: 4.5,
  attack_speed: 4,
  on_hit: 4.5,
  ability_haste: 4.5,
  ap_burst: 3.5,
  burn_dot: 4.5,
  shield_heal: 4,
  tank_hp: 4,
  mobility: 3,
  summon: 4.5,
  execute: 3
}

export interface OfferInput {
  slotIndex: number
  augmentId: number
  matchedName?: string | null
  matchConfidence?: number | null
  anchorX?: number | null
  /** Optional per-card augment override resolved from secondary sources or mode overview. */
  fallbackAugment?: ChampionAugment | null
  fallbackSource?: ChampionDataSourceId | null
  fallbackBaselineWinRate?: number | null
  fallbackBaselinePlacement?: number | null
  isGlobalFallback?: boolean
  /** Real pair synergy computed by the caller; when set it replaces the keyword heuristic. */
  pairSynergy?: { links: AugmentPairLink[]; ownedEffect: number | null; bonus: number } | null
  recommendedItemIds?: number[]
  recommendedItemSource?: ChampionDataSourceId | null
}

export interface BuildAugmentAdvisorResultInput {
  mode: AugmentAdvisorMode
  championId: number | null
  detectionSource: AugmentDetectionSource
  offers: readonly OfferInput[]
  selectedAugmentIds?: readonly number[]
  /** All augment IDs seen so far in this match (picked, skipped, rerolled, and current offers). */
  seenAugmentIds?: readonly number[]
  details: ChampionDataDetails | null
  /** Optional mode-wide augment list used to complete the same-rarity card pool if hero details are sparse. */
  overviewAugments?: readonly ChampionAugment[]
  source: ChampionDataSourceId | null
  catalogById?: Readonly<Record<number, AugmentCatalogEntry>>
  captureBand?: AugmentScreenBand | null
  now?: number
}

export function extractSynergyTags(entry: AugmentCatalogEntry | undefined): AugmentSynergyTag[] {
  if (!entry) return []
  const corpus = [...entry.names, entry.description ?? ''].join(' ')
  if (!corpus.trim()) return []

  const tags: AugmentSynergyTag[] = []
  for (const [tag, patterns] of Object.entries(SYNERGY_TAG_KEYWORDS) as Array<
    [AugmentSynergyTag, readonly RegExp[]]
  >) {
    if (patterns.some((pattern) => pattern.test(corpus))) {
      tags.push(tag)
    }
  }
  return tags
}

export function scoreToAugmentGrade(score: number): AugmentGrade {
  if (score >= 78) return 'S'
  if (score >= 64) return 'A'
  if (score >= 50) return 'B'
  if (score >= 38) return 'C'
  return 'D'
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function computeSynergy(
  candidateTags: readonly AugmentSynergyTag[],
  selectedAugmentIds: readonly number[],
  catalogById: Readonly<Record<number, AugmentCatalogEntry>>
): { bonus: number; matches: AugmentSynergyMatch[] } {
  if (!candidateTags.length || !selectedAugmentIds.length) {
    return { bonus: 0, matches: [] }
  }

  const candidateSet = new Set(candidateTags)
  const matches: AugmentSynergyMatch[] = []
  let totalBonus = 0

  for (const selectedId of selectedAugmentIds) {
    const selectedTags = extractSynergyTags(catalogById[selectedId])
    for (const tag of selectedTags) {
      if (!candidateSet.has(tag)) continue
      const bonus = SYNERGY_BONUS_BY_TAG[tag]
      matches.push({ withAugmentId: selectedId, tag, bonus })
      totalBonus += bonus
      // Keep at most one primary shared tag per already-selected augment to avoid over-counting.
      break
    }
  }

  return {
    bonus: Math.min(12, Number(totalBonus.toFixed(1))),
    matches
  }
}

function tierToBaseScore(tier: number | null): number | null {
  if (tier === null || !Number.isFinite(tier)) return null
  if (tier <= 1) return 82
  if (tier === 2) return 68
  if (tier === 3) return 54
  if (tier === 4) return 42
  return 30
}


/** Current Mayhem offer round = picks already taken + 1 (Hexdata stages are 1-based). */
export function currentAugmentOfferStage(selectedAugmentIds: readonly number[]) {
  return Math.min(6, Math.max(1, selectedAugmentIds.length + 1))
}

/** Prefer Hexdata per-round HexScore for this offer stage; fall back to overall performanceScore. */
export function resolveAugmentPerformanceScore(
  augment: ChampionAugment,
  offerStage: number
): number | null {
  const staged = augment.stageScores?.[offerStage]
  if (typeof staged === 'number' && Number.isFinite(staged) && staged > 0) return staged
  if (
    augment.performanceScore !== null &&
    Number.isFinite(augment.performanceScore) &&
    augment.performanceScore > 0
  ) {
    return augment.performanceScore
  }
  return null
}

function computeMayhemBaseScore(
  augment: ChampionAugment,
  baselineWinRate: number | null
): { score: number | null; winRateDelta: number | null; trap: boolean; lowSample: boolean } {
  const winRate = augment.performance.winRate
  const games = augment.performance.games
  const lowSample = games !== null && games < LOW_SAMPLE_THRESHOLD_MAYHEM
  const baseline = baselineWinRate ?? 0.5
  const winRateDelta = winRate !== null ? Number((winRate - baseline).toFixed(4)) : null

  const trap = isMayhemAugmentTrap({
    winRate,
    baselineWinRate,
    games,
    lowSample
  })

  // Prefer site HexScore / performanceScore when a source publishes one (Hexdata). Do not invent
  // a score when the source has no row — callers only pass augments that matched an offer id.
  if (
    augment.performanceScore !== null &&
    Number.isFinite(augment.performanceScore) &&
    augment.performanceScore > 0
  ) {
    return {
      score: clamp(augment.performanceScore, 5, 100),
      winRateDelta,
      trap,
      lowSample
    }
  }

  if (winRate !== null) {
    const effectiveGames = games ?? PRIOR_WEIGHT
    const smoothedWinRate =
      (winRate * effectiveGames + baseline * PRIOR_WEIGHT) / (effectiveGames + PRIOR_WEIGHT)
    const smoothedDelta = smoothedWinRate - baseline

    // Baseline sits around 56 points; +/- 6% smoothed win-rate delta swings roughly +/- 27 points.
    let score = 56 + smoothedDelta * 450

    const tierScore = tierToBaseScore(augment.tier)
    if (tierScore !== null) {
      score = score * 0.78 + tierScore * 0.22
    }

    if (trap) {
      score = Math.min(score, 36)
    }

    return {
      score: clamp(score, 5, 98),
      winRateDelta,
      trap,
      lowSample
    }
  }

  const tierScore = tierToBaseScore(augment.tier)
  return {
    score: tierScore,
    winRateDelta,
    trap,
    lowSample
  }
}

function computeArenaBaseScore(
  augment: ChampionAugment,
  baselinePlacement: number | null,
  baselineWinRate: number | null
): {
  score: number | null
  winRateDelta: number | null
  placementDelta: number | null
  trap: boolean
  lowSample: boolean
} {
  const placement = augment.performance.averagePlacement
  const firstPlaceRate = augment.performance.firstPlaceRate
  const winRate = augment.performance.winRate
  const games = augment.performance.games
  const lowSample = games !== null && games < LOW_SAMPLE_THRESHOLD_ARENA

  const refPlacement = baselinePlacement ?? ARENA_DEFAULT_BASELINE_PLACEMENT
  // Positive placementDelta means better than baseline (lower average placement is better).
  const placementDelta = placement !== null ? Number((refPlacement - placement).toFixed(2)) : null
  const winRateDelta =
    winRate !== null && baselineWinRate !== null
      ? Number((winRate - baselineWinRate).toFixed(4))
      : null

  const trap =
    !lowSample &&
    games !== null &&
    games >= ARENA_TRAP_MIN_GAMES &&
    ((placement !== null && placement - refPlacement >= ARENA_TRAP_PLACEMENT_GAP) ||
      (placement === null &&
        winRate !== null &&
        baselineWinRate !== null &&
        games >= MAYHEM_TRAP_MIN_GAMES &&
        baselineWinRate - winRate >= MAYHEM_TRAP_WIN_RATE_GAP))

  if (placement !== null) {
    const effectiveGames = games ?? PRIOR_WEIGHT
    const smoothedPlacement =
      (placement * effectiveGames + refPlacement * PRIOR_WEIGHT) / (effectiveGames + PRIOR_WEIGHT)
    const smoothedBetter = refPlacement - smoothedPlacement

    // Every 0.5 placement improvement over baseline adds ~18 points.
    let score = 58 + smoothedBetter * 36
    if (firstPlaceRate !== null) {
      // Average 1st-place rate in 8-team Arena is 12.5% (0.125).
      score += (firstPlaceRate - 0.125) * 90
    }

    const tierScore = tierToBaseScore(augment.tier)
    if (tierScore !== null) {
      score = score * 0.8 + tierScore * 0.2
    }

    if (trap) {
      score = Math.min(score, 36)
    }

    return {
      score: clamp(score, 5, 98),
      winRateDelta,
      placementDelta,
      trap,
      lowSample
    }
  }

  // Fallback to win-rate scoring if Arena source only reports winRate / tier.
  if (winRate !== null) {
    const mayhemLike = computeMayhemBaseScore(augment, baselineWinRate)
    return {
      score: mayhemLike.score,
      winRateDelta: mayhemLike.winRateDelta,
      placementDelta: null,
      trap: trap || mayhemLike.trap,
      lowSample
    }
  }

  return {
    score: tierToBaseScore(augment.tier),
    winRateDelta,
    placementDelta,
    trap,
    lowSample
  }
}

/**
 * Reroll from the *current* offer set only (scores already use this round's Hexdata stage
 * HexScore when available). Conservative: one clearly strong card suppresses refresh.
 *
 * Thresholds (overlay 0–100 score, HexScore-aligned when Hexdata is the source):
 * - any non-trap card ≥ {@link REROLL_KEEP_MIN_SCORE} → keep (do not recommend refresh)
 * - max &lt; {@link REROLL_RECOMMENDED_MAX_SCORE} (or every card is a trap) → recommended
 * - otherwise → consider
 */
export const REROLL_KEEP_MIN_SCORE = 70
export const REROLL_RECOMMENDED_MAX_SCORE = 50

function decideRerollAdvice(cards: readonly AugmentRecommendationCard[]): AugmentRerollAdvice {
  const scored = cards.filter((card) => card.score !== null)
  if (!scored.length) return 'keep'

  const maxScore = Math.max(...scored.map((card) => card.score!))
  const hasStandout = scored.some((card) => !card.trap && card.score! >= REROLL_KEEP_MIN_SCORE)
  const allTraps = scored.every((card) => card.trap)

  if (hasStandout) return 'keep'
  if (allTraps || maxScore < REROLL_RECOMMENDED_MAX_SCORE) return 'recommended'
  return 'consider'
}

/** Score points a card must trail the remaining pool's mean by before a reroll is suggested. */
export const REROLL_HINT_SCORE_MARGIN = 8
/** Share of the scored remaining pool that must beat the card. */
export const REROLL_HINT_MIN_UPGRADE_CHANCE = 0.5

export function shouldSuggestReroll(
  card: Pick<AugmentRecommendationCard, 'score' | 'recommended' | 'rerollUpgradeChance'>,
  expectedRemainingScore: number | null
): boolean {
  if (card.recommended || card.score === null || expectedRemainingScore === null) return false
  if (card.rerollUpgradeChance === null) return false
  return (
    card.score < expectedRemainingScore - REROLL_HINT_SCORE_MARGIN &&
    card.rerollUpgradeChance >= REROLL_HINT_MIN_UPGRADE_CHANCE
  )
}

function inferActiveRarity(
  offers: readonly OfferInput[],
  catalogById: Readonly<Record<number, AugmentCatalogEntry>>
): string | null {
  const counts = new Map<string, number>()
  for (const offer of offers) {
    const rarity = catalogById[offer.augmentId]?.rarity
    if (!rarity) continue
    counts.set(rarity, (counts.get(rarity) ?? 0) + 1)
  }
  let bestRarity: string | null = null
  let bestCount = 0
  for (const [rarity, count] of counts.entries()) {
    if (count > bestCount) {
      bestRarity = rarity
      bestCount = count
    }
  }
  return bestRarity
}

function computePoolAndUpgradeChances(params: {
  mode: AugmentAdvisorMode
  offers: readonly OfferInput[]
  cards: AugmentRecommendationCard[]
  selectedAugmentIds: readonly number[]
  seenAugmentIds: readonly number[]
  details: ChampionDataDetails | null
  overviewAugments?: readonly ChampionAugment[]
  catalogById: Readonly<Record<number, AugmentCatalogEntry>>
}): AugmentPoolStats | null {
  const {
    mode,
    offers,
    cards,
    selectedAugmentIds,
    seenAugmentIds,
    details,
    overviewAugments,
    catalogById
  } = params

  const rarity = inferActiveRarity(offers, catalogById)
  if (!rarity) return null

  const baselineWinRate = details?.summary.performance.winRate ?? null
  const baselinePlacement = details?.summary.performance.averagePlacement ?? null

  // Build the full pool for this rarity using hero details first, supplemented by mode overview.
  const poolById = new Map<number, { augment: ChampionAugment; isOverview: boolean }>()
  for (const item of details?.sections.augments ?? []) {
    if (catalogById[item.augmentId]?.rarity === rarity) {
      poolById.set(item.augmentId, { augment: item, isOverview: false })
    }
  }
  for (const item of overviewAugments ?? []) {
    if (!poolById.has(item.augmentId) && catalogById[item.augmentId]?.rarity === rarity) {
      poolById.set(item.augmentId, { augment: item, isOverview: true })
    }
  }

  // Ensure every currently offered card is counted in the pool if it belongs to this rarity.
  for (const offer of offers) {
    if (!poolById.has(offer.augmentId) && offer.fallbackAugment) {
      if (catalogById[offer.augmentId]?.rarity === rarity) {
        poolById.set(offer.augmentId, {
          augment: offer.fallbackAugment,
          isOverview: Boolean(offer.isGlobalFallback)
        })
      }
    }
  }

  if (poolById.size < 3) return null

  // Seen set = all previously seen/rerolled/skipped/picked cards + currently displayed cards.
  const seenSet = new Set<number>([
    ...seenAugmentIds,
    ...selectedAugmentIds,
    ...offers.map((offer) => offer.augmentId)
  ])

  let seenInPool = 0
  const remainingScores: number[] = []
  let remainingSCount = 0
  let remainingACount = 0

  for (const [augmentId, { augment, isOverview }] of poolById.entries()) {
    if (seenSet.has(augmentId)) {
      seenInPool++
      continue
    }

    const baseWin = isOverview ? 0.5 : baselineWinRate
    const basePlacement = isOverview ? 4.5 : baselinePlacement
    const base =
      mode === 'arena'
        ? computeArenaBaseScore(augment, basePlacement, baseWin)
        : computeMayhemBaseScore(augment, baseWin)

    if (base.score === null) continue

    const tags = extractSynergyTags(catalogById[augmentId])
    const synergy = computeSynergy(tags, selectedAugmentIds, catalogById)
    const finalScore = clamp(base.score + (base.trap ? 0 : synergy.bonus), 5, 99)
    remainingScores.push(finalScore)

    const grade = scoreToAugmentGrade(finalScore)
    if (grade === 'S') remainingSCount++
    else if (grade === 'A') remainingACount++
  }

  const totalInPool = poolById.size
  const remainingCount = Math.max(0, totalInPool - seenInPool)
  const scoredRemaining = remainingScores.length

  const sRollChance =
    scoredRemaining > 0 ? Number((remainingSCount / scoredRemaining).toFixed(3)) : 0
  const goodRollChance =
    scoredRemaining > 0
      ? Number(((remainingSCount + remainingACount) / scoredRemaining).toFixed(3))
      : 0
  const expectedRemainingScore =
    scoredRemaining > 0
      ? Number((remainingScores.reduce((sum, s) => sum + s, 0) / scoredRemaining).toFixed(1))
      : null

  // Compute per-card probability of rolling a strictly stronger card (+2 pts margin).
  for (const card of cards) {
    if (card.score === null || scoredRemaining === 0) {
      card.rerollUpgradeChance = null
      continue
    }
    const betterCount = remainingScores.filter((score) => score > card.score! + 2).length
    card.rerollUpgradeChance = Number((betterCount / scoredRemaining).toFixed(3))
  }

  for (const card of cards) {
    card.rerollSuggested = shouldSuggestReroll(card, expectedRemainingScore)
  }

  return {
    rarity,
    totalInPool,
    seenCount: seenInPool,
    remainingCount,
    remainingSCount,
    remainingACount,
    sRollChance,
    goodRollChance,
    expectedRemainingScore
  }
}

export function buildAugmentAdvisorResult(
  input: BuildAugmentAdvisorResultInput
): AugmentAdvisorResult {
  const selectedAugmentIds = [...new Set(input.selectedAugmentIds ?? [])]
  const catalogById = input.catalogById ?? {}
  const baselineWinRate = input.details?.summary.performance.winRate ?? null
  const baselinePlacement = input.details?.summary.performance.averagePlacement ?? null
  const augmentMap = new Map<number, ChampionAugment>()

  for (const item of input.details?.sections.augments ?? []) {
    augmentMap.set(item.augmentId, item)
  }

  const offerStage = currentAugmentOfferStage(selectedAugmentIds)

  const cards: AugmentRecommendationCard[] = input.offers.map((offer) => {
    const primaryAugment = augmentMap.get(offer.augmentId)
    const rawAugment = primaryAugment ?? offer.fallbackAugment ?? undefined
    const augment = rawAugment
      ? {
          ...rawAugment,
          performanceScore: resolveAugmentPerformanceScore(rawAugment, offerStage),
          performance: (() => {
            const stageStat = rawAugment.stageStats?.find((item) => item.stage === offerStage)
            if (!stageStat) return rawAugment.performance
            return {
              ...rawAugment.performance,
              ...(stageStat.winRate !== null ? { winRate: stageStat.winRate } : {}),
              ...(stageStat.games !== null ? { games: stageStat.games } : {})
            }
          })()
        }
      : undefined
    const cardSource = primaryAugment ? input.source : (offer.fallbackSource ?? input.source)
    const cardBaselineWinRate = primaryAugment
      ? baselineWinRate
      : (offer.fallbackBaselineWinRate ?? baselineWinRate)
    const cardBaselinePlacement = primaryAugment
      ? baselinePlacement
      : (offer.fallbackBaselinePlacement ?? baselinePlacement)
    const isGlobalFallback = !primaryAugment && Boolean(offer.isGlobalFallback)
    const entry = catalogById[offer.augmentId]
    const tags = extractSynergyTags(entry)
    const pair = offer.pairSynergy ?? null
    // Prefer measured pair synergy; fall back to the keyword heuristic only without real data.
    const synergy = pair
      ? { bonus: pair.bonus, matches: [] as AugmentSynergyMatch[] }
      : computeSynergy(
          tags,
          selectedAugmentIds.filter((id) => id !== offer.augmentId),
          catalogById
        )
    const extras = {
      ...(pair ? { pairLinks: pair.links, ownedPairEffect: pair.ownedEffect } : {}),
      ...(offer.recommendedItemIds?.length
        ? {
            recommendedItemIds: offer.recommendedItemIds,
            recommendedItemSource: offer.recommendedItemSource ?? null
          }
        : {})
    }

    if (!augment) {
      return {
        slotIndex: offer.slotIndex,
        augmentId: offer.augmentId,
        matchedName: offer.matchedName ?? entry?.names[0] ?? null,
        matchConfidence: offer.matchConfidence ?? null,
        anchorX: offer.anchorX ?? null,
        score: null,
        grade: null,
        recommended: false,
        trap: false,
        lowSample: false,
        isGlobalFallback: false,
        winRate: null,
        winRateDelta: null,
        averagePlacement: null,
        placementDelta: null,
        firstPlaceRate: null,
        pickRate: null,
        games: null,
        sourceTier: null,
        sourceRank: null,
        source: null,
        synergyBonus: synergy.bonus,
        synergyMatches: synergy.matches,
        tags,
        rerollUpgradeChance: null,
        ...extras
      }
    }

    const base =
      input.mode === 'arena'
        ? computeArenaBaseScore(augment, cardBaselinePlacement, cardBaselineWinRate)
        : {
            ...computeMayhemBaseScore(augment, cardBaselineWinRate),
            placementDelta: null
          }

    // A measured conflict (negative pair bonus) still applies to trap cards; positive bonuses do not.
    const appliedBonus = base.trap ? Math.min(0, synergy.bonus) : synergy.bonus
    const finalScore =
      base.score !== null ? Number(clamp(base.score + appliedBonus, 5, 99).toFixed(1)) : null

    return {
      slotIndex: offer.slotIndex,
      augmentId: offer.augmentId,
      matchedName: offer.matchedName ?? entry?.names[0] ?? null,
      matchConfidence: offer.matchConfidence ?? null,
      anchorX: offer.anchorX ?? null,
      score: finalScore,
      grade: finalScore !== null ? scoreToAugmentGrade(finalScore) : null,
      recommended: false,
      trap: base.trap,
      lowSample: base.lowSample,
      isGlobalFallback,
      winRate: augment.performance.winRate,
      winRateDelta: base.winRateDelta,
      averagePlacement: augment.performance.averagePlacement,
      placementDelta: base.placementDelta,
      firstPlaceRate: augment.performance.firstPlaceRate,
      pickRate: augment.performance.pickRate,
      games: augment.performance.games,
      sourceTier: augment.tier,
      sourceRank: augment.rank,
      source: cardSource,
      synergyBonus: appliedBonus,
      synergyMatches: base.trap ? [] : synergy.matches,
      tags,
      rerollUpgradeChance: null,
      ...extras
    }
  })

  // Primary recommendation: highest HexScore/score among non-traps, preferring non-low-sample
  // so a tiny-sample spike cannot lead over a high-sample Hexdata pick (site table rules).
  let bestCard: AugmentRecommendationCard | null = null
  for (const card of cards) {
    if (card.score === null || card.trap) continue
    if (!bestCard) {
      bestCard = card
      continue
    }
    if (card.lowSample !== bestCard.lowSample) {
      if (!card.lowSample) bestCard = card
      continue
    }
    if (card.score > bestCard.score!) {
      bestCard = card
    }
  }
  if (bestCard && bestCard.score! >= 50) {
    bestCard.recommended = true
  }

  const seenAugmentIds = [
    ...new Set([
      ...(input.seenAugmentIds ?? []),
      ...selectedAugmentIds,
      ...input.offers.map((offer) => offer.augmentId)
    ])
  ]

  const poolStats = computePoolAndUpgradeChances({
    mode: input.mode,
    offers: input.offers,
    cards,
    selectedAugmentIds,
    seenAugmentIds,
    details: input.details,
    overviewAugments: input.overviewAugments,
    catalogById
  })

  return {
    mode: input.mode,
    championId: input.championId,
    baselineWinRate,
    baselinePlacement,
    source: input.source,
    detectionSource: input.detectionSource,
    selectedAugmentIds,
    seenAugmentIds,
    poolStats,
    offers: cards,
    rerollAdvice: decideRerollAdvice(cards),
    captureBand: input.captureBand ?? null,
    updatedAt: input.now ?? Date.now()
  }
}
