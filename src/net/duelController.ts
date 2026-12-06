import {
  newDuelSeed,
  playerDuelConfig,
  replayDuel,
  type DuelConfig,
  type DuelEvent,
  type DuelReplay,
} from '../game/duel'
import { isDuelMessage, type DuelMessage, type DuelPresence, type DuelTransport } from './duelTransport'
import { isDuelPresence } from './duelTransport'
import { rankDuelPlayers } from './ranking'

export type DuelState =
  | 'connecting'
  | 'lobby'
  | 'in-progress'
  | 'full'
  | 'invalid'
  | 'countdown'
  | 'playing'
  | 'waiting-finish'
  | 'results'

export type DuelWinner = 'self' | 'opponent' | 'tie'

export interface DuelSnapshot {
  code: string
  state: DuelState
  error?: string
  round: number
  player: DuelPresence
  players: DuelPresence[]
  rankedPlayerIds: string[]
  eventsByPlayer: Record<string, DuelEvent[]>
  replaysByPlayer: Record<string, DuelReplay>
  ranking: DuelRankingEntry[]
  opponent?: DuelPresence
  config?: DuelConfig
  offset: number
  startAt?: number
  localStart?: number
  ownEvents: DuelEvent[]
  opponentEvents: DuelEvent[]
  ownReplay?: DuelReplay
  opponentReplay?: DuelReplay
  opponentScore: number
  opponentAnnouncedScore?: number
  scoreMismatch: boolean
  opponentPresent: boolean
  opponentLeft: boolean
  forfeit: boolean
  forfeitedPlayerIds: string[]
  winner?: DuelWinner
  hostReady: boolean
  guestReady: boolean
  rematchRequested: boolean
}

export interface DuelRankingEntry {
  rank: number
  player: DuelPresence
  replay: DuelReplay
  forfeit: boolean
}

export interface DuelSessionStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem?(key: string): void
}

export interface DuelControllerOptions {
  code: string
  player: DuelPresence
  transport: DuelTransport
  config?: DuelConfig
  storage?: DuelSessionStorage
  now?: () => number
}

export interface DuelControllerApi {
  start(): Promise<void>
  snapshot(): DuelSnapshot
  subscribe(listener: () => void): () => void
  setName(name: string): void
  setReady(ready: boolean): void
  startGame(): boolean
  recordEvent(event: DuelEvent): boolean
  finish(): void
  requestRematch(): void
  leave(): Promise<void>
}

const ROOM_CODE_PATTERN = /^[A-HJ-KM-NP-Z2-9]{4}$/i
const HOST_WAIT_MS = 8000
const ABSENCE_FORFEIT_MS = 10000
const FINISH_WAIT_MS = 5000
const CLOCK_SYNC_RETRY_MS = 1000
const CLOCK_SYNC_PENDING_MS = 10000

function eventKey(event: DuelEvent): string {
  return `${event.n}:${event.kind}:${event.value ?? ''}:${event.t}`
}

function readEvents(storage: DuelSessionStorage | undefined, key: string): DuelEvent[] {
  try {
    const value = storage?.getItem(key)
    if (!value) return []
    const events = JSON.parse(value) as unknown
    if (!Array.isArray(events)) return []
    return events.filter((event): event is DuelEvent => (
      typeof event === 'object'
      && event !== null
      && Number.isInteger((event as DuelEvent).n)
      && (event as DuelEvent).n >= 0
      && ['correct', 'wrong', 'skip'].includes((event as DuelEvent).kind)
      && typeof (event as DuelEvent).t === 'number'
      && Number.isFinite((event as DuelEvent).t)
      && (event as DuelEvent).t >= 0
      && ((event as DuelEvent).kind === 'skip'
        || (typeof (event as DuelEvent).value === 'string'
          && (event as DuelEvent).value!.trim().length > 0))
    ))
  } catch {
    return []
  }
}

function validRestoredEvents(
  config: DuelConfig,
  playerId: string,
  events: DuelEvent[],
): DuelEvent[] {
  const playerConfig = playerDuelConfig(config, playerId)
  const accepted: DuelEvent[] = []
  for (const event of events) {
    const candidate = [...accepted, event]
    if (replayDuel(playerConfig, candidate).valid) accepted.push(event)
  }
  return accepted
}

function mergeEvents(current: DuelEvent[], incoming: DuelEvent[]): DuelEvent[] {
  const known = new Set<string>()
  const merged: DuelEvent[] = []
  for (const event of [...incoming, ...current]) {
    const key = eventKey(event)
    if (known.has(key)) continue
    known.add(key)
    merged.push({ ...event })
  }
  return merged.sort((a, b) => a.t - b.t)
}

function getStorage(): DuelSessionStorage | undefined {
  try {
    return typeof sessionStorage === 'undefined' ? undefined : sessionStorage
  } catch {
    return undefined
  }
}

export function isValidDuelCode(code: string): boolean {
  return ROOM_CODE_PATTERN.test(code)
}

