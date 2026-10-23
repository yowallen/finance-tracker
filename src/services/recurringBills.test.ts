import { describe, expect, it } from 'vitest'
import type { RecurringBill } from '../types/recurringBill'
import type { Transaction } from '../types/transaction'
import { buildBillReminders, isBillDueInMonth } from './recurringBills'

function bill(overrides: Partial<RecurringBill> = {}): RecurringBill {
  return {
    id: 'rent',
    userId: 'user',
    name: 'Rent',
    amount: 12000,
    category: 'Rent',
    dueDay: 5,
    startsOn: '2026-01',
    durationValue: 3,
    durationUnit: 'months',
    notes: '',
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function payment(id: string): Transaction {
  return {
    id,
    userId: 'user',
    type: 'bill',
    amount: 12000,
    category: 'Rent',
    description: 'Rent',
    occurredAt: new Date(2026, 2, 5, 12).toISOString(),
    createdAt: new Date(2026, 2, 5, 12).toISOString(),
    recurringBillId: 'rent',
  }
}

describe('recurring bills', () => {
  it('is due only inside the scheduled months', () => {
    const rent = bill()
    expect(isBillDueInMonth(rent, 2026, 0)).toBe(true)
    expect(isBillDueInMonth(rent, 2026, 1)).toBe(true)
    expect(isBillDueInMonth(rent, 2026, 2)).toBe(true)
    expect(isBillDueInMonth(rent, 2026, 3)).toBe(false)
  })

  it('marks a matching payment as paid and an earlier due date as overdue', () => {
    const today = new Date(2026, 2, 10, 9)
    const [paid] = buildBillReminders([bill()], [payment('pay-1')], 2026, 2, today)
    expect(paid.status).toBe('paid')
    expect(paid.paidTransactionId).toBe('pay-1')

    const [open] = buildBillReminders([bill()], [], 2026, 2, today)
    expect(open.status).toBe('overdue')
    expect(open.daysUntilDue).toBeLessThan(0)
  })
})
