import { describe, expect, it } from 'vitest'
import { availableCreditWithoutCardBill, billFitsOnAvailableCredit, cardLoansDueByDay, creditCardBillToReminder, creditCardCashStillDue, creditLimitsAsOfDay, enrichStatementsWithProjectedBills, expandInstallmentReminders, generateCreditCardPaymentBills, isProjectedBillTransaction, projectedCreditAfterPayments, reminderBillsForMonth, upcomingInstallmentReminders, type CreditCardPaymentBill } from './creditCardBills'
import { computeMonthBalance } from './balanceOutlook'
import type { Transaction } from '../types/transaction'
import { buildInstallmentCharges } from './cardInstallments'
import { computeStatement, groupCreditCards } from './creditCards'
import type { BillReminder, RecurringBill } from '../types/recurringBill'
import type { CardInstallment } from '../types/cardInstallment'
import type { CreditCard } from '../types/creditCard'

function bill(partial: Partial<CreditCardPaymentBill> & Pick<CreditCardPaymentBill, 'id' | 'cardId' | 'statementDate' | 'scheduledDueDate'>): CreditCardPaymentBill {
  return {
    cardName: 'BPI Amore',
    lastFour: '5877',
    amount: 10000,
    dueDate: partial.scheduledDueDate,
    dueDay: partial.scheduledDueDate.getDate(),
    category: 'Credit card payment',
    ...partial,
  }
}

describe('reminderBillsForMonth', () => {
  it('keeps the card payment that is due this month', () => {
    const due = bill({
      id: 'due',
      cardId: 'card',
      statementDate: new Date(2026, 8, 16),
      scheduledDueDate: new Date(2026, 9, 2),
    })

    expect(reminderBillsForMonth([due], 2026, 9).map((item) => item.id)).toEqual(['due'])
  })

  it('shows the next statement when its installment is not on this month’s payment', () => {
    const dueWithoutInstallment = bill({
      id: 'september',
      cardId: 'card',
      statementDate: new Date(2026, 8, 16),
      scheduledDueDate: new Date(2026, 9, 2),
    })
    const withInstallment = bill({
      id: 'october',
      cardId: 'card',
      statementDate: new Date(2026, 9, 16),
      scheduledDueDate: new Date(2026, 10, 2),
      installments: [{ label: 'Credit-to-Cash installment 1/12', amount: 5166.67 }],
    })
    const later = bill({
      id: 'november',
      cardId: 'card',
      statementDate: new Date(2026, 10, 16),
      scheduledDueDate: new Date(2026, 11, 2),
      installments: [{ label: 'Credit-to-Cash installment 2/12', amount: 4666.67 }],
    })

    expect(reminderBillsForMonth([dueWithoutInstallment, withInstallment, later], 2026, 9).map((item) => item.id))
      .toEqual(['september', 'october'])
  })

  it('does not add the following installment when this month’s payment already includes one', () => {
    const dueWithInstallment = bill({
      id: 'october',
      cardId: 'card',
      statementDate: new Date(2026, 9, 16),
      scheduledDueDate: new Date(2026, 10, 2),
      installments: [{ label: 'Credit-to-Cash installment 1/12', amount: 5166.67 }],
    })
    const next = bill({
      id: 'november',
      cardId: 'card',
      statementDate: new Date(2026, 10, 16),
      scheduledDueDate: new Date(2026, 11, 2),
      installments: [{ label: 'Credit-to-Cash installment 2/12', amount: 4666.67 }],
    })

    expect(reminderBillsForMonth([dueWithInstallment, next], 2026, 10).map((item) => item.id)).toEqual(['october'])
  })

  it('adds a separate reminder for a purchase installment on the next statement', () => {
    const dueWithCashInstallment = bill({
      id: 'december-payment',
      cardId: 'card',
      statementDate: new Date(2026, 10, 16),
      scheduledDueDate: new Date(2026, 11, 2),
      installments: [{ label: 'Credit-to-Cash installment 1/6', amount: 4033.33, number: 1, term: 6 }],
    })
    const nextStatement = bill({
      id: 'january-statement',
      cardId: 'card',
      statementDate: new Date(2026, 11, 16),
      scheduledDueDate: new Date(2027, 0, 2),
      installments: [
        { label: 'Credit-to-Cash installment 2/6', amount: 4033.33, number: 2, term: 6 },
        { label: 'iPhone 15 installment 1/24', amount: 1907.75, number: 1, term: 24 },
      ],
    })

    const selected = reminderBillsForMonth([dueWithCashInstallment, nextStatement], 2026, 11)

    expect(selected.map((item) => item.id)).toEqual(['december-payment', 'january-statement'])
    expect(selected[1].installmentsOnly).toBe(true)
    expect(selected[1].installments?.map((line) => line.label)).toEqual(['iPhone 15 installment 1/24'])
  })
})

