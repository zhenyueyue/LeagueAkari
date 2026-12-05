<template>
  <div
    v-if="visible"
    class="mb-2 rounded border border-black/10 bg-white/70 p-2 dark:border-[#37373c] dark:bg-black/30"
  >
    <div class="mb-1 flex items-center justify-between gap-2">
      <div class="text-[13px] font-bold">{{ t('opgg.mayhemAugmentOffers.title') }}</div>
    </div>
    <div class="mb-1 text-[11px] text-black/60 dark:text-white/60">
      {{ t('opgg.mayhemAugmentOffers.picked') }}
    </div>
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <div
        v-for="item in picked"
        :key="item.id"
        class="flex min-w-0 max-w-full items-center gap-1.5 rounded px-1 py-0.5"
      >
        <AugmentDisplay :augment-id="item.id" :rarity="item.rarity" :size="28" />
        <div class="min-w-0 truncate text-xs">
          {{ item.name }}
          <span v-if="item.rarityLabel" class="text-black/50 dark:text-white/50">
            {{ item.rarityLabel }}
          </span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import AugmentDisplay from '@renderer-shared/components/widgets/AugmentDisplay.vue'
import {
  type AugmentRarity,
  useAkariResourceProvider
} from '@renderer-shared/providers/akari-resource'
import { useAugmentAdvisorStore } from '@renderer-shared/shards/augment-advisor/store'
import { useChampionDataStore } from '@secondary-window/shards/champion-data/store'
import { useTranslation } from 'i18next-vue'
import { computed } from 'vue'

const { t } = useTranslation()
const resources = useAkariResourceProvider()
const advisorStore = useAugmentAdvisorStore()
const championDataStore = useChampionDataStore()

const rarityLabel = (rarity: AugmentRarity | null | undefined) => {
  if (rarity === 'kSilver') return t('opgg.mayhemAugmentOffers.rarity.silver')
  if (rarity === 'kGold') return t('opgg.mayhemAugmentOffers.rarity.gold')
  if (rarity === 'kPrismatic') return t('opgg.mayhemAugmentOffers.rarity.prismatic')
  return ''
}

const picked = computed(() =>
  advisorStore.selectedAugmentIds.map((id) => {
    const display = resources.augments.display(id)
    const rarity = display?.rarity ?? null
    return {
      id,
      name: resources.augments.name(id),
      rarity,
      rarityLabel: rarityLabel(rarity)
    }
  })
)

/** Only show when there is at least one pick — empty shell wastes space. */
const visible = computed(
  () => championDataStore.settings.mayhemAugmentHintEnabled && picked.value.length > 0
)
</script>
