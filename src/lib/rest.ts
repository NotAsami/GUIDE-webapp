import type { CharacterRow, CharacterSection, CharacterSheet, ShardTree } from './database.types.ts'
import type { RollLine } from './rolls.tsx'
import { effectiveSheet } from './engine/index.ts'
import { restVarPatch, withArmedCleared, withVars } from './graphState.ts'
import { characterVars } from './engine/index.ts'
import { usesOf } from './featureView.ts'
import { evalExpr, type ExprScope } from './engine/index.ts'

/** `shortRecharge` as a number. A formula, like `uses.max` — see Feature. An
 *  unreadable one gives back nothing rather than guessing, which reads as "the
 *  rest did not help" instead of as a silently wrong count. */
function partial(amount: number | string | undefined, scope: ExprScope): number {
  if (typeof amount === 'number') return Math.max(0, Math.trunc(amount))
  const raw = String(amount ?? '').trim()
  if (!raw) return 0
  const n = Number(raw)
  if (Number.isFinite(n)) return Math.max(0, Math.trunc(n))
  const v = evalExpr(raw, scope)
  return v?.t === 'num' && !v.dice.length ? Math.max(0, Math.trunc(v.flat)) : 0
}

/** Build the long-rest result: faithful 5e long-rest defaults, applied in ONE
 *  atomic write (both sections spread from the existing data — never replaced).
 *   - HP -> max, temp cleared
 *   - hit dice: regain floor(max/2), min 1 (capped)
 *   - exhaustion -1, death saves cleared
 *   - active effects cleared (the "buffs reset on rest" decision)
 *   - every limited-use feature recharges
 *   - every standard spell slot's `expended` resets to 0 (5e default — a
 *     SHORT rest does NOT do this for standard slots)
 *   - Pact Magic slots reset too (a long rest grants every short-rest
 *     benefit; see `pactShortRestPatch` for the short-rest-only path)
 *  Attunement is a slot budget, not refilled.
 *
 *  Shared so the player Rest button AND the Operator Console Vitals card produce
 *  IDENTICAL writes — both target the same `sheet`/`resources`/`spellbook` fields,
 *  so they can never drift (single source of truth). The `lines` are the
 *  player-facing roll-log summary; the DM side may ignore them.
 *
 *  Heals to the EFFECTIVE max (base + shard bonuses) if `shardTrees` is passed,
 *  but always persists the AUTHORED `hp.max` unchanged — a rest can't bake a
 *  shard's bonus into canon, so ejecting the shard correctly drops max HP back
 *  down without this write having corrupted the base. */
