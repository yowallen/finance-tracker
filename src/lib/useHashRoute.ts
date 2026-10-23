import { useCallback, useEffect, useState } from 'react'

export const LEDGER_VIEWS = [
  'home',
  'calendar',
  'bills',
  'cards',
  'history',
  'more',
  'savings',
  'paluwagan',
  'analytics',
] as const

export type LedgerView = (typeof LEDGER_VIEWS)[number]

function viewFromHash(hash: string): LedgerView {
  const name = hash.replace(/^#\/?/, '').split('/').filter(Boolean)[0] ?? 'home'
  return LEDGER_VIEWS.includes(name as LedgerView) ? (name as LedgerView) : 'home'
}

export function useHashRoute() {
  const [view, setView] = useState<LedgerView>(() => viewFromHash(window.location.hash))

  useEffect(() => {
    function onHashChange() {
      setView(viewFromHash(window.location.hash))
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  const go = useCallback((next: LedgerView) => {
    const hash = `#/${next}`
    if (window.location.hash === hash) {
      setView(next)
      return
    }
    window.location.hash = hash
  }, [])

  return { view, go }
}
