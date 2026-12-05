<template>
  <NScrollbar class="h-full">
    <div class="flex flex-col gap-6">
      <SettingsSection
        setting-id="multi-window.secondary"
        :title="t('settings.multiWindow.secondaryWindow.title')"
      >
        <SettingsRow
          setting-id="multi-window.secondary.enabled"
          :label="t('settings.multiWindow.secondaryWindow.enabled.label')"
          :label-width="400"
        >
          <template #labelDescription>
            <div>{{ t('settings.multiWindow.secondaryWindow.enabled.description') }}</div>
            <div>
              <TranslationComponent
                :translation="t('settings.multiWindow.secondaryWindow.enabled.descriptionWithIcon')"
              >
                <template #icon>
                  <Window24FilledIcon
                    class="inline-block size-4 align-middle text-black dark:text-white"
                  />
                </template>
              </TranslationComponent>
            </div>
          </template>
          <NSwitch
            size="small"
            :value="secondaryWindowStore.settings.enabled"
            @update:value="(val) => wm.secondaryWindow.setEnabled(val)"
          />
        </SettingsRow>
        <SettingsRow
          setting-id="multi-window.secondary.auto-show-stages"
          :label="t('settings.multiWindow.secondaryWindow.autoShowStages.label')"
          :label-description="t('settings.multiWindow.secondaryWindow.autoShowStages.description')"
          :gap="16"
        >
          <NCheckboxGroup
            :value="secondaryWindowStore.settings.autoShowStages"
            @update:value="setAutoShowStages"
          >
            <div class="flex flex-wrap justify-end gap-x-4 gap-y-1">
              <NCheckbox
                v-for="stage in AUTO_SHOW_STAGE_OPTIONS"
                :key="stage"
                :value="stage"
              >
                {{ t(`settings.multiWindow.secondaryWindow.autoShowStages.${stage}`) }}
              </NCheckbox>
            </div>
          </NCheckboxGroup>
        </SettingsRow>
        <SettingsRow
          setting-id="multi-window.secondary.shortcut"
          :disabled="!as.nativeSupport.nativeInput.available"
          :label-width="400"
          :label="t('settings.multiWindow.secondaryWindow.showShortcut.label')"
          :label-description="t('settings.multiWindow.secondaryWindow.showShortcut.description')"
        >
          <ShortcutSelector
            :target-id="AkariSecondaryWindow.SHOW_WINDOW_SHORTCUT_TARGET_ID"
            :shortcut-id="secondaryWindowStore.settings.showShortcut"
            @update:shortcut-id="(id) => wm.secondaryWindow.setShowShortcut(id)"
          />
        </SettingsRow>
        <SettingsRow
          setting-id="multi-window.secondary.opacity"
          :label="t('settings.multiWindow.secondaryWindow.opacity.label')"
          :label-description="t('settings.multiWindow.secondaryWindow.opacity.description')"
          :label-width="400"
        >
          <NSlider
            class="w-48!"
            size=""
            :min="0.3"
            :max="1"
            :step="0.01"
            :format-tooltip="(v) => `${(v * 100).toFixed()}%`"
            @update:value="(val) => wm.secondaryWindow.setOpacity(val)"
            :value="secondaryWindowStore.settings.opacity"
          ></NSlider>
        </SettingsRow>
        <SettingsRow
          setting-id="multi-window.secondary.skin-selector"
          :label="t('settings.multiWindow.secondaryWindow.showSkinSelector.label')"
          :label-description="
            t('settings.multiWindow.secondaryWindow.showSkinSelector.description')
          "
          :label-width="400"
        >
          <NSwitch
            size="small"
            :value="secondaryWindowStore.settings.showSkinSelector"
            @update:value="(val) => wm.secondaryWindow.setShowSkinSelector(val)"
          />
        </SettingsRow>
        <SettingsRow
          setting-id="multi-window.secondary.reset-position"
          :label="t('settings.multiWindow.secondaryWindow.resetWindowPosition.label')"
          :label-description="
            t('settings.multiWindow.secondaryWindow.resetWindowPosition.description')
          "
          :label-width="400"
        >
          <NButton
            size="small"
            type="warning"
            secondary
            @click="() => wm.secondaryWindow.resetPosition()"
            >{{ t('settings.multiWindow.secondaryWindow.resetWindowPosition.button') }}</NButton
          >
        </SettingsRow>
      </SettingsSection>
      <SettingsSection
        setting-id="multi-window.ongoing-game"
        :title="
          as.isElevated
            ? t('settings.multiWindow.ongoingGameWindow.title')
            : t('settings.multiWindow.ongoingGameWindow.titleRequireAdmin')
        "
      >
        <SettingsRow
          setting-id="multi-window.ongoing-game.enabled"
          :label="t('settings.multiWindow.ongoingGameWindow.enabled.label')"
          :label-description="t('settings.multiWindow.ongoingGameWindow.enabled.description')"
          :label-width="400"
        >
          <NSwitch
            size="small"
            :value="ogws.settings.enabled"
            @update:value="(val) => wm.ongoingGameWindow.setEnabled(val)"
          />
        </SettingsRow>
        <SettingsRow
          setting-id="multi-window.ongoing-game.shortcut"
          :disabled="!as.nativeSupport.nativeInput.available"
          :label-width="400"
          :label="t('settings.multiWindow.ongoingGameWindow.showShortcut.label')"
          :label-description="t('settings.multiWindow.ongoingGameWindow.showShortcut.description')"
        >
          <ShortcutSelector
            :target-id="AkariOngoingGameWindow.SHOW_WINDOW_SHORTCUT_TARGET_ID"
            :shortcut-id="ogws.settings.showShortcut"
            @update:shortcut-id="(id) => wm.ongoingGameWindow.setShowShortcut(id)"
          />
        </SettingsRow>
      </SettingsSection>
      <SettingsSection
        setting-id="multi-window.cd-timer"
        :title="
          as.isElevated
            ? t('settings.multiWindow.cdTimerWindow.title')
            : t('settings.multiWindow.cdTimerWindow.titleRequireAdmin')
        "
      >
        <SettingsRow
          setting-id="multi-window.cd-timer.enabled"
          :disabled="!as.nativeSupport.nativeInput.available"
          :label="t('settings.multiWindow.cdTimerWindow.enabled.label')"
          :label-description="t('settings.multiWindow.cdTimerWindow.enabled.description')"
          :label-width="400"
        >
          <NSwitch
            size="small"
            :disabled="!as.nativeSupport.nativeInput.available"
            :value="ctws.settings.enabled"
            @update:value="(val) => wm.cdTimerWindow.setEnabled(val)"
          />
        </SettingsRow>
        <SettingsRow
          setting-id="multi-window.cd-timer.shortcut"
          :disabled="!as.nativeSupport.nativeInput.available"
          :label-width="400"
          :label="t('settings.multiWindow.cdTimerWindow.showShortcut.label')"
          :label-description="t('settings.multiWindow.cdTimerWindow.showShortcut.description')"
        >
          <ShortcutSelector
            :target-id="AkariCdTimerWindow.SHOW_WINDOW_SHORTCUT_TARGET_ID"
            :shortcut-id="ctws.settings.showShortcut"
            @update:shortcut-id="(id) => wm.cdTimerWindow.setShowShortcut(id)"
          />
        </SettingsRow>
        <SettingsRow
          setting-id="multi-window.cd-timer.reset-position"
          :disabled="!as.nativeSupport.nativeInput.available"
          :label="t('settings.multiWindow.cdTimerWindow.resetWindowPosition.label')"
          :label-description="
            t('settings.multiWindow.cdTimerWindow.resetWindowPosition.description')
          "
          :label-width="400"
        >
          <NButton
            size="small"
            type="warning"
            secondary
            :disabled="!as.nativeSupport.nativeInput.available"
            @click="() => wm.cdTimerWindow.resetPosition()"
            >{{ t('settings.multiWindow.cdTimerWindow.resetWindowPosition.button') }}</NButton
          >
        </SettingsRow>
        <SettingsRow
          setting-id="multi-window.cd-timer.type"
          :disabled="!as.nativeSupport.nativeInput.available"
          :label="t('settings.multiWindow.cdTimerWindow.timerType.label')"
          :label-description="t('settings.multiWindow.cdTimerWindow.timerType.description')"
          :label-width="400"
        >
          <NRadioGroup
            size="small"
            :disabled="!as.nativeSupport.nativeInput.available"
            :value="ctws.settings.timerType"
            @update:value="(val) => wm.cdTimerWindow.setTimerType(val)"
          >
            <div class="flex flex-wrap justify-end gap-x-3 gap-y-1">
              <NRadio value="countdown">{{
                t('settings.multiWindow.cdTimerWindow.timerType.options.countdown')
              }}</NRadio>
              <NRadio value="countup">{{
                t('settings.multiWindow.cdTimerWindow.timerType.options.countup')
              }}</NRadio>
            </div>
          </NRadioGroup>
        </SettingsRow>
        <SettingsRow
          setting-id="multi-window.cd-timer.reverse-adjustment"
          :disabled="!as.nativeSupport.nativeInput.available"
          :label="t('settings.multiWindow.cdTimerWindow.reverseAdjustmentDirection.label')"
          :label-description="
            t('settings.multiWindow.cdTimerWindow.reverseAdjustmentDirection.description')
          "
          :label-width="400"
        >
          <NSwitch
            size="small"
            :disabled="!as.nativeSupport.nativeInput.available"
            :value="ctws.settings.reverseAdjustmentDirection"
            @update:value="(val) => wm.cdTimerWindow.setReverseAdjustmentDirection(val)"
          />
        </SettingsRow>
        <template #footer>
          <div class="text-[11px] leading-4 text-black/50 dark:text-white/50">
            {{ t('settings.multiWindow.cdTimerWindow.description.lineA') }}
          </div>
          <div
            class="mt-0.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-0.5 text-[11px] leading-4"
          >
            <span class="font-medium text-black/65 dark:text-white/65">{{
              t('settings.multiWindow.cdTimerWindow.description.leftClick1')
            }}</span>
            <span>{{ t('settings.multiWindow.cdTimerWindow.description.leftClick2') }}</span>
            <span class="font-medium text-black/65 dark:text-white/65">{{
              t('settings.multiWindow.cdTimerWindow.description.rightDoubleClick1')
            }}</span>
            <span>{{ t('settings.multiWindow.cdTimerWindow.description.rightDoubleClick2') }}</span>
            <span class="font-medium text-black/65 dark:text-white/65">{{
              t('settings.multiWindow.cdTimerWindow.description.wheel1')
            }}</span>
            <span>{{ t('settings.multiWindow.cdTimerWindow.description.wheel2') }}</span>
          </div>
        </template>
      </SettingsSection>

      <SettingsSection
        section-id="multi-window.augment-overlay"
        :title="t('augmentAdvisor.settings.title')"
      >
        <SettingsRow
          setting-id="multi-window.augment-overlay.enabled"
          :label="t('augmentAdvisor.settings.enabled.label')"
          :label-description="t('augmentAdvisor.settings.enabled.description')"
          :label-width="400"
        >
          <NSwitch
            size="small"
            :value="aas.settings.enabled && aows.settings.enabled"
            @update:value="
              (val) => {
                aa.setEnabled(val)
                wm.augmentOverlayWindow.setEnabled(val)
              }
            "
          />
        </SettingsRow>
        <SettingsRow
          setting-id="multi-window.augment-overlay.auto-ocr"
          :disabled="!aas.settings.enabled"
          :label="t('augmentAdvisor.settings.autoOcr.label')"
          :label-description="t('augmentAdvisor.settings.autoOcr.description')"
          :label-width="400"
        >
          <NSwitch
            size="small"
            :disabled="!aas.settings.enabled"
            :value="aas.settings.autoOcrEnabled"
            @update:value="(val) => aa.setAutoOcrEnabled(val)"
          />
        </SettingsRow>
        <SettingsRow
          setting-id="multi-window.augment-overlay.tencent-log"
          :disabled="!aas.settings.enabled"
          :label="t('augmentAdvisor.settings.tencentLog.label')"
          :label-description="t('augmentAdvisor.settings.tencentLog.description')"
          :label-width="400"
        >
          <NSwitch
            size="small"
            :disabled="!aas.settings.enabled"
            :value="aas.settings.tencentLogEnabled"
            @update:value="(val) => aa.setTencentLogEnabled(val)"
          />
        </SettingsRow>
        <SettingsRow
          setting-id="multi-window.augment-overlay.auto-show"
          :disabled="!aas.settings.enabled"
          :label="t('augmentAdvisor.settings.autoShow.label')"
          :label-description="t('augmentAdvisor.settings.autoShow.description')"
          :label-width="400"
        >
          <NSwitch
            size="small"
            :disabled="!aas.settings.enabled"
            :value="aas.settings.autoShowOverlay"
            @update:value="(val) => aa.setAutoShowOverlay(val)"
          />
        </SettingsRow>
        <SettingsRow
          setting-id="multi-window.augment-overlay.click-through"
          :disabled="!aas.settings.enabled"
          :label="t('augmentAdvisor.settings.clickThrough.label')"
          :label-description="t('augmentAdvisor.settings.clickThrough.description')"
          :label-width="400"
        >
          <NSwitch
            size="small"
            :disabled="!aas.settings.enabled"
            :value="aows.settings.clickThrough"
            @update:value="(val) => wm.augmentOverlayWindow.setClickThrough(val)"
          />
        </SettingsRow>
        <SettingsRow
          setting-id="multi-window.augment-overlay.align-to-cards"
          :disabled="!aas.settings.enabled"
          :label="t('augmentAdvisor.settings.alignToCards.label')"
          :label-description="t('augmentAdvisor.settings.alignToCards.description')"
          :label-width="400"
        >
          <NSwitch
            size="small"
            :disabled="!aas.settings.enabled"
            :value="aows.settings.alignToCards"
            @update:value="(val) => wm.augmentOverlayWindow.setAlignToCards(val)"
          />
        </SettingsRow>
        <SettingsRow
          setting-id="multi-window.augment-overlay.scan-shortcut"
          :disabled="!aas.settings.enabled"
          :label="t('augmentAdvisor.settings.scanShortcut.label')"
          :label-description="t('augmentAdvisor.settings.scanShortcut.description')"
          :label-width="400"
        >
          <ShortcutSelector
            :disabled="!aas.settings.enabled"
            :target-id="AugmentAdvisorRenderer.SCAN_SHORTCUT_TARGET_ID"
            :shortcut="aas.settings.scanShortcut"
            @update:shortcut="(id) => aa.setScanShortcut(id)"
          />
        </SettingsRow>
        <SettingsRow
          setting-id="multi-window.augment-overlay.show-shortcut"
          :disabled="!aas.settings.enabled"
          :label="t('augmentAdvisor.settings.showShortcut.label')"
          :label-description="t('augmentAdvisor.settings.showShortcut.description')"
          :label-width="400"
        >
          <ShortcutSelector
            :disabled="!aas.settings.enabled"
            :target-id="AkariAugmentOverlayWindow.SHOW_WINDOW_SHORTCUT_TARGET_ID"
            :shortcut="aows.settings.showShortcut"
            @update:shortcut="(id) => wm.augmentOverlayWindow.setShowShortcut(id)"
          />
        </SettingsRow>
        <SettingsRow
          setting-id="multi-window.augment-overlay.reset-position"
          :disabled="!aas.settings.enabled"
          :label="t('augmentAdvisor.settings.resetPosition.label')"
          :label-description="t('augmentAdvisor.settings.resetPosition.description')"
          :label-width="400"
        >
          <NButton
            size="small"
            type="warning"
            secondary
            :disabled="!aas.settings.enabled"
            @click="() => wm.augmentOverlayWindow.resetPosition()"
          >
            {{ t('augmentAdvisor.settings.resetPosition.button') }}
          </NButton>
        </SettingsRow>
        <SettingsRow
          setting-id="multi-window.augment-overlay.preview"
          :disabled="!aas.settings.enabled"
          :label="t('augmentAdvisor.settings.preview.label')"
          :label-description="t('augmentAdvisor.settings.preview.description')"
          :label-width="400"
        >
          <div class="flex flex-wrap justify-end gap-2">
            <NButton
              size="small"
              type="primary"
              secondary
              :disabled="!aas.settings.enabled"
              @click="() => aa.startPreview('aram_mayhem')"
            >
              {{ t('augmentAdvisor.settings.preview.mayhemButton') }}
            </NButton>
            <NButton
              size="small"
              type="info"
              secondary
              :disabled="!aas.settings.enabled"
              @click="() => aa.startPreview('arena')"
            >
              {{ t('augmentAdvisor.settings.preview.arenaButton') }}
            </NButton>
            <NButton
              v-if="aas.previewActive"
              size="small"
              type="warning"
              secondary
              @click="() => aa.stopPreview()"
            >
              {{ t('augmentAdvisor.settings.preview.stopButton') }}
            </NButton>
          </div>
        </SettingsRow>
      </SettingsSection>
    </div>
  </NScrollbar>
