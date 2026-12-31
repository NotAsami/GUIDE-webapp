/**
 * Roll Context Panel — the post-roll receipt rail. Every die, every modifier,
 * every contributor, and every contribution the engine had to drop.
 *
 * THE SPLIT THIS PANEL EXISTS TO DRAW (§7, §32):
 *
 *   RESOLVED   the engine decided it applies → a breakdown line, never a control
 *   UNRESOLVED only a human knows            → a toggle, showing its FORMULA
 *
 * A conditional contribution is never pre-rolled. Showing `1d6 [6]` before the
 * player decides whether the creature was judged puts a thumb on that decision —
 * the reason is ordering, not entropy. So an unresolved rider shows what it
 * WOULD roll, and rolls only when the player says it applies.
 *
 * ONCE ROLLED, IT LOCKS. Toggling it off and on again reuses the same value and
 * the roll button is gone (§8 #2) — reopening the panel must never be a free
 * reroll, or the honesty above is worthless.
 *
 * A DIE, THOUGH, CAN BE REROLLED. That is not a contradiction of the lock: the
 * lock is about the panel never silently re-rolling on its own, and a reroll is
 * the player deliberately spending something (Lucky, Portent, a house rule) and
 * saying so. It shows as rerolled, keeps the face it first had, and every total
 * above it moves. A locked rider's dice and a dropped die are both refused.
 *
 * State lives in the shared roll log, so a rider answered here is answered
 * everywhere. Fold state is local: it is how you are reading the list, not part
 * of the roll.
 */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useContext } from 'react'
import type { CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { useRollLog, type RollEntry } from '../lib/rolls'
import { sendFoundry } from '../lib/foundry'
import { damageAmounts } from '../lib/foundryDamage'
import { cssVar, rollCard } from '../lib/foundryChat'
import { chimeEnabled, setChimeEnabled } from '../lib/chime'
import { ScopeContext } from '../lib/markdown'
import { rolledDiceTerms } from '../lib/engine'
import { Prose, Inline } from '../lib/markdown'
import { colorOf } from '../lib/palette'
import type { CharacterRow, ShardTree } from '../lib/database.types'
import {
  armedIdsOf, askSections, catalogView, lineViews, openAsks, patchRiders, pickedOf,
  picksAllowed, picksTaken, rerollAt, rerollD20, rerollDamage, rerollsOf,
  headlineLine, releaseIdsOf, resolvedOf, riderAmount, riderViews, rollTotals, sourceGroups,
  type CatalogView, type Die, type DieAddr, type RiderView, type RollLineView,
} from '../lib/rollView'
import { burstClock, entryClock, natOf, SETTLE, type LineClock } from '../lib/resolve'
import styles from './RollContextPanel.module.css'
import { useTip, tipProps, type ShowTip } from './Tip'
import { Icon } from './Icon'
import { Val, useResolveClock } from './Resolve'

const cx = (...v: (string | false | undefined)[]) => v.filter(Boolean).join(' ')

/** The custom properties a damage-tinted element carries.
 *
 *  The stylesheet knows no damage types — it reads `var(--dt, <fallback>)` — so
 *  this is the single point where a type becomes a colour on this screen, and it
 *  shares lib/palette.ts with the `[text]{radiant}` prose syntax. An unknown
 *  type yields nothing and the fallback stands, which is why the map returning
 *  null matters more than it looks. */
function dt(type: string | undefined): CSSProperties | undefined {
  const c = type ? colorOf(type.toLowerCase()) : null
  if (!c) return undefined
  return { '--dt': c, '--dt-edge': `color-mix(in srgb, ${c} 45%, transparent)` } as CSSProperties
}

const FLAG_ICON: Record<string, string> = {
  ADVANTAGE: 'fa-angles-up', DISADVANTAGE: 'fa-angles-down', CRIT: 'fa-burst',
}

const stamp = (at: number) =>
  new Date(at).toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })

/** "+ 2" / "− 4", with a real minus and a space — a modifier list is read, not
 *  computed, and "-4" jammed against a label is where the sign gets missed. */
const sgn = (n: number) => `${n < 0 ? '−' : '+'} ${Math.abs(n)}`

/* ---------------- the rail ---------------- */

export function RollContextPanel({ onClose, character, shardTrees, onAnswerArmed, onAdvanceTurn, turnState, onOffer }: {
  onClose: () => void
  character?: CharacterRow | null
  shardTrees?: Record<string, ShardTree>
  /** HELD's release tap: answering spends a hold, undo puts it back. Absent =
   *  the panel renders held riders read-only, which is what a surface with no
   *  character to write to honestly is. */
  onAnswerArmed?: (ids: string[], at: string | null) => void
  /** Advancing a turn. Absent = no character to write to, so the control is not
   *  offered at all rather than offered and inert. */
  onAdvanceTurn?: () => void
  /** What is on a timer, for the button's subtitle — a tracker that does not say
   *  what it is tracking is a button you press hopefully. */
  turnState?: { running: number; ticking: number }
  /** A trigger's offer answered — Use presses the feature, false dismisses it.
   *  Absent = no character to press for, and the offer reads as a line only. */
  onOffer?: (entry: RollEntry, use: boolean) => void
}) {
  const { rolls, updateRoll, clear } = useRollLog()
  const [folded, setFolded] = useState<Set<string>>(new Set())
  const [chimeOn, setChime] = useState(chimeEnabled)
  const { showTip, layer: tipLayer } = useTip()
  // The whole entry, not just its subject: the sheet's "Interacts With" block is
  // this roll's riders — the app's honest answer to the mockup's authored list.
  const [cat, setCat] = useState<RollEntry | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)


  // A roll that arrives while the panel is open animates in and pulls the body
  // back to the top — a new roll below the fold is a roll you did not see.
  const newestId = rolls[0]?.id
  const seen = useRef<string | undefined>(newestId)
  const [fresh, setFresh] = useState<string | null>(null)
  useEffect(() => {
    if (!newestId || seen.current === newestId) return
    seen.current = newestId
    setFresh(newestId)
    bodyRef.current?.scrollTo({ top: 0 })
  }, [newestId])

  /* SEEING IT SETTLES IT. Being in the open panel is having been shown every
     entry in it, so nothing here still counts toward the nav badge afterwards —
     including an ask the player left switched off, because leaving it off is an
     answer ("it missed"). Anything else pulses at someone who is already done. */
  useEffect(() => {
    for (const r of rolls) if (!r.acked) updateRoll(r.id, { acked: true })
  }, [rolls, updateRoll])

  // Escape backs OUT one layer at a time: the catalog sheet first, the rail only
  // once nothing is covering it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (cat) setCat(null); else onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [cat, onClose])

  const toggleFold = (id: string) =>
    setFolded(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })

  const allFolded = rolls.length > 0 && rolls.every(r => folded.has(r.id))

  /** Patch riders inside one entry — always as ONE write, however many. Two
   *  calls in a row would each rebuild the list from the same pre-patch entry
   *  and the second would win; see patchRiders. */
  function patchMany(entry: RollEntry, patches: { index: number; patch: Partial<RiderView['rider']> }[]) {
    updateRoll(entry.id, { riderGroups: patchRiders(entry, patches) })
  }

  const catView = cat ? catalogView(character ?? null, cat.subject, shardTrees) : null
  // CONSUMED-NESS IS DERIVED, never stored twice: a rider carries the armed id,
  // and still-armed means the id is still in the queue. One record answers it on
  // every surface, including one consumed on another device.
  const stillArmed = useMemo(
    () => new Set(((character?.resources as { graph?: { armed?: { id: string; spent?: string }[] } } | undefined)
      ?.graph?.armed ?? []).filter(m => !m.spent).map(m => m.id)),
    [character],
  )

  return createPortal(
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Roll Context">
      <div className={styles.scrim} onClick={onClose} aria-hidden="true" />
      <aside className={styles.rail}>
        <header className={styles.head}>
          <span className={styles.eyebrow}>G.U.I.D.E.</span>
          <h1 className={styles.title}>Roll Context</h1>
          <span className={styles.live}><span className={styles.dot} />Live</span>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Close">
            <i className="fa-solid fa-xmark" />
          </button>
        </header>

        <div className={styles.sub}>
          <span>{rolls.length} {rolls.length === 1 ? 'roll' : 'rolls'}</span>
          <span className={styles.sep} />
          <button type="button" disabled={!rolls.length}
            onClick={() => setFolded(allFolded ? new Set() : new Set(rolls.map(r => r.id)))}>
            {allFolded ? 'Expand all' : 'Collapse all'}
          </button>
          <button type="button" disabled={!rolls.length} onClick={clear}>Clear</button>
          {/* THE SOUND, AND THE WAY OUT OF IT. It exists because a roll can now
              be asked for from Foundry with this tab behind it; a player at the
              table with the app in front of them may want none of it, and a
              notification you cannot switch off is a worse feature than no
              notification. Per device, not per character. */}
          <button type="button" onClick={() => { setChime(!chimeOn); setChimeEnabled(!chimeOn) }}
            title={chimeOn ? 'Sound on — click to mute' : 'Muted — click for sound'}
            aria-label={chimeOn ? 'Mute notifications' : 'Unmute notifications'}>
            <i className={`fa-solid ${chimeOn ? 'fa-volume-high' : 'fa-volume-xmark'}`} />
          </button>
        </div>

        {/* ADVANCE TURN lives here because this is where its RESULT lands — a
            poison's 1d6 arrives as a rider the player rolls, in the panel they
            are already looking at, rather than as a number the app rolled for
            them somewhere else. */}
        {onAdvanceTurn && (
          <div className={styles.turnBar}>
            <button type="button" className={styles.turnBtn} onClick={onAdvanceTurn}>
              <i className="fa-solid fa-forward-step" />Advance Turn
            </button>
            <span className={styles.turnMeta}>
              {turnState && (turnState.running || turnState.ticking)
                ? [
                  turnState.running ? `${turnState.running} counting down` : null,
                  turnState.ticking ? `${turnState.ticking} ticking` : null,
                ].filter(Boolean).join(' · ')
                : 'nothing on a timer'}
            </span>
          </div>
        )}

        <div className={styles.body} ref={bodyRef} aria-live="polite" onScroll={() => showTip(null)}>
          {rolls.length === 0
            ? <div className={styles.empty}>Awaiting Roll</div>
            : rolls.map((entry, i) => (
                <Entry
                  key={entry.id} entry={entry} latest={i === 0} fresh={entry.id === fresh}
                  folded={folded.has(entry.id)} onFold={() => toggleFold(entry.id)}
                  onPatch={(idx, patch) => patchMany(entry, [{ index: idx, patch }])}
                  onPatchMany={patches => patchMany(entry, patches)}
                  onReroll={addr => {
                    const patch = rerollAt(entry, addr)
                    if (patch) updateRoll(entry.id, patch)
                    return !!patch
                  }}
                  onPatchEntry={patch => updateRoll(entry.id, patch)}
                  showTip={showTip}
                  onOpenCat={() => { if (entry.subject) setCat(entry) }}
                  hasCat={!!entry.subject}
                  stillArmed={stillArmed} onAnswerArmed={onAnswerArmed} characterId={character?.id}
                  onLeave={onClose} onOffer={onOffer}
                />
              ))}
        </div>

        {cat && <CatalogSheet view={catView} entry={cat} onClose={() => setCat(null)} onLeave={onClose} />}
      </aside>
      {tipLayer}
    </div>,
    document.body,
  )
}

