import { describe, expect, it } from 'vitest'
import { validateCreditCardInput, type CreditCardInput } from './creditCard'

function validCard(): CreditCardInput {
  return {
    name: 'BPI Blue',
    lastFour: '4242',
    limit: 20000,
    statementDay: 15,
    dueDay: 4,
  }
}

describe('validateCreditCardInput', () => {
  it('accepts a minimal card', () => {
    expect(() => validateCreditCardInput(validCard())).not.toThrow()
  })

  it('rejects a last-four value that is not four digits', () => {
    expect(() => validateCreditCardInput({ ...validCard(), lastFour: '42' })).toThrow(/4 numbers/)
  })

  it('rejects an APR outside 0 to 100', () => {
    expect(() => validateCreditCardInput({ ...validCard(), apr: 120 })).toThrow(/APR/)
  })
})
