import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BookMarked, ChevronLeft, Compass, LogOut } from 'lucide-react'
import type { User } from 'firebase/auth'
import { PaluwaganSection } from './Paluwagan'
import { AnalyticsSection } from './AnalyticsSection'
import { BillReminders } from './BillReminders'
import { CreditCards } from './CreditCards'
import { FinanceCalendar } from './FinanceCalendar'
import { LoadingState } from './LoadingState'
import { MobileBottomNav } from './MobileBottomNav'
import { MonthSelector } from './MonthSelector'
import { usePaydayBudget } from '../hooks/usePaydayBudget'
import { usePaluwagan } from '../hooks/usePaluwagan'
import { MonthSummary } from './MonthSummary'
import { SavingsGoals } from './SavingsGoals'
import { SectionTutorial } from './SectionTutorial'
import { ThemeToggle } from './ThemeToggle'
import { TransactionForm } from './TransactionForm'
import { TransactionHistoryPanel } from './TransactionHistoryPanel'
import { TransactionList } from './TransactionList'
import { TransactionSheet } from './TransactionSheet'
import { UndoToast, type PendingUndo, type UndoResource } from './UndoToast'
import { useCreditCards } from '../hooks/useCreditCards'
import { useRecurringBills } from '../hooks/useRecurringBills'
import { useSavingsGoals } from '../hooks/useSavingsGoals'
import { useTransactions } from '../hooks/useTransactions'
import {
  buildBalanceOutlook,
  computeMonthNetThroughDay,
  computeRunningBalanceForDay,
  computeRunningBalanceForMonth,
} from '../services/balanceOutlook'
import {
  buildMonthlySavingsHistory,
  buildMonthlySpendingHistory,
  computeMonthlySavingsStats,
  computeMonthlySpendingStats,
  reconcileTransactionCashbackValues,
} from '../services/transactions'
import type { BillReminder, RecurringBill } from '../types/recurringBill'
import type { CreditCard, PaymentAllocationPlan } from '../types/creditCard'
import type { CardInstallment } from '../types/cardInstallment'
import { installmentLabel } from '../types/cardInstallment'
import { isPostedInstallmentFee } from '../services/cardInstallments'
import { enrichStatementsWithProjectedBills } from '../services/creditCardBills'
import type { CashAdvanceRequest, CreditToCashRequest, InstallmentPurchaseRequest } from './CardCashSheet'
import { useCardInstallments } from '../hooks/useCardInstallments'
import type { SavingsGoal } from '../types/savingsGoal'
import type { ThemeMode } from '../lib/theme'
import type { Transaction, TransactionInput } from '../types/transaction'
import { useToday } from '../hooks/useToday'
import { dateInputToIso, formatMoney } from '../lib/format'
import { isFeatureEnabled } from '../lib/featureFlags'
import { billToInput, cardToInput, goalToInput, installmentToInput, txToInput } from '../lib/inputMappers'
import { useHashRoute, type LedgerView } from '../lib/useHashRoute'
import { useInstallPrompt } from '../lib/useInstallPrompt'
import { hasSeenTutorial } from '../lib/tutorial'
import '../App.css'
import '../styles/mobile.css'

const CsvImportSheet = lazy(() => import('./CsvImportSheet').then((mod) => ({ default: mod.CsvImportSheet })))
const PaydayBudget = lazy(() => import('./PaydayBudget').then((mod) => ({ default: mod.PaydayBudget })))

/** Heading id to refocus after an Undo restores a deleted item. */
const UNDO_FOCUS_TARGET: Record<UndoResource, string> = {
  transaction: 'list-heading',
  bill: 'reminders-heading',
  goal: 'savings-heading',
  card: 'cc-heading',
  installment: 'cc-heading',
}

interface LedgerAppProps {
  user: User
  theme: ThemeMode
  onToggleTheme: () => void
  onLogOut: () => void
}

function formatAttentionDue(date: Date): string {
  return new Intl.DateTimeFormat('en-PH', {
    month: 'short',
    day: 'numeric',
  }).format(date)
}

