import type { ReactNode } from 'react'
import { Sheet } from './ui/Sheet'

interface TransactionSheetProps {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  dirty?: boolean
}

export function TransactionSheet({ open, title, onClose, children, dirty }: TransactionSheetProps) {
  return (
    <Sheet open={open} title={title} onClose={onClose} dirty={dirty}>
      {children}
    </Sheet>
  )
}
