import type { CardInstallment, CardInstallmentInput } from '../types/cardInstallment'
import type { CreditCard, CreditCardInput } from '../types/creditCard'
import type { RecurringBill, RecurringBillInput } from '../types/recurringBill'
import type { SavingsGoal, SavingsGoalInput } from '../types/savingsGoal'
import type { Transaction, TransactionInput } from '../types/transaction'

export function billToInput(bill: RecurringBill): RecurringBillInput {
  return {
    name: bill.name,
    amount: bill.amount,
    category: bill.category,
    dueDay: bill.dueDay,
    startsOn: bill.startsOn,
    durationValue: bill.durationValue,
    durationUnit: bill.durationUnit,
    notes: bill.notes,
    active: bill.active,
    ...(bill.creditCardMonths ? { creditCardMonths: bill.creditCardMonths } : {}),
  }
}

export function goalToInput(goal: SavingsGoal): SavingsGoalInput {
  return {
    name: goal.name,
    targetAmount: goal.targetAmount,
    notes: goal.notes,
    imageDataUrl: goal.imageDataUrl,
  }
}

export function txToInput(tx: Transaction): TransactionInput {
  return {
    type: tx.type,
    amount: tx.amount,
    category: tx.category,
    description: tx.description,
    occurredAt: tx.occurredAt,
    ...(tx.recurringBillId ? { recurringBillId: tx.recurringBillId } : {}),
    ...(tx.creditCardId ? { creditCardId: tx.creditCardId } : {}),
    ...(typeof tx.cashbackEarned === 'number' ? { cashbackEarned: tx.cashbackEarned } : {}),
    ...(tx.creditCardPayment ? { creditCardPayment: true } : {}),
    ...(tx.cashbackCredit ? { cashbackCredit: true } : {}),
    ...(typeof tx.isAnnualFee === 'boolean' ? { isAnnualFee: tx.isAnnualFee } : {}),
    ...(tx.cashAdvance ? { cashAdvance: true } : {}),
    ...(typeof tx.cashAdvanceMonthlyRate === 'number' ? { cashAdvanceMonthlyRate: tx.cashAdvanceMonthlyRate } : {}),
    ...(tx.installmentPlanId ? { installmentPlanId: tx.installmentPlanId } : {}),
    ...(tx.installmentPurchase ? { installmentPurchase: true } : {}),
    ...(tx.savingsDirection ? { savingsDirection: tx.savingsDirection } : {}),
    ...(tx.importKey ? { importKey: tx.importKey } : {}),
  }
}

export function installmentToInput(plan: CardInstallment): CardInstallmentInput {
  return {
    cardId: plan.cardId,
    ...(plan.kind ? { kind: plan.kind } : {}),
    creditLine: plan.creditLine,
    ...(plan.madnessPrincipal !== undefined ? { madnessPrincipal: plan.madnessPrincipal } : {}),
    principal: plan.principal,
    monthlyAddOnRate: plan.monthlyAddOnRate,
    termMonths: plan.termMonths,
    bookedOn: plan.bookedOn,
    ...(plan.processingFee !== undefined ? { processingFee: plan.processingFee } : {}),
    ...(plan.notes ? { notes: plan.notes } : {}),
  }
}

export function cardToInput(card: CreditCard): CreditCardInput {
  return {
    name: card.name,
    lastFour: card.lastFour,
    limit: card.limit,
    statementDay: card.statementDay,
    dueDay: card.dueDay,
    dueDayOffset: card.dueDayOffset,
    color: card.color,
    active: card.active,
    apr: card.apr,
    interestCalculationMethod: card.interestCalculationMethod,
    gracePeriodDays: card.gracePeriodDays,
    minimumPaymentOverride: card.minimumPaymentOverride,
    madnessLimit: card.madnessLimit,
    madnessUsed: card.madnessUsed,
    rewardName: card.rewardName,
    rewardType: card.rewardType,
    pointsPerSpend: card.pointsPerSpend,
    pointsSpendIncrement: card.pointsSpendIncrement,
    pointsRules: card.pointsRules,
    rewardDescription: card.rewardDescription,
    cashbackCap: card.cashbackCap,
    cashbackYearlyCap: card.cashbackYearlyCap,
    cashbackUsesFullThousandBlocks: card.cashbackUsesFullThousandBlocks,
    cashbackStartingBalance: card.cashbackStartingBalance,
    cashbackRedeemed: card.cashbackRedeemed,
    cashbackMinSpend: card.cashbackMinSpend,
    cashbackRules: card.cashbackRules,
  }
}
