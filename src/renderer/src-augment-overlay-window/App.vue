<template>
  <div
    class="flex h-full w-full flex-col"
    :class="result && isAlignedMode ? 'pt-1 pb-2' : 'px-2 pt-1 pb-2'"
  >
    <SetupInAppScope />

    <!--
      Aligned mode: window covers card-top → bottom status crest (below cards, above C / reroll).
      Plaques sit in the empty description area; crest is pinned under the card row.
      `fixed inset-0` fills the BrowserWindow even when Naive UI providers break the h-full chain.
      No horizontal padding, so a card's `left: anchorX%` maps onto the card band.
    -->
    <div v-if="result && isAlignedMode" class="fixed inset-0">
      <!-- Status crest below C keycaps, above teal reroll (window bottom ≈0.762) -->
      <div class="absolute right-0 bottom-0 left-0 z-20 flex justify-center pb-0.5">
        <div
          class="hex-status-bar inline-flex items-center gap-2.5 px-5 py-1 text-xs text-slate-100"
          :class="statusBarToneClass(result.rerollAdvice)"
        >
          <span class="hex-diamond bg-amber-300/90" />
          <span class="font-bold tracking-widest text-amber-200 uppercase">
            {{
              result.mode === 'arena'
                ? t('augmentAdvisor.mode.arena')
                : t('augmentAdvisor.mode.aramMayhem')
            }}
          </span>

          <span
            v-if="result.source"
            class="border-l border-white/15 pl-2 font-mono text-[11px] font-semibold tracking-wider text-cyan-200/80"
          >
            {{ result.source.toUpperCase() }}
          </span>

          <div
            v-if="result.poolStats"
            class="flex items-center gap-1.5 border-l border-white/15 pl-2 font-mono text-[11px] [font-variant-numeric:tabular-nums]"
          >
            <span class="text-slate-300">
              {{
                t('augmentAdvisor.pool.remaining', {
                  remaining: result.poolStats.remainingCount,
                  total: result.poolStats.totalInPool
                })
              }}
            </span>
            <span
              class="rounded px-1.5 py-0.5 font-bold"
              :class="poolChanceBadgeClass(result.poolStats.goodRollChance)"
            >
              {{
                t('augmentAdvisor.pool.goodChance', {
                  rate: formatWholePercent(result.poolStats.goodRollChance)
                })
              }}
            </span>
            <span v-if="result.poolStats.remainingSCount > 0" class="font-bold text-amber-300">
              {{ t('augmentAdvisor.pool.sCount', { count: result.poolStats.remainingSCount }) }}
            </span>
          </div>

          <span
            v-if="result.rerollAdvice === 'recommended'"
            class="hex-chip-danger px-2.5 py-0.5 text-[11px] font-extrabold tracking-wide text-white"
          >
            ↻ {{ t('augmentAdvisor.reroll.recommended') }}
          </span>
          <span
            v-else-if="result.rerollAdvice === 'consider'"
            class="hex-chip-warn px-2.5 py-0.5 text-[11px] font-extrabold tracking-wide text-slate-950"
          >
            ↻ {{ t('augmentAdvisor.reroll.consider') }}
          </span>

          <div
            v-if="advisorStore.selectedAugmentIds.length > 0"
            class="flex items-center gap-1 border-l border-white/15 pl-2"
          >
            <AugmentDisplay
              v-for="id in advisorStore.selectedAugmentIds"
              :key="id"
              :augment-id="id"
              :size="16"
            />
          </div>
          <span class="hex-diamond bg-amber-300/90" />
        </div>
      </div>

      <!--
        Plaque strip fills the lower card body (AUGMENT_PLAQUE_TOP_Y..BOTTOM_Y ≈ 0.488..0.642).
        Bottom inset (~20.5% of window) clears C keys; crest sits under C, above teal reroll.
      -->
      <div
        class="absolute right-0 left-0 overflow-hidden"
        :style="alignedPlaqueStripStyle"
      >
        <div
          v-for="card in result.offers"
          :key="`${card.slotIndex}-${card.augmentId}`"
          class="absolute bottom-0 -translate-x-1/2"
          :class="[alignedCardWidthClass, cardGlowClass(card)]"
          :style="alignedCardStyle(card)"
        >
          <!-- Floating crown / warning ribbon riding the top bevel -->
          <div
            v-if="card.recommended || card.trap || card.isGlobalFallback"
            class="pointer-events-none absolute -top-2.5 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap"
          >
            <span
              v-if="card.recommended"
              class="hex-ribbon-gold inline-flex items-center gap-1 px-3 py-0.5 text-[11px] leading-none font-black tracking-wider text-slate-950"
            >
              ✦ {{ t('augmentAdvisor.card.bestPick') }}
            </span>
            <span
              v-else-if="card.trap"
              class="hex-ribbon-trap inline-flex items-center gap-1 px-3 py-0.5 text-[11px] leading-none font-black tracking-wider text-white"
            >
              ✕ {{ t('augmentAdvisor.card.trap') }}
            </span>
            <span
              v-else-if="card.isGlobalFallback"
              class="hex-ribbon-global inline-flex items-center gap-1 px-2.5 py-0.5 text-[10px] leading-none font-bold tracking-wider text-cyan-100"
            >
              ◈ {{ t('augmentAdvisor.card.globalStats') }}
            </span>
          </div>

          <!-- Outer chamfered metallic frame -->
          <div class="hex-frame p-[1.5px]" :class="frameGradientClass(card)">
            <!-- Inner deep Hextech panel -->
            <div
              class="hex-inner relative flex max-h-[260px] min-h-0 flex-col justify-between overflow-hidden px-2.5 pt-2.5 pb-2 text-slate-100"
              :class="innerToneClass(card)"
              style="height: min(100%, 240px)"
            >
              <!-- Subtle corner tech accents -->
              <span class="hex-corner-tl" :class="cornerAccentClass(card)" />
              <span class="hex-corner-tr" :class="cornerAccentClass(card)" />

              <!-- Main stat row -->
              <div
                v-if="hasMetrics(card, result.mode)"
                class="flex items-center gap-3 [font-variant-numeric:tabular-nums]"
              >
                <!-- Hexagonal tier badge -->
                <div
                  v-if="card.grade"
                  class="hex-grade-outer flex h-12 w-11 shrink-0 items-center justify-center p-[1.5px]"
                  :class="gradeOuterClass(card.grade)"
                >
                  <div
                    class="hex-grade-inner flex h-full w-full items-center justify-center font-mono text-2xl font-black"
                    :class="gradeInnerClass(card.grade)"
                  >
                    {{ card.grade }}
                  </div>
                </div>

                <!-- Primary number + delta + meta -->
                <div class="min-w-0 flex-1">
                  <div class="flex items-center justify-between gap-1.5">
                    <template v-if="result.mode === 'arena' && card.averagePlacement !== null">
                      <div class="flex items-baseline gap-1.5">
                        <span class="text-[1.65rem] leading-none font-black tracking-tight text-white">
                          #{{ card.averagePlacement.toFixed(2) }}
                        </span>
                        <span
                          v-if="card.placementDelta !== null"
                          class="rounded px-1.5 py-0.5 text-xs leading-none font-extrabold"
                          :class="
                            card.placementDelta >= 0
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-rose-500/20 text-rose-300'
                          "
                        >
                          {{ card.placementDelta >= 0 ? '+' : ''
                          }}{{ card.placementDelta.toFixed(2) }}
                        </span>
                      </div>
                    </template>

                    <template v-else-if="card.winRate !== null">
                      <div class="flex items-baseline gap-1.5">
                        <span class="text-[1.65rem] leading-none font-black tracking-tight text-white">
                          {{ formatPercent(card.winRate) }}
                        </span>
                        <span
                          v-if="card.winRateDelta !== null"
                          class="rounded px-1.5 py-0.5 text-xs leading-none font-extrabold"
                          :class="
                            card.winRateDelta >= 0
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-rose-500/20 text-rose-300'
                          "
                        >
                          {{ card.winRateDelta >= 0 ? '+' : ''
                          }}{{ (card.winRateDelta * 100).toFixed(1) }}%
                        </span>
                      </div>
                    </template>

                    <span
                      v-if="card.score !== null"
                      class="shrink-0 font-mono text-sm font-bold text-amber-200/90"
                    >
                      {{ t('augmentAdvisor.card.score', { score: Math.round(card.score) }) }}
                    </span>
                  </div>

                  <!-- Name + games -->
                  <div class="mt-1 flex items-center justify-between gap-2 text-xs">
                    <div class="flex min-w-0 items-center gap-1.5 text-slate-300/85">
                      <span class="truncate font-medium text-slate-200">
                        {{ resolveAugmentName(card) }}
                      </span>
                      <span
                        v-if="result.mode === 'arena' && card.firstPlaceRate !== null"
                        class="shrink-0 font-semibold text-amber-300"
                      >
                        {{
                          t('augmentAdvisor.card.firstPlace', {
                            rate: formatPercent(card.firstPlaceRate)
                          })
                        }}
                      </span>
                      <span v-else-if="card.games !== null" class="shrink-0 text-slate-400">
                        {{ formatCompactGames(card.games) }}
                      </span>
                    </div>

                    <span
                      v-if="card.rerollSuggested"
                      class="shrink-0 rounded bg-amber-400/20 px-1.5 py-0.5 text-[11px] leading-none font-bold text-amber-200 ring-1 ring-amber-300/50"
                    >
                      ↻ {{ t('augmentAdvisor.card.rerollSuggested') }}
                    </span>
                    <span
                      v-else-if="card.ownedPairEffect != null"
                      class="shrink-0 rounded px-1.5 py-0.5 font-mono text-[11px] leading-none font-bold ring-1"
                      :class="pairBadgeClass(card.ownedPairEffect)"
                    >
                      ✦
                      {{
                        t('augmentAdvisor.card.pairOwned', {
                          effect: formatEffect(card.ownedPairEffect)
                        })
                      }}
                    </span>
                    <span
                      v-else-if="card.synergyBonus > 0 && card.synergyMatches.length > 0"
                      class="shrink-0 rounded bg-cyan-400/20 px-1.5 py-0.5 text-[11px] leading-none font-bold text-cyan-200 ring-1 ring-cyan-300/40"
                    >
                      ✦ +{{ card.synergyBonus.toFixed(1) }}
                      {{ t(`augmentAdvisor.synergyTags.${card.synergyMatches[0]?.tag ?? 'crit'}`) }}
                    </span>
                    <span
                      v-else-if="card.rerollUpgradeChance !== null"
                      class="shrink-0 rounded px-1.5 py-0.5 font-mono text-[11px] leading-none font-bold [font-variant-numeric:tabular-nums]"
                      :class="rerollUpgradeBadgeClass(card.rerollUpgradeChance)"
                    >
                      {{
                        t('augmentAdvisor.card.rerollUpgrade', {
                          rate: formatWholePercent(card.rerollUpgradeChance)
                        })
                      }}
                    </span>
                  </div>

                  <!-- Extra stats: pick / rank when available -->
                  <div
                    v-if="card.pickRate != null || card.sourceRank != null"
                    class="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-slate-300/90 [font-variant-numeric:tabular-nums]"
                  >
                    <span v-if="card.pickRate != null && card.pickRate > 0">
                      {{ t('augmentAdvisor.card.pickRate', { rate: formatPercent(card.pickRate) }) }}
                    </span>
                    <span v-if="card.sourceRank != null">
                      {{ t('augmentAdvisor.card.rank', { rank: card.sourceRank }) }}
                    </span>
                  </div>
                </div>
              </div>

              <!-- Uniform no-data state -->
              <div v-else class="flex flex-1 flex-col items-center justify-center gap-0.5">
                <div class="max-w-full truncate text-sm font-bold text-slate-200">
                  {{ resolveAugmentName(card) }}
                </div>
                <div class="text-xs text-slate-400">
                  {{ t('augmentAdvisor.card.noData') }}
                </div>
              </div>

              <CardExtrasLine :card="card" />
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Compact docked / preview panel mode -->
    <div
      v-else-if="result"
      class="hex-panel-outer flex h-full w-full flex-col overflow-hidden rounded-xl border border-amber-300/40 text-slate-100 shadow-2xl"
    >
      <!-- Header bar (draggable when not click-through) -->
      <div
        class="drag-region flex items-center justify-between gap-2.5 border-b border-amber-300/15 bg-slate-950/75 px-4 py-2.5"
      >
        <div class="flex min-w-0 items-center gap-2.5">
          <span class="hex-diamond bg-amber-300" />
          <span class="text-sm font-black tracking-widest text-amber-200 uppercase">
            {{
              result.mode === 'arena'
                ? t('augmentAdvisor.mode.arena')
                : t('augmentAdvisor.mode.aramMayhem')
            }}
          </span>

          <NTag
            v-if="result.detectionSource === 'preview'"
            size="small"
            type="info"
            :bordered="false"
          >
            {{ t('augmentAdvisor.overlay.previewBadge') }}
          </NTag>

          <span
            v-if="result.rerollAdvice === 'recommended'"
            class="hex-chip-danger px-2.5 py-0.5 text-xs font-extrabold text-white"
          >
            ↻ {{ t('augmentAdvisor.reroll.recommended') }}
          </span>
          <span
            v-else-if="result.rerollAdvice === 'consider'"
            class="hex-chip-warn px-2.5 py-0.5 text-xs font-extrabold text-slate-950"
          >
            ↻ {{ t('augmentAdvisor.reroll.consider') }}
          </span>

          <span v-if="result.source" class="truncate font-mono text-xs text-cyan-200/75">
            {{ result.source.toUpperCase() }}
          </span>

          <div
            v-if="result.poolStats"
            class="flex items-center gap-1.5 border-l border-white/15 pl-2 font-mono text-xs [font-variant-numeric:tabular-nums]"
          >
            <span class="text-slate-300">
              {{
                t('augmentAdvisor.pool.remaining', {
                  remaining: result.poolStats.remainingCount,
                  total: result.poolStats.totalInPool
                })
              }}
            </span>
            <span
              class="rounded px-1.5 py-0.5 font-bold"
              :class="poolChanceBadgeClass(result.poolStats.goodRollChance)"
            >
              {{
                t('augmentAdvisor.pool.goodChance', {
                  rate: formatWholePercent(result.poolStats.goodRollChance)
                })
              }}
            </span>
            <span v-if="result.poolStats.remainingSCount > 0" class="font-bold text-amber-300">
              {{ t('augmentAdvisor.pool.sCount', { count: result.poolStats.remainingSCount }) }}
            </span>
          </div>
        </div>

        <div class="no-drag flex items-center gap-2">
          <NButton
            v-if="advisorStore.previewActive"
            size="small"
            quaternary
            type="warning"
            @click="handleClosePreview"
          >
            {{ t('augmentAdvisor.overlay.exitPreview') }}
          </NButton>
          <NButton
            v-else
            size="small"
            quaternary
            :loading="advisorStore.isScanning"
            @click="handleRescan"
          >
            {{ t('augmentAdvisor.overlay.rescan') }}
          </NButton>
        </div>
      </div>

      <!-- Adaptive 3-card or 4-card recommendation grid -->
      <div class="grid flex-1 gap-3.5 px-3.5 pt-4 pb-3" :class="gridColsClass">
        <div
          v-for="card in result.offers"
          :key="`${card.slotIndex}-${card.augmentId}`"
          class="relative flex flex-col"
          :class="cardGlowClass(card)"
        >
          <div
            v-if="card.recommended || card.trap || card.isGlobalFallback"
            class="pointer-events-none absolute -top-2.5 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap"
          >
            <span
              v-if="card.recommended"
              class="hex-ribbon-gold inline-flex items-center gap-1 px-3 py-0.5 text-[11px] leading-none font-black text-slate-950"
            >
              ✦ {{ t('augmentAdvisor.card.bestPick') }}
            </span>
            <span
              v-else-if="card.trap"
              class="hex-ribbon-trap inline-flex items-center gap-1 px-3 py-0.5 text-[11px] leading-none font-black text-white"
            >
              ✕ {{ t('augmentAdvisor.card.trap') }}
            </span>
            <span
              v-else-if="card.isGlobalFallback"
              class="hex-ribbon-global inline-flex items-center gap-1 px-2.5 py-0.5 text-[10px] leading-none font-bold text-cyan-100"
            >
              ◈ {{ t('augmentAdvisor.card.globalStats') }}
            </span>
          </div>

          <div class="hex-frame flex flex-1 p-[1.5px]" :class="frameGradientClass(card)">
            <div
              class="hex-inner flex flex-1 flex-col justify-between px-3.5 pt-3.5 pb-2.5"
              :class="innerToneClass(card)"
            >
              <div class="flex items-center justify-between gap-2">
                <div class="flex min-w-0 items-center gap-2">
                  <AugmentDisplay :augment-id="card.augmentId" :size="30" class="shrink-0" />
                  <div class="min-w-0">
                    <div class="truncate text-sm font-bold text-white">
                      {{ resolveAugmentName(card) }}
                    </div>
                    <div v-if="card.rerollSuggested" class="text-[10px] font-bold text-amber-200">
                      ↻ {{ t('augmentAdvisor.card.rerollSuggested') }}
                    </div>
                    <div v-else-if="card.lowSample" class="text-[10px] text-slate-400">
                      {{ t('augmentAdvisor.card.lowSample') }}
                    </div>
                  </div>
                </div>

                <div
                  v-if="card.grade"
                  class="hex-grade-outer flex h-10 w-9 shrink-0 items-center justify-center p-[1.5px]"
                  :class="gradeOuterClass(card.grade)"
                >
                  <div
                    class="hex-grade-inner flex h-full w-full items-center justify-center font-mono text-lg font-black"
                    :class="gradeInnerClass(card.grade)"
                  >
                    {{ card.grade }}
                  </div>
                </div>
              </div>

              <div
                class="mt-2.5 flex items-baseline justify-between gap-2 [font-variant-numeric:tabular-nums]"
              >
                <template v-if="result.mode === 'arena' && card.averagePlacement !== null">
                  <div class="flex items-baseline gap-1.5">
                    <span class="text-2xl font-black text-white">
                      #{{ card.averagePlacement.toFixed(2) }}
                    </span>
                    <span
                      v-if="card.placementDelta !== null"
                      class="rounded px-1.5 py-0.5 text-xs font-extrabold"
                      :class="
                        card.placementDelta >= 0
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-rose-500/20 text-rose-300'
                      "
                    >
                      {{ card.placementDelta >= 0 ? '+' : '' }}{{ card.placementDelta.toFixed(2) }}
                    </span>
                  </div>
                  <span
                    v-if="card.firstPlaceRate !== null"
                    class="text-xs font-bold text-amber-300"
                  >
                    {{
                      t('augmentAdvisor.card.firstPlace', {
                        rate: formatPercent(card.firstPlaceRate)
                      })
                    }}
                  </span>
                </template>

                <template v-else-if="card.winRate !== null">
                  <div class="flex items-baseline gap-1.5">
                    <span class="text-2xl font-black text-white">
                      {{ formatPercent(card.winRate) }}
                    </span>
                    <span
                      v-if="card.winRateDelta !== null"
                      class="rounded px-1.5 py-0.5 text-xs font-extrabold"
                      :class="
                        card.winRateDelta >= 0
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-rose-500/20 text-rose-300'
                      "
                    >
                      {{ card.winRateDelta >= 0 ? '+' : ''
                      }}{{ (card.winRateDelta * 100).toFixed(1) }}%
                    </span>
                  </div>
                  <span
                    v-if="card.score !== null"
                    class="font-mono text-xs font-bold text-amber-200"
                  >
                    {{ t('augmentAdvisor.card.score', { score: Math.round(card.score) }) }}
                  </span>
                </template>

                <span v-else class="text-xs text-slate-400">
                  {{ t('augmentAdvisor.card.noData') }}
                </span>
              </div>

              <CardExtrasLine class="mt-1.5" :card="card" />

              <div
                class="mt-2 flex items-center justify-between gap-1.5 border-t border-white/10 pt-2"
              >
                <div class="flex min-w-0 flex-wrap items-center gap-1">
                  <span
                    v-if="card.ownedPairEffect != null"
                    class="truncate rounded px-1.5 py-0.5 font-mono text-xs font-bold ring-1"
                    :class="pairBadgeClass(card.ownedPairEffect)"
                  >
                    ✦
                    {{
                      t('augmentAdvisor.card.pairOwned', {
                        effect: formatEffect(card.ownedPairEffect)
                      })
                    }}
                  </span>
                  <span
                    v-else-if="card.synergyBonus > 0 && card.synergyMatches.length > 0"
                    class="truncate rounded bg-cyan-400/20 px-1.5 py-0.5 text-xs font-bold text-cyan-200"
                  >
                    ✦ +{{ card.synergyBonus.toFixed(1) }}
                    {{ t(`augmentAdvisor.synergyTags.${card.synergyMatches[0]?.tag ?? 'crit'}`) }}
                  </span>
                  <span
                    v-else-if="card.rerollUpgradeChance !== null"
                    class="rounded px-1.5 py-0.5 font-mono text-[11px] font-bold [font-variant-numeric:tabular-nums]"
                    :class="rerollUpgradeBadgeClass(card.rerollUpgradeChance)"
                  >
                    {{
                      t('augmentAdvisor.card.rerollUpgrade', {
                        rate: formatWholePercent(card.rerollUpgradeChance)
                      })
                    }}
                  </span>
                  <span v-else-if="card.games !== null" class="text-xs text-slate-400">
                    {{ formatCompactGames(card.games) }}
                  </span>
                </div>

                <NButton
                  v-if="advisorStore.previewActive || !overlayWindowStore.settings.clickThrough"
                  size="tiny"
                  quaternary
                  class="no-drag text-xs!"
                  @click="handleToggleSelected(card.augmentId)"
                >
                  {{
                    isAugmentSelected(card.augmentId)
                      ? t('augmentAdvisor.overlay.selected')
                      : t('augmentAdvisor.overlay.markPicked')
                  }}
                </NButton>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Selected augments strip -->
      <div
        v-if="advisorStore.selectedAugmentIds.length > 0"
        class="flex items-center gap-2 border-t border-amber-300/15 bg-slate-950/75 px-4 py-1.5 text-xs text-slate-300"
      >
        <span>{{ t('augmentAdvisor.overlay.pickedLabel') }}</span>
        <div class="flex items-center gap-1.5">
          <AugmentDisplay
            v-for="id in advisorStore.selectedAugmentIds"
            :key="id"
            :augment-id="id"
            :size="20"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import AugmentDisplay from '@renderer-shared/components/widgets/AugmentDisplay.vue'
