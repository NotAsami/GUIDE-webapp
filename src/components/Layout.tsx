import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useCharacter } from '../lib/character'
import { useAuth } from '../lib/auth'
import { useShardCatalog } from '../lib/shardCatalog'
import { useOpenShop } from '../lib/shops'
import { useOpenLoot } from '../lib/loot_open'
import { Topbar } from './Topbar'
import { Bottombar } from './Bottombar'
import { RollToast } from './RollToast'
import { SystemToasts } from './SystemToasts'
import { NotificationPanel } from './NotificationPanel'
import { useNotifications } from '../lib/notifications'
import { describe } from '../lib/notificationView'
import { viewport } from '../lib/uiScale'
import type { SentVoiceMsg } from '../lib/voice'
import { ShopTakeover } from './ShopTakeover'
import { LootTakeover } from './LootTakeover'
import { HandoutDock } from './Handout'
import { liveFor, pushKey, useHandouts } from '../lib/handouts'
import { RollContextPanel } from './RollContextPanel'
import { Triggers } from './Triggers'
import { fireTrigger } from '../lib/triggers'
import type { RollEntry } from '../lib/rolls'
import { PartyHud } from './PartyHud'
import { Tour } from './Tour'
import { usePartyPresence } from '../lib/presence'
import { answerArmed } from '../lib/graphState'
import { publicVitals, vitalsEqual } from '../lib/vitals'
import { advanceTurn, turnRecharge } from '../lib/turns'
import { useRollLog } from '../lib/rolls'
import { sendFoundry, useFoundryMessages, useFoundryTurn } from '../lib/foundry'
import { cssVar, rollCard } from '../lib/foundryChat'
import { pendingOf } from '../lib/rollView'
import { unlockChime } from '../lib/chime'
import { pushableEffects } from '../lib/foundryDamage'
import { useFoundryTarget } from '../lib/target'
import { ammoStacksFor, rollWeapon } from '../lib/weaponRoll'
import { initiativeRoll } from '../lib/initiative'
import { attackRolled } from '../lib/graphState'
import { effectiveSheet } from '../lib/engine'
import { useGraph } from '../lib/useGraph'
import { ScopeContext } from '../lib/markdown'
import { turnGraphPatch } from '../lib/graphState'
import type { ActiveEffect, EquippedWeapon } from '../lib/database.types'
import type { CharacterRow } from '../lib/database.types'
import styles from './Layout.module.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import { applyRenames } from '../lib/rename'

