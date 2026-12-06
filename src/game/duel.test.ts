import { describe, expect, it } from 'vitest'
import {
  compareDuel,
  createDuelQuestions,
  duelRoomCode,
  newDuelSeed,
  playerDuelConfig,
  replayDuel,
  type DuelConfig,
  type DuelEvent,
  type DuelReplay,
} from './duel'
import type { Operation, Question } from './questions'
import { scoreZenAnswer } from './scoring'
import { zenAttemptStatus } from './zen'

const config: DuelConfig = {
  operations: ['+', '-', '×', '÷'],
  duration: 30,
  seed: 12345,
}

function isTrivial(question: Question): boolean {
  const [left, right] = question.text.split(/[+−×÷]/).map((part) => Number(part.trim()))
  if (question.op === '+') return left % 10 === 0 && right % 10 === 0
  if (question.op === '-') return right % 10 === 0 && question.answer % 10 === 0
  if (question.op === '×') return left === 10 || right % 10 === 0
  return right === 10 || question.answer % 10 === 0
}

function replay(overrides: Partial<DuelReplay> = {}): DuelReplay {
  return {
    valid: true,
    score: 0,
    correct: 0,
    wrong: 0,
    skipped: 0,
    log: [],
    ...overrides,
  }
}

describe('Duel question generation', () => {
  it('generates the same first 100 questions for the same seed and operations', () => {
    const first = createDuelQuestions(config)
    const second = createDuelQuestions(config)

    expect(Array.from({ length: 100 }, (_, n) => first(n)))
      .toEqual(Array.from({ length: 100 }, (_, n) => second(n)))
  })

  it('generates a different sequence for a different seed', () => {
    const first = createDuelQuestions(config)
    const second = createDuelQuestions({ ...config, seed: config.seed + 1 })

    expect(Array.from({ length: 100 }, (_, n) => first(n).text))
      .not.toEqual(Array.from({ length: 100 }, (_, n) => second(n).text))
  })

  it('uses identical player questions for same and legacy undefined modes', () => {
    const sameConfig: DuelConfig = { ...config, questionMode: 'same' }
    const playerIds = ['host', 'guest']
    const modes = [config, sameConfig]

    for (const modeConfig of modes) {
      const first = playerDuelConfig(modeConfig, playerIds[0])
      const second = playerDuelConfig(modeConfig, playerIds[1])

      expect(first).toBe(modeConfig)
      expect(second).toBe(modeConfig)
      expect(Array.from({ length: 10 }, (_, n) => createDuelQuestions(first)(n).text))
        .toEqual(Array.from({ length: 10 }, (_, n) => createDuelQuestions(second)(n).text))
    }
  })

  it('derives deterministic, distinct question sequences per player', () => {
    const differentConfig: DuelConfig = { ...config, questionMode: 'different' }
    const hostConfig = playerDuelConfig(differentConfig, 'host')
    const guestConfig = playerDuelConfig(differentConfig, 'guest')
    const repeatedHostConfig = playerDuelConfig(differentConfig, 'host')
    const hostQuestions = createDuelQuestions(hostConfig)
    const guestQuestions = createDuelQuestions(guestConfig)
    const repeatedHostQuestions = createDuelQuestions(repeatedHostConfig)

    expect(hostConfig.seed).not.toBe(guestConfig.seed)
    expect(Array.from({ length: 10 }, (_, n) => hostQuestions(n).text))
      .not.toEqual(Array.from({ length: 10 }, (_, n) => guestQuestions(n).text))
    expect(Array.from({ length: 10 }, (_, n) => hostQuestions(n).text))
      .toEqual(Array.from({ length: 10 }, (_, n) => repeatedHostQuestions(n).text))
  })

  it('replays a player history only against that player’s derived questions', () => {
    const differentConfig: DuelConfig = { ...config, questionMode: 'different' }
    const hostConfig = playerDuelConfig(differentConfig, 'host')
    const guestConfig = playerDuelConfig(differentConfig, 'guest')
    const hostQuestions = createDuelQuestions(hostConfig)
    const events = Array.from({ length: 10 }, (_, n) => ({
      n,
      kind: 'correct' as const,
      value: String(hostQuestions(n).answer),
      t: n * 1000,
    }))

    expect(replayDuel(hostConfig, events).valid).toBe(true)
    expect(replayDuel(guestConfig, events).valid).toBe(false)
  })

  it('uses only selected operations', () => {
    const getQuestion = createDuelQuestions({
      ...config,
      operations: ['×', '÷'],
    })

    for (let n = 0; n < 100; n += 1) {
      expect(['×', '÷']).toContain(getQuestion(n).op)
    }
  })

  it('avoids trivial questions and repeats within the recent-question window', () => {
    const getQuestion = createDuelQuestions(config)
    const questions = Array.from({ length: 100 }, (_, n) => getQuestion(n))

    questions.forEach((question, n) => {
      expect(isTrivial(question)).toBe(false)
      expect(questions.slice(Math.max(0, n - 10), n).some(({ text }) => text === question.text))
        .toBe(false)
    })
  })

  it('rejects invalid question indexes', () => {
    const getQuestion = createDuelQuestions(config)

    expect(() => getQuestion(-1)).toThrow(RangeError)
    expect(() => getQuestion(1.5)).toThrow(RangeError)
  })
})

