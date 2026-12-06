import type { DuelMessage, DuelPresence, DuelTransport } from './duelTransport'

export type MemoryLatency = number | ((
  fromId: string,
  toId: string,
  message?: DuelMessage,
) => number)

export interface MemoryBusOptions {
  latency?: MemoryLatency
}

interface MemoryClient {
  joined: boolean
  presence?: DuelPresence
  messageListeners: Set<(message: DuelMessage) => void>
  presenceListeners: Set<(players: DuelPresence[]) => void>
  errorListeners: Set<(error: Error) => void>
}

export interface MemoryBus {
  transport(playerId: string): DuelTransport
}

export function createMemoryBus(options: MemoryBusOptions = {}): MemoryBus {
  const clients = new Map<string, MemoryClient>()

  function clientFor(playerId: string): MemoryClient {
    let client = clients.get(playerId)
    if (!client) {
      client = {
        joined: false,
        messageListeners: new Set(),
        presenceListeners: new Set(),
        errorListeners: new Set(),
      }
      clients.set(playerId, client)
    }
    return client
  }

  function deliver(
    fromId: string,
    toId: string,
    action: () => void,
    message?: DuelMessage,
  ) {
    const configured = options.latency
    const delay = typeof configured === 'function'
      ? configured(fromId, toId, message)
      : configured ?? 0
    const dispatch = () => queueMicrotask(action)
    if (delay > 0) globalThis.setTimeout(dispatch, delay)
    else dispatch()
  }

  function emitPresence(fromId = '') {
    const players = [...clients.values()]
      .filter((client) => client.joined && client.presence)
      .map((client) => ({ ...client.presence! }))
    for (const [playerId, client] of clients) {
      if (!client.joined) continue
      deliver(fromId, playerId, () => {
        for (const listener of client.presenceListeners) listener(players.map((presence) => ({ ...presence })))
      })
    }
  }

  return {
    transport(playerId) {
      const client = clientFor(playerId)
      return {
        async join(presence) {
          client.joined = true
          client.presence = { ...presence, id: playerId }
          emitPresence(playerId)
        },
        send(message) {
          if (!client.joined) return
          for (const [receiverId, receiver] of clients) {
            if (!receiver.joined || receiverId === playerId) continue
            deliver(playerId, receiverId, () => {
              for (const listener of receiver.messageListeners) listener(message)
            }, message)
          }
        },
        onMessage(callback) {
          client.messageListeners.add(callback)
          return () => client.messageListeners.delete(callback)
        },
        onPresence(callback) {
          client.presenceListeners.add(callback)
          return () => client.presenceListeners.delete(callback)
        },
        onError(callback) {
          client.errorListeners.add(callback)
          return () => client.errorListeners.delete(callback)
        },
        updatePresence(presence) {
          if (!client.joined) return
          client.presence = { ...presence, id: playerId }
          emitPresence(playerId)
        },
        async leave() {
          if (!client.joined) return
          client.joined = false
          client.presence = undefined
          emitPresence(playerId)
        },
      }
    },
  }
}
