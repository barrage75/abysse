import { useEffect, useRef, useState } from 'react'
import { GameLog } from '../components/GameLog'
import { Octo } from '../components/Octo'
import { createDuelQuestions, playerDuelConfig, type DuelEvent } from '../game/duel'
import { updateZenWrongAttemptCycle, zenAttemptStatus } from '../game/zen'
import { useLang } from '../i18n/useLang'
import { Countdown } from './Countdown'
import { ZenGame } from './ZenGame'
import { claimDuelResultRecording, type DuelControllerApi, type DuelSnapshot } from '../net/duelController'
import type { Fx, GameSession } from './types'

interface DuelRoomProps {
  controller: DuelControllerApi
  onHome: () => void
  onSetup: () => void
  onResult: (result: 'win' | 'loss' | 'tie', round: number) => void
}

function Lobby({ snapshot, controller, onHome, onSetup }: {
  snapshot: DuelSnapshot
  controller: DuelControllerApi
  onHome: () => void
  onSetup: () => void
}) {
  const { t } = useLang()
  const [name, setName] = useState(() => {
    try {
      return localStorage.getItem('abysse-duel-name') ?? 'Joueur'
    } catch {
      return 'Joueur'
    }
  })
  const [copied, setCopied] = useState(false)
  const copiedTimeout = useRef<number | null>(null)
  const url = new URL(window.location.href)
  url.search = `?duel=${snapshot.code}${import.meta.env.DEV
    && new URLSearchParams(window.location.search).get('duelTransport') === 'memory'
    ? '&duelTransport=memory'
    : ''}`

  function showCopied() {
    if (copiedTimeout.current !== null) window.clearTimeout(copiedTimeout.current)
    setCopied(true)
    copiedTimeout.current = window.setTimeout(() => {
      copiedTimeout.current = null
      setCopied(false)
    }, 1800)
  }

  useEffect(() => () => {
    if (copiedTimeout.current !== null) window.clearTimeout(copiedTimeout.current)
  }, [])

  async function shareRoom() {
    try {
      if (navigator.share) await navigator.share({ title: t.duel.shareTitle, url: url.toString() })
      else if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(url.toString())
      else throw new Error('Clipboard unavailable')
      showCopied()
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return
      try {
        await navigator.clipboard.writeText(url.toString())
        showCopied()
      } catch {
        setCopied(false)
      }
    }
  }

  function updateName(value: string) {
    setName(value.slice(0, 16))
    try {
      localStorage.setItem('abysse-duel-name', value.slice(0, 16))
    } catch {}
    controller.setName(value)
  }

  const readyCount = snapshot.players.filter((player) => player.ready).length
  const waiting = snapshot.state === 'countdown'
    ? t.duel.starting
    : snapshot.state === 'connecting'
      ? snapshot.error ? t.duel.connectionError : t.duel.connecting
      : snapshot.state === 'in-progress'
        ? t.duel.inProgress
        : snapshot.state === 'full'
          ? t.duel.full
          : snapshot.state === 'invalid'
            ? snapshot.error === 'host-not-found'
              ? t.duel.roomNotFound
              : snapshot.error === 'invalid-code' ? t.duel.invalid : t.duel.connectionError
            : snapshot.error
              ? t.duel.connectionError
              : snapshot.opponentLeft
                ? t.duel.opponentLeft
                : snapshot.opponentPresent ? '' : t.duel.opponentWaiting

  return (
    <main className="page-shell duel-lobby">
      <button className="back-button" onClick={onHome}>{t.duel.leave}</button>
      <p className="eyebrow">{t.duel.eyebrow}</p>
      <h1>{t.duel.title}</h1>
      {snapshot.state === 'full' || snapshot.state === 'invalid' || snapshot.state === 'connecting' ? (
        <p className="duel-message" role={snapshot.state === 'invalid' || snapshot.state === 'full' ? 'alert' : 'status'}>
          {waiting}
        </p>
      ) : (
        <>
          <div className="duel-room-code">
            <span>{t.duel.roomCode}</span>
            <strong>{snapshot.code}</strong>
          </div>
          <p className="duel-question-mode-chip">
            {snapshot.config?.questionMode === 'different'
              ? t.duel.questionModeDifferentForEach
              : t.duel.questionModeSameForAll}
          </p>
          <button className="button button-secondary duel-share" onClick={() => void shareRoom()}>
            {copied ? t.duel.copied : t.duel.share}
          </button>
          <label className="duel-name-field">
            <span>{t.duel.nameLabel}</span>
            <input maxLength={16} value={name} onChange={(event) => updateName(event.target.value)} />
          </label>
          <div className="duel-players">
            {Array.from({ length: 6 }, (_, index) => snapshot.players[index]).map((player, index) => (
              player ? (
                <article className={`duel-player-card duel-slot-${player.slot ?? index}${player.id !== snapshot.player.id ? ' is-opponent' : ''}`} key={player.id}>
                  <Octo mood={player.ready ? 'happy' : 'sad'} />
                  <strong>{player.name}</strong>
                  <small>{player.ready ? t.duel.readyStatus : t.duel.notReady}</small>
                </article>
              ) : (
                <article className={`duel-player-card duel-slot-${index} is-empty`} key={`empty-${index}`}>
                  <span>{t.duel.emptySlot}</span>
                </article>
              )
            ))}
          </div>
          <button
            className="button button-primary duel-ready"
            disabled={!snapshot.opponentPresent || snapshot.state !== 'lobby'}
            onClick={() => controller.setReady(!snapshot.player.ready)}
          >
            {snapshot.player.ready ? t.duel.notReadyButton : t.duel.readyButton}
          </button>
          {snapshot.player.role === 'host' ? (
            <button
              className="button button-primary duel-start"
              disabled={snapshot.players.length < 2 || readyCount !== snapshot.players.length || snapshot.state !== 'lobby'}
              onClick={() => controller.startGame()}
            >
              {t.duel.launch}
            </button>
          ) : <p className="duel-message">{t.duel.waitingHost}</p>}
          {waiting && <p className="duel-message" role="status">{waiting}</p>}
        </>
      )}
      {snapshot.state === 'invalid' && snapshot.error === 'host-not-found' && (
        <button className="button button-primary" onClick={onSetup}>{t.duel.backToSetup}</button>
      )}
    </main>
  )
}

