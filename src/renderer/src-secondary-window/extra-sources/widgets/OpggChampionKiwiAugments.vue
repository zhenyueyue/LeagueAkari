<template>
  <SettingsSection v-if="augments.length" section-id="augments" class="@container">
    <template #header>
      <div class="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
        <span class="settings-section-title row-start-2 whitespace-nowrap">
          {{ t('opgg.champion.augments') }}
        </span>
        <NRadioGroup
          v-model:value="augmentTab"
          size="small"
          class="col-start-2 row-start-1 max-w-full justify-self-end"
        >
          <NFlex :size="12" class="justify-end">
            <AugmentRarityRadio
              v-for="group of augments"
              :key="group.rarity"
              :rarity="group.rarity"
            >
              {{ group.rarityName }}
            </AugmentRarityRadio>
          </NFlex>
        </NRadioGroup>

        <div
          class="col-start-2 row-start-2 flex flex-wrap items-center justify-end gap-x-3 gap-y-2"
        >
          <NCheckbox size="small" v-model:checked="showAdvancedStats">
            {{ t('opgg.champion.showAdvancedStats') }}
          </NCheckbox>
          <NSelect
            v-model:value="augmentSort"
            size="tiny"
            :options="augmentSortOptions"
            class="w-36! max-w-full"
            :consistent-menu-width="false"
            :render-label="renderLabel"
          />
          <ExpandButton v-if="selectedAugments.length > 16" v-model:expanded="isAugmentsExpanded" />
        </div>
      </div>
    </template>

    <div class="p-3">
      <div
        class="grid gap-x-6"
        :class="{
          'grid-cols-1 @min-[600px]:grid-cols-2': showAdvancedStats,
          'grid-cols-2': !showAdvancedStats
        }"
      >
        <RecommendationRow
          v-for="(a, i) of selectedAugments.slice(0, isAugmentsExpanded ? Infinity : 16)"
          :key="a.id"
          :rank="i + 1"
        >
          <div class="flex min-w-0 items-center gap-1">
            <div
              v-if="a.tier !== null"
              class="mr-1 flex size-4 shrink-0 items-center justify-center rounded text-[11px]"
              :class="TIER_COLOR[a.tier]"
            >
              {{ TIER_NAME[a.tier] }}
            </div>
            <AugmentLabel :augment-id="a.id" :rarity="a.rarity" />
          </div>

          <template v-if="showAdvancedStats" #metrics>
            <div
              class="flex min-w-0 flex-nowrap items-center gap-x-1 overflow-x-auto [font-variant-numeric:tabular-nums]"
            >
              <div
                v-if="a.recommendationLabel"
                class="flex h-4 shrink-0 items-center justify-center rounded bg-black/10 px-1 text-[11px] text-black dark:bg-white/10 dark:text-white"
              >
                {{ a.recommendationLabel }}
              </div>
              <div
                v-if="a.rank"
                class="flex h-4 shrink-0 items-center justify-center rounded bg-black/10 px-1 text-[11px] text-black dark:bg-white/10 dark:text-white"
              >
                {{ t('opgg.champion.augmentRank', { rank: a.rank }) }}
              </div>
              <div
                v-if="a.hexScore != null"
                class="flex h-4 shrink-0 items-center justify-center rounded bg-black/10 px-1 text-[11px] text-black dark:bg-white/10 dark:text-white"
              >
                {{ t('opgg.champion.augmentHexScore') }}
                <span class="ml-1 font-bold">{{ formatScore(a.hexScore) }}</span>
              </div>
              <div
                v-if="a.winRate != null"
                class="flex h-4 shrink-0 items-center justify-center rounded bg-black/10 px-1 text-[11px] text-black dark:bg-white/10 dark:text-white"
              >
                {{ t('opgg.champion.augmentWinRate') }}
                <span class="ml-1 font-bold">{{ formatPercent(a.winRate) }}</span>
              </div>
              <div
                v-if="a.deltaWinRate != null"
                class="flex h-4 shrink-0 items-center justify-center rounded bg-black/10 px-1 text-[11px] text-black dark:bg-white/10 dark:text-white"
              >
                {{ t('opgg.champion.augmentDelta') }}
                <span class="ml-1 font-bold">{{ formatDelta(a.deltaWinRate) }}</span>
              </div>
              <div
                v-if="a.popular != null && Number.isFinite(a.popular) && a.popular > 0"
                class="flex h-4 shrink-0 items-center justify-center rounded bg-black/10 px-1 text-[11px] text-black dark:bg-white/10 dark:text-white"
              >
                {{ t('opgg.champion.augmentPopular') }}
                <span class="ml-1 font-bold">{{ formatPopular(a.popular) }}</span>
              </div>
            </div>
          </template>
        </RecommendationRow>
      </div>
    </div>
  </SettingsSection>
