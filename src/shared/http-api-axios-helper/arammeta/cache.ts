import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

export interface ArammetaStoredResponse {
  savedAt: number
  patch: string | null
  body: unknown
}

export interface ArammetaResponseCache {
  readTierList(): Promise<ArammetaStoredResponse | null>
  writeTierList(entry: ArammetaStoredResponse): Promise<void>
  readChampion(patch: string | null, championId: number): Promise<ArammetaStoredResponse | null>
  writeChampion(
    patch: string | null,
    championId: number,
    entry: ArammetaStoredResponse
  ): Promise<void>
}

function patchDirectory(patch: string | null) {
  const safe = (patch ?? 'unknown').replace(/[^0-9A-Za-z._-]/g, '_')
  return safe || 'unknown'
}

export class ArammetaFileCache implements ArammetaResponseCache {
  constructor(private readonly _root: string) {}

  async readTierList() {
    return this._read(this._tierListPath(await this._latestPatch()))
  }

  async writeTierList(entry: ArammetaStoredResponse) {
    await this._write(this._tierListPath(entry.patch), entry)
    await mkdir(this._root, { recursive: true })
    await writeFile(path.join(this._root, 'latest-patch'), entry.patch ?? 'unknown')
  }

  async readChampion(patch: string | null, championId: number) {
    const resolved = patch ?? (await this._latestPatch())
    return this._read(this._championPath(resolved, championId))
  }

  async writeChampion(patch: string | null, championId: number, entry: ArammetaStoredResponse) {
    await this._write(this._championPath(patch ?? entry.patch, championId), entry)
  }

  private _tierListPath(patch?: string | null) {
    return path.join(this._root, 'patches', patchDirectory(patch ?? null), 'tier-list.json')
  }

  private async _latestPatch() {
    try {
      const patch = (await readFile(path.join(this._root, 'latest-patch'), 'utf8')).trim()
      return patch || null
    } catch {
      return null
    }
  }

  private async _read(filePath: string) {
    try {
      const parsed = JSON.parse(await readFile(filePath, 'utf8')) as Partial<ArammetaStoredResponse>
      if (!parsed || typeof parsed.savedAt !== 'number' || !('body' in parsed)) return null
      return {
        savedAt: parsed.savedAt,
        patch: typeof parsed.patch === 'string' ? parsed.patch : null,
        body: parsed.body
      }
    } catch {
      return null
    }
  }

  private async _write(filePath: string, entry: ArammetaStoredResponse) {
    await mkdir(path.dirname(filePath), { recursive: true })
    await writeFile(filePath, JSON.stringify(entry))
  }

  private _championPath(patch: string | null, championId: number) {
    return path.join(
      this._root,
      'patches',
      patchDirectory(patch),
      'champions',
      `${championId}.json`
    )
  }
}
