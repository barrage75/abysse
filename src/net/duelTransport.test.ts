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

  it('rejects configs without an enabled operation', () => {
    expect(isDuelMessage({ ...configMessage, operations: [] })).toBe(false)
  })
})

describe('Duel network message validation', () => {
  it.each([
    ['startAt', {
      type: 'start',
      round: 0,
      playerId: 'host',
      startAt: Number.NaN,
      playerIds: ['host', 'guest'],
    }],
    ['ping t0', {
      type: 'ping',
      round: 0,
      playerId: 'guest',
      id: 'guest-1',
      t0: Number.NaN,
    }],
    ['pong hostNow', {
      type: 'pong',
      round: 0,
      playerId: 'host',
      id: 'guest-1',
      t0: 1,
      hostNow: Number.POSITIVE_INFINITY,
    }],
  ])('rejects a non-finite %s timestamp', (_field, message) => {
    expect(isDuelMessage(message)).toBe(false)
  })

  it('rejects answer events without a non-empty answer value', () => {
    expect(isDuelMessage({
      type: 'event',
      round: 0,
      playerId: 'host',
      event: { n: 0, kind: 'correct', t: 0 },
    })).toBe(false)
  })

  it('rejects negative announced scores', () => {
    expect(isDuelMessage({
      type: 'finish',
      round: 0,
      playerId: 'host',
      score: -1,
    })).toBe(false)
  })

  it('rejects duplicate player ids in a start roster', () => {
    expect(isDuelMessage({
      type: 'start',
      round: 0,
      playerId: 'host',
      startAt: 1,
      playerIds: ['host', 'host'],
    })).toBe(false)
  })

  it('rejects start rosters larger than the six-player room limit', () => {
    expect(isDuelMessage({
      type: 'start',
      round: 0,
      playerId: 'host',
      startAt: 1,
      playerIds: ['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6'],
    })).toBe(false)
  })
})
