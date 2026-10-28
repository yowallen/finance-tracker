import type { CardIssuer, CreditCard, InterestProjection, ProjectedBalance } from '../../types/creditCard'
import type { Transaction } from '../../types/transaction'

const BPI_MINIMUM_PAYMENT = 850
const DAY_MS = 24 * 60 * 60 * 1000

const ISSUER_NAME_MARKERS: Array<{ issuer: CardIssuer; markers: string[] }> = [
  { issuer: 'bpi', markers: ['bpi'] },
  { issuer: 'eastwest', markers: ['eastwest', 'east west'] },
  { issuer: 'metrobank', markers: ['metrobank', 'metro bank'] },
  { issuer: 'unionbank', markers: ['unionbank', 'union bank'] },
]

export function getMinimumPaymentOverride(card: Pick<CreditCard, 'name' | 'minimumPaymentOverride'>): number | undefined {
  if (card.minimumPaymentOverride !== undefined) {
    return card.minimumPaymentOverride
  }

  return card.name.trim().toLowerCase().includes('bpi') ? BPI_MINIMUM_PAYMENT : undefined
}

function issuerOf(card: Pick<CreditCard, 'issuer' | 'name'>): CardIssuer | undefined {
  if (card.issuer) return card.issuer
  const name = card.name.trim().toLowerCase()
  return ISSUER_NAME_MARKERS.find((entry) => entry.markers.some((marker) => name.includes(marker)))?.issuer
}

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function addLocalDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}

function dayKey(date: Date): string {
  const local = startOfLocalDay(date)
  const month = String(local.getMonth() + 1).padStart(2, '0')
  const day = String(local.getDate()).padStart(2, '0')
  return `${local.getFullYear()}-${month}-${day}`
}

/** Monthly nominal rate from stored annual APR (36 → 0.03). */
export function issuerMonthlyRate(card: Pick<CreditCard, 'apr'>): number {
  const apr = card.apr ?? 0
  if (apr <= 0) return 0
  return apr / 100 / 12
}

/**
 * Daily finance-charge factor.
 * BPI / Metrobank / unknown: monthly × 12 / 360.
 * EastWest / UnionBank: monthly / 30.
 */
export function issuerDailyRate(card: Pick<CreditCard, 'apr' | 'issuer' | 'name'>): number {
  const monthly = issuerMonthlyRate(card)
  if (monthly <= 0) return 0
  const issuer = issuerOf(card)
  if (issuer === 'eastwest' || issuer === 'unionbank') return monthly / 30
  return (monthly * 12) / 360
}

/**
 * First day retail interest accrues for this statement.
 * `periodStart` is the day after the previous statement (computeStatementPeriod.startDate).
 * EastWest includes the previous statement date; others start the day after.
 */
export function retailAccrualStart(
  card: Pick<CreditCard, 'issuer' | 'name'>,
  periodStart: Date,
): Date {
  const start = startOfLocalDay(periodStart)
  if (issuerOf(card) === 'eastwest') return addLocalDays(start, -1)
  return start
}

export interface StatementInterestPayment {
  occurredAt: Date
  amount: number
}

/**
 * Sum payments and credits in `transactions` that occurred on or before the end of `cutoff`'s day.
 */
export function sumPaymentsThrough(transactions: Transaction[], cutoff: Date): number {
  const endOfCutoffDay = new Date(cutoff)
  endOfCutoffDay.setHours(23, 59, 59, 999)
  const end = endOfCutoffDay.getTime()

  return transactions.reduce((sum, tx) => {
    const t = new Date(tx.occurredAt).getTime()
    if (!Number.isFinite(t) || t > end) return sum
    const isCredit = tx.creditCardPayment === true ||
      tx.type === 'income' ||
      (tx.type === 'savings' && tx.savingsDirection === 'withdraw')
    return isCredit ? sum + tx.amount : sum
  }, 0)
}

function paymentsByDay(payments: StatementInterestPayment[]): Map<string, number> {
  const byDay = new Map<string, number>()
  for (const payment of payments) {
    if (!(payment.amount > 0) || Number.isNaN(payment.occurredAt.getTime())) continue
    const key = dayKey(payment.occurredAt)
    byDay.set(key, (byDay.get(key) ?? 0) + payment.amount)
  }
  return byDay
}

function paymentsThroughDue(payments: StatementInterestPayment[], previousDueDate: Date): number {
  const end = startOfLocalDay(previousDueDate).getTime() + DAY_MS - 1
  return payments.reduce((sum, payment) => {
    const t = payment.occurredAt.getTime()
    if (!Number.isFinite(t) || t > end) return sum
    return sum + payment.amount
  }, 0)
}

/**
 * Retail finance charge on the unpaid previous statement only.
 * Current-cycle purchases are excluded. Full pay by the previous due date waives interest.
 */
export function computeInterest(
  card: CreditCard,
  previousBalance: number,
  statementDate: Date,
  periodStart: Date,
  previousDueDate: Date,
  payments: StatementInterestPayment[] = [],
): number {
  const unpaidStart = Math.max(0, previousBalance)
  if (unpaidStart <= 0.005) return 0
  if (!(card.apr && card.apr > 0)) return 0

  if (paymentsThroughDue(payments, previousDueDate) >= unpaidStart - 0.005) {
    return 0
  }

  const monthly = issuerMonthlyRate(card)
  if (card.interestCalculationMethod === 'monthly') {
    const paidInWindow = payments.reduce((sum, payment) => sum + payment.amount, 0)
    return Math.max(0, unpaidStart - paidInWindow) * monthly
  }

  const daily = issuerDailyRate(card)
  if (daily <= 0) return 0

  const credited = paymentsByDay(payments)
  let unpaid = unpaidStart
  let interest = 0
  const end = startOfLocalDay(statementDate)
  let cursor = retailAccrualStart(card, periodStart)

  while (cursor.getTime() <= end.getTime()) {
    const paidToday = credited.get(dayKey(cursor)) ?? 0
    if (paidToday > 0) unpaid = Math.max(0, unpaid - paidToday)
    if (unpaid > 0.005) interest += unpaid * daily
    cursor = addLocalDays(cursor, 1)
  }

  return Math.max(0, interest)
}

