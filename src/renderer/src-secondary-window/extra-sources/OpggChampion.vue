<template>
  <div class="relative flex h-full min-h-0 flex-col">
    <!-- spinning... -->
    <NSpin v-if="isLoading" class="absolute inset-0 z-10 dark:bg-black/50">
      <template #description>
        <div class="flex flex-col items-center gap-2">
          <NButton size="tiny" secondary @click="cancel">
            {{ t('opgg.champion.cancel') }}
          </NButton>
        </div>
      </template>
    </NSpin>

    <SettingsSectionProvider :viewport="viewport">
      <ChampionSectionNavigation v-if="champion && !isEmpty && effectiveSource" :source="effectiveSource" />
      <NScrollbar
        v-if="champion && championId"
        ref="scrollbar"
        class="min-h-0 flex-1"
        content-class="flex min-h-full flex-col"
      >
        <ChampionTabFrame :champion-id="championId" :visible="Boolean(champion)" content-class="gap-4">
          <ChampionTabPlaceholder
            v-if="isEmpty"
            :champion-id="championId"
            :description="t('opgg.champion.empty')"
          />

          <ChampionTabHeader
            v-else
            :champion-id="championId"
            :tier="headerTier"
            :position="headerPosition"
          >
            <template v-if="stats">
              <ChampionTabHeaderStat v-if="stats.total_place && stats.play" :label="t('opgg.champion.avgPlace')">
                {{ (stats.total_place / (stats.play || 1)).toFixed(2) }}
              </ChampionTabHeaderStat>
              <ChampionTabHeaderStat v-if="stats.first_place && stats.play" :label="t('opgg.champion.1st')">
                {{ ((stats.first_place / (stats.play || 1)) * 100).toFixed(2) }}%
              </ChampionTabHeaderStat>
              <ChampionTabHeaderStat
                v-if="stats.win_rate"
                :label="t('opgg.champion.winRate')"
                :color="getWinRateColor(stats.win_rate)"
              >
                {{ (stats.win_rate * 100).toFixed(2) }}%
              </ChampionTabHeaderStat>
              <ChampionTabHeaderStat v-if="stats.pick_rate" :label="t('opgg.champion.pickRate')">
                {{ (stats.pick_rate * 100).toFixed(2) }}%
              </ChampionTabHeaderStat>
              <ChampionTabHeaderStat v-if="stats.ban_rate" :label="t('opgg.champion.banRate')">
                {{ (stats.ban_rate * 100).toFixed(2) }}%
              </ChampionTabHeaderStat>
            </template>
          </ChampionTabHeader>

          <!--
            Header stays outside the widget grid so the splash never sits beside
            强化符文 / filters. Mayhem order matches OP.GG / 101; empty widgets hide themselves.
          -->
          <div v-if="!isEmpty" class="relative grid grid-cols-1 gap-x-3 gap-y-4 lg:grid-cols-2">
            <template v-if="mode === 'aram_mayhem'">
              <OpggChampionKiwiAugments />
              <OpggChampionSpells />
              <OpggChampionSkills />
              <OpggChampionImportItemSet />
              <OpggChampionStarterItems />
              <OpggChampionBoots />
              <OpggChampionCoreItems />
              <OpggChampionLastItems />
              <OpggChampionSynergies />
            </template>
            <template v-else>
              <OpggChampionBalance />
              <OpggChampionCounters />
              <OpggChampionKiwiAugments />
              <OpggChampionSpells />
              <OpggChampionRunes />
              <OpggChampionSynergies />
              <OpggChampionAugments />
              <OpggChampionSkills />
              <OpggChampionImportItemSet />
              <OpggChampionStarterItems />
              <OpggChampionBoots />
              <OpggChampionPrismItems />
              <OpggChampionCoreItems />
              <OpggChampionLastItems />
            </template>
          </div>
        </ChampionTabFrame>
      </NScrollbar>
    </SettingsSectionProvider>
  </div>
</template>

