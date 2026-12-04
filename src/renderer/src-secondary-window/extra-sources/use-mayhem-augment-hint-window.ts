import { useInstance } from '@renderer-shared/shards'
import { WindowManagerRenderer } from '@renderer-shared/shards/window-manager'
import { useSecondaryWindowStore } from '@renderer-shared/shards/window-manager/store'
import { useChampionDataStore } from '@secondary-window/shards/champion-data/store'
import { watch } from 'vue'

export function useMayhemAugmentHintWindow() {
  const windowManager = useInstance(WindowManagerRenderer)
  const windowStore = useSecondaryWindowStore()
  const championDataStore = useChampionDataStore()

  let hintTookFocus = false
  let pinnedBeforeHint: boolean | null = null
  let windowWasHidden = false

  watch(
    () => championDataStore.mayhemAugmentOffers,
    (offers) => {
      const visible = Boolean(offers && offers.offers.length > 0)
      if (visible) {
        if (!hintTookFocus) {
          hintTookFocus = true
          pinnedBeforeHint = windowStore.settings.pinned
          windowWasHidden = !windowStore.show
          if (!pinnedBeforeHint) {
            void windowManager.secondaryWindow.setPinned(true)
          }
        }
        void windowManager.secondaryWindow.show(true)
        return
      }
      if (!hintTookFocus) return
      hintTookFocus = false
      if (pinnedBeforeHint === false) {
        void windowManager.secondaryWindow.setPinned(false)
      }
      pinnedBeforeHint = null
      if (windowWasHidden) {
        void windowManager.secondaryWindow.hide()
      }
      windowWasHidden = false
    }
  )
}
