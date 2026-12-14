<template>
  <div class="box-border flex min-h-0 w-full flex-col overflow-hidden">
    <div class="flex shrink-0 items-center gap-2 px-3 pt-4 pb-6">
      <NTooltip placement="bottom">
        <template #trigger>
          <NButton
            quaternary
            size="small"
            :aria-label="t('secondaryWindow.backToActivity')"
            @click="router.push('/')"
          >
            <template #icon
              ><NIcon><ArrowBack /></NIcon
            ></template>
          </NButton>
        </template>
        {{ t('secondaryWindow.backToActivity') }}
      </NTooltip>
      <div
        role="heading"
        aria-level="1"
        class="text-la-fg/85 dark:text-la-fg/90 text-xl leading-7 font-bold"
      >
        {{ t('secondaryWindow.settings') }}
      </div>
    </div>
    <NScrollbar class="min-h-0 flex-1" content-class="px-2 pb-4">
      <div class="flex flex-col gap-6">
        <SettingsSection :title="t('opgg.view.settings.sections.window')">
          <SettingsNavigationRow
            target-id="multi-window.secondary.enabled"
            :label="t('settings.multiWindow.secondaryWindow.enabled.label')"
            :description="t('settings.multiWindow.secondaryWindow.enabled.description')"
          >
            <span class="text-la-fg/60 text-[13px] whitespace-nowrap">
              {{
                t(
                  windowStore.settings.enabled
                    ? 'settings.navigation.enabled'
                    : 'settings.navigation.disabled'
                )
              }}
            </span>
          </SettingsNavigationRow>
          <SettingsRow
            :setting-id="AUTO_RUNES_TARGET_ID"
            :label="t('opgg.automation.enabled')"
            :label-description="t('opgg.automation.description')"
          >
            <NSwitch
              :value="automation.enabled"
              :disabled="savingAutomation"
              :aria-label="t('opgg.automation.enabled')"
              size="small"
              @update:value="saveAutomation({ ...automation, enabled: $event })"
            />
          </SettingsRow>
        </SettingsSection>
        <SettingsSection
          v-if="store.visibleSources.length"
          :title="t('opgg.view.settings.sections.sources')"
        >
          <SourceSettings
            :automation="automation"
            :saving-automation="savingAutomation"
            @update:automation="saveAutomation"
          />
        </SettingsSection>
        <SettingsSection :title="t('opgg.view.settings.sections.preferences')">
          <SettingsRow
            :setting-id="FLASH_POSITION_TARGET_ID"
            :label="t('opgg.view.settings.flashPosition.label')"
            align="start"
          >
            <NRadioGroup
              name="champion-data-flash-position"
              role="radiogroup"
              size="small"
              :aria-label="t('opgg.view.settings.flashPosition.label')"
              :value="flashPosition"
              @update:value="setFlashPosition"
            >
              <div class="flex flex-col gap-1">
                <NRadio value="d">{{ t('opgg.view.settings.flashPosition.options.d') }}</NRadio>
                <NRadio value="f">{{ t('opgg.view.settings.flashPosition.options.f') }}</NRadio>
                <NRadio value="auto">{{
                  t('opgg.view.settings.flashPosition.options.auto')
                }}</NRadio>
              </div>
            </NRadioGroup>
          </SettingsRow>
          <SettingsRow
            :label="t('opgg.view.settings.mayhemAugmentHint.label')"
            :label-description="t('opgg.view.settings.mayhemAugmentHint.description')"
          >
            <NSwitch
              size="small"
              :value="mayhemAugmentHintEnabled"
              @update:value="setMayhemAugmentHintEnabled"
            />
          </SettingsRow>
          <SettingsRow
            :label="t('opgg.view.settings.hexdataCookie.label')"
            :label-description="t('opgg.view.settings.hexdataCookie.description')"
            align="start"
          >
            <div class="flex w-full max-w-md flex-col gap-2">
              <NInput
                type="password"
                show-password-on="click"
                size="small"
                :value="hexdataCookieDraft"
                :placeholder="t('opgg.view.settings.hexdataCookie.placeholder')"
                :disabled="savingHexdataCookie"
                @update:value="hexdataCookieDraft = $event"
              />
              <div class="flex gap-2">
                <NButton
                  size="tiny"
                  type="primary"
                  :loading="savingHexdataCookie"
                  :disabled="hexdataCookieDraft === hexdataSessionCookie"
                  @click="saveHexdataCookie"
                >
                  {{ t('opgg.view.settings.hexdataCookie.save') }}
                </NButton>
                <NButton
                  size="tiny"
                  :disabled="savingHexdataCookie || (!hexdataSessionCookie && !hexdataCookieDraft)"
                  @click="clearHexdataCookie"
                >
                  {{ t('opgg.view.settings.hexdataCookie.clear') }}
                </NButton>
              </div>
            </div>
          </SettingsRow>
        </SettingsSection>
      </div>
    </NScrollbar>
  </div>
