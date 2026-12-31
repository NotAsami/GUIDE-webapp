/**
 * G.U.I.D.E. Bridge — the Foundry half of the codex integration.
 *
 * ONE broadcast channel, two directions:
 *   out  {kind:'turn'}    a combat turn began for a mapped actor
 *   in   {kind:'roll'}    post a settled codex roll to chat, as its character
 *   in   {kind:'actors'}  create/update the party actors from the codex rows
 *   out  {kind:'mapped'}  the actor-id -> character-id map, after a sync
 *
 * GM CLIENT ONLY. Foundry hooks are local to a client and only a GM may create
 * or update actors, so a player client running this would either duplicate the
 * turn message or fail the write. `game.user.isGM` is the whole guard.
 *
 * The module never reads or writes Postgres — it signs in only so the socket
 * has a real identity. Everything it knows arrives on the channel.
 */

const MOD = 'guide-bridge'
const CHANNEL = 'guide-foundry'
const EVENT = 'fvtt'

/** actor id -> character row id. A world setting, not a DB column: two PCs and
 *  a map the actor sync fills in on its own. */
const mapOf = () => game.settings.get(MOD, 'map') ?? {}
const charOf = (actorId) => mapOf()[actorId]
/* A LIVE actor only. An actor deleted in Foundry leaves its id behind in the
   map, and returning that dead id made every later sync create a fresh actor
   AND keep finding the dead one first — a new duplicate on every press. The
   map is pruned on save; this is the guard that makes a stale one harmless in
   the meantime. */
const actorOf = (charId) => {
  const map = mapOf()
  return Object.keys(map).find((a) => map[a] === charId && game.actors.get(a))
}

let ch = null
const send = (msg) => ch?.send({ type: 'broadcast', event: EVENT, payload: msg })

/** The UMD global from lib/supabase.umd.js. module.json loads it as a classic
 *  script, which SHOULD run before this ES module — the fallback exists because
 *  "should" is not a guarantee across Foundry versions, and the failure mode is
 *  a bridge that silently never connects. */
async function supabaseLib() {
  if (globalThis.supabase) return globalThis.supabase
  await new Promise((resolve, reject) => {
    const el = document.createElement('script')
    el.src = `modules/${MOD}/lib/supabase.umd.js`
    el.onload = resolve
    el.onerror = reject
    document.head.append(el)
  }).catch(() => null)
  return globalThis.supabase ?? null
}

Hooks.once('init', () => {
  const s = (key, name, hint, extra = {}) =>
    game.settings.register(MOD, key, {
      name, hint, scope: 'world', config: true, type: String, default: '', ...extra,
    })
  s('url', 'Supabase URL', 'https://<project>.supabase.co')
  s('key', 'Supabase anon key', 'The publishable/anon key — never the service-role key.')
  s('email', 'Bridge account email', 'The dedicated Supabase user this module signs in as.')
  s('password', 'Bridge account password', 'Stored in this world\u2019s settings.')
  game.settings.register(MOD, 'map', {
    scope: 'world', config: false, type: Object, default: {},
  })
})

/* THE RULES ENGINE, LOADED AND NOTHING MORE. The same WebAssembly module the
   codex runs (lib/engine/, copied here by `npm run engine:build`) loads in
   Foundry and answers one formula. A proof that the engine is portable: this
   module still never rolls and still knows nothing about features — nothing
   below reads `guideEngine`. A failure is a console line, never a broken bridge. */
let guideEngine = null
Hooks.once('ready', async () => {
  if (!game.user.isGM) return
  try {
    const engine = await import('./lib/engine/engine.js')
    await engine.default({ module_or_path: new URL('./lib/engine/engine_bg.wasm', import.meta.url) })
    const probe = engine.evalExpr('level / 2 + 1d6', { level: 7 })
    if (probe?.flat !== 3 || probe.dice?.[0] !== '1d6') throw new Error(`unexpected answer ${JSON.stringify(probe)}`)
    guideEngine = engine
    console.log(`${MOD} | rules engine loaded`)
  } catch (err) {
    console.warn(`${MOD} | rules engine did not load (the bridge does not need it)`, err)
  }
})

