<template>
  <div class="flex min-w-0 flex-col gap-0.5">
    <div
      v-if="card.recommendedItemIds?.length"
      class="flex h-4.5 min-w-0 items-center gap-1 overflow-hidden text-[10px] leading-none"
    >
      <span class="shrink-0 font-bold text-amber-200/90">
        {{ t('augmentAdvisor.card.recommendedItems') }}
      </span>
      <ItemDisplay
        v-for="itemId in card.recommendedItemIds"
        :key="itemId"
        :item-id="itemId"
        :size="16"
      />
      <span class="min-w-0 truncate text-slate-300">
        {{ itemNames }}
      </span>
    </div>
    <div
      v-if="card.pairLinks?.length"
      class="flex h-4.5 min-w-0 items-center gap-1 overflow-hidden text-[10px] leading-none whitespace-nowrap"
    >
      <span class="shrink-0 font-bold text-cyan-200/90">{{
        t('augmentAdvisor.card.pairsWith')
      }}</span>
      <span class="min-w-0 truncate">
        <template v-for="(link, index) in card.pairLinks" :key="link.withAugmentId">
          <span v-if="index > 0" class="text-slate-500">、</span>
          <span
            :class="
              link.owned
                ? link.effect >= 0
                  ? 'font-bold text-amber-300'
                  : 'font-bold text-rose-300'
                : 'text-slate-300'
            "
            >{{ link.owned ? '✓' : '' }}{{ augmentName(link.withAugmentId)
            }}<span v-if="link.owned" class="font-mono"> {{ formatEffect(link.effect) }}</span></span
          >
        </template>
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import ItemDisplay from '@renderer-shared/components/widgets/ItemDisplay.vue'
import { useAkariResourceProvider } from '@renderer-shared/providers/akari-resource'
import type { AugmentRecommendationCard } from '@shared/data-adapter/augment-advisor'
import { useTranslation } from 'i18next-vue'
import { computed } from 'vue'

const props = defineProps<{ card: AugmentRecommendationCard }>()

const { t } = useTranslation()
const resources = useAkariResourceProvider()

const augmentName = (id: number) => resources.augments.name(id)

const itemNames = computed(() =>
  (props.card.recommendedItemIds ?? [])
    .map((id) => resources.items.display(id)?.name)
    .filter(Boolean)
    .join('、')
)

const formatEffect = (effect: number) => `${effect >= 0 ? '+' : ''}${(effect * 100).toFixed(1)}%`
</script>
