import type { DuelEvent, DuelQuestionMode } from '../game/duel'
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
    questionMode?: DuelQuestionMode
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
    && presence.id.trim().length > 0
    && typeof presence.name === 'string'
    && (presence.role === 'host' || presence.role === 'guest')
    && typeof presence.ready === 'boolean'
    && typeof presence.joinedAt === 'number'
    && Number.isFinite(presence.joinedAt)
    && (presence.slot === undefined
      || (Number.isInteger(presence.slot) && Number(presence.slot) >= 0 && Number(presence.slot) < 6))
}

export function isDuelEvent(value: unknown): value is DuelEvent {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const event = value as Record<string, unknown>
  return typeof event.n === 'number'
    && Number.isFinite(event.n)
    && Number.isInteger(event.n)
    && event.n >= 0
    && (event.kind === 'correct' || event.kind === 'wrong' || event.kind === 'skip')
    && (event.value === undefined || typeof event.value === 'string')
    && typeof event.t === 'number'
    && Number.isFinite(event.t)
    && event.t >= 0
    && (event.kind === 'skip'
      || (typeof event.value === 'string' && event.value.trim().length > 0))
}

function isEventHistories(value: unknown): value is Record<string, DuelEvent[]> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const histories = value as Record<string, unknown>
  const entries = Object.entries(histories)
  return entries.length <= 6
    && entries.every(([id, events]) => id.length > 0
      && Array.isArray(events)
      && events.length <= 2000
      && events.every(isDuelEvent))
}

export function isDuelMessage(value: unknown): value is DuelMessage {
  if (typeof value !== 'object' || value === null) return false
  const message = value as Record<string, unknown>
  if (typeof message.round !== 'number'
    || !Number.isFinite(message.round)
    || !Number.isInteger(message.round)
    || message.round < 0) {
    return false
  }
  if (typeof message.playerId !== 'string' || message.playerId.trim().length === 0) return false
  switch (message.type) {
    case 'hello':
      return true
    case 'sync-request':
      return isEventHistories(message.eventsByPlayer)
    case 'config':
      return Array.isArray(message.operations)
        && message.operations.length > 0
        && message.operations.every((operation) => ['+', '-', '×', '÷'].includes(String(operation)))
        && typeof message.duration === 'number'
        && [30, 60, 120, 180].some((duration) => duration === message.duration)
        && typeof message.seed === 'number'
        && Number.isFinite(message.seed)
        && Number.isInteger(message.seed)
        && (message.questionMode === undefined
          || message.questionMode === 'same'
          || message.questionMode === 'different')
    case 'ready':
      return typeof message.ready === 'boolean'
    case 'ping':
      return typeof message.id === 'string'
        && typeof message.t0 === 'number'
        && Number.isFinite(message.t0)
    case 'pong':
      return typeof message.id === 'string'
        && typeof message.t0 === 'number'
        && Number.isFinite(message.t0)
        && typeof message.hostNow === 'number'
        && Number.isFinite(message.hostNow)
    case 'start':
      return typeof message.startAt === 'number'
        && Number.isFinite(message.startAt)
        && Array.isArray(message.playerIds)
        && message.playerIds.length >= 2
        && message.playerIds.length <= 6
        && message.playerIds.every((id) => typeof id === 'string' && id.trim().length > 0)
        && new Set(message.playerIds).size === message.playerIds.length
    case 'event': {
      return isDuelEvent(message.event)
    }
    case 'finish':
      return typeof message.score === 'number'
        && Number.isFinite(message.score)
        && message.score >= 0
    case 'rematch':
      return typeof message.seed === 'number'
        && Number.isFinite(message.seed)
        && Number.isInteger(message.seed)
    case 'rematch-ready':
      return typeof message.playerId === 'string'
    case 'forfeit':
      return typeof message.missingPlayerId === 'string'
    case 'sync':
      return isEventHistories(message.eventsByPlayer)
    default:
      return false
  }
}
