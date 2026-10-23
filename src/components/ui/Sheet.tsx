import { useEffect, useId, useRef, type PointerEvent, type ReactNode } from 'react'
import { X } from 'lucide-react'

interface SheetProps {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  dirty?: boolean
}

let scrollLocks = 0
let previousOverflow = ''

function lockBodyScroll(): () => void {
  if (scrollLocks === 0) {
    previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
  }
  scrollLocks += 1
  return () => {
    scrollLocks = Math.max(0, scrollLocks - 1)
    if (scrollLocks === 0) document.body.style.overflow = previousOverflow
  }
}

export function Sheet({ open, title, onClose, children, dirty = false }: SheetProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const onCloseRef = useRef(onClose)
  const pushedRef = useRef(false)
  const dirtyRef = useRef(dirty)
  const titleId = useId()

  useEffect(() => {
    dirtyRef.current = dirty
  }, [dirty])

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) return undefined
    const unlock = lockBodyScroll()
    history.pushState({ ledgerSheet: title }, '')
    pushedRef.current = true

    function onPopState() {
      pushedRef.current = false
      onCloseRef.current()
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (dirtyRef.current && !window.confirm('Discard your unsaved changes?')) return
        if (pushedRef.current) {
          pushedRef.current = false
          history.back()
          return
        }
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab' || !dialogRef.current) return
      const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )
      if (focusables.length === 0) return
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    window.addEventListener('popstate', onPopState)
    window.addEventListener('keydown', onKeyDown)
    window.requestAnimationFrame(() => {
      dialogRef.current?.querySelector<HTMLElement>('input, select, textarea, button')?.focus()
    })

    return () => {
      window.removeEventListener('popstate', onPopState)
      window.removeEventListener('keydown', onKeyDown)
      unlock()
      previousFocus?.focus()
    }
  }, [open, title])

  function requestClose() {
    if (dirtyRef.current && !window.confirm('Discard your unsaved changes?')) return
    if (pushedRef.current) {
      pushedRef.current = false
      history.back()
      return
    }
    onClose()
  }

  function onHandlePointerUp(event: PointerEvent<HTMLDivElement>) {
    const start = Number(event.currentTarget.dataset.dragStart ?? 0)
    if (event.clientY - start > 72) requestClose()
  }

  if (!open) return null

  return (
    <div className="transaction-sheet-backdrop" onClick={requestClose}>
      <div
        ref={dialogRef}
        className="transaction-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <div
          className="transaction-sheet__handle"
          aria-hidden="true"
          onPointerDown={(event) => {
            event.currentTarget.dataset.dragStart = String(event.clientY)
          }}
          onPointerUp={onHandlePointerUp}
        />
        <div className="transaction-sheet__header">
          <h2 id={titleId} className="transaction-sheet__title">
            {title}
          </h2>
          <button type="button" className="icon-btn" onClick={requestClose} aria-label={`Close ${title}`}>
            <X aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}
