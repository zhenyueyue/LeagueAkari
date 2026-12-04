import type { AugmentCatalogEntry, AugmentMatchResult, OcrPositionedLine } from './types'

const MIN_MATCH_CONFIDENCE = 0.58

/**
 * Normalizes OCR text or augment names by removing punctuation, spaces, and case differences
 * while preserving CJK characters and alphanumerics.
 */
export function normalizeAugmentText(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .trim()
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length

  const prev = new Array<number>(b.length + 1)
  const curr = new Array<number>(b.length + 1)

  for (let j = 0; j <= b.length; j++) {
    prev[j] = j
  }

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i
    const charA = a[i - 1]
    for (let j = 1; j <= b.length; j++) {
      const cost = charA === b[j - 1] ? 0 : 1
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
    }
    for (let j = 0; j <= b.length; j++) {
      prev[j] = curr[j]
    }
  }

  return prev[b.length]
}

function bigramDice(a: string, b: string): number {
  if (a === b) return 1
  if (a.length < 2 || b.length < 2) {
    return a.length === 1 && b.length === 1 && a === b ? 1 : 0
  }

  const counts = new Map<string, number>()
  for (let i = 0; i < a.length - 1; i++) {
    const gram = a.slice(i, i + 2)
    counts.set(gram, (counts.get(gram) ?? 0) + 1)
  }

  let overlap = 0
  for (let i = 0; i < b.length - 1; i++) {
    const gram = b.slice(i, i + 2)
    const count = counts.get(gram) ?? 0
    if (count > 0) {
      overlap++
      counts.set(gram, count - 1)
    }
  }

  return (2 * overlap) / (a.length - 1 + (b.length - 1))
}

function textSimilarity(query: string, candidate: string): number {
  if (!query || !candidate) return 0
  if (query === candidate) return 1

  const maxLen = Math.max(query.length, candidate.length)
  const editSim = 1 - levenshteinDistance(query, candidate) / maxLen
  const diceSim = bigramDice(query, candidate)
  let score = editSim * 0.65 + diceSim * 0.35

  // OCR often grabs a stray symbol or partial prefix/suffix around the real card title.
  if (query.length >= 2 && candidate.length >= 2) {
    if (query.includes(candidate) || candidate.includes(query)) {
      const ratio = Math.min(query.length, candidate.length) / maxLen
      score = Math.max(score, 0.72 + ratio * 0.25)
    }
  }

  return Math.min(1, Math.max(0, score))
}

/**
 * Matches a single OCR text snippet (possibly multi-line) against the augment catalog.
 */
export function matchAugmentFromText(
  rawText: string,
  catalog: readonly AugmentCatalogEntry[],
  minConfidence = MIN_MATCH_CONFIDENCE
): AugmentMatchResult | null {
  const rawLines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

  const candidates = new Set<string>()
  const whole = normalizeAugmentText(rawText)
  if (whole.length >= 2) {
    candidates.add(whole)
  }

  for (const line of rawLines) {
    const normalized = normalizeAugmentText(line)
    if (normalized.length >= 2) {
      candidates.add(normalized)
    }
  }

  if (rawLines.length >= 2) {
    for (let i = 0; i < rawLines.length - 1; i++) {
      const joined = normalizeAugmentText(`${rawLines[i]}${rawLines[i + 1]}`)
      if (joined.length >= 2) {
        candidates.add(joined)
      }
    }
  }

  if (!candidates.size) return null

  let best: AugmentMatchResult | null = null

  for (const entry of catalog) {
    for (const name of entry.names) {
      const normalizedName = normalizeAugmentText(name)
      if (!normalizedName) continue

      for (const query of candidates) {
        const confidence = textSimilarity(query, normalizedName)
        if (confidence >= minConfidence && (!best || confidence > best.confidence)) {
          best = {
            augmentId: entry.id,
            matchedName: name,
            confidence: Number(confidence.toFixed(3))
          }
          if (confidence === 1) {
            return best
          }
        }
      }
    }
  }

  return best
}

