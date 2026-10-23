import type { ReactNode } from 'react'

interface FieldProps {
  label: string
  htmlFor?: string
  error?: string
  hint?: string
  children: ReactNode
}

export function Field({ label, htmlFor, error, hint, children }: FieldProps) {
  return (
    <label htmlFor={htmlFor}>
      <span>
        {label}
        {hint && <span className="optional-hint"> {hint}</span>}
      </span>
      {children}
      {error && <span className="form-error" role="alert">{error}</span>}
    </label>
  )
}
