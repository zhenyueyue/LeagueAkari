<template>
  <div class="relative flex flex-col px-2 pt-1 pb-2">
    <OpggTabAndFilters class="mb-1" />
    <MayhemAugmentOffers />
    <a
      v-if="effectiveSource === 'arammeta'"
      class="mb-1 inline-flex cursor-pointer text-[11px] text-black/60 underline dark:text-white/60"
      href="https://arammeta.com/zh-cn/"
      target="_blank"
      rel="noreferrer"
    >
      {{ t('opgg.mayhemAugmentOffers.attribution') }}
    </a>
    <p
      v-if="effectiveSource === 'arammeta' && overview?.metadata.cached"
      class="mb-1 text-[11px] text-black/60 dark:text-white/60"
    >
      {{ t('opgg.view.cachedData') }}
    </p>

    <NEmpty
      v-if="isDataUnavailable"
      class="flex min-h-0 flex-1 items-center justify-center"
      :description="
        fallbackReason === 'request-failed'
          ? t('opgg.view.dataRequestFailed')
          : t('opgg.view.dataUnavailable')
      "
    />
    <template v-else>
      <MayhemOverview
        v-if="currentTab === 'champions' && mode === 'aram_mayhem'"
        class="min-h-0 flex-1"
      />
      <KeepAlive v-else>
        <OpggChampionTable v-if="currentTab === 'champions'" class="min-h-0 flex-1" />
        <OpggChampion class="min-h-0 flex-1" v-else-if="currentTab === 'champion'" />
      </KeepAlive>
    </template>

    <SessionChampions />
  </div>
</template>

<script setup lang="ts">
import { useTranslation } from 'i18next-vue'
import { NEmpty } from 'naive-ui'

import MayhemOverview from './MayhemOverview.vue'
import MayhemAugmentOffers from './widgets/MayhemAugmentOffers.vue'
import OpggChampion from './OpggChampion.vue'
import OpggChampionTable from './OpggChampionTable.vue'
import OpggTabAndFilters from './OpggTabAndFilters.vue'
import { useOpgg } from './context'
import SessionChampions from './widgets/SessionChampions.vue'

const { t } = useTranslation()
const { currentTab, mode, isDataUnavailable, effectiveSource, fallbackReason, overview } = useOpgg()
</script>
