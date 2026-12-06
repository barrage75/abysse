import { describe, expect, it } from 'vitest'
import { sanitizeAnswerInput } from './input'

describe('answer input sanitization', () => {
  it('preserves one leading minus from pasted values', () => {
    expect(sanitizeAnswerInput('-2416')).toBe('-2416')
    expect(sanitizeAnswerInput('  -2416')).toBe('-2416')
  })

  it('keeps only one leading minus and removes other non-digits', () => {
    expect(sanitizeAnswerInput('--24-16')).toBe('-2416')
    expect(sanitizeAnswerInput('2-416')).toBe('2416')
    expect(sanitizeAnswerInput('Ctrl-2416')).toBe('2416')
  })

  it('keeps a minus alone pending until digits are entered', () => {
    expect(sanitizeAnswerInput('-')).toBe('-')
  })
})