Hooks.once('ready', async () => {
  if (!game.user.isGM) return
  const url = game.settings.get(MOD, 'url')
  const key = game.settings.get(MOD, 'key')
  if (!url || !key) return ui.notifications.warn('G.U.I.D.E. Bridge: set the Supabase URL and key in module settings.')

  const lib = await supabaseLib()
  if (!lib) return ui.notifications.error('G.U.I.D.E. Bridge: the Supabase library did not load.')
  const client = lib.createClient(url, key, { auth: { persistSession: false } })
  const email = game.settings.get(MOD, 'email')
  const password = game.settings.get(MOD, 'password')
  if (email) {
    const { error } = await client.auth.signInWithPassword({ email, password })
    if (error) return ui.notifications.error(`G.U.I.D.E. Bridge: sign-in failed — ${error.message}`)
  }

  /* WHAT A MACRO CALLS. Deliberately the only thing this module exposes: a
     request, by character and weapon id, with no way to ask it to compute
     anything. */
  game.modules.get(MOD).api = {
    roll: (character, weapon) => send({ kind: 'request', character, weapon }),
  }

  ch = client.channel(CHANNEL)
  ch.on('broadcast', { event: EVENT }, ({ payload }) => onMessage(payload))
  ch.subscribe((status) => {
    if (status === 'SUBSCRIBED') console.log(`${MOD}: joined`)
    else if (status === 'CHANNEL_ERROR') ui.notifications.error('G.U.I.D.E. Bridge: channel error.')
  })

  /* THE PARTY'S INITIATIVE IS ROLLED BY THE CODEX. Every way Foundry rolls
     initiative ends here — the tracker's d20, Roll All, Roll NPCs, and the actor
     sheet's button, which reaches it through Actor#rollInitiative — so this one
     wrap covers them all. Mapped characters are asked for; everyone else rolls
     exactly as before.
     Installed only once sign-in has worked: a bridge that cannot reach the
     codex must not take initiative away from Foundry. */
  const CombatClass = CONFIG.Combat.documentClass
  const rollHere = CombatClass.prototype.rollInitiative
  CombatClass.prototype.rollInitiative = async function (ids, options = {}) {
    const rest = []
    for (const id of typeof ids === 'string' ? [ids] : ids) {
      if (!askCodex(this, id, rollHere, options)) rest.push(id)
    }
    if (rest.length) await rollHere.call(this, rest, options)
    return this
  }
})

async function onMessage(msg) {
  try {
    if (msg?.kind === 'roll') await postRoll(msg)
    else if (msg?.kind === 'apply') await applyDamage(msg)
    else if (msg?.kind === 'condition') await setCondition(msg)
    else if (msg?.kind === 'inflict') await inflict(msg)
    else if (msg?.kind === 'macros') await syncMacros(msg)
    else if (msg?.kind === 'effects') await syncEffects(msg)
    else if (msg?.kind === 'actors') await syncActors(msg)
    else if (msg?.kind === 'initiative') await recordInitiative(msg)
  } catch (err) {
    console.error(`${MOD}:`, err)
    ui.notifications.error(`G.U.I.D.E. Bridge: ${err.message}`)
  }
}

/* ---------------------------------------------------------------------------
   INITIATIVE

   Foundry asks; the codex rolls. A PC's initiative rolled here is bare DEX plus
   a flat bonus — no Feral Instinct, no armed modifiers — so for a mapped
   character the roll is a request, answered with the codex's own roll.

   ONE ANSWER PER REQUEST. `req` goes out on the ask and comes back on the
   answer; the first one is taken and anything after it is dropped, which is
   what a second codex tab answering the same ask looks like, and what an answer
   arriving after the fallback already rolled looks like.

   THE FALLBACK IS LOUD. A codex that does not answer — its tab closed — would
   otherwise leave the tracker waiting forever. After INIT_WAIT_MS Foundry rolls
   it after all, using the codex's flat modifier (toFoundryActor exports it) but
   none of its features, and says so. Foundry's own card makes it obvious which
   kind of roll it was.
--------------------------------------------------------------------------- */

