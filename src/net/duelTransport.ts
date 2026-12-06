import type { DuelEvent } from '../game/duel'
import type { Operation } from '../game/questions'
import type { ZenDuration } from '../game/zen'

export interface DuelPresence {
  id: string
  name: string
  role: 'host' | 'guest'
  ready: boolean
  joinedAt: number
  slot?: number
}

export type DuelMessage =
  | { type: 'hello'; round: number; playerId: string }
  | {
    type: 'config'
    round: number
    playerId: string
    operations: Operation[]
    duration: ZenDuration
    seed: number
  }
  | { type: 'ready'; round: number; playerId: string; ready: boolean }
  | { type: 'ping'; round: number; playerId: string; id: string; t0: number }
  | { type: 'pong'; round: number; playerId: string; id: string; t0: number; hostNow: number }
  | { type: 'start'; round: number; playerId: string; startAt: number; playerIds: string[] }
  | { type: 'event'; round: number; playerId: string; event: DuelEvent }
  | { type: 'finish'; round: number; playerId: string; score: number }
  | { type: 'rematch'; round: number; playerId: string; seed: number }
  | { type: 'rematch-ready'; round: number; playerId: string }
  | { type: 'forfeit'; round: number; playerId: string; missingPlayerId: string }
  | { type: 'sync-request'; round: number; playerId: string; eventsByPlayer: Record<string, DuelEvent[]> }
  | { type: 'sync'; round: number; playerId: string; eventsByPlayer: Record<string, DuelEvent[]> }

export interface DuelTransport {
  join(presence: DuelPresence): Promise<void>
  send(message: DuelMessage): void
  onMessage(callback: (message: DuelMessage) => void): () => void
  onPresence(callback: (players: DuelPresence[]) => void): () => void
  onError(callback: (error: Error) => void): () => void
  updatePresence(presence: DuelPresence): void
  leave(): Promise<void>
}

export function isDuelPresence(value: unknown): value is DuelPresence {
  if (typeof value !== 'object' || value === null) return false
  const presence = value as Record<string, unknown>
  return typeof presence.id === 'string'
    && typeof presence.name === 'string'
    && (presence.role === 'host' || presence.role === 'guest')
    && typeof presence.ready === 'boolean'
    && typeof presence.joinedAt === 'number'
    && Number.isFinite(presence.joinedAt)
    && (presence.slot === undefined
      || (Number.isInteger(presence.slot) && Number(presence.slot) >= 0 && Number(presence.slot) < 6))
}

export function isDuelMessage(value: unknown): value is DuelMessage {
  if (typeof value !== 'object' || value === null) return false
  const message = value as Record<string, unknown>
  if (typeof message.round !== 'number' || !Number.isInteger(message.round) || message.round < 0) {
    return false
  }
  if (typeof message.playerId !== 'string') return false
  switch (message.type) {
    case 'hello':
      return true
    case 'sync-request':
      return typeof message.eventsByPlayer === 'object' && message.eventsByPlayer !== null
    case 'config':
      return Array.isArray(message.operations)
        && message.operations.every((operation) => ['+', '-', '×', '÷'].includes(String(operation)))
        && typeof message.duration === 'number'
        && [30, 60, 120, 180].some((duration) => duration === message.duration)
        && typeof message.seed === 'number'
        && Number.isInteger(message.seed)
    case 'ready':
      return typeof message.ready === 'boolean'
    case 'ping':
      return typeof message.id === 'string' && typeof message.t0 === 'number'
    case 'pong':
      return typeof message.id === 'string'
        && typeof message.t0 === 'number'
        && typeof message.hostNow === 'number'
    case 'start':
      return typeof message.startAt === 'number'
        && Array.isArray(message.playerIds)
        && message.playerIds.every((id) => typeof id === 'string')
    case 'event': {
      const event = message.event as Record<string, unknown> | undefined
      return typeof event === 'object' && event !== null
        && typeof event.n === 'number'
        && Number.isInteger(event.n)
        && event.n >= 0
        && (event.kind === 'correct' || event.kind === 'wrong' || event.kind === 'skip')
        && (event.value === undefined || typeof event.value === 'string')
        && typeof event.t === 'number'
    }
    case 'finish':
      return typeof message.score === 'number' && Number.isFinite(message.score)
    case 'rematch':
      return typeof message.seed === 'number' && Number.isInteger(message.seed)
    case 'rematch-ready':
      return typeof message.playerId === 'string'
    case 'forfeit':
      return typeof message.missingPlayerId === 'string'
    case 'sync':
      return typeof message.eventsByPlayer === 'object' && message.eventsByPlayer !== null
    default:
      return false
  }
}