export function claimDuelResultRecording(
  code: string,
  round: number,
  storage = getStorage(),
): boolean {
  if (!storage) return true
  const key = `abysse-duel:${code.toUpperCase()}:${round}:result-recorded`
  try {
    if (storage.getItem(key) === '1') return false
    storage.setItem(key, '1')
    return true
  } catch {
    return true
  }
}

export function createDuelController(options: DuelControllerOptions): DuelControllerApi {
  const controller = new DuelController(options)
  return controller
}

class DuelController implements DuelControllerApi {
  private readonly code: string
  private readonly transport: DuelTransport
  private readonly storage: DuelSessionStorage | undefined
  private readonly now: () => number
  private readonly listeners = new Set<() => void>()
  private readonly playerId: string
  private player: DuelPresence
  private players: DuelPresence[] = []
  private readonly playersById = new Map<string, DuelPresence>()
  private config?: DuelConfig
  private state: DuelState = 'connecting'
  private error?: string
  private round = 0
  private offset = 0
  private startAt?: number
  private localStart?: number
  private ownEvents: DuelEvent[] = []
  private opponentEvents: DuelEvent[] = []
  private eventsByPlayer: Record<string, DuelEvent[]> = {}
  private rankedPlayerIds: string[] = []
  private readonly finishReceived = new Set<string>()
  private readonly forfeitedPlayerIds = new Set<string>()
  private readonly missingSince = new Map<string, number>()
  private readonly missingTimeouts = new Map<string, ReturnType<typeof setTimeout>>()
  private opponentAnnouncedScore?: number
  private finishSent = false
  private rematchRequested = false
  private clockSyncHostId?: string
  private clockSyncedHostId?: string
  private readonly clockSamples: number[] = []
  private readonly pendingPings = new Map<string, number>()
  private pingCounter = 0
  private hostTimeout?: ReturnType<typeof setTimeout>
  private clockSyncTimeout?: ReturnType<typeof setTimeout>
  private startTimeout?: ReturnType<typeof setTimeout>
  private gameEndTimeout?: ReturnType<typeof setTimeout>
  private finishTimeout?: ReturnType<typeof setTimeout>
  private started = false
  private joined = false
  private readonly unsubscribeTransport: Array<() => void>
  private left = false
  private transportListenersRemoved = false
  private transportLeavePromise?: Promise<void>

  constructor(options: DuelControllerOptions) {
    this.code = options.code.trim().toUpperCase()
    this.player = { ...options.player, id: options.player.id, name: options.player.name.slice(0, 16) }
    this.playerId = this.player.id
    this.transport = options.transport
    this.storage = options.storage ?? getStorage()
    this.now = options.now ?? Date.now
    this.config = options.config ? { ...options.config, operations: [...options.config.operations] } : undefined
    this.playersById.set(this.playerId, this.player)
    this.eventsByPlayer[this.playerId] = []
    this.unsubscribeTransport = [
      this.transport.onMessage((message) => this.handleMessage(message)),
      this.transport.onPresence((players) => this.handlePresence(players)),
      this.transport.onError((error) => {
        if (this.isTerminal()) return
        if (this.state === 'connecting' || this.state === 'lobby') {
          this.enterTerminal('invalid', error.message)
          return
        }
        this.error = error.message
        this.emit()
      }),
    ]
  }

  async start(): Promise<void> {
    if (this.started || this.isTerminal()) return
    this.started = true
    if (!isValidDuelCode(this.code)) {
      this.enterTerminal('invalid', 'invalid-code')
      return
    }
    this.readRoundState()
    this.state = 'connecting'
    if (this.player.role === 'guest') {
      this.hostTimeout = globalThis.setTimeout(() => {
        if (this.players.some((player) => player.role === 'host') || this.isTerminal()) return
        this.enterTerminal('invalid', 'host-not-found')
      }, HOST_WAIT_MS)
    }
    try {
      await this.transport.join(this.player)
      if (this.isTerminal()) {
        await this.leaveTransport(true)
        return
      }
      this.joined = true
      const joinedState = this.snapshot().state
      if (joinedState === 'full' || joinedState === 'invalid') {
        await this.leaveTransport(true)
        return
      }
      if (this.player.role === 'host') {
        this.state = this.startAt === undefined ? 'lobby' : this.stateForStart()
        this.sendConfig()
        if (this.startAt !== undefined) this.sendStart()
      } else {
        this.send({ type: 'hello', round: this.round })
        this.requestSync()
        this.beginClockSyncIfHosted()
      }
      this.emit()
    } catch (error) {
      if (this.isTerminal()) {
        await this.leaveTransport(true).catch(() => {})
        return
      }
      this.enterTerminal('invalid', error instanceof Error ? error.message : 'connection-failed')
    }
  }