import { useAkariResourceProvider } from '@renderer-shared/providers/akari-resource'
import { useInstance } from '@renderer-shared/shards'
import { AugmentAdvisorRenderer } from '@renderer-shared/shards/augment-advisor'
import { useAugmentAdvisorStore } from '@renderer-shared/shards/augment-advisor/store'
import { SetupInAppScope } from '@renderer-shared/shards/setup-in-app-scope/setup-in-app-scope-component'
import { useAugmentOverlayWindowStore } from '@renderer-shared/shards/window-manager/store'
import type {
  AugmentAdvisorMode,
  AugmentGrade,
  AugmentRecommendationCard,
  AugmentRerollAdvice
} from '@shared/data-adapter/augment-advisor'
import { useTranslation } from 'i18next-vue'
import { NButton, NTag } from 'naive-ui'
import { computed } from 'vue'

import CardExtrasLine from './CardExtrasLine.vue'

const { t } = useTranslation()
const advisor = useInstance(AugmentAdvisorRenderer)
const advisorStore = useAugmentAdvisorStore()
const overlayWindowStore = useAugmentOverlayWindowStore()
const resources = useAkariResourceProvider()

const result = computed(() => advisorStore.result)

const isAlignedMode = computed(() => {
  if (advisorStore.previewActive || !overlayWindowStore.settings.alignToCards) {
    return false
  }
  const current = result.value
  // Anchors alone are enough: the window rect comes from fixed layout fractions, not captureBand.
  // (Log offers may publish before OCR attaches a band; requiring captureBand left plaques in the
  // floating top layout covering the icons.)
  if (!current?.offers.length) {
    return false
  }
  return current.offers.every((offer) => typeof offer.anchorX === 'number')
})