</template>

<script setup lang="tsx">
import SettingsSection from '@renderer-shared/components/settings-navigation/SettingsSection.vue'
import AugmentLabel from '@secondary-window/components/champion-statistics/AugmentLabel.vue'
import AugmentRarityRadio from '@secondary-window/components/champion-statistics/AugmentRarityRadio.vue'
import ExpandButton from '@secondary-window/components/champion-statistics/ExpandButton.vue'
import RecommendationRow from '@secondary-window/components/champion-statistics/RecommendationRow.vue'
import {
  type AugmentRarity,
  useAkariResourceProvider
} from '@renderer-shared/providers/akari-resource'
import { compareHexdataAugmentRows } from '@shared/data-adapter/champion-data'
import { OpggAramMayhemChampionAugmentItem } from '@shared/types/opgg-legacy'
import { ArrowSort16Filled } from '@vicons/fluent'
import { useTranslation } from 'i18next-vue'
import { NCheckbox, NFlex, NIcon, NRadioGroup, NSelect, SelectOption } from 'naive-ui'
import { computed, ref, watch, watchEffect } from 'vue'

import { useOpgg } from '../context'

const { champion, kiwiAugments } = useOpgg()
const { t } = useTranslation()
const resources = useAkariResourceProvider()

const enum AugmentTab {
  All = 'all',
  kSilver = 'kSilver',
  kGold = 'kGold',
  kPrismatic = 'kPrismatic'
}

const augmentTab = ref<'all' | 'kSilver' | 'kGold' | 'kPrismatic' | undefined>(undefined)
const augmentSort = ref<AugmentSort>('default')

const TIER_NAME = {
  0: 'S',
  1: 'A',
  2: 'B',
  3: 'C',
  4: 'D',
  5: 'E',
  6: 'F'
}

const TIER_COLOR = {
  0: 'bg-violet-500 text-white dark:bg-violet-500 dark:text-white',
  1: 'bg-blue-500 text-white dark:bg-blue-500 dark:text-white',
  2: 'bg-emerald-500 text-white dark:bg-emerald-500 dark:text-white',
  3: 'bg-yellow-600 text-white dark:bg-yellow-600 dark:text-white',
  4: 'bg-gray-500 text-white dark:bg-gray-500 dark:text-white',
  5: 'bg-gray-500 text-white dark:bg-gray-500 dark:text-white',
  6: 'bg-gray-500 text-white dark:bg-gray-500 dark:text-white'
}

type AugmentSort = 'default' | 'performance' | 'popular'
type KiwiAugmentWithRarity = OpggAramMayhemChampionAugmentItem & {
  rarity: AugmentRarity | null
}

const augmentSortOptions = computed(() => [
  { label: t('opgg.champion.augmentSort.default'), value: 'default' },
  { label: t('opgg.champion.augmentSort.performance'), value: 'performance' },
  { label: t('opgg.champion.augmentSort.popular'), value: 'popular' }
])

const renderLabel = (option: SelectOption) => {
  return (
    <div class="flex items-center">
      <NIcon>
        <ArrowSort16Filled />
      </NIcon>
      <span class="ml-1">{option.label as string}</span>
    </div>
  )
}