  snapshot(): DuelSnapshot {
    const opponentId = this.rankedPlayerIds.find((id) => id !== this.playerId)
      ?? this.players.find((player) => player.id !== this.playerId)?.id
    const opponent = opponentId ? this.playersById.get(opponentId) : undefined
    const ownReplay = this.config
      ? replayDuel(playerDuelConfig(this.config, this.playerId), this.eventsByPlayer[this.playerId] ?? this.ownEvents)
      : undefined
    const opponentEvents = opponent ? this.eventsByPlayer[opponent.id] ?? this.opponentEvents : this.opponentEvents
    const opponentReplay = this.config && opponent
      ? replayDuel(playerDuelConfig(this.config, opponent.id), opponentEvents)
      : undefined
    const rankedPlayers = this.rankedPlayerIds
      .map((id) => this.playersById.get(id))
      .filter((player): player is DuelPresence => player !== undefined)
    const ranking = this.config
      ? rankDuelPlayers(rankedPlayers, this.config, this.eventsByPlayer, this.forfeitedPlayerIds)
      : []
    const ownRank = ranking.find((entry) => entry.player.id === this.playerId)?.rank
    const winner = ownRank === 1
      ? ranking.filter((entry) => entry.rank === 1).length > 1 ? 'tie' : 'self'
      : ownRank === undefined ? undefined : 'opponent'
    const forfeitWin = ranking.length > 1
      && ranking[0].player.id === this.playerId
      && ranking.slice(1).every((entry) => entry.forfeit)
    const replaysByPlayer = this.config
      ? Object.fromEntries(
        rankedPlayers.map((player) => [
          player.id,
          replayDuel(playerDuelConfig(this.config!, player.id), this.eventsByPlayer[player.id] ?? []),
        ]),
      )
      : {}

    return {
      code: this.code,
      state: this.state,
      ...(this.error === undefined ? {} : { error: this.error }),
      round: this.round,
      player: { ...this.player },
      players: this.players.map((player) => ({ ...player })),
      rankedPlayerIds: [...this.rankedPlayerIds],
      eventsByPlayer: Object.fromEntries(Object.entries(this.eventsByPlayer).map(([id, events]) => [
        id,
        events.map((event) => ({ ...event })),
      ])),
      replaysByPlayer,
      ranking,
      ...(opponent ? { opponent: { ...opponent } } : {}),
      ...(this.config ? { config: { ...this.config, operations: [...this.config.operations] } } : {}),
      offset: this.offset,
      ...(this.startAt === undefined ? {} : { startAt: this.startAt }),
      ...(this.localStart === undefined ? {} : { localStart: this.localStart }),
      ownEvents: this.ownEvents.map((event) => ({ ...event })),
      opponentEvents: opponentEvents.map((event) => ({ ...event })),
      ...(ownReplay ? { ownReplay } : {}),
      ...(opponentReplay ? { opponentReplay } : {}),
      opponentScore: opponentReplay?.score ?? 0,
      ...(this.opponentAnnouncedScore === undefined
        ? {}
        : { opponentAnnouncedScore: this.opponentAnnouncedScore }),
      scoreMismatch: opponentReplay !== undefined
        && this.opponentAnnouncedScore !== undefined
        && opponentReplay.score !== this.opponentAnnouncedScore,
      opponentPresent: this.players.some((player) => player.id !== this.playerId),
      opponentLeft: this.playersById.size > this.players.length,
      forfeit: forfeitWin,
      forfeitedPlayerIds: [...this.forfeitedPlayerIds],
      ...(winner ? { winner } : {}),
      hostReady: Boolean(this.players.find((player) => player.role === 'host')?.ready),
      guestReady: Boolean(this.players.find((player) => player.role === 'guest')?.ready),
      rematchRequested: this.rematchRequested,
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  setName(name: string): void {
    if (this.isTerminal()) return
    this.player = { ...this.player, name: name.slice(0, 16) }
    this.playersById.set(this.playerId, this.player)
    this.updatePresence()
  }

  setReady(ready: boolean): void {
    if (this.state !== 'lobby') return
    this.player = { ...this.player, ready }
    this.updatePresence()
    this.send({ type: 'ready', round: this.round, ready })
  }

  startGame(): boolean {
    if (this.player.role !== 'host' || this.state !== 'lobby' || !this.config) return false
    if (this.players.length < 2 || this.players.some((player) => !player.ready)) return false
    this.rankedPlayerIds = this.players.map((player) => player.id)
    for (const player of this.players) this.playersById.set(player.id, { ...player })
    this.saveRoster()
    this.startAt = this.now() + 4000
    this.localStart = this.startAt
    this.saveStartAt()
    this.state = 'countdown'
    this.scheduleStart()
    this.sendStart()
    this.emit()
    return true
  }

  recordEvent(event: DuelEvent): boolean {
    if (this.state !== 'playing' || !this.config || !this.rankedPlayerIds.includes(this.playerId)) return false
    const result = replayDuel(playerDuelConfig(this.config, this.playerId), [...this.ownEvents, event])
    if (!result.valid) return false
    this.ownEvents.push({ ...event })
    this.eventsByPlayer[this.playerId] = this.ownEvents
    this.saveOwnEvents()
    this.send({ type: 'event', round: this.round, event })
    if (event.kind === 'skip') this.scheduleGameEnd()
    this.emit()
    return true
  }

  finish(): void {
    if (this.isTerminal() || this.finishSent || !this.config) return
    this.finishSent = true
    this.clearTimeout('gameEndTimeout')
    this.clearTimeout('clockSyncTimeout')
    const presentIds = new Set(this.players.map((player) => player.id))
    const rankedPresentIds = this.rankedPlayerIds.filter((id) => presentIds.has(id))
    if (rankedPresentIds.length === 1) {
      for (const id of this.rankedPlayerIds) if (!presentIds.has(id)) this.forfeitedPlayerIds.add(id)
    } else {
      for (const id of this.rankedPlayerIds) {
        const missingAt = this.missingSince.get(id)
        if (!presentIds.has(id) && missingAt !== undefined && this.now() - missingAt >= ABSENCE_FORFEIT_MS) {
          this.forfeitedPlayerIds.add(id)
        }
      }
    }
    this.finishReceived.add(this.playerId)
    const score = replayDuel(playerDuelConfig(this.config, this.playerId), this.ownEvents).score
    this.send({ type: 'finish', round: this.round, score })
    this.state = 'waiting-finish'
    if (this.allPresentPlayersFinished()) {
      this.showResults()
    } else {
      const showResultsAt = this.roundEndAt() + FINISH_WAIT_MS
      this.finishTimeout = globalThis.setTimeout(
        () => this.showResults(),
        Math.max(0, showResultsAt - this.now()),
      )
      this.emit()
    }
  }

  requestRematch(): void {
    if (this.player.role !== 'host' || this.state !== 'results' || this.rematchRequested) return
    this.rematchRequested = true
    const seed = newDuelSeed()
    this.send({
      type: 'rematch',
      round: this.round,
      seed,
    })
    this.applyRematch(seed)
    this.emit()
  }

  async leave(): Promise<void> {
    if (!this.left) {
      this.left = true
      this.disposeTimers()
      this.pendingPings.clear()
      this.unsubscribeTransportListeners()
    }
    await this.leaveTransport()
  }

  private enterTerminal(state: 'full' | 'invalid', error: string): void {
    if (this.isTerminal()) return
    this.state = state
    this.error = error
    this.disposeTimers()
    this.pendingPings.clear()
    this.clockSyncHostId = undefined
    this.unsubscribeTransportListeners()
    void this.leaveTransport(true).catch(() => {})
    this.emit()
  }

  private isTerminal(): boolean {
    return this.left || this.state === 'full' || this.state === 'invalid'
  }

  private unsubscribeTransportListeners(): void {
    if (this.transportListenersRemoved) return
    this.transportListenersRemoved = true
    this.unsubscribeTransport.forEach((unsubscribe) => unsubscribe())
  }

  private leaveTransport(force = false): Promise<void> {
    if (this.transportLeavePromise) return this.transportLeavePromise
    if (!this.joined && !force) return Promise.resolve()
    this.joined = false
    this.transportLeavePromise = Promise.resolve().then(() => this.transport.leave())
    return this.transportLeavePromise
  }

  private updatePresence(): void {
    this.transport.updatePresence(this.player)
    this.players = this.players.map((player) => player.id === this.playerId ? { ...this.player } : player)
    this.playersById.set(this.playerId, this.player)
    this.emit()
  }

  private handlePresence(players: DuelPresence[]): void {
    if (this.isTerminal()) return
    const playersById = new Map<string, DuelPresence>()
    for (const player of players) {
      if (!isDuelPresence(player)) continue
      const existing = playersById.get(player.id)
      if (!existing || player.joinedAt >= existing.joinedAt) playersById.set(player.id, player)
    }
    const sorted = [...playersById.values()]
      .sort((a, b) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id))
    if (sorted.length > 6) {
      const accepted = sorted.slice(0, 6)
      if (!accepted.some((player) => player.id === this.playerId)) {
        this.players = accepted
        this.enterTerminal('full', 'room-full')
        return
      }
    }
    const accepted = sorted.slice(0, 6)
    const usedSlots = new Set<number>()
    this.players = accepted.map((player) => {
      const candidate = player.slot ?? this.playersById.get(player.id)?.slot
      let slot = candidate !== undefined
        && Number.isInteger(candidate)
        && candidate >= 0
        && candidate < 6
        && !usedSlots.has(candidate)
        ? candidate
        : 0
      while (usedSlots.has(slot)) slot += 1
      usedSlots.add(slot)
      return { ...player, slot }
    })
    const own = this.players.find((player) => player.id === this.playerId)
    if (own && own.slot !== this.player.slot) {
      this.player = { ...this.player, slot: own.slot }
      this.transport.updatePresence(this.player)
    }
    for (const player of this.players) this.playersById.set(player.id, { ...player })

    const hostId = this.authoritativeHost()?.id
    if (this.player.role === 'guest' && this.clockSyncHostId !== undefined
      && this.clockSyncHostId !== hostId) {
      this.clearTimeout('clockSyncTimeout')
      this.clockSyncHostId = undefined
      this.clockSamples.length = 0
      this.pendingPings.clear()
    }
    const hasHost = hostId !== undefined
    if (hasHost) {
      this.clearTimeout('hostTimeout')
      if (this.player.role === 'guest') this.beginClockSyncIfHosted()
    }
    if (this.player.role === 'guest' && !hasHost && this.hostTimeout === undefined
      && this.state === 'connecting') {
      this.hostTimeout = globalThis.setTimeout(() => {
        if (this.players.some((player) => player.role === 'host') || this.isTerminal()) return
        this.enterTerminal('invalid', 'host-not-found')
      }, HOST_WAIT_MS)
    }

    const presentIds = new Set(this.players.map((player) => player.id))
    for (const playerId of this.rankedPlayerIds) {
      if (presentIds.has(playerId)) {
        const wasMissing = this.missingSince.has(playerId)
        this.missingSince.delete(playerId)
        const timeout = this.missingTimeouts.get(playerId)
        if (timeout !== undefined) globalThis.clearTimeout(timeout)
        this.missingTimeouts.delete(playerId)
        if (this.localStart !== undefined && this.now() < this.roundEndAt()) {
          this.forfeitedPlayerIds.delete(playerId)
        }
        if (wasMissing && playerId !== this.playerId) this.requestSync()
      } else if (!this.missingSince.has(playerId)
        && (this.state === 'playing' || this.state === 'countdown' || this.state === 'waiting-finish')) {
        this.missingSince.set(playerId, this.now())
        const timeout = globalThis.setTimeout(() => {
          const missingAt = this.missingSince.get(playerId)
          if (missingAt !== undefined && !this.players.some((player) => player.id === playerId)
            && this.localStart !== undefined && this.now() < this.roundEndAt()) {
            this.forfeitedPlayerIds.add(playerId)
            this.send({ type: 'forfeit', round: this.round, missingPlayerId: playerId })
            this.emit()
          }
        }, ABSENCE_FORFEIT_MS)
        this.missingTimeouts.set(playerId, timeout)
      }
    }

    if (this.player.role === 'host') {
      this.sendConfig()
      if (this.startAt !== undefined && this.state !== 'lobby') this.sendStart()
    }
    this.emit()
  }

  private handleMessage(message: DuelMessage): void {
    if (!isDuelMessage(message)) return
    if (this.isTerminal()) return
    const sender = this.players.find((player) => player.id === message.playerId)
    const hostOnlyMessage = message.type === 'config'
      || message.type === 'start'
      || message.type === 'rematch'
      || message.type === 'pong'
    if (hostOnlyMessage && !this.isAuthoritativeHost(message.playerId)) return
    if (message.type === 'rematch' && message.round === this.round && sender?.role === 'host') {
      this.applyRematch(message.seed)
      return
    }
    if (message.type === 'config' && message.round > this.round
      && this.player.role === 'guest' && sender?.role === 'host') {
      this.advanceToRound(message.round)
    }
    if (message.round !== this.round) return

    switch (message.type) {
      case 'hello':
        if (this.player.role === 'host' && sender?.role === 'guest') this.sendConfig()
        if (this.startAt !== undefined && this.player.role === 'host') this.sendStart()
        break
      case 'config':
        if (this.player.role !== 'guest' || sender?.role !== 'host') break
        this.config = {
          operations: [...message.operations],
          duration: message.duration,
          seed: message.seed,
          questionMode: message.questionMode ?? 'same',
        }
        this.ownEvents = validRestoredEvents(
          this.config,
          this.playerId,
          this.eventsByPlayer[this.playerId] ?? this.ownEvents,
        )
        this.eventsByPlayer[this.playerId] = this.ownEvents
        this.saveRoundMetadata()
        this.saveOwnEvents()
        this.error = undefined
        if (this.state !== 'in-progress' && this.state !== 'results') {
          this.state = this.startAt === undefined ? 'lobby' : this.stateForStart()
        }
        this.clearTimeout('hostTimeout')
        this.beginClockSyncIfHosted()
        this.restoreStartAt()
        if (this.state === 'playing') this.scheduleGameEnd()
        this.requestSync()
        break
      case 'ready':
        break
      case 'ping':
        if (this.player.role === 'host' && sender?.role === 'guest') {
          this.send({
            type: 'pong',
            round: this.round,
            id: message.id,
            t0: message.t0,
            hostNow: this.now(),
          })
        }
        break
      case 'pong':
        if (sender?.role !== 'host') break
        this.recordClockSample(message)
        break
      case 'start':
        if (sender?.role !== 'host') break
        this.startAt = message.startAt
        this.rankedPlayerIds = [...message.playerIds]
        this.saveStartAt()
        if (this.rankedPlayerIds.includes(this.playerId)) this.scheduleStart()
        else this.state = 'in-progress'
        this.requestSync()
        break
      case 'event':
        if (!sender || !this.rankedPlayerIds.includes(message.playerId) || message.playerId === this.playerId) break
        this.eventsByPlayer[message.playerId] = mergeEvents(
          this.eventsByPlayer[message.playerId] ?? [],
          [message.event],
        )
        this.opponentEvents = this.eventsByPlayer[message.playerId]
        this.emit()
        break
      case 'finish':
        if (!this.rankedPlayerIds.includes(message.playerId)) break
        this.finishReceived.add(message.playerId)
        this.opponentAnnouncedScore = message.score
        if (this.finishSent && this.allPresentPlayersFinished()) this.showResults()
        else this.emit()
        break
      case 'forfeit':
        if (this.rankedPlayerIds.includes(message.missingPlayerId)) {
          const isBackBeforeEnd = this.players.some((player) => player.id === message.missingPlayerId)
            && this.localStart !== undefined
            && this.now() < this.roundEndAt()
          if (isBackBeforeEnd) this.forfeitedPlayerIds.delete(message.missingPlayerId)
          else this.forfeitedPlayerIds.add(message.missingPlayerId)
        }
        break
      case 'sync-request':
        if (sender && this.rankedPlayerIds.includes(message.playerId)) {
          const events = message.eventsByPlayer[message.playerId]
          if (events) {
            this.eventsByPlayer[message.playerId] = mergeEvents(
              this.eventsByPlayer[message.playerId] ?? [],
              events,
            )
          }
        }
        this.ownEvents = this.eventsByPlayer[this.playerId] ?? this.ownEvents
        this.send({
          type: 'sync',
          round: this.round,
          eventsByPlayer: this.eventsByPlayer,
        })
        break
      case 'sync':
        if (sender && this.rankedPlayerIds.includes(message.playerId)) {
          const events = message.eventsByPlayer[message.playerId]
          if (events) {
            this.eventsByPlayer[message.playerId] = mergeEvents(
              this.eventsByPlayer[message.playerId] ?? [],
              events,
            )
          }
        }
        this.ownEvents = this.eventsByPlayer[this.playerId] ?? this.ownEvents
        this.opponentEvents = this.eventsByPlayer[
          this.players.find((player) => player.id !== this.playerId)?.id ?? ''
        ] ?? []
        this.emit()
        break
      case 'rematch-ready':
        break
      default:
        break
    }
    this.emit()
  }

  private beginClockSyncIfHosted(): void {
    if (this.isTerminal()) return
    const host = this.authoritativeHost()
    if (this.player.role !== 'guest'
      || !host
      || this.clockSyncedHostId === host.id
      || this.clockSyncHostId === host.id) return
    this.clockSyncHostId = host.id
    this.clockSamples.length = 0
    this.pendingPings.clear()
    for (let index = 0; index < 5; index += 1) this.sendClockPing()
    this.scheduleClockSyncRetry(host.id)
  }

  private sendClockPing(): void {
    if (this.isTerminal()) return
    this.pingCounter += 1
    const id = `${this.playerId}-${this.pingCounter}`
    const t0 = this.now()
    this.pendingPings.set(id, t0)
    this.send({ type: 'ping', round: this.round, id, t0 })
  }

  private scheduleClockSyncRetry(hostId: string): void {
    this.clearTimeout('clockSyncTimeout')
    this.clockSyncTimeout = globalThis.setTimeout(() => {
      this.clockSyncTimeout = undefined
      if (this.isTerminal()
        || this.clockSyncHostId !== hostId
        || this.clockSyncedHostId === hostId) return
      const now = this.now()
      for (const [id, t0] of this.pendingPings) {
        if (now - t0 > CLOCK_SYNC_PENDING_MS) this.pendingPings.delete(id)
      }
      this.sendClockPing()
      this.scheduleClockSyncRetry(hostId)
    }, CLOCK_SYNC_RETRY_MS)
  }

  private recordClockSample(message: Extract<DuelMessage, { type: 'pong' }>): void {
    const hostId = this.clockSyncHostId
    if (!hostId || message.playerId !== hostId) return
    const t0 = this.pendingPings.get(message.id)
    if (t0 === undefined || t0 !== message.t0) return
    this.pendingPings.delete(message.id)
    const localNow = this.now()
    const rtt = Math.max(0, localNow - t0)
    this.clockSamples.push(message.hostNow + rtt / 2 - localNow)
    const ordered = [...this.clockSamples].sort((a, b) => a - b)
    this.offset = ordered[Math.floor(ordered.length / 2)]
    if (this.clockSamples.length < 5) {
      if (this.state === 'countdown') this.scheduleStart()
      this.emit()
      return
    }
    this.clockSyncedHostId = hostId
    this.clockSyncHostId = undefined
    this.clearTimeout('clockSyncTimeout')
    this.scheduleStart()
    this.emit()
  }

  private sendConfig(): void {
    if (this.player.role !== 'host' || !this.config) return
    this.send({
      type: 'config',
      round: this.round,
      operations: [...this.config.operations],
      duration: this.config.duration,
      seed: this.config.seed,
      questionMode: this.config.questionMode ?? 'same',
    })
  }

  private isAuthoritativeHost(playerId: string): boolean {
    return this.authoritativeHost()?.id === playerId
  }

  private authoritativeHost(): DuelPresence | undefined {
    const host = this.players
      .filter((player) => player.role === 'host')
      .sort((a, b) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id))[0]
    return host
  }

