import { describe, expect, it, vi } from 'vitest'

import { createNetworkAxiosClient, stripCrossOriginReferrer } from './axios-client'

describe('arammeta electron fetch referrer', () => {
  it('drops a Referer whose origin is not the request URL', () => {
    const headers = new Headers({ Referer: 'https://arammeta.com/zh-cn/' })
    stripCrossOriginReferrer(
      'https://cdn.jsdelivr.net/gh/Lanternko/arammeta@main/docs/api/tier-list.json',
      headers
    )
    expect(headers.has('referer')).toBe(false)
  })

  it('keeps a same-origin Referer for the arammeta host', () => {
    const headers = new Headers({ Referer: 'https://arammeta.com/zh-cn/' })
    stripCrossOriginReferrer('https://arammeta.com/api/tier-list.json', headers)
    expect(headers.get('referer')).toBe('https://arammeta.com/zh-cn/')
  })

  it('asks Electron not to apply the default referrer policy on the arammeta session', async () => {
    const fetch = vi.fn<
      (input: string, init?: { referrerPolicy?: string; headers?: Headers }) => Promise<Response>
    >(async () => new Response('{}'))
    const client = createNetworkAxiosClient(
      { fetch } as never,
      async () => undefined,
      {},
      {
        referrerPolicy: 'no-referrer'
      }
    )

    await client.get(
      'https://cdn.jsdelivr.net/gh/Lanternko/arammeta@main/docs/api/tier-list.json',
      {
        headers: { Referer: 'https://arammeta.com/zh-cn/' }
      }
    )

    expect(fetch).toHaveBeenCalledTimes(1)
    const init = fetch.mock.calls[0][1]
    expect(init?.referrerPolicy).toBe('no-referrer')
    expect(new Headers(init?.headers).has('referer')).toBe(false)
  })
})
