import type { CreditCard, InterestProjection, ProjectedBalance } from '../../types/creditCard'
import type { Transaction } from '../../types/transaction'

const BPI_MINIMUM_PAYMENT = 850

export function getMinimumPaymentOverride(card: Pick<CreditCard, 'name' | 'minimumPaymentOverride'>): number | undefined {
  if (card.minimumPaymentOverride !== undefined) {
    return card.minimumPaymentOverride
  }

  return card.name.trim().toLowerCase().includes('bpi') ? BPI_MINIMUM_PAYMENT : undefined
}

/**
 * Get daily and monthly interest rates from APR.
 * APR is a percentage (e.g., 3.5 for 3.5%)
 */
function getInterestRates(apr: number): { daily: number; monthly: number } {
  const decimal = apr / 100
  return {
    daily: decimal / 365,
    monthly: decimal / 12,
  }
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

/**
 * Compute interest for a statement period based on the card's APR and calculation method.
 * Returns the interest amount to be added to the balance.
 *
 * No interest is charged when the previous statement balance was paid in full
 * by the previous due date (`paymentsByPreviousDue` covers `previousBalance`).
 */
export function computeInterest(
  card: CreditCard,
  previousBalance: number,
  newCharges: number,
  paymentsCredits: number,
  statementDate: Date,
  startDate: Date,
  paymentsByPreviousDue: number,
): number {
  const apr = card.apr
  if (!apr || apr <= 0) return 0

  if (paymentsByPreviousDue >= previousBalance - 0.005) {
    return 0
  }

  const { daily, monthly } = getInterestRates(apr)
  const calculationMethod = card.interestCalculationMethod ?? 'daily'

  if (calculationMethod === 'daily') {
    // Daily balance method: interest = daily_rate * average_daily_balance * days_in_period
    // Simplified: use statement balance as average daily balance
    const daysInPeriod = Math.floor((statementDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24))
    const averageDailyBalance = previousBalance + newCharges - paymentsCredits
    return Math.max(0, averageDailyBalance * daily * Math.max(1, daysInPeriod))
  } else {
    // Monthly balance method: interest = monthly_rate * statement_balance
    const statementBalance = Math.max(0, previousBalance + newCharges - paymentsCredits)
    return statementBalance * monthly
  }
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

  const { daily, monthly } = getInterestRates(apr)
  const monthlyRate = monthly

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

  // Combine projections (use fixed payment projection for display)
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