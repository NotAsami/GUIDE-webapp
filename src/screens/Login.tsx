import { FormEvent, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { TitleScene } from '../components/TitleScene'
import styles from './Login.module.css'

/** Seconds the resend button stays shut after a link goes out. Supabase
 *  rate-limits the OTP endpoint anyway; this makes the wait visible instead of
 *  spending it on a request that comes back refused. */
const RESEND_COOLDOWN = 30

/** What the public page says the codex is. Players read it, so it stays inside
 *  what they may know. */
const ABOUT = [
  ['Your character, live', 'Health, gear, spells and notes are in one place. You and your DM see the same numbers.'],
  ['Every number explained', 'Open a roll and see what added to it.'],
  ['Run by your DM', 'New items, levels, handouts, shops and loot appear on your screen.'],
  ['Ready for your table', 'Spells, items and species from the SRD 5.2 rules are included.'],
]

/** A refusal shakes the card once per refusal (in px, over --dur-shake). */
const SHAKE = [0, -10, 10, -6, 6, -3, 0].map(x => ({ transform: `translateX(${x}px)` }))
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export function Login() {
  const { session, signInWithEmail, loading } = useAuth()
  const nav = useNavigate()
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  // The title comes first; "Establish link" slides to the form, "Back" slides
  // back. `dir` is the way the last move travelled, so the new pane enters from it.
  const [view, setView] = useState<'title' | 'form'>('title')
  const [dir, setDir] = useState<1 | -1>(1)
  const card = useRef<HTMLFormElement>(null)
  const go = (to: 'title' | 'form') => { setDir(to === 'form' ? 1 : -1); setView(to) }

  useEffect(() => {
    if (!loading && session) nav('/', { replace: true })
  }, [loading, session, nav])

  useEffect(() => {
    if (cooldown <= 0) return
    const id = setInterval(() => setCooldown(s => Math.max(0, s - 1)), 1000)
    return () => clearInterval(id)
  }, [cooldown])

  async function send() {
    setBusy(true)
    setError(null)
    const { error: err } = await signInWithEmail(email.trim())
    setBusy(false)
    if (err) {
      setError(err.message)
      if (!reducedMotion()) card.current?.animate(SHAKE, { duration: 360, easing: 'ease-out' })
    } else { setSent(true); setCooldown(RESEND_COOLDOWN) }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    await send()
  }

  return (
    <>
      <TitleScene dim={view === 'form' || sent} />
      <div className="scanlines" />
      <div className="vignette" />

      <div className={`${styles.telemetry} ${styles.telTop}`} aria-hidden="true">
        <span><b>G.U.I.D.E.</b> &nbsp;//&nbsp; Auth gate</span>
        <span><i>{sent ? 'link sent' : 'link closed'}</i></span>
      </div>

      {view === 'title' && !sent ? (
        <main className={styles.landing}>
          <div className={styles.hero}>
            <div className={`${styles.title} ${dir < 0 ? styles.fromLeft : ''}`}>
              <h1 className={styles.word}>G.U.I.D.E.</h1>
              <div className={styles.status}>Relay open · awaiting link<span className={styles.cur} aria-hidden="true" /></div>
              <button type="button" className={`${styles.submit} ${styles.establish}`} onClick={() => go('form')} autoFocus>
                Establish link
              </button>
            </div>
            <a className={`${styles.linkBtn} ${styles.more}`} href="#about">About the codex ↓</a>
          </div>
          <section id="about" className={styles.about} aria-labelledby="about-title">
            <h2 id="about-title">A character codex for your D&amp;D campaign</h2>
            <p className={styles.lead}>
              G.U.I.D.E. Codex keeps your character in a fantasy-cyberpunk terminal. Players use it during
              and between sessions. The DM runs the campaign from a separate console.
            </p>
            <ul>
              {ABOUT.map(([title, body]) => <li key={title}><h3>{title}</h3><p>{body}</p></li>)}
            </ul>
            <p className={styles.credits}>
              Includes material from the System Reference Document 5.2 by Wizards of the Coast LLC (CC BY 4.0).
              Icons from game-icons.net (CC BY 3.0).
            </p>
          </section>
        </main>
      ) : (
      <div className={`${styles.wrap} ${styles.pane}`}>
        <form ref={card} onSubmit={onSubmit} className={`${styles.card} ${sent ? styles.dispatched : ''}`}>
          {!sent && (
            <>
              <div className={styles.kicker}>
                <span />
                Neural authentication
                <span />
              </div>
              <h1 className={styles.brand}>G.U.I.D.E.</h1>
              <div className={styles.brandSub}>CODEX</div>
              <div className={styles.divider} aria-hidden="true"><i /><span /><i /></div>
            </>
          )}

          {/* RESOLVING. `loading` means supabase is still answering whether this
              browser already has a session — and if it does, the effect above
              navigates away. Painting the live form through that window offers
              a field that is about to be yanked, so the frame stands and only
              the parts that could change wait. */}
          {loading ? (
            <div aria-busy="true" style={{ display: 'flex', flexDirection: 'column' }}>
              <span className="sk" style={{ display: 'block', width: 118, height: 9 }} />
              <span className="sk" style={{ display: 'block', width: '100%', height: 48, marginTop: 14, border: '1px solid color-mix(in srgb, var(--beige-dim) 40%, transparent)' }} />
              <span className="sk" style={{ display: 'block', width: '82%', height: 11, marginTop: 14 }} />
              <span className="sk" style={{ display: 'block', width: '100%', height: 48, marginTop: 22, border: '1px solid color-mix(in srgb, var(--cyan-dim) 45%, transparent)' }} />
            </div>
          ) : sent ? (
            <div className={styles.sent}>
              <div className={styles.hex} aria-hidden="true"><span>✓</span></div>
              <div className={styles.sentTitle}>Link dispatched</div>
              <div className={styles.chip}>{email}</div>
              <p className={styles.sentBody}>
                Open it in <b>this browser</b> — the link binds the session to the window it is
                opened in, and it works once.
              </p>
              {error && (
                <div className={styles.err} role="alert" style={{ width: '100%' }}>
                  <div className={styles.errTitle}>Resend refused</div>
                  <p className={styles.errRaw}>{error}</p>
                </div>
              )}
              {/* THE TWO WAYS BACK OUT. Before this, `sent` was the end of the
                  road: a mistyped address meant reloading the page. */}
              <div className={styles.sentFoot}>
                <button
                  type="button" className={styles.linkBtn}
                  disabled={busy || cooldown > 0}
                  onClick={() => { void send() }}
                >
                  {cooldown > 0 ? `Send again in ${cooldown}s` : busy ? 'Sending…' : 'Send again'}
                </button>
                <button
                  type="button" className={styles.linkBtn}
                  onClick={() => { setSent(false); setError(null); setCooldown(0) }}
                >
                  Use another address
                </button>
              </div>
            </div>
          ) : (
            <>
              <label htmlFor="login-email" className={`${styles.label} ${error ? styles.bad : ''}`}>
                Registered address
              </label>
              <input
                id="login-email"
                className={`${styles.input} ${error ? styles.bad : ''}`}
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
                autoFocus
                disabled={busy}
                placeholder="you@example.com"
              />
              {error ? (
                <div className={styles.err} role="alert">
                  <div className={styles.errTitle}>Transmission refused</div>
                  <p className={styles.errBody}>The relay would not take that address.</p>
                  <p className={styles.errRaw}>{error}</p>
                </div>
              ) : (
                <p className={styles.help}>
                  No password. A one-time link arrives by mail and opens the codex on the spot.
                </p>
              )}
              <button type="submit" className={styles.submit} disabled={busy || !email}>
                {busy ? (
                  <>Transmitting<span className={styles.dots} aria-hidden="true"><i /><i /><i /></span></>
                ) : 'Transmit link'}
              </button>
              <div className={styles.foot}>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <rect x="4" y="10" width="16" height="11" rx="1" />
                  <path d="M8 10V7a4 4 0 0 1 8 0v3" />
                </svg>
                Open the link in this browser
              </div>
              <button type="button" className={`${styles.linkBtn} ${styles.back}`} onClick={() => go('title')}>
                Back
              </button>
            </>
          )}
        </form>
      </div>
      )}
    </>
  )
}
