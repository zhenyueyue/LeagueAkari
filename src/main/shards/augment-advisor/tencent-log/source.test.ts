import { appendFile, mkdtemp, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { TencentLogAugmentSource, type TencentLogSourceDeps } from './source'
import { encryptTencentLogLine, offersPayload, pickPayload } from './test-helpers'

const PUUID = 'puuid-cn-1'
const KEYS: Record<string, number> = {
  ARAM_BluntForce: 1007,
  WeaponOfDestiny: 3081,
  ARAM_InfernoTriggered: 1100
}

let dir: string
let file: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'akari-tlog-'))
  file = path.join(dir, 'main.log')
  await writeFile(
    file,
    encryptTencentLogLine(PUUID, offersPayload(['ARAM_BluntForce', 'X'])) + '\n'
  )
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

function setup(overrides: Partial<TencentLogSourceDeps> = {}) {
  const offers = vi.fn()
  const picks = vi.fn()
  const logger = { info: vi.fn(), warn: vi.fn() }
  const source = new TencentLogAugmentSource({
    logger,
    isEnabled: () => true,
    getRegion: () => 'TENCENT',
    getPuuid: () => PUUID,
    resolveKey: (key) => KEYS[key] ?? null,
    onOffers: offers,
    onPicked: picks,
    platform: 'win32',
    logPath: file,
    watchDirectory: false,
    ...overrides
  })
  return { source, offers, picks, logger }
}

const line = (payload: unknown, at = new Date(), puuid = PUUID) =>
  encryptTencentLogLine(puuid, payload, at) + '\n'

