import { watch, type FSWatcher } from 'node:fs'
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
/** How often we re-read summoner PUUID / rebuild the decrypt key when needed. */
export const TENCENT_LOG_IDENTITY_REFRESH_MS = 15_000
/** Records older than this when read are not acted on (late or replayed lines). */
export const TENCENT_LOG_MAX_RECORD_AGE_MS = 45_000
/** Offers that were not refreshed for this long are considered gone. */
export const TENCENT_LOG_OFFER_TTL_MS = 60_000

export type TencentLogStatus =
  | 'stopped'
  | 'disabled'
  | 'unsupported-platform'
  | 'not-cn'
  | 'identity-unavailable'
  | 'no-puuid'
  | 'missing'
  | 'read-error'
  | 'unknown-format'
  | 'unknown-key'
  | 'waiting'
  | 'active'

const PRE_READ_STATUSES = new Set<TencentLogStatus>([
  'stopped',
  'disabled',
  'unsupported-platform',
  'not-cn',
  'identity-unavailable',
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
  /** Disable directory watching in tests (poll-only). */
  watchDirectory?: boolean
}

export function defaultTencentLogPath(env: NodeJS.ProcessEnv = process.env): string | null {
  const base = env.LOCALAPPDATA
  return base ? path.win32.join(base, 'icreate-sdk', 'lol', 'iCreateLogs', 'main.log') : null
}

/**
 * Optional, read-only source of exact augment offers and picks on the CN server.
 *
 * Bad or undecryptable lines are skipped; they never lock the reader for the session.
 * Missing PUUID is retryable. Log rotation / truncation resets the tail without replaying
 * history. Directory watch (when available) wakes the poller when `main.log` is replaced.
 */
export class TencentLogAugmentSource {
  private _timer: ReturnType<typeof setInterval> | null = null
  private _reading = false
  private _status: TencentLogStatus = 'stopped'
  private _reader: TailReader | null = null
  private _dirWatcher: FSWatcher | null = null
  private _watchedDir: string | null = null
  private _key: Buffer | null = null
  private _keyPuuid: string | null = null
  private _lastIdentityRefreshAt = 0
  private _offers: TencentLogOffers | null = null
  private _hasRecords = false
  private _decryptSkipLogged = false
  private readonly _warnedKeys = new Set<string>()
  private readonly _loggedStatuses = new Set<TencentLogStatus>()

  constructor(private readonly _deps: TencentLogSourceDeps) {}

  get status() {
    return this._status
  }

  /** True once valid game records were decoded and the source is actively reading. */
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
    this._resetSession({ keepKey: true })
    this._timer = setInterval(() => void this.poll(), TENCENT_LOG_POLL_INTERVAL_MS)
    void this.poll()
  }

  stop() {
    if (this._timer) {
      clearInterval(this._timer)
      this._timer = null
    }
    this._stopDirWatcher()
    this._resetSession()
    this._setStatus('stopped')
  }

  private _resetSession(options: { keepKey?: boolean } = {}) {
    this._reader?.reset()
    this._hasRecords = false
    this._decryptSkipLogged = false
    if (!options.keepKey) {
      this._key = null
      this._keyPuuid = null
      this._lastIdentityRefreshAt = 0
    }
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
    if (
      status === 'active' ||
      status === 'waiting' ||
      status === 'disabled' ||
      status === 'identity-unavailable'
    ) {
      this._deps.logger.info(message)
    } else {
      this._deps.logger.warn(`${message}; using OCR when needed`)
    }
  }

  private _clearOffersOnly() {
    if (this._offers) {
      this._offers = null
      this._deps.onOffers(null)
    }
  }

  private _pauseForIdentity(detail?: string) {
    this._key = null
    this._keyPuuid = null
    this._clearOffersOnly()
    this._setStatus('identity-unavailable', detail)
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
    if (!this._deps.isEnabled()) {
      this._clearOffersOnly()
      this._stopDirWatcher()
      return this._setStatus('disabled')
    }
    if ((this._deps.platform ?? process.platform) !== 'win32') {
      this._clearOffersOnly()
      return this._setStatus('unsupported-platform')
    }
    if (!isTencentRegion(this._deps.getRegion())) {
      this._clearOffersOnly()
      return this._setStatus('not-cn')
    }

    if (!this._refreshIdentityIfNeeded()) return

    const logPath = this._deps.logPath === undefined ? defaultTencentLogPath() : this._deps.logPath
    if (!logPath) {
      this._clearOffersOnly()
      return this._setStatus('missing', 'LOCALAPPDATA not set')
    }
    if (!this._reader || this._reader.path !== logPath) {
      this._reader = new TailReader(logPath)
      this._ensureDirWatcher(path.dirname(logPath), path.basename(logPath))
    }

    const result = await this._reader.read()
    if (result.status === 'missing') {
      this._clearOffersOnly()
      return this._setStatus('missing')
    }
    if (result.status === 'error') {
      this._clearOffersOnly()
      return this._setStatus('read-error', result.message)
    }
    if (result.reset) {
      // Rotation / truncation: drop stale offers; wait for fresh records (no session lock).
      this._clearOffersOnly()
      this._hasRecords = false
      if (this._status === 'active') this._setStatus('waiting', 'log rotated or truncated')
    }

    if (!this._hasRecords && PRE_READ_STATUSES.has(this._status)) this._setStatus('waiting')

    for (const line of result.lines) {
      this._handleDecoded(decodeTencentLogLine(line, this._key!))
    }
  }

  /**
   * Returns false when identity is unavailable (caller should stop this poll).
   * Rebuilds the AES key when PUUID changes.
   */
  private _refreshIdentityIfNeeded(): boolean {
    const now = this._now()
    const due =
      !this._key ||
      !this._keyPuuid ||
      now - this._lastIdentityRefreshAt >= TENCENT_LOG_IDENTITY_REFRESH_MS

    if (!due) return true

    this._lastIdentityRefreshAt = now
    const puuid = this._deps.getPuuid()?.trim() || null
    if (!puuid) {
      // Transient: keep polling; do not lock the session as a permanent key mismatch.
      this._pauseForIdentity('summoner PUUID not available yet')
      return false
    }

    if (puuid !== this._keyPuuid) {
      const hadPreviousKey = Boolean(this._keyPuuid)
      this._key = deriveTencentLogKey(puuid)
      this._keyPuuid = puuid
      this._hasRecords = false
      this._decryptSkipLogged = false
      this._clearOffersOnly()
      // Only re-attach when switching accounts. First-time identity must not seek past lines
      // that arrived while we were waiting for a PUUID.
      if (hadPreviousKey) {
        this._reader?.reset()
        if (this._status !== 'stopped' && this._status !== 'disabled') {
          this._setStatus('waiting', 'PUUID changed; decrypt key refreshed')
        }
      }
    } else if (!this._key) {
      this._key = deriveTencentLogKey(puuid)
    }

    return true
  }

  private _ensureDirWatcher(dir: string, fileName: string) {
    if (this._deps.watchDirectory === false) return
    if (this._dirWatcher && this._watchedDir === dir) return
    this._stopDirWatcher()
    try {
      this._dirWatcher = watch(dir, { persistent: false }, (_event, changed) => {
        if (changed && changed !== fileName) return
        void this.poll()
      })
      this._watchedDir = dir
      this._dirWatcher.on('error', () => {
        this._stopDirWatcher()
      })
    } catch {
      this._stopDirWatcher()
    }
  }

  private _stopDirWatcher() {
    if (this._dirWatcher) {
      try {
        this._dirWatcher.close()
      } catch {
        // ignore
      }
      this._dirWatcher = null
    }
    this._watchedDir = null
  }

  private _handleDecoded(decoded: TencentLogDecodeResult) {
    if (!decoded.ok) {
      // Skip non-records and undecryptable / unknown-format lines; never lock the reader.
      if (decoded.reason === 'decrypt-failed' || decoded.reason === 'unknown-format') {
        if (!this._decryptSkipLogged) {
          this._decryptSkipLogged = true
          this._deps.logger.warn(
            'Tencent augment log source: skipped undecryptable or unknown-format line(s); keeping reader active'
          )
        }
      }
      return
    }

    if (!decoded.recognized) {
      // Valid PKCS padding without our marker — not our record; keep going.
      return
    }
    if (!decoded.event) return
    if (this._now() - decoded.at > TENCENT_LOG_MAX_RECORD_AGE_MS) return

    this._hasRecords = true
    if (decoded.event.kind === 'offers') {
      const keys = normalizeOfferedSlots(decoded.event.slots)
      if (!keys) {
        this._clearOffersOnly()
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
        this._setStatus('unknown-key', unknown.join(','))
        this._clearOffersOnly()
        return
      }
      this._setStatus('active')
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
