import { describe, expect, it } from 'vitest'
import { getDiiIcon } from './getDiiIcon'

describe('getDiiIcon', () => {
  it.each([
    [0, 'mdi:bullhorn-variant-outline'],
    [1, 'mdi:fire-truck'],
    [2, 'mdi:ambulance'],
    [3, 'mdi:car-emergency'],
    [4, 'mdi:lifebuoy'],
    [5, 'mdi:heart-pulse'],
    [6, 'mdi:lifebuoy'],
    [9, 'mdi:helicopter'],
    [99, 'mdi:bullhorn-variant-outline'],
  ])('returns the icon for DII %s', (dii, icon) => {
    expect(getDiiIcon(dii)).toBe(icon)
  })

  it('accepts numeric strings', () => {
    expect(getDiiIcon('2')).toBe('mdi:ambulance')
  })
})
