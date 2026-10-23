import { describe, expect, it } from 'vitest'
import { dayDiff, daysInMonth, monthKey } from './dates'
import { roundMoney } from './roundMoney'

describe('date and money helpers', () => {
  it('builds a month key and counts February days', () => {
    expect(monthKey(2026, 2)).toBe('2026-03')
    expect(daysInMonth(2024, 1)).toBe(29)
    expect(daysInMonth(2026, 1)).toBe(28)
  })

  it('counts local calendar days and rounds to cents', () => {
    expect(dayDiff(new Date(2026, 2, 10), new Date(2026, 2, 5))).toBe(5)
    expect(roundMoney(1.005)).toBe(1)
    expect(roundMoney(10.236)).toBe(10.24)
  })
})