</template>

<script setup lang="ts">
import {
  AUTO_RUNES_TARGET_ID,
  FLASH_POSITION_TARGET_ID
} from '@renderer-shared/components/settings-navigation/targets/secondary-window'
import SettingsNavigationRow from '@secondary-window/components/SettingsNavigationRow.vue'
import SettingsRow from '@renderer-shared/components/settings-navigation/SettingsRow.vue'
import SettingsSection from '@renderer-shared/components/settings-navigation/SettingsSection.vue'
import { useInstance } from '@renderer-shared/shards'
import { useSecondaryWindowStore } from '@renderer-shared/shards/window-manager/store'
import { ChampionDataRenderer } from '@secondary-window/shards/champion-data'
import { useChampionDataStore } from '@secondary-window/shards/champion-data/store'
import type { ChampionDataAutomationSettings } from '@shared/shards/champion-data/automation'
import type { FlashPosition } from '@shared/types/champion-data'
import { ArrowBack } from '@vicons/ionicons5'
import { useTranslation } from 'i18next-vue'
import {
  NButton,
  NIcon,
  NInput,
  NRadio,
  NRadioGroup,
  NScrollbar,
  NSwitch,
  NTooltip,
  useMessage
} from 'naive-ui'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import SourceSettings from './SourceSettings.vue'

const { t } = useTranslation()
const router = useRouter()
const windowStore = useSecondaryWindowStore()
const controller = useInstance(ChampionDataRenderer)
const store = useChampionDataStore()
const message = useMessage()

const flashPosition = computed(() => store.settings.flashPosition)
const mayhemAugmentHintEnabled = computed(() => store.settings.mayhemAugmentHintEnabled)
const hexdataSessionCookie = computed(() => store.settings.hexdataSessionCookie)
const automation = computed(() => store.settings.automation)

const savingAutomation = ref(false)
const savingHexdataCookie = ref(false)
const hexdataCookieDraft = ref(hexdataSessionCookie.value)

watch(hexdataSessionCookie, (value) => {
  hexdataCookieDraft.value = value
})

const setFlashPosition = async (value: FlashPosition) => {
  try {
    await controller.setFlashPosition(value)
  } catch (error) {
    message.error(String(error))
  }
}

const setMayhemAugmentHintEnabled = async (value: boolean) => {
  try {
    await controller.setMayhemAugmentHintEnabled(value)
  } catch (error) {
    message.error(String(error))
  }
}

const saveHexdataCookie = async () => {
  savingHexdataCookie.value = true
  try {
    await controller.setHexdataSessionCookie(hexdataCookieDraft.value)
    message.success(() => t('opgg.view.settings.hexdataCookie.saved'))
  } catch (error) {
    message.error(String(error))
  } finally {
    savingHexdataCookie.value = false
  }
}

const clearHexdataCookie = async () => {
  hexdataCookieDraft.value = ''
  await saveHexdataCookie()
}

const saveAutomation = async (value: ChampionDataAutomationSettings) => {
  savingAutomation.value = true

  try {
    await controller.setAutomation(value)
  } catch {
    message.error(() => t('opgg.view.settings.sources.saveFailed'))
  } finally {
    savingAutomation.value = false
  }
}
</script>
