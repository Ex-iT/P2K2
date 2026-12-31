import { describe, expect, it } from 'vitest'
import { parseSpi } from './parseSpi'

describe('parseSpi', () => {
  it('parses a 16 character SPI into date, time, DII and RII', () => {
    expect(parseSpi('2612311056360302')).toEqual({
      DTT: '31-12-26',
      TME: '10:56:36',
      DII: '03',
      RII: '02',
    })
  })

  it('returns empty fields when the SPI is shorter than 16 characters', () => {
    expect(parseSpi('261231105636')).toEqual({
      DTT: '',
      TME: '',
      DII: '',
      RII: '',
    })
  })

  it('returns empty fields for an empty SPI', () => {
    expect(parseSpi('')).toEqual({
      DTT: '',
      TME: '',
      DII: '',
      RII: '',
    })
  })
})
