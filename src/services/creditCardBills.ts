import type { CreditCard } from '../types/creditCard'
import type { CreditCardStatement } from '../types/creditCard'
import type { CardInstallment } from '../types/cardInstallment'
import { installmentLabel } from '../types/cardInstallment'
import type { RecurringBill, BillReminder, BillReminderStatus } from '../types/recurringBill'
import type { Transaction } from '../types/transaction'
import { computeInstallmentSchedule, summarizeCardInstallments, computeCreditToCashServiceFee } from './cardInstallments'
import {
  computeMinimumPaymentWithInterest,
  computePoolStatement,
  computeStatementPeriod,
  getMinimumPaymentOverride,
  groupCreditCards,
} from './creditCards'
import {
  dueDateForMonth,
  isBillDueInMonth,
  previousPhilippineBankingDay,
  startOfLocalDay,
} from './recurringBills'

const PROJECTED_BILL_ID_PREFIX = 'projected-bill:'

export interface ProjectedStatementBill {
  billId: string
  name: string
  amount: number
  dueDate: Date
  category: string
  creditCardId: string
}

/**
 * Posted cycle activity only — excludes prior unpaid balance.
 *
 * Card payments posted in this window settle `previousBalance` first (that is
 * the previous statement, whose due date always falls in this cycle). Only the
 * leftover payment, plus refunds/credits, reduces this cycle’s amount due.
 */
export function cycleStatementPaymentAmount(
  statement: Pick<
    CreditCardStatement,
    'newCharges' | 'paymentsCredits' | 'interestCharged' | 'previousBalance' | 'transactions'
  >,
): number {
  const statementPayments = (statement.transactions ?? []).reduce((sum, tx) => {
    return tx.creditCardPayment === true ? sum + tx.amount : sum
  }, 0)
  const refundsAndCredits = Math.max(0, statement.paymentsCredits - statementPayments)
  const appliedToThisCycle = Math.max(0, statementPayments - Math.max(0, statement.previousBalance))
  return Math.max(
    0,
    Math.round(
      (statement.newCharges - refundsAndCredits - appliedToThisCycle + statement.interestCharged) * 100,
    ) / 100,
  )
}

