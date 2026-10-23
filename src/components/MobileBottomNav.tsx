import { Fragment } from 'react'
import { BookMarked, CalendarDays, Compass, CreditCard, House, LayoutGrid, List, LogOut, Plus, ReceiptText } from 'lucide-react'
import type { LedgerView } from '../lib/useHashRoute'
import type { ThemeMode } from '../lib/theme'
import { ThemeToggle } from './ThemeToggle'

interface MobileBottomNavProps {
  view: LedgerView
  onNavigate: (view: LedgerView) => void
  onOpenAdd: () => void
  onOpenHistory: () => void
  historyOpen?: boolean
  email: string
  theme: ThemeMode
  onToggleTheme: () => void
  onTour: () => void
  onLogOut: () => void
  status?: string | null
}

const TABS: Array<{ id: LedgerView; label: string; icon: typeof House }> = [
  { id: 'home', label: 'Home', icon: House },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays },
  { id: 'bills', label: 'Bills', icon: ReceiptText },
  { id: 'cards', label: 'Cards', icon: CreditCard },
  { id: 'more', label: 'More', icon: LayoutGrid },
]

export function MobileBottomNav({
  view,
  onNavigate,
  onOpenAdd,
  onOpenHistory,
  historyOpen = false,
  email,
  theme,
  onToggleTheme,
  onTour,
  onLogOut,
  status,
}: MobileBottomNavProps) {
  const current = view === 'savings' || view === 'paluwagan' ? 'more' : view

  return (
    <nav id="primary-nav" className="mobile-bottom-nav" aria-label="Primary">
      <div className="sidebar-brand">
        <h1 className="brand">
          <button
            type="button"
            className="brand-home"
            onClick={() => onNavigate('home')}
            aria-current={view === 'home' ? 'page' : undefined}
          >
            <BookMarked className="brand-icon" aria-hidden="true" />
            Ledger
          </button>
        </h1>
        <span className="topbar-email">{email}</span>
        {status && <span className="sync-chip">{status}</span>}
        <div className="sidebar-actions">
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />
          <button type="button" className="icon-btn" aria-label="Take a tour" title="Tour" onClick={onTour}>
            <Compass aria-hidden="true" />
          </button>
          <button type="button" className="icon-btn" aria-label="Log out" title="Log out" onClick={onLogOut}>
            <LogOut aria-hidden="true" />
          </button>
        </div>
      </div>
      {TABS.map(({ id, label, icon: Icon }) => (
        <Fragment key={id}>
          {id === 'more' && (
            <button
              type="button"
              className={`mobile-bottom-nav__item mobile-bottom-nav__item--history ${historyOpen ? 'active' : ''}`}
              onClick={onOpenHistory}
              aria-pressed={historyOpen}
              aria-label="Open transaction history"
            >
              <List aria-hidden="true" />
              <span>History</span>
            </button>
          )}
          <button
            type="button"
            className={`mobile-bottom-nav__item${id === 'home' ? ' mobile-bottom-nav__item--home' : ''} ${current === id ? 'active' : ''}`}
            onClick={() => onNavigate(id)}
            aria-current={current === id ? 'page' : undefined}
          >
            <Icon aria-hidden="true" />
            <span>{label}</span>
          </button>
        </Fragment>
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
