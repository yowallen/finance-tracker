import { formatMoney } from './format'
import { billFitsOnAvailableCredit } from '../services/creditCardBills'
import type { BillReminder } from '../types/recurringBill'

export function creditCardPayToggle(
  reminder: BillReminder,
  availableWithoutThisBill: number,
): { disabled: boolean; title: string; label: string } {
  if (reminder.bill.category === 'Loan') {
    return {
      disabled: true,
      title: 'Loans cannot be paid with a credit card.',
      label: 'Loans cannot be paid with credit card',
    }
  }

  const onCard = reminder.payWithCreditCard === true
  const fits = billFitsOnAvailableCredit(reminder.bill.amount, availableWithoutThisBill)

  if (onCard) {
    return {
      disabled: false,
      title: fits
        ? 'This bill is deducted from the credit limit. Click to remove it.'
        : `This bill is more than the ${formatMoney(availableWithoutThisBill)} available. Click to take it off the card.`,
      label: 'Remove credit card payment flag',
    }
  }

  if (!fits) {
    const room = formatMoney(availableWithoutThisBill)
    return {
      disabled: true,
      title: availableWithoutThisBill <= 0.005
        ? `No available credit. This ${formatMoney(reminder.bill.amount)} charge would likely be declined.`
        : `Only ${room} available. This ${formatMoney(reminder.bill.amount)} bill would likely be declined.`,
      label: 'Not enough available credit to pay with a card',
    }
  }

  return {
    disabled: false,
    title: 'Put this bill on a credit card. It deducts from the credit limit.',
    label: 'Mark as paid with credit card. Deducts from the credit limit',
  }
}