<script setup lang="ts">
import { useScrollbarViewport } from '@renderer-shared/composables/useScrollbarViewport'
import { SettingsSectionProvider } from '@renderer-shared/components/settings-navigation/section-scope'
import ChampionSectionNavigation from '@secondary-window/components/champion-tab/ChampionSectionNavigation.vue'
import ChampionTabHeaderStat from '@secondary-window/components/champion-tab/ChampionTabHeaderStat.vue'
import ChampionTabFrame from '@secondary-window/components/champion-tab/ChampionTabFrame.vue'
import ChampionTabHeader from '@secondary-window/components/champion-tab/ChampionTabHeader.vue'
import ChampionTabPlaceholder from '@secondary-window/components/champion-tab/ChampionTabPlaceholder.vue'
import { useWinRateTheme } from '@secondary-window/components/champion-statistics/theme'
import { useTranslation } from 'i18next-vue'
import { NButton, NScrollbar, NSpin } from 'naive-ui'
import { computed } from 'vue'

import { useOpgg } from './context'
import OpggChampionAugments from './widgets/OpggChampionAugments.vue'
import OpggChampionBalance from './widgets/OpggChampionBalance.vue'
import OpggChampionBoots from './widgets/OpggChampionBoots.vue'
import OpggChampionCoreItems from './widgets/OpggChampionCoreItems.vue'
import OpggChampionCounters from './widgets/OpggChampionCounters.vue'
import OpggChampionImportItemSet from './widgets/OpggChampionImportItemSet.vue'
import OpggChampionKiwiAugments from './widgets/OpggChampionKiwiAugments.vue'
import OpggChampionLastItems from './widgets/OpggChampionLastItems.vue'
import OpggChampionPrismItems from './widgets/OpggChampionPrismItems.vue'
import OpggChampionRunes from './widgets/OpggChampionRunes.vue'
import OpggChampionSkills from './widgets/OpggChampionSkills.vue'
import OpggChampionSpells from './widgets/OpggChampionSpells.vue'
import OpggChampionStarterItems from './widgets/OpggChampionStarterItems.vue'
import OpggChampionSynergies from './widgets/OpggChampionSynergies.vue'

const { champion, championId, position, mode, kiwiAugments, cancel, isLoading, effectiveSource } =
  useOpgg()

const { t } = useTranslation()
const { getWinRateColor } = useWinRateTheme()
const viewport = useScrollbarViewport('scrollbar')

const summary = computed(() => {
  if (!champion.value) {
    return null
  }

  return champion.value.data.summary
})

const stats = computed(() => {
  if (!summary.value) {
    return null
  }

  const positionStats = summary.value.positions?.find(
    (p) => p.name.toLowerCase() === position.value?.toLowerCase()
  )?.stats

  if (!positionStats) {
    return summary.value.average_stats
  }

  return positionStats
})

const headerTier = computed(() => {
  const tier = stats.value?.tier_data?.tier ?? stats.value?.tier
  return typeof tier === 'number' ? tier : null
})

const headerPosition = computed(() => {
  if ((mode.value !== 'ranked' && mode.value !== 'flex') || !position.value || position.value === 'none') {
    return null
  }
  return { value: position.value, label: t(`opgg.filters.positions.${position.value}`) }
})

const isEmpty = computed(() => {
  return (
    champion.value &&
    (!kiwiAugments.value || kiwiAugments.value.data.length === 0) &&
    (!champion.value.data.augment_group || champion.value.data.augment_group.length === 0) &&
    (!champion.value.data.synergies || champion.value.data.synergies.length === 0) &&
    (!champion.value.data.runes || champion.value.data.runes.length === 0) &&
    (!champion.value.data.skill_masteries || champion.value.data.skill_masteries.length === 0) &&
    (!champion.value.data.counters || champion.value.data.counters.length === 0) &&
    (!champion.value.data.skills || champion.value.data.skills.length === 0) &&
    (!champion.value.data.starter_items || champion.value.data.starter_items.length === 0) &&
    (!champion.value.data.last_items || champion.value.data.last_items.length === 0) &&
    (!champion.value.data.core_items || champion.value.data.core_items.length === 0) &&
    (!champion.value.data.prism_items || champion.value.data.prism_items.length === 0) &&
    (!champion.value.data.boots || champion.value.data.boots.length === 0) &&
    (!champion.value.data.summoner_spells || champion.value.data.summoner_spells.length === 0)
  )
})
</script>
