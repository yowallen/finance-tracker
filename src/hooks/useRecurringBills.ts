import { useEffect, useMemo, useState } from 'react'
import {
  buildBillReminders,
  createRecurringBill,
  deleteRecurringBill,
  subscribeRecurringBills,
  updateRecurringBill,
} from '../services/recurringBills'
import { computePoolStatement, groupCreditCards } from '../services/creditCards'
import {
  generateCreditCardPaymentBills,
  creditCardBillToReminder,
  enrichStatementsWithProjectedBills,
  expandInstallmentReminders,
  reminderBillsForMonth,
  upcomingInstallmentReminders,
  type CreditCardPaymentBill,
} from '../services/creditCardBills'
import type { CardInstallment } from '../types/cardInstallment'
import type { BillReminder, RecurringBill, RecurringBillInput } from '../types/recurringBill'
import type { Transaction } from '../types/transaction'
import type { CreditCard, CreditCardStatement } from '../types/creditCard'

export interface UseRecurringBillsReturn {
  bills: RecurringBill[]
  reminders: BillReminder[]
  ccPaymentBills: CreditCardPaymentBill[]
  loading: boolean
  error: string | null
  add: (input: RecurringBillInput) => Promise<void>
  update: (id: string, input: RecurringBillInput) => Promise<void>
  remove: (id: string) => Promise<void>
}

export function useRecurringBills(
  userId: string | undefined,
  year: number,
  month: number,
  monthTransactions: Transaction[],
  cards: CreditCard[],
  statements: CreditCardStatement[],
  allTransactions: Transaction[],
  installmentPlans: CardInstallment[] = [],
): UseRecurringBillsReturn {
  const [bills, setBills] = useState<RecurringBill[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!userId) {
      return
    }

    const unsubscribe = subscribeRecurringBills(
      userId,
      (items) => {
        setBills(items)
        setLoading(false)
        setError(null)
      },
      (err) => {
        setError(err.message)
        setLoading(false)
      },
    )

    return unsubscribe
  }, [userId])

  const visibleBills = useMemo(() => (userId ? bills : []), [userId, bills])

  // Generate credit card payment bills from cards and statements
  const ccPaymentBills = useMemo(
    () => {
      const pools = groupCreditCards(cards)
      const neighboring = [-1, 1].flatMap((offset) => {
        const date = new Date(year, month + offset, 1)
        return pools.map((pool) =>
          computePoolStatement(pool, allTransactions, date.getFullYear(), date.getMonth()),
        )
      })
      const withProjected = enrichStatementsWithProjectedBills(
        [...statements, ...neighboring],
        visibleBills,
        allTransactions,
      )
      return reminderBillsForMonth(
        generateCreditCardPaymentBills(cards, withProjected, visibleBills, allTransactions),
        year,
        month,
      )
    },
    [cards, statements, allTransactions, year, month, visibleBills],
  )

  // Combine regular reminders with credit card payment reminders
  const reminders = useMemo(() => {
    const regularReminders = buildBillReminders(visibleBills, monthTransactions, year, month)
    const ccReminders = ccPaymentBills.flatMap((ccBill) => {
      const reminder = creditCardBillToReminder(ccBill, year, month, allTransactions)
      const parts = expandInstallmentReminders(reminder)
      return ccBill.installmentsOnly ? parts : [reminder, ...parts]
    })
    const covered = new Set(
      ccReminders
        .filter((reminder) => reminder.isInstallmentPart)
        .map((reminder) => `${reminder.creditCardId ?? ''}:${reminder.bill.name.replace(/ installment \d+\/\d+$/, '')}|${reminder.totalPayments}`),
    )
    const planReminders = upcomingInstallmentReminders(
      installmentPlans,
      cards,
      year,
      month,
      allTransactions,
      covered,
    )
    // Sort: overdue/due-soon first, then by due day
    const all = [...regularReminders, ...ccReminders, ...planReminders]
    return all.sort((a, b) => {
      const rank: Record<string, number> = {
        overdue: 0,
        'due-soon': 1,
        upcoming: 2,
        unpaid: 3,
        paid: 4,
      }
      const aRank = rank[a.status] ?? 99
      const bRank = rank[b.status] ?? 99
      return aRank - bRank || a.dueDate.getTime() - b.dueDate.getTime()
    })
  }, [visibleBills, monthTransactions, allTransactions, year, month, ccPaymentBills, installmentPlans, cards])

  async function add(input: RecurringBillInput): Promise<void> {
    if (!userId) throw new Error('Missing user id.')
    await createRecurringBill(userId, input)
  }

  async function update(id: string, input: RecurringBillInput): Promise<void> {
    await updateRecurringBill(id, input)
  }

  async function remove(id: string): Promise<void> {
    await deleteRecurringBill(id)
  }

  return {
    bills: visibleBills,
    reminders,
    ccPaymentBills,
    loading: userId ? loading : false,
    error,
    add,
    update,
    remove,
  }
}
