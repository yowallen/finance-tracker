import { useEffect, useMemo, useState } from 'react'
import {
  computeMonthlySummary,
  createTransaction,
  createTransactionsBatch,
  deleteTransaction,
  indexTransactionsByMonth,
  subscribeTransactions,
  updateTransaction,
} from '../services/transactions'
import type { Transaction, TransactionInput } from '../types/transaction'

const EMPTY_TRANSACTIONS: Transaction[] = []

export function useTransactions(userId: string | undefined, year: number, month: number) {
  const [all, setAll] = useState<Transaction[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [fromCache, setFromCache] = useState(true)
  const [hasPendingWrites, setHasPendingWrites] = useState(false)

  useEffect(() => {
    if (!userId) {
      return
    }

    const unsubscribe = subscribeTransactions(
      userId,
      (transactions, meta) => {
        setAll(transactions)
        setLoading(false)
        setError(null)
        setFromCache(meta?.fromCache ?? false)
        setHasPendingWrites(meta?.hasPendingWrites ?? false)
      },
      (err) => {
        setError(err.message)
        setLoading(false)
      },
    )

    return unsubscribe
  }, [userId])

  const visibleAll = useMemo(() => (userId ? all : []), [userId, all])

  const byMonth = useMemo(() => indexTransactionsByMonth(visibleAll), [visibleAll])
  const monthly = byMonth.get(`${year}-${month}`) ?? EMPTY_TRANSACTIONS

  const summary = useMemo(
    () => computeMonthlySummary(monthly),
    [monthly],
  )

  const existingImportKeys = useMemo(() => {
    const keys = new Set<string>()
    for (const tx of visibleAll) {
      if (tx.importKey) keys.add(tx.importKey)
    }
    return keys
  }, [visibleAll])

  async function add(input: TransactionInput): Promise<void> {
    if (!userId) throw new Error('You must be signed in.')
    await createTransaction(userId, input)
  }

  async function addBatch(
    inputs: TransactionInput[],
  ): Promise<{ created: number; skipped: number }> {
    if (!userId) throw new Error('You must be signed in.')
    return createTransactionsBatch(userId, inputs, existingImportKeys)
  }

  async function update(id: string, input: TransactionInput): Promise<void> {
    await updateTransaction(id, input)
  }

  async function remove(id: string): Promise<void> {
    await deleteTransaction(id)
  }

  return {
    transactions: monthly,
    allTransactions: visibleAll,
    summary,
    existingImportKeys,
    loading: userId ? loading : false,
    fromCache,
    hasPendingWrites,
    error,
    add,
    addBatch,
    update,
    remove,
  }
}