const sortAugments = (items: KiwiAugmentWithRarity[]) => {
  if (augmentSort.value === 'performance') {
    return items.toSorted((a, b) => {
      if (a.popular === 0 && b.popular !== 0) {
        return 1
      }

      if (a.popular !== 0 && b.popular === 0) {
        return -1
      }

      return b.performance - a.performance
    })
  }

  if (augmentSort.value === 'popular') {
    return items.toSorted((a, b) => b.popular - a.popular)
  }

  // Default: match Hexdata hero 强化符文 table (HexScore desc, 低样本 demoted).
  // Sources without HexScore keep the previous tier ordering.
  if (items.some((item) => item.hexScore != null)) {
    return items.toSorted((a, b) =>
      compareHexdataAugmentRows(
        {
          hexScore: a.hexScore ?? a.performance,
          winRate: a.winRate,
          games: a.games
        },
        {
          hexScore: b.hexScore ?? b.performance,
          winRate: b.winRate,
          games: b.games
        }
      )
    )
  }

  return items.toSorted((a, b) => (a.tier ?? Infinity) - (b.tier ?? Infinity))
}

const isAugmentsExpanded = ref(false)
const showAdvancedStats = ref(false)

const augments = computed(() => {
  if (!kiwiAugments.value) {
    return []
  }

  const mappedByRarity = kiwiAugments.value.data.map((item) => {
    return {
      ...item,
      rarity: resources.augments.display(item.id)?.rarity ?? null
    }
  })

  const sortedAugments = sortAugments(mappedByRarity)

  const kSilver = sortAugments(mappedByRarity.filter((item) => item.rarity === 'kSilver'))
  const kGold = sortAugments(mappedByRarity.filter((item) => item.rarity === 'kGold'))
  const kPrismatic = sortAugments(mappedByRarity.filter((item) => item.rarity === 'kPrismatic'))

  const groups: {
    rarity: 'all' | 'kSilver' | 'kGold' | 'kPrismatic'
    rarityName: string
    augments: KiwiAugmentWithRarity[]
  }[] = []

  if (sortedAugments.length) {
    groups.push({
      rarity: AugmentTab.All,
      rarityName: t('opgg.champion.augmentAll'),
      augments: sortedAugments
    })
  }

  if (kSilver.length) {
    groups.push({
      rarity: AugmentTab.kSilver,
      rarityName: t('opgg.champion.augmentSilver'),
      augments: kSilver
    })
  }

  if (kGold.length) {
    groups.push({
      rarity: AugmentTab.kGold,
      rarityName: t('opgg.champion.augmentGold'),
      augments: kGold
    })
  }

  if (kPrismatic.length) {
    groups.push({
      rarity: AugmentTab.kPrismatic,
      rarityName: t('opgg.champion.augmentPrism'),
      augments: kPrismatic
    })
  }

  return groups
})

const selectedAugments = computed(() => {
  const group = augments.value.find((group) => group.rarity === augmentTab.value)
  return group?.augments ?? []
})

watch(
  () => augments.value.map((group) => group.rarity),
  (tabs) => {
    if (!tabs.length) {
      augmentTab.value = undefined
      return
    }

    const activeTab = augmentTab.value
    if (!activeTab || !tabs.includes(activeTab)) {
      augmentTab.value = tabs[0]
    }
  },
  { immediate: true }
)

watchEffect(() => {
  if (!champion.value) {
    isAugmentsExpanded.value = false
  }
})

function formatScore(value: number) {
  return Number.isFinite(value) ? (Math.round(value * 10) / 10).toString() : '-'
}
function formatPercent(value: number) {
  return `${(value * 100).toFixed(1)}%`
}
function formatDelta(value: number) {
  const pct = value * 100
  const sign = pct > 0 ? '+' : ''
  return `${sign}${pct.toFixed(1)}%`
}
function formatPopular(value: number) {
  // Avoid binary-float junk like 18.121399999999998 from pickRate * 100.
  return Number.isFinite(value) ? (Math.round(value * 10) / 10).toFixed(1) : '-'
}

</script>