const gridColsClass = computed(() => {
  const count = result.value?.offers.length ?? 3
  if (count >= 4) return 'grid-cols-4'
  if (count === 2) return 'grid-cols-2'
  if (count === 1) return 'grid-cols-1'
  return 'grid-cols-3'
})

const alignedCardWidthClass = computed(() => {
  const count = result.value?.offers.length ?? 3
  // Flush with the card interior gold frame (2560×1440: inner ≈17.5% of band).
  // Prior max-w-80 (320px) clamped plaques short of the frame on 1440p+.
  if (count >= 4) return 'w-[17.2%] min-w-40 max-w-[26rem]'
  if (count === 2) return 'w-[17.8%] min-w-44 max-w-[28rem]'
  return 'w-[17.8%] min-w-44 max-w-[28rem]'
})

/** Plaque strip: bottom inset leaves room for C keys + crest above the teal reroll. */
const alignedPlaqueStripStyle = computed(() => {
  // Inset = (OVERLAY_BOTTOM 0.762 - PLAQUE_BOTTOM 0.642) / windowHeight 0.584 ≈ 20.5%.
  return {
    bottom: '20.5%',
    height: '32%',
    minHeight: '130px',
    maxHeight: '260px'
  }
})

const alignedCardStyle = (card: AugmentRecommendationCard) => {
  // Slot centers for 4-card go down to ≈0.166 / up to ≈0.834 of the band — do not clamp to 12..88
  // or the outer plaques shift inward off the cards.
  const pct = Math.min(95, Math.max(5, (card.anchorX ?? 0.5) * 100))
  return { left: `${pct}%` }
}

