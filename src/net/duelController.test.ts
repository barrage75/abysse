import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDuelQuestions, playerDuelConfig, type DuelConfig } from '../game/duel'
import { createMemoryBus, type MemoryLatency } from './memoryBus'
import {
  claimDuelResultRecording,
  createDuelController,
  isValidDuelCode,
  type DuelControllerApi,
  type DuelSessionStorage,
} from './duelController'
import {
  isDuelMessage,
  type DuelMessage,
  type DuelPresence,
  type DuelTransport,
} from './duelTransport'

class TestStorage implements DuelSessionStorage {
  private readonly values = new Map<string, string>()

  getItem(key: string): string | null {
    return this.values.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value)
  }

  removeItem(key: string): void {
    this.values.delete(key)
  }
}

const config: DuelConfig = { operations: ['+'], duration: 30, seed: 1234 }

function player(id: string, role: DuelPresence['role'], joinedAt = Date.now()): DuelPresence {
  return { id, name: id, role, ready: false, joinedAt }
}

async function flush(ms = 0): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms)
  await Promise.resolve()
}

async function joinPair(latency?: MemoryLatency, hostConfig: DuelConfig = config) {
  const bus = createMemoryBus({ latency })
  const host = createDuelController({
    code: 'AB23',
    player: player('host', 'host'),
    transport: bus.transport('host'),
    config: hostConfig,
    storage: new TestStorage(),
  })
  const guest = createDuelController({
    code: 'AB23',
    player: player('guest', 'guest'),
    transport: bus.transport('guest'),
    storage: new TestStorage(),
  })
  await Promise.all([host.start(), guest.start()])
  await flush(50)
  return { bus, host, guest }
}

async function startPair(host: DuelControllerApi, guest: DuelControllerApi): Promise<void> {
  host.setReady(true)
  guest.setReady(true)
  await flush(50)
  expect(host.startGame()).toBe(true)
  await flush(4010)
}

afterEach(() => {
  vi.useRealTimers()
})

describe('Duel result recording', () => {
  it('claims the result only once per room and round in session storage', () => {
    const storage = new TestStorage()

    expect(claimDuelResultRecording('AB23', 0, storage)).toBe(true)
    expect(claimDuelResultRecording('AB23', 0, storage)).toBe(false)
    expect(claimDuelResultRecording('AB23', 1, storage)).toBe(true)
    expect(claimDuelResultRecording('CD45', 0, storage)).toBe(true)
  })
})

