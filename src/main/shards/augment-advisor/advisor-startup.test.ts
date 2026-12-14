import { afterEach, describe, expect, it, vi } from 'vitest'

import { AugmentAdvisorController } from './advisor-controller'
import type { AugmentOcrExecutor } from './ocr-executor'
import { AugmentAdvisorSettings, AugmentAdvisorState } from './state'

vi.mock('@main/native', () => ({
  NATIVE_SUPPORT: { isProcessForeground: { available: false } }
}))

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

function setup(options: { supported?: boolean } = {}) {
  const state = new AugmentAdvisorState()
  const settings = new AugmentAdvisorSettings()
  const ping = deferred<boolean>()
  const executor = {
    isSupported: () => options.supported ?? true,
    checkAvailability: vi.fn(() => ping.promise),
    isGameForeground: vi.fn(async () => true as boolean | null),
    scanAugmentCards: vi.fn(async () => ({ ok: true, unchanged: true, lines: [] })),
    dispose: vi.fn(),
    resetFrameCache: vi.fn()
  }
  const tencentLog = { start: vi.fn(), stop: vi.fn() }
  const context = {
    namespace: 'test',
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    settings,
    state,
    mobxUtils: {
      reaction: vi.fn(
        (
          expr: () => unknown,
          effect: (v: unknown) => void,
          opts?: { fireImmediately?: boolean }
        ) => {
          if (opts?.fireImmediately) effect(expr())
          return () => {}
        }
      )
    },
    keyboardShortcuts: { register: vi.fn(), unregisterByTargetId: vi.fn() },
    gameClient: {
      invalidateGameClientPidCache: vi.fn(),
      isGameClientForegroundCached: vi.fn(async () => false),
      isGameClientForegroundUncached: vi.fn(async () => false),
      api: { getGameStats: vi.fn(), getAllGameData: vi.fn() }
    },
    leagueClient: { data: { gameData: { augments: {} } } },
    extraAssets: { gtimg: { kiwiAugments: [] } },
    championData: {
      settings: { preferredSource: 'arammeta', hexdataSessionCookie: '' },
      state: { availability: { sources: {} } }
    }
  }
  const controller = new AugmentAdvisorController(
    context as never,
    executor as unknown as AugmentOcrExecutor,
    tencentLog as never
  )
  return { state, settings, ping, executor, tencentLog, context, controller }
}

const flush = () => new Promise((r) => setTimeout(r, 0))

describe('AugmentAdvisorController.start OCR availability is non-blocking', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('resolves without waiting for the OCR check', async () => {
    const { controller, executor, ping } = setup()
    let resolved = false
    const started = controller.start().then(() => (resolved = true))
    await flush()
    expect(resolved).toBe(true)
    expect(executor.checkAvailability).toHaveBeenCalledTimes(1)
    ping.resolve(true)
    await started
    controller.stop()
  })

  it('starts live-client and foreground polling before the check finishes', async () => {
    const { controller, state, ping } = setup()
    await controller.start()
    expect(state.ocrAvailable).toBe(false)
    expect((controller as any)._pollTimer).not.toBeNull()
    expect((controller as any)._foregroundTimer).not.toBeNull()
    ping.resolve(true)
    await flush()
    controller.stop()
  })

  it('starts the OCR loop as soon as the check succeeds', async () => {
    const { controller, state, ping } = setup()
    state.setActiveMode('aram_mayhem')
    await controller.start()
    expect((controller as any)._ocrTimer).toBeNull()
    ping.resolve(true)
    await flush()
    expect(state.ocrAvailable).toBe(true)
    expect((controller as any)._ocrTimer).not.toBeNull()
    controller.stop()
  })

  it('does not start the OCR loop when the check reports OCR unavailable', async () => {
    const { controller, state, ping } = setup()
    state.setActiveMode('aram_mayhem')
    await controller.start()
    ping.resolve(false)
    await flush()
    expect(state.ocrAvailable).toBe(false)
    expect((controller as any)._ocrTimer).toBeNull()
    controller.stop()
  })

  it('ignores a late available result after stop()', async () => {
    const { controller, state, executor, ping } = setup()
    state.setActiveMode('aram_mayhem')
    await controller.start()
    controller.stop()
    expect(executor.dispose).toHaveBeenCalled()
    ping.resolve(true)
    await flush()
    expect(state.ocrAvailable).toBe(false)
    expect((controller as any)._ocrTimer).toBeNull()
    expect(executor.scanAugmentCards).not.toHaveBeenCalled()
  })

  it('still publishes Tencent log offers while OCR availability is unknown', async () => {
    const { controller, state, tencentLog, ping } = setup()
    await controller.start()
    expect(tencentLog.start).toHaveBeenCalled()
    expect(state.ocrAvailable).toBe(false)
    state.setActiveMode('aram_mayhem')
    ;(controller as any)._handleLogOffers({
      keys: ['1007', '1008', '1009'],
      augmentIds: [1007, 1008, 1009],
      at: Date.now()
    })
    await flush()
    expect(state.result?.offers.map((o) => o.augmentId)).toEqual([1007, 1008, 1009])
    ping.resolve(true)
    await flush()
    controller.stop()
  })
})
