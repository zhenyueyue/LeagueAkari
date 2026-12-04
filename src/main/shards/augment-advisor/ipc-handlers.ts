import type { AugmentAdvisorMode } from '@shared/data-adapter/augment-advisor'

import type { AugmentAdvisorController } from './advisor-controller'
import type { AugmentAdvisorMainContext } from './context'

export class AugmentAdvisorIpcHandlers {
  constructor(
    private readonly _context: AugmentAdvisorMainContext,
    private readonly _controller: AugmentAdvisorController
  ) {}

  register() {
    this._context.ipc.onCall(this._context.namespace, 'scanNow', () => {
      return this._controller.scanNow(true)
    })

    this._context.ipc.onCall(this._context.namespace, 'setSelectedAugments', (_, ids: number[]) => {
      return this._controller.setSelectedAugments(ids)
    })

    this._context.ipc.onCall(
      this._context.namespace,
      'toggleSelectedAugment',
      (_, augmentId: number) => {
        return this._controller.toggleSelectedAugment(augmentId)
      }
    )

    this._context.ipc.onCall(this._context.namespace, 'clearOffers', () => {
      this._controller.clearOffers()
    })

    this._context.ipc.onCall(this._context.namespace, 'resetSeenAugments', () => {
      return this._controller.resetSeenAugments()
    })

    this._context.ipc.onCall(
      this._context.namespace,
      'startPreview',
      (_, mode?: AugmentAdvisorMode) => {
        return this._controller.startPreview(mode)
      }
    )

    this._context.ipc.onCall(this._context.namespace, 'stopPreview', () => {
      this._controller.stopPreview()
    })
  }
}
