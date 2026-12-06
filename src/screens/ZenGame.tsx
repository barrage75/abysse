import { useEffect, useRef } from 'react'
import { NumericKeypad, useIsTouch } from '../components/NumericKeypad'
import { Octo } from '../components/Octo'
import { sanitizeAnswerInput } from '../game/input'
import { useLang } from '../i18n/useLang'
import { localeFor, modeLabel } from '../i18n/helpers'
import type { Fx, GameSession } from './types'

interface ZenGameProps {
  session: GameSession
  remainingSeconds: number
  answer: string
  bestScore: number
  fx: Fx | null
  quitConfirm: boolean
  onAnswerChange: (value: string) => void
  onBackspace: () => void
  onClear: () => void
  onQuit: () => void
  onSkip: () => void
  onRequestQuit: () => void
  onContinue: () => void
  duelOpponent?: { name: string; score: number }
  duelLeaderboard?: {
    rank: number
    total: number
    players: Array<{ id: string; name: string; score: number; slot: number; own: boolean }>
  }
  duelNotice?: string
}

export function ZenGame({
  session,
  remainingSeconds,
  answer,
  bestScore,
  fx,
  quitConfirm,
  onAnswerChange,
  onBackspace,
  onClear,
  onQuit,
  onSkip,
  onRequestQuit,
  onContinue,
  duelOpponent,
  duelLeaderboard,
  duelNotice,
}: ZenGameProps) {
  const { lang, t } = useLang()
  const inputRef = useRef<HTMLInputElement>(null)
  const isTouch = useIsTouch()
  const progress = Math.max(0, Math.min(100, (remainingSeconds / (session.duration ?? 60)) * 100))
  const isLow = remainingSeconds <= 10
  const mood = fx?.kind === 'wrong' || fx?.kind === 'timeout'
    ? 'sad'
    : fx?.kind === 'correct' || fx?.kind === 'levelup'
      ? 'happy'
      : 'idle'

  useEffect(() => {
    inputRef.current?.focus()
  }, [session.questionNumber])

  return (
    <main className="game-page page-shell zen-page">
      {fx && <div className="fx-layer" key={fx.id} data-kind={fx.kind} aria-hidden="true" />}
      <header className="game-header">
        <button className="back-button" onClick={onRequestQuit}>{t.game.quit}</button>
        <span className="game-mode-label">{modeLabel(session.mode, t)}</span>
        <strong className="global-timer">{t.records.duration(Math.ceil(remainingSeconds))}</strong>
      </header>
      <div
        className={`question-timer${isLow ? ' is-low' : ''}`}
        role="progressbar"
        aria-label={t.game.secondsRemaining(Math.ceil(remainingSeconds))}
        aria-valuemin={0}
        aria-valuemax={session.duration ?? 60}
        aria-valuenow={Math.ceil(remainingSeconds)}
      >
        <div style={{ width: `${progress}%` }} />
      </div>
      <section className="zen-score-line">
        <span>{t.game.score} <strong>{session.score.toLocaleString(localeFor(lang))}</strong></span>
        {!duelOpponent && !duelLeaderboard && (
          <span>{t.game.personalBest(bestScore.toLocaleString(localeFor(lang)))}</span>
        )}
        <span>{session.operations?.join('  ')}</span>
        <button className="button button-secondary skip-button" disabled={quitConfirm} onClick={onSkip}>{t.game.skip}</button>
      </section>
      {duelOpponent && (
        <section className="duel-score-band" aria-label={t.duel.scoreBand(
          session.score,
          duelOpponent.name,
          duelOpponent.score,
        )}>
          <span>{t.duel.scoreBand(session.score, duelOpponent.name, duelOpponent.score)}</span>
          <div
            role="img"
            aria-label={t.duel.scoreRatio}
            style={{
              background: `linear-gradient(to right, var(--g) 0%, var(--g) ${100 * session.score / Math.max(1, session.score + duelOpponent.score)}%, var(--h) ${100 * session.score / Math.max(1, session.score + duelOpponent.score)}%, var(--h) 100%)`,
            }}
          />
        </section>
      )}
      {duelLeaderboard && (
        <section className="duel-leaderboard" aria-label={t.duel.rankHeading(duelLeaderboard.rank, duelLeaderboard.total)}>
          <strong>{t.duel.rankHeading(duelLeaderboard.rank, duelLeaderboard.total)}</strong>
          <div>
            {duelLeaderboard.players.map((player) => (
              <span
                className={`duel-leader-chip duel-slot-${player.slot}${player.own ? ' is-own' : ''}`}
                key={player.id}
                aria-current={player.own ? 'true' : undefined}
              >
                {player.name} <b>{player.score}</b>
              </span>
            ))}
          </div>
        </section>
      )}
      {duelNotice && <p className="duel-message" role="status">{duelNotice}</p>}
      <section className={`question-area zen-question-area${quitConfirm ? ' is-paused' : ''}`} data-fx={fx?.kind}>
        <Octo className="game-octo" mood={mood === 'sad' ? 'sad' : 'happy'} />
        <p className="question-count">{t.game.question(session.questionNumber)}</p>
        {session.streak >= 3 && (
          <span className="combo-badge" key={`combo-${fx?.id ?? 0}`}>{t.game.combo} ×{session.streak}</span>
        )}
        <h1 className="question-text" data-fx={fx?.kind}>
          {session.question.text} <span>=</span>
        </h1>
        <label className="visually-hidden" htmlFor="zen-answer">{t.game.answerLabel}</label>
        <input
          id="zen-answer"
          ref={inputRef}
          className="zen-answer-input"
          value={answer}
          onChange={(event) => onAnswerChange(sanitizeAnswerInput(event.target.value))}
          inputMode={isTouch ? 'none' : 'numeric'}
          autoComplete="off"
          placeholder="?"
          disabled={quitConfirm}
        />
        <p className="answer-feedback">{t.game.answerHint}</p>
        <NumericKeypad
          onDigit={(digit) => onAnswerChange(`${answer}${digit}`)}
          onBackspace={onBackspace}
          onClear={onClear}
          disabled={quitConfirm}
        />
        {fx?.kind === 'correct' && fx.points ? <span className="points-pop" key={`points-${fx.id}`} aria-hidden="true">+{fx.points}</span> : null}
      </section>
      {quitConfirm && (
        <div className="quit-overlay">
          <div className="quit-confirm" role="alertdialog" aria-modal="true" aria-labelledby="quit-question">
            <p id="quit-question">{t.game.quitQuestion}</p>
            <div>
              <button className="button button-primary" onClick={onQuit}>{t.game.confirmQuit}</button>
              <button className="button button-secondary" onClick={onContinue}>{t.game.continue}</button>
            </div>
          </div>
        </div>
      )}
    </main>
  )
}
