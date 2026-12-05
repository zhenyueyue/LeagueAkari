<template>
  <SettingsSection v-if="champion && canAddItemSet" section-id="builds" :title="t('opgg.champion.applyRunesText')">
    <div class="p-3">
    
    <div class="card-content">
      <div class="flex h-10 items-center justify-between">
        <span class="text-[13px]">{{ t('opgg.champion.applyRunes') }}</span>
        <div class="flex min-w-19 justify-center">
          <NButton
            size="tiny"
            type="primary"
            secondary
            @click="writeItemSets(champion, { position, mode, region, tier, source: effectiveSource })"
            :disabled="!lcs.isConnected"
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
import { useLeagueClientStore } from '@renderer-shared/shards/league-client/store'
import { useTranslation } from 'i18next-vue'
import { NButton } from 'naive-ui'
import { computed } from 'vue'

import { useOpgg } from '../context'
import { hasItemsSets, useLoadout } from '../utils/loadout'

const { champion, mode, tier, region, position, effectiveSource } = useOpgg()
const { writeItemSets } = useLoadout()
const { t } = useTranslation()
const lcs = useLeagueClientStore()

const canAddItemSet = computed(() => {
  return champion.value && hasItemsSets(champion.value)
})
</script>
