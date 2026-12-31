import type { SaveResult } from '../lib/saveResult'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useState } from 'react'
import { useDmStatus } from '../lib/dm'
import type { CharacterRow, CharacterSection, ShardTree } from '../lib/database.types'
import { burden, burdenTier } from '../lib/burden'
import { effectiveSheet } from '../lib/engine'
import { useFullscreen } from '../lib/fullscreen'
import { RestButton } from './RestButton'
import { HpControl } from './HpControl'
import styles from './Layout.module.css'

const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(' ')

interface Props {
  character: CharacterRow
  /** Atomic multi-section write — the Rest button resets sheet + resources together. */
  updateSections: (patch: Partial<Pick<CharacterRow, CharacterSection>>) => Promise<SaveResult>
  shardTrees?: Record<string, ShardTree>
  unread: number
  onHistory: () => void
}

/** Shared chrome. The HP pill opens damage/heal from any screen (HpControl);
 *  the Rest button beside it resets daily resources. */
export function Topbar({ character, updateSections, shardTrees = {}, unread, onHistory }: Props) {
  const { signOut } = useAuth()
  const { isDm } = useDmStatus()
  const { isFullscreen, toggle: toggleFullscreen } = useFullscreen()

  const [more, setMore] = useState(false) // phone only: what does not fit the one-row bar
  const level = character.identity?.level ?? 1
  const reputation = character.identity?.reputation ?? 0
  const gold = character.sheet?.coins?.gold ?? 0
  // Effective max — base + slotted-shard bonuses (lib/effects.ts). Current
  // HP itself is never shard-boosted; only the ceiling moves.
  const hpMax = effectiveSheet(character, shardTrees).hp?.max ?? character.sheet?.hp?.max ?? 0

  // Burden is derived from item weights (carried + equipped) vs STR-based
  // capacity — one shared helper, also read by the Inventory screen.
  const { current: burdenCurrent, max: burdenMax, ratio: burdenRatio } = burden(character, shardTrees)
  const overBurdened = burdenRatio > 1
  // The SRD tiers the Inventory already states, surfaced before capacity: a
  // slowed character should see it in the bar, not only when they are stuck.
  const tier = burdenTier(burdenCurrent, burdenMax)
  const burdenNote = overBurdened ? 'Over capacity'
    : tier === 'heavy' ? 'Heavily encumbered — speed −20 ft'
    : tier === 'encumbered' ? 'Encumbered — speed −10 ft' : undefined

  const flavor = [character.identity?.race, character.identity?.class].filter(Boolean) as string[]
  if (character.identity?.archetype) flavor.push(character.identity.archetype)
  if (character.identity?.background) flavor.push(character.identity.background)

  return (
    <header className={styles.topbar} role="banner">
      <div className={styles.topLeft}>
        <div className={styles.statBlock} aria-label="Level" data-tour="progress">
          <div className={styles.statRow}>
            <span className={styles.statNum}>{level.toString().padStart(2, '0')}</span>
            <span className={styles.statLabel}>Level</span>
          </div>
          <div className={styles.bar} aria-hidden="true"><i style={{ width: `${pct(level, 20)}%` }} /></div>
        </div>
        <div className={styles.statBlock} aria-label="Reputation" data-tour="progress">
          <div className={styles.statRow}>
            <span className={styles.statNum}>{reputation.toString().padStart(2, '0')}</span>
            <span className={styles.statLabel}>Reputation</span>
          </div>
          <div className={styles.bar} aria-hidden="true"><i style={{ width: `${pct(reputation, 100)}%` }} /></div>
        </div>
        <HpControl character={character} effMax={hpMax} updateSections={updateSections} />
      </div>

      <div className={styles.topCenter}>
        <div className={styles.charName}>{character.name}<span className={styles.cursor}>█</span></div>
        {flavor.length > 0 && (
          <div className={styles.charSub}>
            {flavor.map((f, i) => (
              <span key={f}>
                {i > 0 && <span className="sep">/</span>}
                {' '}{f}{' '}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className={styles.topRight}>
        <div className={styles.burdenBlock} aria-label={burdenNote ? `Burden, ${burdenNote}` : 'Burden'} title={burdenNote} data-tour="load">
          <span className="ic">⚖</span>
          <span className={`val${overBurdened || tier === 'heavy' ? ' low' : tier === 'encumbered' ? ' warn' : ''}`}>{burdenCurrent} / {burdenMax}</span>
          <span className="lab">Burden</span>
        </div>
        <div className={styles.coinBlock} aria-label="Gold" data-tour="load">
          <span className="ic">⊙</span>
          <span className="val">{gold.toLocaleString()}</span>
          <span className="lab">Gold</span>
        </div>
        <RestButton character={character} updateSections={updateSections} shardTrees={shardTrees} />
        <button
          type="button" className={styles.signOut} onClick={toggleFullscreen}
          title={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
        >
          <i className={`fa-solid ${isFullscreen ? 'fa-compress' : 'fa-expand'}`} aria-hidden="true" />
        </button>
        {/* Only the DM sees this, and only because they already can: the console
            self-gates on dm_users and every catalog it reads is DM-only by RLS.
            Hiding it from players is tidiness, not security — a player who typed
            /dm has always been bounced straight back. */}
        {isDm && (
          <Link to="/dm" className={cx(styles.signOut, styles.dmLink)} title="Operator Console">
            <i className="fa-solid fa-terminal" aria-hidden="true" /> DM
          </Link>
        )}
        {/* Icon-only like fullscreen: the topbar's right run has no width to
            spare once labels sit at the legibility floor, and sign-out is the
            rarest action on it. Named for screen readers and on hover. */}
        <button type="button" className={styles.signOut} onClick={() => signOut()} title="Sign out" aria-label="Sign out">
          <i className="fa-solid fa-right-from-bracket" aria-hidden="true" />
        </button>
        <button
          type="button" className={styles.bellBtn} onClick={onHistory}
          aria-label={unread ? `History, ${unread} unread` : 'History'}
        >
          <i className="fa-solid fa-bell" aria-hidden="true" />
          {unread > 0 && <span>{unread}</span>}
        </button>
        <button
          type="button" className={styles.moreBtn} onClick={() => setMore(m => !m)}
          aria-expanded={more} aria-label="More" data-tour="progress"
        >
          <i className="fa-solid fa-ellipsis-vertical" aria-hidden="true" />
        </button>
      </div>

      {more && (
        <>
          <button type="button" className={styles.moreScrim} aria-label="Close menu" onClick={() => setMore(false)} />
          <div className={styles.moreMenu} onKeyDown={e => { if (e.key === 'Escape') setMore(false) }}>
            <dl>
              <dt>Level</dt><dd>{level}</dd>
              <dt>Reputation</dt><dd>{reputation}</dd>
              <dt>Burden</dt><dd className={overBurdened || tier === 'heavy' ? 'low' : tier === 'encumbered' ? 'warn' : ''}>{burdenCurrent} / {burdenMax}</dd>
            </dl>
            <button type="button" onClick={toggleFullscreen}>
              <i className={`fa-solid ${isFullscreen ? 'fa-compress' : 'fa-expand'}`} aria-hidden="true" /> {isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            </button>
            {isDm && <Link to="/dm"><i className="fa-solid fa-terminal" aria-hidden="true" /> DM console</Link>}
            <button type="button" onClick={() => signOut()}>
              <i className="fa-solid fa-right-from-bracket" aria-hidden="true" /> Sign out
            </button>
          </div>
        </>
      )}
    </header>
  )
}

function pct(value: number, max: number): number {
  if (max <= 0) return 0
  return Math.max(0, Math.min(100, (value / max) * 100))
}