/* ---------------- one roll ---------------- */

function Entry({
  entry, latest, fresh, folded, onFold, onPatch, onPatchMany, onReroll, onPatchEntry, showTip, onOpenCat, hasCat,
  stillArmed, onAnswerArmed, onLeave, characterId, onOffer,
}: {
  entry: RollEntry; latest: boolean; fresh: boolean; folded: boolean
  /** Who the Foundry bridge should speak as. Absent = no character bound, and
   *  the post control does not render. */
  characterId?: string
  onFold: () => void
  onPatch: (index: number, patch: Partial<RiderView['rider']>) => void
  /** Several at once, atomically — what an exclusive choice needs. */
  onPatchMany: (patches: { index: number; patch: Partial<RiderView['rider']> }[]) => void
  onReroll: (addr: DieAddr) => boolean
  /** Rewrite this entry's own roll — what a `reroll` rider does. Separate from
   *  `onPatch`, which addresses a RIDER; this replaces the dice themselves. */
  onPatchEntry: (patch: Partial<RollEntry>) => void
  showTip: ShowTip
  onOpenCat: () => void
  hasCat: boolean
  stillArmed: Set<string>
  onAnswerArmed?: (ids: string[], at: string | null) => void
  /** Following a feature link navigates away, so the rail closes with it —
   *  leaving it open over the screen you just asked for means dismissing it
   *  before you can read the thing you clicked through to. */
  onLeave: () => void
  onOffer?: (entry: RollEntry, use: boolean) => void
}) {
  const views = useMemo(() => riderViews(entry), [entry])
  const lines = useMemo(() => lineViews(entry), [entry])
  const totals = useMemo(() => rollTotals(entry, views), [entry, views])
  /* ONE APPLIED LIST, IN THE ORDER THE ROLL BUILT IT.
     `resolvedOf` is exactly "not still a question", which is both the engine's
     own contributions and the TAKEN arms — an arm carrying a question is asked
     below under Your call, never here, or every blow lands on screen twice.
     Held arms used to be a separate block ABOVE the resolved ones, which put
     Brutal Strike above the Reckless Attack it is gated on: an order that came
     from how the two were stored, not from anything the player did. resolve()
     already walks the graph before the armed queue, so one list in view order
     puts a prerequisite ahead of what it authorises. */
  const appliedGroups = useMemo(() => sourceGroups(resolvedOf(views)), [views])
  const applied = appliedGroups.length > 0
  // Exclusive riders bundled; everything else stays one ask per row. Sections,
  // not riders, is what the panel counts and renders — a pick-one is one
  // question however many options it has.
  const sections = useMemo(() => askSections(views), [views])
  /* OFFERED REROLLS. Their own list because a reroll is neither an applied
     contribution nor a checkbox: the answer is a button that re-rolls dice. */
  const rerolls = useMemo(() => rerollsOf(views), [views])
  // Rider fold state is local for the same reason entry fold state is: it is how
  // you are reading the list, not part of the roll.
  const [foldedRiders, setFoldedRiders] = useState<Set<number>>(new Set())
  /* The last reroll, as "<line>:<die>" or "r<rider>:*" for a whole rider, and
     when. A reroll is a resolve of just those dice — the roll's own motion on
     its own clock (lib/resolve.ts). One at a time: you can only click one. */
  const [burst, setBurst] = useState<{ key: string; at: number } | null>(null)
  /* 'idle' | 'sending' | 'sent' | 'gone'. Local to the entry and never stored:
     whether a roll was posted is a fact about this session's Foundry, not about
     the roll. */
  const [posted, setPosted] = useState<'idle' | 'sending' | 'sent' | 'gone'>('idle')
  /* Applying damage WRITES to someone else's creature, so it says whether it
     landed and refuses to say it twice. Local like `posted`, and for the same
     reason: whether this roll has been applied is a fact about this session's
     Foundry, not about the roll. */
  const [dealt, setDealt] = useState<'idle' | 'sending' | 'done' | 'gone'>('idle')
  /* The chat card renders authored note text, and a note may carry an
     expression — `{level >= 17 ? 2d10 : 1d10}`. <Prose> reads the scope from
     context; a plain string builder cannot, so it is handed over explicitly. */
  const scope = useContext(ScopeContext)
  const flash = useCallback((key: string) => setBurst({ key, at: Date.now() }), [])

  /* THE RESOLVE. One clock from the roll's own `at` — the toast computes the
     same one, so the two lock together. A history entry is simply past all of
     it and paints settled. */
  const clock = useMemo(() => {
    const [line, die] = burst && !burst.key.startsWith('r') ? burst.key.split(':').map(Number) : []
    return entryClock(entry.at, lines, line === undefined ? null : { at: burst!.at, line, die })
  }, [entry.at, lines, burst])
  const riderBurst = useMemo(() => {
    const v = burst && views.find(x => burst.key === `r${x.index}:*`)
    if (!burst || !v) return null
    return {
      index: v.index, onAttack: v.group === 'Attack' || v.group === 'Check' || v.group === 'Save',
      ...burstClock(burst.at, v.rider.rolledDice?.length ?? 0),
    }
  }, [burst, views])
  const now = useResolveClock(Math.max(clock.done, riderBurst?.total ?? 0))
  /* What the roll MEANS waits for the kept d20 to land: the Critical and Fumble
     tags, the edge colour, the Hit/Miss verdict. Before it, the numbers are
     still noise and a gold edge would be the outcome arriving ahead of them. */
  const decided = now >= clock.decide
  const crit = decided && !!(entry.check?.crit || entry.attack?.crit)
  const fumble = decided && !!(entry.check?.fumble || entry.attack?.fumble)
  const flare = crit && lines.some(l => natOf(l) === 'nat20') && now - clock.decide < SETTLE
  // The footer's totals include riders, so a rider rolled after the fact
  // re-locks the total it feeds.
  const lockOf = (kinds: string[], rider: boolean) => Math.max(
    clock.lines[lines.findIndex(l => kinds.includes(l.kind))]?.total ?? 0,
    riderBurst && riderBurst.onAttack === rider ? riderBurst.total : 0)
  const atkLock = lockOf(['attack', 'check'], true)
  const dmgLock = lockOf(['damage'], false)
  const dmgVal = totals.damage !== undefined && <Val v={totals.damage} lockAt={dmgLock} now={now} seed={99} />
  // Only real failures. An audit item can be 'ok' or 'warn' — an authoring note
  // rendered as a red "Not applied" is the panel lying about the roll.
  const problems = (entry.problems ?? []).filter(p => p.sev === 'err')

  const reroll = (addr: DieAddr, key: string) => { if (onReroll(addr)) flash(key) }

  return (
    <article data-entry={entry.id} className={cx(styles.entry, latest ? styles.latest : styles.stale,
      fresh && styles.fresh, folded && styles.foldedEntry, crit && styles.crit, fumble && !crit && styles.fumble,
      flare && styles.flare)}>
      {crit && <span className={styles.eTag}>Critical</span>}
      {fumble && !crit && <span className={styles.eTag}>Fumble</span>}
      <span className={styles.eFrame} aria-hidden="true" />
      <div className={styles.eInner}>
        <header className={styles.eHead} onClick={onFold}>
          <span className={styles.eGlyph}><Icon name={entry.icon ?? 'fa-dice-d20'} /></span>
          <div>
            <div
              className={cx(styles.eName, hasCat && styles.linked)}
              title={hasCat ? 'Open catalog entry' : undefined}
              onClick={hasCat ? e => {
                e.stopPropagation()
                // A collapsed entry expands first. Clicking the name of something
                // you cannot see the numbers of should show you the numbers.
                if (folded) onFold(); else onOpenCat()
              } : undefined}
            >
              {entry.title}
              {hasCat && <i className={`fa-solid fa-book-open ${styles.bk}`} />}
            </div>
            {entry.subtitle && !folded && <div className={styles.eFlavor}>{entry.subtitle}</div>}
            {/* WHO IT WAS AGAINST, and whether it landed. The AC never appears:
                the number is the DM's to reveal, the verdict is the player's to
                act on. A target with no verdict (Foundry could not read an AC)
                names the creature and stops there rather than guessing. */}
            {entry.target && !folded && (
              <div className={styles.vs}>
                vs {entry.target.name}
                {entry.target.hit !== undefined && decided && (
                  <span className={entry.target.hit ? styles.vsHit : styles.vsMiss}>
                    {entry.target.hit ? 'Hit' : 'Miss'}
                  </span>
                )}
              </div>
            )}
          </div>
          <span className={styles.eRight}>
            <span className={styles.eStamp}>{stamp(entry.at)}</span>
            <span className={styles.eFold}><i className="fa-solid fa-chevron-down" /></span>
          </span>
        </header>

        {!folded && (
          <div className={styles.eBody}>
            {/* A TYPE A RIDER BROUGHT IS STATED ONCE, in the footer's split.
                Its own line here would be the third place this panel says
                "4 radiant" — after the contribution row that names where it
                came from. The line still exists; the panel just does not draw
                it, and everything that counts still reads it.

                INDEXED FROM THE UNFILTERED LIST: `reroll` addresses a die by
                its line index in `lineViews`, so filtering before mapping would
                send a click on one line's die to another line. */}
            {lines.map((l, i) => [l, i] as const).filter(([l]) => !l.extra).map(([l, i]) => (
              <Line key={i} line={l} index={i} showTip={showTip} lc={clock.lines[i]} now={now}
                onReroll={die => reroll({ line: i, die }, `${i}:${die}`)} />
            ))}

            {/* RE-RUN THE ROLL. Directly under the dice, because that is what it
                acts on — and only while it is still on offer: taking it patches
                the rider `on`, which drops it out of `rerollsOf`. One press,
                because there is one of the feature. */}
            {rerolls.map(v => (
              <button
                key={v.index} type="button" className={styles.rrBtn}
                onClick={() => {
                  /* WHICH DICE — the rider says so (`rerolls`), because
                     `keep: 'new'` reads identically on a d20 and on damage and
                     guessing here would reroll the wrong ones. */
                  const keep = v.rider.keep ?? 'new'
                  const patch = v.rider.rerolls === 'damage'
                    ? rerollDamage(entry, keep === 'better' || keep === 'raise' ? keep : 'new', v.rider.faces)
                    : rerollD20(entry, keep === 'advantage' ? 'advantage' : 'new', v.rider.faces)
                  /* NOTHING QUALIFIED — a threshold no die met. The offer stays
                     up rather than being marked taken: the player pressed it and
                     got nothing, and burning it would be worse than the press. */
                  if (!patch) return
                  onPatchEntry(patch)
                  onPatch(v.index, { on: true })
                }}
              >
                <i className="fa-solid fa-rotate" />
                <span className={styles.rrLab}>{v.rider.source}</span>
                <span className={styles.rrVal}>
                  {v.rider.keep === 'advantage' ? 'reroll with advantage'
                    : v.rider.keep === 'better' ? 'reroll · keep the better total'
                    : v.rider.keep === 'raise' ? `${v.rider.faces === 1 ? '1s' : `1s–${v.rider.faces}s`} count as ${(v.rider.faces ?? 0) + 1}`
                    : v.rider.faces !== undefined ? `reroll ${v.rider.faces === 1 ? '1s' : `1s–${v.rider.faces}s`}`
                    : 'reroll'}
                </span>
              </button>
            ))}

            {/* NON-DICE RESULTS — a rest's restored slots, a potion's healing, a
                turn's countdowns. `entry.lines` has existed since the roll log did
                and this panel never read it, so every custom entry rendered an
                empty body here while the toast showed it in full. The panel is
                meant to be the fuller view, not the emptier one. */}
            {(entry.lines ?? []).map((l, i) => (
              <div key={`x${i}`} className={cx(styles.xLine, l.tone && styles[l.tone])}>
                <span className={styles.xLab}>{l.label}</span>
                {l.breakdown && <span className={styles.xBd}>{l.breakdown}</span>}
                <span className={styles.xVal}>{l.total}</span>
              </div>
            ))}

            <div className={styles.spine}>

            {/* ONE SPINE, THREE HEADERS OF ONE SHAPE. Applied above, asked
                below, and every header a diamond on the rule with its label and
                a fading sep — see the stylesheet. "Applied by the engine" used
                to be small print inside its own block, which made the ask below
                it look like the only real section. */}
            {applied && (
              <>
                <div className={cx(styles.joint, styles.jBeige)}>
                  <span className={styles.node} aria-hidden="true" />
                  Applied by the engine
                  <span className={styles.sep} /><span>{appliedGroups.length}</span>
                </div>
                <div className={styles.applied}>
                  <div className={styles.contribs}>
                    {appliedGroups.map(g => (
                      <Contribution
                        key={g.key} group={g} showTip={showTip} onLeave={onLeave}
                        held={armedIdsOf(g.views).some(id => stillArmed.has(id))}
                      />
                    ))}
                  </div>
                </div>
              </>
            )}

            {sections.length > 0 && (
              <>
                {/* THE HANDOVER, and only where there is something to hand over
                    FROM. With nothing applied the beige half was a stub of
                    engine-colour above a roll the engine contributed nothing to
                    — small, but it still claimed a section that was not there. */}
                <div className={cx(styles.joint, !applied && styles.lone)}>
                  <span className={styles.node} aria-hidden="true" />
                  Your call
                  <span className={styles.sep} /><span>{sections.length}</span>
                </div>
                <div className={styles.riders}>
                  {sections.map((sec, si) => sec.choice ? (
                    <Choice
                      key={`c${si}`} views={sec.views} showTip={showTip}
                      onPick={index => {
                        /* ADDITIVE, up to the group's limit. A pick-one is the
                           common case and still declines the rest by reaching
                           its limit on the first click; a pick-two lets the
                           second click stand beside the first rather than
                           replacing it — which a plain `o.index === index`
                           silently did, so choosing a second blow un-chose the
                           first with nothing on screen to say so.
                           And ANSWERING IS THE RELEASE — the whole ACTIVATION
                           spends together, offered arms and taken ones alike,
                           because one press held all of it. */
                        onPatchMany(sec.views.map(o => ({
                          index: o.index,
                          patch: { on: o.index === index || !!o.rider.on },
                        })))
                        onAnswerArmed?.(releaseIdsOf(views, sec.views), entry.id)
                      }}
                      /* UNDO IS ABOUT THIS ENTRY, not the queue. Clearing the
                         picks is the whole of it: the choice is rendered from
                         the entry's own riders, so it goes back to unanswered
                         and can be decided again. What it must NOT do is
                         un-spend the arms — the roll consumed those whichever
                         way the player decided, and handing them back would put
                         the disadvantage and the die on the next swing. */
                      onUndo={() => onPatchMany(
                        sec.views.map(o => ({ index: o.index, patch: { on: false } })),
                      )}
                      onLeave={onLeave}
                    />
                  ) : (
                    sec.views.map(v => (
                    <Ask
                      key={v.index} v={v} onPatch={onPatch} showTip={showTip} now={now}
                      burst={riderBurst?.index === v.index ? riderBurst : null}
                      folded={foldedRiders.has(v.index)}
                      onFold={() => setFoldedRiders(prev => {
                        const next = new Set(prev)
                        if (next.has(v.index)) next.delete(v.index); else next.add(v.index)
                        return next
                      })}
                      onRolled={() => {
                        // Rolling opens the rider — the answer is the point.
                        setFoldedRiders(prev => {
                          const next = new Set(prev)
                          next.delete(v.index)
                          return next
                        })
                        flash(`r${v.index}:*`)
                      }}
                      onLeave={onLeave}
                    />
                    ))
                  ))}
                </div>
              </>
            )}
            </div>

            <footer className={styles.eFoot}>
              <div>{totals.attack !== undefined && (
                <div className={cx(styles.tot, styles.atk)}>
                  {/* The line's OWN label — "Total Save DC" vs "Total Check" is a
                      difference the footer must not guess at. */}
                  <span className={styles.k}>{(() => {
                    const l = headlineLine(lines)
                    return l?.totalLabel ?? `Total ${l?.label ?? 'Attack'}`
                  })()}</span>
                  <span className={styles.v}><Val v={totals.attack} lockAt={atkLock} now={now} seed={90} /></span>
                </div>
              )}</div>
              <div>{totals.damage !== undefined && (
                <div className={styles.tot}>
                  <span className={styles.k}>Total Damage</span>
                  <span className={styles.v}>{dmgVal}</span>
                  <div className={styles.split}>
                    {Object.entries(totals.byType).map(([t, n], i) => (
                      <span key={t} data-t={t} style={dt(t)}>{t} <b><Val v={n} lockAt={dmgLock} now={now} seed={91 + i} /></b></span>
                    ))}
                  </div>
                </div>
              )}</div>
            </footer>

            {totals.flags.length > 0 && (
              <div className={styles.grantedRow}>
                <span className={styles.k}>Granted</span>
                {totals.flags.map(f => (
                  <span key={f} className={styles.flag} data-f={f.toLowerCase()}>
                    <i className={`fa-solid ${FLAG_ICON[f]}`} />{f}
                  </span>
                ))}
              </div>
            )}

            {totals.pending > 0 && (
              <div className={styles.pending} {...tipProps(showTip, () => ({
                k: 'Your call',
                v: openAsks(views, 'settled').map((sec, i) => {
                  const v = sec.views[0]
                  return (
                    <div key={i} style={{ marginTop: i ? 8 : 0 }}>
                      <b style={{ color: 'var(--cyan-hot)' }}>
                        {sec.choice ? v.rider.source : v.rider.label}
                      </b>{' '}
                      {sec.choice ? 'not chosen' : v.rider.on ? 'not rolled' : 'not confirmed'}<br />
                      <span style={{ color: 'var(--beige-dim)' }}>
                        {sec.choice
                          ? `one of ${sec.views.length}`
                          : `${v.rider.source} · ${v.kind === 'flag'
                            ? `grants ${v.grants}`
                            : `${v.rider.formula}${v.rider.dmgType ? ` ${v.rider.dmgType}` : ''}`}`}
                      </span>
                    </div>
                  )
                }),
                hint: 'Answer them on the riders above',
              }))}>
                <i className="fa-solid fa-circle-question" />
                {totals.pending} rider{totals.pending > 1 ? 's' : ''} still waiting on you
              </div>
            )}

            {/* POST TO FOUNDRY. An explicit press, never automatic: a roll is
                not final when it lands — the panel keeps changing it while the
                player answers asks and rolls manual riders — and `acked` only
                means they LOOKED. So the one moment the app can be sure of is
                the one they choose. Disabled while anything is still waiting,
                because a total posted before its riders is a wrong number in
                someone else's window. */}
            {/* APPLY IT TO THE CREATURE. The one write in this app that lands
                on something the player does not own, so it is a deliberate
                press, once, and never on a miss — a roll that missed has no
                damage to give, whatever number the dice showed. dnd5e does the
                resistance maths on the way in; the app sends what it rolled and
                does not second-guess what the creature is made of. */}
            {characterId && entry.target && totals.damage !== undefined && entry.target.hit !== false && (
              <button
                type="button" className={styles.fvtt} data-state={dealt === 'done' ? 'sent' : dealt === 'gone' ? 'gone' : 'idle'}
                disabled={dealt === 'sending' || dealt === 'done' || totals.pending > 0}
                title={totals.pending > 0 ? 'Answer the riders first — the total is still moving' : undefined}
                onClick={async () => {
                  setDealt('sending')
                  const ok = await sendFoundry({
                    kind: 'apply',
                    character: characterId!,
                    roll: entry.id,
                    title: entry.title,
                    /* Only when it is not already in the log. A hotbar swing
                       posts itself; a second card reads as a second swing. */
                    ...(entry.posted ? {} : rollCard(entry, cssVar, scope)),
                    token: entry.target!.token,
                    damage: damageAmounts(totals.byType),
                  })
                  setDealt(ok ? 'done' : 'gone')
                  if (ok) onPatchEntry({ posted: true })
                }}
              >
                <i className="fa-solid fa-burst" />
                <span className={styles.fvttLab}>
                  {dealt === 'done' ? <>Posted · {dmgVal} dealt to {entry.target.name}</>
                    : dealt === 'gone' ? 'No bridge — is Foundry open?'
                    : dealt === 'sending' ? 'Applying…'
                    : entry.posted
                      ? <>Apply {dmgVal} to {entry.target.name}</>
                      : <>Post &amp; apply {dmgVal} to {entry.target.name}</>}
                </span>
              </button>
            )}

            {/* A TRIGGER'S OFFER. The event happened; pressing is the player's
                call because it would spend or ask. Open until answered, or
                until the same event comes round again. */}
            {entry.offer && (entry.offer.state
              ? <div className={styles.offerDone}>{entry.offer.state === 'used' ? 'Used' : entry.offer.state === 'dismissed' ? 'Dismissed' : 'Lapsed — the moment passed'}</div>
              : onOffer && <div className={styles.offerRow}>
                <button type="button" className={cx(styles.fvtt, styles.offerUse)} onClick={() => onOffer(entry, true)}>
                  <i className="fa-solid fa-play" /><span className={styles.fvttLab}>Use {entry.title}</span>
                </button>
                <button type="button" className={cx(styles.fvtt, styles.offerNo)} onClick={() => onOffer(entry, false)}>
                  <span className={styles.fvttLab}>Dismiss</span>
                </button>
              </div>)}

            {/* POSTING ALONE is for everything the merged control is not: a
                miss, a check, a save, a roll with nobody targeted. Where damage
                CAN be applied the two are one press, so a creature never loses
                hit points without the table seeing why.
                AND ONLY WHERE THERE IS A ROLL TO POST. Advance Turn logs an
                entry with lines and no dice — a report of what the button
                changed on this sheet, which is nobody else's business and
                renders in Foundry as an empty card with a title. `lines` is
                exactly "did any dice reach a number here". */}
            {characterId && lines.length > 0 && !(entry.target && totals.damage !== undefined && entry.target.hit !== false) && (
              <button
                type="button" className={styles.fvtt}
                data-state={entry.posted ? 'sent' : posted}
                disabled={posted === 'sending' || entry.posted || totals.pending > 0}
                title={totals.pending > 0 ? 'Answer the riders first — the total is still moving' : undefined}
                onClick={async () => {
                  setPosted('sending')
                  const card = {
                    character: characterId, roll: entry.id,
                    title: entry.title, ...rollCard(entry, cssVar, scope),
                  }
                  /* AN INITIATIVE ROLL ALSO SETS THE TRACKER. This is where one
                     held back by an open rider finally lands, so it has to carry
                     the settled total, riders included. */
                  const ok = await sendFoundry(entry.sub === 'initiative'
                    ? { kind: 'initiative', ...card, total: totals.attack }
                    : { kind: 'roll', ...card })
                  setPosted(ok ? 'sent' : 'gone')
                  if (ok) onPatchEntry({ posted: true })
                }}
              >
                <i className="fa-solid fa-dice-d20" />
                <span className={styles.fvttLab}>
                  {posted === 'sent' || entry.posted ? 'Posted to Foundry'
                    : posted === 'gone' ? 'No bridge — is Foundry open?'
                    : posted === 'sending' ? 'Posting…'
                    : entry.sub === 'initiative' ? 'Post & set initiative'
                    : 'Post to Foundry'}
                </span>
              </button>
            )}

            {/* The engine reporting a fault. Deliberately not mixed with notes:
                a formula that broke is not rule text somebody wrote. */}
            {problems.length > 0 && (
              <div className={styles.probs} role="alert">
                <div className={styles.probsH}>
                  <i className="fa-solid fa-triangle-exclamation" />Problems
                  <span className={styles.n}>
                    {problems.length} contribution{problems.length > 1 ? 's' : ''} dropped
                  </span>
                </div>
                {problems.map((p, i) => (
                  <div key={i} className={styles.prob}>
                    <div className={styles.pTop}>
                      <span className={styles.pName}>{p.t}</span>
                      <span className={styles.pDrop}>Not applied</span>
                    </div>
                    <div className={styles.pWhy}>{p.s}</div>
                  </div>
                ))}
              </div>
            )}

            {(entry.notes ?? []).map((n, i) => (
              <div key={i} className={styles.note}>
                <i className="fa-solid fa-circle-info" />
                {/* Authored through a markdownShortcuts textarea, so it renders
                    through Inline like every other authored string. Printed
                    raw it showed its own asterisks. */}
                <span><Inline text={n} /></span>
              </div>
            ))}
          </div>
        )}
      </div>
    </article>
  )
}

