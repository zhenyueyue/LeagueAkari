import type { AxiosInstance } from 'axios'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

import { ArammetaFileCache } from './cache'
import {
  ARAMMETA_ORIGINS,
  ArammetaHttpApiAxiosHelper,
  arammetaRouteSequence,
  isArammetaBlockedByClient
} from './index'

const tierList = {
  patch_prefix: '16.23',
  champs: { '157': { wr: 0.55, g: 10, pairs: [] } },
  augs: {}
}

function client(responder: (url: string) => Promise<unknown> | unknown) {
  return {
    get: vi.fn(async (url: string) => ({ data: await responder(url) }))
  } as unknown as AxiosInstance
}

describe('arammeta requests', () => {
  it('does not retry a request Electron already cancelled', async () => {
    const blocked = Object.assign(new Error('net::ERR_BLOCKED_BY_CLIENT'), {
      cause: 'net::ERR_BLOCKED_BY_CLIENT'
    })
    const direct = client(() => {
      throw blocked
    })
    const proxy = client(() => tierList)
    const helper = new ArammetaHttpApiAxiosHelper(
      { direct, proxy },
      null,
      () => 'direct-first',
      () => 0,
      async () => undefined
    )

    const result = await helper.getTierList()
    expect(result.champions[0].championId).toBe(157)
    expect(isArammetaBlockedByClient(blocked)).toBe(true)
    expect(direct.get).toHaveBeenCalledTimes(ARAMMETA_ORIGINS.length)
    expect(proxy.get).toHaveBeenCalledTimes(1)
  })

  it('tries a direct connection before the app proxy', async () => {
    const direct = client((url) => {
      if (url.startsWith('https://arammeta.com')) return tierList
      throw new Error('mirror should not be needed')
    })
    const proxy = client(() => {
      throw new Error('proxy should not be used')
    })
    const helper = new ArammetaHttpApiAxiosHelper(
      { direct, proxy },
      null,
      () => 'direct-first',
      () => 0,
      async () => undefined
    )

    const result = await helper.getTierList()
    expect(result.patch).toBe('16.23')
    expect(result.cached).toBe(false)
    expect(direct.get).toHaveBeenCalledTimes(1)
    expect(proxy.get).not.toHaveBeenCalled()
    expect(arammetaRouteSequence('proxy-first')).toEqual(['proxy', 'direct'])
  })

  it('uses the proxy after direct fails, then a saved copy when both fail', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'arammeta-'))
    const cache = new ArammetaFileCache(directory)
    await cache.writeTierList({ savedAt: 0, patch: '16.23', body: tierList })
    const direct = client(() => {
      throw new Error('direct down')
    })
    const proxy = client(() => {
      throw new Error('proxy down')
    })
    const helper = new ArammetaHttpApiAxiosHelper(
      { direct, proxy },
      cache,
      () => 'direct-first',
      () => ARAMMETA_NOW,
      async () => undefined
    )

    const result = await helper.getTierList()
    expect(result.cached).toBe(true)
    expect(result.champions[0].championId).toBe(157)
    expect(direct.get).toHaveBeenCalled()
    expect(proxy.get).toHaveBeenCalled()
    const saved = await readFile(path.join(directory, 'latest-patch'), 'utf8')
    expect(saved).toBe('16.23')
  })
})

const ARAMMETA_NOW = 60 * 60 * 1000
