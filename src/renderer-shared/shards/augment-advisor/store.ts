import type { AugmentAdvisorMode, AugmentAdvisorResult } from '@shared/data-adapter/augment-advisor'
import { defineStore } from 'pinia'
import { ref, shallowReactive, shallowRef } from 'vue'

export const useAugmentAdvisorStore = defineStore('shard:augment-advisor-renderer', () => {
  const settings = shallowReactive({
    enabled: true,
    autoOcrEnabled: true,
    tencentLogEnabled: true,
    ocrPollIntervalMs: 2500,
    autoShowOverlay: true,
    scanShortcut: 'Alt+X' as string | null
  })

  const activeMode = ref<AugmentAdvisorMode | null>(null)
  const championId = ref<number | null>(null)
  const selectedAugmentIds = shallowRef<number[]>([])
  const seenAugmentIds = shallowRef<number[]>([])
  const result = shallowRef<AugmentAdvisorResult | null>(null)
  const isScanning = ref(false)
  const ocrAvailable = ref(false)
  const previewActive = ref(false)
  const lastOcrDurationMs = ref<number | null>(null)
  const lastError = ref<string | null>(null)

  return {
    settings,
    activeMode,
    championId,
    selectedAugmentIds,
    seenAugmentIds,
    result,
    isScanning,
    ocrAvailable,
    previewActive,
    lastOcrDurationMs,
    lastError
  }
})
