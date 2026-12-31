import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { calloutAt, TOUR_STEPS, union, type Box } from '../lib/tour'
import styles from './Tour.module.css'
import { localRect, viewport } from '../lib/uiScale'
import { createLiquid, type Liquid, type Rect } from '../lib/tourLiquid'

/** The guided tour: a modal <dialog> (focus trap and Escape come with it), one
 *  spotlight cut-out, and a callout that travels between steps as liquid (a fade
 *  under reduced motion or without WebGL; a click or Enter skips a flight). Seen
 *  is remembered per account in this browser; `?tour` shows it again. */
export function Tour({ userId }: { userId: string }) {
  const key = `guide.tourSeen:${userId}`
  const [open, setOpen] = useState(() => {
    if (new URLSearchParams(location.search).has('tour')) return true
    try { return localStorage.getItem(key) === null } catch { return false }
  })
  const [at, setAt] = useState(0)
  const [flying, setFlying] = useState(false)
  const [dim, setDim] = useState(false)
  const [box, setBox] = useState<Box | null>(null)
  const [pos, setPos] = useState({ left: 0, top: 0 })
  const dialog = useRef<HTMLDialogElement>(null)
  const call = useRef<HTMLDivElement>(null)
  const next = useRef<HTMLButtonElement>(null)
  const bodyCanvas = useRef<HTMLCanvasElement>(null)
  const ribbonCanvas = useRef<HTMLCanvasElement>(null)
  const liquid = useRef<Liquid | null>()
  const shown = useRef<Rect | null>(null) // where the callout last stood: the next flight starts there
  const skip = useRef(() => {})
  const step = TOUR_STEPS[at]
  const last = at === TOUR_STEPS.length - 1

  useLayoutEffect(() => {
    if (!open) return
    const d = dialog.current!, c = call.current!
    if (!d.open) d.showModal() // before measuring: a closed dialog has no size

    function measure() {
      const found = union(Array.from(document.querySelectorAll(`[data-tour="${step.target}"]`), localRect).filter(r => r.width > 0 && r.right > 0 && r.left < viewport().w))
      const card = { ...calloutAt(found, c.offsetWidth, c.offsetHeight, viewport().w, viewport().h), width: c.offsetWidth, height: c.offsetHeight }
      return { found, card }
    }
    function place({ found, card }: ReturnType<typeof measure>) {
      setBox(found)
      setPos({ left: card.left, top: card.top })
      shown.current = card
    }
    function land() {
      liquid.current?.stop()
      skip.current = () => {}
      place(measure()) // again: the nav's entrance may have moved the control meanwhile
      setDim(false)
      setFlying(false)
    }

    let late: ReturnType<typeof setTimeout> | undefined
    liquid.current ??= createLiquid(bodyCanvas.current!, ribbonCanvas.current!)
    if (liquid.current && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const { found, card } = measure()
      setFlying(true)
      setDim(true) // the highlight stays put until the drop gets there
      skip.current = land
      d.focus() // the focused button is about to be hidden
      liquid.current.travel({
        from: shown.current,
        // a step whose control is not on screen grows from the callout's own middle
        control: found ?? { left: card.left + card.width / 2 - 26, top: card.top + card.height / 2 - 26, width: 52, height: 52 },
        card, step: at,
        onArrive: () => { setBox(found); setDim(false) },
        onDone: land,
      })
    } else {
      land()
      late = setTimeout(() => place(measure()), 600)
    }

    addEventListener('resize', land)
    return () => { clearTimeout(late); removeEventListener('resize', land); liquid.current?.stop() }
  }, [open, at, step])

  useEffect(() => { if (open && !flying) next.current?.focus() }, [open, at, flying])

  if (!open) return null

  function end() {
    try { localStorage.setItem(key, '1') } catch { /* not remembered; shows again */ }
    setOpen(false)
  }

  return (
    <dialog
      ref={dialog} tabIndex={-1} className={styles.tour} aria-labelledby="tour-title" aria-describedby="tour-body" onClose={end}
      onClick={() => skip.current()}
      onKeyDown={e => { if (flying && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); skip.current() } }}
    >
      <div
        className={`${styles.spot} ${dim ? styles.dark : ''}`} aria-hidden="true"
        style={box
          ? { transform: `translate(${box.left - 8}px, ${box.top - 8}px)`, width: box.width + 16, height: box.height + 16 }
          : { transform: 'translate(50vw, 50vh)', width: 0, height: 0 }}
      />
      <canvas ref={bodyCanvas} className={styles.liquid} aria-hidden="true" />
      <canvas ref={ribbonCanvas} className={styles.liquid} aria-hidden="true" />
      {/* a click on the callout is its own, never a skip (the button that starts a flight bubbles here) */}
      <div className={`${styles.place} ${flying ? styles.away : ''}`} style={pos} ref={call} onClick={e => e.stopPropagation()}>
        <div key={at} className={styles.call}>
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
            <button type="button" className={styles.btn} disabled={at === 0} onClick={() => setAt(at - 1)}>Back</button>
            <button type="button" ref={next} className={`${styles.btn} ${styles.go}`} onClick={() => (last ? end() : setAt(at + 1))}>
              {last ? 'Done' : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  )
}
