import type { ChampionDataSourceId } from '../champion-data/types'

export type AugmentAdvisorMode = 'aram_mayhem' | 'arena'

export type AugmentGrade = 'S' | 'A' | 'B' | 'C' | 'D'

export type AugmentDetectionSource = 'api' | 'ocr' | 'manual' | 'preview'

export type AugmentRerollAdvice = 'keep' | 'consider' | 'recommended'

export type AugmentRarity = 'kBronze' | 'kSilver' | 'kGold' | 'kPrismatic' | 'kEventChoice'

export interface AugmentPoolStats {
  rarity: AugmentRarity | string
  totalInPool: number
  seenCount: number
  remainingCount: number
  remainingSCount: number
  remainingACount: number
  /** Probability (0..1) that a single reroll hits an S-grade augment from the remaining pool. */
  sRollChance: number
  /** Probability (0..1) that a single reroll hits an S or A grade augment from the remaining pool. */
  goodRollChance: number
  /** Mean score of all remaining augments in the same rarity pool. */
  expectedRemainingScore: number | null
}

export type AugmentSynergyTag =
  | 'crit'
  | 'attack_speed'
  | 'on_hit'
  | 'ability_haste'
  | 'ap_burst'
  | 'burn_dot'
  | 'shield_heal'
  | 'tank_hp'
  | 'mobility'
  | 'summon'
  | 'execute'

export interface AugmentCatalogEntry {
  id: number
  names: string[]
  description?: string | null
  rarity?: string | null
}

export interface AugmentSynergyMatch {
  withAugmentId: number
  tag: AugmentSynergyTag
  bonus: number
}

export interface AugmentScreenBand {
  /** Physical screen pixels of the captured horizontal augment band. */
  x: number
  y: number
  width: number
  height: number
}

export interface AugmentRecommendationCard {
  slotIndex: number
  augmentId: number
  matchedName: string | null
  matchConfidence: number | null
  /** Normalized horizontal center within captureBand (0..1) for per-card overlay alignment. */
  anchorX: number | null
  score: number | null
  grade: AugmentGrade | null
  recommended: boolean
  trap: boolean
  lowSample: boolean
  /** True when hero-specific stats were unavailable and mode-wide augment overview stats were used. */
  isGlobalFallback?: boolean
  winRate: number | null
  winRateDelta: number | null
  averagePlacement: number | null
  placementDelta: number | null
  firstPlaceRate: number | null
  pickRate: number | null
  games: number | null
  sourceTier: number | null
  sourceRank: number | null
  source: ChampionDataSourceId | null
  synergyBonus: number
  synergyMatches: AugmentSynergyMatch[]
  tags: AugmentSynergyTag[]
  /** Probability (0..1) that rerolling this specific slot produces a strictly stronger augment. */
  rerollUpgradeChance: number | null
}

export interface AugmentAdvisorResult {
  mode: AugmentAdvisorMode
  championId: number | null
  baselineWinRate: number | null
  baselinePlacement: number | null
  source: ChampionDataSourceId | null
  detectionSource: AugmentDetectionSource
  selectedAugmentIds: number[]
  seenAugmentIds: number[]
  poolStats: AugmentPoolStats | null
  offers: AugmentRecommendationCard[]
  rerollAdvice: AugmentRerollAdvice
  captureBand: AugmentScreenBand | null
  updatedAt: number
}

export interface AugmentMatchResult {
  augmentId: number
  matchedName: string
  confidence: number
  anchorX?: number
}

export interface OcrPositionedLine {
  text: string
  /** Normalized horizontal center within the capture band (0..1). */
  centerX: number
  /** Normalized vertical center within the capture band (0..1). */
  centerY: number
}