const hasMetrics = (card: AugmentRecommendationCard, mode: AugmentAdvisorMode) => {
  if (mode === 'arena' && card.averagePlacement !== null) return true
  return card.winRate !== null
}

const resolveAugmentName = (card: AugmentRecommendationCard) => {
  const display = resources.augments.display(card.augmentId)
  return display?.name || card.matchedName || `#${card.augmentId}`
}

const formatEffect = (effect: number) => `${effect >= 0 ? '+' : ''}${(effect * 100).toFixed(1)}%`

const pairBadgeClass = (effect: number) =>
  effect >= 0
    ? 'bg-amber-400/20 text-amber-200 ring-amber-300/40'
    : 'bg-rose-500/20 text-rose-200 ring-rose-400/40'

const formatPercent = (rate: number) => `${(rate * 100).toFixed(1)}%`

const formatWholePercent = (rate: number) => `${Math.round(rate * 100)}%`

const poolChanceBadgeClass = (chance: number) => {
  if (chance >= 0.35) return 'bg-emerald-500/25 text-emerald-300'
  if (chance >= 0.2) return 'bg-sky-500/25 text-sky-200'
  return 'bg-slate-700/80 text-slate-300'
}

const rerollUpgradeBadgeClass = (chance: number) => {
  if (chance >= 0.6) return 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/35'
  if (chance >= 0.35) return 'bg-sky-500/20 text-sky-200'
  return 'bg-slate-800/90 text-slate-400'
}

