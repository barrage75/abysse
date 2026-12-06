import { describe, expect, it } from 'vitest'
import { isDuelMessage, type DuelMessage } from './duelTransport'

const configMessage: Omit<Extract<DuelMessage, { type: 'config' }>, 'questionMode'> = {
  type: 'config',
  round: 0,
  playerId: 'host',
  operations: ['+'],
  duration: 60,
  seed: 12,
}

describe('Duel config message validation', () => {
  it('accepts legacy, same, and different question modes only', () => {
    expect(isDuelMessage(configMessage)).toBe(true)
    expect(isDuelMessage({ ...configMessage, questionMode: 'same' })).toBe(true)
    expect(isDuelMessage({ ...configMessage, questionMode: 'different' })).toBe(true)
    expect(isDuelMessage({ ...configMessage, questionMode: 'other' })).toBe(false)
    expect(isDuelMessage({ ...configMessage, questionMode: null })).toBe(false)
  })
})