</template>

<script setup lang="ts">
import SettingsRow from '@renderer-shared/components/settings-navigation/SettingsRow.vue'
import SettingsSection from '@renderer-shared/components/settings-navigation/SettingsSection.vue'
import { useInstance } from '@renderer-shared/shards'
import { useAppCommonStore } from '@renderer-shared/shards/app-common/store'
import { AugmentAdvisorRenderer } from '@renderer-shared/shards/augment-advisor'
import { useAugmentAdvisorStore } from '@renderer-shared/shards/augment-advisor/store'
import {
  AkariAugmentOverlayWindow,
  AkariCdTimerWindow,
  AkariOngoingGameWindow,
  AkariSecondaryWindow,
  WindowManagerRenderer
} from '@renderer-shared/shards/window-manager'
import {
  useAugmentOverlayWindowStore,
  useCdTimerWindowStore,
  useOngoingGameWindowStore,
  useSecondaryWindowStore
} from '@renderer-shared/shards/window-manager/store'
import { Window24Filled as Window24FilledIcon } from '@vicons/fluent'
import { SECONDARY_WINDOW_AUTO_SHOW_STAGES } from '@shared/shards/window-manager'

/** in-game auto-show is retired: entering a match no longer force-opens the secondary window. */
const AUTO_SHOW_STAGE_OPTIONS = SECONDARY_WINDOW_AUTO_SHOW_STAGES.filter(
  (stage) => stage !== 'in-game'
)
import { TranslationComponent, useTranslation } from 'i18next-vue'
import {
  NButton,
  NCheckbox,
  NCheckboxGroup,
  NRadio,
  NRadioGroup,
  NScrollbar,
  NSlider,
  NSwitch
} from 'naive-ui'

import ShortcutSelector from '@main-window/components/ShortcutSelector.vue'

const { t } = useTranslation()

const as = useAppCommonStore()
const secondaryWindowStore = useSecondaryWindowStore()
const ogws = useOngoingGameWindowStore()
const ctws = useCdTimerWindowStore()
const aows = useAugmentOverlayWindowStore()
const aas = useAugmentAdvisorStore()

const wm = useInstance(WindowManagerRenderer)
const aa = useInstance(AugmentAdvisorRenderer)

const setAutoShowStages = (values: (string | number)[]) => {
  return wm.secondaryWindow.setAutoShowStages(
    AUTO_SHOW_STAGE_OPTIONS.filter((stage) => values.includes(stage))
  )
}
</script>
