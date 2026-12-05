import type { OpggAramChampionDetails } from '@shared/types/opgg'

import type {
  ChampionAbilityBuild,
  ChampionDataDetails,
  ChampionItemBuildSlot,
  ChampionItemBuildSlotName,
  ChampionRecommendationPerformance,
  ChampionSummonerSpellRecommendation
} from './types'

/**
 * OP.GG's ARAM: Mayhem page fills spells / skills / items from ARAM Emerald+ when the
 * Mayhem-specific payload omits them. Extra Mayhem sources reuse the same documented fallback
 * for any section they do not publish themselves — never inventing stats.
 */
export interface MayhemAramFallbackBuild {
  summonerSpells: ChampionSummonerSpellRecommendation[]
  abilityBuilds: ChampionAbilityBuild[]
  itemBuilds: ChampionItemBuildSlot[]
}

function performance(item: {
  play: number
  win: number
  pick_rate: number
}): ChampionRecommendationPerformance {
  return {
    games: item.play,
    wins: item.win,
    winRate: item.play > 0 ? item.win / item.play : null,
    pickRate: item.pick_rate,
    rank: null,
    averagePlacement: null,
    firstPlaceRate: null
  }
}

function itemSlot(
  slot: ChampionItemBuildSlotName,
  options: Array<{ ids: number[]; play: number; win: number; pick_rate: number }>
): ChampionItemBuildSlot | null {
  if (options.length === 0) return null
  return {
    slot,
    options: options.map((option) => ({
      itemIds: [...option.ids],
      performance: performance(option)
    }))
  }
}

export function buildMayhemAramFallback(
  data: OpggAramChampionDetails
): MayhemAramFallbackBuild {
  const itemBuilds = (
    [
      itemSlot('starting', data.starter_items),
      itemSlot('boots', data.boots),
      itemSlot('core', data.core_items),
      itemSlot('last', data.last_items)
    ] as Array<ChampionItemBuildSlot | null>
  ).flatMap((slot) => (slot ? [slot] : []))

  return {
    summonerSpells: data.summoner_spells.map((item) => ({
      spellIds: [...item.ids],
      performance: performance(item)
    })),
    abilityBuilds: data.skill_masteries.flatMap((mastery) => {
      if (mastery.builds.length === 0) {
        return [
          {
            abilityPriority: [...mastery.ids],
            levelOrder: [],
            performance: performance(mastery)
          }
        ]
      }
      return mastery.builds.map((build) => ({
        abilityPriority: [...mastery.ids],
        levelOrder: [...build.order],
        performance: performance(build)
      }))
    }),
    itemBuilds
  }
}

function hasSlot(slots: ChampionItemBuildSlot[] | undefined, slot: ChampionItemBuildSlotName) {
  return slots?.some((item) => item.slot === slot && item.options.length > 0) ?? false
}

/**
 * Fill empty Mayhem sections from OP.GG ARAM Emerald+. Existing source data always wins.
 */
export function mergeMayhemAramFallback(
  details: ChampionDataDetails,
  fallback: MayhemAramFallbackBuild | null | undefined
): ChampionDataDetails {
  if (!fallback) return details

  const sections = { ...details.sections }
  let changed = false

  if (!(sections.summonerSpells && sections.summonerSpells.length) && fallback.summonerSpells.length) {
    sections.summonerSpells = fallback.summonerSpells
    changed = true
  }

  if (!(sections.abilityBuilds && sections.abilityBuilds.length) && fallback.abilityBuilds.length) {
    sections.abilityBuilds = fallback.abilityBuilds
    changed = true
  }

  const existing = sections.itemBuilds ?? []
  const mergedSlots: ChampionItemBuildSlot[] = [...existing]
  for (const slot of fallback.itemBuilds) {
    if (!hasSlot(existing, slot.slot)) {
      mergedSlots.push(slot)
      changed = true
    }
  }
  if (mergedSlots.length) {
    const order: ChampionItemBuildSlotName[] = [
      'starting',
      'boots',
      'prism',
      'core',
      'fourth',
      'fifth',
      'sixth',
      'last'
    ]
    sections.itemBuilds = mergedSlots.sort(
      (left, right) => order.indexOf(left.slot) - order.indexOf(right.slot)
    )
  }

  return changed ? { ...details, sections } : details
}
