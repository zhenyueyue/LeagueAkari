import { describe, expect, it, vi } from 'vitest'

import kiwiNames from '../../../shared/data-adapter/augment-advisor/__fixtures__/kiwi-augment-names.json'
import { AugmentAdvisorController } from './advisor-controller'
import type { AugmentOcrExecutor, AugmentOcrScanResult } from './ocr-executor'
import { AugmentAdvisorSettings, AugmentAdvisorState } from './state'

vi.mock('@main/native', () => ({
  NATIVE_SUPPORT: { isProcessForeground: { available: false } }
}))

function scan(overrides: Partial<AugmentOcrScanResult> = {}): AugmentOcrScanResult {
  return {
    ok: true,
    foundWindow: true,
    unchanged: false,
    gameForeground: true,
    lines: [],
    bandRect: { x: 100, y: 400, width: 1600, height: 120 },
    cursorBandX: null,
    cursorScreenY: null,
    durationMs: 5,
    ...overrides
  }
}

const OFFER_LINES = [
  { text: '大力', centerX: 0.17, centerY: 0.5 },
  { text: '珠光护手', centerX: 0.5, centerY: 0.5 },
  { text: '灵巧', centerX: 0.83, centerY: 0.5 }
]

function setup(scans: Array<Partial<AugmentOcrScanResult>>) {
  const state = new AugmentAdvisorState()
  const settings = new AugmentAdvisorSettings()
  const calls: Array<{ forceOcr?: boolean; ignoreFrameDiff?: boolean }> = []
  const queue = [...scans]
  const executor = {
    isSupported: () => true,
    scanAugmentCards: vi.fn(async (options) => {
      calls.push(options)
      return scan(queue.shift() ?? { unchanged: true })
    }),
    dispose: vi.fn(),
    resetFrameCache: vi.fn()
  } as unknown as AugmentOcrExecutor

  const context = {
    namespace: 'test',
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    settings,
    state,
    leagueClient: { data: { gameData: { augments: {} } } },
    extraAssets: {
      gtimg: {
        kiwiAugments: kiwiNames.map((entry) => ({
          augmentID: entry.id,
          name_cn: entry.names[0],
          name_en: entry.names[1],
          level: entry.rarity
        }))
      }
    },
    championData: {
      settings: { preferredSource: 'arammeta' },
      state: { availability: { sources: {} } }
    }
  }

  const controller = new AugmentAdvisorController(context as never, executor)
  const run = () => (controller as any)._runOcrScan('aram_mayhem', null, false) as Promise<boolean>
  return { state, calls, run, controller }
}

describe('AugmentAdvisorController OCR round handling', () => {
  it('publishes an overlay for a round containing 大力', async () => {
    const { state, run } = setup([{ lines: OFFER_LINES }])
    expect(await run()).toBe(true)
    expect(state.result?.offers.map((o) => o.augmentId)).toContain(1007)
  })

  it('still shows the overlay when only one card is recognized but the band has 2+ text columns', async () => {
    const { state, run } = setup([
      {
        lines: [
          { text: '大力', centerX: 0.17, centerY: 0.5 },
          { text: '？？？', centerX: 0.5, centerY: 0.5 },
          { text: '###', centerX: 0.83, centerY: 0.5 }
        ]
      }
    ])
    await run()
    expect(state.result?.offers).toHaveLength(1)
  })

  it('retries without the frame-diff shortcut after a miss on a static offer screen', async () => {
    const { state, calls, run } = setup([
      {
        lines: [
          { text: '大办', centerX: 0.17, centerY: 0.5 },
          { text: '?', centerX: 0.5, centerY: 0.5 }
        ]
      },
      { lines: OFFER_LINES }
    ])
    await run()
    expect(state.result).toBeNull()
    expect(calls[0].ignoreFrameDiff).toBe(false)

    await run()
    expect(calls[1].ignoreFrameDiff).toBe(true)
    expect(state.result?.offers.map((o) => o.augmentId)).toContain(1007)
  })

  it('keeps the overlay through one bad frame and clears it after two misses in a row', async () => {
    const { state, run } = setup([
      { lines: OFFER_LINES },
      { lines: [] },
      { lines: OFFER_LINES },
      { lines: [] },
      { lines: [] }
    ])
    await run()
    expect(state.result).not.toBeNull()

    await run() // one miss: overlay stays
    expect(state.result).not.toBeNull()
    await run() // recovered
    expect(state.result).not.toBeNull()

    await run() // miss 1
    expect(state.result).not.toBeNull()
    await run() // miss 2
    expect(state.result).toBeNull()
  })

  it('keeps plaque anchors still when OCR wobbles between frames', async () => {
    const wobble = OFFER_LINES.map((line, i) => ({
      ...line,
      centerX: line.centerX + (i % 2 ? 0.01 : -0.012)
    }))
    const { state, run } = setup([{ lines: OFFER_LINES }, { lines: wobble }])
    await run()
    const first = state.result!.offers.map((o) => o.anchorX)
    await run()
    expect(state.result!.offers.map((o) => o.anchorX)).toEqual(first)
  })
})