describe('expandInstallmentReminders', () => {
  it('turns each amortization into its own reminder without a second payment', () => {
    const parent = {
      bill: {
        id: 'cc-payment:card:2026-11-16',
        userId: '',
        name: 'Credit Card Payment - BPI Amore',
        amount: 23372.41,
        category: 'Credit card payment',
        dueDay: 2,
        startsOn: '2026-12',
        durationValue: 1,
        durationUnit: 'months' as const,
        notes: '•••• 5877',
        active: true,
        createdAt: '2026-10-12T00:00:00.000Z',
      },
      dueDate: new Date(2026, 11, 2),
      status: 'upcoming' as const,
      daysUntilDue: 50,
      paidTransactionId: null,
      paymentNumber: 1,
      totalPayments: 1,
      endsOn: '2026-12',
      isCreditCardPayment: true,
      creditCardId: 'card',
      installments: [{ label: 'Credit-to-Cash installment 1/6', amount: 4033.33, number: 1, term: 6 }],
    } satisfies BillReminder

    const [installment] = expandInstallmentReminders(parent)

    expect(installment.bill.name).toBe('Credit-to-Cash installment 1/6')
    expect(installment.bill.amount).toBe(4033.33)
    expect(installment.bill.notes).toBe('Included in the BPI Amore payment')
    expect(installment.paymentNumber).toBe(1)
    expect(installment.totalPayments).toBe(6)
    expect(installment.isInstallmentPart).toBe(true)
    expect(installment.isCreditCardPayment).toBe(false)
    expect(parent.bill.amount).toBe(23372.41)
  })
})

describe('iPhone installment purchase reminders', () => {
  const amore: CreditCard = {
    id: 'amore',
    userId: 'user-1',
    name: 'BPI Amore',
    lastFour: '5877',
    limit: 100000,
    statementDay: 16,
    dueDay: 7,
    active: true,
    createdAt: '2024-01-01T00:00:00.000Z',
  }

  const iphone: CardInstallment = {
    id: 'iphone',
    userId: 'user-1',
    cardId: amore.id,
    kind: 'purchase',
    creditLine: 'madness',
    principal: 45786,
    monthlyAddOnRate: 0,
    termMonths: 24,
    bookedOn: '2026-12-17',
    notes: 'iPhone 15',
    createdAt: '2026-12-17T00:00:00.000Z',
  }

  it('shows installment 1 while viewing the purchase month', () => {
    const charges = buildInstallmentCharges([iphone], [amore])
    const december = computeStatement(amore, charges, 2026, 11)
    const january = computeStatement(amore, charges, 2027, 0)
    const november = computeStatement(amore, charges, 2026, 10)
    const bills = generateCreditCardPaymentBills(groupCreditCards([amore]).flatMap((pool) => pool.cards), [november, december, january])
    const selected = reminderBillsForMonth(bills, 2026, 11)
    const names = selected.flatMap((bill) => bill.installments?.map((line) => line.label) ?? [])

    expect(names).toContain('iPhone 15 installment 1/24')
  })

  it('adds the reminder from the plan even when the statement bill is missing', () => {
    const reminders = upcomingInstallmentReminders([iphone], [amore], 2026, 11, [], new Set())
    expect(reminders.map((reminder) => reminder.bill.name)).toEqual(['iPhone 15 installment 1/24'])
    expect(reminders[0].isInstallmentPart).toBe(true)
    expect(reminders[0].bill.notes).toBe('Included in the BPI Amore payment')
  })
})

