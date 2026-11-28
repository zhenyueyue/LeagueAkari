export function resolveChampionDataTierSelection(input: {
  capabilityTierValues: readonly string[] | undefined
  persistedTier: string
  rememberedTier: string | undefined
  requestedTier: string | undefined
}) {
  if (!input.capabilityTierValues?.length) {
    return {
      queryTier: input.requestedTier ?? input.persistedTier,
      rememberForSource: false
    }
  }

  const candidate = input.requestedTier ?? input.rememberedTier ?? input.persistedTier
  return {
    queryTier: input.capabilityTierValues.includes(candidate)
      ? candidate
      : input.capabilityTierValues[0],
    rememberForSource: true
  }
}