describe('Duel replay', () => {
  it('uses the next deterministic question after a skip without requeueing', () => {
    const getQuestion = createDuelQuestions(config)
    const first = getQuestion(0)
    const second = getQuestion(1)
    const third = getQuestion(2)
    const result = replayDuel(config, [
      { n: 0, kind: 'skip', t: 500 },
      { n: 1, kind: 'correct', value: String(second.answer), t: 900 },
    ])

    expect(result).toMatchObject({ valid: true, score: 1, correct: 1, wrong: 0, skipped: 1 })
    expect(result.log).toMatchObject([
      { n: 1, text: first.text, result: 'skipped' },
      { n: 2, text: second.text, result: 'correct', seconds: 0.4 },
      { n: 3, text: third.text, result: 'timeout' },
    ])
  })

  it('accepts events within the skip-penalized deadline', () => {
    const second = createDuelQuestions(config)(1)
    const result = replayDuel(config, [
      { n: 0, kind: 'skip', t: 1000 },
      {
        n: 1,
        kind: 'correct',
        value: String(second.answer),
        t: config.duration * 1000 - 3000 + 1500,
      },
    ])

    expect(result).toMatchObject({ valid: true, correct: 1, skipped: 1 })
  })

  it('rejects an event beyond the deadline after a skip penalty', () => {
    const second = createDuelQuestions(config)(1)
    const result = replayDuel(config, [
      { n: 0, kind: 'skip', t: 1000 },
      {
        n: 1,
        kind: 'correct',
        value: String(second.answer),
        t: config.duration * 1000 - 3000 + 1501,
      },
    ])

    expect(result).toMatchObject({ valid: false, skipped: 1 })
    expect(result.reason).toContain('time limit')
  })

  it('matches the solo scoring helper across speed tiers, combos, misses, and elapsed times', () => {
    const getQuestion = createDuelQuestions(config)
    const question0 = getQuestion(0)
    const question1 = getQuestion(1)
    const question2 = getQuestion(2)
    const question3 = getQuestion(3)
    const question4 = getQuestion(4)
    const question5 = getQuestion(5)
    const events: DuelEvent[] = [
      { n: 0, kind: 'correct', value: String(question0.answer), t: 1200 },
      { n: 1, kind: 'correct', value: String(question1.answer), t: 8000 },
      { n: 2, kind: 'correct', value: String(question2.answer), t: 10000 },
      { n: 3, kind: 'wrong', value: String(question3.answer + 1), t: 11000 },
      { n: 3, kind: 'correct', value: String(question3.answer), t: 15000 },
      { n: 4, kind: 'correct', value: String(question4.answer), t: 22000 },
      { n: 5, kind: 'correct', value: String(question5.answer), t: 28000 },
    ]
    const result = replayDuel(config, events)
    let soloState = { score: 0, streak: 0, bestStreak: 0 }

    for (const event of events) {
      if (event.kind === 'correct') soloState = scoreZenAnswer(soloState)
      else soloState = { ...soloState, streak: 0 }
    }

    const correctEntries = result.log.filter(({ result: outcome }) => outcome === 'correct')
    const elapsedTimes = correctEntries.map(({ seconds }) => seconds ?? 0)

    expect(result).toMatchObject({ valid: true, score: soloState.score, correct: 6, wrong: 1 })
    expect(soloState).toMatchObject({ score: 6, streak: 3, bestStreak: 3 })
    expect(elapsedTimes).toEqual([1.2, 6.8, 2, 5, 7, 6])
    expect(elapsedTimes.some((seconds) => seconds < 3)).toBe(true)
    expect(elapsedTimes.some((seconds) => seconds >= 3 && seconds < 6)).toBe(true)
    expect(elapsedTimes.some((seconds) => seconds >= 6)).toBe(true)
  })

  it('logs expiry as wrong after an attempt and timeout otherwise', () => {
    const question = createDuelQuestions(config)(0)
    const wrongValue = String(question.answer + 1)
    const attempted = replayDuel(config, [{ n: 0, kind: 'wrong', value: wrongValue, t: 250 }])
    const unanswered = replayDuel(config, [])

    expect(attempted).toMatchObject({
      valid: true,
      score: 0,
      wrong: 1,
      log: [{ result: 'wrong', given: wrongValue }],
    })
    expect(unanswered).toMatchObject({ valid: true, log: [{ result: 'timeout' }] })
  })

  it('returns the score and log for the valid prefix when a later event is invalid', () => {
    const getQuestion = createDuelQuestions(config)
    const result = replayDuel(config, [
      { n: 0, kind: 'correct', value: String(getQuestion(0).answer), t: 1000 },
      { n: 0, kind: 'skip', t: 2000 },
    ])

    expect(result).toMatchObject({ valid: false, score: 1, correct: 1 })
    expect(result.log).toHaveLength(1)
    expect(result.reason).toBeDefined()
  })

  it('rejects an event for a question that is not current', () => {
    const result = replayDuel(config, [{ n: 1, kind: 'skip', t: 0 }])

    expect(result.valid).toBe(false)
    expect(result.reason).toContain('question index')
  })

  it('rejects decreasing event times', () => {
    const result = replayDuel(config, [
      { n: 0, kind: 'skip', t: 1000 },
      { n: 1, kind: 'skip', t: 999 },
    ])

    expect(result.valid).toBe(false)
    expect(result.reason).toContain('decrease')
  })

  it('rejects events beyond the duration grace period', () => {
    const result = replayDuel(config, [
      { n: 0, kind: 'skip', t: config.duration * 1000 + 1501 },
    ])

    expect(result.valid).toBe(false)
    expect(result.reason).toContain('time limit')
  })

  it('rejects a correct event whose value is not the answer', () => {
    const question = createDuelQuestions(config)(0)
    const result = replayDuel(config, [
      { n: 0, kind: 'correct', value: String(question.answer + 1), t: 0 },
    ])

    expect(result.valid).toBe(false)
    expect(result.reason).toContain('does not match')
  })

  it('rejects a wrong event whose value is correct or still pending', () => {
    const question = createDuelQuestions(config)(0)
    const correct = replayDuel(config, [
      { n: 0, kind: 'wrong', value: String(question.answer), t: 0 },
    ])
    const pendingValue = String(question.answer).slice(0, -1)
    const pending = replayDuel(config, [
      { n: 0, kind: 'wrong', value: pendingValue, t: 0 },
    ])

    expect(correct.valid).toBe(false)
    expect(pending.valid).toBe(false)
  })

  it('rejects missing values for correct and wrong events', () => {
    const correct = replayDuel(config, [{ n: 0, kind: 'correct', t: 0 }])
    const wrong = replayDuel(config, [{ n: 0, kind: 'wrong', t: 0 }])

    expect(correct.reason).toContain('missing its value')
    expect(wrong.reason).toContain('missing its value')
  })

  it('accepts the same numeric answer representation as solo Time Attack', () => {
    const seededConfig: DuelConfig = { ...config, operations: ['+'] as Operation[], seed: 7 }
    const expected = createDuelQuestions(seededConfig)(0)
    const result = replayDuel(seededConfig, [
      { n: 0, kind: 'correct', value: `0${expected.answer}`, t: 0 },
    ])

    expect(zenAttemptStatus(`0${expected.answer}`, expected.answer)).toBe('correct')
    expect(result.valid).toBe(true)
  })
})

