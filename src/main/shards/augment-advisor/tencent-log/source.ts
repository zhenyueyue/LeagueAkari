import path from 'node:path'

import {
  type TencentLogDecodeResult,
  decodeTencentLogLine,
  deriveTencentLogKey,
  isTencentRegion,
  normalizeOfferedSlots
} from './codec'
import { TailReader } from './tail-reader'

export const TENCENT_LOG_POLL_INTERVAL_MS = 500
/** Records older than this when read are not acted on (late or replayed lines). */
export const TENCENT_LOG_MAX_RECORD_AGE_MS = 45_000
/** Offers that were not refreshed for this long are considered gone. */
export const TENCENT_LOG_OFFER_TTL_MS = 60_000
/** Give up on the key after this many undecryptable records without a single success. */
const DECRYPT_FAILURES_BEFORE_FALLBACK = 3

export type TencentLogStatus =
  | 'stopped'
  | 'disabled'
  | 'unsupported-platform'
  | 'not-cn'
  | 'no-puuid'
  | 'missing'
  | 'read-error'
  | 'decrypt-failed'
  | 'unknown-format'
  | 'unknown-key'
  | 'waiting'
  | 'active'

const PRE_READ_STATUSES = new Set<TencentLogStatus>([
  'stopped',
  'disabled',
  'unsupported-platform',
  'not-cn',
  'no-puuid',
  'missing',
  'read-error'
])

export interface TencentLogOffers {
  keys: string[]
  augmentIds: number[]
  at: number
}

export interface TencentLogPick {
  index: number
  /** Null when the pick could not be tied to a known offer of this round. */
  augmentId: number | null
  at: number
}

export interface TencentLogSourceDeps {
  logger: { info: (message: string) => void; warn: (message: string) => void }
  isEnabled: () => boolean
  getRegion: () => string | null | undefined
  getPuuid: () => string | null | undefined
  /** Maps a Tencent augment key (e.g. `ARAM_BluntForce`) to our catalog id. */
  resolveKey: (key: string) => number | null
  onOffers: (offers: TencentLogOffers | null) => void
  onPicked: (pick: TencentLogPick) => void
  platform?: NodeJS.Platform
  logPath?: string | null
  now?: () => number
}

export function defaultTencentLogPath(env: NodeJS.ProcessEnv = process.env): string | null {
  const base = env.LOCALAPPDATA
  return base ? path.win32.join(base, 'icreate-sdk', 'lol', 'iCreateLogs', 'main.log') : null
}

/**
 * Optional, read-only source of exact augment offers and picks on the CN server. Whenever it cannot
 * be used (not Windows, not CN, no PUUID, file missing, key does not decrypt, unknown format or
 * augment key) it reports a status and publishes nothing, so OCR keeps working unchanged.
 */
export class TencentLogAugmentSource {
  private _timer: ReturnType<typeof setInterval> | null = null
  private _reading = false
  private _status: TencentLogStatus = 'stopped'
  private _reader: TailReader | null = null
  private _key: Buffer | null = null
  private _keyPuuid: string | null = null
  private _decryptFailures = 0
  private _decryptSuccesses = 0
  private _offers: TencentLogOffers | null = null
  private _hasRecords = false
  private readonly _warnedKeys = new Set<string>()
  private readonly _loggedStatuses = new Set<TencentLogStatus>()

  constructor(private readonly _deps: TencentLogSourceDeps) {}

  get status() {
    return this._status
  }

  /** True once valid game records were decoded this session and nothing has failed since. */
  get healthy() {
    return this._status === 'active' && this._hasRecords
  }

  get currentOffers(): TencentLogOffers | null {
    if (!this._offers) return null
    if (this._now() - this._offers.at > TENCENT_LOG_OFFER_TTL_MS) return null
    return this._offers
  }

  start() {
    if (this._timer) return
    // Keep prior decrypt successes so a soft restart between Mayhem games cannot lock us into
    // decrypt-failed after a few non-game lines (OCR may be unavailable on the machine).
    this._resetSession({ soft: this._decryptSuccesses > 0 })
    if (this._status === 'decrypt-failed') {
      this._status = 'stopped'
      this._loggedStatuses.delete('decrypt-failed')
    }
    this._timer = setInterval(() => void this.poll(), TENCENT_LOG_POLL_INTERVAL_MS)
    void this.poll()
  }

  stop() {
    if (this._timer) {
      clearInterval(this._timer)
      this._timer = null
    }
    this._resetSession()
    this._setStatus('stopped')
  }

  private _resetSession(options: { soft?: boolean } = {}) {
    this._reader?.reset()
    if (!options.soft) {
      this._decryptFailures = 0
      this._decryptSuccesses = 0
    } else {
      this._decryptFailures = 0
    }
    this._hasRecords = false
    if (this._offers) {
      this._offers = null
      this._deps.onOffers(null)
    }
  }

  private _now() {
    return this._deps.now?.() ?? Date.now()
  }