  private sendStart(): void {
    if (this.player.role !== 'host'
      || this.startAt === undefined
      || !['countdown', 'playing', 'waiting-finish'].includes(this.state)) return
    this.send({
      type: 'start',
      round: this.round,
      startAt: this.startAt,
      playerIds: [...this.rankedPlayerIds],
    })
  }

  private requestSync(): void {
    if (!this.joined) return
    this.send({
      type: 'sync-request',
      round: this.round,
      eventsByPlayer: this.eventsByPlayer,
    })
  }

  private scheduleStart(): void {
    if (this.isTerminal()
      || this.state === 'results'
      || this.state === 'waiting-finish'
      || this.state === 'playing'
      || this.startAt === undefined
      || !this.rankedPlayerIds.includes(this.playerId)) return
    this.clearTimeout('startTimeout')
    this.localStart = this.startAt - this.offset
    const delay = this.localStart - this.now()
    if (delay <= 0) {
      this.state = 'playing'
      this.scheduleGameEnd()
      return
    }
    this.state = 'countdown'
    this.startTimeout = globalThis.setTimeout(() => {
      if (this.isTerminal()) return
      this.state = 'playing'
      this.scheduleGameEnd()
      this.emit()
    }, delay)
  }

  private scheduleGameEnd(): void {
    if (this.isTerminal() || this.localStart === undefined || !this.config) return
    this.clearTimeout('gameEndTimeout')
    const skipped = this.ownEvents.filter((event) => event.kind === 'skip').length
    const deadline = this.localStart + this.config.duration * 1000 - skipped * 3000
    this.gameEndTimeout = globalThis.setTimeout(() => {
      if (!this.isTerminal()) this.finish()
    }, Math.max(0, deadline - this.now()))
  }

