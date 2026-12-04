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
      <span v-else-if="offers.source" class="text-[11px] text-black/60 dark:text-white/60">
        {{ t(`opgg.filters.sources.${offers.source}`) }}
      </span>
    </div>
    <div class="mb-1 text-[11px] text-black/60 dark:text-white/60">
      {{
        offers.mode === 'offered'
          ? t('opgg.mayhemAugmentOffers.offered')
          : t('opgg.mayhemAugmentOffers.recommendations')
      }}
    </div>
    <div
      v-if="offers.baselineWinRate !== null"
      class="mb-1 text-[11px] text-black/60 dark:text-white/60"
    >
      {{
        t('opgg.mayhemAugmentOffers.baseline', {
          rate: formatMayhemRatio(offers.baselineWinRate)
        })
      }}
    </div>
    <div class="flex flex-col gap-1">
      <div
        v-for="offer in offers.offers"
        :key="offer.augmentId"
        class="flex min-w-0 items-center gap-2 rounded px-1 py-0.5"
        :class="offer.offered ? 'bg-amber-500/15' : ''"
      >
        <AugmentDisplay :augment-id="offer.augmentId" :size="28" />
        <div class="min-w-0 flex-1">
          <div class="truncate text-xs">
            {{ resources.augments.name(offer.augmentId) }}
            <span v-if="rarityLabel(offer.rarityTier)" class="text-black/50 dark:text-white/50">
              {{ rarityLabel(offer.rarityTier) }}
            </span>
          </div>
          <div class="text-[11px] text-black/60 dark:text-white/60">
            <span v-if="offer.pickRate !== null">
              {{
                t('opgg.mayhemAugmentOffers.pickRate', {
                  rate: formatMayhemRatio(offer.pickRate)
                })
              }}
            </span>
            <span v-if="offer.pickRate !== null && offer.games !== null"> · </span>
            <span v-if="offer.games !== null">
              {{ t('opgg.mayhemAugmentOffers.games', { count: offer.games }) }}
            </span>
          </div>
        </div>
        <div class="text-xs font-bold">
          {{
            offer.winRate === null
              ? t('opgg.mayhemAugmentOffers.noWinRate')
              : t('opgg.mayhemAugmentOffers.winRate', { rate: formatMayhemRatio(offer.winRate) })
          }}
        </div>
        <div
          v-if="offer.offered && offers.mode === 'recommendations'"
          class="rounded bg-amber-600 px-1 py-0.5 text-[11px] font-bold text-white"
        >
          {{ t('opgg.mayhemAugmentOffers.onTheCards') }}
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
import { useChampionDataStore } from '@secondary-window/shards/champion-data/store'
import { formatMayhemRatio } from '@shared/data-adapter/champion-data'
import { useTranslation } from 'i18next-vue'
import { computed } from 'vue'

const { t } = useTranslation()
const resources = useAkariResourceProvider()
const championDataStore = useChampionDataStore()

const offers = computed(() => {
  const value = championDataStore.mayhemAugmentOffers
  return value && value.offers.length > 0 ? value : null
})

const rarityLabel = (tier: number | null) => {
  if (tier === 1) return t('opgg.mayhemAugmentOffers.rarity.silver')
  if (tier === 2) return t('opgg.mayhemAugmentOffers.rarity.gold')
  if (tier === 3) return t('opgg.mayhemAugmentOffers.rarity.prismatic')
  return ''
}
</script>
