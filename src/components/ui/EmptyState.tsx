import type { ReactNode } from 'react'

interface EmptyStateProps {
  title: string
  body?: string
  action?: ReactNode
}

export function EmptyState({ title, body, action }: EmptyStateProps) {
  return (
    <div className="empty-state-block">
      <p className="empty-state">{title}</p>
      {body && <p className="muted">{body}</p>}
      {action && <div className="empty-state-action">{action}</div>}
    </div>
  )
}