  private stateForStart(): DuelState {
    if (this.startAt === undefined) return 'lobby'
    if (!this.rankedPlayerIds.includes(this.playerId)) return 'in-progress'
    return this.startAt - this.offset <= this.now() ? 'playing' : 'countdown'
  }

  private showResults(): void {
    if (this.isTerminal()) return
    this.clearTimeout('finishTimeout')
    this.clearTimeout('gameEndTimeout')
    const presentIds = new Set(this.players.map((player) => player.id))
    const rankedPresentIds = this.rankedPlayerIds.filter((id) => presentIds.has(id))
    if (rankedPresentIds.length === 1) {
      for (const id of this.rankedPlayerIds) if (!presentIds.has(id)) this.forfeitedPlayerIds.add(id)
    }
    this.state = 'results'
    this.emit()
  }

  private applyRematch(seed: number): void {
    this.round += 1
    if (this.config) this.config = { ...this.config, seed }
    this.saveRoundMetadata()
    this.player = { ...this.player, ready: false }
    this.players = this.players.map((player) => player.id === this.playerId ? { ...this.player } : { ...player, ready: false })
    this.ownEvents = []
    this.opponentEvents = []
    this.eventsByPlayer = { [this.playerId]: [] }
    this.rankedPlayerIds = []
    this.opponentAnnouncedScore = undefined
    this.finishSent = false
    this.finishReceived.clear()
    this.rematchRequested = false
    this.forfeitedPlayerIds.clear()
    this.missingSince.clear()
    for (const timeout of this.missingTimeouts.values()) globalThis.clearTimeout(timeout)
    this.missingTimeouts.clear()
    this.offset = 0
    this.startAt = undefined
    this.localStart = undefined
    this.clockSyncHostId = undefined
    this.clockSyncedHostId = undefined
    this.clockSamples.length = 0
    this.pendingPings.clear()
    this.state = 'lobby'
    for (const player of this.players) {
      const readyPlayer = { ...player, ready: false }
      this.playersById.set(player.id, readyPlayer)
    }
    this.clearScheduledTimers()
    this.saveOwnEvents()
    this.removeStartAt()
    this.transport.updatePresence(this.player)
    if (this.player.role === 'host') this.sendConfig()
    else this.beginClockSyncIfHosted()
    this.emit()
  }