export function Layout() {
  const { session, loading: authLoading, signOut } = useAuth()
  const { catalog: shardTrees } = useShardCatalog()
  const { character, loading, error, saveError, dismissSaveError, updateSection, updateSections, refetch } = useCharacter(shardTrees)
  const nav = useNavigate()

  // Where am I — for the tab title and the screen reader. Unknown routes get
  // no name: NotFound carries its own <h1>.
  const { pathname } = useLocation()
  const screenName = screenNameFor(pathname)
  /* What every player screen reads: the row with active renames applied
     ("Fire Bolt" shown as "Fire Beam" from level 7). Display-only — character.ts
     strips them from every write. Same object when nothing is renamed. */
  const shown = useMemo(() => (character ? applyRenames(character, shardTrees) : character), [character, shardTrees])
  useEffect(() => {
    document.title = screenName && character ? `${screenName} · ${character.name} — G.U.I.D.E.` : 'G.U.I.D.E. Codex'
  }, [screenName, character?.name])

  /* Announce this character on the party-presence channel while the app is
     open — lights the Link LED on the DM's Operator Console, and carries the
     public vitals to every other player's HUD.

     THE SAME OBJECT that gets written to `characters.public_vitals` on the next
     save (lib/character.ts). Computing it here rather than reading the column
     back means the broadcast is never a save behind. Held stable through
     vitalsEqual so a journal entry or an item move does not re-track. */
  const myVitals = useMemo(
    () => (character ? publicVitals(character, shardTrees) : null),
    [character, shardTrees],
  )
  const vitalsRef = useRef(myVitals)
  if (myVitals && !vitalsEqual(vitalsRef.current, myVitals)) vitalsRef.current = myVitals
  const presence = usePartyPresence(character?.id, vitalsRef.current)

  // Shop open/dismiss state lives HERE, not inside ShopTakeover, so the
  // Bottombar's "Reopen Shop" button can see it too. "Leave Shop" is a local
  // dismissal only (players can't close a shop server-side) — a fresh
  // opening (tracked via wasVisibleRef, same "was it visible last render"
  // trick ShopTakeover used to own) always clears a stale dismissal.
  const { shop, refetch: refreshShop } = useOpenShop(character?.id)
  const [shopDismissed, setShopDismissed] = useState(false)
  const wasShopVisibleRef = useRef(false)
  useEffect(() => {
    if (shop && !wasShopVisibleRef.current) setShopDismissed(false)
    wasShopVisibleRef.current = !!shop
  }, [shop])

  /* Same lifecycle as the shop, and for the same reason: a player cannot close
     a roll server-side, so Close is a LOCAL dismissal. A fresh push (tracked the
     same "was it visible last render" way) clears a stale one, otherwise
     dismissing one roll would hide the next. */
  const { roll: lootRoll } = useOpenLoot(character?.id)
  const [lootDismissed, setLootDismissed] = useState(false)
  const wasLootVisibleRef = useRef(false)
  useEffect(() => {
    if (lootRoll && !wasLootVisibleRef.current) setLootDismissed(false)
    wasLootVisibleRef.current = !!lootRoll
  }, [lootRoll])

  /* HANDOUTS open beside the game. A push opens the dock on its own — that is
     the DM handing you something — and Recall closes it again; opened from the
     Journal it is reading, and stays until the player closes it. Closing a push
     is remembered per push (localStorage), so a reload does not reopen it but
     the next push does. */
  const { handouts, seen: seenHandouts, markSeen, dismissed, dismiss } = useHandouts(character?.id)
  const [dock, setDock] = useState<{ id: string; arrive: boolean } | null>(null)
  const live = character ? liveFor(handouts, character.id, dismissed) : null
  const liveKey = live ? pushKey(live) : null
  useEffect(() => { if (live) setDock({ id: live.id, arrive: true }) }, [liveKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const docked = dock ? handouts.find(h => h.id === dock.id) ?? null : null
  const onMyScreen = !!(docked && character && docked.on_screen.includes(character.id))
  useEffect(() => {
    // Taken back entirely, or a push the DM recalled.
    if (dock && (!docked || (dock.arrive && !onMyScreen))) setDock(null)
  }, [dock, docked, onMyScreen])
  useEffect(() => { if (docked) markSeen(docked.id) }, [docked, markSeen])
  const closeDock = () => {
    if (docked && onMyScreen) dismiss(docked)
    setDock(null)
  }

  /* Plain open/closed state, and ONLY THE PLAYER CHANGES IT.
     No auto-open on a roll and no restore across a reload: this panel is a modal
     with a scrim over the whole app, so a copy of it appearing on its own is an
     interruption you have to dismiss before you can do anything else. The toast
     and the counted badge already say a roll landed and where to read it. */
  const [rollPanelOpen, setRollPanelOpen] = useState(false)

  /* THE HISTORY of what the DM sent. On a very wide screen it is a column that
     stays open (remembered per browser); elsewhere it is a drawer that closes
     when it takes you somewhere. */
  const notes = useNotifications(character?.id)
  const wide = useWide()
  const [history, setHistory] = useState<{ focusMid?: string } | null>(() => {
    try { return localStorage.getItem(PINNED_KEY) === '1' && viewport().w >= WIDE ? {} : null } catch { return null }
  })
  const showHistory = (next: { focusMid?: string } | null) => {
    setHistory(next)
    if (!wide) return
    try { localStorage.setItem(PINNED_KEY, next ? '1' : '0') } catch { /* private mode: just don't remember */ }
  }
  /* Pinned means BESIDE: the game gets narrower, nothing sits under the column. */
  const pinned = wide && !!history
  useEffect(() => {
    document.documentElement.classList.toggle(styles.historyPinned, pinned)
    return () => document.documentElement.classList.remove(styles.historyPinned)
  }, [pinned])

  const openFromNotice = (msg: SentVoiceMsg) => {
    const { to } = describe(msg)
    if (msg.mid) notes.markSent(msg.mid)
    if (!wide) setHistory(null)
    if (to) nav(to, msg.kind === 'handout' ? { state: { tab: 'handouts' } } : undefined)
  }

  /* ADVANCING A TURN is one write and one roll-log entry.
     The entry is the point. A ticking effect comes back as an UNRESOLVED rider,
     so the player rolls the poison themselves in the panel — the app never rolls
     damage on someone's behalf while they are not looking, which is the same rule
     §7 applies to every other conditional contribution. Expiries are results, so
     they read as lines. */
  const { addRoll, updateRoll } = useRollLog()
  const activeNow = ((character?.resources ?? {}) as { activeEffects?: ActiveEffect[] }).activeEffects ?? []
  /* The same memo every roll uses. Advance Turn needs it to ask which armed
     modifiers were authorised by a variable that is about to reset. */
  const graph = useGraph(character, shardTrees)
  const offerRef = useRef<((entry: RollEntry, use: boolean) => void) | null>(null)
  async function doAdvanceTurn() {
    if (!character) return
    const res = (character.resources ?? {}) as { activeEffects?: ActiveEffect[] }
    const { next, expired, counted, ticks, running } = advanceTurn(res.activeEffects ?? [])

    /* ONE WRITE for the whole turn boundary. `turnGraphPatch` resets the
       `resetOn: 'turn'` variables and then, against the scope that reset
       produced, drops the arms those variables were gating — order it owns
       rather than the caller, because getting it backwards leaves a Brutal
       Strike armed under a Reckless Attack that has already lapsed. */
    const turn = turnGraphPatch(character, graph, shardTrees)
    /* Per-turn USES come back here too, and in the same write — a feature that
       recharged but whose counter landed in a second round trip is a use the
       player may or may not have depending on the network. */
    const recharged = turnRecharge(character.sheet?.features, graph.scope)
    const patch: Partial<Pick<CharacterRow, 'resources' | 'sheet'>> = {
      resources: { ...(turn?.resources ?? res), activeEffects: next } as CharacterRow['resources'],
    }
    if (recharged) patch.sheet = { ...(character.sheet ?? {}), features: recharged.features }
    if (!(await updateSections(patch)).ok) return
    fireTrigger('turnStart')

    addRoll({
      kind: 'custom', title: 'Turn Advanced', icon: 'fa-forward-step',
      subtitle: running ? `${running} still counting down` : 'nothing left on a timer',
      /* EVERY countdown reports, not just the ones that ended. Seeing only
         expiries means pressing the button four times in a row shows nothing at
         all and then suddenly "cleared" — which reads as three broken presses
         followed by one that worked. */
      lines: [
        // Just where it LANDED. "Turns remaining 3 → 2" fights itself — the
        // label promises a remainder and the value shows a transition, so the
        // reader has to work out which number is the answer.
        ...counted.map(e => ({
          label: e.name,
          total: `${e.turns}`,
          breakdown: e.turns === 1 ? 'last turn' : 'turns remaining',
        })),
        ...expired.map(e => ({ label: e.name, total: 'cleared', breakdown: 'wore off', tone: 'buff' as const })),
        /* A variable that reset and an arm that lapsed are both things the
           button silently changed. Reporting them is the same rule the
           countdowns follow: a turn that alters state and says nothing reads as
           a button that did not work.
           WHAT ENDED IS NAMED; WHAT FOLLOWED FROM IT IS COUNTED. One Reckless
           Attack lapsing takes six modifiers with it, and six lines all reading
           "armed under something that ended" bury the one line that explains
           them — the report of a single press ran to eight rows and read as an
           error log. The names ride in the breakdown, where a player who wants
           them can still find them. */
        ...(turn?.ended ?? []).map(label => ({
          label, total: 'ended', breakdown: 'lasted until the start of your turn', tone: 'buff' as const,
        })),
        ...(turn?.disarmed?.length
          ? [{
            label: turn.disarmed.length === 1 ? turn.disarmed[0] : `${turn.disarmed.length} modifiers`,
            total: 'lapsed',
            breakdown: turn.disarmed.length === 1
              ? 'armed under something that ended'
              : `armed under something that ended — ${turn.disarmed.join(', ')}`,
            tone: 'buff' as const,
          }]
          : []),
        ...(recharged?.names.length
          ? [{
            label: recharged.names.length === 1 ? recharged.names[0] : `${recharged.names.length} features`,
            total: 'recharged',
            breakdown: recharged.names.length === 1
              ? 'once per turn'
              : `once per turn — ${recharged.names.join(', ')}`,
            tone: 'buff' as const,
          }]
          : []),
        ...(counted.length === 0 && expired.length === 0 && ticks.length === 0
          && !turn?.ended.length && !turn?.disarmed.length && !recharged
          ? [{ label: 'No change', total: '—', breakdown: 'nothing on a timer' }]
          : []),
      ],
      // A tick is a roll the PLAYER still owes, so it arrives as a manual rider —
      // the same shape an `ask` uses, which is what keeps the ROLLS badge counting
      // it until they deal with it.
      riderGroups: ticks.length
        ? [{
          label: 'Turn',
          riders: ticks.map(t => ({
            label: t.name, source: 'Start of turn', op: 'add' as const,
            formula: t.dice, flat: 0, dice: [t.dice],
            when: 'manual' as const, on: false,
            text: `${t.name} — roll ${t.dice}`,
          })),
        }]
        : undefined,
    })
  }

  /* FOUNDRY DRIVES THE TURN when the bridge is up. The same one write the
     button makes — a turn that began on the battlemap and a turn the player
     pressed for are the same turn, so they must not be two code paths. Nothing
     opens: the roll-log entry and the ROLLS badge do the telling, exactly as
     they do for the button (§ "UI must not nag"). With Foundry closed this
     never fires and the button is still the way. */
  useFoundryTurn(character?.id, () => void doAdvanceTurn())

  /* THE HOTBAR ASKS, THE CODEX ROLLS.
     A macro in Foundry sends a request and the swing happens here — the same
     lib/weaponRoll the Equipment button uses, because a swing asked for from
     the map must be the same swing as one pressed on the card.
     Mounted in the Layout rather than on Equipment, which is the whole point:
     the request arrives whatever screen the player is looking at, and a roll
     that only worked while you had the right tab open would not save anybody
     a screen swap.
     NO PRIMING SHEET. Pressing Attack in the app offers armable modifiers
     first when there are any; there is nobody looking at that screen here, so
     it rolls with whatever is already armed. */
  /* AND THE OTHER DIRECTION: what the codex says is on this character, onto
     their token. Keyed on the effects themselves, so it fires when one is
     applied or ends and not on every unrelated write to the row — and on mount,
     so a reload restates it rather than leaving the map holding whatever it
     had. The bridge reconciles; this only ever says what is true now. */
  const ownEffects = ((character?.resources ?? {}) as { activeEffects?: ActiveEffect[] }).activeEffects ?? []
  const effectsKey = ownEffects.map(e => `${e.id}:${e.name}`).join('|')
  useEffect(() => {
    if (!character) return
    void sendFoundry({ kind: 'effects', character: character.id, effects: pushableEffects(ownEffects) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [character?.id, effectsKey])

  /* THE FIRST GESTURE BUYS THE SOUND. A browser will not let a page make noise
     until someone has touched it, and the case that matters most is the one
     where they never will — the player is in Foundry and this tab is behind
     it. Spent once, on mount. */
  useEffect(() => { unlockChime() }, [])

  const foundryTarget = useFoundryTarget(character?.id)
  useFoundryMessages(async msg => {
    /* FOUNDRY ASKED FOR INITIATIVE. Answered here rather than on the Stats
       screen because the player can be on any screen, or none — the tab behind
       Foundry is exactly the case. Same function the INIT cell calls. */
    if (msg.kind === 'initRequest') {
      if (character && msg.character === character.id) {
        void initiativeRoll({
          character, graph, sheet: effectiveSheet(character, shardTrees), addRoll, updateRoll,
          saveResources: r => updateSection('resources', r), req: msg.req,
        })
      }
      return
    }
    if (msg.kind !== 'request' || !character || msg.character !== character.id) return
    const weapon = ((character.equipped ?? {}) as { weapons?: EquippedWeapon[] }).weapons
      ?.find(w => w.id === msg.weapon)
    if (!weapon) return
    const out = rollWeapon({
      character, weapon, sheet: effectiveSheet(character, shardTrees), graph,
      // The screen has a nocked stack; a request has nobody to ask, so it draws
      // the first thing within reach — the same order the screen defaults to.
      ammo: ammoStacksFor(character)[0] ?? null,
      target: foundryTarget,
    })
    if (!out.rolled) { addRoll(out.entry); return }
    const rollId = crypto.randomUUID()
    const saved = await updateSections({
      resources: attackRolled(character, out.arms, rollId) as CharacterRow['resources'],
      ...(out.inventory ? { inventory: out.inventory as unknown as CharacterRow['inventory'] } : {}),
    })
    if (!saved.ok) return
    const entry = addRoll(out.entry, rollId)
    /* AND STRAIGHT BACK TO THE CHAT LOG. A swing asked for from the map that
       said nothing on the map read as a macro that had not worked — the player
       is looking at Foundry, which is the entire reason they pressed a macro
       rather than the button.
       ONLY WHEN THERE IS NOTHING LEFT TO ANSWER. A roll with an offered arm on
       it is still moving, and posting the total before the player has taken or
       declined it publishes a number that is about to change. Those stay for
       the panel's own control, which is the one place the decision can be
       made. */
    if (pendingOf(entry).asks === 0) {
      void sendFoundry({
        kind: 'roll', character: character.id, roll: entry.id,
        title: entry.title, ...rollCard(entry, cssVar, graph.scope),
      }).then(ok => { if (ok) updateRoll(entry.id, { posted: true }) })
    }
  })

  async function handleSignOut() {
    await signOut()
    nav('/login', { replace: true })
  }

  useEffect(() => {
    if (!authLoading && !session) nav('/login', { replace: true })
  }, [authLoading, session, nav])

  /* THE SHAPE OF THE SCREEN, not the word "loading". Everything about the
     chrome is known before the character row lands — the bar heights, the
     labels, where each column sits — so it paints, and only the values the row
     feeds are skeletons. The body gets ONE neutral band rather than a guessed
     number of cards: which screen is underneath decides what goes there, and a
     row count guessed wrong flickers worse than no ghosts at all. */
  if (authLoading || loading) {
    return (
      <>
        <div className="stage" />
        <div className="scanlines" />
        <div className="vignette" />
        <div className={styles.shell}>
          <header className={styles.topbar} role="banner" aria-busy="true">
            <div className={styles.topLeft}>
              {['Level', 'Reputation'].map(lab => (
                <div key={lab} className={styles.statBlock}>
                  <div className={styles.statRow}>
                    <span className="sk" style={{ display: 'inline-block', width: 26, height: 16 }} />
                    <span className={styles.statLabel}>{lab}</span>
                  </div>
                  <div className="sk" style={{ width: 96, height: 3 }} />
                </div>
              ))}
              <div className={styles.hpBlock}>
                <span className="ic">♥</span>
                <span className="sk" style={{ display: 'inline-block', width: 58, height: 14 }} />
                <span className="lab">HP</span>
              </div>
            </div>
            <div className={styles.topCenter}>
              <span className="sk" style={{ display: 'block', width: 196, height: 17, margin: '0 auto' }} />
              <span className="sk" style={{ display: 'block', width: 128, height: 8, margin: '7px auto 0' }} />
            </div>
            <div className={styles.topRight}>
              <div className={styles.burdenBlock}>
                <span className="ic">⚖</span>
                <span className="sk" style={{ display: 'inline-block', width: 48, height: 14 }} />
                <span className="lab">Burden</span>
              </div>
              <div className={styles.coinBlock}>
                <span className="ic">⊙</span>
                <span className="sk" style={{ display: 'inline-block', width: 44, height: 14 }} />
                <span className="lab">Gold</span>
              </div>
            </div>
          </header>
          <main className={styles.main}>
            <div style={{ display: 'grid', placeItems: 'center', height: '100%', padding: 24 }} aria-busy="true">
              <div
                className="sk"
                style={{
                  width: 'min(900px, 80%)', height: 168,
                  border: '1px solid color-mix(in srgb, var(--beige-dim) 35%, transparent)',
                }}
              />
            </div>
          </main>
          <footer className={styles.bottombar} />
        </div>
      </>
    )
  }

  if (error && !character) {
    return (
      <>
        <div className="stage" />
        <div className="scanlines" />
        <div className="vignette" />
        <CenterMessage>
          <p style={{ color: 'var(--danger-hot)' }}>Link to the Codex failed</p>
          <p style={{ color: 'var(--muted)', fontSize: 12, textTransform: 'none', letterSpacing: '0.04em', marginTop: 12 }}>
            Your record could not be read. Reload to try again — if it keeps failing, tell your DM.
          </p>
          <button type="button" onClick={() => window.location.reload()} style={RETRY_BTN}>Reload</button>
          <TechDetail>
            {error}
            <br />If this is an RLS error, confirm a character row is owned by this auth user id.
          </TechDetail>
          <SignOutButton onClick={handleSignOut} />
        </CenterMessage>
      </>
    )
  }

  if (!character) {
    return (
      <>
        <div className="stage" />
        <div className="scanlines" />
        <div className="vignette" />
        <CenterMessage>
          <p>No character is bound to this account yet.</p>
          <p style={{ color: 'var(--muted)', fontSize: 12, textTransform: 'none', letterSpacing: '0.04em', marginTop: 12 }}>
            Ask your DM to bind your character, then reload.
          </p>
          <TechDetail>
            A row in <code>characters</code> owned by this account's user id binds it.
          </TechDetail>
          {session?.user?.email && (
            <p style={{ color: 'var(--beige-dim)', fontSize: 10, letterSpacing: '0.12em', marginTop: 16 }}>
              Signed in as {session.user.email}
            </p>
          )}
          <SignOutButton onClick={handleSignOut} />
        </CenterMessage>
      </>
    )
  }

  /* ONE PROVIDER FOR THE WHOLE PLAYER APP. Everything authored that a player
     reads - a feature's summary, an item's flavour, a shop blurb, a rider's
     label - resolves `{...}` against THIS character, because this is the only
     character in view. Screens no longer each decide whether to interpolate;
     they render prose and it computes. */
  return (
    <ScopeContext.Provider value={graph.scope}>
      <div className="stage" />
      <div className="scanlines" />
      <div className="vignette" />
      <Sweep />

      {/* One fragment under the top divider (cosmetic HUD telemetry). Kept
          deliberately sparse: every line of fake readout competes with the
          real labels for the same small mono type. */}
      <div className={`${styles.ticker} ${styles.below}`} aria-hidden="true">
        <span>SOULBOND 0x4F1A</span>
      </div>

      {/* Side-rails + corner frame are now per-screen (Codex owns the frame);
          each screen renders its own <Deco> so the rail text is screen-specific. */}

      <div className={styles.shell}>
        {saveError && <div role="alert" style={{ position: 'fixed', top: 12, left: '50%', transform: 'translateX(-50%)', zIndex: 1000, maxWidth: 600, padding: 16, background: 'var(--bg)', border: '1px solid var(--danger)', color: 'var(--beige)' }}>
          <span>{saveError}</span>{' '}
          <button type="button" onClick={dismissSaveError}>Dismiss</button>
        </div>}
        <a href="#main" className="skip-link">Skip to content</a>
        <Topbar character={character} updateSections={updateSections} shardTrees={shardTrees}
          unread={notes.unread} onHistory={() => showHistory(history ? null : {})} />
        <main id="main" tabIndex={-1} className={styles.main}>
          {screenName && <h1 className="sr-only">{screenName}</h1>}
          <Outlet context={{
            character: shown, updateSection, updateSections, shardTrees,
            handouts, seenHandouts, markHandoutSeen: markSeen, openHandout: (id: string) => setDock({ id, arrive: false }),
          }} />
        </main>
        <Bottombar
          shopOpen={!!shop} shopDismissed={shopDismissed} onReopenShop={() => setShopDismissed(false)}
          rollPanelOpen={rollPanelOpen} onToggleRollPanel={() => setRollPanelOpen(v => !v)}
          unread={notes.unread} historyOpen={!!history} onToggleHistory={() => showHistory(history ? null : {})}
        />
        {/* Fixed-position, in the flanks beside the nav — inside the shell so it
            sits under the shop takeover and the roll panel, not over them. */}
        <PartyHud presence={presence} />
      </div>

      <RollToast onOpen={() => setRollPanelOpen(true)} />
      {/* Operator pushes (grants / effects / notices) arrive here via the
          G.U.I.D.E. voice channel — top-right, clear of RollToast. */}
      <SystemToasts
        characterId={character.id} onArrive={() => void notes.refresh()} onOpen={openFromNotice}
        onHistory={msg => {
          if (msg?.mid) notes.markSent(msg.mid)
          void notes.refresh()
          showHistory({ focusMid: msg?.mid })
        }}
      />
      {history && (
        <NotificationPanel
          items={notes.items} pinned={pinned} focusMid={history.focusMid}
          onRead={notes.markRead} onReadAll={notes.markAll} onOpen={openFromNotice} onClose={() => showHistory(null)}
        />
      )}
      {/* Shop feature part 1: appears the instant the DM fires a shop open
          (shop_catalog RLS scopes it to this character or the whole party) —
          no route, no nav entry, exists only while a shop is live. */}
      <ShopTakeover character={character} refreshCharacter={async () => { await Promise.all([refetch(), refreshShop()]) }} shop={shop} dismissed={shopDismissed} onDismiss={() => setShopDismissed(true)} />
      <LootTakeover roll={lootRoll} dismissed={lootDismissed} onDismiss={() => setLootDismissed(true)} />
      {docked && dock && (
        <HandoutDock
          key={`${pushKey(docked)}:${dock.arrive}`} h={docked} arrive={dock.arrive}
          onClose={closeDock}
          onJournal={() => { setDock(null); if (onMyScreen) dismiss(docked); nav('/journal', { state: { handout: docked.id } }) }}
        />
      )}
      {/* Home only, and never over something the DM has just pushed. */}
      {session && pathname === '/' && !shop && !lootRoll && !dock && <Tour userId={session.user.id} />}
      {/* The character rides along so the panel's catalog sheet can resolve a
          roll's subject: every catalog table is DM-only, so the player's copy of
          the facts is the snapshot on their own row. */}
      <Triggers character={character} graph={graph} shardTrees={shardTrees}
        updateSection={updateSection} updateSections={updateSections} offerRef={offerRef} />
      {rollPanelOpen && (
        <RollContextPanel
          character={character} shardTrees={shardTrees}
          onAnswerArmed={(ids, at) => void updateSection('resources', answerArmed(character, ids, at) as CharacterRow['resources'])}
          onAdvanceTurn={() => void doAdvanceTurn()}
          turnState={{
            running: activeNow.filter(e => typeof e.turns === 'number').length,
            ticking: activeNow.filter(e => !!e.tick?.trim()).length,
          }}
          onClose={() => setRollPanelOpen(false)}
          onOffer={(entry, use) => offerRef.current?.(entry, use)}
        />
      )}
    </ScopeContext.Provider>
  )
}

/** Layout px at which the history can sit beside the screen: ultrawide only, a
 *  magnified 16:9 screen is still 1920 (lib/uiScale.ts). */
const WIDE = 2400
const PINNED_KEY = 'guide.history.pinned'

function useWide(): boolean {
  const [wide, setWide] = useState(() => viewport().w >= WIDE)
  useEffect(() => {
    const check = () => setWide(viewport().w >= WIDE)
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [])
  return wide
}

/** Cyan scan line that sweeps top→bottom every 7–11s. Remounting via `key`
 *  restarts the CSS animation cleanly (mirrors the mockup's reflow trick). */
function Sweep() {
  const [runKey, setRunKey] = useState(0)

  useEffect(() => {
    let timer: number
    const schedule = (delay: number) => {
      timer = window.setTimeout(() => {
        setRunKey(k => k + 1)
        schedule(7000 + Math.random() * 4000)
      }, delay)
    }
    schedule(2500) // first sweep a touch sooner so it's noticed
    return () => window.clearTimeout(timer)
  }, [])

  return <div key={runKey} className={runKey === 0 ? 'sweep' : 'sweep run'} aria-hidden="true" />
}

function SignOutButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        marginTop: 24, padding: '10px 28px',
        background: 'color-mix(in srgb, var(--danger) 8%, transparent)',
        border: '1px solid var(--danger)',
        color: 'var(--danger-hot)',
        fontFamily: 'var(--font-display)', fontSize: 12, letterSpacing: '0.3em',
        textTransform: 'uppercase', cursor: 'pointer',
      }}
    >
      Sign Out
    </button>
  )
}

/** Developer-facing detail under an in-world message: the raw error or setup
 *  steps stay one click away for the DM without being the first thing a
 *  player reads. */
function TechDetail({ children }: { children: React.ReactNode }) {
  return (
    <details style={{ marginTop: 18, maxWidth: 540, marginInline: 'auto', textAlign: 'left', textTransform: 'none', letterSpacing: '0.02em', fontSize: 11, color: 'var(--muted)' }}>
      <summary style={{ cursor: 'pointer', color: 'var(--beige-mid)', textTransform: 'uppercase', letterSpacing: '0.16em', textAlign: 'center' }}>Technical detail</summary>
      <div style={{ marginTop: 10, lineHeight: 1.6, wordBreak: 'break-word' }}>{children}</div>
    </details>
  )
}

const RETRY_BTN: React.CSSProperties = {
  display: 'block', margin: '20px auto 0', padding: '10px 28px',
  background: 'color-mix(in srgb, var(--cyan) 8%, transparent)',
  border: '1px solid var(--cyan)', color: 'var(--cyan-hot)',
  fontFamily: 'var(--font-display)', fontSize: 12, letterSpacing: '0.3em',
  textTransform: 'uppercase', cursor: 'pointer',
}

function CenterMessage({ children }: { children: React.ReactNode }) {
  return (
    <div style={{
      position: 'fixed', inset: 0, display: 'grid', placeItems: 'center',
      fontFamily: 'var(--font-mono)', fontSize: 12, letterSpacing: '0.22em',
      color: 'var(--cyan)', textTransform: 'uppercase', textAlign: 'center',
      zIndex: 100, padding: 24,
    }}>
      <div>{children}</div>
    </div>
  )
}

const SCREEN_NAMES: Record<string, string> = {
  '/': 'Codex', '/equipment': 'Equipment', '/inventory': 'Inventory', '/stat-panel': 'Stat Panel',
  '/features': 'Features', '/character': 'Rolls', '/shard': 'Shard', '/lore': 'Lore',
  '/journal': 'Journal', '/spellbook': 'Spellbook',
}

function screenNameFor(pathname: string): string | undefined {
  return pathname.startsWith('/story/') ? 'Story' : SCREEN_NAMES[pathname]
}
