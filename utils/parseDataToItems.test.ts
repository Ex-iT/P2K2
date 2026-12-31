import type { RawTimelineArray, RawTimelineObject } from '~/shared/types/websocket'
import { describe, expect, it } from 'vitest'
import { parseDataToItems } from './parseDataToItems'

const baseItem: RawTimelineObject = {
  SPI: 2612311056360302,
  DII: 2,
  LAT: 52.123,
  LON: 5.456,
  REI: 2,
  TXT: 'A1 <i name=w1 class=wb>12345</i> <span class=s>STRAAT</span> <span class=c>PLAATS</span>',
  capcodes: [
    { CPI: 123, CTT: 'MKA Ambulance' },
    { CPI: 456, CTT: '' },
  ],
}

describe('parseDataToItems', () => {
  it('maps a raw timeline object to a timeline alert', () => {
    const items = parseDataToItems([baseItem])

    expect(items).toEqual([
      {
        label: '10:56:36 31-12-26',
        title: 'A1 12345 STRAAT PLAATS',
        description: 'MKA Ambulance',
        icon: 'mdi:ambulance',
        priority: 'p1',
        lat: 52.123,
        lon: 5.456,
        timeDate: {
          time: '10:56:36',
          date: '31-12-26',
        },
      },
    ])
  })

  it('strips HTML tags from title and capcode descriptions', () => {
    const items = parseDataToItems([
      {
        ...baseItem,
        TXT: 'A1 <i name=w1 class=wb>12345</i> <span class=c>PLAATS</span>',
        capcodes: [
          {
            CPI: 1520223,
            CTT: 'MKA Haaglanden ( <i name=w3910 class=wb>Ambulance</i> <i name=w144 class=wb>15-110</i> )',
          },
        ],
      },
    ])

    expect(items[0]?.title).toBe('A1 12345 PLAATS')
    expect(items[0]?.description).toBe('MKA Haaglanden ( Ambulance 15-110 )')
  })

  it('supports null coordinates from the live feed', () => {
    const items = parseDataToItems([
      { ...baseItem, LAT: null, LON: null },
    ])

    expect(items[0]?.lat).toBeNull()
    expect(items[0]?.lon).toBeNull()
  })

  it('parses string coordinates', () => {
    const items = parseDataToItems([
      { ...baseItem, LAT: '52.5', LON: '4.25' },
    ])

    expect(items[0]?.lat).toBe(52.5)
    expect(items[0]?.lon).toBe(4.25)
  })

  it('normalizes legacy array timeline entries', () => {
    const raw: RawTimelineArray = [
      2612311056360302,
      2,
      null,
      null,
      2,
      'A2 rit',
      [
        [123, 'Legacy capcode'],
      ],
    ]

    const items = parseDataToItems([raw])

    expect(items[0]).toMatchObject({
      title: 'A2 rit',
      description: 'Legacy capcode',
      priority: 'p2',
      lat: null,
      lon: null,
    })
  })

  it.each([
    ['A0 reanimatie', 'p1'],
    ['A1 spoed', 'p1'],
    ['P 1 brand', 'p1'],
    ['Prio 1 ongeval', 'p1'],
    ['A2 rit', 'p2'],
    ['P 2 inzet', 'p2'],
    ['Prio 2 melding', 'p2'],
    ['B vervoer', 'p3'],
    ['B1 transport', 'p3'],
    ['B2 transport', 'p3'],
    ['P 3 controle', 'p3'],
    ['Prio 3 routine', 'p3'],
    ['Overige melding', ''],
  ])('detects priority for "%s" as "%s"', (TXT, priority) => {
    const items = parseDataToItems([
      { ...baseItem, TXT },
    ])

    expect(items[0]?.priority).toBe(priority)
  })
})
