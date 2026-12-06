import type { DuelMessage, DuelPresence, DuelTransport } from './duelTransport'
import { isDuelMessage, isDuelPresence } from './duelTransport'

type WireMessage =
  | { type: 'presence-request'; from: string }
  | { type: 'presence'; from: string; presence: DuelPresence }
  | { type: 'leave'; from: string }
  | { type: 'duel-message'; from: string; message: DuelMessage }

export function createBroadcastTransport(code: string, playerId: string): DuelTransport {
  const messages = new Set<(message: DuelMessage) => void>()
  const presenceListeners = new Set<(players: DuelPresence[]) => void>()
  const errors = new Set<(error: Error) => void>()
  const peers = new Map<string, DuelPresence>()
  let channel: BroadcastChannel | undefined
  let ownPresence: DuelPresence | undefined

  function emitPresence() {
    const current = [...peers.values()].map((presence) => ({ ...presence }))
    for (const listener of presenceListeners) listener(current)
  }

  function post(message: WireMessage) {
    try {
      channel?.postMessage(message)
    } catch (error) {
      for (const listener of errors) {
        listener(error instanceof Error ? error : new Error('Local duel transport failed.'))
      }
    }
  }

  return {
    async join(presence) {
      if (typeof BroadcastChannel === 'undefined') throw new Error('BroadcastChannel is unavailable.')
      ownPresence = { ...presence, id: playerId }
      peers.set(playerId, ownPresence)
      channel = new BroadcastChannel(`abysse-duel:${code}`)
      channel.onmessage = (event: MessageEvent<WireMessage>) => {
        const message = event.data
        if (!message || message.from === playerId) return
        if (message.type === 'presence-request') {
          if (ownPresence) post({ type: 'presence', from: playerId, presence: ownPresence })
        } else if (message.type === 'presence' && isDuelPresence(message.presence)) {
          peers.set(message.from, message.presence)
          emitPresence()
        } else if (message.type === 'leave') {
          peers.delete(message.from)
          emitPresence()
        } else if (message.type === 'duel-message' && isDuelMessage(message.message)) {
          for (const listener of messages) listener(message.message)
        }
      }
      post({ type: 'presence-request', from: playerId })
      post({ type: 'presence', from: playerId, presence: ownPresence })
      queueMicrotask(emitPresence)
    },
    send(message) {
      post({ type: 'duel-message', from: playerId, message })
    },
    onMessage(callback) {
      messages.add(callback)
      return () => messages.delete(callback)
    },
    onPresence(callback) {
      presenceListeners.add(callback)
      return () => presenceListeners.delete(callback)
    },
    onError(callback) {
      errors.add(callback)
      return () => errors.delete(callback)
    },
    updatePresence(presence) {
      ownPresence = { ...presence, id: playerId }
      peers.set(playerId, ownPresence)
      post({ type: 'presence', from: playerId, presence: ownPresence })
      emitPresence()
    },
    async leave() {
      post({ type: 'leave', from: playerId })
      channel?.close()
      channel = undefined
      peers.clear()
      ownPresence = undefined
      emitPresence()
    },
  }
}