describe('minimum payment cash obligation', () => {
  const statement = bill({
    id: 'october',
    cardId: 'card',
    amount: 10000,
    minimumPayment: 500,
    statementDate: new Date(2026, 8, 16),
    scheduledDueDate: new Date(2026, 9, 2),
    dueDate: new Date(2026, 9, 5),
  })

  function payment(amount: number, when: Date): Transaction {
    const occurredAt = when.toISOString()
    return {
      id: `pay-${amount}`,
      userId: 'user-1',
      type: 'bill',
      amount,
      category: 'Credit card payment',
      description: 'Payment',
      occurredAt,
      createdAt: occurredAt,
      creditCardId: 'card',
      creditCardPayment: true,
    }
  }

  function income(amount: number): Transaction {
    const occurredAt = new Date(2026, 9, 16, 12).toISOString()
    return {
      id: 'salary',
      userId: 'user-1',
      type: 'income',
      amount,
      category: 'Salary',
      description: 'Salary',
      occurredAt,
      createdAt: occurredAt,
    }
  }

  it('creditCardCashStillDue still calculates cash obligation for reminders', () => {
    expect(creditCardCashStillDue(statement, [])).toBe(10000)

    const minimum = payment(500, new Date(2026, 9, 2, 12))
    expect(creditCardCashStillDue(statement, [minimum])).toBe(0)

    const short = payment(200, new Date(2026, 9, 2, 12))
    expect(creditCardCashStillDue(statement, [short])).toBe(300)
  })

  it('unpaid statement does not reduce running balance - only actual payments do', () => {
    // Unpaid statement: unpaidScheduledBills should be 0 (no cash held back)
    const outlook = computeMonthBalance([], [income(20000)], 2026, 9, 0, [statement])
    expect(outlook.unpaidScheduledBills).toBe(0)
    expect(outlook.monthNet).toBe(20000)
  })

  it('payment transaction reduces running balance', () => {
    const minimum = payment(500, new Date(2026, 9, 2, 12))
    const outlook = computeMonthBalance([], [income(20000), minimum], 2026, 9, 0, [statement])
    expect(outlook.unpaidScheduledBills).toBe(0)
    expect(outlook.monthNet).toBe(19500)

    const reminder = creditCardBillToReminder(statement, 2026, 9, [minimum], new Date(2026, 9, 16))
    expect(reminder.status).toBe('paid')
    expect(reminder.minimumSettled).toBe(true)
    expect(reminder.cashStillDue).toBe(0)
  })

  it('short payment only reduces running balance by amount paid', () => {
    const short = payment(200, new Date(2026, 9, 2, 12))
    const outlook = computeMonthBalance([], [income(20000), short], 2026, 9, 0, [statement])
    expect(outlook.unpaidScheduledBills).toBe(0)
    expect(outlook.monthNet).toBe(19800)
  })
})