function reminderStatusLabel(reminder: BillReminder): string {
  const absDays = Math.abs(reminder.daysUntilDue)
  const dayWord = absDays === 1 ? 'day' : 'days'

  switch (reminder.status) {
    case 'paid':
      return 'Paid'
    case 'overdue':
      return `Overdue by ${absDays} ${dayWord}`
    case 'due-soon': {
      if (reminder.daysUntilDue === 0) return 'Due today'
      const dueWord = reminder.daysUntilDue === 1 ? 'day' : 'days'
      return `Due in ${reminder.daysUntilDue} ${dueWord}`
    }
    case 'unpaid':
      return 'Not paid'
    default:
      return `Due day ${reminder.bill.dueDay}`
  }
}

function LedgerApp({ user, theme, onToggleTheme, onLogOut }: Readonly<LedgerAppProps>) {
  const today = useToday()
  const { view, go } = useHashRoute()
  const installPrompt = useInstallPrompt()
  const [pinnedMonth, setPinnedMonth] = useState<{ year: number; month: number } | null>(null)
  const year = pinnedMonth?.year ?? today.getFullYear()
  const month = pinnedMonth?.month ?? today.getMonth()
  const isCurrentMonth = year === today.getFullYear() && month === today.getMonth()
  const [editing, setEditing] = useState<Transaction | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [csvImportOpen, setCsvImportOpen] = useState(false)
  const [manualTour, setManualTour] = useState(false)
  const [autoTourClosed, setAutoTourClosed] = useState(false)
  const [tourSession, setTourSession] = useState(0)
  const [actionError, setActionError] = useState<string | null>(null)
  const [online, setOnline] = useState(() => navigator.onLine)
  const [pendingUndo, setPendingUndo] = useState<PendingUndo | null>(null)
  const undoIdRef = useRef(0)

  const userId = user.uid

  const {
    transactions,
    allTransactions,
    summary,
    existingImportKeys,
    loading: txLoading,
    fromCache: txFromCache,
    hasPendingWrites,
    error: txError,
    add,
    addBatch,
    update,
    remove,
  } = useTransactions(userId, year, month)

  const monthTransactions = useMemo(
    () => transactions.filter((tx) => !isPostedInstallmentFee(tx)),
    [transactions],
  )
  const ledgerTransactions = useMemo(
    () => allTransactions.filter((tx) => !isPostedInstallmentFee(tx)),
    [allTransactions],
  )

  const {
    plans: installmentPlans,
    error: installmentError,
    add: addInstallment,
    remove: removeInstallment,
  } = useCardInstallments(userId)

  const {
    cards,
    activeCards,
    statements,
    cardTransactions,
    totalOutstanding,
    totalAvailableCredit,
    utilizationHistories,
    cardById,
    loading: ccLoading,
    error: ccError,
    add: addCard,
    update: updateCard,
    remove: removeCard,
  } = useCreditCards(userId, allTransactions, year, month, installmentPlans)

  const {
    journey: savingsJourney,
    loading: goalsLoading,
    error: goalsError,
    add: addGoal,
    update: updateGoal,
    contribute: contributeGoal,
    remove: removeGoal,
  } = useSavingsGoals(userId, allTransactions)

  const {
    bills,
    reminders,
    ccPaymentBills,
    loading: billLoading,
    error: billError,
    add: addBill,
    update: updateBill,
    remove: removeBill,
  } = useRecurringBills(userId, year, month, monthTransactions, cards, statements, cardTransactions, installmentPlans)

  const statementsWithProjected = useMemo(
    () => enrichStatementsWithProjectedBills(statements, bills, cardTransactions),
    [statements, bills, cardTransactions],
  )

  const paydayBudgetEnabled = isFeatureEnabled('paydayBudget')
  const { settings: paydaySettings, periods: paydayPeriods, save: savePayday } = usePaydayBudget(
    userId,
    year,
    month,
    allTransactions,
    reminders,
    paydayBudgetEnabled,
  )

  const {
    circles: paluwaganCircles,
    loading: paluwaganLoading,
    error: paluwaganError,
    add: addPaluwagan,
    update: updatePaluwagan,
    remove: removePaluwagan,
    setContributions: setPaluwaganContributions,
  } = usePaluwagan(userId)

  const dataLoading = txLoading || billLoading || goalsLoading
  const isFreshAccount = !dataLoading
    && !txFromCache
    && allTransactions.length === 0
    && bills.length === 0
    && cards.length === 0
    && savingsJourney.stops.length === 0
    && savingsJourney.savedAmount === 0
  const tourOpen = manualTour || (isFreshAccount && !autoTourClosed && !hasSeenTutorial(userId))

  useEffect(() => {
    function updateOnline() {
      setOnline(navigator.onLine)
    }
    window.addEventListener('online', updateOnline)
    window.addEventListener('offline', updateOnline)
    return () => {
      window.removeEventListener('online', updateOnline)
      window.removeEventListener('offline', updateOnline)
    }
  }, [])

  function openTour() {
    setTourSession((session) => session + 1)
    setManualTour(true)
  }

  function closeTour() {
    setManualTour(false)
    setAutoTourClosed(true)
  }

  useEffect(() => {
    if (!userId || dataLoading || cards.length === 0 || transactions.length === 0) {
      return
    }

    void reconcileTransactionCashbackValues(userId, cards, transactions)
      .catch(() => {
        // Ignore reconciliation failures; the UI still reflects the live card rules.
      })
  }, [userId, cards, transactions, dataLoading])

  const attentionReminders = useMemo(
    () =>
      reminders
        .filter((item) => !item.isInstallmentPart && (item.status === 'overdue' || item.status === 'due-soon'))
        .slice(0, 3),
    [reminders],
  )

  const attentionTone = attentionReminders.some((item) => item.status === 'overdue')
    ? 'overdue'
    : 'due-soon'

  const monthBalance = useMemo(() => {
    const base = computeRunningBalanceForMonth(bills, allTransactions, year, month, ccPaymentBills)

    if (!isCurrentMonth) {
      return base
    }

    return {
      ...base,
      runningBalance: computeRunningBalanceForDay(
        bills,
        allTransactions,
        year,
        month,
        today.getDate(),
        ccPaymentBills,
      ),
      monthNet: computeMonthNetThroughDay(
        bills,
        allTransactions,
        year,
        month,
        today.getDate(),
        ccPaymentBills,
      ),
    }
  }, [bills, allTransactions, ccPaymentBills, year, month, isCurrentMonth, today])

  const outlookRows = useMemo(
    () => buildBalanceOutlook(bills, allTransactions, year, month, 11, ccPaymentBills),
    [bills, allTransactions, ccPaymentBills, year, month],
  )

  const spendingStats = useMemo(
    () => computeMonthlySpendingStats(monthTransactions),
    [monthTransactions],
  )

  const spendingHistory = useMemo(
    () => buildMonthlySpendingHistory(ledgerTransactions, year, month, 5),
    [ledgerTransactions, year, month],
  )

  const savingsStats = useMemo(
    () =>
      computeMonthlySavingsStats(transactions, allTransactions, year, month),
    [transactions, allTransactions, year, month],
  )

  const savingsHistory = useMemo(
    () => buildMonthlySavingsHistory(allTransactions, year, month, 5),
    [allTransactions, year, month],
  )

  function shiftMonth(delta: number) {
    const d = new Date(year, month + delta, 1)
    setPinnedMonth({ year: d.getFullYear(), month: d.getMonth() })
  }

  function selectMonth(nextYear: number, nextMonth: number) {
    setPinnedMonth({ year: nextYear, month: nextMonth })
  }

  function runSaved(work: () => Promise<void>) {
    setActionError(null)
    void work().catch((err: unknown) => {
      setActionError(err instanceof Error ? err.message : 'Could not save that change.')
    })
  }

  /** Stage an Undo offer for a just-applied destructive action. */
  function stageUndo(message: string, resource: UndoResource, restore: () => Promise<void>) {
    undoIdRef.current += 1
    setPendingUndo({ id: undoIdRef.current, message, resource, restore })
  }

  function dismissUndo() {
    setPendingUndo(null)
  }

  const handleUndo = useCallback(
    async (pending: PendingUndo) => {
      try {
        await pending.restore()
        setPendingUndo(null)
        // Announce context for screen readers by focusing the section heading.
        requestAnimationFrame(() => {
          const historyHeading = document.getElementById('history-panel-heading')
          const targetId = pending.resource === 'transaction' && historyHeading
            ? 'history-panel-heading'
            : UNDO_FOCUS_TARGET[pending.resource]
          document.getElementById(targetId)?.focus()
        })
      } catch (err) {
        console.error('Failed to undo deletion', err)
        setPendingUndo((prev) =>
          prev?.id === pending.id
            ? { ...prev, message: `${prev.message} — Undo failed. It may have been re-added already.`, restore: async () => {} }
            : prev,
        )
      }
    },
    [],
  )

  function openTransactionSheet(nextEditing: Transaction | null = null) {
    setEditing(nextEditing)
    setSheetOpen(true)
  }

  function closeTransactionSheet() {
    setSheetOpen(false)
    setEditing(null)
  }

  function openHistory() {
    setHistoryOpen(true)
  }

  function closeHistory() {
    setHistoryOpen(false)
  }

  async function handleSubmit(input: TransactionInput) {
    const current = editing
    closeTransactionSheet()
    runSaved(async () => {
      if (current) await update(current.id, input)
      else await add(input)
    })
  }

  async function handleDelete(id: string) {
    const target = allTransactions.find((tx) => tx.id === id)
    if (editing?.id === id) closeTransactionSheet()
    await runSaved(async () => {
      await remove(id)
      if (target) {
        const label = target.description.trim() || target.category
        stageUndo(`Deleted “${label}”`, 'transaction', async () => {
          await add(txToInput(target))
        })
      }
    })
  }

  async function handleRemoveBill(bill: RecurringBill) {
    await runSaved(async () => {
      await removeBill(bill.id)
      stageUndo(`Removed “${bill.name}” reminder`, 'bill', async () => {
        await addBill(billToInput(bill))
      })
    })
  }

  async function handleRemoveGoal(goal: SavingsGoal) {
    await runSaved(async () => {
      await removeGoal(goal.id)
      stageUndo(`Removed “${goal.name}” from the track`, 'goal', async () => {
        await addGoal(goalToInput(goal))
      })
    })
  }

  async function handleMarkPaid(
    reminder: BillReminder,
    paymentCreditCardId?: string,
    amount?: number,
  ) {
    const day = isCurrentMonth ? today.getDate() : reminder.dueDate.getDate()
    const occurred = new Date(year, month, day, 12, 0, 0, 0)

    // Check if this is a credit card payment bill
    const isCreditCardPayment = (reminder as BillReminder & { isCreditCardPayment?: boolean }).isCreditCardPayment
    const creditCardId = (reminder as BillReminder & { creditCardId?: string }).creditCardId
    const paymentAmount = amount ?? reminder.bill.amount

    let transaction: TransactionInput

    if (isCreditCardPayment && creditCardId) {
      const payee = reminder.bill.notes || `•••• ${creditCardId.slice(-4)}`
      const isPartial = paymentAmount + 0.001 < reminder.bill.amount
      transaction = {
        type: 'bill',
        amount: paymentAmount,
        category: 'Credit card payment',
        description: isPartial
          ? `Payment to ${payee} (partial)`
          : `Payment to ${payee}`,
        occurredAt: occurred.toISOString(),
        creditCardId,
        creditCardPayment: true,
      }
    } else {
      // Regular recurring bill payment
      transaction = {
        type: 'bill',
        amount: paymentAmount,
        category: reminder.bill.category,
        description: reminder.bill.name,
        occurredAt: occurred.toISOString(),
        recurringBillId: reminder.bill.id,
        ...(paymentCreditCardId ? { creditCardId: paymentCreditCardId } : {}),
      }
    }

    await runSaved(async () => {
      await add(transaction)
    })
  }

  async function handleRedeemCashback(card: CreditCard, amount: number) {
    const occurred = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12, 0, 0, 0)
    await runSaved(async () => {
      await add({
        type: 'income',
        amount,
        category: 'Cashback',
        description: `Cashback credit to ${card.name} •••• ${card.lastFour}`,
        occurredAt: occurred.toISOString(),
        creditCardId: card.id,
        cashbackCredit: true,
      })
    })
  }

  async function handleCreditToCash({ plan, recordIncome }: CreditToCashRequest) {
    const card = cardById.get(plan.cardId)
    if (!card) throw new Error('This card is no longer available.')
    const occurredAt = dateInputToIso(plan.bookedOn)
    await runSaved(async () => {
      const planId = await addInstallment(plan)
      if (recordIncome) {
        await add({
          type: 'income',
          amount: plan.principal,
          category: 'Credit-to-Cash',
          description: `Credit-to-Cash from ${card.name} •••• ${card.lastFour}`,
          occurredAt,
          installmentPlanId: planId,
        })
      }
    })
  }

  async function handleCashAdvance(request: CashAdvanceRequest) {
    const card = cardById.get(request.cardId)
    if (!card) throw new Error('This card is no longer available.')
    const occurredAt = dateInputToIso(request.date)
    const inputs: TransactionInput[] = [
      {
        type: 'expense',
        amount: request.amount,
        category: 'Cash advance',
        description: `Cash advance · ${card.name}`,
        occurredAt,
        creditCardId: card.id,
        cashAdvance: true,
        cashAdvanceMonthlyRate: request.monthlyRate,
      },
    ]
    if (request.fee > 0) {
      inputs.push({
        type: 'bill',
        amount: request.fee,
        category: 'Fee',
        description: `Cash advance fee · ${card.name}`,
        occurredAt,
        creditCardId: card.id,
        cashAdvance: true,
        cashAdvanceMonthlyRate: request.monthlyRate,
      })
    }
    if (request.recordIncome) {
      inputs.push({
        type: 'income',
        amount: request.amount,
        category: 'Cash advance',
        description: `Cash advance from ${card.name} •••• ${card.lastFour}`,
        occurredAt,
      })
    }
    runSaved(async () => {
      await addBatch(inputs)
    })
  }

  async function handleInstallmentPurchase({ plan, category }: InstallmentPurchaseRequest) {
    const card = cardById.get(plan.cardId)
    if (!card) throw new Error('This card is no longer available.')
    await runSaved(async () => {
      const planId = await addInstallment(plan)
      await add({
        type: 'expense',
        amount: plan.principal,
        category,
        description: `${installmentLabel(plan)} · ${plan.termMonths}-month installment`,
        occurredAt: dateInputToIso(plan.bookedOn),
        creditCardId: card.id,
        installmentPlanId: planId,
        installmentPurchase: true,
      })
    })
  }

  async function handleRemoveInstallment(plan: CardInstallment) {
    const linked = allTransactions.filter((tx) => tx.installmentPlanId === plan.id)
    const label = installmentLabel(plan)
    await runSaved(async () => {
      await removeInstallment(plan.id)
      for (const tx of linked) {
        await remove(tx.id)
      }
      stageUndo(`Removed “${label}” plan`, 'installment', async () => {
        await addInstallment(installmentToInput(plan), plan.id)
        for (const tx of linked) {
          await add(txToInput(tx))
        }
      })
    })
  }

  async function handleApplyAllocation(plan: PaymentAllocationPlan) {
    const occurred = new Date(year, month, isCurrentMonth ? today.getDate() : 1, 12, 0, 0, 0)
    const inputs = plan.allocations
      .filter((allocation) => allocation.allocatedAmount > 0)
      .map((allocation) => ({
        type: 'bill' as const,
        amount: allocation.allocatedAmount,
        category: 'Credit card payment',
        description: `Allocated payment to ${allocation.cardName}`,
        occurredAt: occurred.toISOString(),
        creditCardId: allocation.cardId,
        creditCardPayment: true as const,
      }))
    await runSaved(async () => {
      if (inputs.length > 0) await addBatch(inputs)
    })
  }

  async function handleRemoveCard(card: CreditCard) {
    await runSaved(async () => {
      await removeCard(card.id)
      stageUndo(`Removed “${card.name}”`, 'card', async () => {
        await addCard(cardToInput(card), card.id)
      })
    })
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-brand">
          <h1 className="brand">
            <button
              type="button"
              className="brand-home"
              onClick={() => go('home')}
              aria-current={view === 'home' ? 'page' : undefined}
            >
              <BookMarked className="brand-icon" aria-hidden="true" />
              Ledger
            </button>
          </h1>
          <div className="topbar-meta">
            <span className="topbar-email">{user.email ?? 'Signed in'}</span>
            {hasPendingWrites && <span className="sync-chip">Saving</span>}
            {!hasPendingWrites && !online && <span className="sync-chip">Offline</span>}
          </div>
        </div>
        <div className="topbar-actions">
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />
          <button
            type="button"
            className="icon-btn"
            aria-label="Take a tour"
            title="Tour"
            onClick={openTour}
          >
            <Compass aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Log out"
            title="Log out"
            onClick={() => {
              closeTransactionSheet()
              closeHistory()
              dismissUndo()
              onLogOut()
            }}
          >
            <LogOut aria-hidden="true" />
          </button>
        </div>
      </header>

      {pendingUndo && (
        <UndoToast pending={pendingUndo} onUndo={(p) => void handleUndo(p)} onDismiss={dismissUndo} />
      )}

      <a className="skip-link" href="#ledger-main">Skip to content</a>
      <main id="ledger-main" className="main" aria-busy={dataLoading || hasPendingWrites}>
        {(view === 'savings' || view === 'paluwagan') && (
          <div className="page-back-row">
            <button type="button" className="page-back" onClick={() => go('more')}>
              <ChevronLeft aria-hidden="true" />
              More
            </button>
            <h2 className="page-back-title">
              {view === 'savings' ? 'Savings' : 'Paluwagan'}
            </h2>
          </div>
        )}
        {view !== 'more' && (
          <MonthSelector
            year={year}
            month={month}
            onPrev={() => shiftMonth(-1)}
            onNext={() => shiftMonth(1)}
          />
        )}

        {isFreshAccount && view === 'home' && (
          <section className="first-use-panel" aria-labelledby="first-use-heading">
            <div>
              <p className="eyebrow">Your private ledger is ready</p>
              <h2 id="first-use-heading">Start your financial track</h2>
              <p>
                Add your first transaction, recurring bill, credit card, or savings goal.
                Your records stay private to this account.
              </p>
            </div>
            <div className="first-use-actions">
              <button type="button" className="btn-primary" onClick={openTour}>
                Show me around
              </button>
              <button type="button" className="btn-ghost" onClick={() => openTransactionSheet()}>
                Add first transaction
              </button>
              <button type="button" className="btn-ghost" onClick={() => go('bills')}>
                Set up a bill
              </button>
            </div>
          </section>
        )}

        {dataLoading ? (
          <section className="month-summary">
            <LoadingState variant="page" label="Reloading your ledger…" />
          </section>
        ) : (
          <>
            {view === 'home' && <MonthSummary
              year={year}
              month={month}
              summary={summary}
              unpaidScheduledBills={monthBalance.unpaidScheduledBills}
              unpaidCount={monthBalance.unpaidCount}
              monthNet={monthBalance.monthNet}
              runningBalance={monthBalance.runningBalance}
              isCurrentMonth={isCurrentMonth}
              savingsPot={savingsJourney.savedAmount}
              outlookRows={outlookRows}
              onSelectMonth={selectMonth}
              hasActiveCards={activeCards.length > 0}
              cardSnapshots={statements.filter((statement) => statement.card.active)}
              creditCards={cards}
              totalOutstanding={totalOutstanding}
              totalAvailableCredit={totalAvailableCredit}
              onNavigateToCards={() => go('cards')}
            />}

            {view === 'more' && paydayBudgetEnabled && (
              <Suspense fallback={<LoadingState variant="section" label="Loading payday budget…" />}>
                <PaydayBudget
                  settings={paydaySettings}
                  periods={paydayPeriods}
                  onSave={savePayday}
                />
              </Suspense>
            )}

            {(txError || actionError) && (
              <p className="banner-error" role="alert">
                {actionError ?? txError}
              </p>
            )}

            {view === 'home' && attentionReminders.length > 0 && (
              <section
                className={`overview-attention tone-${attentionTone}`}
                aria-live="polite"
              >
                <div className="overview-attention-header">
                  <h3>Needs attention</h3>
                  <button type="button" className="text-btn" onClick={() => go('bills')}>
                    Review bills
                  </button>
                </div>
                <ul>
                  {attentionReminders.map((item) => (
                    <li key={item.bill.id} className={`attention-item status-${item.status}`}>
                      <div className="attention-item-copy">
                        <span>{item.bill.name}</span>
                        <small>
                          {reminderStatusLabel(item)} · {formatAttentionDue(item.actualDueDate ?? item.dueDate)}
                        </small>
                      </div>
                      <strong>{formatMoney(item.bill.amount)}</strong>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {view === 'calendar' && <FinanceCalendar 
              year={year}
              month={month}
              reminders={reminders}
              bills={bills}
              ccPaymentBills={ccPaymentBills}
              cards={cards}
              cardActivity={cardTransactions}
              installmentPlans={installmentPlans}
              allTransactions={ledgerTransactions}
              transactions={monthTransactions}
              onUpdate={updateBill}
            />}

            {view === 'bills' && <BillReminders
              year={year}
              month={month}
              reminders={reminders}
              loading={billLoading}
              error={billError}
              onAdd={addBill}
              onUpdate={updateBill}
              onDelete={handleRemoveBill}
              creditCards={activeCards}
              statements={statementsWithProjected}
              cardActivity={cardTransactions}
              installmentPlans={installmentPlans}
              onApplyAllocation={handleApplyAllocation}
              onMarkPaid={handleMarkPaid}
            />}

            {view === 'home' && <AnalyticsSection
              year={year}
              month={month}
              spendingStats={spendingStats}
              spendingHistory={spendingHistory}
              savingsStats={savingsStats}
              savingsHistory={savingsHistory}
              onSelectMonth={selectMonth}
            />}

            {view === 'history' && <TransactionList
              transactions={monthTransactions}
              allTransactions={ledgerTransactions}
              loading={txLoading}
              onEdit={(tx) => openTransactionSheet(tx)}
              onDelete={handleDelete}
              onViewAll={openHistory}
              onImportCsv={() => setCsvImportOpen(true)}
              cardById={cardById}
            />}

            <TransactionHistoryPanel
              open={historyOpen}
              suspended={sheetOpen}
              transactions={monthTransactions}
              allTransactions={ledgerTransactions}
              loading={txLoading}
              onClose={closeHistory}
              onAdd={() => openTransactionSheet()}
              onEdit={(tx) => openTransactionSheet(tx)}
              onDelete={handleDelete}
              cardById={cardById}
            />

            {view === 'cards' && <CreditCards
              cards={cards}
              statements={statementsWithProjected}
              allTransactions={cardTransactions}
              utilizationHistories={utilizationHistories}
              loading={ccLoading}
              error={ccError ?? installmentError}
              isCurrentMonth={isCurrentMonth}
              year={year}
              month={month}
              onAdd={addCard}
              onUpdate={updateCard}
              onDelete={handleRemoveCard}
              onRedeemCashback={handleRedeemCashback}
              onCreditToCash={handleCreditToCash}
              onCashAdvance={handleCashAdvance}
              onInstallmentPurchase={handleInstallmentPurchase}
              onDeleteInstallment={handleRemoveInstallment}
            />}

            {view === 'savings' && <SavingsGoals
              journey={savingsJourney}
              loading={goalsLoading}
              error={goalsError}
              onAdd={addGoal}
              onUpdate={updateGoal}
              onContribute={contributeGoal}
              onDelete={handleRemoveGoal}
            />}

            {view === 'paluwagan' && <PaluwaganSection
              circles={paluwaganCircles}
              loading={paluwaganLoading}
              error={paluwaganError}
              onAdd={addPaluwagan}
              onUpdate={updatePaluwagan}
              onDelete={removePaluwagan}
              onSetContributions={setPaluwaganContributions}
            />}

            {view === 'more' && (
              <section className="more-menu" aria-labelledby="more-heading">
                <h2 id="more-heading">More</h2>
                <button type="button" className="btn-ghost" onClick={() => go('savings')}>Savings</button>
                <button type="button" className="btn-ghost" onClick={() => go('paluwagan')}>Paluwagan</button>
                <button type="button" className="btn-ghost" onClick={openHistory}>Transactions</button>
                <button type="button" className="btn-ghost" onClick={() => setCsvImportOpen(true)}>Import CSV</button>
                <button type="button" className="btn-ghost" onClick={openTour}>Take a tour</button>
                {installPrompt.canInstall && (
                  <button type="button" className="btn-primary" onClick={() => void installPrompt.install()}>
                    Install app
                  </button>
                )}
                {installPrompt.showIosHint && (
                  <p className="muted">
                    On iPhone, tap Share, then Add to Home Screen.
                    <button type="button" className="text-btn" onClick={installPrompt.dismissIosHint}>Dismiss</button>
                  </p>
                )}
              </section>
            )}

            <TransactionSheet
              open={sheetOpen}
              title={editing ? 'Edit transaction' : 'Add transaction'}
              onClose={closeTransactionSheet}
            >
              <TransactionForm
                key={editing?.id ?? 'new'}
                editing={editing}
                hideHeading
                creditCards={activeCards}
                onSubmit={handleSubmit}
                onCancelEdit={closeTransactionSheet}
              />
            </TransactionSheet>

            {csvImportOpen && (
              <Suspense fallback={null}>
                <CsvImportSheet
                  open={csvImportOpen}
                  existingImportKeys={existingImportKeys}
                  onClose={() => setCsvImportOpen(false)}
                  onImport={addBatch}
                />
              </Suspense>
            )}

            <SectionTutorial
              key={tourSession}
              userId={userId}
              open={tourOpen && !dataLoading}
              onClose={closeTour}
              onStep={(id) => {
                const routes: Record<string, LedgerView> = {
                  'month-nav': 'home',
                  overview: 'home',
                  'primary-nav': 'home',
                  calendar: 'calendar',
                  reminders: 'bills',
                  history: 'history',
                  'credit-cards': 'cards',
                  savings: 'savings',
                  analytics: 'home',
                }
                const next = routes[id]
                if (next) go(next)
              }}
            />
          </>
        )}
      </main>
      <MobileBottomNav
        view={view}
        onNavigate={go}
              onOpenAdd={() => openTransactionSheet()}
              onOpenHistory={openHistory}
              historyOpen={historyOpen}
              email={user.email ?? 'Signed in'}
        theme={theme}
        onToggleTheme={onToggleTheme}
        onTour={openTour}
        onLogOut={() => {
          closeTransactionSheet()
          closeHistory()
          dismissUndo()
          onLogOut()
        }}
        status={hasPendingWrites ? 'Saving' : !online ? 'Offline' : null}
      />
    </div>
  )
}

export default LedgerApp