export function longRestPatch(character: CharacterRow, shardTrees: Record<string, ShardTree> = {}): {
  patch: Partial<Pick<CharacterRow, CharacterSection>>
  lines: RollLine[]
} {
  const sheet = character.sheet ?? {}
  const resources = character.resources ?? {}
  const spellbook = character.spellbook ?? {}
  const lines: RollLine[] = []

  const hp = sheet.hp ?? { current: 0, max: 0 }
  const baseMax = hp.max ?? 0
  // The rest ends every effect, so a maximum one of them lends (Aid) does not count.
  const bare = { ...character, resources: { ...character.resources, activeEffects: [] } as CharacterRow['resources'] }
  const healMax = effectiveSheet(bare, shardTrees).hp?.max ?? baseMax
  const hpHealed = Math.max(0, healMax - (hp.current ?? 0))
  const nextSheet: CharacterSheet = { ...sheet, hp: { ...hp, current: healMax, max: baseMax, temp: 0 } }
  lines.push({
    label: 'HP', total: `${healMax} / ${healMax}`,
    breakdown: hpHealed > 0 ? `+${hpHealed} restored` : 'already full', tone: 'heal',
  })

  const hd = sheet.hitDice
  if (hd && hd.max > 0) {
    const regain = Math.max(1, Math.floor(hd.max / 2))
    const nextCur = Math.min(hd.max, (hd.current ?? 0) + regain)
    const gained = nextCur - (hd.current ?? 0)
    nextSheet.hitDice = { ...hd, current: nextCur }
    if (gained > 0) lines.push({ label: 'Hit Dice', total: `${nextCur}${hd.die}`, breakdown: `+${gained} regained` })
  }

  // A use count can be a formula (`rages`), so the refill needs the character's
  // variable scope — not just the row.
  const scope = characterVars(character, shardTrees).scope

  // Every limited-use feature recharges on a long rest.
  const features = sheet.features
  if (features && features.length) {
    let recharged = 0
    nextSheet.features = features.map(f => {
      const u = usesOf(f, scope)
      if (u && u.current < u.max) { recharged++; return { ...f, uses: { ...f.uses!, current: u.max } } }
      return f
    })
    if (recharged > 0) lines.push({ label: 'Features', total: `${recharged}`, breakdown: 'recharged' })
  }

  const exhaustion = typeof resources.exhaustion === 'number' ? resources.exhaustion : 0
  const nextExhaustion = Math.max(0, exhaustion - 1)
  if (exhaustion > 0) lines.push({ label: 'Exhaustion', total: `${nextExhaustion}`, breakdown: '−1 level' })

  const effects = Array.isArray(resources.activeEffects) ? resources.activeEffects : []
  if (effects.length > 0) lines.push({ label: 'Effects Cleared', total: `${effects.length}`, breakdown: 'potions worn off', tone: 'buff' })

  const ds = resources.deathSaves as { successes?: number; failures?: number } | undefined
  if (ds && ((ds.successes ?? 0) > 0 || (ds.failures ?? 0) > 0)) lines.push({ label: 'Death Saves', total: '0 / 0', breakdown: 'reset' })

  // Graph variables whose author marked them resetOn. A long rest grants every
  // short-rest benefit, so it takes both — the same rule already applied to pact
  // slots below.
  const { vars: resetVars, count: resetCount } = restVarPatch(character, shardTrees, 'long')
  if (resetCount > 0) lines.push({ label: 'Feature State', total: `${resetCount}`, breakdown: 'reset', tone: 'buff' })

  const patch: Partial<Pick<CharacterRow, CharacterSection>> = {
    sheet: nextSheet,
    // ONE resources object, per §16's Lifetime note: a second write path is what
    // lets these drift.
    resources: withVars(
      withArmedCleared({ ...resources, deathSaves: { successes: 0, failures: 0 }, exhaustion: nextExhaustion, activeEffects: [] }),
      resetVars,
    ),
  }

  const slots = spellbook.slots
  if (slots && slots.length) {
    const recovered = slots.reduce((n, s) => n + s.expended, 0)
    patch.spellbook = { ...spellbook, slots: slots.map(s => ({ ...s, expended: 0 })) }
    if (recovered > 0) lines.push({ label: 'Spell Slots', total: `${recovered}`, breakdown: 'slots recovered', tone: 'buff' })
  }

  if (spellbook.pactMagic && (spellbook.pactExpended ?? 0) > 0) {
    const recovered = spellbook.pactExpended ?? 0
    patch.spellbook = { ...(patch.spellbook ?? spellbook), pactExpended: 0 }
    lines.push({ label: 'Pact Magic', total: `${recovered}`, breakdown: 'slots recovered', tone: 'buff' })
  }

  return { patch, lines }
}

/** Warlock Pact Magic slots recharge on a SHORT rest too — the defining
 *  trait of that class's spellcasting (2014/2024 5e both agree here). A long
 *  rest already includes every short-rest benefit, so `longRestPatch` resets
 *  `pactExpended` directly rather than composing this; this is the
 *  short-rest-ONLY path (standard `slots[]` stay untouched — those still
 *  need a long rest). Returns null when there's nothing to restore (not a
 *  pact caster, or already full) so callers can skip the write/line cleanly. */
/** Build the SHORT-rest result. Extracted from RestButton so both rests are
 *  built by the same module: the graph-variable reset rule below has to be
 *  written once, and §16's Lifetime note is explicit that a second write path is
 *  what lets these drift.
 *
 *  Takes the dice already rolled, because rolling is the caller's (the modal
 *  lets the player choose how many hit dice to spend, and Math.random must not
 *  run inside something a render could call twice). */
