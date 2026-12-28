import {useEffect, useRef} from 'react'
import {Info, Mic, MicOff, PhoneOff, Square, TriangleAlert} from 'lucide-react'
import type {LiveVoiceState, UseLiveVoiceResult} from '../hooks/useLiveVoice'
import type {LiveNoticeAction} from '../lib/liveVoiceErrors'

const LABELS: Record<LiveVoiceState, string> = {
  idle: 'Ready',
  starting: 'Connecting',
  listening: 'Listening',
  transcribing: 'Listening',
  thinking: 'Thinking',
  speaking: 'Speaking',
  error: 'Unavailable',
}

const ACTION_LABELS: Record<LiveNoticeAction, string> = {
  retry: 'Try again',
  type: 'Type instead',
  signin: 'Sign in again',
  dismiss: 'OK',
}

const BAR_WEIGHTS = [0.55, 0.85, 1, 0.8, 0.5]

/** Live voice: the same small bar as in the web app, with moving level lines. */
export default function LiveVoiceBar({live, onSignIn}: {live: UseLiveVoiceResult; onSignIn: () => void}) {
  const {state, muted, notice, levelRef, stop} = live
  const bars = useRef<(HTMLSpanElement | null)[]>([])
  const now = useRef({state, muted})
  now.current = {state, muted}

  // The lines are moved directly, so the page does not draw again for every sound.
  useEffect(() => {
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let level = 0
    let raf = 0
    const frame = (time: number) => {
      const {state: s, muted: off} = now.current
      const working = s === 'thinking' || s === 'transcribing' || s === 'starting'
      const want =
        s === 'error' || (off && s === 'listening')
          ? 0.08
          : working
            ? calm ? 0.36 : 0.22 + 0.14 * (1 + Math.sin(time / 260))
            : Math.min(1, Math.sqrt(levelRef.current) * 1.35)
      level += (want - level) * (want > level ? 0.45 : 0.14)
      bars.current.forEach((bar, i) => {
        const wave = calm ? 0.5 : 0.72 + 0.28 * Math.sin(time / 150 + i * 1.1)
        if (bar) bar.style.transform = `scaleY(${Math.max(0.2, Math.min(1, 0.2 + level * BAR_WEIGHTS[i] * wave))})`
      })
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [levelRef])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') stop()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [stop])

  function onAction(action: LiveNoticeAction) {
    if (action === 'retry') void live.retry()
    else if (action === 'dismiss') live.dismissNotice()
    else {
      stop()
      if (action === 'signin') onSignIn()
    }
  }

  const isMicOff = muted && state === 'listening'
  const isAnswering = state === 'thinking' || state === 'speaking' || state === 'transcribing'
  const text =
    state === 'speaking' && live.replyText
      ? live.replyText
      : live.youText
        ? `“${live.youText}”`
        : live.replyText ||
          (isMicOff ? 'Your microphone is off' : state === 'error' ? 'See the message above' : state === 'starting' ? 'Starting the microphone…' : 'Just start talking')

  return (
    <div
      className="al-live al-rise"
      role="region"
      aria-label="Live voice"
      data-state={isMicOff ? 'off' : state}
      onPointerDown={() => {
        // If the browser paused the sound, a click brings it back.
        if (notice?.code === 'audio-paused') void live.resumeAudio()
      }}
    >
      {notice && (
        <div className={notice.kind === 'error' ? 'al-note al-note--error' : 'al-note'} role={notice.kind === 'info' ? 'status' : 'alert'}>
          {notice.kind === 'info' ? <Info aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />}
          <div className="al-live__notice">
            <strong>{notice.title}</strong>
            <span>{notice.message}</span>
            {notice.actions.length > 0 && (
              <div>
                {notice.actions.map((action) => (
                  <button key={action} type="button" className="al-btn al-btn--small" onClick={() => onAction(action)}>
                    {ACTION_LABELS[action]}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <div className="al-live__bar">
        <span className="al-live__levels" aria-hidden="true">
          {BAR_WEIGHTS.map((_, i) => (
            <span
              key={i}
              ref={(el) => {
                bars.current[i] = el
              }}
            />
          ))}
        </span>
        <span className="al-live__text">
          <strong aria-live="polite">{isMicOff ? 'Mic off' : LABELS[state]}</strong>
          <span title={text}>{text}</span>
        </span>
        <button
          type="button"
          className="al-icon-btn"
          onClick={live.toggleMute}
          aria-pressed={muted}
          disabled={state === 'error' || state === 'starting'}
          title={muted ? 'Turn microphone on' : 'Turn microphone off'}
          aria-label={muted ? 'Turn microphone on' : 'Turn microphone off'}
        >
          {muted ? <MicOff aria-hidden="true" /> : <Mic aria-hidden="true" />}
        </button>
        {isAnswering && (
          <button type="button" className="al-icon-btn" onClick={live.interrupt} title="Stop the answer" aria-label="Stop the answer">
            <Square className="al-live__stop" aria-hidden="true" />
          </button>
        )}
        <button type="button" className="al-icon-btn al-live__end" onClick={stop} title="End live voice" aria-label="End live voice">
          <PhoneOff aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