const formatCompactGames = (games: number) => {
  if (games >= 10000) {
    return `${(games / 10000).toFixed(1)}w`
  }
  return t('augmentAdvisor.card.games', { count: games })
}

const isAugmentSelected = (augmentId: number) => {
  return advisorStore.selectedAugmentIds.includes(augmentId)
}

const statusBarToneClass = (advice: AugmentRerollAdvice) => {
  if (advice === 'recommended') return 'hex-status-danger'
  if (advice === 'consider') return 'hex-status-warn'
  return 'hex-status-default'
}

const cardGlowClass = (card: AugmentRecommendationCard) => {
  if (card.recommended) return 'hex-glow-gold'
  if (card.trap) return 'hex-glow-trap'
  return 'hex-glow-default'
}

const frameGradientClass = (card: AugmentRecommendationCard) => {
  if (card.recommended) {
    return 'bg-linear-to-b from-amber-200 via-amber-400 to-amber-600'
  }
  if (card.trap) {
    return 'bg-linear-to-b from-rose-400 via-rose-500 to-red-800'
  }
  return 'bg-linear-to-b from-amber-200/75 via-cyan-400/55 to-slate-600/80'
}

const innerToneClass = (card: AugmentRecommendationCard) => {
  if (card.recommended) return 'hex-inner-gold'
  if (card.trap) return 'hex-inner-trap'
  return 'hex-inner-default'
}

