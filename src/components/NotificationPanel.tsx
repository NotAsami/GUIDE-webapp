/**
 * TRANSMISSIONS — everything the DM sent this character. A drawer on a normal
 * screen, a bottom sheet on a phone, and on a very wide screen a column that
 * stays open beside the game (no scrim).
 */
import { useEffect, useRef, useState } from 'react'
import { describe, type NoticeCategory } from '../lib/notificationView'
import type { Notification } from '../lib/notifications'
import type { SentVoiceMsg } from '../lib/voice'
import styles from './NotificationPanel.module.css'

const TABS: [NoticeCategory | 'all', string][] = [['all', 'All'], ['loot', 'Loot'], ['effects', 'Effects'], ['messages', 'Messages']]

const dayLabel = (d: Date) =>
  d.toDateString() === new Date().toDateString() ? 'Today' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'long' })

interface Props {
  items: Notification[]
  pinned: boolean
  /** Arrive with this send's row already open. */
  focusMid?: string
  onRead: (id: string) => void
  onReadAll: () => void
  onOpen: (msg: SentVoiceMsg) => void
  onClose: () => void
}

export function NotificationPanel({ items, pinned, focusMid, onRead, onReadAll, onOpen, onClose }: Props) {
  const [tab, setTab] = useState<NoticeCategory | 'all'>('all')
  const [open, setOpen] = useState<string | null>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const focused = items.find(n => !!focusMid && n.msg.mid === focusMid)?.id

  useEffect(() => { if (focused) { setOpen(focused); onRead(focused) } }, [focused, onRead])
  // A pinned column is part of the screen; only the drawer takes focus and Escape.
  useEffect(() => {
    if (pinned) return
    closeRef.current?.focus()
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [pinned]) // eslint-disable-line react-hooks/exhaustive-deps

  const rows = items.map(n => ({ n, v: describe(n.msg) })).filter(r => tab === 'all' || r.v.cat === tab)

  return (
    <>
      {!pinned && <button type="button" className={styles.scrim} aria-label="Close history" tabIndex={-1} onClick={onClose} />}
      <aside className={pinned ? `${styles.panel} ${styles.pinned}` : styles.panel} aria-label="Transmissions">
        <header className={styles.head}>
          <div>
            <div className={styles.eyebrow}>G.U.I.D.E. <b>//</b> {pinned ? 'Pinned' : 'History'}</div>
            <h2 className={styles.heading}>Transmissions</h2>
          </div>
          <button type="button" ref={closeRef} className={styles.close} aria-label="Close history" onClick={onClose}>
            <i className="fa-solid fa-xmark" aria-hidden="true" />
          </button>
        </header>
        <div className={styles.tabs}>
          {TABS.map(([key, label]) => (
            <button type="button" key={key} className={styles.tab} aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</button>
          ))}
        </div>
        <div className={styles.list}>
          {!rows.length && <p className={styles.empty}>Nothing received yet.</p>}
          {rows.map(({ n, v }, i) => {
            const day = dayLabel(n.at)
            const expanded = open === n.id
            return (
              <div key={n.id}>
                {(!i || dayLabel(rows[i - 1].n.at) !== day) && <div className={styles.day}>{day}</div>}
                <button
                  type="button" aria-expanded={v.to ? expanded : undefined}
                  className={[styles.row, styles[v.tone], !n.read && styles.unread].filter(Boolean).join(' ')}
                  onClick={() => { setOpen(expanded ? null : n.id); if (!n.read) onRead(n.id) }}
                >
                  <span className={styles.rowTop}>
                    <span className={styles.title}>{v.title}{!n.read && <span className="sr-only"> (unread)</span>}</span>
                    <time className={styles.time} dateTime={n.at.toISOString()}>{n.at.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</time>
                  </span>
                  <span className={v.named ? styles.name : styles.body} style={{ color: v.nameColor }}>{v.body}</span>
                </button>
                {expanded && v.to && (
                  <div className={styles.more}>
                    <button type="button" className={styles.cut} onClick={() => onOpen(n.msg)}><span>Open {v.toLabel} →</span></button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
        <footer className={styles.foot}>
          <button type="button" className={`${styles.cut} ${styles.ghost}`} onClick={onReadAll} disabled={items.every(n => n.read)}>
            <span>Mark all as read</span>
          </button>
        </footer>
      </aside>
    </>
  )
}
