import { describe, expect, it } from 'vitest'
import { combineRADs } from './radixUtils'

const ALL_REGIONS = {
  0: '1gp7nj3',
  1: '1ug4yd3',
  2: 'ydb931',
  3: '1pv5ur3',
  4: '3',
  5: '13vwye8',
  6: '0',
  7: '0',
  8: '0',
  9: '0',
}

const GRONINGEN = {
  0: '1gp7njy',
  5: 'qug174',
}

const FRIESLAND = {
  0: '1gp7obi',
  5: 'qug17k',
}

describe('combineRADs', () => {
  it('returns an empty map when no regions are given', () => {
    expect(combineRADs([])).toEqual({})
  })

  it('expands a single partial region to a full 10-word RAD', () => {
    expect(combineRADs([GRONINGEN])).toEqual({
      0: '1gp7njy',
      1: '0',
      2: '0',
      3: '0',
      4: '0',
      5: 'qug174',
      6: '0',
      7: '0',
      8: '0',
      9: '0',
    })
  })

  it('keeps a full all-regions RAD unchanged', () => {
    expect(combineRADs([ALL_REGIONS])).toEqual(ALL_REGIONS)
  })

  it('combines multiple regions by OR-ing their bits', () => {
    expect(combineRADs([GRONINGEN, FRIESLAND])).toEqual({
      0: '1gp7oce',
      1: '0',
      2: '0',
      3: '0',
      4: '0',
      5: 'qug180',
      6: '0',
      7: '0',
      8: '0',
      9: '0',
    })
  })
})
