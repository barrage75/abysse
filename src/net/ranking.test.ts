import { describe, expect, it } from 'vitest'
import { createDuelQuestions, type DuelConfig, type DuelEvent } from '../game/duel'
import type { DuelPresence } from './duelTransport'
import { rankDuelPlayers } from './ranking'

const config: DuelConfig = { operations: ['+'], duration: 30, seed: 23 }
const questions = createDuelQuestions(config)

function roster(count: number): DuelPresence[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `p${index}`,
    name: `Player ${index}`,
    role: index === 0 ? 'host' : 'guest',
    ready: true,
    joinedAt: index,
    slot: index,
  }))
}

function correctEvents(count: number): DuelEvent[] {
  return Array.from({ length: count }, (_, n) => ({
    n,
    kind: 'correct' as const,
    value: String(questions(n).answer),
    t: n * 1000,
  }))
}

describe('rankDuelPlayers', () => {
  it('shares ranks for equal scores in a three-player room', () => {
    const ranking = rankDuelPlayers(roster(3), config, {
      p0: correctEvents(1),
      p1: correctEvents(1),
    })

    expect(ranking.map(({ player, rank }) => [player.id, rank])).toEqual([
      ['p0', 1],
      ['p1', 1],
      ['p2', 3],
    ])
  })

  it('ranks six players by score, wrong answers, then skips and shares tied places', () => {
    const ranking = rankDuelPlayers(roster(6), config, {
      p0: correctEvents(2),
      p1: correctEvents(2),
      p2: [{ n: 0, kind: 'skip', t: 10 }],
      p3: [{ n: 0, kind: 'wrong', value: String(questions(0).answer + 1), t: 10 }],
    })

    expect(ranking.map(({ player, rank }) => [player.id, rank])).toEqual([
      ['p0', 1],
      ['p1', 1],
      ['p4', 3],
      ['p5', 3],
      ['p2', 5],
      ['p3', 6],
    ])
  })

  it('places forfeits last even when they had the highest replayed score', () => {
    const ranking = rankDuelPlayers(roster(3), config, {
      p0: correctEvents(1),
      p2: correctEvents(2),
    }, ['p2'])

    expect(ranking.map(({ player, rank, forfeit }) => [player.id, rank, forfeit])).toEqual([
      ['p0', 1, false],
      ['p1', 2, false],
      ['p2', 3, true],
    ])
  })
})
