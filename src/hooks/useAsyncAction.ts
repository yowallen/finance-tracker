import { useState } from 'react'

export function useAsyncAction() {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function run(work: () => Promise<void>): Promise<void> {
    setPending(true)
    setError(null)
    try {
      await work()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Something went wrong.'
      setError(message)
      throw err
    } finally {
      setPending(false)
    }
  }

  return { pending, error, run, clearError: () => setError(null) }
}
