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
 * - A shrinking file (truncation) or a new file identity (rotation) re-attaches to a *recent
 *   window* near EOF (not the start of a possibly huge historical file), discards a partial
 *   first line, and does not replay old events.
 * - Each read opens the file read-only, reads at most `maxReadBytes`, and closes it again, so the
 *   writer is never blocked and no handle is held between polls.
 */
export class TailReader {
  private _position: number | null = null
  private _identity: string | null = null
  private _partial = ''
  /** After a mid-file reattach, the first split fragment is not a complete line. */
  private _dropFirstFragment = false
  /** Bytes immediately before `_position` on the last successful read (detect silent overwrite). */
  private _stamp: Buffer | null = null
  private static readonly STAMP_BYTES = 32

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
    this._dropFirstFragment = false
    this._stamp = null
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
      this._dropFirstFragment = false
      this._stamp = null
      return { status: 'ok', lines: [], reset: false, skipped: false }
    }

    let reset = false
    let handle: Awaited<ReturnType<typeof open>> | null = null
    try {
      handle = await open(this._path, 'r')

      // Content at the previous EOF no longer matches → file was overwritten in place.
      if (
        !reset &&
        this._stamp &&
        this._stamp.length > 0 &&
        this._position >= this._stamp.length &&
        size >= this._position
      ) {
        const probe = Buffer.alloc(this._stamp.length)
        const { bytesRead: n } = await handle.read(
          probe,
          0,
          this._stamp.length,
          this._position - this._stamp.length
        )
        if (n !== this._stamp.length || !probe.equals(this._stamp)) {
          reset = true
        }
      }

      if (identity !== this._identity || size < this._position || reset) {
        // Replaced / truncated / content mismatch: attach near EOF; never replay history.
        const window = Math.min(this._maxReadBytes, size)
        this._position = size - window
        this._identity = identity
        this._partial = ''
        this._dropFirstFragment = this._position > 0
        this._stamp = null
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
        this._dropFirstFragment = true
      }

      const length = size - start
      const buffer = Buffer.alloc(length)
      let bytesRead = 0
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

      this._position = start + bytesRead
      // Remember trailing bytes so a silent overwrite at the same size is detected next poll.
      const stampLen = Math.min(TailReader.STAMP_BYTES, bytesRead)
      this._stamp = stampLen > 0 ? Buffer.from(buffer.subarray(bytesRead - stampLen, bytesRead)) : null

      let text = this._partial + buffer.subarray(0, bytesRead).toString('utf8')
      const parts = text.split(/\r?\n/)
      this._partial = parts.pop() ?? ''
      if (this._partial.length > MAX_PARTIAL_BYTES) this._partial = ''
      if ((skipped || this._dropFirstFragment) && parts.length) {
        parts.shift()
        this._dropFirstFragment = false
      }
      text = ''

      return { status: 'ok', lines: parts.filter((line) => line.length > 0), reset, skipped }
    } catch (error) {
      return { status: 'error', message: (error as NodeJS.ErrnoException)?.code ?? String(error) }
    } finally {
      if (handle) {
        try {
          await handle.close()
        } catch {
          // ignore
        }
      }
    }
  }
}
