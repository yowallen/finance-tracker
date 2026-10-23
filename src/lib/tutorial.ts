const STORAGE_PREFIX = 'ledger.tutorialSeen:'

export const TUTORIAL_STEPS = [
  {
    id: 'month-nav',
    title: 'Choose a month',
    body: 'The arrows move between months. Balances, bills, and history on this page all follow the month you pick.',
  },
  {
    id: 'overview',
    title: 'Overview',
    body: 'This is the month at a glance: running balance, income, expenses, and bills. If you add credit cards, each card gets its own snapshot here.',
  },
  {
    id: 'quick-actions',
    title: 'Shortcuts',
    body: 'Add a transaction, jump to bills, open history, or go to your credit cards without scrolling.',
  },
  {
    id: 'calendar',
    title: 'Calendar',
    body: 'Pick a day to see what is due and what you already spent. Dots mark bills, income, and expenses.',
  },
  {
    id: 'reminders',
    title: 'Bills',
    body: 'Recurring bills live here. Add rent, utilities, or a card payment, then mark each one paid when you have sent the money.',
  },
  {
    id: 'history',
    title: 'Transactions',
    body: 'The latest transactions for this month stay here. View all opens the full history, where you can sort, edit, or delete a row.',
  },
  {
    id: 'credit-cards',
    title: 'Credit cards',
    body: 'Add a card to track its limit, what you still owe, and rewards. A Madness Limit stays separate from everyday available credit.',
  },
  {
    id: 'savings',
    title: 'Savings',
    body: 'Set a goal and move money into the savings pot. The pot is shared across goals, and it is kept out of your spending balance.',
  },
  {
    id: 'analytics',
    title: 'Analytics',
    body: 'Spending and savings charts compare this month with recent ones. Select a bar to jump to that month.',
  },
] as const

function storageKey(userId: string): string {
  return `${STORAGE_PREFIX}${userId}`
}

export function hasSeenTutorial(userId: string): boolean {
  try {
    return localStorage.getItem(storageKey(userId)) === '1'
  } catch {
    return false
  }
}

export function markTutorialSeen(userId: string): void {
  try {
    localStorage.setItem(storageKey(userId), '1')
  } catch {
    // Ignore storage failures (private mode, etc.)
  }
}
