<template>
  <NConfigProvider
    :theme-overrides="themeOverrides"
    :theme="naiveUiTheme"
    :locale="naiveUiLocale.locale"
    :date-locale="naiveUiLocale.dateLocale"
    abstract
    inline-theme-disabled
  >
    <NMessageProvider placement="bottom">
      <NNotificationProvider>
        <NDialogProvider>
          <AkariResourceProvider :value="akariResourceProvider">
            <App />
          </AkariResourceProvider>
        </NDialogProvider>
      </NNotificationProvider>
    </NMessageProvider>
  </NConfigProvider>
</template>

<script setup lang="ts">
import { useColorThemeAttr } from '@renderer-shared/composables/useColorThemeAttr'
import {
  AkariResourceProvider,
  createAkariResourceProvider
} from '@renderer-shared/providers/akari-resource'
import { useAppCommonStore } from '@renderer-shared/shards/app-common/store'
import {
  getNaiveUiLocale,
  getNaiveUiTheme,
  getNaiveUiThemeOverrides
} from '@renderer-shared/theme/naive-ui'
import { NConfigProvider, NDialogProvider, NMessageProvider, NNotificationProvider } from 'naive-ui'
import { computed } from 'vue'

import App from './App.vue'

const appCommonStore = useAppCommonStore()
const akariResourceProvider = createAkariResourceProvider()

const themeOverrides = computed(() => getNaiveUiThemeOverrides(appCommonStore.themeId))
const naiveUiLocale = computed(() => getNaiveUiLocale(appCommonStore.settings.locale))
const naiveUiTheme = computed(() => getNaiveUiTheme(appCommonStore.colorTheme))

useColorThemeAttr(
  () => appCommonStore.colorTheme,
  () => appCommonStore.themeId
)
</script>