describe('calendar credit limit', () => {
  const card: CreditCard = {
    id: 'card',
    userId: 'user-1',
    name: 'BPI Amore',
    lastFour: '5877',
    limit: 10000,
    statementDay: 16,
    dueDay: 5,
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  }

  function charge(amount: number, day: number): Transaction {
    const occurredAt = new Date(2026, 9, day, 12).toISOString()
    return {
      id: `charge-${day}`,
      userId: 'user-1',
      type: 'expense',
      amount,
      category: 'Food',
      description: 'Lunch',
      occurredAt,
      createdAt: occurredAt,
      creditCardId: card.id,
    }
  }

  function cardBill(amount: number, day: number): BillReminder {
    return {
      bill: {
        id: 'rent',
        userId: 'user-1',
        name: 'Internet',
        amount,
        category: 'Utilities',
        dueDay: day,
        startsOn: '2026-10',
        durationValue: 12,
        durationUnit: 'months',
        notes: '',
        active: true,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      dueDate: new Date(2026, 9, day),
      status: 'upcoming',
      daysUntilDue: 1,
      paidTransactionId: null,
      paymentNumber: 1,
      totalPayments: 12,
      endsOn: '2027-09',
      payWithCreditCard: true,
    }
  }

  it('reduces available credit on the day a card charge posts', () => {
    const before = creditLimitsAsOfDay([card], [charge(1500, 10)], [], 2026, 9, 9)
    const after = creditLimitsAsOfDay([card], [charge(1500, 10)], [], 2026, 9, 10)
    expect(before.limits[0].available).toBe(10000)
    expect(after.limits[0].available).toBe(8500)
  })

  it('reduces available credit when a bill is paid with the card', () => {
    const before = creditLimitsAsOfDay([card], [], [], 2026, 9, 11, [cardBill(500, 12)])
    const onDue = creditLimitsAsOfDay([card], [], [], 2026, 9, 12, [cardBill(500, 12)])
    expect(before.limits[0].available).toBe(10000)
    expect(onDue.limits[0].available).toBe(9500)
  })

  it('still deducts this month when an earlier payment was already on the card', () => {
    const earlier = new Date(2026, 8, 12, 12).toISOString()
    const priorPayment: Transaction = {
      id: 'prior',
      userId: 'user-1',
      type: 'bill',
      amount: 500,
      category: 'Utilities',
      description: 'Internet',
      occurredAt: earlier,
      createdAt: earlier,
      creditCardId: card.id,
      recurringBillId: 'rent',
    }
    const onDue = creditLimitsAsOfDay([card], [priorPayment], [], 2026, 9, 12, [cardBill(500, 12)])
    expect(onDue.limits[0].available).toBe(9000)
  })

  it('does not deduct a billed installment again after the principal was reserved', () => {
    const wide: CreditCard = { ...card, limit: 100000, statementDay: 16 }
    // Book on Sep 10, statement day 16 -> current statement Sep 16, first principal on Oct 16
    const plan: CardInstallment = {
      id: 'c2c',
      userId: 'user-1',
      cardId: wide.id,
      kind: 'credit-to-cash',
      creditLine: 'regular',
      principal: 26000,
      monthlyAddOnRate: 1,
      termMonths: 6,
      processingFee: 500,
      bookedOn: '2026-09-10',
      createdAt: '2026-09-10T00:00:00.000Z',
    }
    const charges = buildInstallmentCharges([plan], [wide])
    // Before Sep 16 (statement date): no charges posted yet
    const before = creditLimitsAsOfDay([wide], charges, [plan], 2026, 8, 15)
    // On Sep 16 (statement date): service fee posted
    const onBill = creditLimitsAsOfDay([wide], charges, [plan], 2026, 8, 16)

    // Available = limit - held principal - service fee
    // Held = 26000 (full principal, none billed yet)
    // Service fee = 500
    // Available = 100000 - 26000 - 500 = 73500
    expect(before.limits[0].available).toBe(74000)
    expect(onBill.limits[0].available).toBe(73500)
  })

  it('tells whether a bill still fits after other card usage', () => {
    const dentist = cardBill(2000, 12)
    dentist.bill.id = 'dentist'
    dentist.bill.name = 'Dentist'
    const available = availableCreditWithoutCardBill(
      [card],
      [charge(9500, 1)],
      [],
      2026,
      9,
      12,
      [dentist],
      dentist.bill.id,
    )
    expect(available).toBe(500)
    expect(billFitsOnAvailableCredit(2000, available)).toBe(false)
    expect(billFitsOnAvailableCredit(500, available)).toBe(true)
  })
})

describe('calendar credit cap projection', () => {
  const card: CreditCard = {
    id: 'card',
    userId: 'user-1',
    name: 'BPI Amore',
    lastFour: '5877',
    limit: 50000,
    statementDay: 16,
    dueDay: 5,
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  }

  const statement: CreditCardPaymentBill = {
    id: 'october',
    cardId: card.id,
    cardName: card.name,
    lastFour: card.lastFour,
    amount: 10000,
    minimumPayment: 500,
    dueDate: new Date(2026, 9, 5),
    scheduledDueDate: new Date(2026, 9, 2),
    dueDay: 2,
    category: 'Credit card payment',
    statementDate: new Date(2026, 8, 16),
  }

  const charge: Transaction = {
    id: 'spend',
    userId: 'user-1',
    type: 'expense',
    amount: 10000,
    category: 'Food',
    description: 'Spend',
    occurredAt: new Date(2026, 8, 20, 12).toISOString(),
    createdAt: new Date(2026, 8, 20, 12).toISOString(),
    creditCardId: card.id,
  }

  it('does not project incoming credit before the payment is due', () => {
    expect(cardLoansDueByDay([statement], [charge], 2026, 9, 1)).toEqual([])
    const projection = projectedCreditAfterPayments(
      [card],
      [charge],
      [],
      2026,
      9,
      1,
      [],
      [statement],
      { [card.id]: 10000 },
    )
    expect(projection.current).toBe(40000)
    expect(projection.incoming).toBe(0)
    expect(projection.projected).toBe(40000)
  })

  it('restores the minimum or the full unpaid statement after the due date', () => {
    const loans = cardLoansDueByDay([statement], [charge], 2026, 9, 2)
    expect(loans[0]?.remaining).toBe(10000)
    expect(loans[0]?.minimumRemaining).toBe(500)

    const current = projectedCreditAfterPayments([card], [charge], [], 2026, 9, 2, [], [statement], {})
    expect(current.current).toBe(40000)
    expect(current.incoming).toBe(0)

    const min = projectedCreditAfterPayments(
      [card],
      [charge],
      [],
      2026,
      9,
      2,
      [],
      [statement],
      { [card.id]: 500 },
    )
    expect(min.incoming).toBe(500)
    expect(min.projected).toBe(40500)

    const full = projectedCreditAfterPayments(
      [card],
      [charge],
      [],
      2026,
      9,
      2,
      [],
      [statement],
      { [card.id]: 10000 },
    )
    expect(full.incoming).toBe(10000)
    expect(full.projected).toBe(50000)
  })

  it('drops the minimum projection after the minimum is paid and keeps the leftover for full', () => {
    const paid: Transaction = {
      id: 'min',
      userId: 'user-1',
      type: 'bill',
      amount: 500,
      category: 'Credit card payment',
      description: 'Minimum',
      occurredAt: new Date(2026, 9, 2, 12).toISOString(),
      createdAt: new Date(2026, 9, 2, 12).toISOString(),
      creditCardId: card.id,
      creditCardPayment: true,
    }
    const activity = [charge, paid]
    const loans = cardLoansDueByDay([statement], activity, 2026, 9, 2)
    expect(loans[0]?.remaining).toBe(9500)
    expect(loans[0]?.minimumRemaining).toBe(0)

    const min = projectedCreditAfterPayments(
      [card],
      activity,
      [],
      2026,
      9,
      2,
      [],
      [statement],
      { [card.id]: 0 },
    )
    expect(min.current).toBe(40500)
    expect(min.incoming).toBe(0)

    const full = projectedCreditAfterPayments(
      [card],
      activity,
      [],
      2026,
      9,
      2,
      [],
      [statement],
      { [card.id]: 9500 },
    )
    expect(full.incoming).toBe(9500)
    expect(full.projected).toBe(50000)
  })
})

describe('cycle-only credit card payments', () => {
  const card: CreditCard = {
    id: 'amore',
    userId: 'user-1',
    name: 'BPI Amore',
    lastFour: '5877',
    limit: 100000,
    statementDay: 16,
    dueDay: 7,
    active: true,
    createdAt: '2024-01-01T00:00:00.000Z',
  }

  function charge(amount: number, when: Date, id = `charge-${amount}`): Transaction {
    const occurredAt = when.toISOString()
    return {
      id,
      userId: 'user-1',
      type: 'expense',
      amount,
      category: 'Shopping',
      description: 'Purchase',
      occurredAt,
      createdAt: occurredAt,
      creditCardId: card.id,
    }
  }

  function recurring(
    partial: Partial<RecurringBill> & Pick<RecurringBill, 'id' | 'name' | 'amount' | 'dueDay'>,
  ): RecurringBill {
    return {
      userId: 'user-1',
      category: 'Utilities',
      startsOn: '2026-01',
      durationValue: 24,
      durationUnit: 'months',
      notes: '',
      active: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      ...partial,
    }
  }

  it('does not create a payment bill when only prior unpaid balance remains', () => {
    // September statement window is Aug 17–Sep 16; Aug 10 is prior balance only.
    const prior = charge(5000, new Date(2026, 7, 10))
    const september = computeStatement(card, [prior], 2026, 8)
    expect(september.previousBalance).toBe(5000)
    expect(september.newCharges).toBe(0)

    const bills = generateCreditCardPaymentBills([card], [september])
    expect(bills).toEqual([])
  })

  it('uses this cycle’s charges for the payment amount', () => {
    const prior = charge(5000, new Date(2026, 7, 10), 'prior')
    const cycle = charge(1200, new Date(2026, 8, 10), 'cycle')
    const september = computeStatement(card, [prior, cycle], 2026, 8)

    const bills = generateCreditCardPaymentBills([card], [september])
    expect(bills).toHaveLength(1)
    expect(bills[0].amount).toBe(1200)
    expect(bills[0].minimumPayment).toBe(Math.min(1200, 850))
  })

  it('does not subtract the previous statement payment from this cycle', () => {
    const prior = charge(5000, new Date(2026, 7, 10), 'prior')
    const cycle = charge(1200, new Date(2026, 8, 20), 'cycle')
    const payment: Transaction = {
      id: 'pay-prior',
      userId: 'user-1',
      type: 'bill',
      amount: 5000,
      category: 'Credit card payment',
      description: 'BPI Amore',
      occurredAt: new Date(2026, 8, 30, 12).toISOString(),
      createdAt: new Date(2026, 8, 30, 12).toISOString(),
      creditCardId: card.id,
      creditCardPayment: true,
    }
    const october = computeStatement(card, [prior, cycle, payment], 2026, 9)
    expect(october.previousBalance).toBe(5000)
    expect(october.newCharges).toBe(1200)
    expect(october.paymentsCredits).toBe(5000)

    const bills = generateCreditCardPaymentBills([card], [october])
    expect(bills).toHaveLength(1)
    expect(bills[0].amount).toBe(1200)
  })

  it('applies only the leftover after previous balance to this cycle', () => {
    const prior = charge(5000, new Date(2026, 7, 10), 'prior')
    const cycle = charge(1200, new Date(2026, 8, 20), 'cycle')
    const payment: Transaction = {
      id: 'pay-extra',
      userId: 'user-1',
      type: 'bill',
      amount: 5300,
      category: 'Credit card payment',
      description: 'BPI Amore',
      occurredAt: new Date(2026, 8, 30, 12).toISOString(),
      createdAt: new Date(2026, 8, 30, 12).toISOString(),
      creditCardId: card.id,
      creditCardPayment: true,
    }
    const october = computeStatement(card, [prior, cycle, payment], 2026, 9)
    const bills = generateCreditCardPaymentBills([card], [october])
    expect(bills).toHaveLength(1)
    expect(bills[0].amount).toBe(900)
  })

  it('adds an in-window pay-with-card bill to the payment and statement list', () => {
    const cycle = charge(1000, new Date(2026, 8, 5), 'cycle')
    const september = computeStatement(card, [cycle], 2026, 8)
    const netflix = recurring({
      id: 'netflix',
      name: 'Netflix',
      amount: 549,
      dueDay: 10,
      creditCardMonths: ['2026-09'],
    })

    const enriched = enrichStatementsWithProjectedBills([september], [netflix], [cycle])
    expect(enriched[0].transactions[0].description).toBe('Netflix')
    expect(isProjectedBillTransaction(enriched[0].transactions[0])).toBe(true)
    expect(enriched[0].transactions[1].id).toBe('cycle')
    expect(enriched[0].statementBalance).toBe(september.statementBalance)

    const bills = generateCreditCardPaymentBills([card], enriched, [netflix], [cycle])
    expect(bills[0].amount).toBe(1549)
  })

  it('skips projected bills outside the statement window or already charged', () => {
    const cycle = charge(1000, new Date(2026, 8, 5), 'cycle')
    const september = computeStatement(card, [cycle], 2026, 8)
    const outside = recurring({
      id: 'outside',
      name: 'Outside',
      amount: 200,
      dueDay: 20,
      creditCardMonths: ['2026-09'],
    })
    const already = recurring({
      id: 'power',
      name: 'Meralco',
      amount: 3000,
      dueDay: 8,
      creditCardMonths: ['2026-09'],
    })
    const posted: Transaction = {
      id: 'power-charge',
      userId: 'user-1',
      type: 'bill',
      amount: 3000,
      category: 'Utilities',
      description: 'Meralco',
      occurredAt: new Date(2026, 8, 8, 12).toISOString(),
      createdAt: new Date(2026, 8, 8, 12).toISOString(),
      creditCardId: card.id,
      recurringBillId: 'power',
    }

    const enriched = enrichStatementsWithProjectedBills(
      [september],
      [outside, already],
      [cycle, posted],
    )
    expect(enriched[0].transactions.every((tx) => !isProjectedBillTransaction(tx))).toBe(true)

    const bills = generateCreditCardPaymentBills(
      [card],
      [september],
      [outside, already],
      [cycle, posted],
    )
    expect(bills[0].amount).toBe(1000)
  })
})
