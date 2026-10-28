import { lazy, Suspense, useEffect, useRef, useState, type SubmitEvent } from 'react'
import { Bell, Check, CreditCard as CreditCardIcon, Plus, WalletCards, X, Pencil, Trash2 } from 'lucide-react'
import { formatMoney, formatYearMonth, monthLabel, toMonthInputValue } from '../lib/format'
import { formatMoneyInput } from '../lib/moneyInput'
import { MoneyInput } from './MoneyInput'
import {
  durationInMonths,
  endsOnFor,
} from '../services/recurringBills'
import { CATEGORIES } from '../types/transaction'
import type {
  DurationUnit,
  RecurringBill,
  RecurringBillInput,
  BillReminder,
} from '../types/recurringBill'
import type { CreditCard } from '../types/creditCard'
import type { CreditCardStatement, PaymentAllocationPlan } from '../types/creditCard'
import type { CardInstallment } from '../types/cardInstallment'
import type { Transaction } from '../types/transaction'
import { availableCreditWithoutCardBill, billFitsOnAvailableCredit } from '../services/creditCardBills'
import { creditCardPayToggle } from '../lib/creditCardPayToggle'
import { PH_BILLER_PRESETS, type PhBillerPreset } from '../data/phBillerPresets'
import { LoadingState } from './LoadingState'

const PaymentAllocation = lazy(() => import('./PaymentAllocation').then((mod) => ({ default: mod.PaymentAllocation })))

interface BillRemindersProps {
  year: number
  month: number
  reminders: BillReminder[]
  loading: boolean
  error: string | null
  onAdd: (input: RecurringBillInput) => Promise<void>
  onUpdate: (id: string, input: RecurringBillInput) => Promise<void>
  onDelete: (bill: RecurringBill) => Promise<void>
  creditCards: CreditCard[]
  statements: CreditCardStatement[]
  cardActivity: Transaction[]
  installmentPlans: CardInstallment[]
  onApplyAllocation: (plan: PaymentAllocationPlan) => Promise<void>
  onMarkPaid: (
    reminder: BillReminder,
    creditCardId?: string,
    amount?: number,
  ) => Promise<void>
}

function statusLabel(reminder: BillReminder): string {
  switch (reminder.status) {
    case 'paid':
      return reminder.minimumSettled ? 'Minimum paid' : 'Paid'
    case 'overdue':
      return `Overdue by ${Math.abs(reminder.daysUntilDue)} day${Math.abs(reminder.daysUntilDue) === 1 ? '' : 's'}`
    case 'due-soon':
      return reminder.daysUntilDue === 0
        ? 'Due today'
        : `Due in ${reminder.daysUntilDue} day${reminder.daysUntilDue === 1 ? '' : 's'}`
    case 'unpaid':
      return 'Not paid'
    default:
      return `Due day ${reminder.bill.dueDay}`
  }
}

function formatDueDate(date: Date): string {
  return new Intl.DateTimeFormat('en-PH', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date)
}

function scheduleSummary(input: Pick<RecurringBillInput, 'startsOn' | 'durationValue' | 'durationUnit'>): string {
  if (!input.startsOn || !input.durationValue || input.durationValue < 1) {
    return 'Set how long you need to keep paying this bill.'
  }
  const total = durationInMonths(input.durationValue, input.durationUnit)
  const endsOn = endsOnFor(input)
  const unitLabel = input.durationUnit === 'years'
    ? input.durationValue === 1
      ? 'year'
      : 'years'
    : input.durationValue === 1
      ? 'month'
      : 'months'
  return `Pays for ${input.durationValue} ${unitLabel} · ${total} payment${total === 1 ? '' : 's'} · through ${formatYearMonth(endsOn)}`
}

const emptyForm = (): RecurringBillInput => ({
  name: '',
  amount: 0,
  category: CATEGORIES.bill[0],
  dueDay: 1,
  startsOn: toMonthInputValue(new Date()),
  durationValue: 12,
  durationUnit: 'months',
  notes: '',
  active: true,
})

function formFromBill(bill: RecurringBill): RecurringBillInput {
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
    creditCardMonths: bill.creditCardMonths,
  }
}