  private readRoundState(preferredRound?: number): void {
    let storedRound = Number.NaN
    try {
      storedRound = Number(this.storage?.getItem(`abysse-duel:${this.code}:round`))
    } catch {
      this.error = 'session-storage-unavailable'
    }
    if (preferredRound !== undefined) this.round = preferredRound
    else if (Number.isInteger(storedRound) && storedRound >= 0) this.round = storedRound
    const prefix = `abysse-duel:${this.code}:${this.round}`
    const storedEvents = readEvents(this.storage, prefix)
    this.ownEvents = this.config
      ? validRestoredEvents(this.config, this.playerId, storedEvents)
      : storedEvents
    this.eventsByPlayer[this.playerId] = this.ownEvents
    try {
      const storedPlayers = JSON.parse(this.storage?.getItem(`${prefix}:players`) ?? '[]') as unknown
      if (Array.isArray(storedPlayers) && storedPlayers.every((id) => typeof id === 'string')) {
        this.rankedPlayerIds = storedPlayers
      }
    } catch {
      this.rankedPlayerIds = []
    }
    let storedStart: string | null | undefined
    try {
      storedStart = this.storage?.getItem(`${prefix}:startAt`)
    } catch {
      this.error = 'session-storage-unavailable'
    }
    const startAt = storedStart === null || storedStart === undefined ? Number.NaN : Number(storedStart)
    if (Number.isFinite(startAt)) this.startAt = startAt
    if (this.player.role === 'host' && this.startAt !== undefined) this.scheduleStart()
  }

