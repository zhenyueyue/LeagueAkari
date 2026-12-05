import { createDecipheriv, createHash } from 'node:crypto'

/**
 * Decoder for the CN (Tencent) client-assistant log `icreate-sdk\lol\iCreateLogs\main.log`.
 *
 * Format as observed with icreate-pc-lol 0.7.0 (written from the public format description, not
 * from any other implementation):
 * - one record per line: `[YYYY-MM-DD HH:MM:SS.mmm] [level] <hex ciphertext>`; the timestamp is
 *   in the local Windows time zone;
 * - ciphertext: AES-128-CBC with PKCS#7 padding; key = UTF-8 bytes of the first 16 hex characters
 *   of sha256('10014' + puuid); IV = key;
 * - plaintext: `game-log-> ` followed by a JSON object `{ form: 'game', dwSubCmd, params }`.
 *   - dwSubCmd 693: `params.astAugments[].szAugmentName` are the offered augment keys per slot,
 *     trailing empty strings are placeholders; sent again on every reroll.
 *   - dwSubCmd 694: `params.dwAugmentIndex` is the zero-based slot the local player picked.
 *
 * Anything that does not match is rejected (fail closed) so the caller can fall back to OCR.
 */

const KEY_PREFIX = '10014'
const PLAINTEXT_MARKER = 'game-log-> '
export const MAX_TENCENT_LOG_LINE_LENGTH = 256 * 1024
const AUGMENT_KEY_PATTERN = /^[A-Za-z0-9_]{0,128}$/
const LINE_PATTERN =
  /^\[(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})\.(\d{3})\][^\n]*?\s([0-9a-fA-F]{32,})\s*$/

export const TENCENT_EVENT_OFFERS = 693
export const TENCENT_EVENT_PICKED = 694

export type TencentAugmentEvent =
  { kind: 'offers'; slots: string[] } | { kind: 'picked'; index: number }

export type TencentLogDecodeResult =
  /**
   * Decrypted. `recognized` is true only for plaintext with the expected marker (a wrong key can
   * by chance produce valid padding, but not the marker); `event` is null for other records.
   */
  | { ok: true; at: number; recognized: boolean; event: TencentAugmentEvent | null }
  | { ok: false; reason: 'not-a-record' | 'decrypt-failed' | 'unknown-format' }

export function isTencentRegion(region: string | null | undefined): boolean {
  return typeof region === 'string' && /^(TENCENT|CN|CHINA)$/i.test(region.trim())
}

export function deriveTencentLogKey(puuid: string): Buffer {
  const hex = createHash('sha256').update(`${KEY_PREFIX}${puuid}`, 'utf8').digest('hex')
  return Buffer.from(hex.slice(0, 16), 'utf8')
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

const strictUtf8 = new TextDecoder('utf-8', { fatal: true })

export function decodeTencentLogLine(line: string, key: Buffer): TencentLogDecodeResult {
  if (line.length > MAX_TENCENT_LOG_LINE_LENGTH) return { ok: false, reason: 'not-a-record' }
  const match = LINE_PATTERN.exec(line.trimEnd())
  if (!match) return { ok: false, reason: 'not-a-record' }

  const [, y, mo, d, h, mi, s, ms, hex] = match
  const at = new Date(+y, +mo - 1, +d, +h, +mi, +s, +ms).getTime()
  if (!Number.isFinite(at) || hex.length % 32 !== 0) return { ok: false, reason: 'not-a-record' }

  let text: string
  try {
    const decipher = createDecipheriv('aes-128-cbc', key, key)
    const plain = Buffer.concat([decipher.update(Buffer.from(hex, 'hex')), decipher.final()])
    text = strictUtf8.decode(plain)
  } catch {
    return { ok: false, reason: 'decrypt-failed' }
  }

  const markerAt = text.indexOf(PLAINTEXT_MARKER)
  // Decrypts with valid padding and UTF-8 but carries no marker: some other kind of log line.
  if (markerAt < 0) return { ok: true, at, recognized: false, event: null }

  let data: Record<string, unknown> | null
  try {
    data = asRecord(JSON.parse(text.slice(markerAt + PLAINTEXT_MARKER.length)))
  } catch {
    return { ok: false, reason: 'unknown-format' }
  }
  if (!data || data.form !== 'game') return { ok: true, at, recognized: true, event: null }
  if (typeof data.dwSubCmd !== 'number' || !Number.isSafeInteger(data.dwSubCmd)) {
    return { ok: false, reason: 'unknown-format' }
  }

  if (data.dwSubCmd === TENCENT_EVENT_OFFERS) {
    const list = asRecord(data.params)?.astAugments
    if (!Array.isArray(list) || list.length < 1 || list.length > 6) {
      return { ok: false, reason: 'unknown-format' }
    }
    const slots: string[] = []
    for (const item of list) {
      const name = asRecord(item)?.szAugmentName
      if (typeof name !== 'string' || !AUGMENT_KEY_PATTERN.test(name)) {
        return { ok: false, reason: 'unknown-format' }
      }
      slots.push(name)
    }
    return { ok: true, at, recognized: true, event: { kind: 'offers', slots } }
  }

  if (data.dwSubCmd === TENCENT_EVENT_PICKED) {
    const index = asRecord(data.params)?.dwAugmentIndex
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index > 5) {
      return { ok: false, reason: 'unknown-format' }
    }
    return { ok: true, at, recognized: true, event: { kind: 'picked', index } }
  }

  return { ok: true, at, recognized: true, event: null }
}

/**
 * Turns the raw 693 slot list into offered keys: trailing placeholders are dropped; a gap in the
 * middle or fewer than 2 / more than 4 cards is rejected (fall back to OCR for that round).
 */
export function normalizeOfferedSlots(slots: readonly string[]): string[] | null {
  let end = slots.length
  while (end > 0 && slots[end - 1] === '') end--
  const keys = slots.slice(0, end)
  if (keys.length < 2 || keys.length > 4 || keys.some((key) => key === '')) return null
  return keys
}
