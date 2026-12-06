import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js'
import type { DuelMessage, DuelPresence, DuelTransport } from './duelTransport'
import { isDuelMessage, isDuelPresence } from './duelTransport'

export interface SupabaseTransportOptions {
  code: string
  playerId: string
  url: string
  publishableKey: string
}

let clientPromise: Promise<SupabaseClient> | undefined
let clientIdentity: string | undefined

async function getSupabaseClient(options: SupabaseTransportOptions): Promise<SupabaseClient> {
  const identity = `${options.url}\u0000${options.publishableKey}`
  if (clientIdentity && clientIdentity !== identity) {
    throw new Error('Supabase client is already configured for a different project.')
  }
  if (!clientPromise) {
    clientIdentity = identity
    clientPromise = import('@supabase/supabase-js')
      .then(({ createClient }) => createClient(options.url, options.publishableKey))
      .catch((error: unknown) => {
        clientPromise = undefined
        clientIdentity = undefined
        throw error
      })
  }
  return clientPromise
}

function asError(value: unknown): Error {
  if (value instanceof Error) return value
  return new Error(typeof value === 'string' ? value : 'Supabase Realtime connection failed.')
}

class SupabaseDuelTransport implements DuelTransport {
  private readonly messageListeners = new Set<(message: DuelMessage) => void>()
  private readonly presenceListeners = new Set<(players: DuelPresence[]) => void>()
  private readonly errorListeners = new Set<(error: Error) => void>()
  private readonly client: SupabaseClient
  private readonly channel: RealtimeChannel

  constructor(client: SupabaseClient, channel: RealtimeChannel) {
    this.client = client
    this.channel = channel
    channel
      .on('broadcast', { event: 'duel-message' }, ({ payload }) => {
        if (!isDuelMessage(payload)) return
        for (const listener of this.messageListeners) listener(payload)
      })
      .on('presence', { event: 'sync' }, () => this.emitPresence())
  }

  async join(presence: DuelPresence): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      let settled = false
      this.channel.subscribe((status, error) => {
        if (status === 'SUBSCRIBED') {
          void this.channel.track(presence).then((result) => {
            if (result !== 'ok') throw new Error(`Presence tracking failed: ${result}`)
            if (!settled) {
              settled = true
              resolve()
            }
          }).catch((trackError: unknown) => {
            this.emitError(asError(trackError))
            if (!settled) {
              settled = true
              reject(asError(trackError))
            }
          })
          return
        }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          const joinError = asError(error)
          this.emitError(joinError)
          if (!settled) {
            settled = true
            reject(joinError)
          }
        }
      }, 10000)
    })
  }

  send(message: DuelMessage): void {
    void this.channel.send({
      type: 'broadcast',
      event: 'duel-message',
      payload: message,
    }).then((result) => {
      if (result !== 'ok') this.emitError(new Error(`Realtime broadcast failed: ${result}`))
    }).catch((error: unknown) => this.emitError(asError(error)))
  }

  onMessage(callback: (message: DuelMessage) => void): () => void {
    this.messageListeners.add(callback)
    return () => this.messageListeners.delete(callback)
  }

  onPresence(callback: (players: DuelPresence[]) => void): () => void {
    this.presenceListeners.add(callback)
    return () => this.presenceListeners.delete(callback)
  }

  onError(callback: (error: Error) => void): () => void {
    this.errorListeners.add(callback)
    return () => this.errorListeners.delete(callback)
  }

  updatePresence(presence: DuelPresence): void {
    void this.channel.track(presence).then((result) => {
      if (result !== 'ok') this.emitError(new Error(`Presence update failed: ${result}`))
    }).catch((error: unknown) => this.emitError(asError(error)))
  }

  async leave(): Promise<void> {
    await this.client.removeChannel(this.channel)
  }

  private emitPresence(): void {
    const state = this.channel.presenceState() as Record<string, unknown[]>
    const players = Object.values(state)
      .flat()
      .filter(isDuelPresence)
    for (const listener of this.presenceListeners) listener(players)
  }

  private emitError(error: Error): void {
    for (const listener of this.errorListeners) listener(error)
  }
}

export async function createSupabaseTransport(options: SupabaseTransportOptions): Promise<DuelTransport> {
  const client = await getSupabaseClient(options)
  const channel = client.channel(`duel:${options.code}`, {
    config: {
      broadcast: { self: false },
      presence: { key: options.playerId },
    },
  })
  return new SupabaseDuelTransport(client, channel)
}