function makeSession(snapshot: DuelSnapshot, question: ReturnType<ReturnType<typeof createDuelQuestions>>, now: number): GameSession {
  const events = snapshot.ownEvents
  let questionNumber = 0
  let streak = 0
  let bestStreak = 0
  let questionStartedAt = 0
  let wrongOnQuestion = 0
  let lastWrong: string | undefined
  for (const event of events) {
    if (event.kind === 'wrong') {
      wrongOnQuestion += 1
      lastWrong = event.value
      streak = 0
    } else {
      questionNumber += 1
      questionStartedAt = event.t
      wrongOnQuestion = 0
      lastWrong = undefined
      if (event.kind === 'correct') {
        streak += 1
        bestStreak = Math.max(bestStreak, streak)
      } else streak = 0
    }
  }
  return {
    mode: 'Chrono libre',
    question,
    questionNumber: questionNumber + 1,
    startingLevel: 1,
    level: 1,
    score: snapshot.ownReplay?.score ?? 0,
    lives: 0,
    correct: snapshot.ownReplay?.correct ?? 0,
    mistakes: 0,
    streak,
    bestStreak,
    lightningStreak: 0,
    bestLightningStreak: 0,
    highestLevel: 1,
    questionStartedAt: (snapshot.localStart ?? now) + questionStartedAt,
    timeLimitSeconds: snapshot.config?.duration ?? 60,
    totalResponseMs: 0,
    responseCount: 0,
    deadline: (snapshot.localStart ?? now) + (snapshot.config?.duration ?? 60) * 1000,
    duration: snapshot.config?.duration,
    operations: snapshot.config?.operations,
    zenWrongAttempts: snapshot.ownReplay?.wrong ?? 0,
    zenWrongAttemptsOnQuestion: wrongOnQuestion,
    zenLastWrongAttempt: lastWrong,
    zenRecent: [],
    zenRequeue: [],
    recentQuestions: [],
    log: snapshot.ownReplay?.log ?? [],
    missed: [],
    skipped: snapshot.ownReplay?.skipped ?? 0,
  }
}