const INIT_WAIT_MS = 10000
/** req -> { combat, id, name, timer } */
const pendingInit = new Map()

/** Ask the codex for this combatant's initiative. False when it is not one of
 *  the party, so the caller rolls it here as usual. */
function askCodex(combat, id, rollHere, options) {
  const combatant = combat.combatants.get(id)
  const character = combatant?.actorId ? charOf(combatant.actorId) : undefined
  if (!character) return false

  // Already asked and not answered: Roll All pressed twice is still one roll.
  for (const p of pendingInit.values()) if (p.combat === combat && p.id === id) return true

  const req = foundry.utils.randomID()
  const timer = setTimeout(async () => {
    if (!pendingInit.delete(req)) return
    ui.notifications.warn(`G.U.I.D.E. Bridge: ${combatant.name}'s codex did not answer — rolled here, without its features.`)
    await rollHere.call(combat, [id], options)
  }, INIT_WAIT_MS)
  pendingInit.set(req, { combat, id, name: combatant.name, timer })
  send({ kind: 'initRequest', character, req })
  return true
}

/** The codex's initiative roll: the card first, then the tracker, for `apply`'s
 *  reason — the tracker never shows a number the table did not see rolled. */
async function recordInitiative({ req, held, total, ...msg }) {
  let combat
  let id
  if (req) {
    const asked = pendingInit.get(req)
    if (!asked) return
    clearTimeout(asked.timer)
    pendingInit.delete(req)
    /* A RIDER IS STILL OPEN, so there is no total yet. The fallback is called
       off; the panel's Post control sends the settled roll, without a `req`,
       and lands below. */
    if (held) return ui.notifications.info(`G.U.I.D.E. Bridge: ${asked.name} is answering a rider — their initiative will come from the codex.`)
    ;({ combat, id } = asked)
  } else {
    // Pressed in the codex, not asked for: whichever combat is on screen.
    const actorId = actorOf(msg.character)
    combat = game.combat
    id = combat?.combatants.find((c) => c.actorId === actorId)?.id
  }

  if (msg.html) await postRoll(msg)
  if (!combat?.combatants.get(id) || typeof total !== 'number') {
    return ui.notifications.info('G.U.I.D.E. Bridge: initiative rolled, but that character is not in the active combat.')
  }
  await combat.setInitiative(id, total)
}

/* WHAT HAS ALREADY BEEN SAID. A roll asked for from the hotbar posts itself as
   it happens, and the panel can still be told to post it — two cards for one
   swing, and the table cannot tell that apart from a character who attacked
   twice. Keyed by the log entry's id, so the guarantee is about the ROLL rather
   than about which button was pressed. Session-lived: the chat log is the
   record, this is only a memory of what this client put there. */
const postedRolls = new Set()

/** The codex sends finished HTML. It renders its own breakdown; Foundry only
 *  has to say WHO rolled, which is what keeps it from reading as a GM message. */
async function postRoll({ character, roll, title, html, dice }) {
  if (roll && postedRolls.has(roll)) return
  if (roll) postedRolls.add(roll)
  const actorId = actorOf(character)
  const actor = actorId ? game.actors.get(actorId) : null
  await ChatMessage.create({
    content: html,
    flavor: title ?? '',
    speaker: actor ? ChatMessage.getSpeaker({ actor }) : { alias: 'G.U.I.D.E.' },
    ...(dice?.length ? { rolls: [rolledAlready(dice)] } : {}),
    /* A message with rolls takes the GM's chat roll mode unless told otherwise,
       which would whisper a player's swing. v14 reads messageMode, v13 rollMode. */
  }, { messageMode: 'public', rollMode: 'publicroll' })
}

/** The codex's dice as an evaluated Foundry Roll, which is what a 3D dice module
 *  animates. NOTHING IS ROLLED HERE: each die is given the face it already
 *  landed on. The card's `content` stays as sent. */
