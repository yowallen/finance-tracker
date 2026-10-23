import { useEffect, useState } from 'react'

function startOfLocalDay(now = new Date()): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate())
}

/** Local calendar day, refreshed at midnight and when the tab becomes visible again. */
export function useToday(): Date {
  const [today, setToday] = useState(startOfLocalDay)

  useEffect(() => {
    function refresh() {
      const next = startOfLocalDay()
      setToday((current) => (current.getTime() === next.getTime() ? current : next))
    }

    const now = new Date()
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
    const timer = window.setTimeout(refresh, Math.max(1000, nextMidnight.getTime() - now.getTime() + 250))
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [today])

  return today
}