export function BillReminders({
  year,
  month,
  reminders,
  loading,
  error,
  onAdd,
  onUpdate,
  onDelete,
  creditCards,
  statements,
  cardActivity,
  installmentPlans,
  onApplyAllocation,
  onMarkPaid,
}: BillRemindersProps) {
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<RecurringBill | null>(null)
  const [form, setForm] = useState<RecurringBillInput>(emptyForm)
  const [amountText, setAmountText] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [payingId, setPayingId] = useState<string | null>(null)
  const [paymentReminder, setPaymentReminder] = useState<BillReminder | null>(null)
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'card'>('cash')
  const [paymentCardId, setPaymentCardId] = useState('')
  const [paymentAmountMode, setPaymentAmountMode] = useState<'full' | 'minimum'>('full')
  const [paymentCustomAmount, setPaymentCustomAmount] = useState('')
  const [paymentFullAmountText, setPaymentFullAmountText] = useState('')
  const [paymentAmountError, setPaymentAmountError] = useState<string | null>(null)
  const paymentDialogRef = useRef<HTMLDialogElement>(null)

  // Remember where the form was opened from so focus can return there.
  const addTriggerRef = useRef<HTMLButtonElement>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    const dialog = paymentDialogRef.current
    if (!dialog) return
    if (paymentReminder && !dialog.open) dialog.showModal()
    if (!paymentReminder && dialog.open) dialog.close()
  }, [paymentReminder])

  const needsAttention = reminders.filter(
    (r) => r.status === 'overdue' || r.status === 'due-soon',
  ).length
  const dueCreditCardCount = reminders.filter(
    (reminder) => reminder.isCreditCardPayment && reminder.status !== 'paid',
  ).length

  const paymentFullAmount = paymentReminder?.bill.amount ?? 0
  const paymentMinimumAmount = paymentReminder?.isCreditCardPayment
    ? Math.min(
      paymentFullAmount,
      Math.max(0, paymentReminder.minimumPayment ?? paymentFullAmount),
    )
    : paymentFullAmount
  const paymentCardHeadroom = paymentReminder ? headroomForBill(paymentReminder) : 0
  const cardPaymentFits = paymentReminder
    ? paymentReminder.isCreditCardPayment
      || billFitsOnAvailableCredit(paymentReminder.bill.amount, paymentCardHeadroom)
    : false

  const resolvedPaymentAmount = (() => {
    if (!paymentReminder) return 0
    if (!paymentReminder.isCreditCardPayment) return paymentReminder.bill.amount
    if (paymentAmountMode === 'minimum') {
      const parsed = Number.parseFloat(paymentCustomAmount)
      return Number.isFinite(parsed) ? parsed : Number.NaN
    }
    const parsed = Number.parseFloat(paymentFullAmountText)
    return Number.isFinite(parsed) ? parsed : Number.NaN
  })()

  function resetPaymentModal() {
    setPaymentReminder(null)
    setPaymentMethod('cash')
    setPaymentCardId('')
    setPaymentAmountMode('full')
    setPaymentCustomAmount('')
    setPaymentFullAmountText('')
    setPaymentAmountError(null)
  }

  function openCreate() {
    returnFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    setEditing(null)
    setForm(emptyForm())
    setAmountText('')
    setFormError(null)
    setShowForm(true)
  }

  function openEdit(bill: RecurringBill) {
    returnFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    setEditing(bill)
    setForm(formFromBill(bill))
    setAmountText(String(bill.amount))
    setFormError(null)
    setShowForm(true)
  }

  function applyBillerPreset(preset: PhBillerPreset) {
    setForm((f) => ({
      ...f,
      name: preset.name,
      category: preset.category,
      ...(preset.suggestedDueDay !== undefined ? { dueDay: preset.suggestedDueDay } : {}),
    }))
  }

  /** Close the inline form and hand focus back to where it came from. */
  function closeForm() {
    setShowForm(false)
    setEditing(null)
    setForm(emptyForm())
    setAmountText('')
    setFormError(null)
    requestAnimationFrame(() => {
      const target =
        returnFocusRef.current ?? addTriggerRef.current
      target?.focus()
      returnFocusRef.current = null
    })
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError(null)
    const amount = Number.parseFloat(amountText)
    if (!Number.isFinite(amount) || amount <= 0) {
      setFormError('Enter a valid amount greater than zero.')
      return
    }
    const dueDay = Number(form.dueDay)
    if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) {
      setFormError('Due day must be between 1 and 31.')
      return
    }
    const durationValue = Number(form.durationValue)
    if (!Number.isInteger(durationValue) || durationValue < 1) {
      setFormError('Enter how many months or years you need to pay.')
      return
    }

    setBusy(true)
    try {
      const payload: RecurringBillInput = {
        ...form,
        amount,
        dueDay,
        durationValue,
        name: form.name.trim(),
        notes: form.notes.trim(),
      }
      if (editing) {
        await onUpdate(editing.id, payload)
      } else {
        await onAdd(payload)
      }
      closeForm()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save bill.')
    } finally {
      setBusy(false)
    }
  }

  function cancelForm() {
    closeForm()
  }

  async function handleMarkPaid(reminder: BillReminder) {
    returnFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null

    const isLoanBill = reminder.bill.category === 'Loan'
    const cardFits = reminder.isCreditCardPayment
      || billFitsOnAvailableCredit(reminder.bill.amount, headroomForBill(reminder))
    const shouldUseCard = !isLoanBill && cardFits && (
      reminder.payWithCreditCard === true
      || reminder.isCreditCardPayment === true
      || Boolean(reminder.creditCardId)
    )
    const defaultCardId = reminder.isCreditCardPayment && reminder.creditCardId
      ? reminder.creditCardId
      : creditCards.find((card) => card.active)?.id ?? creditCards[0]?.id ?? ''

    const fullAmount = reminder.bill.amount
    const minimumAmount = reminder.isCreditCardPayment
      ? Math.min(fullAmount, Math.max(0, reminder.minimumPayment ?? fullAmount))
      : fullAmount

    setPaymentReminder(reminder)
    setPaymentMethod(isLoanBill ? 'cash' : shouldUseCard ? 'card' : 'cash')
    setPaymentCardId(shouldUseCard ? defaultCardId : '')
    setPaymentAmountMode('full')
    setPaymentCustomAmount(minimumAmount > 0 ? String(minimumAmount) : '')
    setPaymentFullAmountText(fullAmount > 0 ? String(fullAmount) : '')
    setPaymentAmountError(null)
  }

  async function confirmPayment() {
    if (!paymentReminder) return

    if (paymentReminder.isCreditCardPayment) {
      if (!Number.isFinite(resolvedPaymentAmount) || resolvedPaymentAmount <= 0) {
        setPaymentAmountError('Enter a payment amount greater than zero.')
        return
      }
      if (paymentAmountMode === 'full') {
        if (resolvedPaymentAmount + 0.001 < paymentFullAmount) {
          setPaymentAmountError(
            `Pay full has to cover the cycle amount (${formatMoney(paymentFullAmount)}).`,
          )
          return
        }
      } else {
        if (resolvedPaymentAmount + 0.001 < paymentMinimumAmount) {
          setPaymentAmountError(
            `Payment must be at least the minimum (${formatMoney(paymentMinimumAmount)}).`,
          )
          return
        }
        if (resolvedPaymentAmount - paymentFullAmount > 0.001) {
          setPaymentAmountError(
            `Payment cannot exceed the statement balance (${formatMoney(paymentFullAmount)}).`,
          )
          return
        }
      }
    }

    if (paymentMethod === 'card' && !paymentReminder.isCreditCardPayment && !cardPaymentFits) {
      setPaymentAmountError(
        `Not enough available credit (${formatMoney(paymentCardHeadroom)}) for this bill.`,
      )
      return
    }

    setPayingId(paymentReminder.bill.id)
    setPaymentAmountError(null)
    try {
      if (paymentMethod === 'cash' && paymentReminder.payWithCreditCard) {
        const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`
        const currentMonths = paymentReminder.bill.creditCardMonths ?? []
        if (currentMonths.includes(monthKey)) {
          const updatedMonths = currentMonths.filter((m) => m !== monthKey)
          await onUpdate(paymentReminder.bill.id, {
            ...formFromBill(paymentReminder.bill),
            creditCardMonths: updatedMonths,
          })
        }
      }

      await onMarkPaid(
        paymentReminder,
        paymentMethod === 'card' ? paymentCardId : undefined,
        paymentReminder.isCreditCardPayment ? resolvedPaymentAmount : undefined,
      )
      resetPaymentModal()
      requestAnimationFrame(() => returnFocusRef.current?.focus())
    } finally {
      setPayingId(null)
    }
  }

  async function handleRemove(reminder: BillReminder) {
    const container = document.querySelector<HTMLElement>('.reminder-list')
    const rows = container?.querySelectorAll<HTMLElement>('.reminder-item')
    const deletedIndex = rows
      ? Array.from(rows).findIndex((row) => row.dataset.billId === reminder.bill.id)
      : -1

    try {
      await onDelete(reminder.bill)
    } finally {
      requestAnimationFrame(() => {
        const remaining = container?.querySelectorAll<HTMLElement>('.reminder-item')
        if (remaining && deletedIndex >= 0 && remaining.length > 0) {
          const neighbor = remaining[Math.min(deletedIndex, remaining.length - 1)]
          neighbor.querySelector('button')?.focus()
        } else {
          document.getElementById('reminders-heading')?.focus()
        }
      })
    }
  }

  /** Toggle whether a bill for the current viewed month should be paid with a credit card.
   *  When enabled, the bill is excluded from daily balance/cash flow computations. */
  function headroomForBill(reminder: BillReminder): number {
    if (creditCards.length === 0) return 0
    return availableCreditWithoutCardBill(
      creditCards,
      cardActivity,
      installmentPlans,
      year,
      month,
      reminder.dueDate.getDate(),
      reminders,
      reminder.bill.id,
    )
  }

  async function handleToggleCreditCardPayment(reminder: BillReminder) {
    const bill = reminder.bill
    const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`
    const currentMonths = bill.creditCardMonths ?? []
    const isEnabled = currentMonths.includes(monthKey)
    if (!isEnabled && creditCardPayToggle(reminder, headroomForBill(reminder)).disabled) return
    const updatedMonths = isEnabled
      ? currentMonths.filter((m) => m !== monthKey)
      : [...currentMonths, monthKey]

    await onUpdate(bill.id, {
      ...formFromBill(bill),
      creditCardMonths: updatedMonths,
    })
  }

  const submitLabel = busy ? 'Saving…' : editing ? 'Save bill' : 'Add reminder'

  return (
    <section id="reminders" className="bill-reminders" aria-labelledby="reminders-heading">
      <div className="reminders-header">
        <div>
          <h2 id="reminders-heading" tabIndex={-1} className="section-title">
            <Bell className="section-icon" aria-hidden="true" />
            Monthly bill reminders
          </h2>
          <p className="reminders-sub">
            {needsAttention > 0
              ? `${needsAttention} bill${needsAttention === 1 ? '' : 's'} need attention this month`
              : 'Set due dates and how long you need to keep paying'}
          </p>
        </div>
        {!showForm && (
          <button
            ref={addTriggerRef}
            type="button"
            className="btn-primary btn-with-icon"
            onClick={openCreate}
          >
            <Plus aria-hidden="true" />
            Add bills
          </button>
        )}
      </div>

      {error && (
        <p className="banner-error" role="alert">
          {error}
        </p>
      )}

      {showForm && (
        <form className="reminder-form" onSubmit={handleSubmit}>
          <h3>{editing ? 'Edit monthly bill' : 'New monthly bill'}</h3>
          {!editing && (
            <div className="biller-presets">
              <p className="biller-presets__label">Local billers</p>
              <ul className="biller-presets__chips">
                {PH_BILLER_PRESETS.map((preset) => (
                  <li key={preset.id}>
                    <button
                      type="button"
                      className={`biller-preset-chip${form.name === preset.name ? ' active' : ''}`}
                      onClick={() => applyBillerPreset(preset)}
                    >
                      {preset.name}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="form-row">
            <label>
              Name
              <input
                type="text"
                required
                maxLength={80}
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Meralco, Rent, Netflix"
              />
            </label>
            <label>
              Amount
              <MoneyInput
                required
                value={amountText}
                onChange={setAmountText}
                placeholder="0.00"
              />
            </label>
          </div>
          <div className="form-row">
            <label>
              Category
              <select
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
              >
                {CATEGORIES.bill.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Due day each month
              <input
                type="number"
                min={1}
                max={31}
                required
                value={form.dueDay}
                onChange={(e) =>
                  setForm((f) => ({ ...f, dueDay: Number(e.target.value) }))
                }
              />
            </label>
          </div>
          <div className="form-row">
            <label>
              Starts
              <input
                type="month"
                required
                value={form.startsOn}
                onChange={(e) => setForm((f) => ({ ...f, startsOn: e.target.value }))}
              />
            </label>
            <label>
              Pay for
              <div className="duration-fields">
                <input
                  type="number"
                  min={1}
                  max={600}
                  required
                  value={form.durationValue}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      durationValue: Number(e.target.value),
                    }))
                  }
                />
                <select
                  value={form.durationUnit}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      durationUnit: e.target.value as DurationUnit,
                    }))
                  }
                >
                  <option value="months">Months</option>
                  <option value="years">Years</option>
                </select>
              </div>
            </label>
          </div>
          <p className="schedule-hint">{scheduleSummary(form)}</p>
          <label style={{display: 'block', }}>
            <p style={{ marginBottom: '0.5rem' }}>
              Notes <span className="optional-hint">(optional)</span>
            </p>
            <input
              type="text"
              maxLength={160}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Account number, tips, etc."
            />
          </label>
          {formError && (
            <p className="form-error" role="alert">
              {formError}
            </p>
          )}
          <div className="form-actions">
            <button type="button" className="btn-ghost" onClick={cancelForm} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={busy}>
              {submitLabel}
            </button>
          </div>
        </form>
      )}

      {dueCreditCardCount > 1 && (
        <Suspense fallback={null}>
          <PaymentAllocation
            cards={creditCards}
            statements={statements}
            onApply={onApplyAllocation}
          />
        </Suspense>
      )}

      {loading ? (
        <LoadingState variant="section" label="Loading reminders…" />
      ) : reminders.length === 0 ? (
        <p className="empty-state">
          No bills due in {monthLabel(year, month)}. Add a reminder with a start month and
          how long you need to pay (e.g. 12 months or 2 years).
        </p>
      ) : (
        <ul className="reminder-list">
          {reminders.map((reminder) => {
            const cardToggle = creditCardPayToggle(reminder, headroomForBill(reminder))
            return (
            <li
              key={reminder.bill.id}
              data-bill-id={reminder.bill.id}
              tabIndex={-1}
              className={`reminder-item status-${reminder.status}`}
            >
              <div className="reminder-main">
                <div className="reminder-top">
                  <span className={`reminder-status status-${reminder.status}`}>
                    {statusLabel(reminder)}
                  </span>
                  <span className="tx-category">{reminder.bill.category}</span>
                </div>
                <p className="tx-desc">{reminder.bill.name}</p>
                <p className="reminder-due">
                  {reminder.isInstallmentPart
                    ? `Pay by ${formatDueDate(reminder.recommendedPaymentDate ?? reminder.dueDate)} · Due ${formatDueDate(reminder.actualDueDate ?? reminder.dueDate)} · Installment ${reminder.paymentNumber} of ${reminder.totalPayments}`
                    : reminder.isCreditCardPayment
                      ? `Pay by ${formatDueDate(reminder.recommendedPaymentDate ?? reminder.dueDate)} · Due ${formatDueDate(reminder.actualDueDate ?? reminder.dueDate)}`
                      : `Due ${formatDueDate(reminder.actualDueDate ?? reminder.dueDate)}`}{' '}
                  {!reminder.isInstallmentPart && (
                    <>· Payment {reminder.paymentNumber} of {reminder.totalPayments} · ends {formatYearMonth(reminder.endsOn)}</>
                  )}
                  {reminder.bill.notes ? ` · ${reminder.bill.notes}` : ''}
                </p>
              </div>
              <div className="reminder-side">
                <strong className="tx-amount bill">{formatMoney(reminder.bill.amount)}</strong>
                <div className="tx-actions">
                  {reminder.status !== 'paid' && !reminder.isInstallmentPart && (
                    <button
                      type="button"
                      className="icon-btn icon-btn--paid"
                      disabled={payingId === reminder.bill.id}
                      onClick={() => void handleMarkPaid(reminder)}
                      aria-label={payingId === reminder.bill.id ? 'Saving…' : 'Mark as paid'}
                      title={payingId === reminder.bill.id ? 'Saving…' : 'Mark as paid'}
                    >
                      {payingId === reminder.bill.id ? (
                        <span className="loading-spinner" style={{width: '1rem', height: '1rem', borderWidth: '2px'}} />
                      ) : (
                        <Check aria-hidden="true" />
                      )}
                    </button>
                  )}
                  {/* Credit Card Toggle - disabled when bill is paid, being paid, or is a credit card payment bill */}
                  {!reminder.isCreditCardPayment && !reminder.isInstallmentPart && (
                    <button
                      type="button"
                      className={`icon-btn icon-btn--cc ${reminder.payWithCreditCard ? 'active' : ''}`}
                      onClick={() => void handleToggleCreditCardPayment(reminder)}
                      disabled={
                        reminder.status === 'paid'
                        || payingId === reminder.bill.id
                        || cardToggle.disabled
                      }
                      aria-label={cardToggle.label}
                      aria-pressed={reminder.bill.category === 'Loan' ? false : reminder.payWithCreditCard}
                      title={cardToggle.title}
                    >
                      <CreditCardIcon aria-hidden="true" />
                    </button>
                  )}
                  {reminder.isCreditCardPayment && !reminder.isInstallmentPart && (
                    <button
                      type="button"
                      className="icon-btn icon-btn--cc"
                      disabled
                      aria-label="Credit card payments can only be paid with cash or debit"
                      title="Credit card payments can only be paid with cash or debit"
                    >
                      <CreditCardIcon aria-hidden="true" />
                    </button>
                  )}
                  {!reminder.isInstallmentPart && (
                    <button
                      type="button"
                      className="icon-btn icon-btn--edit"
                      onClick={() => openEdit(reminder.bill)}
                      disabled={reminder.status === 'paid' || payingId === reminder.bill.id}
                      aria-label={`Edit ${reminder.bill.name}`}
                      title="Edit bill"
                    >
                      <Pencil aria-hidden="true" />
                    </button>
                  )}
                  {!reminder.isInstallmentPart && (
                    <button
                      type="button"
                      className="icon-btn danger"
                      onClick={() => void handleRemove(reminder)}
                      disabled={payingId === reminder.bill.id}
                      aria-label={`Delete ${reminder.bill.name}`}
                      title="Delete bill"
                    >
                      <Trash2 aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            </li>
          )})}
        </ul>
      )}

      <dialog
        ref={paymentDialogRef}
        className="payment-modal"
        aria-labelledby="payment-modal-heading"
        onCancel={resetPaymentModal}
      >
        {paymentReminder && (
          <div className="payment-modal-content">
            <div className="payment-modal-header">
              <div className="payment-modal-bill">
                <span className="payment-modal-bill-category">
                  {paymentReminder.isCreditCardPayment ? 'Credit card payment' : 'Payment method'}
                </span>
                <h3 id="payment-modal-heading" className="payment-modal-bill-name">
                  {paymentReminder.bill.name}
                </h3>
              </div>
              <strong className="payment-modal-amount">
                {formatMoney(
                  Number.isFinite(resolvedPaymentAmount)
                    ? resolvedPaymentAmount
                    : paymentReminder.bill.amount,
                )}
              </strong>
            </div>

            {paymentReminder.isCreditCardPayment ? (
              <div className="payment-amount-options">
                <p className="payment-card-select-label">How much to pay</p>
                <div className="payment-amount-mode-row payment-amount-mode-row--two">
                  <button
                    type="button"
                    className={`payment-amount-mode ${paymentAmountMode === 'full' ? 'selected' : ''}`}
                    onClick={() => {
                      setPaymentAmountError(null)
                      if (paymentAmountMode !== 'full') {
                        setPaymentAmountMode('full')
                        setPaymentFullAmountText(paymentFullAmount > 0 ? String(paymentFullAmount) : '')
                      }
                    }}
                  >
                    <span className="payment-amount-mode-title">Pay full</span>
                    <span className="payment-amount-mode-value">{formatMoney(paymentFullAmount)}</span>
                  </button>
                  <button
                    type="button"
                    className={`payment-amount-mode ${paymentAmountMode === 'minimum' ? 'selected' : ''}`}
                    onClick={() => {
                      setPaymentAmountMode('minimum')
                      setPaymentAmountError(null)
                      setPaymentCustomAmount(String(paymentMinimumAmount || ''))
                    }}
                    disabled={paymentMinimumAmount <= 0}
                  >
                    <span className="payment-amount-mode-title">Minimum</span>
                    <span className="payment-amount-mode-value">{formatMoney(paymentMinimumAmount)}</span>
                  </button>
                </div>
                {paymentAmountMode === 'full' && (
                  <label className="payment-custom-amount">
                    Amount
                    <MoneyInput
                      value={paymentFullAmountText}
                      onChange={(value) => {
                        setPaymentFullAmountText(value)
                        setPaymentAmountError(null)
                      }}
                      placeholder={formatMoneyInput(String(paymentFullAmount))}
                    />
                    <span className="payment-amount-hint">
                      Starts at the statement balance ({formatMoney(paymentFullAmount)}). Pay more and the extra covers new charges, or stays on the card as a credit.
                    </span>
                  </label>
                )}
                {paymentAmountMode === 'minimum' && (
                  <label className="payment-custom-amount">
                    Amount
                    <MoneyInput
                      value={paymentCustomAmount}
                      onChange={(value) => {
                        setPaymentCustomAmount(value)
                        setPaymentAmountError(null)
                      }}
                      placeholder={formatMoneyInput(String(paymentMinimumAmount))}
                    />
                    <span className="payment-amount-hint">
                      Default is the minimum. You can raise it up to {formatMoney(paymentFullAmount)}.
                    </span>
                  </label>
                )}
                {paymentAmountError && (
                  <p className="form-error" role="alert">
                    {paymentAmountError}
                  </p>
                )}
              </div>
            ) : (
              <div className="payment-method-options">
                <button
                  type="button"
                  className={`payment-method-card ${paymentMethod === 'cash' ? 'selected' : ''}`}
                  onClick={() => {
                    setPaymentMethod('cash')
                    setPaymentCardId('')
                  }}
                >
                  <span className="payment-method-card-icon cash"><WalletCards className="payment-method-svg" aria-hidden="true" /></span>
                  <span className="payment-method-card-content">
                    <span className="payment-method-card-title">Cash or debit</span>
                    <span className="payment-method-card-subtitle">Pay from your bank or wallet</span>
                  </span>
                  {paymentMethod === 'cash' && <span className="payment-method-card-check"><Check className="payment-method-check-svg" aria-hidden="true" /></span>}
                </button>
                <button
                  type="button"
                  className={`payment-method-card ${paymentMethod === 'card' ? 'selected' : ''}`}
                  onClick={() => {
                    if (paymentReminder?.bill.category !== 'Loan' && cardPaymentFits) {
                      setPaymentMethod('card')
                    }
                  }}
                  disabled={paymentReminder?.bill.category === 'Loan' || creditCards.length === 0 || !cardPaymentFits}
                  aria-disabled={paymentReminder?.bill.category === 'Loan' || !cardPaymentFits}
                  title={
                    paymentReminder?.bill.category === 'Loan'
                      ? 'Loans cannot be paid with a credit card.'
                      : !cardPaymentFits
                        ? `Not enough available credit (${formatMoney(paymentCardHeadroom)}) for this ${formatMoney(paymentReminder.bill.amount)} bill.`
                        : undefined
                  }
                >
                  <span className="payment-method-card-icon card"><CreditCardIcon className="payment-method-svg" aria-hidden="true" /></span>
                  <span className="payment-method-card-content">
                    <span className="payment-method-card-title">Credit card</span>
                    <span className="payment-method-card-subtitle">Charge this bill to a card</span>
                  </span>
                  {paymentMethod === 'card' && <span className="payment-method-card-check"><Check className="payment-method-check-svg" aria-hidden="true" /></span>}
                </button>
              </div>
            )}

            {paymentMethod === 'card' && !paymentReminder.isCreditCardPayment && creditCards.length > 0 && (
              <div className="payment-card-select">
                <p className="payment-card-select-label">Choose card</p>
                <div className="payment-card-options">
                  {creditCards.map((card) => (
                    <button
                      key={card.id}
                      type="button"
                      className={`payment-card-option ${paymentCardId === card.id ? 'selected' : ''}`}
                      onClick={() => setPaymentCardId(card.id)}
                    >
                      <span className="payment-card-option-main">
                        <span className="payment-card-info">
                          <span className="payment-card-name">{card.name}</span>
                          <span className="payment-card-last4">•••• {card.lastFour}</span>
                        </span>
                      </span>
                      {paymentCardId === card.id && <span className="payment-card-check"><Check className="payment-method-check-svg" aria-hidden="true" /></span>}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="form-actions">
              <button type="button" className="btn-ghost" onClick={resetPaymentModal}>
                <X aria-hidden="true" /> Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={
                  payingId !== null
                  || (paymentMethod === 'card' && !paymentReminder.isCreditCardPayment && !paymentCardId)
                }
                onClick={() => void confirmPayment()}
              >
                {payingId ? 'Saving…' : 'Confirm payment'}
              </button>
            </div>
          </div>
        )}
      </dialog>
    </section>
  )
}