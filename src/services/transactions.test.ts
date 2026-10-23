import { describe, expect, it } from 'vitest'
import type { Transaction } from '../types/transaction'
import { computeMonthlySpendingStats, computeMonthlySummary } from './transactions'

function tx(partial: Partial<Transaction> & Pick<Transaction, 'type' | 'amount' | 'category'>): Transaction {
  return {
    id: `${partial.type}-${partial.category}`,
    userId: 'user',
    description: partial.category,
    occurredAt: new Date(2026, 2, 15, 12).toISOString(),
    createdAt: new Date(2026, 2, 15, 12).toISOString(),
    ...partial,
  }
}

describe('transaction stats', () => {
  it('counts cash income and excludes card spend and cashback credits', () => {
    const summary = computeMonthlySummary([
      tx({ type: 'income', amount: 2000, category: 'Salary' }),
      tx({ type: 'income', amount: 50, category: 'Cashback', cashbackCredit: true }),
      tx({ type: 'expense', amount: 300, category: 'Food' }),
      tx({ type: 'expense', amount: 900, category: 'Shopping', creditCardId: 'card-1' }),
      tx({ type: 'savings', amount: 100, category: 'Savings deposit', savingsDirection: 'deposit' }),
    ])

    expect(summary.income).toBe(2000)
    expect(summary.expenses).toBe(300)
    expect(summary.savings).toBe(100)
    expect(summary.net).toBe(1600)
  })

  it('ranks spending categories by amount', () => {
    const stats = computeMonthlySpendingStats([
      tx({ type: 'expense', amount: 100, category: 'Food' }),
      tx({ type: 'bill', amount: 400, category: 'Rent' }),
      tx({ type: 'savings', amount: 999, category: 'Savings deposit', savingsDirection: 'deposit' }),
    ])

    expect(stats.total).toBe(500)
    expect(stats.categories.map((row) => row.category)).toEqual(['Rent', 'Food'])
    expect(stats.categories[0].percent).toBe(80)
  })
})