describe('Duel comparison and identifiers', () => {
  it('breaks ties by score, wrong attempts, then skips', () => {
    expect(compareDuel(replay({ score: 2 }), replay({ score: 1 }))).toBe('a')
    expect(compareDuel(replay({ score: 2, wrong: 1 }), replay({ score: 2, wrong: 2 })))
      .toBe('a')
    expect(compareDuel(replay({ score: 2, wrong: 1, skipped: 1 }), replay({
      score: 2,
      wrong: 1,
      skipped: 2,
    }))).toBe('a')
    expect(compareDuel(replay({ score: 2, wrong: 1, skipped: 1 }), replay({
      score: 2,
      wrong: 1,
      skipped: 1,
    }))).toBe('tie')
  })

  it('makes an invalid replay lose to a valid replay', () => {
    expect(compareDuel(replay({ valid: false, score: 100 }), replay({ score: 0 }))).toBe('b')
    expect(compareDuel(replay({ score: 0 }), replay({ valid: false, score: 100 }))).toBe('a')
  })

  it('generates a four-character room code from the unambiguous alphabet', () => {
    const allowed = new Set('ABCDEFGHJKMNPQRSTUVWXYZ23456789')
    const code = duelRoomCode()

    expect(code).toHaveLength(4)
    expect(Array.from(code).every((character) => allowed.has(character))).toBe(true)
  })

  it('generates an unsigned 32-bit duel seed', () => {
    const seed = newDuelSeed()

    expect(Number.isInteger(seed)).toBe(true)
    expect(seed).toBeGreaterThanOrEqual(0)
    expect(seed).toBeLessThanOrEqual(0xffffffff)
  })
})