  private advanceToRound(round: number): void {
    this.clearScheduledTimers()
    this.round = round
    this.ownEvents = []
    this.opponentEvents = []
    this.eventsByPlayer = { [this.playerId]: [] }
    this.rankedPlayerIds = []
    this.finishReceived.clear()
    this.forfeitedPlayerIds.clear()
    this.missingSince.clear()
    for (const timeout of this.missingTimeouts.values()) globalThis.clearTimeout(timeout)
    this.missingTimeouts.clear()
    this.opponentAnnouncedScore = undefined
    this.finishSent = false
    this.startAt = undefined
    this.localStart = undefined
    this.offset = 0
    this.clockSyncHostId = undefined
    this.clockSyncedHostId = undefined
    this.clockSamples.length = 0
    this.pendingPings.clear()
    this.state = 'lobby'
    this.readRoundState(round)
  }

  private restoreStartAt(): void {
    if (this.startAt !== undefined) {
      this.scheduleStart()
      return
    }
    let storedStart: string | null | undefined
    try {
      storedStart = this.storage?.getItem(`abysse-duel:${this.code}:${this.round}:startAt`)
    } catch {
      this.error = 'session-storage-unavailable'
    }
    const startAt = storedStart === null || storedStart === undefined ? Number.NaN : Number(storedStart)
    if (!Number.isFinite(startAt)) return
    this.startAt = startAt
    this.scheduleStart()
  }

