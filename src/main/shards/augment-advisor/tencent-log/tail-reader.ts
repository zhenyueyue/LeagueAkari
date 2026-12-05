import { open, stat } from 'node:fs/promises'

export const DEFAULT_MAX_READ_BYTES = 256 * 1024
const MAX_PARTIAL_BYTES = 256 * 1024

export type TailReadResult =
  | { status: 'missing' }
  | { status: 'error'; message: string }
  | {
      status: 'ok'
      lines: string[]
      /** True when the file was rotated or truncated since the previous read. */
      reset: boolean
      /** True when more than the read budget was appended and older bytes were skipped. */
      skipped: boolean
    }

/**
 * Bounded, read-only tail of a text log.
 * - The first successful read starts at the current end of the file: history is never replayed.
 * - A shrinking file (truncation) or a new file identity (rotation) restarts at offset 0 of the
 *   new content.
 * - Each read opens the file read-only, reads at most `maxReadBytes`, and closes it again, so the
 *   writer is never blocked and no handle is held between polls.
 */
export class TailReader {
  private _position: number | null = null
  private _identity: string | null = null
  private _partial = ''

  constructor(
    private readonly _path: string,
    private readonly _maxReadBytes = DEFAULT_MAX_READ_BYTES
  ) {}

  get path() {
    return this._path
  }

  reset() {
    this._position = null
    this._identity = null
    this._partial = ''
  }

  async read(): Promise<TailReadResult> {
    let info: Awaited<ReturnType<typeof stat>>
    try {
      info = await stat(this._path)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code
      this.reset()
      return code === 'ENOENT' || code === 'ENOTDIR'
        ? { status: 'missing' }
        : { status: 'error', message: code ?? String(error) }
    }
    if (!info.isFile()) {
      this.reset()
      return { status: 'missing' }
    }

    const identity = `${info.dev}:${info.ino}:${info.birthtimeMs}`
    const size = info.size

    if (this._position === null) {
      this._position = size
      this._identity = identity
      return { status: 'ok', lines: [], reset: false, skipped: false }
    }

    let reset = false
    if (identity !== this._identity || size < this._position) {
      this._position = 0
      this._identity = identity
      this._partial = ''
      reset = true
    }

    if (size === this._position) {
      return { status: 'ok', lines: [], reset, skipped: false }
    }

    let start = this._position
    let skipped = false
    if (size - start > this._maxReadBytes) {
      start = size - this._maxReadBytes
      this._partial = ''
      skipped = true
    }

    const length = size - start
    const buffer = Buffer.alloc(length)
    let bytesRead = 0
    try {
      const handle = await open(this._path, 'r')
      try {
        while (bytesRead < length) {
          const { bytesRead: n } = await handle.read(
            buffer,
            bytesRead,
            length - bytesRead,
            start + bytesRead
          )
          if (n === 0) break
          bytesRead += n
        }
      } finally {
        await handle.close()
      }
    } catch (error) {
      return { status: 'error', message: (error as NodeJS.ErrnoException)?.code ?? String(error) }
    }

    this._position = start + bytesRead
    let text = this._partial + buffer.subarray(0, bytesRead).toString('utf8')
    const parts = text.split(/\r?\n/)
    this._partial = parts.pop() ?? ''
    if (this._partial.length > MAX_PARTIAL_BYTES) this._partial = ''
    // After skipping ahead the first piece is the tail of a line cut in half.
    if (skipped && parts.length) parts.shift()
    text = ''

    return { status: 'ok', lines: parts.filter((line) => line.length > 0), reset, skipped }
  }
}
