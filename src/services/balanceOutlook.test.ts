import { describe, expect, it } from 'vitest'
import type { Transaction } from '../types/transaction'
import { computeRunningBalanceForDay, computeRunningBalanceForMonth } from './balanceOutlook'
import type { CreditCardPaymentBill } from './creditCardBills'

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

  it('credit card statement does not reduce running balance until payment is recorded', () => {
    const cardBill: CreditCardPaymentBill = {
      id: 'cc',
      cardId: 'card-1',
      cardName: 'Amore',
      lastFour: '5877',
      amount: 10000,
      minimumPayment: 500,
      dueDate: new Date(2026, 2, 5),
      scheduledDueDate: new Date(2026, 2, 5),
      dueDay: 5,
      category: 'Credit card payment',
      statementDate: new Date(2026, 1, 16),
    }
    const income = tx({ type: 'income', amount: 20000, occurredAt: new Date(2026, 2, 1, 12).toISOString() })
    const minimum: Transaction = {
      ...tx({ type: 'bill', amount: 500, id: 'min' }),
      occurredAt: new Date(2026, 2, 5, 12).toISOString(),
      creditCardId: 'card-1',
      creditCardPayment: true,
    }

    // Day 4 (before due): full income available
    expect(computeRunningBalanceForDay([], [income], 2026, 2, 4, [cardBill])).toBe(20000)
    // Day 5 (due date, no payment): still full income - statement doesn't hold back cash
    expect(computeRunningBalanceForDay([], [income], 2026, 2, 5, [cardBill])).toBe(20000)
    // Day 5 (due date, with payment): income minus actual payment
    expect(computeRunningBalanceForDay([], [income, minimum], 2026, 2, 5, [cardBill])).toBe(19500)
  })
})
