import type { ButtonHTMLAttributes, ReactNode } from 'react'

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string
  children: ReactNode
}

export function IconButton({ label, children, className = 'icon-btn', ...props }: IconButtonProps) {
  return (
    <button type="button" className={className} aria-label={label} title={label} {...props}>
      {children}
    </button>
  )
}