export function shortRestPatch(
  character: CharacterRow,
  opts: { spend: number; rolls: number[]; conMod: number },
  shardTrees: Record<string, ShardTree> = {},
): { patch: Partial<Pick<CharacterRow, CharacterSection>>; lines: RollLine[] } {
  const sheet = character.sheet ?? {}
  const resources = character.resources ?? {}
  const lines: RollLine[] = []

  const hp = sheet.hp ?? { current: 0, max: 0 }
  const baseMax = hp.max ?? 0
  // The rest ends every effect, so a maximum one of them lends (Aid) does not count.
  const bare = { ...character, resources: { ...character.resources, activeEffects: [] } as CharacterRow['resources'] }
  const healMax = effectiveSheet(bare, shardTrees).hp?.max ?? baseMax
  const healed = Math.max(0, opts.rolls.reduce((a, b) => a + b, 0) + opts.conMod * opts.spend)
  const nextHp = Math.min(healMax, (hp.current ?? 0) + healed)
  const gained = nextHp - (hp.current ?? 0)

  const nextSheet: CharacterSheet = { ...sheet, hp: { ...hp, current: nextHp, max: baseMax } }
  const hd = sheet.hitDice
  if (hd) nextSheet.hitDice = { ...hd, current: Math.max(0, (hd.current ?? 0) - opts.spend) }

  // Same scope the long rest needs, and for the same reason.
  const scope = characterVars(character, shardTrees).scope

  // Features that recharge on a short rest come back.
  const features = sheet.features
  if (features && features.length) {
    let recharged = 0
    nextSheet.features = features.map(f => {
      // A rest contains turns, so anything that comes back every turn is
      // certainly back after an hour of sitting down.
      const full = f.recharge === 'short' || f.recharge === 'turn'
      /* PARTIAL RECOVERY. Rage gives back exactly one use on a short rest and all
         of them on a long one — a third combination `recharge` alone cannot say,
         and the reason this is its own field. Clamped to the max like every other
         write to a counter. */
      if (!full && !f.shortRecharge) return f
      const u = usesOf(f, scope)
      if (!u || u.current >= u.max) return f
      const back = full ? u.max : Math.min(u.max, u.current + partial(f.shortRecharge, scope))
      if (back <= u.current) return f
      recharged++
      return { ...f, uses: { ...f.uses!, current: back } }
    })
    if (recharged > 0) lines.push({ label: 'Features', total: `${recharged}`, breakdown: 'recharged' })
  }

  if (opts.spend > 0) {
    const modStr = opts.conMod ? ` ${opts.conMod > 0 ? '+' : '−'} ${Math.abs(opts.conMod * opts.spend)}` : ''
    lines.push({ label: 'HP', total: `${nextHp} / ${healMax}`, breakdown: `+${gained} · rolled ${opts.rolls.join(' + ')}${modStr}`, tone: 'heal' })
    lines.push({ label: 'Hit Dice', total: `${nextSheet.hitDice?.current ?? 0}${hd?.die ?? ''}`, breakdown: `−${opts.spend} spent` })
  }

  const effects = Array.isArray(resources.activeEffects) ? resources.activeEffects : []
  if (effects.length > 0) lines.push({ label: 'Effects Cleared', total: `${effects.length}`, breakdown: 'potions worn off', tone: 'buff' })

  // Graph variables whose author marked them resetOn: 'short'.
  const { vars, count } = restVarPatch(character, shardTrees, 'short')
  if (count > 0) lines.push({ label: 'Feature State', total: `${count}`, breakdown: 'reset', tone: 'buff' })

  const patch: Partial<Pick<CharacterRow, CharacterSection>> = {
    sheet: nextSheet,
    // ONE resources object — the variable reset rides with the effects clear
    // rather than in a second write that could land separately.
    // A short rest clears the armed queue too. §16 says long only, but an armed
    // modifier is the pending effect of a use already spent — if the rest hands
    // the use back, letting the pending effect survive lets a "1/short rest"
    // feature bank one armed bonus per rest. See §48.
    resources: withVars(withArmedCleared({ ...resources, activeEffects: [] }), vars),
  }

  const pact = pactShortRestPatch(character)
  if (pact) {
    patch.spellbook = pact.patch.spellbook
    lines.push(...pact.lines)
  }
  return { patch, lines }
}

export function pactShortRestPatch(character: CharacterRow): {
  patch: Partial<Pick<CharacterRow, CharacterSection>>
  lines: RollLine[]
} | null {
  const spellbook = character.spellbook ?? {}
  const expended = spellbook.pactExpended ?? 0
  if (!spellbook.pactMagic || expended <= 0) return null
  return {
    patch: { spellbook: { ...spellbook, pactExpended: 0 } },
    lines: [{ label: 'Pact Magic', total: `${expended}`, breakdown: 'slots recovered', tone: 'buff' }],
  }
}