function Game({ snapshot, controller, onQuit }: {
  snapshot: DuelSnapshot
  controller: DuelControllerApi
  onQuit: () => void
}) {
  const { t } = useLang()
  const [now, setNow] = useState(() => Date.now())
  const [answer, setAnswer] = useState('')
  const [quitConfirm, setQuitConfirm] = useState(false)
  const [fx, setFx] = useState<Fx | null>(null)
  const fxId = useRef(0)
  const wrongCurrent = useRef('')
  const clearWrong = useRef<number | null>(null)
  const localStart = snapshot.localStart ?? now
  const config = snapshot.config
  const ownSkips = snapshot.ownEvents.filter((event) => event.kind === 'skip').length
  const playerConfig = playerDuelConfig(config ?? { operations: ['+'], duration: 60, seed: 1 }, snapshot.player.id)
  const getQuestion = createDuelQuestions(playerConfig)
  let currentQuestion = 0
  for (const event of snapshot.ownEvents) {
    if (event.kind !== 'wrong') currentQuestion += 1
  }
  const question = getQuestion(currentQuestion)
  const session = makeSession(snapshot, question, now)
  const duration = config?.duration ?? 60
  const remaining = snapshot.localStart === undefined
    ? duration
    : Math.min(duration, Math.max(0, (localStart + duration * 1000 - ownSkips * 3000 - now) / 1000))
  const ownRank = snapshot.ranking.find((entry) => entry.player.id === snapshot.player.id)?.rank ?? 1
  const topRanks = snapshot.ranking.slice(0, 3)
  const ownEntry = snapshot.ranking.find((entry) => entry.player.id === snapshot.player.id)
  if (ownEntry && !topRanks.includes(ownEntry)) topRanks.push(ownEntry)
  const leaderboard = topRanks.map((entry) => ({
    id: entry.player.id,
    name: entry.player.name,
    score: entry.replay.score,
    slot: entry.player.slot ?? 0,
    own: entry.player.id === snapshot.player.id,
  }))

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 100)
    return () => window.clearInterval(interval)
  }, [])

  useEffect(() => () => {
    if (clearWrong.current !== null) window.clearTimeout(clearWrong.current)
  }, [])

  function emit(kind: DuelEvent['kind'], value?: string) {
    const event: DuelEvent = {
      n: currentQuestion,
      kind,
      ...(value === undefined ? {} : { value }),
      t: Math.max(0, Date.now() - localStart),
    }
    controller.recordEvent(event)
    setNow(Date.now())
  }

  function answerChange(value: string) {
    if (quitConfirm) return
    setAnswer(value)
    const status = zenAttemptStatus(value, question.answer)
    const cycle = updateZenWrongAttemptCycle(wrongCurrent.current, status, currentQuestion)
    wrongCurrent.current = cycle.key
    if (status === 'correct') {
      if (clearWrong.current !== null) window.clearTimeout(clearWrong.current)
      clearWrong.current = null
      emit('correct', value)
      setAnswer('')
      wrongCurrent.current = ''
      fxId.current += 1
      setFx({ kind: 'correct', id: fxId.current, points: 1 })
    } else if (status === 'wrong' && cycle.countWrong) {
      emit('wrong', value)
      fxId.current += 1
      setFx({ kind: 'wrong', id: fxId.current })
      if (clearWrong.current !== null) window.clearTimeout(clearWrong.current)
      clearWrong.current = window.setTimeout(() => {
        clearWrong.current = null
        setAnswer('')
        wrongCurrent.current = ''
      }, 350)
    }
  }

  return (
    <>
      <ZenGame
        session={session}
        remainingSeconds={remaining}
        answer={answer}
        bestScore={0}
        fx={fx}
        quitConfirm={quitConfirm}
        duelOpponent={snapshot.rankedPlayerIds.length === 2
          ? { name: snapshot.opponent?.name ?? t.duel.opponent, score: snapshot.opponentScore }
          : undefined}
        duelLeaderboard={snapshot.rankedPlayerIds.length > 2 ? {
          rank: ownRank,
          total: snapshot.rankedPlayerIds.length,
          players: leaderboard,
        } : undefined}
        duelNotice={snapshot.opponentLeft ? t.duel.opponentLeft : undefined}
        onAnswerChange={answerChange}
        onBackspace={() => answerChange(answer.slice(0, -1))}
        onClear={() => answerChange('')}
        onSkip={() => {
          emit('skip')
          setAnswer('')
          wrongCurrent.current = ''
        }}
        onRequestQuit={() => setQuitConfirm(true)}
        onContinue={() => setQuitConfirm(false)}
        onQuit={onQuit}
      />
    </>
  )
}