/* ---------------- pieces ---------------- */

function DieChip({ d, locked, mode, showTip, onReroll, lockAt = 0, dimAt = 0, now = Infinity, seed = 0, tone, undecided }: {
  d: Die; locked?: boolean
  mode?: 'adv' | 'dis'
  showTip: ShowTip
  onReroll?: () => void
  /** Resolve timing, epoch ms (lib/resolve.ts). Omitted = long settled. */
  lockAt?: number; dimAt?: number; now?: number; seed?: number
  /** The kept d20's natural face — the lock flares or stutters. */
  tone?: 'nat20' | 'nat1'
  /** The roll's outcome has not landed: crit-only dice stay untinted. */
  undecided?: boolean
}) {
  // A penalty die (Bane's -1d4) shows a negative face. "Max" and "min" are
  // statements about the FACE, and a -3 is neither, so neither fires.
  // Gold, red and struck-through all say what the die MEANS, so each waits for
  // the die to land: both adv/dis dice lock bright, then the loser dims (the
  // chip's own transition does the dimming).
  const on = now >= lockAt
  const best = on && !d.dropped && d.v > 0 && d.v === d.sides
  const worst = on && !d.dropped && d.v === 1
  const dim = !!d.dropped && now >= dimAt
  const inert = !!d.dropped || !!locked
  return (
    <button
      type="button" tabIndex={inert ? -1 : 0}
      className={cx(styles.die, dim && styles.dropped, best && styles.max, worst && styles.min,
        d.crit && !undecided && styles.critdie, d.rerolled && styles.rerolled,
        locked && styles.lockedDie)}
      onClick={inert ? undefined : onReroll}
      {...tipProps(showTip, () => ({
        k: `d${d.sides}`,
        v: (<>
          natural <b style={{ color: 'var(--cyan-hot)' }}>{d.v}</b> on a d{d.sides}<br />
          range 1–{d.sides}
          {d.dropped && <><br />dropped — {mode === 'dis' ? 'disadvantage keeps the low die' : 'advantage keeps the high die'}</>}
          {d.crit && <><br />extra die from critical hit</>}
          {d.rerolled && <><br />rerolled from <b>{d.orig}</b></>}
        </>),
        hint: locked ? 'Locked — rolled riders keep their value' : d.dropped ? null : 'Click to reroll this die',
      }))}
    ><Val v={d.v} lockAt={lockAt} now={now} seed={seed} tone={tone} /></button>
  )
}

