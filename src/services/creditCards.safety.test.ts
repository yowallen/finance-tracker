import type { Timestamp } from 'firebase/firestore'
import { describe, expect, it } from 'vitest'
import type { CreditCard } from '../types/creditCard'
import { mapDoc, projectInterest } from './creditCards'

class StubTimestamp {
  toDate(): Date {
    return new Date(2026, 0, 1)
  }
}

function card(apr: number): CreditCard {
  return {
    id: 'card-1',
    userId: 'user',
    name: 'BPI Blue',
    lastFour: '4242',
    limit: 50000,
    statementDay: 15,
    dueDay: 4,
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    apr,
  }
}

describe('credit card mapping and interest', () => {
  it('maps legacy string numbers and a single cashback rule', () => {
    const mapped = mapDoc(
      'card-1',
      {
        userId: 'user',
        name: 'BPI Blue',
        lastFour: '4242',
        limit: '20000',
        statementDay: '12',
        dueDay: '3',
        createdAt: '2026-01-02T00:00:00.000Z',
        cashbackRules: { rate: '1.5', category: 'Groceries' },
      },
      StubTimestamp as unknown as typeof Timestamp,
    )

    expect(mapped).toMatchObject({
      id: 'card-1',
      limit: 20000,
      statementDay: 12,
      dueDay: 3,
      cashbackRules: [{ rate: 1.5, categories: ['Groceries'] }],
    })
  })

  it('drops a document that has no due date', () => {
    expect(mapDoc('card-1', { userId: 'user', name: 'BPI', lastFour: '4242', limit: 1, statementDay: 1 }, StubTimestamp as unknown as typeof Timestamp)).toBeNull()
  })

  it('projects payoff from the injected date instead of the wall clock', () => {
    const asOf = new Date(2026, 0, 15)
    const projection = projectInterest(card(36), 10000, 24, 1000, asOf)

    expect(projection.projectedBalances[0]?.year).toBe(2026)
    expect(projection.totalInterestIfFixedPay).toBeGreaterThan(0)
    expect(projection.monthsToPayoffFixedPay).toBeGreaterThan(0)
    expect(projection.monthsToPayoffFixedPay).toBeLessThan(projection.monthsToPayoffMinPay)
  })

  it('returns an empty projection when the card has no APR', () => {
    const projection = projectInterest(card(0), 10000, 12, 1000, new Date(2026, 0, 1))
    expect(projection.projectedBalances).toEqual([])
    expect(projection.totalInterestIfFixedPay).toBe(0)
  })
})