describe('TencentLogAugmentSource', () => {
  it('ignores history, then reports new offers, rerolls and the picked augment', async () => {
    const { source, offers, picks } = setup()
    await source.poll() // positions at the end; the existing line is history
    expect(offers).not.toHaveBeenCalled()
    expect(source.status).toBe('waiting')

    await appendFile(
      file,
      line(offersPayload(['ARAM_BluntForce', 'WeaponOfDestiny', 'ARAM_InfernoTriggered', '']))
    )
    await source.poll()
    expect(offers).toHaveBeenLastCalledWith(
      expect.objectContaining({ augmentIds: [1007, 3081, 1100] })
    )
    expect(source.healthy).toBe(true)

    await appendFile(file, line(offersPayload(['ARAM_InfernoTriggered', 'WeaponOfDestiny', ''])))
    await source.poll()
    expect(offers).toHaveBeenLastCalledWith(expect.objectContaining({ augmentIds: [1100, 3081] }))

    await appendFile(file, line(pickPayload(1)))
    await source.poll()
    expect(picks).toHaveBeenCalledWith(expect.objectContaining({ index: 1, augmentId: 3081 }))
    expect(source.currentOffers).toBeNull()
  })

  it('ignores stale records', async () => {
    const { source, offers } = setup()
    await source.poll()
    await appendFile(
      file,
      line(offersPayload(['ARAM_BluntForce', 'WeaponOfDestiny']), new Date(Date.now() - 60_000))
    )
    await source.poll()
    expect(offers).not.toHaveBeenCalled()
  })

  it('falls back when the server is not CN, the file is missing or the source is off', async () => {
    const notCn = setup({ getRegion: () => 'NA1' })
    await notCn.source.poll()
    expect(notCn.source.status).toBe('not-cn')

    const missing = setup({ logPath: path.join(dir, 'nope.log') })
    await missing.source.poll()
    expect(missing.source.status).toBe('missing')
    expect(missing.logger.warn).toHaveBeenCalledTimes(1)
    await missing.source.poll()
    expect(missing.logger.warn).toHaveBeenCalledTimes(1) // logged once

    const off = setup({ isEnabled: () => false })
    await off.source.poll()
    expect(off.source.status).toBe('disabled')

    const mac = setup({ platform: 'darwin' })
    await mac.source.poll()
    expect(mac.source.status).toBe('unsupported-platform')
  })

  it('skips undecryptable lines and still accepts later good offers (no session lock)', async () => {
    const { source, offers, logger } = setup()
    await source.poll()
    for (let i = 0; i < 5; i++) {
      await appendFile(
        file,
        line(offersPayload(['ARAM_BluntForce', 'WeaponOfDestiny']), new Date(), 'other')
      )
    }
    await source.poll()
    expect(source.status).not.toBe('decrypt-failed' as never)
    expect(offers).not.toHaveBeenCalled()
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('skipped undecryptable or unknown-format')
    )

    await appendFile(file, line(offersPayload(['ARAM_BluntForce', 'WeaponOfDestiny'])))
    await source.poll()
    expect(source.status).toBe('active')
    expect(offers).toHaveBeenCalledWith(
      expect.objectContaining({ augmentIds: [1007, 3081] })
    )
  })

  it('treats a missing PUUID as retryable identity-unavailable', async () => {
    let puuid: string | null = null
    const { source, offers } = setup({ getPuuid: () => puuid })
    await source.poll()
    expect(source.status).toBe('identity-unavailable')
    expect(offers).not.toHaveBeenCalled()

    puuid = PUUID
    await source.poll() // attach key + tail at EOF after identity returns
    expect(source.status).toBe('waiting')

    await appendFile(file, line(offersPayload(['ARAM_BluntForce', 'WeaponOfDestiny'])))
    await source.poll()
    expect(source.status).toBe('active')
    expect(offers).toHaveBeenCalledWith(
      expect.objectContaining({ augmentIds: [1007, 3081] })
    )
  })

  it('resets the tail on log replace without locking the source', async () => {
    const { source, offers } = setup()
    await source.poll()
    await appendFile(file, line(offersPayload(['ARAM_BluntForce', 'WeaponOfDestiny'])))
    await source.poll()
    expect(source.healthy).toBe(true)

    await unlink(file)
    await writeFile(path.join(dir, 'keep'), 'x')
    await writeFile(file, '')
    await source.poll()
    expect(source.currentOffers).toBeNull()
    expect(source.status).not.toBe('decrypt-failed' as never)

    await appendFile(file, line(offersPayload(['ARAM_InfernoTriggered', 'WeaponOfDestiny'])))
    await source.poll()
    expect(source.status).toBe('active')
    expect(offers).toHaveBeenLastCalledWith(
      expect.objectContaining({ augmentIds: [1100, 3081] })
    )
  })

  it('publishes mapped slots when some augment keys are unknown', async () => {
    const { source, offers, logger } = setup()
    await source.poll()
    await appendFile(file, line(offersPayload(['ARAM_BluntForce', 'ARAM_SomethingNew'])))
    await source.poll()
    expect(source.status).toBe('active')
    expect(offers).toHaveBeenCalledWith(
      expect.objectContaining({ keys: ['ARAM_BluntForce'], augmentIds: [expect.any(Number)] })
    )
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('ARAM_SomethingNew'))
  })

  it('falls back only when every augment key is unknown', async () => {
    const { source, offers, logger } = setup()
    await source.poll()
    await appendFile(file, line(offersPayload(['ARAM_SomethingNew', 'ARAM_AlsoNew'])))
    await source.poll()
    expect(source.status).toBe('unknown-key')
    expect(offers).not.toHaveBeenCalled()
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('ARAM_SomethingNew'))
  })

  it('clears offers when the setting is turned off', async () => {
    let enabled = true
    const { source, offers } = setup({ isEnabled: () => enabled })
    await source.poll()
    await appendFile(file, line(offersPayload(['ARAM_BluntForce', 'WeaponOfDestiny'])))
    await source.poll()
    enabled = false
    await source.poll()
    expect(offers).toHaveBeenLastCalledWith(null)
    expect(source.healthy).toBe(false)
  })
})
