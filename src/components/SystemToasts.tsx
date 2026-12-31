/**
 * Player-side system toasts — the receiving end of the G.U.I.D.E. voice channel
 * (lib/voice.ts). What each one says is lib/notificationView.ts, shared with the
 * history panel.
 *
 * Mounted once in Layout with the bound character's id; messages targeted at
 * another PC are ignored client-side ('all' passes). RollToast lives bottom-right,
 * this layer sits centre-right.
 */

import { useEffect, useRef, useState } from 'react'
import { useGuideVoice, ALL_PARTY, type SentVoiceMsg } from '../lib/voice'
import { useFoundryMessages } from '../lib/foundry'
import { describe } from '../lib/notificationView'
import { chime } from '../lib/chime'
import styles from './SystemToasts.module.css'

const SHOW_MS = 6000
/** Must cover the toastOut animation (420ms) so the node isn't removed mid-slide. */
const OUT_MS = 440
/** More than this on screen and the rest wait in the history. */
const MAX = 3

interface Toast { id: string; msg: SentVoiceMsg }

interface Props {
  characterId: string
  /** A send arrived: the history has a new row. */
  onArrive: () => void
  /** Open the screen it is about. */
  onOpen: (msg: SentVoiceMsg) => void
  onHistory: (msg?: SentVoiceMsg) => void
}

export function SystemToasts({ characterId, onArrive, onOpen, onHistory }: Props) {
  const [toasts, setToasts] = useState<Toast[]>([])

  /** One queue, however the message arrived. */
  function push(msg: SentVoiceMsg) {
    // Quieter than a roll's: an item arriving or a creature dropping is news,
    // not something waiting on an answer.
    chime('notice')
    setToasts(prev => [{ id: crypto.randomUUID(), msg }, ...prev])
  }

  useGuideVoice(msg => {
    if (msg.target !== ALL_PARTY && msg.target !== characterId) return
    push(msg)
    onArrive()
  })

  /* THE BATTLEMAP TELLS THE TABLE. A creature dropping is the one Foundry event
     every player wants and none of them can see. It is a moment, not a send, so
     it is not in the history. */
  useFoundryMessages(msg => {
    if (msg.kind !== 'downed') return
    push({ kind: 'notice', target: ALL_PARTY, message: `${msg.name} slain.`, tone: 'normal' })
  })

  const drop = (id: string) => setToasts(prev => prev.filter(t => t.id !== id))
  const more = toasts.length - MAX

  if (!toasts.length) return null

  return (
    <div className={styles.layer} aria-live="polite">
      {toasts.slice(0, MAX).map(t => (
        <ToastCard key={t.id} msg={t.msg} onGone={() => drop(t.id)} onOpen={onOpen} onHistory={onHistory} />
      ))}
      {more > 0 && (
        <button type="button" className={styles.more} onClick={() => { setToasts([]); onHistory() }}>
          <span>+{more} more // open history</span>
        </button>
      )}
    </div>
  )
}

function ToastCard({ msg, onGone, onOpen, onHistory }: {
  msg: SentVoiceMsg
  onGone: () => void
  onOpen: Props['onOpen']
  onHistory: Props['onHistory']
}) {
  const v = describe(msg)
  const [held, setHeld] = useState(false) // under the pointer or focus: don't leave
  const [out, setOut] = useState(false)
  const gone = useRef(onGone)
  gone.current = onGone

  useEffect(() => {
    if (held) return
    const t = window.setTimeout(() => setOut(true), SHOW_MS)
    return () => window.clearTimeout(t)
  }, [held])
  useEffect(() => {
    if (!out) return
    const t = window.setTimeout(() => gone.current(), OUT_MS)
    return () => window.clearTimeout(t)
  }, [out])

  // A plain message has no screen of its own; one that was never filed (the
  // Foundry notice) has nowhere to go at all.
  const go = v.to ? () => onOpen(msg) : msg.mid ? () => onHistory(msg) : null

  return (
    <div
      className={[styles.toast, styles[v.tone], out && styles.out].filter(Boolean).join(' ')}
      onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}
    >
      <div className={styles.tag}>{v.tag} <b>//</b> {v.where}</div>
      <div className={styles.msg}>
        {v.before}{v.name && <span className={styles.name} style={{ color: v.nameColor }}>{v.name}</span>}{v.after}
      </div>
      {go && (
        <button type="button" className={styles.go} onClick={() => { gone.current(); go() }}>
          {v.to ? `Open ${v.toLabel} →` : 'Read in history →'}
        </button>
      )}
      <button type="button" className={styles.close} aria-label="Dismiss" onClick={() => gone.current()}>
        <i className="fa-solid fa-xmark" aria-hidden="true" />
      </button>
    </div>
  )
}
