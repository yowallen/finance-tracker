import { describe, expect, it } from 'vitest'
import { toCsv } from './csv'

describe('toCsv', () => {
  it('adds a BOM and quotes cells that contain commas', () => {
    const csv = toCsv([
      ['Month', 'Balance'],
      ['Jan', '₱1,234.00'],
    ])

    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toContain('"₱1,234.00"')
    expect(csv).not.toContain('₱1,234.00,')
  })
})
