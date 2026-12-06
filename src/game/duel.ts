import {
  appendLog,
  timeAttackCorrectEntry,
  timeAttackExpiryEntry,
  timeAttackSkipEntry,
  type QuestionLogEntry,
} from './log'
import type { Operation, Question } from './questions'
import { mulberry32 } from './rng'
import { scoreZenAnswer } from './scoring'
import {
  generateZenQuestion,
  zenAttemptStatus,
  type ZenConfig,
} from './zen'

export interface DuelConfig extends ZenConfig {
  seed: number
  questionMode?: DuelQuestionMode
}

export type DuelQuestionMode = 'same' | 'different'

export type DuelEvent = {
  n: number
  kind: 'correct' | 'wrong' | 'skip'
  value?: string
  t: number
}

export interface DuelReplay {
  valid: boolean
  reason?: string
  score: number
  correct: number
  wrong: number
  skipped: number
  log: QuestionLogEntry[]
}

export function playerDuelConfig(config: DuelConfig, playerId: string): DuelConfig {
  if (config.questionMode !== 'different') return config

  const input = `${config.seed}:${playerId}`
  let seed = 0x811c9dc5
  for (let index = 0; index < input.length; index += 1) {
    seed ^= input.charCodeAt(index)
    seed = Math.imul(seed, 0x01000193)
  }

  return { ...config, seed: seed >>> 0 }
}

export function createDuelQuestions(config: DuelConfig): (n: number) => Question {
  const rng = mulberry32(config.seed)
  const operations: Operation[] = [...config.operations]
  const questions: Question[] = []
  const recent: string[] = []

  return (n) => {
    if (!Number.isInteger(n) || n < 0) {
      throw new RangeError('Question index must be a non-negative integer.')
    }

    while (questions.length <= n) {
      const question = generateZenQuestion(rng, operations, recent)
      questions.push(question)
      recent.push(question.text)
    }

    return { ...questions[n] }
  }
}

export function replayDuel(config: DuelConfig, events: readonly DuelEvent[]): DuelReplay {
  const getQuestion = createDuelQuestions(config)
  let questionNumber = 0
  let question = getQuestion(questionNumber)
  let questionStartedAt = 0
  let lastEventTime = 0
  let score = 0
  let correct = 0
  let wrong = 0
  let skipped = 0
  let streak = 0
  let bestStreak = 0
  let wrongAttemptsOnQuestion = 0
  let lastWrongAttempt: string | undefined
  let log: QuestionLogEntry[] = []

  function result(valid: boolean, reason?: string): DuelReplay {
    return {
      valid,
      ...(reason === undefined ? {} : { reason }),
      score,
      correct,
      wrong,
      skipped,
      log,
    }
  }

  for (const event of events) {
    if (event.n !== questionNumber) return result(false, 'Event question index is not current.')
    if (!Number.isFinite(event.t) || event.t < 0) return result(false, 'Event time must be non-negative.')
    if (event.t < lastEventTime) return result(false, 'Event time must not decrease.')
    const latestAllowedTime = config.duration * 1000 - skipped * 3000 + 1500
    if (event.t > latestAllowedTime) return result(false, 'Event is outside the duel time limit.')
    if (event.kind !== 'correct' && event.kind !== 'wrong' && event.kind !== 'skip') {
      return result(false, 'Event kind is invalid.')
    }

    if (event.kind !== 'skip') {
      if (event.value === undefined) return result(false, 'Answer event is missing its value.')
      const status = zenAttemptStatus(event.value, question.answer)
      if (event.kind === 'correct' && status !== 'correct') {
        return result(false, 'Correct event value does not match the answer.')
      }
      if (event.kind === 'wrong' && status !== 'wrong') {
        return result(false, 'Wrong event value is not a counted wrong attempt.')
      }
    }

    lastEventTime = event.t

    if (event.kind === 'wrong') {
      wrong += 1
      wrongAttemptsOnQuestion += 1
      lastWrongAttempt = event.value
      streak = 0
      continue
    }

    if (event.kind === 'skip') {
      log = appendLog(log, timeAttackSkipEntry(question, lastWrongAttempt))
      skipped += 1
      streak = 0
    } else {
      const scored = scoreZenAnswer({ score, streak, bestStreak })
      log = appendLog(log, timeAttackCorrectEntry(
        question,
        event.value as string,
        (event.t - questionStartedAt) / 1000,
        wrongAttemptsOnQuestion,
      ))
      score = scored.score
      correct += 1
      streak = scored.streak
      bestStreak = scored.bestStreak
    }

    questionNumber += 1
    question = getQuestion(questionNumber)
    questionStartedAt = event.t
    wrongAttemptsOnQuestion = 0
    lastWrongAttempt = undefined
  }

  log = appendLog(log, timeAttackExpiryEntry(question, lastWrongAttempt))
  return result(true)
}

export function compareDuel(a: DuelReplay, b: DuelReplay): 'a' | 'b' | 'tie' {
  if (a.valid !== b.valid) return a.valid ? 'a' : 'b'
  if (a.score !== b.score) return a.score > b.score ? 'a' : 'b'
  if (a.wrong !== b.wrong) return a.wrong < b.wrong ? 'a' : 'b'
  if (a.skipped !== b.skipped) return a.skipped < b.skipped ? 'a' : 'b'
  return 'tie'
}

export function newDuelSeed(): number {
  const values = globalThis.crypto.getRandomValues(new Uint32Array(1))
  return values[0]
}

export const DUEL_ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

export function duelRoomCode(): string {
  const alphabet = DUEL_ROOM_CODE_ALPHABET
  const threshold = Math.floor(256 / alphabet.length) * alphabet.length
  const bytes = new Uint8Array(8)
  let code = ''

  while (code.length < 4) {
    globalThis.crypto.getRandomValues(bytes)
    for (const byte of bytes) {
      if (byte >= threshold) continue
      code += alphabet[byte % alphabet.length]
      if (code.length === 4) break
    }
  }

  return code
}
