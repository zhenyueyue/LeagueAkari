import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'

import {
  decodeTencentLogLine,
  deriveTencentLogKey,
  isTencentRegion,
  normalizeOfferedSlots
} from './codec'
import { encryptTencentLogLine, offersPayload, pickPayload } from './test-helpers'

const PUUID = '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0'
const KEY = deriveTencentLogKey(PUUID)

describe('Tencent log codec', () => {
  it('derives a 16-byte key from the first 16 hex chars of sha256(10014 + puuid)', () => {
    const hex = createHash('sha256').update(`10014${PUUID}`).digest('hex')
    expect(KEY.length).toBe(16)
    expect(KEY.toString('utf8')).toBe(hex.slice(0, 16))
  })

  it('decodes an offer event with trailing placeholders', () => {
    const at = new Date(2026, 11, 5, 21, 3, 4, 567)
    const line = encryptTencentLogLine(
      PUUID,
      offersPayload(['ARAM_BluntForce', 'WeaponOfDestiny', 'ARAM_InfernoTriggered', '', '']),
      at
    )
    const result = decodeTencentLogLine(line, KEY)
    expect(result).toEqual({
      ok: true,
      at: at.getTime(),
      recognized: true,
      event: {
        kind: 'offers',
        slots: ['ARAM_BluntForce', 'WeaponOfDestiny', 'ARAM_InfernoTriggered', '', '']
      }
    })
    if (result.ok && result.event?.kind === 'offers') {
      expect(normalizeOfferedSlots(result.event.slots)).toEqual([
        'ARAM_BluntForce',
        'WeaponOfDestiny',
        'ARAM_InfernoTriggered'
      ])
    }
  })

  it('decodes the picked slot index', () => {
    const result = decodeTencentLogLine(encryptTencentLogLine(PUUID, pickPayload(2)), KEY)
    expect(result.ok && result.event).toEqual({ kind: 'picked', index: 2 })
  })

  it('accepts CRLF endings and other game records', () => {
    const line = encryptTencentLogLine(PUUID, { dwSubCmd: 696, form: 'game', params: {} })
    const result = decodeTencentLogLine(`${line}\r`, KEY)
    expect(result).toMatchObject({ ok: true, recognized: true, event: null })
  })

  it('does not decode with another account key', () => {
    const line = encryptTencentLogLine('someone-else', offersPayload(['ARAM_BluntForce', 'X']))
    const result = decodeTencentLogLine(line, KEY)
    expect(result.ok ? result.recognized : result.reason).not.toBe(true)
    if (result.ok) expect(result.event).toBeNull()
  })

  it('rejects non-records and malformed payloads', () => {
    expect(decodeTencentLogLine('random text', KEY)).toEqual({ ok: false, reason: 'not-a-record' })
    expect(decodeTencentLogLine('[2026-12-05 10:00:00.000] [info] abc', KEY)).toEqual({
      ok: false,
      reason: 'not-a-record'
    })
    expect(decodeTencentLogLine(encryptTencentLogLine(PUUID, '{not json'), KEY)).toEqual({
      ok: false,
      reason: 'unknown-format'
    })
    expect(
      decodeTencentLogLine(
        encryptTencentLogLine(PUUID, { dwSubCmd: 693, form: 'game', params: { astAugments: 'x' } }),
        KEY
      )
    ).toEqual({ ok: false, reason: 'unknown-format' })
    expect(
      decodeTencentLogLine(
        encryptTencentLogLine(PUUID, offersPayload(['ARAM_BluntForce', '<script>'])),
        KEY
      )
    ).toEqual({ ok: false, reason: 'unknown-format' })
    expect(
      decodeTencentLogLine(
        encryptTencentLogLine(PUUID, {
          dwSubCmd: 694,
          form: 'game',
          params: { dwAugmentIndex: -1 }
        }),
        KEY
      )
    ).toEqual({ ok: false, reason: 'unknown-format' })
  })

  it('normalizes offered slots and rejects gaps or odd counts', () => {
    expect(normalizeOfferedSlots(['A', 'B', '', ''])).toEqual(['A', 'B'])
    expect(normalizeOfferedSlots(['A', '', 'B'])).toBeNull()
    expect(normalizeOfferedSlots(['A', '', ''])).toBeNull()
    expect(normalizeOfferedSlots(['', '', ''])).toBeNull()
    expect(normalizeOfferedSlots(['A', 'B', 'C', 'D', 'E'])).toBeNull()
  })

  it('detects the CN server region', () => {
    expect(isTencentRegion('TENCENT')).toBe(true)
    expect(isTencentRegion('cn')).toBe(true)
    expect(isTencentRegion('NA1')).toBe(false)
    expect(isTencentRegion(null)).toBe(false)
  })
})