const cornerAccentClass = (card: AugmentRecommendationCard) => {
  if (card.recommended) return 'border-amber-200'
  if (card.trap) return 'border-rose-400'
  return 'border-cyan-300/70'
}

const gradeOuterClass = (grade: AugmentGrade) => {
  switch (grade) {
    case 'S':
      return 'bg-linear-to-b from-amber-100 via-amber-300 to-amber-600'
    case 'A':
      return 'bg-linear-to-b from-emerald-200 via-emerald-400 to-teal-700'
    case 'B':
      return 'bg-linear-to-b from-sky-200 via-cyan-400 to-blue-700'
    case 'C':
      return 'bg-linear-to-b from-orange-200 via-amber-400 to-orange-700'
    case 'D':
      return 'bg-linear-to-b from-rose-300 via-rose-500 to-red-900'
  }
}

const gradeInnerClass = (grade: AugmentGrade) => {
  switch (grade) {
    case 'S':
      return 'bg-linear-to-b from-amber-300 to-amber-500 text-slate-950'
    case 'A':
      return 'bg-linear-to-b from-emerald-400 to-emerald-600 text-slate-950'
    case 'B':
      return 'bg-linear-to-b from-sky-400 to-blue-600 text-slate-950'
    case 'C':
      return 'bg-linear-to-b from-amber-400 to-orange-600 text-slate-950'
    case 'D':
      return 'bg-linear-to-b from-rose-600 to-red-900 text-white'
  }
}

