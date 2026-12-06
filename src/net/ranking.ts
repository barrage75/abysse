import {
  compareDuel,
  playerDuelConfig,
  replayDuel,
  type DuelConfig,
  type DuelEvent,
  type DuelReplay,
} from '../game/duel'
import type { DuelPresence } from './duelTransport'
import type { DuelRankingEntry } from './duelController'

export function rankDuelPlayers(
  players: DuelPresence[],
  config: DuelConfig,
  eventsByPlayer: Record<string, DuelEvent[]>,
  forfeitedPlayerIds: Iterable<string> = [],
): DuelRankingEntry[] {
  const forfeits = new Set(forfeitedPlayerIds)
  const ranked = players.map((player) => ({
    player,
    replay: replayDuel(playerDuelConfig(config, player.id), eventsByPlayer[player.id] ?? []),
    forfeit: forfeits.has(player.id),
  }))
  ranked.sort((a, b) => {
    if (a.forfeit !== b.forfeit) return a.forfeit ? 1 : -1
    if (a.forfeit) return a.player.id.localeCompare(b.player.id)
    const result = compareDuel(a.replay, b.replay)
    return result === 'a' ? -1 : result === 'b' ? 1 : a.player.id.localeCompare(b.player.id)
  })
  let rank = 0
  let previous: { replay: DuelReplay; forfeit: boolean } | undefined
  return ranked.map((entry, index) => {
    const tied = previous !== undefined
      && ((entry.forfeit && previous.forfeit)
        || (!entry.forfeit && !previous.forfeit && compareDuel(previous.replay, entry.replay) === 'tie'))
    if (!tied) rank = index + 1
    previous = entry
    return { ...entry, rank }
  })
}