  private _setStatus(status: TencentLogStatus, detail?: string) {
    if (status === this._status) return
    this._status = status
    // Each reason is logged once per app session, so a flapping state cannot flood the log.
    if (status === 'stopped' || this._loggedStatuses.has(status)) return
    this._loggedStatuses.add(status)
    const message = `Tencent augment log source: ${status}${detail ? ` (${detail})` : ''}`
    if (status === 'active' || status === 'waiting' || status === 'disabled') {
      this._deps.logger.info(message)
    } else {
      this._deps.logger.warn(`${message}; using OCR`)
    }
  }

  private _fallback(status: TencentLogStatus, detail?: string) {
    this._setStatus(status, detail)
    if (this._offers) {
      this._offers = null
      this._deps.onOffers(null)
    }
  }

  /** One polling step; exposed for tests. */
  async poll(): Promise<void> {
    if (this._reading) return
    this._reading = true
    try {
      await this._pollOnce()
    } finally {
      this._reading = false
    }
  }

  private async _pollOnce() {
    if (!this._deps.isEnabled()) return this._fallback('disabled')
    if ((this._deps.platform ?? process.platform) !== 'win32') {
      return this._fallback('unsupported-platform')
    }
    if (!isTencentRegion(this._deps.getRegion())) return this._fallback('not-cn')
    const puuid = this._deps.getPuuid()
    if (!puuid) return this._fallback('no-puuid')
    if (puuid !== this._keyPuuid) {
      // Account switch: new key, and nothing of the previous account is reused.
      this._key = deriveTencentLogKey(puuid)
      this._keyPuuid = puuid
      this._resetSession()
      this._status = 'stopped'
    }
    if (this._status === 'decrypt-failed') return

    const logPath = this._deps.logPath === undefined ? defaultTencentLogPath() : this._deps.logPath
    if (!logPath) return this._fallback('missing', 'LOCALAPPDATA not set')
    if (!this._reader || this._reader.path !== logPath) this._reader = new TailReader(logPath)

    const result = await this._reader.read()
    if (result.status === 'missing') return this._fallback('missing')
    if (result.status === 'error') return this._fallback('read-error', result.message)
    if (result.reset) {
      // Rotation / truncation: never act on a previous file's stale offers.
      this._fallback(this._hasRecords ? 'active' : 'waiting')
    }

    if (!this._hasRecords && PRE_READ_STATUSES.has(this._status)) this._setStatus('waiting')

    for (const line of result.lines) {
      this._handleDecoded(decodeTencentLogLine(line, this._key!))
      if (this.status === 'decrypt-failed') return
    }
  }

  private _handleDecoded(decoded: TencentLogDecodeResult) {
    if (!decoded.ok) {
      if (decoded.reason === 'not-a-record') return
      if (decoded.reason === 'decrypt-failed') {
        this._decryptFailures++
        if (
          this._decryptSuccesses === 0 &&
          this._decryptFailures >= DECRYPT_FAILURES_BEFORE_FALLBACK
        ) {
          this._fallback('decrypt-failed', 'key from the current PUUID does not match')
        }
        return
      }
      this._fallback('unknown-format')
      return
    }

    if (!decoded.recognized) {
      // Valid padding but no record marker: treat like a failed decryption for key detection.
      this._handleDecoded({ ok: false, reason: 'decrypt-failed' })
      return
    }
    this._decryptSuccesses++
    if (!decoded.event) return
    if (this._now() - decoded.at > TENCENT_LOG_MAX_RECORD_AGE_MS) return

    this._hasRecords = true
    if (decoded.event.kind === 'offers') {
      const keys = normalizeOfferedSlots(decoded.event.slots)
      if (!keys) {
        // Cleared or malformed slot list: no exact offers for now.
        if (this._offers) {
          this._offers = null
          this._deps.onOffers(null)
        }
        return
      }
      const ids = keys.map((key) => this._deps.resolveKey(key))
      const unknown = keys.filter((_, index) => ids[index] === null)
      const knownIds = ids.filter((id): id is number => id !== null)
      if (unknown.length) {
        const fresh = unknown.filter((key) => !this._warnedKeys.has(key))
        fresh.forEach((key) => this._warnedKeys.add(key))
        if (fresh.length) {
          this._deps.logger.warn(
            knownIds.length
              ? `Tencent augment log source: unknown-key (${fresh.join(',')}); publishing mapped slots and leaving the rest to OCR`
              : `Tencent augment log source: unknown-key (${fresh.join(',')})`
          )
        }
      }
      if (!knownIds.length) {
        // Nothing mapped: keep OCR as the only path for this round.
        this._setStatus('unknown-key', unknown.join(','))
        if (this._offers) {
          this._offers = null
          this._deps.onOffers(null)
        }
        return
      }
      this._setStatus('active')
      // Preserve left-to-right order of mapped keys only (unknown slots are skipped so OCR can
      // still match the remaining card names without blocking the overlay).
      this._offers = {
        keys: keys.filter((_, index) => ids[index] !== null),
        augmentIds: knownIds,
        at: decoded.at
      }
      this._deps.onOffers(this._offers)
      return
    }

    // Picked: tie the index to the offers of this round.
    this._setStatus('active')
    const offers = this.currentOffers
    const augmentId = offers?.augmentIds[decoded.event.index] ?? null
    this._offers = null
    this._deps.onPicked({ index: decoded.event.index, augmentId, at: decoded.at })
  }
}