function rolledAlready(dice) {
  const terms = dice.flatMap(({ faces, v, dropped }, i) => [
    ...(i ? [{ class: 'OperatorTerm', operator: '+', evaluated: true }] : []),
    {
      class: 'Die', number: 1, faces, evaluated: true,
      results: [{ result: v, active: !dropped, discarded: !!dropped }],
    },
  ])
  return Roll.fromData({
    class: 'Roll', evaluated: true, terms,
    formula: dice.map((d) => `1d${d.faces}`).join(' + '),
    total: dice.reduce((n, d) => n + (d.dropped ? 0 : d.v), 0),
  })
}

/**
 * Update an actor that already exists.
 *
 * `items` CANNOT ride along in the update: Foundry treats an embedded entry
 * with no `_id` as a CREATE, so every re-sync added a second class item — two
 * Arbiter 18s read as a level-36 character with +10 proficiency. The document
 * and its embedded items are two writes, and the class item is matched by TYPE
 * rather than by name so renaming a class updates it instead of doubling it.
 *
 * Only the ONE class item the exporter sends is reconciled. Anything else on
 * the actor — items the DM added by hand, a second class from a multiclass done
 * Foundry-side — is left alone.
 */
async function updateActor(actor, data) {
  const { items = [], ...doc } = data
  await actor.update(doc)

  /* MANAGED ITEMS ONLY. Everything the exporter makes carries a flag, so the
     bridge can own its own rows and never touch a potion the DM dropped on the
     sheet by hand. The class is matched by TYPE (renaming a class must update
     it, not add a second) and everything else by NAME, which is what a weapon's
     identity is once it has crossed over. */
  const mine = actor.items.filter((i) => i.getFlag?.(MOD, 'managed'))
  const sent = new Set(items.map((i) => i.name))

  for (const item of items) {
    const match = item.type === 'class'
      ? actor.items.find((i) => i.type === 'class')
      : mine.find((i) => i.type === item.type && i.name === item.name)
    if (match) await match.update({ name: item.name, system: item.system, flags: item.flags })
    else await actor.createEmbeddedDocuments('Item', [item])
  }

  /* A WEAPON PUT AWAY SHOULD LEAVE THE SHEET. Only ours, and only the ones this
     sync did not mention — an unequipped sword that stayed behind is a token
     claiming to hold something it is not. */
  const gone = mine.filter((i) => i.type !== 'class' && !sent.has(i.name)).map((i) => i.id)
  if (gone.length) await actor.deleteEmbeddedDocuments('Item', gone)
}

/** The token a command names, or null once it has left the scene. */
function tokenOf(id) {
  return canvas.tokens?.get(id) ?? game.scenes.active?.tokens?.get(id)?.object ?? null
}

/**
 * A condition on a targeted creature.
 *
 * TWO ROUTES, because this one call has moved. `Actor#toggleStatusEffect` is
 * the modern one; where it is missing the effect is created from
 * CONFIG.statusEffects by hand, which is what it does underneath anyway. A
 * bridge that assumed the newer API would fail silently at the table on the one
 * client it cannot be tested from.
 */
async function setCondition({ token, status, on }) {
  const actor = tokenOf(token)?.actor
  if (!actor) return ui.notifications.warn('G.U.I.D.E. Bridge: that token is not on the active scene any more.')

  if (typeof actor.toggleStatusEffect === 'function') {
    await actor.toggleStatusEffect(status, { active: on })
  } else {
    const existing = actor.effects.find((e) => e.statuses?.has?.(status))
    if (on && !existing) {
      const cfg = CONFIG.statusEffects.find((e) => e.id === status)
      if (!cfg) return ui.notifications.warn(`G.U.I.D.E. Bridge: this world has no "${status}" condition.`)
      await actor.createEmbeddedDocuments('ActiveEffect', [{
        name: game.i18n.localize(cfg.name ?? cfg.label ?? status),
        img: cfg.img ?? cfg.icon, statuses: [status],
      }])
    } else if (!on && existing) {
      await existing.delete()
    }
  }
  ui.notifications.info(`G.U.I.D.E. Bridge: ${status} ${on ? 'applied to' : 'cleared from'} ${actor.name}.`)
}