/**
 * Compute minimum payment including interest.
 */
export function computeMinimumPaymentWithInterest(
  statementBalance: number,
  apr: number,
  minimumPaymentPercent: number = 0.03,
  minimumFixedAmount: number = 100,
): number {
  const interest = statementBalance * (apr / 100) / 12
  const principalPayment = Math.max(statementBalance * minimumPaymentPercent, minimumFixedAmount)
  return Math.min(statementBalance, principalPayment + interest)
}

/**
 * Build interest projection for a card.
 * Projects balance month by month until paid off or max months reached.
 */
export function projectInterest(
  card: CreditCard,
  currentBalance: number,
  monthsToProject: number = 24,
  fixedPayment?: number,
  asOf: Date = new Date(),
): InterestProjection {
  const apr = card.apr ?? 0
  if (apr <= 0 || currentBalance <= 0) {
    return {
      cardId: card.id,
      cardName: card.name,
      apr: 0,
      currentBalance: 0,
      monthlyInterestRate: 0,
      dailyInterestRate: 0,
      ...(getMinimumPaymentOverride(card) !== undefined
        ? { minimumPaymentOverride: getMinimumPaymentOverride(card) }
        : {}),
      projectedBalances: [],
      projectedBalancesMinPay: [],
      totalInterestIfMinPay: 0,
      monthsToPayoffMinPay: 0,
      totalInterestIfFixedPay: 0,
      monthsToPayoffFixedPay: 0,
      fixedPaymentAmount: 0,
    }
  }

  const monthlyRate = issuerMonthlyRate(card)
  const daily = issuerDailyRate(card)

  // Scenario 1: Minimum payment only
  let balanceMinPay = currentBalance
  let totalInterestMinPay = 0
  let monthsMinPay = 0
  const projectedMinPay: ProjectedBalance[] = []

  for (let month = 0; month < monthsToProject && balanceMinPay > 0; month++) {
    const interest = balanceMinPay * monthlyRate
    const minimumPaymentOverride = getMinimumPaymentOverride(card)
    const minimumPayment = minimumPaymentOverride !== undefined
      ? Math.min(balanceMinPay, minimumPaymentOverride)
      : computeMinimumPaymentWithInterest(balanceMinPay, apr)
    const payment = minimumPayment
    const principal = payment - interest
    const newBalance = Math.max(0, balanceMinPay - principal)

    projectedMinPay.push({
      month,
      year: asOf.getFullYear() + Math.floor((asOf.getMonth() + month) / 12),
      startingBalance: balanceMinPay,
      interestCharged: interest,
      payment,
      endingBalance: newBalance,
      isPaidOff: newBalance <= 0,
    })

    totalInterestMinPay += interest
    balanceMinPay = newBalance
    monthsMinPay = month + 1
    if (newBalance <= 0) break
  }

  // Scenario 2: Fixed payment
  const minimumPaymentOverride = getMinimumPaymentOverride(card)
  const firstMinimumPayment = minimumPaymentOverride !== undefined
    ? Math.min(currentBalance, minimumPaymentOverride)
    : computeMinimumPaymentWithInterest(currentBalance, apr)
  const defaultFixedPayment = Math.max(currentBalance * 0.05, 500)
  const fixedPayAmount = Math.max(fixedPayment ?? defaultFixedPayment, firstMinimumPayment)
  let balanceFixedPay = currentBalance
  let totalInterestFixedPay = 0
  let monthsFixedPay = 0
  const projectedFixedPay: ProjectedBalance[] = []

  for (let month = 0; month < monthsToProject && balanceFixedPay > 0; month++) {
    const interest = balanceFixedPay * monthlyRate
    const payment = Math.min(fixedPayAmount, balanceFixedPay + interest)
    const principal = payment - interest
    const newBalance = Math.max(0, balanceFixedPay - principal)

    projectedFixedPay.push({
      month,
      year: asOf.getFullYear() + Math.floor((asOf.getMonth() + month) / 12),
      startingBalance: balanceFixedPay,
      interestCharged: interest,
      payment,
      endingBalance: newBalance,
      isPaidOff: newBalance <= 0,
    })

    totalInterestFixedPay += interest
    balanceFixedPay = newBalance
    monthsFixedPay = month + 1
    if (newBalance <= 0) break
  }

  const projectedBalances = projectedFixedPay.length > 0 ? projectedFixedPay : projectedMinPay

  return {
    cardId: card.id,
    cardName: card.name,
    apr,
    currentBalance,
    monthlyInterestRate: monthlyRate,
    dailyInterestRate: daily,
    ...(card.minimumPaymentOverride !== undefined
      ? { minimumPaymentOverride: card.minimumPaymentOverride }
      : {}),
    projectedBalances,
    projectedBalancesMinPay: projectedMinPay,
    totalInterestIfMinPay: totalInterestMinPay,
    monthsToPayoffMinPay: monthsMinPay,
    totalInterestIfFixedPay: totalInterestFixedPay,
    monthsToPayoffFixedPay: monthsFixedPay,
    fixedPaymentAmount: fixedPayAmount,
  }
}