describe('Duel room setup and clock synchronization', () => {
  it('validates room codes and rejects an invalid code before joining', async () => {
    vi.useFakeTimers()
    expect(isValidDuelCode('AB23')).toBe(true)
    expect(isValidDuelCode('0OIL')).toBe(false)
    const bus = createMemoryBus()
    const controller = createDuelController({
      code: '0OIL',
      player: player('guest', 'guest'),
      transport: bus.transport('guest'),
    })

    await controller.start()

    expect(controller.snapshot()).toMatchObject({ state: 'invalid', error: 'invalid-code' })
  })

  it('shares the host config with a late guest through hello/config', async () => {
    vi.useFakeTimers()
    const bus = createMemoryBus()
    const hostConfig: DuelConfig = { ...config, seed: 77, operations: ['×', '÷'] }
    const host = createDuelController({
      code: 'AB23',
      player: player('host', 'host'),
      transport: bus.transport('host'),
      config: hostConfig,
    })
    await host.start()
    const guest = createDuelController({
      code: 'AB23',
      player: player('guest', 'guest'),
      transport: bus.transport('guest'),
    })

    await guest.start()
    await flush(0)

    expect(guest.snapshot().config).toEqual({ ...hostConfig, questionMode: 'same' })
  })

  it('restores the question mode from the stored host configuration', async () => {
    vi.useFakeTimers()
    const storage = new TestStorage()
    const storedConfig: DuelConfig = { ...config, questionMode: 'different' }
    storage.setItem('abysse-duel:AB23:config', JSON.stringify(storedConfig))
    const restoredConfig = JSON.parse(storage.getItem('abysse-duel:AB23:config')!) as DuelConfig
    const host = createDuelController({
      code: 'AB23',
      player: player('host', 'host'),
      transport: createMemoryBus().transport('host'),
      config: restoredConfig,
      storage,
    })

    await host.start()

    expect(host.snapshot().config?.questionMode).toBe('different')
  })

  it('leaves a delayed join as soon as it resolves after the controller was left', async () => {
    vi.useFakeTimers()
    const bus = createMemoryBus()
    const host = createDuelController({
      code: 'AB23',
      player: player('host', 'host'),
      transport: bus.transport('host'),
      config,
    })
    await host.start()

    const base = bus.transport('guest')
    let releaseJoin = () => {}
    const pendingJoin = new Promise<void>((resolve) => {
      releaseJoin = resolve
    })
    const leave = vi.fn(() => base.leave())
    const updatePresence = vi.fn((presence: DuelPresence) => base.updatePresence(presence))
    const delayed: ReturnType<typeof bus.transport> = {
      join: async (presence) => {
        await pendingJoin
        await base.join(presence)
      },
      send: (message) => base.send(message),
      onMessage: (callback) => base.onMessage(callback),
      onPresence: (callback) => base.onPresence(callback),
      onError: (callback) => base.onError(callback),
      updatePresence,
      leave,
    }
    const guest = createDuelController({
      code: 'AB23',
      player: player('guest', 'guest'),
      transport: delayed,
    })
    const started = guest.start()
    await Promise.resolve()
    await guest.leave()
    releaseJoin()
    await started
    await flush(0)

    expect(leave).toHaveBeenCalledOnce()
    expect(updatePresence).not.toHaveBeenCalled()
    expect(host.snapshot().players.some(({ id }) => id === 'guest')).toBe(false)
  })

  it('releases the transport when joining fails', async () => {
    vi.useFakeTimers()
    const base = createMemoryBus().transport('host')
    const leave = vi.fn(() => base.leave())
    const transport = {
      ...base,
      join: async () => {
        throw new Error('connection failed')
      },
      leave,
    }
    const controller = createDuelController({
      code: 'AB23',
      player: player('host', 'host'),
      transport,
      config,
    })

    await controller.start()

    expect(controller.snapshot()).toMatchObject({ state: 'invalid', error: 'connection failed' })
    expect(leave).toHaveBeenCalledOnce()
  })

  it('marks the seventh player full and leaves the room', async () => {
    vi.useFakeTimers()
    const bus = createMemoryBus()
    const controllers = Array.from({ length: 7 }, (_, index) => {
      const id = `player-${index}`
      return createDuelController({
        code: 'AB23',
        player: player(id, index === 0 ? 'host' : 'guest', index + 1),
        transport: bus.transport(id),
        ...(index === 0 ? { config } : {}),
      })
    })
    await Promise.all(controllers.slice(0, 6).map((controller) => controller.start()))
    await flush(0)
    const seventh = controllers[6]
    await seventh.start()
    await flush(0)

    expect(seventh.snapshot()).toMatchObject({ state: 'full', error: 'room-full' })
    expect(controllers[0].snapshot().players.map(({ id }) => id)).toEqual([
      'player-0', 'player-1', 'player-2', 'player-3', 'player-4', 'player-5',
    ])
    expect(controllers[0].snapshot().players.map(({ slot }) => slot)).toEqual([0, 1, 2, 3, 4, 5])
  })

  it('stops sending after the seventh player is rejected and leaves once', async () => {
    vi.useFakeTimers()
    const bus = createMemoryBus()
    const controllers = Array.from({ length: 6 }, (_, index) => {
      const id = `player-${index}`
      return createDuelController({
        code: 'AB23',
        player: player(id, index === 0 ? 'host' : 'guest', index + 1),
        transport: bus.transport(id),
        ...(index === 0 ? { config } : {}),
      })
    })
    const baseTransport = bus.transport('player-6')
    const sent: DuelMessage[] = []
    const leave = vi.fn(async () => baseTransport.leave())
    let notifyPresence: ((players: DuelPresence[]) => void) | undefined
    const transport: DuelTransport = {
      join: (presence) => baseTransport.join(presence),
      send: (message) => {
        sent.push(message)
        baseTransport.send(message)
      },
      onMessage: (listener) => baseTransport.onMessage(listener),
      onPresence: (listener) => {
        notifyPresence = listener
        return baseTransport.onPresence(listener)
      },
      onError: (listener) => baseTransport.onError(listener),
      updatePresence: (presence) => baseTransport.updatePresence(presence),
      leave,
    }
    const seventh = createDuelController({
      code: 'AB23',
      player: player('player-6', 'guest', 7),
      transport,
    })

    try {
      await Promise.all(controllers.map((controller) => controller.start()))
      await flush(0)
      await seventh.start()
      await flush(0)

      expect(seventh.snapshot()).toMatchObject({ state: 'full', error: 'room-full' })
      expect(leave).toHaveBeenCalledOnce()
      const sendsAtRejection = sent.length

      notifyPresence?.(controllers[0].snapshot().players)
      await flush(10_000)

      expect(sent).toHaveLength(sendsAtRejection)
      expect(leave).toHaveBeenCalledOnce()
    } finally {
      await Promise.all([...controllers, seventh].map((controller) => controller.leave()))
    }
  })

  it('deduplicates presence metas before building player and ranking lists', async () => {
    vi.useFakeTimers()
    const bus = createMemoryBus()
    const baseHostTransport = bus.transport('host')
    const duplicatePresenceTransport: ReturnType<typeof bus.transport> = {
      join: (presence) => baseHostTransport.join(presence),
      send: (message) => baseHostTransport.send(message),
      onMessage: (callback) => baseHostTransport.onMessage(callback),
      onPresence: (callback) => baseHostTransport.onPresence((players) => {
        const guest = players.find(({ id }) => id === 'guest')
        callback(guest
          ? [...players, { ...guest, name: 'Latest guest meta', joinedAt: guest.joinedAt + 1 }]
          : players)
      }),
      onError: (callback) => baseHostTransport.onError(callback),
      updatePresence: (presence) => baseHostTransport.updatePresence(presence),
      leave: () => baseHostTransport.leave(),
    }
    const host = createDuelController({
      code: 'AB23',
      player: player('host', 'host', 1),
      transport: duplicatePresenceTransport,
      config,
    })
    const guest = createDuelController({
      code: 'AB23',
      player: player('guest', 'guest', 2),
      transport: bus.transport('guest'),
    })
    await Promise.all([host.start(), guest.start()])
    await flush(50)

    expect(host.snapshot().players.map(({ id }) => id)).toEqual(['host', 'guest'])
    expect(host.snapshot().players.find(({ id }) => id === 'guest')?.name).toBe('Latest guest meta')

    host.setReady(true)
    guest.setReady(true)
    await flush(50)
    expect(host.startGame()).toBe(true)
    await flush()

    for (const controller of [host, guest]) {
      const snapshot = controller.snapshot()
      const playerIds = snapshot.players.map(({ id }) => id)
      const rankingIds = snapshot.ranking.map(({ player: ranked }) => ranked.id)
      expect(new Set(playerIds).size).toBe(playerIds.length)
      expect(new Set(snapshot.rankedPlayerIds).size).toBe(snapshot.rankedPlayerIds.length)
      expect(new Set(rankingIds).size).toBe(rankingIds.length)
      expect(rankingIds).toHaveLength(2)
    }
  })

  it('puts a mid-round joiner into the next lobby without adding them to the current roster', async () => {
    vi.useFakeTimers()
    const { bus, host, guest } = await joinPair()
    await startPair(host, guest)
    const late = createDuelController({
      code: 'AB23',
      player: player('late', 'guest'),
      transport: bus.transport('late'),
    })

    await late.start()
    await flush(0)

    expect(late.snapshot().state).toBe('in-progress')
    expect(late.snapshot().rankedPlayerIds).toEqual(['guest', 'host'])
  })

  it('keeps completed players on results when a new player joins', async () => {
    vi.useFakeTimers()
    const { bus, host, guest } = await joinPair()
    await startPair(host, guest)
    await flush(35000)
    expect(host.snapshot().state).toBe('results')
    expect(guest.snapshot().state).toBe('results')

    const late = createDuelController({
      code: 'AB23',
      player: player('late', 'guest'),
      transport: bus.transport('late'),
    })
    await late.start()
    await flush(0)

    expect(host.snapshot().state).toBe('results')
    expect(guest.snapshot().state).toBe('results')
    expect(late.snapshot()).toMatchObject({ state: 'lobby', rankedPlayerIds: [] })
  })

  it('advances a new guest to the current round after a rematch', async () => {
    vi.useFakeTimers()
    const { bus, host, guest } = await joinPair()
    await startPair(host, guest)
    await flush(30000)
    expect(host.snapshot().state).toBe('results')

    host.requestRematch()
    await flush(0)
    expect(host.snapshot().round).toBe(1)
    expect(guest.snapshot().round).toBe(1)

    const late = createDuelController({
      code: 'AB23',
      player: player('late', 'guest'),
      transport: bus.transport('late'),
      storage: new TestStorage(),
    })
    await late.start()
    await flush(50)

    expect(late.snapshot()).toMatchObject({
      state: 'lobby',
      round: 1,
      config: { ...config, seed: host.snapshot().config?.seed },
    })
  })

  it('synchronizes host and guest start instants within 50 ms under asymmetric latency', async () => {
    vi.useFakeTimers()
    const { host, guest } = await joinPair((_from, _to, message) => {
      if (message?.type === 'ping') return 20
      if (message?.type === 'pong') return 30
      return 0
    })
    await startPair(host, guest)

    const hostStart = host.snapshot().localStart ?? 0
    const guestStart = guest.snapshot().localStart ?? 0
    expect(Math.abs(hostStart - guestStart)).toBeLessThanOrEqual(50)
    expect(guest.snapshot().offset).toBeCloseTo(-5)
  })

  it('starts with partial clock samples and keeps syncing after a delayed start', async () => {
    vi.useFakeTimers()
    const { host, guest } = await joinPair((_from, _to, message) => {
      if (message?.type === 'ping') return /-(1|2)$/.test(message.id) ? 20 : 2500
      if (message?.type === 'pong') return /-(1|2)$/.test(message.id) ? 30 : 2500
      return 0
    })
    expect(guest.snapshot().offset).toBeCloseTo(-5)

    host.setReady(true)
    guest.setReady(true)
    await flush(50)
    expect(host.startGame()).toBe(true)
    await flush()

    expect(guest.snapshot()).toMatchObject({ state: 'countdown', offset: -5 })
    expect(Math.abs((host.snapshot().localStart ?? 0) - (guest.snapshot().localStart ?? 0)))
      .toBeLessThanOrEqual(50)

    await flush(4010)
    const startBeforeLateSamples = guest.snapshot().localStart
    expect(guest.snapshot()).toMatchObject({ state: 'playing', offset: -5 })

    await flush(1000)
    expect(guest.snapshot()).toMatchObject({ state: 'playing', offset: 0 })
    expect(guest.snapshot().localStart).toBe(startBeforeLateSamples)
  })

  it('starts and retries sync when guest pings precede its presence at the host', async () => {
    vi.useFakeTimers()
    let delayGuestPresence = true
    const bus = createMemoryBus({
      latency: (_from, to, message) => {
        if (!message && to === 'host' && delayGuestPresence) return 500
        if (message?.type === 'ping') return /-(1|2|3|4|5)$/.test(message.id) ? 0 : 2500
        if (message?.type === 'pong') return 2500
        return 0
      },
    })
    const host = createDuelController({
      code: 'AB23',
      player: player('host', 'host', 0),
      transport: bus.transport('host'),
      config,
      storage: new TestStorage(),
    })
    const guest = createDuelController({
      code: 'AB23',
      player: player('guest', 'guest', 1),
      transport: bus.transport('guest'),
      storage: new TestStorage(),
    })

    await Promise.all([host.start(), guest.start()])
    await flush(10)
    const guestClock = guest as unknown as {
      clockSamples: number[]
      clockSyncedHostId?: string
      pendingPings: Map<string, number>
    }
    expect(host.snapshot().players.some((entry) => entry.id === 'guest')).toBe(false)
    expect(guestClock.pendingPings.size).toBe(5)
    expect(guestClock.clockSamples).toHaveLength(0)

    await flush(490)
    expect(host.snapshot().players.some((entry) => entry.id === 'guest')).toBe(true)
    delayGuestPresence = false
    await flush(100)
    host.setReady(true)
    guest.setReady(true)
    await flush()
    expect(host.startGame()).toBe(true)
    await flush()

    expect(guest.snapshot()).toMatchObject({ state: 'countdown', startAt: expect.any(Number) })
    expect(guestClock.clockSyncedHostId).toBeUndefined()
    await flush(4010)
    expect(guest.snapshot().state).toBe('playing')
    expect(guestClock.clockSyncedHostId).toBeUndefined()

    await flush(5400)
    expect(guest.snapshot().state).toBe('playing')
    expect(guestClock.clockSyncedHostId).toBe('host')
  })

  it('starts clock sync when the host appears after a guest joined', async () => {
    vi.useFakeTimers()
    const bus = createMemoryBus({
      latency: (_from, _to, message) => message?.type === 'ping'
        ? 20
        : message?.type === 'pong' ? 30 : 0,
    })
    const guest = createDuelController({
      code: 'AB23',
      player: player('guest', 'guest'),
      transport: bus.transport('guest'),
      storage: new TestStorage(),
    })
    await guest.start()
    await flush(100)
    expect(guest.snapshot().offset).toBe(0)

    const host = createDuelController({
      code: 'AB23',
      player: player('host', 'host'),
      transport: bus.transport('host'),
      config,
      storage: new TestStorage(),
    })
    await host.start()
    await flush(100)
    expect(guest.snapshot().offset).toBeCloseTo(-5)

    host.setReady(true)
    guest.setReady(true)
    await flush(50)
    expect(host.startGame()).toBe(true)
    await flush(4010)
    expect(Math.abs((host.snapshot().localStart ?? 0) - (guest.snapshot().localStart ?? 0)))
      .toBeLessThanOrEqual(50)
  })

  it('rejects a guest when no host arrives within eight seconds', async () => {
    vi.useFakeTimers()
    const controller = createDuelController({
      code: 'AB23',
      player: player('guest', 'guest'),
      transport: createMemoryBus().transport('guest'),
    })
    await controller.start()

    await flush(7999)
    expect(controller.snapshot()).toMatchObject({ state: 'connecting' })

    await flush(1)

    expect(controller.snapshot()).toMatchObject({ state: 'invalid', error: 'host-not-found' })
  })

  it('preserves host-not-found when leaving an empty room reports a closed channel', async () => {
    vi.useFakeTimers()
    const bus = createMemoryBus()
    const baseTransport = bus.transport('guest')
    let onTransportError: ((error: Error) => void) | undefined
    const transport = {
      ...baseTransport,
      onError(listener: (error: Error) => void) {
        onTransportError = listener
        return baseTransport.onError(listener)
      },
      async leave() {
        await baseTransport.leave()
        onTransportError?.(new Error('Channel closed'))
      },
    } as DuelTransport
    const controller = createDuelController({
      code: 'AB23',
      player: player('guest', 'guest'),
      transport,
    })
    await controller.start()

    await flush(8000)

    expect(controller.snapshot()).toMatchObject({ state: 'invalid', error: 'host-not-found' })
  })

  it('reports when the host leaves a lobby and prevents a guest from starting alone', async () => {
    vi.useFakeTimers()
    const { host, guest } = await joinPair()

    await host.leave()
    await flush(0)

    expect(guest.snapshot()).toMatchObject({
      state: 'lobby',
      opponentPresent: false,
      opponentLeft: true,
    })
    expect(guest.startGame()).toBe(false)
    await guest.leave()
  })
})