/**
 * Damage from a codex roll, onto the creature it was rolled against.
 *
 * THE SYSTEM DOES THE MATHS. `Actor5e#applyDamage` takes typed amounts and runs
 * the target's own resistances, vulnerabilities and immunities over them — so
 * the app sends what it rolled and never second-guesses what the creature is
 * made of. A bare number would tell dnd5e to ignore all of that.
 *
 * The token id is the one from the roll, not whatever is targeted now: the
 * player may well have moved on, and the damage belongs to the creature the
 * roll was made against.
 */
async function applyDamage({ token, damage, ...msg }) {
  const actor = tokenOf(token)?.actor
  if (!actor) return ui.notifications.warn('G.U.I.D.E. Bridge: that token is not on the active scene any more.')
  /* THE CHAT ENTRY FIRST, and in the same handler as the damage: nobody takes
     hit points off a creature without the table seeing the roll that did it.
     Posted before applying so that a failure to write leaves the roll visible
     rather than the damage unexplained.
     Unless it is already there — a swing asked for from the hotbar posts itself
     as it happens, and a second card is a second swing as far as the table can
     tell. The rule holds either way: the roll is in the log before the hit
     points move. */
  if (msg.html) await postRoll(msg)
  await actor.applyDamage(damage ?? [])
  const total = (damage ?? []).reduce((n, d) => n + (d.value ?? 0), 0)
  ui.notifications.info(`G.U.I.D.E. Bridge: ${total} to ${actor.name}.`)
}

/**
 * A hotbar macro per weapon.
 *
 * THE MACRO ASKS; IT DOES NOT ROLL. Its whole body is one call back into this
 * module, which sends a request to the codex — the side that knows about
 * shards, features and armed modifiers. A macro that rolled here would produce
 * a plausible, wrong number, which is worse than no macro.
 *
 * Drag one onto the hotbar once and it stays there: the macro is updated in
 * place on later syncs rather than replaced, so the slot survives.
 */
async function syncMacros({ character, name, weapons }) {
  const wanted = new Map((weapons ?? []).map((w) => [`${name} · ${w.name}`, w]))

  for (const [label, w] of wanted) {
    const command = `game.modules.get('${MOD}').api.roll('${character}', '${w.id}')`
    const existing = game.macros.find((m) => m.name === label && m.getFlag(MOD, 'managed'))
    if (existing) await existing.update({ command })
    else {
      await Macro.create({
        name: label, type: 'script', command, scope: 'global',
        img: 'icons/svg/sword.svg',
        flags: { [MOD]: { managed: true, character } },
      })
    }
  }

  /* A WEAPON PUT AWAY LEAVES THE BAR. Only this character's macros, and only
     ours: a macro the DM wrote is not the bridge's to tidy. */
  const stale = game.macros.filter((m) =>
    m.getFlag(MOD, 'managed') && m.getFlag(MOD, 'character') === character && !wanted.has(m.name))
  for (const m of stale) await m.delete()
}

/** Create or update one actor per character row. The payload is built app-side
 *  (lib/foundryActor.ts) off the DERIVED sheet — this end does no arithmetic. */
async function syncActors({ actors }) {
  const map = { ...mapOf() }
  for (const { character, data } of actors ?? []) {
    const known = actorOf(character)
    const existing = known ? game.actors.get(known) : null
    if (existing) await updateActor(existing, data)
    else {
      const created = await Actor.create(data)
      map[created.id] = character
    }
  }
  // Forget actors that no longer exist, so the map cannot grow a graveyard.
  for (const id of Object.keys(map)) if (!game.actors.get(id)) delete map[id]
  await game.settings.set(MOD, 'map', map)
  send({ kind: 'mapped', map })
  ui.notifications.info(`G.U.I.D.E. Bridge: ${actors?.length ?? 0} actor(s) synced.`)
}

