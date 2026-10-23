import { describe, expect, it } from 'vitest'
import type { Transaction } from '../types/transaction'
import { computeRunningBalanceForMonth } from './balanceOutlook'

function tx(partial: Partial<Transaction> & Pick<Transaction, 'type' | 'amount'>): Transaction {
  return {
    id: partial.id ?? partial.type,
    userId: 'user',
    category: 'Other',
    description: partial.type,
    occurredAt: new Date(2026, 2, 15, 12).toISOString(),
    createdAt: new Date(2026, 2, 15, 12).toISOString(),
    ...partial,
  }
}

describe('balance outlook', () => {
  it('keeps card charges off the cash running balance', () => {
    const balance = computeRunningBalanceForMonth(
      [],
      [
        tx({ type: 'income', amount: 1000 }),
        tx({ id: 'cash', type: 'expense', amount: 200 }),
        tx({ id: 'card', type: 'expense', amount: 500, creditCardId: 'card-1' }),
      ],
      2026,
      2,
    )

    expect(balance.income).toBe(1000)
    expect(balance.expenses).toBe(200)
    expect(balance.monthNet).toBe(800)
    expect(balance.runningBalance).toBe(800)
  })
})