describe('Duel events, reconnects, and results', () => {
  it('uses the same seeded question at each index for both players', async () => {
    vi.useFakeTimers()
    const { host, guest } = await joinPair()
    const hostConfig = host.snapshot().config!
    const guestConfig = guest.snapshot().config!
    const hostQuestions = createDuelQuestions(playerDuelConfig(hostConfig, host.snapshot().player.id))
    const guestQuestions = createDuelQuestions(playerDuelConfig(guestConfig, guest.snapshot().player.id))

    expect(guestConfig.questionMode).toBe('same')
    expect(guestQuestions(0)).toEqual(hostQuestions(0))
    expect(guestQuestions(12)).toEqual(hostQuestions(12))
  })

  it('sends different mode to guests and replays each player’s own questions', async () => {
    vi.useFakeTimers()
    const { host, guest } = await joinPair(undefined, { ...config, questionMode: 'different' })
    expect(guest.snapshot().config?.questionMode).toBe('different')

    await startPair(host, guest)
    const hostSnapshot = host.snapshot()
    const guestSnapshot = guest.snapshot()
    const hostQuestion = createDuelQuestions(
      playerDuelConfig(hostSnapshot.config!, hostSnapshot.player.id),
    )(0)
    const guestQuestion = createDuelQuestions(
      playerDuelConfig(guestSnapshot.config!, guestSnapshot.player.id),
    )(0)

    expect(hostQuestion.text).not.toBe(guestQuestion.text)
    expect(host.recordEvent({
      n: 0,
      kind: 'correct',
      value: String(hostQuestion.answer),
      t: Date.now() - hostSnapshot.localStart!,
    })).toBe(true)
    expect(guest.recordEvent({
      n: 0,
      kind: 'correct',
      value: String(guestQuestion.answer),
      t: Date.now() - guestSnapshot.localStart!,
    })).toBe(true)
    await flush(0)

    for (const controller of [host, guest]) {
      const entries = controller.snapshot().ranking
      expect(entries).toHaveLength(2)
      expect(entries.every(({ replay }) => replay.valid)).toBe(true)
      expect(entries.every(({ replay }) => replay.correct === 1)).toBe(true)
    }
  })

  it('updates the opponent score from replayed events, not the announced finish score', async () => {
    vi.useFakeTimers()
    const { bus, host, guest } = await joinPair()
    await startPair(host, guest)
    const guestQuestion = createDuelQuestions(guest.snapshot().config!)(0)
    const localStart = guest.snapshot().localStart!
    const event = {
      n: 0,
      kind: 'correct' as const,
      value: String(guestQuestion.answer),
      t: Date.now() - localStart,
    }

    expect(guest.recordEvent(event)).toBe(true)
    await flush(0)
    bus.transport('guest').send({ type: 'finish', round: 0, playerId: 'guest', score: 999 })
    await flush(0)

    expect(host.snapshot()).toMatchObject({
      opponentScore: 1,
      opponentAnnouncedScore: 999,
      scoreMismatch: true,
    })
    expect(guest.snapshot().ownReplay?.score).toBe(1)
  })

  it('ignores malformed sync histories and continues processing valid events', async () => {
    vi.useFakeTimers()
    const { bus, host, guest } = await joinPair()
    await startPair(host, guest)
    const malformed = {
      type: 'sync',
      round: 0,
      playerId: 'guest',
      eventsByPlayer: { host: [null] },
    } as unknown as DuelMessage

    expect(isDuelMessage(malformed)).toBe(false)
    bus.transport('guest').send(malformed)
    await flush(0)
    expect(host.snapshot().state).toBe('playing')
    expect(host.snapshot().eventsByPlayer.host).toEqual([])

    const question = createDuelQuestions(config)(0)
    expect(guest.recordEvent({
      n: 0,
      kind: 'correct',
      value: String(question.answer),
      t: Date.now() - guest.snapshot().localStart!,
    })).toBe(true)
    await flush(0)
    expect(host.snapshot().opponentScore).toBe(1)
  })

  it('only merges sender histories and accepts control messages from the earliest host', async () => {
    vi.useFakeTimers()
    const bus = createMemoryBus()
    const firstHost = createDuelController({
      code: 'AB23',
      player: player('first-host', 'host', 1),
      transport: bus.transport('first-host'),
      config,
    })
    const laterHost = createDuelController({
      code: 'AB23',
      player: player('later-host', 'host', 2),
      transport: bus.transport('later-host'),
      config: { ...config, seed: 999 },
    })
    const guest = createDuelController({
      code: 'AB23',
      player: player('guest', 'guest', 3),
      transport: bus.transport('guest'),
    })
    await Promise.all([firstHost.start(), laterHost.start(), guest.start()])
    await flush(50)
    expect(guest.snapshot().config?.seed).toBe(config.seed)
    firstHost.setReady(true)
    laterHost.setReady(true)
    guest.setReady(true)
    await flush(50)
    expect(firstHost.startGame()).toBe(true)
    await flush(4010)

    const question = createDuelQuestions(config)(0)
    bus.transport('later-host').send({
      type: 'sync',
      round: 0,
      playerId: 'later-host',
      eventsByPlayer: {
        'first-host': [{ n: 0, kind: 'correct', value: String(question.answer), t: 10 }],
        'later-host': [],
      },
    })
    bus.transport('later-host').send({
      type: 'config',
      round: 0,
      playerId: 'later-host',
      operations: ['×'],
      duration: 60,
      seed: 77,
    })
    bus.transport('later-host').send({
      type: 'start',
      round: 0,
      playerId: 'later-host',
      startAt: Date.now() + 1000,
      playerIds: ['first-host', 'guest'],
    })
    bus.transport('later-host').send({
      type: 'rematch',
      round: 0,
      playerId: 'later-host',
      seed: 88,
    })
    await flush(0)

    expect(guest.snapshot()).toMatchObject({
      state: 'playing',
      round: 0,
      config: { seed: config.seed },
      eventsByPlayer: { 'first-host': [] },
    })
  })

  it('keeps the same three-player ranking on every client', async () => {
    vi.useFakeTimers()
    const bus = createMemoryBus()
    const controllers = Array.from({ length: 3 }, (_, index) => {
      const id = `p${index}`
      return createDuelController({
        code: 'AB23',
        player: player(id, index === 0 ? 'host' : 'guest', index + 1),
        transport: bus.transport(id),
        ...(index === 0 ? { config } : {}),
      })
    })
    await Promise.all(controllers.map((controller) => controller.start()))
    await flush(50)
    controllers.forEach((controller) => controller.setReady(true))
    await flush(50)
    expect(controllers[0].startGame()).toBe(true)
    await flush(4010)

    const question = createDuelQuestions(config)(0)
    for (const controller of controllers.slice(0, 2)) {
      controller.recordEvent({
        n: 0,
        kind: 'correct',
        value: String(question.answer),
        t: Date.now() - controller.snapshot().localStart!,
      })
    }
    await flush(0)

    const rankings = controllers.map((controller) =>
      controller.snapshot().ranking.map(({ player: ranked, rank }) => [ranked.id, rank]),
    )
    expect(rankings[1]).toEqual(rankings[0])
    expect(rankings[2]).toEqual(rankings[0])
    expect(rankings[0]).toEqual([['p0', 1], ['p1', 1], ['p2', 3]])
  })

  it('stores a player’s events in session storage and resumes them after reconnect', async () => {
    vi.useFakeTimers()
    const bus = createMemoryBus()
    const hostStorage = new TestStorage()
    const guestStorage = new TestStorage()
    const host = createDuelController({
      code: 'AB23',
      player: player('host', 'host'),
      transport: bus.transport('host'),
      config,
      storage: hostStorage,
    })
    const guest = createDuelController({
      code: 'AB23',
      player: player('guest', 'guest'),
      transport: bus.transport('guest'),
      storage: guestStorage,
    })
    await Promise.all([host.start(), guest.start()])
    await flush(50)
    await startPair(host, guest)
    const question = createDuelQuestions(config)(0)
    expect(guest.recordEvent({
      n: 0,
      kind: 'correct',
      value: String(question.answer),
      t: Date.now() - guest.snapshot().localStart!,
    })).toBe(true)
    await flush(0)
    await guest.leave()
    await flush(0)

    const reloadedGuest = createDuelController({
      code: 'AB23',
      player: player('guest', 'guest'),
      transport: bus.transport('guest'),
      storage: guestStorage,
    })
    await reloadedGuest.start()
    await flush(50)

    expect(reloadedGuest.snapshot().ownReplay?.score).toBe(1)
    expect(host.snapshot().opponentScore).toBe(1)
  })

  it('does not call playerDuelConfig while a reloaded player awaits host config', async () => {
    vi.useFakeTimers()
    const bus = createMemoryBus({
      latency: (_from, _to, message) => message?.type === 'config' ? 100 : 0,
    })
    const round = 'abysse-duel:AB23:1'
    const startAt = Date.now() - 1000
    const hostStorage = new TestStorage()
    const guestStorage = new TestStorage()
    for (const storage of [hostStorage, guestStorage]) {
      storage.setItem('abysse-duel:AB23:round', '1')
      storage.setItem(`${round}:players`, JSON.stringify(['host', 'guest']))
      storage.setItem(`${round}:startAt`, String(startAt))
    }
    const host = createDuelController({
      code: 'AB23',
      player: player('host', 'host'),
      transport: bus.transport('host'),
      config,
      storage: hostStorage,
    })
    const guest = createDuelController({
      code: 'AB23',
      player: player('guest', 'guest'),
      transport: bus.transport('guest'),
      storage: guestStorage,
    })

    try {
      await host.start()
      await guest.start()
      await flush(0)

      expect(guest.snapshot()).toMatchObject({
        state: 'playing',
        replaysByPlayer: {},
      })
      expect(guest.snapshot().config).toBeUndefined()
    } finally {
      await host.leave()
      await guest.leave()
    }
  })

  it('reaches results after a rematch, two guest reloads, and local expiry', async () => {
    vi.useFakeTimers()
    let delayReloadConfig = false
    const bus = createMemoryBus({
      latency: (from, to, message) => {
        if (delayReloadConfig && to === 'guest' && message?.type === 'config') return 100
        if (from === 'host' && to === 'guest' && message?.type === 'finish' && message.round === 1) return 60_000
        return 0
      },
    })
    const hostStorage = new TestStorage()
    const guestStorage = new TestStorage()
    const host = createDuelController({
      code: 'AB23',
      player: player('host', 'host'),
      transport: bus.transport('host'),
      config,
      storage: hostStorage,
    })
    const guest = createDuelController({
      code: 'AB23',
      player: player('guest', 'guest'),
      transport: bus.transport('guest'),
      storage: guestStorage,
    })
    let firstReload: DuelControllerApi | undefined
    let secondReload: DuelControllerApi | undefined

    try {
      await Promise.all([host.start(), guest.start()])
      await flush(50)
      await startPair(host, guest)
      host.finish()
      guest.finish()
      await flush(0)
      expect(host.snapshot().state).toBe('results')
      expect(guest.snapshot().state).toBe('results')

      host.requestRematch()
      await flush(0)
      host.setReady(true)
      guest.setReady(true)
      await flush(50)
      expect(host.startGame()).toBe(true)
      await flush(4010)

      delayReloadConfig = true
      await guest.leave()
      firstReload = createDuelController({
        code: 'AB23',
        player: player('guest', 'guest'),
        transport: bus.transport('guest'),
        storage: guestStorage,
      })
      await firstReload.start()
      await flush(0)
      expect(firstReload.snapshot().state).toBe('playing')
      await flush(100)

      await firstReload.leave()
      secondReload = createDuelController({
        code: 'AB23',
        player: player('guest', 'guest'),
        transport: bus.transport('guest'),
        storage: guestStorage,
      })
      await secondReload.start()
      await flush(0)
      expect(secondReload.snapshot().state).toBe('playing')
      await flush(100)

      await flush(35_000)
      expect(host.snapshot().state).toBe('results')
      expect(secondReload.snapshot().state).toBe('results')
    } finally {
      await host.leave()
      await guest.leave()
      await firstReload?.leave()
      await secondReload?.leave()
    }
  })

  it('allows a resumed player to continue after a malformed stored event is discarded', async () => {
    vi.useFakeTimers()
    const bus = createMemoryBus()
    const hostStorage = new TestStorage()
    hostStorage.setItem('abysse-duel:AB23:0', JSON.stringify([
      { n: 0, kind: 'correct', value: '999', t: -1 },
    ]))
    const host = createDuelController({
      code: 'AB23',
      player: player('host', 'host'),
      transport: bus.transport('host'),
      config,
      storage: hostStorage,
    })
    const guest = createDuelController({
      code: 'AB23',
      player: player('guest', 'guest'),
      transport: bus.transport('guest'),
      storage: new TestStorage(),
    })

    try {
      await Promise.all([host.start(), guest.start()])
      await flush(50)
      await startPair(host, guest)
      const question = createDuelQuestions(config)(0)

      expect(host.recordEvent({
        n: 0,
        kind: 'correct',
        value: String(question.answer),
        t: Date.now() - host.snapshot().localStart!,
      })).toBe(true)
    } finally {
      await host.leave()
      await guest.leave()
    }
  })

  it('shows results as soon as every present player has finished', async () => {
    vi.useFakeTimers()
    const { host, guest } = await joinPair()
    await startPair(host, guest)
    host.finish()
    guest.finish()
    await flush(0)
    expect(host.snapshot().state).toBe('results')
    expect(guest.snapshot().state).toBe('results')
  })

  it('waits until five seconds after the base deadline for a missing finish', async () => {
    vi.useFakeTimers()
    const { host, guest } = await joinPair((_from, _to, message) => (
      message?.type === 'finish' ? 100_000 : 0
    ))
    await startPair(host, guest)
    const localStart = host.snapshot().localStart!
    expect(host.recordEvent({ n: 0, kind: 'skip', t: 0 })).toBe(true)
    expect(host.recordEvent({ n: 1, kind: 'skip', t: 1 })).toBe(true)

    const penalizedDeadline = localStart + config.duration * 1000 - 6000
    await flush(penalizedDeadline - Date.now())
    expect(host.snapshot().state).toBe('waiting-finish')
    expect(guest.snapshot().state).toBe('playing')

    await flush(5000)
    expect(host.snapshot().state).toBe('waiting-finish')
    expect(guest.snapshot().state).toBe('playing')

    await flush(1000)
    expect(host.snapshot().state).toBe('waiting-finish')
    expect(guest.snapshot().state).toBe('waiting-finish')

    await flush(5000)
    expect(host.snapshot().state).toBe('results')
  })

  it('marks a player forfeit after the opponent is absent for more than ten seconds', async () => {
    vi.useFakeTimers()
    const { host, guest } = await joinPair()
    await startPair(host, guest)
    await guest.leave()
    await flush(0)

    await flush(10001)

    expect(host.snapshot()).toMatchObject({ forfeit: true, opponentPresent: false })
  })

  it('starts a new round and clears ready state when the host requests a rematch', async () => {
    vi.useFakeTimers()
    const { host, guest } = await joinPair(undefined, { ...config, questionMode: 'different' })
    await startPair(host, guest)
    host.finish()
    guest.finish()
    await flush(0)
    const firstSeed = host.snapshot().config?.seed

    guest.requestRematch()
    await flush(0)
    expect(guest.snapshot().round).toBe(0)

    host.requestRematch()
    await flush(0)

    expect(host.snapshot()).toMatchObject({
      state: 'lobby',
      round: 1,
      player: { ready: false },
      config: {
        operations: config.operations,
        duration: config.duration,
        questionMode: 'different',
      },
    })
    expect(host.snapshot().config?.seed).not.toBe(firstSeed)
    expect(guest.snapshot().round).toBe(1)
    expect(guest.snapshot().state).toBe('lobby')
    expect(guest.snapshot().config?.questionMode).toBe('different')
  })
})
