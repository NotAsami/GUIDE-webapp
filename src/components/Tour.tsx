import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { calloutAt, TOUR_STEPS, union, type Box } from '../lib/tour'
import styles from './Tour.module.css'
import { localRect, viewport } from '../lib/uiScale'

/** The guided tour: a modal <dialog> (focus trap and Escape come with it), one
 *  spotlight cut-out, and a callout. Seen is remembered per account in this
 *  browser; `?tour` shows it again. */
export function Tour({ userId }: { userId: string }) {
  const key = `guide.tourSeen:${userId}`
  const [open, setOpen] = useState(() => {
    if (new URLSearchParams(location.search).has('tour')) return true
    try { return localStorage.getItem(key) === null } catch { return false }
  })
  const [[at, dir], setStep] = useState<[number, 1 | -1]>([0, 1])
  const [box, setBox] = useState<Box | null>(null)
  const [pos, setPos] = useState({ left: 0, top: 0 })
  const dialog = useRef<HTMLDialogElement>(null)
  const call = useRef<HTMLDivElement>(null)
  const next = useRef<HTMLButtonElement>(null)
  const step = TOUR_STEPS[at]
  const last = at === TOUR_STEPS.length - 1

  useEffect(() => { if (open) dialog.current?.showModal() }, [open])

  useLayoutEffect(() => {
    if (!open) return
    function measure() {
      const found = union(Array.from(document.querySelectorAll(`[data-tour="${step.target}"]`), localRect).filter(r => r.width > 0 && r.right > 0 && r.left < viewport().w))
      setBox(found)
      const c = call.current!
      setPos(calloutAt(found, c.offsetWidth, c.offsetHeight, viewport().w, viewport().h))
    }
    measure()
    next.current?.focus()
    const late = setTimeout(measure, 600)   // the nav's entrance may still be moving on step one
    addEventListener('resize', measure)
    return () => { clearTimeout(late); removeEventListener('resize', measure) }
  }, [open, step])

  if (!open) return null

  function end() {
    try { localStorage.setItem(key, '1') } catch { /* not remembered; shows again */ }
    setOpen(false)
  }

  return (
    <dialog ref={dialog} className={styles.tour} aria-labelledby="tour-title" aria-describedby="tour-body" onClose={end}>
      <div
        className={styles.spot} aria-hidden="true"
        style={box
          ? { transform: `translate(${box.left - 8}px, ${box.top - 8}px)`, width: box.width + 16, height: box.height + 16 }
          : { transform: 'translate(50vw, 50vh)', width: 0, height: 0 }}
      />
      <div className={styles.place} style={pos} ref={call}>
        <div key={at} className={`${styles.call} ${dir < 0 ? styles.fromLeft : ''}`}>
          <div className={styles.kicker}>
            <span>Orientation</span>
            <span>{String(at + 1).padStart(2, '0')} / {String(TOUR_STEPS.length).padStart(2, '0')}</span>
          </div>
          <h2 id="tour-title" className={styles.title}>{step.title}</h2>
          <p id="tour-body" className={styles.body}>{step.body}</p>
          <div className={styles.dots} aria-hidden="true">
            {TOUR_STEPS.map((s, i) => <i key={s.target} className={i === at ? styles.on : undefined} />)}
          </div>
          <div className={styles.row}>
            <button type="button" className={styles.btn} onClick={end}>End</button>
            <button type="button" className={styles.btn} disabled={at === 0} onClick={() => setStep([at - 1, -1])}>Back</button>
            <button type="button" ref={next} className={`${styles.btn} ${styles.go}`} onClick={() => (last ? end() : setStep([at + 1, 1]))}>
              {last ? 'Done' : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  )
}
