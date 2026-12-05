import { describe, expect, it, vi } from 'vitest'

import kiwiNames from '../../../shared/data-adapter/augment-advisor/__fixtures__/kiwi-augment-names.json'
import pairFixture from '../../../shared/data-adapter/champion-data/__fixtures__/haidoubang-pair-synergy-86.json'
import { parseHaidoubangPairSynergy } from '../../../shared/data-adapter/champion-data/haidoubang'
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

function setup(scans: Array<Partial<AugmentOcrScanResult>>, championData?: unknown) {
  const state = new AugmentAdvisorState()
  const settings = new AugmentAdvisorSettings()
  const calls: Array<{ forceOcr?: boolean; ignoreFrameDiff?: boolean }> = []
  const queue = [...scans]
  const executor = {
    isSupported: () => true,
    isGameForeground: vi.fn(async () => true as boolean | null),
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
    gameClient: {
      invalidateGameClientPidCache: vi.fn(),
      isGameClientForegroundCached: vi.fn(async () => false),
      isGameClientForegroundUncached: vi.fn(async () => false)
    },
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
    championData: championData ?? {
      settings: { preferredSource: 'arammeta', hexdataSessionCookie: '' },
      state: { availability: { sources: {} } }
    }
  }

  const controller = new AugmentAdvisorController(context as never, executor)
  const run = (championId: number | null = null) =>
    (controller as any)._runOcrScan('aram_mayhem', championId, false) as Promise<boolean>
  return { state, calls, run, controller, executor, context }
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

  it('hides on OCR miss but keeps offers; re-shows when cards return', async () => {
    const { state, run } = setup([
      { lines: OFFER_LINES },
      { lines: [] },
      { lines: OFFER_LINES },
      { lines: [] }
    ])
    await run()
    expect(state.result).not.toBeNull()
    expect(state.selectionUiVisible).toBe(true)

    await run() // miss → hide picker overlay only
    expect(state.result).not.toBeNull()
    expect(state.selectionUiVisible).toBe(false)

    await run() // cards back → overlay can show again
    expect(state.result).not.toBeNull()
    expect(state.selectionUiVisible).toBe(true)

    await run() // hide again; offers still pending (cleared only by pick / game end)
    expect(state.result).not.toBeNull()
    expect(state.selectionUiVisible).toBe(false)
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

  it('adds real 海斗榜 联动 for owned augments and recommended items on 命运之武器', async () => {
    const details = {
      metadata: {
        source: 'arammeta',
        mode: 'aram_mayhem',
        patch: '16.23',
        dataDate: null,
        updatedAt: null
      },
      championId: 86,
      summary: {
        championId: 86,
        position: 'none',
        counterChampionIds: [],
        performance: { winRate: 0.45 }
      },
      sections: {
        augments: [
          {
            augmentId: 1029,
            tier: 1,
            rank: 1,
            rankChange: 0,
            performanceScore: null,
            popularity: null,
            bestChampionIds: [],
            performance: {
              games: 5000,
              wins: 2600,
              winRate: 0.52,
              pickRate: 0.02,
              rank: 1,
              averagePlacement: null,
              firstPlaceRate: null
            }
          }
        ],
        itemBuilds: [
          {
            slot: 'core',
            options: [
              { itemIds: [6631, 3046], performance: {} },
              { itemIds: [6631, 3031], performance: {} }
            ]
          }
        ]
      }
    }
    const championData = {
      settings: { preferredSource: 'arammeta', hexdataSessionCookie: '' },
      state: {
        availability: { sources: { arammeta: { enabled: true }, haidoubang: { enabled: true } } }
      },
      loadDetails: vi.fn(async () => ({ status: 'success', data: details })),
      loadOverview: vi.fn(async () => ({ status: 'error' })),
      loadAugmentPairSynergy: vi.fn(async () =>
        parseHaidoubangPairSynergy(pairFixture, '16.23', 86)
      )
    }
    const { state, run } = setup(
      [
        {
          lines: [
            { text: '虚幻武器', centerX: 0.17, centerY: 0.5 },
            { text: '命运之武器', centerX: 0.5, centerY: 0.5 },
            { text: '大力', centerX: 0.83, centerY: 0.5 }
          ]
        }
      ],
      championData
    )
    state.setSelectedAugmentIds([1058])
    expect(await run(86)).toBe(true)

    const ethereal = state.result!.offers.find((o) => o.augmentId === 1029)!
    expect(ethereal.pairLinks?.[0]).toMatchObject({ withAugmentId: 1058, owned: true })
    expect(ethereal.ownedPairEffect).toBeGreaterThan(0.05)

    const destiny = state.result!.offers.find((o) => o.augmentId === 3081)!
    expect(destiny.recommendedItemIds).toEqual([6631, 3046, 3031])
    expect(championData.loadAugmentPairSynergy).toHaveBeenCalledWith(
      86,
      expect.objectContaining({ augmentIds: expect.any(Array) })
    )
  })
})

describe('AugmentAdvisorController Tencent log source', () => {
  function withLog(scans: Array<Partial<AugmentOcrScanResult>>) {
    const env = setup(scans)
    const fake = {
      healthy: true,
      currentOffers: null as null | { keys: string[]; augmentIds: number[]; at: number },
      start: vi.fn(),
      stop: vi.fn()
    }
    ;(env.controller as any)._tencentLog = fake
    env.state.setActiveMode('aram_mayhem')
    env.state.setOcrAvailable(true)
    const emitOffers = (augmentIds: number[]) => {
      fake.currentOffers = { keys: augmentIds.map(String), augmentIds, at: Date.now() }
      ;(env.controller as any)._handleLogOffers(fake.currentOffers)
    }
    const emitPick = (index: number) => {
      const augmentId = fake.currentOffers?.augmentIds[index] ?? null
      fake.currentOffers = null
      ;(env.controller as any)._handleLogPick({ index, augmentId, at: Date.now() })
    }
    return { ...env, fake, emitOffers, emitPick }
  }

  const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

  it('publishes exact log offers while the game is in front, then snaps anchors from OCR', async () => {
    const { state, run, emitOffers } = withLog([
      {
        lines: [
          { text: '大力', centerX: 0.2, centerY: 0.5 },
          { text: '???', centerX: 0.5, centerY: 0.5 },
          { text: '###', centerX: 0.8, centerY: 0.5 }
        ]
      }
    ])
    state.setGameForeground(true)
    emitOffers([1007, 3081, 2005])
    await flush()
    await flush()
    expect(state.result?.detectionSource).toBe('log')
    expect(state.result?.offers.map((o) => o.augmentId)).toEqual([1007, 3081, 2005])
    expect(await run()).toBe(true)
    expect(state.result?.detectionSource).toBe('log')
    expect(state.result?.offers.map((o) => o.augmentId)).toEqual([1007, 3081, 2005])
    expect(state.result?.offers.map((o) => o.anchorX)).toEqual([0.278, 0.5, 0.723])
  })

  it('publishes log offers even when the game is not in front yet (show gated by FG)', async () => {
    const { state, emitOffers } = withLog([{ lines: OFFER_LINES }])
    state.setGameForeground(false)
    state.setOcrAvailable(true)
    emitOffers([1007, 3081, 2005])
    await flush()
    await flush()
    // Result is ready; overlay window stays hidden until gameForeground flips true.
    expect(state.result?.detectionSource).toBe('log')
    expect(state.result?.offers.map((o) => o.augmentId)).toEqual([1007, 3081, 2005])
  })

  it('remake: TerminatedInError clear then new 693 publishes without waiting for FG', async () => {
    const { state, controller, emitOffers, emitPick } = withLog([{ lines: OFFER_LINES }])
    state.setGameForeground(true)
    state.setOcrAvailable(true)
    emitOffers([1007, 3081, 2005])
    await flush()
    await flush()
    expect(state.result?.offers.map((o) => o.augmentId)).toEqual([1007, 3081, 2005])
    emitPick(1)
    expect(state.result).toBeNull()

    // Simulate end-of-game teardown (WaitingForStats / TerminatedInError).
    state.setActiveMode(null)
    state.setGameForeground(false)
    ;(controller as any)._logOffers = null

    // Next game: InProgress re-arm + 693 while FG still false (OCR loop has not edged yet).
    state.setActiveMode('aram_mayhem')
    emitOffers([1390, 2004, 1007, 3081])
    await flush()
    await flush()
    expect(state.result?.detectionSource).toBe('log')
    expect(state.result?.offers.map((o) => o.augmentId)).toEqual([1390, 2004, 1007, 3081])

    // When FG returns, overlay can show from the already-published result.
    state.setGameForeground(true)
    ;(controller as any)._onGameBecameForeground()
    expect(state.result?.offers.map((o) => o.augmentId)).toEqual([1390, 2004, 1007, 3081])
  })

  it('remake: 693 with stale fg=false triggers uncached probe → FG true (t287u)', async () => {
    const env = withLog([{ lines: OFFER_LINES }])
    const { state, controller, emitOffers } = env
    // Reach the OCR executor installed on the controller.
    const fgMock = vi.fn(async () => true as boolean | null)
    ;(controller as any)._ocrExecutor.isGameForeground = fgMock
    ;(controller as any)._ocrExecutor.isSupported = () => true
    state.setOcrAvailable(true)
    state.setActiveMode(null)
    state.setGameForeground(false)

    state.setActiveMode('aram_mayhem')
    emitOffers([1004, 1390, 2005])
    await flush()
    await flush()
    expect(state.result?.offers.map((o) => o.augmentId)).toEqual([1004, 1390, 2005])
    // Post-693 path schedules _probeForegroundNow; call it explicitly for the unit test.
    await (controller as any)._probeForegroundNow('log-693', { uncached: true })
    expect(fgMock).toHaveBeenCalled()
    expect(state.gameForeground).toBe(true)
  })


  it('hides overlay after pick and does not resurrect on FG rise without a new 693', async () => {
    const { state, controller, emitOffers, emitPick } = withLog([{ lines: OFFER_LINES }])
    state.setGameForeground(true)
    state.setOcrAvailable(true)
    emitOffers([1007, 3081, 2005])
    await flush()
    await flush()
    expect(state.selectionUiVisible).toBe(true)
    expect(state.result?.offers.length).toBe(3)

    emitPick(0)
    expect(state.result).toBeNull()
    expect(state.selectionUiVisible).toBe(false)

    // FG flap must not bring the old plaques back over combat.
    state.setGameForeground(false)
    state.setGameForeground(true)
    ;(controller as any)._onGameBecameForeground()
    await flush()
    expect(state.result).toBeNull()
    expect(state.selectionUiVisible).toBe(false)
  })

  it('OCR miss hides picker UI but keeps pending offers (toggle, not pick)', async () => {
    const { state, controller, emitOffers } = withLog([{ lines: [] }, { lines: [] }])
    state.setGameForeground(true)
    state.setOcrAvailable(true)
    emitOffers([1007, 3081, 2005])
    await flush()
    await flush()
    expect(state.selectionUiVisible).toBe(true)
    expect(state.result?.offers.map((o) => o.augmentId)).toEqual([1007, 3081, 2005])

    const hidden = await (controller as any)._runOcrScan('aram_mayhem', null, false)
    expect(hidden).toBe(false)
    // Hide only — same offers stay so a re-show can restore the overlay.
    expect(state.result?.offers.map((o) => o.augmentId)).toEqual([1007, 3081, 2005])
    expect(state.selectionUiVisible).toBe(false)
    expect((controller as any)._logOffers?.augmentIds).toEqual([1007, 3081, 2005])
  })

  it('OCR seeing cards again after hide re-shows the same pending offers', async () => {
    const { state, controller, emitOffers, calls } = withLog([
      { lines: [] },
      { lines: OFFER_LINES }
    ])
    state.setGameForeground(true)
    state.setOcrAvailable(true)
    emitOffers([1007, 3081, 2005])
    await flush()
    await flush()

    await (controller as any)._runOcrScan('aram_mayhem', null, false)
    expect(state.selectionUiVisible).toBe(false)
    expect(state.result?.offers.map((o) => o.augmentId)).toEqual([1007, 3081, 2005])

    const shown = await (controller as any)._runOcrScan('aram_mayhem', null, false)
    expect(shown).toBe(true)
    expect(state.selectionUiVisible).toBe(true)
    expect(state.result?.offers.map((o) => o.augmentId)).toEqual([1007, 3081, 2005])
    // Hunting for re-show must bypass frame-diff so empty→cards is never skipped.
    expect(calls[1].ignoreFrameDiff).toBe(true)
  })

  it('694 clears offers; FG rise and empty OCR cannot resurrect them', async () => {
    const { state, controller, emitOffers, emitPick } = withLog([
      { lines: [] },
      { lines: OFFER_LINES }
    ])
    state.setGameForeground(true)
    state.setOcrAvailable(true)
    emitOffers([1007, 3081, 2005])
    await flush()
    await flush()
    emitPick(1)
    expect(state.result).toBeNull()
    expect(state.selectionUiVisible).toBe(false)
    expect((controller as any)._logOffers).toBeNull()

    state.setGameForeground(false)
    state.setGameForeground(true)
    ;(controller as any)._onGameBecameForeground()
    await flush()
    expect(state.result).toBeNull()
    expect(state.selectionUiVisible).toBe(false)

    // Empty-map / leftover combat OCR must not bring plaques back after a real pick.
    await (controller as any)._runOcrScan('aram_mayhem', null, false)
    expect(state.result).toBeNull()
    expect(state.selectionUiVisible).toBe(false)
  })

  it('FG rise after in-game hide does not force the overlay back without OCR cards', async () => {
    const { state, controller, emitOffers } = withLog([{ lines: [] }])
    state.setGameForeground(true)
    state.setOcrAvailable(true)
    emitOffers([1007, 3081, 2005])
    await flush()
    await flush()
    ;(controller as any)._hideSelectionUi('test-toggle')
    expect(state.selectionUiVisible).toBe(false)
    expect(state.result?.offers.length).toBe(3)

    state.setGameForeground(false)
    state.setGameForeground(true)
    ;(controller as any)._onGameBecameForeground()
    await flush()
    // Offers stay pending; UI stays hidden until OCR sees the picker again.
    expect(state.selectionUiVisible).toBe(false)
    expect(state.result?.offers.map((o) => o.augmentId)).toEqual([1007, 3081, 2005])
  })


  it('flushes pending log offers when Mayhem mode engages after a stash', async () => {
    const { state, controller, emitOffers } = withLog([{ lines: OFFER_LINES }])
    state.setActiveMode(null)
    state.setGameForeground(true)
    emitOffers([1007, 3081, 2005])
    expect(state.result).toBeNull()

    state.setActiveMode('aram_mayhem')
    ;(controller as any)._flushPendingLogOffers()
    await flush()
    await flush()
    expect(state.result?.detectionSource).toBe('log')
    expect(state.result?.offers.map((o) => o.augmentId)).toEqual([1007, 3081, 2005])
  })

  it('keeps a stashed 693 across source null (rotation) so game 2 can flush', async () => {
    const { state, controller, fake, emitOffers } = withLog([{ lines: OFFER_LINES }])
    state.setActiveMode(null)
    state.setGameForeground(true)
    state.setOcrAvailable(false)
    emitOffers([1007, 3081, 2005])
    expect(state.result).toBeNull()
    expect((controller as any)._logOffers?.augmentIds).toEqual([1007, 3081, 2005])

    // Log rotation / identity pause clears the source; must not wipe the controller stash.
    fake.currentOffers = null
    ;(controller as any)._handleLogOffers(null)
    expect((controller as any)._logOffers?.augmentIds).toEqual([1007, 3081, 2005])

    state.setActiveMode('aram_mayhem')
    ;(controller as any)._flushPendingLogOffers()
    await flush()
    await flush()
    expect(state.result?.detectionSource).toBe('log')
    expect(state.result?.offers.map((o) => o.augmentId)).toEqual([1007, 3081, 2005])
  })

  it('publishes pending log offers after the game becomes foreground mid-round', async () => {
    const { state, controller, emitOffers } = withLog([{ lines: OFFER_LINES }])
    state.setGameForeground(false)
    emitOffers([1007, 3081, 2005])
    expect(state.result).toBeNull()

    state.setGameForeground(true)
    ;(controller as any)._onGameBecameForeground()
    await flush()
    await flush()
    expect(state.result?.detectionSource).toBe('log')
    expect(state.result?.offers.map((o) => o.augmentId)).toEqual([1007, 3081, 2005])
  })

  it('updates immediately on a logged reroll and records the logged pick', async () => {
    const { state, run, emitOffers, emitPick } = withLog([{ lines: OFFER_LINES }])
    emitOffers([1007, 3081, 2005])
    await run()
    emitOffers([1007, 3081, 2004])
    await flush()
    await flush()
    expect(state.result?.offers.map((o) => o.augmentId)).toEqual([1007, 3081, 2004])

    emitPick(1)
    expect(state.selectedAugmentIds).toContain(3081)
    expect(state.result).toBeNull()
    // The closing panel is not re-read right after the pick.
    expect(await run()).toBe(false)
  })

  it('falls back to OCR when there are no log offers', async () => {
    const { state, run } = withLog([{ lines: OFFER_LINES }])
    await run()
    expect(state.result?.detectionSource).toBe('ocr')
  })

  it('does not guess the pick from the cursor while the log is healthy', async () => {
    const { state, run, emitOffers } = withLog([
      { lines: [], cursorBandX: 0.17, cursorScreenY: 0.5 },
      { lines: [] }
    ])
    state.setGameForeground(true)
    emitOffers([1007, 3081, 2005])
    await flush()
    await flush()
    expect(state.selectionUiVisible).toBe(true)
    expect(state.result?.offers.map((o) => o.augmentId)).toEqual([1007, 3081, 2005])

    await run() // miss with cursor over a card → hide only, never invent a pick
    expect(state.selectionUiVisible).toBe(false)
    expect(state.result?.offers.map((o) => o.augmentId)).toEqual([1007, 3081, 2005])
    expect(state.selectedAugmentIds).toEqual([])

    await run() // still hidden / pending; still no cursor guess
    expect(state.selectedAugmentIds).toEqual([])
    expect(state.result?.offers.map((o) => o.augmentId)).toEqual([1007, 3081, 2005])
  })
})

describe('AugmentAdvisorController OCR slot hysteresis', () => {
  it('keeps a card one read missed and needs two reads to swap a slot', async () => {
    const { state, run } = setup([
      { lines: OFFER_LINES },
      { lines: OFFER_LINES.filter((line) => line.text !== '灵巧') },
      {
        lines: [OFFER_LINES[0], OFFER_LINES[1], { text: '扳机炼狱', centerX: 0.83, centerY: 0.5 }]
      },
      { lines: [OFFER_LINES[0], OFFER_LINES[1], { text: '扳机炼狱', centerX: 0.83, centerY: 0.5 }] }
    ])
    await run()
    const first = state.result!.offers.map((o) => o.augmentId)
    expect(first).toHaveLength(3)
    await run()
    expect(state.result!.offers.map((o) => o.augmentId)).toEqual(first)
    await run()
    expect(state.result!.offers.map((o) => o.augmentId)).toEqual(first)
    await run()
    expect(state.result!.offers.map((o) => o.augmentId)).toContain(2005)
  })
})

it('pins four-card plaques to the measured band slot centers', async () => {
  const lines = [
    { text: '大力', centerX: 0.12, centerY: 0.5 },
    { text: '珠光护手', centerX: 0.37, centerY: 0.5 },
    { text: '灵巧', centerX: 0.62, centerY: 0.5 },
    { text: '扳机炼狱', centerX: 0.87, centerY: 0.5 }
  ]
  const { state, run } = setup([{ lines }])
  await run()
  expect(state.result?.offers).toHaveLength(4)
  expect(state.result?.offers.map((o) => o.anchorX)).toEqual([0.166, 0.389, 0.611, 0.834])
})