const handleRescan = () => {
  void advisor.scanNow()
}

const handleClosePreview = () => {
  void advisor.stopPreview()
}

const handleToggleSelected = (augmentId: number) => {
  void advisor.toggleSelectedAugment(augmentId)
}
</script>

<style scoped>
/* Chamfered Hextech card geometry (45-degree beveled corners like League client UI) */
.hex-frame {
  clip-path: polygon(
    11px 0,
    calc(100% - 11px) 0,
    100% 11px,
    100% calc(100% - 11px),
    calc(100% - 11px) 100%,
    11px 100%,
    0 calc(100% - 11px),
    0 11px
  );
}

.hex-inner {
  clip-path: polygon(
    10px 0,
    calc(100% - 10px) 0,
    100% 10px,
    100% calc(100% - 10px),
    calc(100% - 10px) 100%,
    10px 100%,
    0 calc(100% - 10px),
    0 10px
  );
}

.hex-inner-default {
  background:
    radial-gradient(120% 80% at 50% 0%, rgba(56, 189, 248, 0.16), transparent 60%),
    linear-gradient(180deg, rgba(14, 25, 42, 0.97) 0%, rgba(7, 13, 24, 0.98) 100%);
}

.hex-inner-gold {
  background:
    radial-gradient(120% 90% at 50% 0%, rgba(251, 191, 36, 0.28), transparent 65%),
    linear-gradient(180deg, rgba(31, 24, 14, 0.97) 0%, rgba(13, 16, 26, 0.98) 100%);
}

