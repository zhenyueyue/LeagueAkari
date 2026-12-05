import type { AugmentCatalogEntry } from './types'

export interface LcuAugmentLike {
  id: number
  nameTRA?: string | null
  rarity?: string | null
}

export interface KiwiAugmentLike {
  augmentID: number
  name_cn?: string | null
  name_en?: string | null
  desc?: string | null
  tooltip?: string | null
  level?: string | null
}

export function stripHtmlTags(raw: string | undefined | null): string {
  if (!raw) return ''
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Builds the OCR name catalog from the League client augment list (Arena/legacy ids) merged with
 * the Tencent ARAM Mayhem list (kiwi ids, zh-CN + English names).
 */
export function buildAugmentCatalog(
  lcuAugments: Iterable<LcuAugmentLike>,
  kiwiAugments: Iterable<KiwiAugmentLike> | null | undefined
): AugmentCatalogEntry[] {
  const byId = new Map<number, { names: Set<string>; description?: string; rarity?: string }>()

  for (const augment of lcuAugments) {
    const existing = byId.get(augment.id) ?? { names: new Set<string>() }
    if (augment.nameTRA) existing.names.add(augment.nameTRA)
    if (augment.rarity) existing.rarity = augment.rarity
    byId.set(augment.id, existing)
  }

  for (const augment of kiwiAugments ?? []) {
    const existing = byId.get(augment.augmentID) ?? { names: new Set<string>() }
    if (augment.name_cn) existing.names.add(augment.name_cn)
    if (augment.name_en) existing.names.add(augment.name_en)
    const desc = stripHtmlTags(augment.desc || augment.tooltip)
    if (desc) existing.description = desc
    if (!existing.rarity && augment.level) existing.rarity = augment.level
    byId.set(augment.augmentID, existing)
  }

  return [...byId.entries()].map(([id, value]) => ({
    id,
    names: [...value.names],
    description: value.description ?? null,
    rarity: value.rarity ?? null
  }))
}

/**
 * Index from Tencent augment keys (the kiwi `name_en`, e.g. `ARAM_BluntForce`, which is also what
 * the CN client-assistant log writes) to augment ids. Keys shared by several ids are dropped so an
 * ambiguous key can never pick the wrong card; lookups are exact first, then case-insensitive.
 */
export function buildTencentAugmentKeyIndex(
  kiwiAugments: Iterable<KiwiAugmentLike> | null | undefined
): (key: string) => number | null {
  const exact = new Map<string, number | null>()
  const folded = new Map<string, number | null>()
  const add = (map: Map<string, number | null>, key: string, id: number) => {
    const existing = map.get(key)
    map.set(key, existing === undefined || existing === id ? id : null)
  }
  for (const augment of kiwiAugments ?? []) {
    const key = augment.name_en?.trim()
    if (!key || !Number.isInteger(augment.augmentID) || augment.augmentID <= 0) continue
    add(exact, key, augment.augmentID)
    add(folded, key.toLowerCase(), augment.augmentID)
  }
  return (key: string) => {
    if (!key) return null
    const hit = exact.get(key)
    if (hit !== undefined) return hit
    return folded.get(key.toLowerCase()) ?? null
  }
}
