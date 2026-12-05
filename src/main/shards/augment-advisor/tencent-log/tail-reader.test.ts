import { appendFile, mkdtemp, rm, truncate, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { TailReader } from './tail-reader'

let dir: string
let file: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'akari-tail-'))
  file = path.join(dir, 'main.log')
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('TailReader', () => {
  it('reports a missing file', async () => {
    expect(await new TailReader(file).read()).toEqual({ status: 'missing' })
  })

  it('starts at the end of the file and returns only appended complete lines', async () => {
    await writeFile(file, 'old-1\nold-2\n')
    const reader = new TailReader(file)
    expect(await reader.read()).toMatchObject({ status: 'ok', lines: [] })

    await appendFile(file, 'new-1\r\nnew-2\nhalf')
    expect(await reader.read()).toMatchObject({ lines: ['new-1', 'new-2'], reset: false })
    await appendFile(file, '-line\n')
    expect(await reader.read()).toMatchObject({ lines: ['half-line'] })
    expect(await reader.read()).toMatchObject({ lines: [] })
  })

  it('restarts from the beginning after truncation', async () => {
    await writeFile(file, 'a\nb\nc\n')
    const reader = new TailReader(file)
    await reader.read()
    await truncate(file, 0)
    await appendFile(file, 'x\n')
    expect(await reader.read()).toMatchObject({ lines: ['x'], reset: true })
  })

  it('restarts after rotation to a new file', async () => {
    await writeFile(file, 'a much longer first file line\n')
    const reader = new TailReader(file)
    await reader.read()
    await unlink(file)
    // Keep a handle-free placeholder so the new file cannot reuse the old inode.
    await writeFile(path.join(dir, 'keep'), 'x')
    await writeFile(file, 'rotated\n')
    const result = await reader.read()
    expect(result).toMatchObject({ status: 'ok', reset: true })
    if (result.status === 'ok') expect(result.lines).toEqual(['rotated'])
  })

  it('reads at most the budget and skips the cut line', async () => {
    await writeFile(file, '')
    const reader = new TailReader(file, 64)
    await reader.read()
    const lines = Array.from({ length: 20 }, (_, i) => `line-${String(i).padStart(2, '0')}`)
    await appendFile(file, lines.join('\n') + '\n')
    const result = await reader.read()
    expect(result).toMatchObject({ status: 'ok', skipped: true })
    if (result.status === 'ok') {
      expect(result.lines.length).toBeLessThan(lines.length)
      expect(result.lines.at(-1)).toBe('line-19')
      for (const line of result.lines) expect(lines).toContain(line)
    }
  })
})