.hex-inner-trap {
  background:
    repeating-linear-gradient(
      -45deg,
      rgba(244, 63, 94, 0.08) 0px,
      rgba(244, 63, 94, 0.08) 6px,
      transparent 6px,
      transparent 12px
    ),
    linear-gradient(180deg, rgba(38, 13, 22, 0.97) 0%, rgba(14, 9, 16, 0.98) 100%);
}

/* Soft outer glow via drop-shadow so it respects clip-path bevels */
.hex-glow-gold {
  filter: drop-shadow(0 0 10px rgba(251, 191, 36, 0.45)) drop-shadow(0 6px 12px rgba(0, 0, 0, 0.65));
}

.hex-glow-trap {
  filter: drop-shadow(0 0 8px rgba(244, 63, 94, 0.35)) drop-shadow(0 6px 12px rgba(0, 0, 0, 0.65));
}

.hex-glow-default {
  filter: drop-shadow(0 6px 12px rgba(0, 0, 0, 0.65));
}

/* Hexagonal tier emblem */
.hex-grade-outer,
.hex-grade-inner {
  clip-path: polygon(50% 0%, 100% 22%, 100% 78%, 50% 100%, 0% 78%, 0% 22%);
}

/* Floating top ribbons */
.hex-ribbon-gold {
  clip-path: polygon(8px 0, calc(100% - 8px) 0, 100% 50%, calc(100% - 8px) 100%, 8px 100%, 0 50%);
  background: linear-gradient(90deg, #fde68a 0%, #f59e0b 50%, #fde68a 100%);
}

.hex-ribbon-trap {
  clip-path: polygon(8px 0, calc(100% - 8px) 0, 100% 50%, calc(100% - 8px) 100%, 8px 100%, 0 50%);
  background: linear-gradient(90deg, #e11d48 0%, #f43f5e 50%, #be123c 100%);
}

.hex-ribbon-global {
  clip-path: polygon(8px 0, calc(100% - 8px) 0, 100% 50%, calc(100% - 8px) 100%, 8px 100%, 0 50%);
  background: linear-gradient(90deg, #0e7490 0%, #0891b2 50%, #0e7490 100%);
}

/* Top centered chamfered status crest */
.hex-status-bar {
  clip-path: polygon(
    10px 0,
    calc(100% - 10px) 0,
    100% 50%,
    calc(100% - 10px) 100%,
    10px 100%,
    0 50%
  );
  filter: drop-shadow(0 4px 10px rgba(0, 0, 0, 0.6));
}

.hex-status-default {
  background: linear-gradient(
    90deg,
    rgba(10, 20, 36, 0.95),
    rgba(18, 34, 56, 0.96),
    rgba(10, 20, 36, 0.95)
  );
}

.hex-status-warn {
  background: linear-gradient(
    90deg,
    rgba(28, 22, 12, 0.96),
    rgba(48, 34, 14, 0.97),
    rgba(28, 22, 12, 0.96)
  );
}

.hex-status-danger {
  background: linear-gradient(
    90deg,
    rgba(40, 12, 20, 0.96),
    rgba(66, 16, 28, 0.97),
    rgba(40, 12, 20, 0.96)
  );
}

.hex-chip-danger {
  clip-path: polygon(6px 0, calc(100% - 6px) 0, 100% 50%, calc(100% - 6px) 100%, 6px 100%, 0 50%);
  background: linear-gradient(90deg, #e11d48, #f43f5e);
}

.hex-chip-warn {
  clip-path: polygon(6px 0, calc(100% - 6px) 0, 100% 50%, calc(100% - 6px) 100%, 6px 100%, 0 50%);
  background: linear-gradient(90deg, #fbbf24, #f59e0b);
}

.hex-diamond {
  width: 5px;
  height: 5px;
  transform: rotate(45deg);
  flex-shrink: 0;
}

.hex-corner-tl,
.hex-corner-tr {
  position: absolute;
  top: 4px;
  width: 7px;
  height: 7px;
  opacity: 0.65;
  pointer-events: none;
}

.hex-corner-tl {
  left: 9px;
  border-top: 1.5px solid;
  border-left: 1.5px solid;
}

.hex-corner-tr {
  right: 9px;
  border-top: 1.5px solid;
  border-right: 1.5px solid;
}

.hex-panel-outer {
  background:
    radial-gradient(100% 70% at 50% 0%, rgba(56, 189, 248, 0.14), transparent 60%),
    linear-gradient(180deg, rgba(13, 23, 39, 0.97) 0%, rgba(7, 12, 22, 0.98) 100%);
}
</style>