function Line({ line, index, showTip, lc, now, onReroll }: {
  line: RollLineView; index: number; showTip: ShowTip
  /** When this line's dice and total lock (lib/resolve.ts). */
  lc: LineClock; now: number
  onReroll: (die: number) => void
}) {
  const isAtk = line.kind !== 'damage'
  const nat = natOf(line)
  // The total's colour IS the outcome, so it arrives with the total.
  const landed = now >= lc.total
  return (
    <section className={cx(styles.line, landed && line.crit && styles.critLine, landed && nat === 'nat1' && styles.fumbleLine)}>
      <div className={styles.lHead}>
        <span className={cx(styles.lTag, !isAtk && styles.dmg)}>{line.label}</span>
        {line.type && <span className={styles.lType} data-t={line.type.toLowerCase()} style={dt(line.type)}>{line.type}</span>}
        {line.mode && (
          <span className={styles.lType} data-t={line.mode}>
            {line.mode === 'adv' ? 'Advantage' : 'Disadvantage'}
          </span>
        )}
        {line.crit && now >= lc.decide && <span className={styles.lType} data-t="radiant" style={dt('radiant')}>Crit ×2</span>}
        <span className={styles.lSum}><Val v={line.total} lockAt={lc.total} now={now} seed={index * 16 + 15} tone={nat} /></span>
      </div>
      <div className={styles.lMath}>
        {line.dice.length > 0 && <span className={styles.form}>{line.formula}</span>}
        {/* Fragment, not a wrapper span: a span makes the operator and its die
            ONE flex item, so `.lMath`'s gap falls only to the left of the pair
            and "1d8 + 1d8" reads with the + hugging the second die. */}
        {line.dice.map((d, i) => (
          <Fragment key={i}>
            {i > 0 && <span className={styles.op}>{line.mode ? 'vs' : '+'}</span>}
            <DieChip d={d} mode={line.mode} showTip={showTip} onReroll={() => onReroll(i)}
              lockAt={lc.dice[i]} dimAt={lc.dim} now={now} seed={index * 16 + i}
              tone={isAtk && !d.dropped && d.sides === 20 ? nat : undefined} undecided={now < lc.decide} />
          </Fragment>
        ))}
        {line.mods !== 0 && (<>
          {/* A dice-less line ("Save DC 15") reads "15 = 15", not "+ 15 = 15". */}
          {line.dice.length > 0 && <span className={styles.op}>{line.mods < 0 ? '−' : '+'}</span>}
          <span className={styles.mod} {...tipProps(showTip, () => ({
            k: 'Modifiers',
            v: line.modParts.length
              ? line.modParts.map((t, i) => (
                  <span key={i}>{i > 0 && <br />}{t.label} <b style={{ color: 'var(--beige)' }}>{sgn(t.value)}</b></span>
                ))
              : sgn(line.mods),
          }))}>
            {line.dice.length === 0 && line.mods < 0 ? '−' : ''}{Math.abs(line.mods)}
          </span>
        </>)}
        <span className={styles.eq}>=</span>
        <span className={styles.res}><Val v={line.total} lockAt={lc.total} now={now} seed={index * 16 + 14} /></span>
      </div>
    </section>
  )
}

