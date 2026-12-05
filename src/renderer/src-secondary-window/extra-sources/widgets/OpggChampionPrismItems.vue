<template>
  <SettingsSection v-if="champion && champion.data.prism_items && champion.data.prism_items.length" section-id="prism" :title="t('opgg.champion.prismItemText')">
    <template v-if="champion.data.prism_items.length > 4" #headerSuffix>
      <ExpandButton v-model:expanded="isPrismItemsExpanded" />
    </template>
    <div class="p-3">
    
    <div class="grid grid-cols-2 gap-x-3">
      <div
        class="mb-1 flex items-center gap-1 last:mb-0"
        v-for="(s, i) of champion.data.prism_items.slice(0, isPrismItemsExpanded ? Infinity : 4)"
      >
        <div class="min-w-4 text-[10px] text-[#666666] dark:text-[#b2b2b2]">#{{ i + 1 }}</div>
        <template v-for="(ss, i) of s.ids">
          <ItemDisplay :size="24" :item-id="ss" :max-width="300" />
          <NIcon
            v-if="i < s.ids.length - 1"
            class="separator text-[10px] text-[#999999] dark:text-[#909090]"
          >
            <ArrowForwardIosOutlinedIcon />
          </NIcon>
        </template>
        <div class="desc ml-auto flex items-center">
          <div class="pick flex min-w-19 flex-col items-center">
            <span
              v-if="hasVisiblePickRate(s.pick_rate)"
              class="pick-rate text-xs font-bold text-[#1a1a1a] dark:text-[#ebebeb]"
              :title="t('opgg.champion.pickRate')"
              >{{ formatPickRatePercent(s.pick_rate) }}</span
            >
            <span
              class="pick-play text-center text-xs text-[#666666] dark:text-[#bebebe]"
              :title="t('opgg.champion.plays')"
            >
              {{
                t('opgg.champion.times', {
                  times: s.play.toLocaleString()
                })
              }}</span
            >
          </div>
          <div
            v-if="s.play > 0"
            class="win-rate min-w-19 text-center text-xs font-bold text-[#2563eb] dark:text-[#a0c6f8]"
            :title="t('opgg.champion.winRate')"
          >
            {{ ((s.win / s.play) * 100).toFixed(2) }}%
          </div>
        </div>
      </div>
    </div>
  
    </div>
  </SettingsSection>
</template>

<script setup lang="ts">
import SettingsSection from '@renderer-shared/components/settings-navigation/SettingsSection.vue'
import ExpandButton from '@secondary-window/components/champion-statistics/ExpandButton.vue'
import ItemDisplay from '@renderer-shared/components/widgets/ItemDisplay.vue'
import { ArrowForwardIosOutlined as ArrowForwardIosOutlinedIcon } from '@vicons/material'
import { useTranslation } from 'i18next-vue'
import { NIcon } from 'naive-ui'
import { ref, watchEffect } from 'vue'

import { useOpgg } from '../context'
import { formatPickRatePercent, hasVisiblePickRate } from '../utils/pick-stats'

const { champion } = useOpgg()
const { t } = useTranslation()

const isPrismItemsExpanded = ref(false)

watchEffect(() => {
  if (!champion.value) {
    isPrismItemsExpanded.value = false
  }
})
</script>
