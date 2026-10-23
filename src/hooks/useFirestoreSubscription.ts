import { useEffect, useState } from 'react'

interface SubscriptionState<T> {
  data: T
  loading: boolean
  error: string | null
}

/** Shared listener lifecycle: subscribe while enabled, ignore updates after unmount. */
export function useFirestoreSubscription<T>(
  enabled: boolean,
  subscribe: (onData: (value: T) => void, onError: (error: Error) => void) => () => void,
  empty: T,
): SubscriptionState<T> {
  const [data, setData] = useState<T>(empty)
  const [loading, setLoading] = useState(enabled)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!enabled) return undefined
    return subscribe(
      (value) => {
        setData(value)
        setLoading(false)
        setError(null)
      },
      (err) => {
        setError(err.message)
        setLoading(false)
      },
    )
  }, [enabled, subscribe])

  return {
    data: enabled ? data : empty,
    loading: enabled ? loading : false,
    error: enabled ? error : null,
  }
}