/** Where a rider's source is a FEATURE, the way to open it — else null.
 *
 *  Only a feature can be opened: riders also come from items and shard nodes,
 *  and the Features screen has no row for those. */
const featureLink = (gid: string | undefined) => (gid?.startsWith('feature:') ? gid : null)

/** RESOLVED — one FEATURE's contribution to this roll.
 *
 *  A row is a source, not an effect. Reckless Attack granting advantage used to
 *  print as "ADVANTAGE ON ATTACK ROLLS · Reckless Attack" — the effect's
 *  internal label shouting, the name the player actually knows whispering
 *  beside it — and a feature doing two things printed twice. The player reads
 *  their sheet in features; the receipt answers in the same nouns, and what the
 *  feature DID is what opening it shows.
 *
 *  The name is a LINK where the source is a feature: the roll is the moment you
 *  want the full rules text, and the Features screen already has it.
 *
 *  Except one control: an ARMED group is applied but not yet spent, so it
 *  carries Consume. §8 #1 — only the player knows whether the attack resolved,
 *  so an armed modifier does not burn on a miss. Consuming takes the WHOLE
 *  feature: one activation spent one use.
 */
function Contribution({ group, showTip, held, onLeave }: {
  group: { key: string; source: string; gid?: string; views: RiderView[] }
  showTip: ShowTip
  held?: boolean
  onLeave?: () => void
}) {
  const { views } = group
  const isArmed = views.some(v => !!v.rider.armedId)
  const [open, setOpen] = useState(false)
  /* Only a feature can be opened — riders also come from items and shard nodes,
     and the Features screen has no row for those. */
  const link = group.gid?.startsWith('feature:') ? group.gid : null
  // The summary is the same on every rider from one source; take the first one
  // that has it. A group with neither prose nor a derivation stays flat — a
  // chevron that opens onto nothing is worse than no chevron.
  const summary = views.find(v => v.rider.sourceText)?.rider.sourceText
  const canOpen = !!summary || views.some(v => v.rider.parts?.length || v.rider.rolledDice?.length) || views.length > 1

  return (
    <div className={cx(styles.contribWrap, open && styles.cOpen)}>
    <div className={cx(styles.contrib, canOpen && styles.cClick)}
      onClick={canOpen ? () => setOpen(o => !o) : undefined}
      {...tipProps(showTip, () => ({
      k: group.source,
      v: (<>
        <b style={{ color: 'var(--cyan-hot)' }}>{isArmed ? 'Held, and applying here' : 'Resolved by the engine'}</b><br />
        {views.map((v, i) => (
          <span key={i}>{i > 0 && <br />}{v.rider.label}{v.kind === 'flag' ? ` — ${v.grants}` : ` ${riderAmount(v.rider)}`}</span>
        ))}
      </>),
      hint: isArmed
        ? (held ? 'Held until its deadline — nothing to spend' : 'No longer held')
        : canOpen ? 'Nothing to decide — open it to see why' : 'Nothing to decide',
    }))}>
      {link
        ? <Link
            to={`/features?f=${encodeURIComponent(link)}`}
            className={cx(styles.cName, styles.cLink)}
            title={`Open ${group.source} on the Features screen`}
            onClick={e => { e.stopPropagation(); onLeave?.() }}
          >
            {group.source}<i className="fa-solid fa-arrow-up-right-from-square" />
          </Link>
        : <span className={styles.cName}>{group.source}</span>}
      <span className={styles.cRight}>
        {canOpen && <span className={styles.cFold}><i className="fa-solid fa-chevron-down" /></span>}
        {views.map(v => <Amount key={v.index} v={v} />)}
        {/* NOTHING TO PRESS. A hold is released by answering it or by its
            deadline, so a taken hold carries no control — it reports its state
            and stops. This is where Consume used to be. Last, after the
            amounts: what the feature GAVE leads, its status trails. */}
        {isArmed && (held
          ? <span className={styles.armedTag}><i className="fa-solid fa-bolt" />Held</span>
          : <span className={styles.spentTag}>Released</span>)}
      </span>
    </div>

    {open && (
      <div className={styles.cBody}>
        {/* WHAT IT DID, one line per contribution. This is the detail the row
            used to be named after, now where detail belongs. */}
        {views.map(v => (
          <div key={v.index} className={styles.cWhat}>
            <span className={styles.cwName}>{v.rider.label}</span>
            <Amount v={v} />
          </div>
        ))}

        {/* THE SUMMARY. What the row cannot tell you is whether the rule it came
            from was supposed to fire on this roll. Prose, not Inline, so
            authored paragraphs and colours both survive. */}
        {summary && <Prose text={summary} className={styles.cProse} />}

        {/* Then the derivation, one level deep — the operands at the values this
            roll used. A flat die has none and shows only its faces. */}
        {views.map(v => {
          const r = v.rider
          const faces: Die[] = r.rolledDice ?? []
          if (!r.parts?.length && !faces.length) return null
          return (
            <div key={`d${v.index}`}>
              {!!r.parts?.length && (
                <div className={styles.cDeriv}>
                  <span className={styles.form}>{r.formula}</span>
                  {r.parts.map(pt => (
                    <span key={pt.name} className={styles.cPart}>
                      <span className={styles.cpName}>{pt.name}</span>
                      <span className={styles.cpVal}>{pt.value < 0 ? pt.value : `+${pt.value}`}</span>
                    </span>
                  ))}
                  <span className={styles.eq}>=</span>
                  <span className={styles.res}>{r.flat}</span>
                </div>
              )}
              {faces.length > 0 && (
                <div className={styles.cDeriv}>
                  <span className={styles.form}>{r.dice.join(' + ')}</span>
                  {faces.map((d, i) => (
                    <Fragment key={i}>
                      {i > 0 && <span className={styles.op}>+</span>}
                      <DieChip d={d} locked showTip={showTip} />
                    </Fragment>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    )}
    </div>
  )
}

/** One contribution's worth — a granted flag, or the amount and its type. */
function Amount({ v }: { v: RiderView }) {
  const r = v.rider
  const onAttack = v.group === 'Attack' || v.group === 'Check' || v.group === 'Save'
  if (v.kind === 'flag' && v.grants) {
    return (
      <span className={styles.flag} data-f={v.grants.toLowerCase()}>
        <i className={`fa-solid ${FLAG_ICON[v.grants]}`} />{v.grants}
      </span>
    )
  }
  if (v.kind === 'note') return null
  return (
    <span className={styles.cVal} data-t={r.dmgType?.toLowerCase() ?? (onAttack ? 'atk' : '')}
      style={dt(r.dmgType ?? (onAttack ? 'atk' : undefined))}>
      {riderAmount(r)}{onAttack ? ' atk' : r.dmgType ? ` ${r.dmgType}` : ''}
    </span>
  )
}

/** Small counts read better as words in a sentence — "choose two", not
 *  "choose 2". Past three, a numeral is clearer than a word nobody scans. */
const COUNT_WORD: Record<number, string> = { 1: 'one', 2: 'two', 3: 'three' }

/** UNRESOLVED, EXCLUSIVE — a pick-one.
 *
 *  Several offered arms from one source: Brutal Strike's Forceful Blow and
 *  Hamstring Blow are one decision, and the feature is MADE of the choice. So
 *  there is no switch per row — a switch asks "does this apply" of each, which
 *  is how both used to end up armed at once — and each option carries the
 *  author's own prose, because a branch that names itself and stops is a branch
 *  the player cannot choose between.
 *
 *  Clicking commits. The lock is against a stray click, not a change of mind:
 *  Undo sits on the GROUP, never on an option, so releasing the choice is never
 *  something you do while reaching for the branch you did not take. */
function Choice({ views, showTip, onPick, onUndo, onLeave }: {
  views: RiderView[]
  showTip: ShowTip
  onPick: (index: number) => void
  onUndo: () => void
  onLeave?: () => void
}) {
  const picked = pickedOf(views)
  /* HOW MANY, not whether. A pick-one is the group with a limit of one, so the
     same component renders both and the "two different Brutal Strike effects" of
     level 17 is a number rather than a second design. */
  const limit = picksAllowed(views)
  const taken = picksTaken(views)
  const full = taken.length >= limit
  const source = views[0]?.rider.source
  const link = featureLink(views[0]?.rider.sourceGid)

  return (
    <div className={styles.choice}>
      {/* THE SAME HEADER SHAPE AS THE SPINE'S — diamond, label, fading rule.
          Without the diamond this read as the first row of the ask above it
          rather than as a section of its own, which is what the gap under
          "Your call" actually was. Its node sits on the CARD's left rule, one
          x further in than the spine's; the offset is in the stylesheet. */}
      <div className={styles.chH}>
        <span className={styles.chNode} aria-hidden="true" />
        <span>
          {link
            ? <Link
                to={`/features?f=${encodeURIComponent(link)}`}
                className={styles.chLink}
                title={`Open ${source} on the Features screen`}
                onClick={() => onLeave?.()}
              >
                {source}<i className="fa-solid fa-arrow-up-right-from-square" />
              </Link>
            : source}
          {`${source ? ' · ' : ''}${source ? 'choose' : 'Choose'} ${COUNT_WORD[limit] ?? limit}`}
        </span>
        <span className={styles.sep} />
        {/* THE COUNT, once there is one to keep track of. "Chosen" alone cannot
            say that a second pick is still owed, and a player who took one of
            two would reasonably read the group as finished. */}
        <span className={styles.r}>
          {full ? 'Chosen' : limit > 1 && taken.length ? `${taken.length} of ${limit} chosen` : 'Clicking commits it'}
        </span>
      </div>

      {views.map(v => {
        const r = v.rider
        const isPicked = !!v.rider.on
        // Only what the limit actually excluded reads as passed over.
        const passed = full && !isPicked
        // The authored prose. `reveal` is the effect's own text and `text` the
        // question; for a blow the author writes the same sentence in both, so
        // preferring the prose avoids printing it twice.
        const body = r.reveal || r.text
        return (
          <button
            key={v.index} type="button"
            className={cx(styles.opt, isPicked && styles.picked, passed && styles.passed)}
            aria-pressed={isPicked}
            onClick={full || isPicked ? undefined : () => onPick(v.index)}
            {...tipProps(showTip, () => ({
              k: r.label,
              v: isPicked ? 'Chosen for this roll'
                : passed ? 'Not taken — undo to change'
                : `One of ${views.length} — clicking commits it`,
              hint: full ? null : 'Click to choose',
            }))}
          >
            <div className={styles.optHead}>
              <span className={styles.optMark}><i className="fa-solid fa-diamond" /></span>
              <span className={styles.optName}>{r.label}</span>
              {isPicked && <span className={styles.optTag}><i className="fa-solid fa-lock" />Locked in</span>}
              {passed && <span className={styles.optTag}>Not taken</span>}
            </div>
            {body && <div className={styles.optText}><Inline text={body} /></div>}
          </button>
        )
      })}

      {/* ANSWERING SPENT IT. No Consume — that was the chore Held deletes — so
          the only control left is the way back. */}
      {picked && (
        <div className={styles.chFoot}>
          <button type="button" className={styles.undo} onClick={onUndo}>
            <i className="fa-solid fa-rotate-left" />Undo
          </button>
          <span className={styles.spentTag}>Spent</span>
        </div>
      )}
    </div>
  )
}

/** UNRESOLVED — the toggle. Formula, never a pre-rolled number, until the
 *  player says yes. Once rolled it locks. */
function Ask({ v, folded, onPatch, onFold, onRolled, showTip, burst, now, onLeave }: {
  v: RiderView
  folded: boolean
  onPatch: (index: number, patch: Partial<RiderView['rider']>) => void
  onFold: () => void
  onRolled: () => void
  showTip: ShowTip
  /** This rider's own roll resolving, when it was just rolled (lib/resolve.ts). */
  burst: { dice: number[]; total: number } | null
  now: number
  onLeave?: () => void
}) {
  const r = v.rider
  /* THE ROLL IS WHEN YOU WANT THE RULE. A decision you are being asked to make
     is exactly the moment the feature's full text is worth reaching, and the
     Features screen already holds it. */
  const link = featureLink(r.sourceGid)
  const locked = v.kind === 'value' && !!r.rolled
  const faces: Die[] = r.rolledDice ?? []
  const onAttack = v.group === 'Attack' || v.group === 'Check' || v.group === 'Save'
  const lockAt = burst?.total ?? 0

  return (
    <div className={cx(styles.rider, !r.on ? styles.off : locked ? styles.locked : styles.on,
      folded && styles.foldedRider)}>
      {/* The head FOLDS; only the switch toggles. Two gestures in one row, and
          the switch is the one that changes the roll — so it is the one that
          needs a deliberate hit, not the whole row. */}
      <div className={styles.rdHead} onClick={onFold}>
        <button
          type="button" className={styles.rdSw}
          role="switch" aria-checked={r.on} aria-label={`${r.label} applies`}
          onClick={e => { e.stopPropagation(); onPatch(v.index, { on: !r.on }) }}
        />
        {/* THE LINK GOES ON THE NAME, and the source line goes with it. An
            effect is usually named after the feature carrying it, so printing
            both was a stutter — and matching them to decide only worked when
            the two strings agreed exactly, which authored data does not
            promise ("Condemning Strike" on "Condeming Strike"). The link's
            title names the feature, so nothing is lost by not repeating it. */}
        {link
          ? <Link
              to={`/features?f=${encodeURIComponent(link)}`}
              className={cx(styles.rdName, styles.rdLink)}
              title={`Open ${r.source} on the Features screen`}
              onClick={e => { e.stopPropagation(); onLeave?.() }}
            >
              {r.label}<i className="fa-solid fa-arrow-up-right-from-square" />
            </Link>
          : (<>
              <span className={styles.rdName}>{r.label}</span>
              <span className={styles.rdSrc}>{r.source}</span>
            </>)}
        {v.kind === 'flag' && v.grants && (
          <span className={cx(styles.flag, !r.on && styles.ghost)} data-f={r.on ? v.grants.toLowerCase() : undefined}>
            {r.on && <i className={`fa-solid ${FLAG_ICON[v.grants]}`} />}{v.grants}
          </span>
        )}
        {v.kind === 'value' && r.on && r.rolled && (
          <span className={styles.rdVal}><Val v={riderAmount(r)} lockAt={lockAt} now={now} seed={40} />{onAttack ? ' atk' : r.dmgType ? ` ${r.dmgType}` : ''}</span>
        )}
        {v.kind === 'note' && r.on && <span className={styles.rdVal}><i className="fa-solid fa-eye" /></span>}
        <span className={styles.rdFold}><i className="fa-solid fa-chevron-down" /></span>
      </div>

      {!folded && (
        <div className={styles.rdBody}>
          {/* The authored question, verbatim. It is the only thing that says what
              the player is actually being asked. */}
          {r.text && <div className={styles.rdText}><Inline text={r.text} /></div>}

          {/* What answering YES reveals. Rendered for ANY rider carrying it, not
              just a note-kind one: a note grouped with a contribution becomes a
              VALUE rider (the contribution outranks the prose), and gating this
              on the kind is how the prose then vanished. §25's inline compute
              already ran, so this is the sentence with its number in it. */}
          {r.on && r.reveal && <div className={styles.rdReveal}><Inline text={r.reveal} /></div>}

          {v.kind === 'note' ? (
            // Prose and nothing else — there is no value, so there is nothing to
            // show until the player says the condition held.
            r.on
              ? null
              : <div className={styles.rdHint}><i className="fa-solid fa-diamond" />Toggle on to reveal</div>
          ) : v.kind === 'flag' ? (
            r.on
              ? <div className={styles.rdGrant}>
                  <span className={styles.flag} data-f={v.grants?.toLowerCase()}>
                    <i className={`fa-solid ${FLAG_ICON[v.grants!]}`} />{v.grants}
                  </span>granted to this roll
                </div>
              : <div className={styles.rdCond}><i className="fa-solid fa-diamond" />Condition is yours to judge · grants {v.grants}</div>
          ) : locked ? (<>
            <div className={styles.rdResult}>
              <span className={styles.form}>{r.formula}</span>
              {faces.map((d, i) => (
                <span key={i}>
                  {i > 0 && <span className={styles.op}>+</span>}
                  <DieChip d={d} locked showTip={showTip} lockAt={burst?.dice[i] ?? 0} now={now} seed={41 + i} />
                </span>
              ))}
              <span className={styles.eq}>=</span>
              <span className={styles.res}><Val v={v.value ?? ''} lockAt={lockAt} now={now} seed={60} /></span>
              {r.dmgType && <span className={styles.lType} data-t={r.dmgType.toLowerCase()} style={{ marginLeft: 4, ...dt(r.dmgType) }}>{r.dmgType}</span>}
            </div>
            {/* Says the quiet part: the number is settled. Toggling reuses it. */}
            <div className={styles.rdGrant}>
              <span className={styles.rdLock}><i className="fa-solid fa-lock" />Rolled · locked</span>
              toggling reuses this value
            </div>
          </>) : r.on ? (<>
            <div className={styles.rdCond}><i className="fa-solid fa-diamond" />Condition is yours to judge</div>
            <div className={styles.rdRun}>
              <span className={styles.rdForm}>{r.formula}{r.dmgType ? ` ${r.dmgType}` : ''}</span>
              <button type="button" className={styles.rdBtn}
                onClick={() => { onPatch(v.index, { rolled: true, rolledDice: rolledDiceTerms(r.dice) }); onRolled() }}>
                <span className={styles.bFrame} />
                <span className={styles.bIn}><i className="fa-solid fa-dice-d20" />Roll it</span>
              </button>
            </div>
          </>) : (<>
            <div className={styles.rdRun}><span className={styles.rdForm}>{r.formula}{r.dmgType ? ` ${r.dmgType}` : ''}</span></div>
            <div className={styles.rdHint}><i className="fa-solid fa-diamond" />Toggle on if it applies, then roll</div>
          </>)}
        </div>
      )}
    </div>
  )
}

/* ---------------- the catalog sheet ---------------- */

function CatalogSheet({ view, entry, onClose, onLeave }: {
  view: CatalogView | null; entry: RollEntry
  /** Dismiss THIS sheet, back to the roll list behind it. */
  onClose: () => void
  /** Leave the panel entirely. Following a link navigates away, and leaving the
   *  rail open over the screen you just asked for means dismissing it before you
   *  can read the thing you clicked through to. */
  onLeave: () => void
}) {
  const bodyRef = useRef<HTMLDivElement>(null)
  useEffect(() => { bodyRef.current?.scrollTo({ top: 0 }) }, [view])
  // "Interacts With" is not a second authored list — it is what the engine
  // actually found for this roll, which is the only version that cannot go
  // stale against the character's real state.
  const riders = (entry.riderGroups ?? []).flatMap(g => g.riders)

  return (
    <div className={styles.cat} role="dialog" aria-label="Catalog entry">
      <div className={styles.catBar}>
        <span className={styles.k}>Catalog Entry</span>
        <span className={styles.src}>Your copy · snapshotted</span>
        <button type="button" className={styles.catClose} onClick={onClose} aria-label="Close">
          <i className="fa-solid fa-xmark" />
        </button>
      </div>
      <div className={styles.catBody} ref={bodyRef}>
        {!view ? (
          // Unequipped, spent, or removed since the roll. The roll still happened.
          <div className={styles.catGone}>
            No longer carried<br />
            <span>This roll's subject is not on your sheet any more.</span>
          </div>
        ) : (<>
          <div className={styles.catName}>{view.name}</div>
          <div className={styles.catLine}>
            <span className={styles.school}><Icon name={view.icon} />{view.kind}</span>
            {view.school && (<><span className={styles.sep}>·</span><span>{view.school}</span></>)}
          </div>
          {(view.stats.length > 0 || view.damage.length > 0) && (
            <div className={styles.catGrid}>
              {view.stats.map(([k, val], i) => (
                <div key={i} className={styles.catCell}>
                  <span className={styles.k}>{k}</span><span className={styles.v}>{val}</span>
                </div>
              ))}
              {/* THE GRID DRAWS ITS OWN RULES, one per cell (border-right +
                  border-bottom), which only closes when every slot in the two
                  columns holds a cell. An odd stat count — a weapon has three:
                  Hand, Ability, Weight — leaves the second column of the last
                  row EMPTY, so nothing paints its right edge and the frame stops
                  dead. The full-width Damage row underneath then reads as a line
                  that suddenly grew a missing corner. A filler cell closes it. */}
              {view.stats.length % 2 === 1 && <div className={styles.catCell} aria-hidden="true" />}
              {view.damage.length > 0 && (
                <div className={cx(styles.catCell, styles.span2)}>
                  <span className={styles.k}>Damage</span>
                  <div className={styles.catDmg}>
                    {view.damage.map(([d, t], i) => <span key={i} data-t={t.toLowerCase()} style={dt(t)}>{d} {t}</span>)}
                  </div>
                </div>
              )}
            </div>
          )}
          {view.desc && (<>
            <span className={styles.catLbl}>Description</span>
            <Prose text={view.desc} className={styles.catDesc} />
          </>)}
          {riders.length > 0 && (<>
            <span className={styles.catLbl}>Interacts With</span>
            {riders.map((r, i) => {
              /* Only a feature can be opened — riders also come from items and
                 shard nodes, and the Features screen has no row for those. */
              const link = r.sourceGid?.startsWith('feature:') ? r.sourceGid : null
              /* The source name is printed beside the label to say WHICH thing
                 granted this. Once the label is a link to that thing, saying it
                 twice is noise — and it read as a stutter, because an effect is
                 usually named after the feature carrying it ("Condemning Strike"
                 on Condeming Strike). Linked: the name alone, and the source is
                 on the link's tooltip. Not linked: unchanged. */
              const showSource = !link && r.label.trim().toLowerCase() !== r.source.trim().toLowerCase()
              return (
              <div key={i} className={styles.catRider}>
                <div className={styles.rn}>
                  {link
                    ? <Link
                        to={`/features?f=${encodeURIComponent(link)}`}
                        className={styles.rLink}
                        title={`Open ${r.source} on the Features screen`}
                        onClick={onLeave}
                      >
                        {r.label}<i className="fa-solid fa-arrow-up-right-from-square" />
                      </Link>
                    : r.label}
                  {showSource && <span>{r.source}</span>}
                </div>
                <div className={styles.rt}>
                  {r.text
                    ? <Inline text={r.text} />
                    : r.op === 'add'
                      ? `Adds ${r.formula || r.flat}${r.dmgType ? ` ${r.dmgType}` : ''} to this roll.`
                      : `Grants ${r.op}.`}
                </div>
              </div>
              )
            })}
          </>)}
        </>)}
      </div>
    </div>
  )
}
