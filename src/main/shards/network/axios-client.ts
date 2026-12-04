import axios, {
  type AxiosError,
  type AxiosInstance,
  type AxiosResponse,
  type CreateAxiosDefaults
} from 'axios'
import { Readable } from 'node:stream'
import type { ReadableStream as NodeReadableStream } from 'node:stream/web'

import type { NetworkSession } from './context'

type AxiosFetch = NonNullable<NonNullable<CreateAxiosDefaults['env']>['fetch']>

export async function closeResponseStreamBeforeRetry(error: AxiosError) {
  const body = error.response?.data
  if (body instanceof Readable) {
    body.destroy()
  }
}

function normalizeResponse(response: AxiosResponse) {
  // Chromium already decodes compressed responses. Forwarding the wire encoding/length
  // through akari:// would describe a different body to the renderer.
  if (response.headers['content-encoding']) {
    delete response.headers['content-encoding']
    delete response.headers['content-length']
  }
  if (response.config.responseType === 'stream' && response.data) {
    response.data = Readable.fromWeb(response.data as NodeReadableStream, {
      signal: response.config.signal as AbortSignal | undefined
    })
  } else if (
    response.config.responseType === 'arraybuffer' &&
    response.data instanceof ArrayBuffer
  ) {
    response.data = Buffer.from(response.data)
  }
  return response
}

export interface NetworkAxiosFetchOptions {
  /**
   * Electron cancels `session.fetch` with `net::ERR_BLOCKED_BY_CLIENT` when a
   * request carries a cross-origin Referer under the default referrer policy.
   * arammeta's jsDelivr mirror is a different origin from https://arammeta.com.
   */
  referrerPolicy?: 'no-referrer'
}

export function stripCrossOriginReferrer(url: string, headers: Headers) {
  const referer = headers.get('referer')
  if (!referer) return headers
  try {
    if (new URL(referer).origin !== new URL(url).origin) headers.delete('referer')
  } catch {
    headers.delete('referer')
  }
  return headers
}

export function createNetworkAxiosClient(
  electronSession: NetworkSession,
  waitUntilConfigured: () => Promise<void>,
  defaults: CreateAxiosDefaults = {},
  fetchOptions: NetworkAxiosFetchOptions = {}
): AxiosInstance {
  const electronFetch: AxiosFetch = async (input, init) => {
    await waitUntilConfigured()
    const url =
      input instanceof URL ? input.toString() : input instanceof Request ? input.url : input
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined)
    )
    if (fetchOptions.referrerPolicy) stripCrossOriginReferrer(url, headers)
    const nextInit = {
      ...init,
      headers,
      ...(fetchOptions.referrerPolicy ? { referrerPolicy: fetchOptions.referrerPolicy } : {})
    }
    // Axios' fetch adapter passes a Request so the abort signal stays on it.
    // Forward that Request instead of only its URL, otherwise streaming cancels lose the signal.
    if (input instanceof Request) {
      return electronSession.fetch(input, nextInit)
    }
    return electronSession.fetch(url, nextInit)
  }

  const client = axios.create({
    ...defaults,
    adapter: 'fetch',
    env: {
      ...defaults.env,
      fetch: electronFetch
    }
  })
  client.interceptors.response.use(normalizeResponse, (error) => {
    if (axios.isAxiosError(error) && error.response) normalizeResponse(error.response)
    return Promise.reject(error)
  })
  return client
}