function monthKey(year: number, month: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}`
}

function isPayWithCardForMonth(bill: RecurringBill, year: number, month: number): boolean {
  return bill.creditCardMonths?.includes(monthKey(year, month)) ?? false
}

export function isProjectedBillTransaction(tx: Pick<Transaction, 'id'>): boolean {
  return tx.id.startsWith(PROJECTED_BILL_ID_PREFIX)
}

function projectedBillTransactionId(billId: string, dueDate: Date): string {
  const y = dueDate.getFullYear()
  const m = String(dueDate.getMonth() + 1).padStart(2, '0')
  const d = String(dueDate.getDate()).padStart(2, '0')
  return `${PROJECTED_BILL_ID_PREFIX}${billId}:${y}-${m}-${d}`
}

/**
 * Pay-with-card bills due inside the statement window that are not yet posted
 * as a card charge (or any payment for that bill) in the period.
 */
export function projectedCardBillsInStatementPeriod(
  bills: RecurringBill[],
  transactions: Transaction[],
  card: CreditCard,
  statementDate: Date,
): ProjectedStatementBill[] {
  const period = computeStatementPeriod(
    card,
    statementDate.getFullYear(),
    statementDate.getMonth(),
  )
  const startMs = startOfLocalDay(period.startDate).getTime()
  const endMs = new Date(period.endDate)
  endMs.setHours(23, 59, 59, 999)
  const end = endMs.getTime()

  const cursor = new Date(period.startDate.getFullYear(), period.startDate.getMonth(), 1)
  const lastMonth = new Date(period.endDate.getFullYear(), period.endDate.getMonth(), 1)
  const lines: ProjectedStatementBill[] = []

  while (cursor.getTime() <= lastMonth.getTime()) {
    const year = cursor.getFullYear()
    const month = cursor.getMonth()
    for (const bill of bills) {
      if (!bill.active || !isBillDueInMonth(bill, year, month)) continue
      if (!isPayWithCardForMonth(bill, year, month)) continue
      const dueDate = dueDateForMonth(year, month, bill.dueDay)
      const dueMs = dueDate.getTime()
      if (dueMs < startMs || dueMs > end) continue

      const alreadyPosted = transactions.some((tx) => {
        if (tx.recurringBillId !== bill.id) return false
        if (isProjectedBillTransaction(tx)) return false
        const t = new Date(tx.occurredAt).getTime()
        return Number.isFinite(t) && t >= startMs && t <= end
      })
      if (alreadyPosted) continue

      const id = projectedBillTransactionId(bill.id, dueDate)
      if (lines.some((line) => projectedBillTransactionId(line.billId, line.dueDate) === id)) continue

      lines.push({
        billId: bill.id,
        name: bill.name,
        amount: bill.amount,
        dueDate,
        category: bill.category,
        creditCardId: card.id,
      })
    }
    cursor.setMonth(cursor.getMonth() + 1)
  }

  return lines.sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime())
}

export function projectedBillToTransaction(line: ProjectedStatementBill, userId = ''): Transaction {
  const occurredAt = line.dueDate.toISOString()
  return {
    id: projectedBillTransactionId(line.billId, line.dueDate),
    userId,
    type: 'bill',
    amount: line.amount,
    category: line.category,
    description: line.name,
    occurredAt,
    createdAt: occurredAt,
    recurringBillId: line.billId,
    creditCardId: line.creditCardId,
  }
}

/** Prepend projected pay-with-card bills ahead of posted statement rows. */
export function withProjectedStatementTransactions(
  statement: CreditCardStatement,
  bills: RecurringBill[],
  transactions: Transaction[],
): CreditCardStatement {
  const projected = projectedCardBillsInStatementPeriod(
    bills,
    transactions,
    statement.card,
    statement.statementDate,
  )
  if (projected.length === 0) {
    const withoutProjected = statement.transactions.filter((tx) => !isProjectedBillTransaction(tx))
    if (withoutProjected.length === statement.transactions.length) return statement
    return { ...statement, transactions: withoutProjected }
  }

  const posted = statement.transactions.filter((tx) => !isProjectedBillTransaction(tx))
  const synthetic = projected.map((line) => projectedBillToTransaction(line))
  return {
    ...statement,
    transactions: [...synthetic, ...posted],
  }
}

export function enrichStatementsWithProjectedBills(
  statements: CreditCardStatement[],
  bills: RecurringBill[],
  transactions: Transaction[],
): CreditCardStatement[] {
  if (bills.length === 0) {
    return statements.map((statement) => ({
      ...statement,
      transactions: statement.transactions.filter((tx) => !isProjectedBillTransaction(tx)),
    }))
  }
  return statements.map((statement) =>
    withProjectedStatementTransactions(statement, bills, transactions),
  )
}

function cycleMinimumPayment(card: CreditCard, cycleAmount: number): number {
  if (cycleAmount <= 0) return 0
  const override = getMinimumPaymentOverride(card)
  if (override !== undefined) {
    return Math.min(cycleAmount, override)
  }
  if (card.apr && card.apr > 0) {
    return computeMinimumPaymentWithInterest(cycleAmount, card.apr)
  }
  return Math.min(cycleAmount, Math.max(cycleAmount * 0.03, 100))
}

/**
 * A virtual recurring bill representing a credit card payment.
 * These are not stored in Firestore - they're derived from credit card settings.
 */
export interface CreditCardPaymentBill {
  /** Unique identifier: `cc-payment:${cardId}` */
  id: string
  /** The credit card this payment is for */
  cardId: string
  /** Card name for display */
  cardName: string
  /** Last 4 digits for display */
  lastFour: string
  /** Statement balance for the current month (amount to pay) */
  amount: number
  /** Minimum that settles this cycle. The rest carries to the next statement. */
  minimumPayment?: number
  /** Actual due date for this statement */
  dueDate: Date
  /** Recommended payment date before the actual bank deadline */
  scheduledDueDate: Date
  /** Recommended payment day of month */
  dueDay: number
  /** Category for the payment transaction */
  category: string
  /** Card color for UI */
  color?: string
  /** Statement this payment covers. */
  statementDate: Date
  /**
   * True when this statement is shown only so its new installments can be reminded.
   * The full card payment is still due in a later month.
   */
  installmentsOnly?: boolean
  /** Credit-to-Cash and installment-purchase amortizations included in `amount`. */
  installments?: ReminderInstallmentLine[]
}

export interface ReminderInstallmentLine {
  label: string
  amount: number
  number?: number
  term?: number
}

/**
 * Generate virtual recurring bills for credit card payments.
 * Amount is this cycle only: period charges − credits + interest + projected
 * pay-with-card bills (excludes prior unpaid balance).
 */
export function generateCreditCardPaymentBills(
  cards: CreditCard[],
  statements: CreditCardStatement[],
  recurringBills: RecurringBill[] = [],
  transactions: Transaction[] = [],
): CreditCardPaymentBill[] {
  const paymentBills: CreditCardPaymentBill[] = []

  for (const statement of statements) {
    const card = cards.find((candidate) => candidate.id === statement.card.id)
    if (!card) continue
    if (!card.active) continue

    const projected = projectedCardBillsInStatementPeriod(
      recurringBills,
      transactions,
      card,
      statement.statementDate,
    )
    const projectedTotal = Math.round(
      projected.reduce((sum, line) => sum + line.amount, 0) * 100,
    ) / 100
    const amount = Math.round((cycleStatementPaymentAmount(statement) + projectedTotal) * 100) / 100
    if (amount <= 0) continue

    const dueDate = new Date(statement.dueDate)
    const scheduledDueDate = new Date(dueDate)
    if (card.dueDay !== undefined) {
      const scheduledMonth = statement.statementDate.getMonth() + (card.dueDay <= card.statementDay ? 1 : 0)
      const lastDay = new Date(statement.statementDate.getFullYear(), scheduledMonth + 1, 0).getDate()
      scheduledDueDate.setFullYear(
        statement.statementDate.getFullYear(),
        scheduledMonth,
        Math.min(card.dueDay, lastDay),
      )
    }
    const recommendedPaymentDate = previousPhilippineBankingDay(dueDate, 3)
    const installments = statement.transactions
      .filter((tx) => typeof tx.installmentNumber === 'number' && !isProjectedBillTransaction(tx))
      .map((tx) => ({
        label: tx.description,
        amount: tx.amount,
        ...(typeof tx.installmentNumber === 'number' ? { number: tx.installmentNumber } : {}),
        ...(typeof tx.installmentTerm === 'number' ? { term: tx.installmentTerm } : {}),
      }))

    paymentBills.push({
      id: `cc-payment:${card.id}:${statement.statementDate.toISOString().slice(0, 10)}`,
      cardId: card.id,
      cardName: card.name,
      lastFour: card.lastFour,
      amount,
      minimumPayment: cycleMinimumPayment(card, amount),
      dueDate,
      scheduledDueDate: recommendedPaymentDate,
      dueDay: recommendedPaymentDate.getDate(),
      category: 'Credit card payment',
      color: card.color,
      statementDate: statement.statementDate,
      ...(installments.length > 0 ? { installments } : {}),
    })
  }

  return paymentBills
}

function sameMonth(date: Date, year: number, month: number): boolean {
  return date.getFullYear() === year && date.getMonth() === month
}

/** "iPhone 15 installment 1/24" and "iPhone 15 installment 2/24" are the same plan. */
function installmentPlanKey(line: ReminderInstallmentLine): string {
  const name = line.label.replace(/ installment \d+\/\d+$/, '')
  return `${name}|${line.term ?? ''}`
}

/**
 * Bills whose payment falls in the viewed month, plus the next statement that
 * has an installment plan not already listed on this month's payment.
 */
export function reminderBillsForMonth(
  bills: CreditCardPaymentBill[],
  year: number,
  month: number,
): CreditCardPaymentBill[] {
  const dueThisMonth = bills.filter((bill) => sameMonth(bill.scheduledDueDate, year, month))
  const shownPlans = new Set(
    dueThisMonth.flatMap((bill) =>
      (bill.installments ?? []).map((line) => `${bill.cardId}:${installmentPlanKey(line)}`),
    ),
  )
  const viewStart = new Date(year, month, 1).getTime()
  const horizon = new Date(year, month + 2, 1).getTime()
  const upcoming = bills
    .filter((bill) => !sameMonth(bill.scheduledDueDate, year, month))
    .map((bill) => {
      const fresh = (bill.installments ?? []).filter(
        (line) => !shownPlans.has(`${bill.cardId}:${installmentPlanKey(line)}`),
      )
      return { bill, fresh }
    })
    .filter(({ bill, fresh }) =>
      fresh.length > 0
      && bill.statementDate.getTime() >= viewStart
      && bill.statementDate.getTime() < horizon,
    )
    .sort((a, b) => a.bill.statementDate.getTime() - b.bill.statementDate.getTime())

  const earliestByCard = new Map<string, CreditCardPaymentBill>()
  for (const { bill, fresh } of upcoming) {
    if (earliestByCard.has(bill.cardId)) continue
    earliestByCard.set(bill.cardId, {
      ...bill,
      installments: fresh,
      installmentsOnly: true,
    })
  }

  return [...dueThisMonth, ...earliestByCard.values()]
}

/**
 * Payments that settle an issued statement: after it closes, and before the next one opens.
 * A payment inside the closing period is already baked into the statement balance.
 */
function paymentsAfterStatement(
  bill: Pick<CreditCardPaymentBill, 'cardId' | 'statementDate'>,
  transactions: Transaction[],
): Transaction[] {
  const statement = startOfLocalDay(bill.statementDate)
  const start = new Date(statement)
  start.setDate(start.getDate() + 1)
  const nextStatement = new Date(statement)
  nextStatement.setMonth(nextStatement.getMonth() + 1)
  const end = new Date(nextStatement)
  end.setDate(end.getDate() - 1)
  end.setHours(23, 59, 59, 999)
  const startMs = start.getTime()
  const endMs = end.getTime()

  return transactions.filter((tx) => {
    if (tx.creditCardPayment !== true || tx.creditCardId !== bill.cardId) return false
    const occurred = new Date(tx.occurredAt).getTime()
    return Number.isFinite(occurred) && occurred >= startMs && occurred <= endMs
  })
}

export interface CalendarCreditLimit {
  id: string
  name: string
  lastFour: string
  limit: number
  available: number
}

/**
 * Available credit on each card as of a calendar day.
 * Posted card charges reduce the limit. A bill flagged to be paid with a card
 * reduces it too, until that charge is recorded on a card.
 * `cardBills` is the part that is not tied to one card when several limits exist.
 */
export function creditLimitsAsOfDay(
  cards: CreditCard[],
  cardTransactions: Transaction[],
  plans: CardInstallment[],
  year: number,
  month: number,
  day: number,
  reminders: BillReminder[] = [],
): { limits: CalendarCreditLimit[]; cardBills: number } {
  const asOf = new Date(year, month, day, 23, 59, 59, 999)
  const asOfMs = asOf.getTime()
  const through = cardTransactions.filter((tx) => {
    const time = new Date(tx.occurredAt).getTime()
    return Number.isFinite(time) && time <= asOfMs
  })
  const summaries = summarizeCardInstallments(
    cards.map((card) => card.id),
    plans,
    cards,
    asOf,
  )
  const limits = groupCreditCards(cards)
    .filter((pool) => pool.primary.active)
    .map((pool) => {
      const statement = computePoolStatement(pool, through, year, month, summaries)
      return {
        id: pool.id,
        name: pool.cards.map((card) => card.name).join(' · '),
        lastFour: pool.cards.map((card) => card.lastFour).join(' · '),
        limit: pool.primary.limit,
        available: statement.availableCredit,
      }
    })

  const cardBills = reminders.reduce((sum, reminder) => {
    if (!reminder.payWithCreditCard || reminder.isCreditCardPayment || reminder.isInstallmentPart) return sum
    if (reminder.status === 'paid') return sum
    const due = reminder.dueDate
    if (due.getFullYear() !== year || due.getMonth() !== month || due.getDate() > day) return sum
    const monthStart = new Date(year, month, 1).getTime()
    const alreadyCharged = through.some((tx) => {
      if (tx.recurringBillId !== reminder.bill.id || typeof tx.creditCardId !== 'string') return false
      const time = new Date(tx.occurredAt).getTime()
      return time >= monthStart && time <= asOfMs
    })
    if (alreadyCharged) return sum
    return sum + reminder.bill.amount
  }, 0)
  const roundedBills = Math.round(cardBills * 100) / 100

  if (limits.length === 1 && roundedBills > 0) {
    limits[0] = {
      ...limits[0],
      available: Math.max(0, Math.round((limits[0].available - roundedBills) * 100) / 100),
    }
    return { limits, cardBills: 0 }
  }

  return { limits, cardBills: roundedBills }
}

/** Combined available credit as of a day, ignoring one bill's pay-with-card flag. */
export function availableCreditWithoutCardBill(
  cards: CreditCard[],
  cardTransactions: Transaction[],
  plans: CardInstallment[],
  year: number,
  month: number,
  day: number,
  reminders: BillReminder[],
  billId: string,
): number {
  if (cards.length === 0) return 0
  const asOf = creditLimitsAsOfDay(
    cards,
    cardTransactions,
    plans,
    year,
    month,
    day,
    reminders.filter((reminder) => reminder.bill.id !== billId),
  )
  return Math.max(
    0,
    Math.round((asOf.limits.reduce((sum, limit) => sum + limit.available, 0) - asOf.cardBills) * 100) / 100,
  )
}

/** True when a card charge of `amount` would be authorized against `availableWithoutBill`. */
export function billFitsOnAvailableCredit(amount: number, availableWithoutBill: number): boolean {
  return amount <= Math.max(0, availableWithoutBill) + 0.005
}

export interface CalendarCardLoan {
  id: string
  cardId: string
  cardName: string
  lastFour: string
  remaining: number
  minimumRemaining: number
}

export interface CreditCapProjection {
  current: number
  incoming: number
  projected: number
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100
}

function combinedAvailableCredit(asOf: { limits: CalendarCreditLimit[]; cardBills: number }): number {
  return Math.max(
    0,
    roundMoney(asOf.limits.reduce((sum, limit) => sum + limit.available, 0) - asOf.cardBills),
  )
}

function paidTowardStatement(
  bill: Pick<CreditCardPaymentBill, 'cardId' | 'statementDate'>,
  transactions: Transaction[],
): number {
  return roundMoney(paymentsAfterStatement(bill, transactions).reduce((sum, tx) => sum + tx.amount, 0))
}

/** Unpaid card statements due on or before this calendar day. */
export function cardLoansDueByDay(
  bills: CreditCardPaymentBill[],
  transactions: Transaction[],
  year: number,
  month: number,
  day: number,
): CalendarCardLoan[] {
  const asOf = new Date(year, month, day, 23, 59, 59, 999)
  const through = transactions.filter((tx) => {
    const time = new Date(tx.occurredAt).getTime()
    return Number.isFinite(time) && time <= asOf.getTime()
  })

  const loans: CalendarCardLoan[] = []
  for (const bill of bills) {
    if (bill.installmentsOnly) continue
    const due = bill.scheduledDueDate
    if (due.getFullYear() !== year || due.getMonth() !== month || due.getDate() > day) continue
    const paid = paidTowardStatement(bill, through)
    const remaining = roundMoney(Math.max(0, bill.amount - paid))
    if (remaining <= 0.001) continue
    const minimum = typeof bill.minimumPayment === 'number'
      ? Math.min(Math.max(0, bill.minimumPayment), bill.amount)
      : bill.amount
    loans.push({
      id: bill.id,
      cardId: bill.cardId,
      cardName: bill.cardName,
      lastFour: bill.lastFour,
      remaining,
      minimumRemaining: roundMoney(Math.max(0, Math.min(remaining, minimum - paid))),
    })
  }
  return loans
}

function simulatedCardPayments(
  loans: CalendarCardLoan[],
  year: number,
  month: number,
  day: number,
  paymentByCardId: Record<string, number>,
): Transaction[] {
  const occurredAt = new Date(year, month, day, 12, 0, 0, 0).toISOString()
  const payments: Transaction[] = []
  for (const loan of loans) {
    const requested = paymentByCardId[loan.cardId]
    if (typeof requested !== 'number' || !Number.isFinite(requested) || requested <= 0.001) continue
    const amount = roundMoney(Math.min(loan.remaining, requested))
    if (amount <= 0.001) continue
    payments.push({
      id: `projection:${loan.id}`,
      userId: '',
      type: 'bill',
      amount,
      category: 'Credit card payment',
      description: 'Projected card payment',
      occurredAt,
      createdAt: occurredAt,
      creditCardId: loan.cardId,
      creditCardPayment: true,
    })
  }
  return payments
}

/**
 * Available credit if the given card payments posted on this day.
 * Incoming is the limit those payments would restore.
 */
export function projectedCreditAfterPayments(
  cards: CreditCard[],
  cardTransactions: Transaction[],
  plans: CardInstallment[],
  year: number,
  month: number,
  day: number,
  reminders: BillReminder[],
  ccPaymentBills: CreditCardPaymentBill[],
  paymentByCardId: Record<string, number>,
): CreditCapProjection {
  const currentAsOf = creditLimitsAsOfDay(cards, cardTransactions, plans, year, month, day, reminders)
  const current = combinedAvailableCredit(currentAsOf)
  const loans = cardLoansDueByDay(ccPaymentBills, cardTransactions, year, month, day)
  if (loans.length === 0) {
    return { current, incoming: 0, projected: current }
  }
  const simulated = simulatedCardPayments(loans, year, month, day, paymentByCardId)
  if (simulated.length === 0) {
    return { current, incoming: 0, projected: current }
  }
  const projectedAsOf = creditLimitsAsOfDay(
    cards,
    [...cardTransactions, ...simulated],
    plans,
    year,
    month,
    day,
    reminders,
  )
  const projected = combinedAvailableCredit(projectedAsOf)
  return {
    current,
    incoming: roundMoney(Math.max(0, projected - current)),
    projected,
  }
}

/**
 * Cash to hold back for this statement.
 * Nothing paid yet: the statement balance, since it may still be paid in full.
 * Minimum met: nothing. The unpaid balance stays on the card for the next statement.
 * Short of the minimum: only the rest of the minimum, not the whole balance.
 */
export function creditCardCashStillDue(
  bill: Pick<CreditCardPaymentBill, 'cardId' | 'amount' | 'statementDate' | 'minimumPayment'>,
  transactions: Transaction[],
): number {
  const paid = paymentsAfterStatement(bill, transactions).reduce((sum, tx) => sum + tx.amount, 0)
  if (paid <= 0.001) return Math.max(0, bill.amount)
  const minimum = typeof bill.minimumPayment === 'number'
    ? Math.min(Math.max(0, bill.minimumPayment), bill.amount)
    : bill.amount
  if (minimum <= 0.001 || paid + 0.001 >= minimum) return 0
  return Math.round((minimum - paid) * 100) / 100
}

/**
 * Convert a credit card payment bill to a BillReminder for display.
 */
export function creditCardBillToReminder(
  ccBill: CreditCardPaymentBill,
  year: number,
  month: number,
  monthTransactions: Transaction[],
  today: Date = new Date(),
): BillReminder {
  const todayStart = startOfLocalDay(today)
  const viewingCurrent =
    today.getFullYear() === year && today.getMonth() === month
  const viewingPast =
    year < today.getFullYear() ||
    (year === today.getFullYear() && month < today.getMonth())

  const actualDueDate = new Date(ccBill.dueDate)
  const recommendedPaymentDate = new Date(ccBill.scheduledDueDate)
  const dueDate = recommendedPaymentDate
  const dueStart = startOfLocalDay(dueDate)
  const msPerDay = 24 * 60 * 60 * 1000
  const daysUntilDue = Math.round((dueStart.getTime() - todayStart.getTime()) / msPerDay)

  const appliedPayments = paymentsAfterStatement(ccBill, monthTransactions)
  const paidTotal = appliedPayments.reduce((sum, tx) => sum + tx.amount, 0)
  const cashStillDue = creditCardCashStillDue(ccBill, monthTransactions)
  const minimumSettled = cashStillDue <= 0.001 && paidTotal > 0.001 && paidTotal + 0.001 < ccBill.amount
  const paid = appliedPayments[0]

  let status: BillReminderStatus
  if (paid && cashStillDue <= 0.001) {
    status = 'paid'
  } else if (viewingPast) {
    status = 'unpaid'
  } else if (viewingCurrent && daysUntilDue < 0) {
    status = 'overdue'
  } else if (viewingCurrent && daysUntilDue <= 3) {
    status = 'due-soon'
  } else {
    status = 'upcoming'
  }

  // Create a minimal RecurringBill-like object for the reminder
  const virtualBill: RecurringBill = {
    id: ccBill.id,
    userId: '', // Not stored in Firestore
    name: `Credit Card Payment - ${ccBill.cardName}`,
    amount: ccBill.amount,
    category: ccBill.category,
    dueDay: ccBill.dueDay,
    startsOn: `${recommendedPaymentDate.getFullYear()}-${String(recommendedPaymentDate.getMonth() + 1).padStart(2, '0')}`,
    durationValue: 1,
    durationUnit: 'months',
    notes: `•••• ${ccBill.lastFour}`,
    active: true,
    createdAt: new Date().toISOString(),
  }

  return {
    bill: virtualBill,
    dueDate,
    status,
    daysUntilDue,
    paidTransactionId: paid?.id ?? null,
    paymentNumber: 1,
    totalPayments: 1,
    endsOn: `${dueDate.getFullYear()}-${String(dueDate.getMonth() + 1).padStart(2, '0')}`,
    recommendedPaymentDate,
    actualDueDate,
    // Mark this as a credit card payment bill for special handling
    isCreditCardPayment: true,
    creditCardId: ccBill.cardId,
    cardColor: ccBill.color,
    cashStillDue,
    ...(typeof ccBill.minimumPayment === 'number' ? { minimumPayment: ccBill.minimumPayment } : {}),
    ...(minimumSettled ? { minimumSettled: true } : {}),
    ...(ccBill.installments ? { installments: ccBill.installments } : {}),
  }
}

/** One reminder row per amortization. The amount stays inside the card payment, so these rows are not a second bill. */
export function expandInstallmentReminders(reminder: BillReminder): BillReminder[] {
  const lines = reminder.installments ?? []
  if (lines.length === 0) return []
  const cardName = reminder.bill.name.replace(/^Credit Card Payment - /, '')

  return lines.map((line, index) => ({
    ...reminder,
    bill: {
      ...reminder.bill,
      id: `${reminder.bill.id}:installment:${index}`,
      name: line.label,
      amount: line.amount,
      category: 'Installment',
      notes: `Included in the ${cardName} payment`,
    },
    paymentNumber: line.number ?? index + 1,
    totalPayments: line.term ?? Math.max(lines.length, 1),
    isCreditCardPayment: false,
    isInstallmentPart: true,
    installments: undefined,
  }))
}

function monthIndex(year: number, month: number): number {
  return year * 12 + month
}

function planReminderKey(cardId: string, label: string, term?: number): string {
  return `${cardId}:${installmentPlanKey({ label, amount: 0, term })}`
}

/** Installment rows for plans whose next bill is this month, next month, or was booked this month. */
export function upcomingInstallmentReminders(
  plans: CardInstallment[],
  cards: CreditCard[],
  year: number,
  month: number,
  monthTransactions: Transaction[],
  coveredKeys: Set<string>,
): BillReminder[] {
  const viewed = monthIndex(year, month)
  const reminders: BillReminder[] = []

  for (const plan of plans) {
    const pool = groupCreditCards(cards).find((item) => item.cards.some((card) => card.id === plan.cardId))
    const billingCard = pool?.primary ?? cards.find((card) => card.id === plan.cardId)
    if (!billingCard?.active) continue

    const schedule = computeInstallmentSchedule(plan, billingCard)
    const [bookedYear, bookedMonth] = plan.bookedOn.split('-').map(Number)
    const booked = monthIndex(bookedYear, (bookedMonth ?? 1) - 1)

    // Check for Credit-to-Cash service fee (appears on current statement)
    const serviceFee = computeCreditToCashServiceFee(plan, billingCard)
    if (serviceFee) {
      const feeMonth = monthIndex(serviceFee.billingDate.getFullYear(), serviceFee.billingDate.getMonth())
      if (feeMonth === viewed || feeMonth === viewed + 1) {
        const feeLabel = `${installmentLabel(plan)} service fee`
        if (!coveredKeys.has(planReminderKey(billingCard.id, feeLabel, plan.termMonths))) {
          const period = computeStatementPeriod(billingCard, serviceFee.billingDate.getFullYear(), serviceFee.billingDate.getMonth())
          const payBy = previousPhilippineBankingDay(period.dueDate, 3)
          const parent = creditCardBillToReminder(
            {
              id: `installment-plan:${plan.id}:service-fee`,
              cardId: billingCard.id,
              cardName: billingCard.name,
              lastFour: billingCard.lastFour,
              amount: serviceFee.amount,
              dueDate: period.dueDate,
              scheduledDueDate: payBy,
              dueDay: payBy.getDate(),
              category: 'Credit card payment',
              color: billingCard.color,
              statementDate: serviceFee.billingDate,
              installmentsOnly: true,
              installments: [{
                label: feeLabel,
                amount: serviceFee.amount,
                number: 0,
                term: plan.termMonths,
              }],
            },
            year,
            month,
            monthTransactions,
          )
          reminders.push(...expandInstallmentReminders(parent))
        }
      }
    }

    const row = schedule.find((item) => {
      const billed = monthIndex(item.billingDate.getFullYear(), item.billingDate.getMonth())
      return billed === viewed || billed === viewed + 1 || (booked === viewed && item.number === 1)
    })
    if (!row) continue

    const label = `${installmentLabel(plan)} installment ${row.number}/${plan.termMonths}`
    if (coveredKeys.has(planReminderKey(billingCard.id, label, plan.termMonths))) continue

    const period = computeStatementPeriod(billingCard, row.billingDate.getFullYear(), row.billingDate.getMonth())
    const payBy = previousPhilippineBankingDay(period.dueDate, 3)
    const parent = creditCardBillToReminder(
      {
        id: `installment-plan:${plan.id}:${row.number}`,
        cardId: billingCard.id,
        cardName: billingCard.name,
        lastFour: billingCard.lastFour,
        amount: row.amount,
        dueDate: period.dueDate,
        scheduledDueDate: payBy,
        dueDay: payBy.getDate(),
        category: 'Credit card payment',
        color: billingCard.color,
        statementDate: row.billingDate,
        installmentsOnly: true,
        installments: [{
          label,
          amount: row.amount,
          number: row.number,
          term: plan.termMonths,
        }],
      },
      year,
      month,
      monthTransactions,
    )
    reminders.push(...expandInstallmentReminders(parent))
  }

  return reminders
}