function Results({ snapshot, controller, onHome }: {
  snapshot: DuelSnapshot
  controller: DuelControllerApi
  onHome: () => void
}) {
  const { t } = useLang()
  const [tab, setTab] = useState(snapshot.player.id)
  const ownRank = snapshot.ranking.find((entry) => entry.player.id === snapshot.player.id)
  const resultText = snapshot.forfeit
    ? t.duel.forfeitWin
    : snapshot.winner === 'tie'
      ? t.duel.tie
      : snapshot.winner === 'self'
        ? t.duel.victory
        : t.duel.rankHeading(ownRank?.rank ?? snapshot.ranking.length, snapshot.ranking.length)
  const selected = snapshot.ranking.find((entry) => entry.player.id === tab)
  return (
    <main className="page-shell duel-results">
      <p className="eyebrow">{t.duel.eyebrow}</p>
      <h1>{resultText}</h1>
      <section className="duel-podium" aria-label={t.duel.podium}>
        {snapshot.ranking.map((entry) => (
          <article
            className={`duel-rank-row duel-slot-${entry.player.slot ?? 0}${entry.player.id === snapshot.player.id ? ' is-own' : ''}${entry.forfeit ? ' is-forfeit' : ''}`}
            key={entry.player.id}
          >
            <strong>{entry.rank}</strong>
            <span>{entry.player.name}{entry.player.id === snapshot.player.id ? ` · ${t.duel.you}` : ''}</span>
            <b>{entry.replay.score}</b>
            <small>{t.duel.resultStats(entry.replay.correct, entry.replay.wrong, entry.replay.skipped)}</small>
            {entry.forfeit && <small>{t.duel.abandon}</small>}
          </article>
        ))}
      </section>
      <div className="duel-log-tabs" role="tablist" aria-label={t.duel.logTabs}>
        {snapshot.ranking.map((entry) => (
          <button
            role="tab"
            key={entry.player.id}
            aria-selected={tab === entry.player.id}
            onClick={() => setTab(entry.player.id)}
          >
            {entry.player.id === snapshot.player.id ? t.duel.you : entry.player.name}
          </button>
        ))}
      </div>
      <GameLog entries={selected?.replay.log ?? []} />
      <div className="result-actions">
        {snapshot.player.role === 'host' && (
          <button className="button button-primary" onClick={() => controller.requestRematch()}>{t.duel.rematch}</button>
        )}
        <button className="button button-secondary" onClick={onHome}>{t.duel.home}</button>
      </div>
    </main>
  )
}

export function DuelRoom({ controller, onHome, onSetup, onResult }: DuelRoomProps) {
  const [snapshot, setSnapshot] = useState(() => controller.snapshot())
  const [now, setNow] = useState(() => Date.now())
  const recordedRound = useRef('')
  const { t } = useLang()

  useEffect(() => {
    const unsubscribe = controller.subscribe(() => setSnapshot(controller.snapshot()))
    void controller.start()
    return () => {
      unsubscribe()
    }
  }, [controller])

  useEffect(() => {
    if (snapshot.state !== 'countdown') return
    const interval = window.setInterval(() => setNow(Date.now()), 100)
    return () => window.clearInterval(interval)
  }, [snapshot.state])

  useEffect(() => {
    const key = `${snapshot.code}:${snapshot.round}`
    if (snapshot.state !== 'results' || recordedRound.current === key) return
    recordedRound.current = key
    if (!claimDuelResultRecording(snapshot.code, snapshot.round)) return
    onResult(snapshot.winner === 'tie' ? 'tie' : snapshot.winner === 'self' ? 'win' : 'loss', snapshot.round)
  }, [snapshot, onResult])

  if (snapshot.state === 'results') return <Results snapshot={snapshot} controller={controller} onHome={onHome} />
  if (snapshot.state === 'playing' || snapshot.state === 'waiting-finish') {
    if (snapshot.state === 'waiting-finish') {
      return <main className="page-shell duel-waiting"><h1>{t.duel.waitingResult}</h1></main>
    }
    return (
      <Game
        snapshot={snapshot}
        controller={controller}
        onQuit={() => {
          void controller.leave()
          onHome()
        }}
      />
    )
  }
  return (
    <>
      <Lobby snapshot={snapshot} controller={controller} onHome={onHome} onSetup={onSetup} />
      {snapshot.state === 'countdown' && snapshot.localStart !== undefined
        && snapshot.localStart - now <= 3000 && snapshot.localStart > now
        ? <Countdown value={Math.max(1, Math.ceil((snapshot.localStart - now) / 1000))} onQuit={onHome} />
        : null}
    </>
  )
}
