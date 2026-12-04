<template>
  <div>
    <!-- buttons + tabs -->
    <div class="mb-1 flex items-center gap-1">
      <a :href="sourceHomeUrl" :title="sourceHomeTitle" target="_blank">
        <NButton secondary class="size-8!">
          <template #icon>
            <NIcon><OpenOutline /></NIcon>
          </template>
        </NButton>
      </a>

      <!-- refresh -->
      <NButton
        secondary
        class="size-8!"
        :title="t('opgg.filters.refresh')"
        :loading="isLoading"
        @click="() => refresh()"
      >
        <template #icon>
          <NIcon><RefreshSharp /></NIcon>
        </template>
      </NButton>

      <NTabs class="tabs" :value="currentTab" type="segment" size="small" @update:value="setTab">
        <NTab name="champions" :tab="t('opgg.filters.champions')" />
        <NTab :title="t('opgg.filters.champion')" name="champion" :disabled="!championId">
          <div v-if="championId" class="flex items-center gap-2">
            <ChampionIcon round class="size-5" :champion-id="championId" />
            <span>{{ resources.champions.name(championId) }}</span>
          </div>
          <div v-else>{{ t('opgg.filters.empty') }}</div>
        </NTab>
      </NTabs>
    </div>

    <!-- filters -->
    <div class="flex gap-1">
      <NSelect
        size="small"
        :placeholder="t('opgg.filters.mode')"
        :options="modeOptions"
        :value="mode"
        @update:value="changeMode"
        :render-label="renderLabel"
        class="w-0! flex-1"
        :consistent-menu-width="false"
        :disabled="isLoading"
      />
      <NSelect
        v-if="supportsFilter('region')"
        size="small"
        :placeholder="t('opgg.filters.region')"
        :options="regionOptions"
        :value="region"
        @update:value="changeRegion"
        :render-label="renderLabel"
        class="w-0! flex-1"
        :consistent-menu-width="false"
        :disabled="isLoading"
      />
      <NSelect
        v-if="supportsFilter('tier')"
        size="small"
        :placeholder="t('opgg.filters.rankTier')"
        :options="tierOptions"
        :value="filterTier"
        @update:value="changeTier"
        :render-label="renderLabel"
        class="w-0! flex-1"
        :consistent-menu-width="false"
        :disabled="isLoading"
      />
      <NSelect
        v-if="supportsFilter('position')"
        size="small"
        :placeholder="t('opgg.filters.position')"
        :options="positionOptions"
        :value="position"
        @update:value="changePosition"
        class="w-18!"
        :render-label="renderLabel"
        :consistent-menu-width="false"
        :disabled="isLoading"
      />
      <NSelect
        v-if="supportsFilter('patch')"
        size="small"
        :placeholder="t('opgg.filters.version')"
        :value="version"
        :options="versionOptions"
        @update:value="changeVersion"
        :render-label="renderLabel"
        class="w-18!"
        :consistent-menu-width="false"
        :disabled="isLoading || versions.length === 0"
      />
    </div>

  </div>
</template>

<script setup lang="tsx">
import {
  championDataSourceHome,
  useModeOptions,
  usePositionOptions,
  useRegionOptions,
  useTierOptions
} from './utils/options'
import ChampionIcon from '@renderer-shared/components/widgets/ChampionIcon.vue'
import { useAkariResourceProvider } from '@renderer-shared/providers/akari-resource'
import {
  type ChampionDataFilter,
  type ChampionDataMode,
  getChampionDataCapability
} from '@shared/data-adapter/champion-data'
import { OpenOutline, RefreshSharp } from '@vicons/ionicons5'
import { useTranslation } from 'i18next-vue'
import { NButton, NIcon, NSelect, NTab, NTabs, SelectRenderLabel } from 'naive-ui'
import { computed } from 'vue'

import { useOpgg } from './context'

const { t } = useTranslation()
const resources = useAkariResourceProvider()

const {
  currentTab,
  mode,
  versions,
  version,
  filterTier,
  position,
  region,
  isLoading,
  championId,
  preferredSource,
  changeMode,
  changePosition,
  changeRegion,
  changeTier,
  changeVersion,
  refresh,
  setTab
} = useOpgg()

const { modeOptions } = useModeOptions(preferredSource)
const { regionOptions } = useRegionOptions()
const { tierOptions } = useTierOptions(preferredSource, mode)
const { positionOptions } = usePositionOptions()

const versionOptions = computed(() =>
  versions.value.map((version) => ({ label: version, value: version }))
)

const capability = computed(() =>
  getChampionDataCapability(preferredSource.value, mode.value as ChampionDataMode)
)

const supportsFilter = (filter: ChampionDataFilter) =>
  capability.value?.filters.includes(filter) ?? false

const sourceHomeUrl = computed(() => championDataSourceHome(preferredSource.value))

const sourceHomeTitle = computed(() =>
  t('opgg.filters.openSource', {
    source: t(`opgg.filters.sources.${preferredSource.value}`)
  })
)

const renderLabel: SelectRenderLabel = (option) => {
  return <span class="text-xs">{option.label as string}</span>
}
</script>
