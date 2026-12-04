<template>
  <div>
    <!-- Same tab strip as OP.GG / 101: fixed 梯队 tab plus a champion tab with refresh/close. -->
    <TabBar
      class="mb-1 pt-0! pb-1!"
      :items="tabItems"
      v-model:active-id="activeTabId"
      v-model:order="tabOrder"
      :aria-label="t('opgg.tabs.label')"
    >
      <template #icon="{ tab }">
        <Podium v-if="tab.id === 'champions'" class="size-3.5" />
        <ChampionIcon v-else-if="championId" :champion-id="championId" class="size-3.5! rounded" />
      </template>
    </TabBar>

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
import { TabBar, type TabBarItems } from '@renderer-shared/components/tab-bar'
import Close from '@vicons/ionicons5/es/Close'
import Podium from '@vicons/ionicons5/es/PodiumOutline'
import Refresh from '@vicons/ionicons5/es/Refresh'
import { useTranslation } from 'i18next-vue'
import { NSelect, SelectRenderLabel } from 'naive-ui'
import { computed, markRaw } from 'vue'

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

const refreshAction = () => ({
  id: 'refresh',
  icon: markRaw(Refresh),
  label: t('opgg.filters.refresh'),
  loading: isLoading.value,
  onClick: () => {
    void refresh()
  }
})

const tabItems = computed<TabBarItems>(() => ({
  champions: {
    name: t('opgg.filters.champions'),
    fixedPosition: 0,
    closable: false,
    actions: [refreshAction()]
  },
  ...(championId.value
    ? {
        champion: {
          name: resources.champions.name(championId.value),
          actions: [
            refreshAction(),
            {
              id: 'close',
              kind: 'close' as const,
              icon: markRaw(Close),
              label: t('opgg.tabs.close'),
              onClick: () => {
                setTab('champions')
                championId.value = null
              }
            }
          ]
        }
      }
    : {})
}))

const tabOrder = computed({
  get: () => (championId.value ? ['champions', 'champion'] : ['champions']),
  set: () => {}
})

const activeTabId = computed({
  get: () => (currentTab.value === 'champion' && championId.value ? 'champion' : 'champions'),
  set: (id: string) => setTab(id === 'champion' ? 'champion' : 'champions')
})

const renderLabel: SelectRenderLabel = (option) => {
  return <span class="text-xs">{option.label as string}</span>
}
</script>
