import { CalendarDays, CreditCard, House, LayoutGrid, Plus, ReceiptText } from 'lucide-react'
import type { LedgerView } from '../lib/useHashRoute'

interface MobileBottomNavProps {
  view: LedgerView
  onNavigate: (view: LedgerView) => void
  onOpenAdd: () => void
}

const TABS: Array<{ id: LedgerView; label: string; icon: typeof House }> = [
  { id: 'home', label: 'Home', icon: House },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays },
  { id: 'bills', label: 'Bills', icon: ReceiptText },
  { id: 'cards', label: 'Cards', icon: CreditCard },
  { id: 'more', label: 'More', icon: LayoutGrid },
]

export function MobileBottomNav({ view, onNavigate, onOpenAdd }: MobileBottomNavProps) {
  const current = view === 'savings' || view === 'paluwagan' || view === 'analytics' ? 'more' : view

  return (
    <nav id="primary-nav" className="mobile-bottom-nav" aria-label="Primary">
      {TABS.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          className={`mobile-bottom-nav__item ${current === id ? 'active' : ''}`}
          onClick={() => onNavigate(id)}
          aria-current={current === id ? 'page' : undefined}
        >
          <Icon aria-hidden="true" />
          <span>{label}</span>
        </button>
      ))}
      <button
        type="button"
        className="mobile-bottom-nav__item mobile-bottom-nav__item--add"
        onClick={onOpenAdd}
        aria-label="Add transaction"
      >
        <Plus aria-hidden="true" />
        <span>Add</span>
      </button>
    </nav>
  )
}
