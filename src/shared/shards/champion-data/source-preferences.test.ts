import { describe, expect, it } from 'vitest'

import {
  championDataSourcePreferencesSchema,
  createChampionDataSourcePreferences
} from './source-preferences'

describe('champion data source preferences', () => {
  it.each([
    { enabled: { opgg: true, qq101: true, aramkit: true, arammeta: true, haidoubang: true, hexdata: true }, requested: 'qq101', expected: 'qq101' },
    { enabled: { opgg: false, qq101: true, aramkit: true, arammeta: true, haidoubang: true, hexdata: true }, requested: 'opgg', expected: 'opgg' },
    { enabled: { opgg: false, qq101: false, aramkit: true, arammeta: true, haidoubang: true, hexdata: true }, requested: 'opgg', expected: 'opgg' },
    { enabled: { opgg: false, qq101: true, aramkit: true, arammeta: true, haidoubang: true, hexdata: true }, requested: null, expected: null }
  ])(
    'preserves the saved default independently of source enablement: $requested',
    ({ enabled, requested, expected }) => {
      expect(
        championDataSourcePreferencesSchema.parse({ enabled, defaultSource: requested })
      ).toEqual({ enabled, defaultSource: expected })
    }
  )

  it('starts with every source enabled and OP.GG as the default', () => {
    expect(
      championDataSourcePreferencesSchema.parse(createChampionDataSourcePreferences())
    ).toEqual({ enabled: { opgg: true, qq101: true, aramkit: true, arammeta: true, haidoubang: true, hexdata: true }, defaultSource: 'opgg' })
  })
})
