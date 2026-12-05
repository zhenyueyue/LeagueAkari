import { createCipheriv } from 'node:crypto'

import { deriveTencentLogKey } from './codec'

/** Test-only: builds a synthetic encrypted log line in the documented format. */
export function encryptTencentLogLine(
  puuid: string,
  payload: unknown,
  at = new Date(),
  options: { marker?: string; level?: string } = {}
): string {
  const key = deriveTencentLogKey(puuid)
  const cipher = createCipheriv('aes-128-cbc', key, key)
  const text = `${options.marker ?? 'game-log-> '}${typeof payload === 'string' ? payload : JSON.stringify(payload)}`
  const hex = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]).toString('hex')
  const pad = (n: number, width = 2) => String(n).padStart(width, '0')
  const stamp =
    `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ` +
    `${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}.${pad(at.getMilliseconds(), 3)}`
  return `[${stamp}] [${options.level ?? 'info'}] ${hex}`
}

export function offersPayload(names: string[]) {
  return {
    dwSubCmd: 693,
    form: 'game',
    params: { astAugments: names.map((szAugmentName, i) => ({ szAugmentName, chSpellSlot: i })) }
  }
}

export function pickPayload(index: number) {
  return { dwSubCmd: 694, form: 'game', params: { dwAugmentIndex: index } }
}
