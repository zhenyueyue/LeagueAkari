<template>
  <div
    v-if="offers"
    class="mb-2 rounded border border-black/10 bg-white/70 p-2 dark:border-[#37373c] dark:bg-black/30"
  >
    <div class="mb-1 flex items-center justify-between gap-2">
      <div class="text-[13px] font-bold">{{ t('opgg.mayhemAugmentOffers.title') }}</div>
      <a
        v-if="offers.source === 'arammeta'"
        class="cursor-pointer text-[11px] text-black/60 underline dark:text-white/60"
        href="https://arammeta.com/zh-cn/"
        target="_blank"
        rel="noreferrer"
      >
        {{ t('opgg.mayhemAugmentOffers.attribution') }}
      </a>
    </div>
    <div
      v-if="offers.baselineWinRate !== null"
      class="mb-1 text-[11px] text-black/60 dark:text-white/60"
    >
      {{
        t('opgg.mayhemAugmentOffers.baseline', {
          rate: formatRate(offers.baselineWinRate)
        })
      }}
    </div>
    <div class="flex flex-col gap-1">
      <div
        v-for="offer in offers.offers"
        :key="offer.augmentId"
        class="flex min-w-0 items-center gap-2"
      >
        <AugmentDisplay :augment-id="offer.augmentId" :size="28" />
        <div class="min-w-0 flex-1">
          <div class="truncate text-xs">{{ resources.augments.name(offer.augmentId) }}</div>
          <div v-if="offer.games !== null" class="text-[11px] text-black/60 dark:text-white/60">
            {{ t('opgg.mayhemAugmentOffers.games', { count: offer.games }) }}
          </div>
        </div>
        <div class="text-xs font-bold">
          {{
            offer.winRate === null
              ? t('opgg.mayhemAugmentOffers.noWinRate')
              : t('opgg.mayhemAugmentOffers.winRate', { rate: formatRate(offer.winRate) })
          }}
        </div>
        <div
          v-if="offer.trap"
          class="rounded bg-red-600 px-1 py-0.5 text-[11px] font-bold text-white"
        >
          {{ t('opgg.mayhemAugmentOffers.trap') }}
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import AugmentDisplay from '@renderer-shared/components/widgets/AugmentDisplay.vue'
import { useAkariResourceProvider } from '@renderer-shared/providers/akari-resource'
import { useChampionDataStore } from '@renderer-shared/shards/champion-data/store'
import { useTranslation } from 'i18next-vue'
import { computed } from 'vue'

const { t } = useTranslation()
const resources = useAkariResourceProvider()
const championDataStore = useChampionDataStore()

const offers = computed(() => {
  const value = championDataStore.mayhemAugmentOffers
  return value && value.offers.length > 0 ? value : null
})

const formatRate = (value: number) => `${(value * 100).toFixed(1)}%`
</script>
