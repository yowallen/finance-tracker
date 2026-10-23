import type { ReactNode } from 'react'

interface ToastProps {
  children: ReactNode
}

/** Status message that sits above the bottom navigation. */
export function Toast({ children }: ToastProps) {
  return (
    <div className="undo-toast undo-toast--visible" role="status" aria-live="polite">
      {children}
    </div>
  )
}
