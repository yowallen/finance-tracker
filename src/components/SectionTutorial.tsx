import { useEffect, useId, useState } from 'react'
import { markTutorialSeen, TUTORIAL_STEPS } from '../lib/tutorial'

function scrollTargetIntoTutorialView(id: string) {
  const element = document.getElementById(id)
  if (!element) return

  const monthBar = document.querySelector('.month-selector')
  const panel = document.querySelector('.tutorial-panel')
  const topInset = (monthBar?.getBoundingClientRect().height ?? 72) + 16
  const bottomInset = (panel?.getBoundingClientRect().height ?? 220) + 24
  const rect = element.getBoundingClientRect()
  const visibleTop = topInset
  const visibleBottom = window.innerHeight - bottomInset
  const visibleMiddle = visibleTop + (visibleBottom - visibleTop) / 2
  const elementMiddle = rect.top + Math.min(rect.height, visibleBottom - visibleTop) / 2
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  window.scrollBy({
    top: elementMiddle - visibleMiddle,
    behavior: prefersReducedMotion ? 'auto' : 'smooth',
  })
}

interface SectionTutorialProps {
  userId: string
  open: boolean
  onClose: () => void
  onStep?: (id: string) => void
}

export function SectionTutorial({ userId, open, onClose, onStep }: SectionTutorialProps) {
  const titleId = useId()
  const [stepIndex, setStepIndex] = useState(0)
  const step = TUTORIAL_STEPS[stepIndex]
  const isLast = stepIndex === TUTORIAL_STEPS.length - 1

  useEffect(() => {
    if (!open) return
    onStep?.(step.id)
  }, [open, onStep, step.id])

  useEffect(() => {
    if (!open) return undefined
    const previous = document.querySelector<HTMLElement>('.tutorial-target')
    previous?.classList.remove('tutorial-target')
    const target = document.getElementById(step.id)
    target?.classList.add('tutorial-target')
    const frame = window.requestAnimationFrame(() => {
      scrollTargetIntoTutorialView(step.id)
    })
    return () => {
      window.cancelAnimationFrame(frame)
      target?.classList.remove('tutorial-target')
    }
  }, [open, step.id])

  useEffect(() => {
    if (!open) return undefined
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        markTutorialSeen(userId)
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose, userId])

  if (!open || !step) return null

  function finish() {
    markTutorialSeen(userId)
    onClose()
    setStepIndex(0)
  }

  return (
    <section className="tutorial-panel" role="dialog" aria-labelledby={titleId}>
      <p className="tutorial-progress">
        Step {stepIndex + 1} of {TUTORIAL_STEPS.length}
      </p>
      <h2 id={titleId}>{step.title}</h2>
      <p>{step.body}</p>
      <div className="tutorial-actions">
        <button type="button" className="btn-ghost" onClick={finish}>
          Skip
        </button>
        <div className="tutorial-nav">
          <button
            type="button"
            className="btn-ghost"
            onClick={() => setStepIndex((index) => Math.max(0, index - 1))}
            disabled={stepIndex === 0}
          >
            Back
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              if (isLast) finish()
              else setStepIndex((index) => index + 1)
            }}
          >
            {isLast ? 'Done' : 'Next'}
          </button>
        </div>
      </div>
    </section>
  )
}
