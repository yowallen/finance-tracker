import { describe, expect, it } from 'vitest'
import type { SavingsGoal } from '../types/savingsGoal'
import { buildSavingsJourney } from './savingsGoals'

function goal(id: string, name: string, targetAmount: number): SavingsGoal {
  return {
    id,
    userId: 'user',
    name,
    targetAmount,
    notes: '',
    imageDataUrl: null,
    createdAt: '2026-01-01T00:00:00.000Z',
  }
}

describe('savings goals', () => {
  it('orders stops by price and marks the ones the pot already covers', () => {
    const journey = buildSavingsJourney(
      [goal('phone', 'Phone', 5000), goal('bag', 'Bag', 1000)],
      1000,
    )

    expect(journey.limit).toBe(5000)
    expect(journey.percent).toBe(20)
    expect(journey.stops.map((stop) => stop.goal.name)).toEqual(['Bag', 'Phone'])
    expect(journey.stops[0].reached).toBe(true)
    expect(journey.nextStop?.goal.name).toBe('Phone')
  })
})