  private saveOwnEvents(): void {
    try {
      this.eventsByPlayer[this.playerId] = this.ownEvents
      this.storage?.setItem(
        `abysse-duel:${this.code}:${this.round}`,
        JSON.stringify(this.ownEvents),
      )
    } catch {
      this.error = 'session-storage-unavailable'
    }
  }

  private saveStartAt(): void {
    try {
      if (this.startAt !== undefined) {
        this.storage?.setItem(
          `abysse-duel:${this.code}:${this.round}:startAt`,
          String(this.startAt),
        )
      }
    } catch {
      this.error = 'session-storage-unavailable'
    }
  }

  private saveRoster(): void {
    try {
      this.storage?.setItem(
        `abysse-duel:${this.code}:${this.round}:players`,
        JSON.stringify(this.rankedPlayerIds),
      )
    } catch {
      this.error = 'session-storage-unavailable'
    }
  }

  private saveRoundMetadata(): void {
    try {
      this.storage?.setItem(`abysse-duel:${this.code}:round`, String(this.round))
      if (this.config) {
        this.storage?.setItem(`abysse-duel:${this.code}:config`, JSON.stringify(this.config))
      }
    } catch {
      this.error = 'session-storage-unavailable'
    }
  }

  private removeStartAt(): void {
    try {
      this.storage?.removeItem?.(`abysse-duel:${this.code}:${this.round - 1}:startAt`)
      this.storage?.removeItem?.(`abysse-duel:${this.code}:${this.round - 1}:players`)
    } catch {
      this.error = 'session-storage-unavailable'
    }
  }

  private clearTimeout(key:
    | 'hostTimeout'
    | 'clockSyncTimeout'
    | 'startTimeout'
    | 'gameEndTimeout'
    | 'finishTimeout') {
    const timer = this[key]
    if (timer !== undefined) {
      globalThis.clearTimeout(timer)
      this[key] = undefined
    }
  }

  private clearScheduledTimers(): void {
    this.clearTimeout('hostTimeout')
    this.clearTimeout('clockSyncTimeout')
    this.clearTimeout('startTimeout')
    this.clearTimeout('gameEndTimeout')
    this.clearTimeout('finishTimeout')
  }

  private disposeTimers(): void {
    this.clearScheduledTimers()
    for (const timeout of this.missingTimeouts.values()) globalThis.clearTimeout(timeout)
    this.missingTimeouts.clear()
  }

  private roundEndAt(): number {
    return (this.localStart ?? this.now()) + (this.config?.duration ?? 0) * 1000
  }

  private allPresentPlayersFinished(): boolean {
    const present = new Set(this.players.map((player) => player.id))
    return this.rankedPlayerIds
      .filter((id) => present.has(id))
      .every((id) => this.finishReceived.has(id))
  }

  private emit(): void {
    for (const listener of this.listeners) listener()
  }

  private send(message: { type: string; round: number; [key: string]: unknown }): void {
    if (this.isTerminal()) return
    this.transport.send({ ...message, playerId: this.playerId } as DuelMessage)
  }
}
