import { describe, expect, it } from 'vitest'

import { getChampionDataCapability, supportsChampionDataFeature } from './capabilities'

describe('champion data capabilities', () => {
  it('exposes the filters actually supported by each source', () => {
    expect(getChampionDataCapability('opgg', 'ranked')?.filters).toEqual([
      'region',
      'patch',
      'tier',
      'position'
    ])
    expect(getChampionDataCapability('qq101', 'ranked')?.filters).toEqual([
      'patch',
      'tier',
      'position'
    ])
    expect(getChampionDataCapability('opgg', 'aram_mayhem')?.filters).toEqual([])
    expect(getChampionDataCapability('opgg', 'arena')?.filters).toEqual(['region', 'patch'])
    expect(getChampionDataCapability('qq101', 'aram_mayhem')?.filters).toEqual([])
    expect(getChampionDataCapability('qq101', 'classic')?.filters).toEqual(['position'])
  })

  it('does not advertise regular ARAM or rune pages for QQ101 Mayhem', () => {
    expect(getChampionDataCapability('qq101', 'aram')).toBeNull()
    expect(supportsChampionDataFeature('qq101', 'aram_mayhem', 'champion-augments')).toBe(true)
    expect(supportsChampionDataFeature('qq101', 'aram_mayhem', 'item-builds')).toBe(true)
    expect(supportsChampionDataFeature('qq101', 'aram_mayhem', 'rune-pages')).toBe(false)
    expect(supportsChampionDataFeature('opgg', 'aram_mayhem', 'item-builds')).toBe(false)
    expect(supportsChampionDataFeature('qq101', 'classic', 'champion-overview')).toBe(true)
    expect(supportsChampionDataFeature('qq101', 'classic', 'champion-summary')).toBe(false)
  })

  it('advertises only the Mayhem sections each added source publishes', () => {
    expect(getChampionDataCapability('aramkit', 'ranked')).toBeNull()
    expect(getChampionDataCapability('aramkit', 'aram_mayhem')?.tierValues).toEqual(['all', 'high'])
    expect(supportsChampionDataFeature('aramkit', 'aram_mayhem', 'item-builds')).toBe(true)
    expect(supportsChampionDataFeature('aramkit', 'aram_mayhem', 'rune-pages')).toBe(false)
    expect(supportsChampionDataFeature('qq101', 'aram_mayhem', 'item-builds')).toBe(true)
    expect(supportsChampionDataFeature('qq101', 'aram_mayhem', 'ability-builds')).toBe(true)
    expect(supportsChampionDataFeature('qq101', 'aram_mayhem', 'rune-pages')).toBe(false)
    expect(getChampionDataCapability('arammeta', 'ranked')).toBeNull()
    expect(getChampionDataCapability('haidoubang', 'aram')).toBeNull()
    expect(supportsChampionDataFeature('arammeta', 'aram_mayhem', 'synergies')).toBe(true)
    expect(supportsChampionDataFeature('arammeta', 'aram_mayhem', 'rune-pages')).toBe(false)
    expect(supportsChampionDataFeature('haidoubang', 'aram_mayhem', 'item-builds')).toBe(true)
    expect(supportsChampionDataFeature('haidoubang', 'aram_mayhem', 'ability-builds')).toBe(false)
    expect(getChampionDataCapability('haidoubang', 'aram_mayhem')?.filters).toEqual(['patch'])
    expect(getChampionDataCapability('hexdata', 'aram_mayhem')?.features).toEqual(
      expect.arrayContaining(['champion-augments', 'item-builds'])
    )
    expect(supportsChampionDataFeature('hexdata', 'aram_mayhem', 'ability-builds')).toBe(false)
    expect(supportsChampionDataFeature('hexdata', 'aram_mayhem', 'summoner-spells')).toBe(false)
  })
})
