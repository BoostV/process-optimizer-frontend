import { describe, expect, it } from 'vitest'
import { axisLabelWidth, axisTicks, dataAxisDomain } from './axis-domain'

describe('dataAxisDomain', () => {
  it('follows the data with 5% padding, rounded outward to a clean step', () => {
    // range 2.44, padded 2.248-4.932, step 0.5
    expect(dataAxisDomain([2.37, 4.81, 3.1])).toEqual([2, 5])
  })

  it('is not anchored at 0 and shows negative values', () => {
    expect(dataAxisDomain([-0.04, 0.9])).toEqual([-0.1, 1])
    expect(dataAxisDomain([-12, -3])).toEqual([-12.5, -2.5])
  })

  it('opens a small window around flat data', () => {
    expect(dataAxisDomain([4, 4])).toEqual([3.55, 4.45])
    expect(dataAxisDomain([0])).toEqual([-0.6, 0.6])
  })

  it('ignores non-finite values and returns undefined without data', () => {
    expect(dataAxisDomain([NaN, 1, Infinity, 3])).toEqual([0.8, 3.2])
    expect(dataAxisDomain([])).toBeUndefined()
  })
})

describe('axisTicks', () => {
  it('places about count ticks on round values inside the domain', () => {
    expect(axisTicks([0.25, 2.5])).toEqual([0.5, 1, 1.5, 2, 2.5])
    expect(axisTicks([-0.25, 2.5])).toEqual([0, 0.5, 1, 1.5, 2, 2.5])
    expect(axisTicks([1.5, 6.5], 4)).toEqual([2, 4, 6])
  })

  it('returns the single value for an empty domain', () => {
    expect(axisTicks([3, 3])).toEqual([3])
  })
})

describe('axisLabelWidth', () => {
  it('fits the widest label, counting a minus sign', () => {
    expect(axisLabelWidth(['-3.00', '-2.00', '-1.00'])).toBe(40)
  })

  it('keeps a minimum width for short labels', () => {
    expect(axisLabelWidth(['1', '2'])).toBe(30)
  })
})