/* THE TURN SIGNAL. `combatTurnChange` is the v13+ hook tied to the managed
   combat-events workflow — `updateCombat` fires on every combat write and would
   send a turn message when someone renames the encounter. `current` is
   CombatHistoryData: {round, turn, combatantId, tokenId}. */
Hooks.on('combatTurnChange', (combat, _prior, current) => {
  if (!game.user.isGM || !ch) return
  const actorId = combat.combatants.get(current?.combatantId)?.actor?.id
  const character = actorId ? charOf(actorId) : undefined
  if (!character) return
  send({
    kind: 'turn',
    character,
    combat: combat.id,
    round: current.round,
    turn: current.turn,
  })
  /* AND WHAT THEY ARE AIMING AT. A target is only announced when it CHANGES, so
     a player who targeted on their last turn and touched nothing since had a
     codex that no longer knew — the turn came back round and the app had
     forgotten a reticle that was still on screen. The turn boundary is exactly
     the moment to restate it. */
  resendTargets()
})

/* ---------------------------------------------------------------------------
   TARGETS
   
   `targetToken` fires on THIS client for anyone's targeting — Foundry syncs the
   reticle to everyone — so the GM client sees a player's target without the
   player running the module.

   WHOSE ROLL IT IS. A player targeting answers for themselves: their Foundry
   user has an assigned actor (`user.character`). The GM has none, so their
   target belongs to whoever is currently up in the combat tracker, which is the
   only reading that matches what a DM is doing when they target for the person
   swinging. Out of combat, a GM target belongs to nobody and is not sent.

   DEBOUNCED, and the message states the WHOLE selection rather than one
   token's change: clearing targets without SHIFT fires the hook several times,
   and `user.targets` is the only thing that is true afterwards. A dropped
   message therefore cannot leave a stale target behind.
--------------------------------------------------------------------------- */

let targetTimer = null

function activeCharacter() {
  const combat = game.combats?.active
  const actorId = combat?.combatant?.actor?.id
  return actorId ? charOf(actorId) : undefined
}

function sendTarget(user) {
  const character = user.character ? charOf(user.character.id) : activeCharacter()
  if (!character) return
  const token = user.targets.first() ?? null
  send({
    kind: 'target',
    character,
    token: token
      ? {
        token: token.id,
        name: token.name ?? token.actor?.name ?? 'Target',
        /* The AC the app compares the d20 against. Read as GM, which is the
           whole reason this runs here: a player client cannot see an enemy's
           sheet. The app shows the verdict, never this number. */
        ac: token.actor?.system?.attributes?.ac?.value,
      }
      : null,
  })
}

Hooks.on('targetToken', (user, _token, _targeted) => {
  if (!game.user.isGM || !ch) return
  clearTimeout(targetTimer)
  targetTimer = setTimeout(() => sendTarget(user), 80)
})

/* AND AGAIN WHEN THE CREATURE CHANGES. The app decides hit or miss against the
   AC it was last told, so editing a targeted creature's AC mid-combat did not
   merely leave the app stale — it made the VERDICT wrong, silently, with
   nothing on either screen to say the two disagreed.

   BOTH HOOKS, and no filtering by which document changed. A monster dragged
   from a compendium is an UNLINKED token: its sheet edits live on the token's
   own delta, so watching `updateActor` alone would have missed the exact case
   this fixes. Re-sending every live target is a handful of messages the app
   already treats as idempotent, and it needs no memory of what was targeted
   before — one less thing that can go stale in the way this exists to fix. */
function resendTargets() {
  if (!game.user.isGM || !ch) return
  clearTimeout(targetTimer)
  targetTimer = setTimeout(() => {
    for (const user of game.users) if (user.targets.size) sendTarget(user)
  }, 80)
}
Hooks.on('updateActor', resendTargets)
Hooks.on('updateToken', resendTargets)