/**
 * Matches an array of OCR card snippets (typically 3 slots) while avoiding duplicate IDs
 * when multiple slots compete for the same augment.
 */
export function matchAugmentOffersFromOcrTexts(
  slotTexts: readonly string[],
  catalog: readonly AugmentCatalogEntry[],
  minConfidence = MIN_MATCH_CONFIDENCE
): Array<AugmentMatchResult | null> {
  const results = slotTexts.map((text) => matchAugmentFromText(text, catalog, minConfidence))
  const seen = new Map<number, number>()

  for (let i = 0; i < results.length; i++) {
    const current = results[i]
    if (!current) continue
    const existingIndex = seen.get(current.augmentId)
    if (existingIndex === undefined) {
      seen.set(current.augmentId, i)
      continue
    }
    const existing = results[existingIndex]!
    if (current.confidence > existing.confidence) {
      results[existingIndex] = null
      seen.set(current.augmentId, i)
    } else {
      results[i] = null
    }
  }

  return results
}

const DEFAULT_CLUSTER_X_GAP = 0.13
const MAX_AUGMENT_OFFER_SLOTS = 4

/**
 * Groups positioned OCR lines from a single horizontal capture band into card columns
 * (automatically handling both 3-card and 4-card augment selection layouts), sorted
 * left-to-right, and matches each column against the augment catalog.
 */
export function matchAugmentOffersFromOcrLines(
  lines: readonly OcrPositionedLine[],
  catalog: readonly AugmentCatalogEntry[],
  minConfidence = MIN_MATCH_CONFIDENCE
): AugmentMatchResult[] {
  const validLines = lines
    .filter((line) => line.text.trim().length > 0)
    .sort((a, b) => a.centerX - b.centerX)

  if (!validLines.length) return []

  const clusters: Array<{ centerX: number; lines: OcrPositionedLine[] }> = []

  for (const line of validLines) {
    const last = clusters[clusters.length - 1]
    if (last && Math.abs(line.centerX - last.centerX) <= DEFAULT_CLUSTER_X_GAP) {
      last.lines.push(line)
      last.centerX = last.lines.reduce((sum, item) => sum + item.centerX, 0) / last.lines.length
    } else {
      clusters.push({ centerX: line.centerX, lines: [line] })
    }
  }

  const slotTexts = clusters.map((cluster) =>
    cluster.lines
      .slice()
      .sort((a, b) => a.centerY - b.centerY)
      .map((item) => item.text.trim())
      .join('\n')
  )

  const matched = matchAugmentOffersFromOcrTexts(slotTexts, catalog, minConfidence)
  const positioned: AugmentMatchResult[] = []
  matched.forEach((item, index) => {
    if (!item) return
    positioned.push({
      ...item,
      anchorX: Number(clusters[index].centerX.toFixed(4))
    })
  })
  return positioned.slice(0, MAX_AUGMENT_OFFER_SLOTS)
}

/**
 * Infers which offered augment card the player just clicked when the selection overlay closes.
 * Uses normalized cursor coordinates within the capture band's X axis and full HUD Y axis:
 * - Card body sits roughly in y ∈ [0.16, 0.68] (excludes the bottom collapse button at y ≈ 0.76..0.82).
 * - Matches the closest card horizontally within 0.15 of the band width.
 */
export function inferPickedAugmentFromCursor(
  offers: ReadonlyArray<{ augmentId: number; anchorX: number | null }>,
  cursorBandX: number | null,
  cursorScreenY: number | null
): number | null {
  if (!offers.length || cursorBandX === null || cursorScreenY === null) {
    return null
  }
  if (cursorScreenY < 0.16 || cursorScreenY > 0.68) {
    return null
  }

  let bestId: number | null = null
  let bestDist = Number.POSITIVE_INFINITY

  for (const offer of offers) {
    if (typeof offer.anchorX !== 'number') continue
    const dist = Math.abs(cursorBandX - offer.anchorX)
    if (dist <= 0.15 && dist < bestDist) {
      bestDist = dist
      bestId = offer.augmentId
    }
  }

  return bestId
}
