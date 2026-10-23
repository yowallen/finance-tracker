import { describe, expect, it } from 'vitest'
import type { RecurringBill } from '../types/recurringBill'
import type { Transaction } from '../types/transaction'
import { billToInput, txToInput } from './inputMappers'

describe('undo input mappers', () => {
  it('keeps credit-card months on a restored bill', () => {
    const bill = {
      id: 'bill',
      userId: 'user',
      name: 'Internet',
      amount: 1699,
      category: 'Utilities',
      dueDay: 8,
      startsOn: '2026-01',
      durationValue: 12,
      durationUnit: 'months',
      notes: '',
      active: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      creditCardMonths: ['2026-03'],
    } satisfies RecurringBill

    expect(billToInput(bill).creditCardMonths).toEqual(['2026-03'])
  })

  it('keeps the import key on a restored transaction', () => {
    const tx = {
      id: 'tx',
      userId: 'user',
      type: 'expense',
      amount: 150,
      category: 'Food',
      description: 'Lunch',
      occurredAt: '2026-03-15T04:00:00.000Z',
      createdAt: '2026-03-15T04:00:00.000Z',
      importKey: 'gcash|2026-03-15|150.00|lunch',
    } satisfies Transaction

    expect(txToInput(tx).importKey).toBe(tx.importKey)
  })
})