/* ---------------------------------------------------------------------------
   A CREATURE DROPPING

   The one Foundry event every player wants and none of them can see: they are
   looking at a phone, not at the GM's screen.

   `updateActor` rather than `dnd5e.damageActor` on purpose — a creature can
   reach zero by a sheet edit or a direct update as easily as by a damage roll,
   and the players do not care which. Only NPCs: a PC's hit points are the
   codex's own record and Foundry's copy is a mirror (see toFoundryActor).

   REPORTED ONCE PER DROP. A set, not a comparison of before and after: every
   further hit on a body at zero is still an update reaching zero, and "the
   goblin drops" three times is the bridge narrating its own plumbing. The name
   leaves the set the moment it is healed above zero, so a creature brought back
   up can drop again.
--------------------------------------------------------------------------- */

const downed = new Set()

/**
 * Has this creature just gone down.
 *
 * HIT POINTS, not the Dead status: dnd5e does not mark an NPC dead at 0 (the
 * only place it adds that status is exhaustion 6), so waiting for it would mean
 * waiting for the GM to right-click a corpse. Zero is the event.
 *
 * KEYED BY UUID, not by actor id. A monster dragged twice out of a compendium
 * gives two UNLINKED tokens sharing one base actor id, so an id-keyed set would
 * announce the first goblin's death and silently swallow the second's.
 */
function checkDowned(actor, name) {
  if (!game.user.isGM || !ch || !actor || actor.type !== 'npc') return
  const hp = actor.system?.attributes?.hp
  if (!hp || typeof hp.value !== 'number') return
  const key = actor.uuid ?? actor.id
  if (hp.value > 0) { downed.delete(key); return }
  if (downed.has(key)) return
  downed.add(key)
  send({ kind: 'downed', name: name ?? actor.name })
}

/* BOTH HOOKS, for the same reason the target re-send watches both: a monster
   from a compendium is an UNLINKED token whose hit points live on the token's
   own delta, and that is every enemy the party will ever fight. */
Hooks.on('updateActor', (actor) => checkDowned(actor))
Hooks.on('updateToken', (tokenDoc) => checkDowned(tokenDoc.actor, tokenDoc.name))

/**
 * A spell's saving throw, and the condition on a failure.
 *
 * The save is the creature's own modifier on a plain d20: advantage and
 * Legendary Resistance are the GM's to apply, by removing the condition.
 */
async function inflict({ character, token, effect, name, status, save, dc }) {
  const actor = tokenOf(token)?.actor
  if (!actor) return ui.notifications.warn('G.U.I.D.E. Bridge: that token is not on the active scene any more.')
  const stored = actor.system?.abilities?.[save]?.save
  const mod = Number(stored?.value ?? stored ?? 0)
  const roll = await new Roll(`1d20 + ${mod}`).evaluate()
  const failed = roll.total < dc
  await roll.toMessage({
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor: `${save.toUpperCase()} save against ${name} (DC ${dc}): ${failed ? 'failed' : 'saved'}`,
  })
  if (!failed) return
  const cfg = CONFIG.statusEffects.find((e) => e.id === status)
  if (!cfg) return ui.notifications.warn(`G.U.I.D.E. Bridge: this world has no "${status}" condition.`)
  await actor.createEmbeddedDocuments('ActiveEffect', [{
    name: `${game.i18n.localize(cfg.name ?? cfg.label ?? status)} (${name})`,
    img: cfg.img ?? cfg.icon, statuses: [status],
    flags: { [MOD]: { from: character, spell: effect } },
  }])
}

/** Lift what this character's spells put on creatures, once the spell has ended. */
async function liftEnded(character, wanted) {
  for (const actor of (canvas.tokens?.placeables ?? []).map((t) => t.actor).filter(Boolean)) {
    const ended = actor.effects
      .filter((e) => e.getFlag?.(MOD, 'from') === character && !wanted.has(e.getFlag(MOD, 'spell')))
      .map((e) => e.id)
    if (ended.length) await actor.deleteEmbeddedDocuments('ActiveEffect', ended)
  }
}

