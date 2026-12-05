<template>
  <SettingsSection v-if="champion && champion.data.summoner_spells && champion.data.summoner_spells.length" section-id="summoner-spells" :title="t('opgg.champion.spells')">
    <template #headerSuffix>
      <ExpandButton v-model:expanded="isSummonerSpellsExpanded" />
    </template>
    <div class="p-3">
    

    <!--  summoner spells -->
    <div
      class="mb-1 flex items-center gap-1 last:mb-0"
      v-for="(s, i) of champion.data.summoner_spells.slice(
        0,
        isSummonerSpellsExpanded ? Infinity : 2
      )"
    >
      <div class="min-w-4 text-[10px] text-[#666666] dark:text-[#b2b2b2]">#{{ i + 1 }}</div>
      <div class="spells flex gap-1">
        <SummonerSpellDisplay :size="28" :spell-id="spell" v-for="spell of s.ids" />
      </div>
      <div class="desc flex flex-1 items-center justify-end">
        <div class="pick flex min-w-19 flex-col items-center">
          <span
            class="pick-rate text-xs font-bold text-[#1a1a1a] dark:text-[#ebebeb]"
            :title="t('opgg.champion.pickRate')"
            >{{ (s.pick_rate * 100).toFixed(2) }}%</span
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
          class="win-rate min-w-19 text-center text-xs font-bold text-[#2563eb] dark:text-[#a0c6f8]"
          :title="t('opgg.champion.winRate')"
        >
          {{ ((s.win / (s.play || 1)) * 100).toFixed(2) }}%
        </div>
        <div class="buttons flex min-w-19 justify-center">
          <NButton
            @click="setSummonerSpells(s.ids, flashPosition)"
            size="tiny"
            type="primary"
            secondary
            :disabled="lcs.gameflow.phase !== 'ChampSelect'"
          >
            {{ t('opgg.champion.apply') }}
          </NButton>
        </div>
      </div>
    </div>
  
    </div>
  </SettingsSection>
</template>

<script setup lang="ts">
import SettingsSection from '@renderer-shared/components/settings-navigation/SettingsSection.vue'
import ExpandButton from '@secondary-window/components/champion-statistics/ExpandButton.vue'
import SummonerSpellDisplay from '@renderer-shared/components/widgets/SummonerSpellDisplay.vue'
import { useLeagueClientStore } from '@renderer-shared/shards/league-client/store'
import { useTranslation } from 'i18next-vue'
import { NButton } from 'naive-ui'
import { ref, watchEffect } from 'vue'

import { useOpgg } from '../context'
import { useLoadout } from '../utils/loadout'

const { champion, flashPosition } = useOpgg()
const { setSummonerSpells } = useLoadout()
const { t } = useTranslation()
const lcs = useLeagueClientStore()

const isSummonerSpellsExpanded = ref(false)

watchEffect(() => {
  if (!champion.value) {
    isSummonerSpellsExpanded.value = false
  }
})
</script>