/**
 * The character's own effects, projected onto their token.
 *
 * OWNERSHIP BY FLAG, which is what stops the two sides fighting. Everything
 * created here is marked; the mirror going the other way ignores marked
 * effects, so an effect the app applied does not come back as a second copy of
 * itself, and a condition the DM applied here is never deleted by an app sync
 * that has never heard of it.
 *
 * RECONCILED, not appended: the message is the whole of what the character has,
 * so an effect that ended in the codex ends here too. If a DM clears one of
 * these in Foundry it will come back — the app's list still says it is on, and
 * that list is the record. Ending it in the codex is what ends it.
 */
async function syncEffects({ character, effects }) {
  await liftEnded(character, new Set((effects ?? []).map((e) => e.id)))
  const actor = game.actors.get(actorOf(character))
  if (!actor) return

  const mine = actor.effects.filter((e) => e.getFlag?.(MOD, 'managed'))
  const wanted = new Map((effects ?? []).map((e) => [e.id, e]))

  const stale = mine.filter((e) => !wanted.has(e.getFlag(MOD, 'effect'))).map((e) => e.id)
  if (stale.length) await actor.deleteEmbeddedDocuments('ActiveEffect', stale)

  const have = new Set(mine.map((e) => e.getFlag(MOD, 'effect')))
  const add = [...wanted.values()].filter((e) => !have.has(e.id)).map((e) => ({
    name: e.name,
    /* The real condition when the name is one — so Poisoned lights Foundry's
       own icon and behaves like a condition to everything else that reads
       statuses. Anything else is still worth showing: a DM watching the map
       wants to see that somebody is Blessed even if dnd5e has no such id. */
    ...(e.status ? { statuses: [e.status] } : {}),
    img: iconFor(e),
    flags: { [MOD]: { managed: true, effect: e.id } },
  }))
  if (add.length) await actor.createEmbeddedDocuments('ActiveEffect', add)
}

/** Foundry's own artwork where there is a matching condition; a neutral glyph
 *  otherwise. The codex's icons are its own vocabulary (Font Awesome classes
 *  and game-icons paths) and mean nothing to a Foundry image field. */
function iconFor(e) {
  const cfg = e.status ? CONFIG.statusEffects.find((s) => s.id === e.status) : null
  return cfg?.img ?? cfg?.icon ?? 'icons/svg/aura.svg'
}

/* ---------------------------------------------------------------------------
   CONDITIONS ON A PLAYER CHARACTER

   The DM drops Blinded on a token; the player is looking at their codex, not at
   the map, and has no idea. This tells them.

   THE WHOLE SET, every time. A message saying "Blinded was added" leaves the app
   guessing after any it missed; stating what is on the actor now costs the same
   and cannot drift.

   Only mapped characters — an NPC's statuses are nobody's business but the GM's
   — and the same two hooks the rest of this file watches, because a PC's token
   can be unlinked too.
--------------------------------------------------------------------------- */

function sendConditions(actor) {
  if (!game.user.isGM || !ch || !actor) return
  const character = charOf(actor.id)
  if (!character) return
  /* NOT THE ONES THE APP PUT HERE. Its own effects are already in its own
     panel; echoing them back would show every potion twice — once as the record
     and once as a mirror of the projection of that record. Only what Foundry
     itself owns travels. */
  const statuses = new Set()
  for (const fx of actor.effects) {
    if (fx.getFlag?.(MOD, 'managed')) continue
    for (const st of fx.statuses ?? []) statuses.add(st)
  }
  send({ kind: 'conditions', character, statuses: [...statuses] })
}

Hooks.on('updateActor', (actor) => sendConditions(actor))
Hooks.on('updateToken', (tokenDoc) => sendConditions(tokenDoc.actor))
/* An effect is its own document, so applying one is a create/delete rather than
   an actor update — without these three the panel only caught up when something
   else about the actor happened to change. */
Hooks.on('createActiveEffect', (fx) => sendConditions(fx.parent))
Hooks.on('deleteActiveEffect', (fx) => sendConditions(fx.parent))
Hooks.on('updateActiveEffect', (fx) => sendConditions(fx.parent))
