/** Spellbook math — pure functions over a `CharacterSpellbook` + `Spell`. No
 *  DOM, no React; call `rollSpellDamage` from event handlers only (StrictMode
 *  double-invokes render). Mirrors the logic in the Spellbook mockup
 *  (the mockup G.U.I.D.E. Spellbook.html) with ONE deliberate change:
 *  cantrips scale by CHARACTER level, not by a chosen cast level (CLAUDE.md
 *  canon; the mockup's upcast stepper is dropped for cantrips). */

import type { ActiveEffect, CatalogSpellRow, CharacterSpellbook, Spell, SpellSlot } from './database.types.ts'
import { parseDice, rolledDice, type RolledDie, type Rider } from './engine/index.ts'
// One-way: the engine reaches effects/equip/shards, none of which import this.
// TYPE-ONLY, deliberately. effects.ts imports this module (isPrepared decides
// which spells are active) and the engine imports effects.ts, so a runtime import
// of the engine here would close a cycle. The caller rolls the contribution and
// hands it over — a spell has no crit to decide, so there is nothing to roll
// inside that the screen cannot roll outside.

/** A caster is anyone flagged `spellcasting` with at least one known spell —
 *  a caster with an empty spell list still renders the empty state, exactly
 *  like the mockup's `isCaster()`. */
export function isCaster(sb: CharacterSpellbook | undefined | null): boolean {
  return !!sb?.spellcasting && !!sb.spells && sb.spells.length > 0
}

/** Whether this caster uses the PREPARED style (Wizard/Cleric/Druid/Paladin —
 *  a daily subset of known spells is readied) vs. the KNOWN style (Sorcerer/
 *  Bard/Ranger/Warlock/… — every known spell is always ready, no prep step).
 *  Absent = `true`, matching the original Wizard-only behavior. A Pact Magic
 *  caster is ALWAYS Known-style — Warlock is the only pact caster in 5e, and
 *  it has no prep step, so this overrides the `preparesSpells` field. */
export function preparesSpells(sb: CharacterSpellbook | undefined | null): boolean {
  if (sb?.pactMagic) return false
  return sb?.preparesSpells !== false
}

/** A spell's EFFECTIVE prepared/ready state. Cantrips and every spell owned
 *  by a KNOWN-style caster are always ready; a PREPARED-style caster's
 *  levelled spells read the stored per-spell flag. Read this everywhere a
 *  screen needs to know if a spell can be readied/cast — never `spell.prepared`
 *  directly, or a Warlock's grimoire shows spells as "not prepared" forever. */
export function isPrepared(sp: Spell, sb: CharacterSpellbook | undefined | null): boolean {
  if (sp.level === 0) return true
  if (!preparesSpells(sb)) return true
  return !!sp.prepared
}

/** Prepared count is DERIVED — never stored — by counting non-cantrip spells
 *  flagged prepared. Cantrips never consume the prepared cap. Meaningless for
 *  a KNOWN-style caster (no cap to track); callers should hide the stat
 *  rather than call this when `!preparesSpells(sb)`. */
export function preparedUsed(sb: CharacterSpellbook | undefined | null): number {
  return (sb?.spells ?? []).filter(s => s.level > 0 && s.prepared && !s.always).length
}

export function slotFor(sb: CharacterSpellbook | undefined | null, level: number): SpellSlot | undefined {
  return sb?.slots?.find(s => s.level === level)
}

/** Highest spell level the caster actually owns a slot for (total > 0). 0 if none. */
export function maxSlotLevel(sb: CharacterSpellbook | undefined | null): number {
  return (sb?.slots ?? []).reduce((m, s) => (s.total > 0 ? Math.max(m, s.level) : m), 0)
}

/** Lowest level a spell can be cast at: its own level (cantrips are always level 0). */
export function minCastLevel(sp: Spell): number {
  return sp.level
}

/** Upcast ceiling for a levelled spell: capped by owned slots, never below its
 *  own level. Cantrips don't upcast (no stepper) — callers shouldn't call this
 *  for cantrips, but it degenerates to `sp.level` (0) harmlessly if they do.
 *
 *  Two authored overrides, both from the catalog form:
 *   - `canUpcast === false` pins the ceiling to the spell's own level — the
 *     caller (Spellbook.tsx) reads this to drop the stepper entirely, not
 *     just disable it.
 *   - `maxUpcastLevel` caps the ceiling further (e.g. a DM-imposed level 4/5
 *     cap), but never below the spell's own level even if authored wrong. */
export function maxCastLevel(sp: Spell, sb: CharacterSpellbook | undefined | null): number {
  if (sp.level === 0) return 0
  if (sp.canUpcast === false) return sp.level
  let ceiling = Math.max(sp.level, maxSlotLevel(sb))
  if (sp.maxUpcastLevel != null) ceiling = Math.min(ceiling, Math.max(sp.level, sp.maxUpcastLevel))
  return ceiling
}

/** Cantrip damage/scaling tier by CHARACTER level — the standard 5e tiers
 *  (1 / 5 / 11 / 17). Tier 1 = no bonus dice yet (0 extra applications). */
export function cantripTier(charLevel: number): 1 | 2 | 3 | 4 {
  if (charLevel >= 17) return 4
  if (charLevel >= 11) return 3
  if (charLevel >= 5) return 2
  return 1
}

/** A spell's `scaling` dice, read off its "At Higher Levels" prose. Covers the
 *  two shapes the SRD writes damage scaling in:
 *    levelled — "The damage increases by 1d6 for each spell slot level above 3."
 *    cantrip  — "The damage increases by 1d10 when you reach levels 5 (2d10)…"
 *  Anything else (more darts, more beams, more targets) is NOT dice-per-step,
 *  so it returns undefined and stays a hand-authoring job rather than a wrong
 *  number. Shared by the SRD import and the catalog backfill, so the two can
 *  never derive differently. */
export function scalingFromText(text: string | undefined | null): string | undefined {
  if (!text) return undefined
  const m = /\bincreases? by (\d+d\d+)\b[^.]*?(?:for (?:each|every) (?:spell )?slot level above|when you reach levels?)/i.exec(text)
  return m ? m[1].toLowerCase() : undefined
}

/** Warlock Pact Magic slot COUNT by character level — a separate, much
 *  smaller table than the standard full-caster progression: 1/1/2/2..2/3..
 *  3/4.. (breakpoints at 1, 2, 11, 17). Caps at 4 slots total, forever —
 *  nothing past level 17 adds more. */
export function pactSlotCount(charLevel: number): number {
  if (charLevel >= 17) return 4
  if (charLevel >= 11) return 3
  if (charLevel >= 2) return 2
  return 1
}

/** Warlock Pact Magic slot LEVEL by character level — every pact slot is
 *  ALWAYS this one level; there is no ladder like the standard caster's
 *  `slots[]`. Climbs 1st→5th, reaching 5th at level 9 and staying there for
 *  the rest of the character's career. Levels 6-9 never appear here — those
 *  come from Mystic Arcanum (a separate once/day feature), out of scope. */
export function pactSlotLevel(charLevel: number): number {
  if (charLevel >= 9) return 5
  if (charLevel >= 7) return 4
  if (charLevel >= 5) return 3
  if (charLevel >= 3) return 2
  return 1
}

/** How many of the character's derived Pact Magic slots are still available.
 *  `total`/`level` are pure functions of character level (never authored);
 *  `pactExpended` is the only mutable state. */
export function pactSlotsAvail(sb: CharacterSpellbook | undefined | null, charLevel: number): number {
  return Math.max(0, pactSlotCount(charLevel) - (sb?.pactExpended ?? 0))
}

/** Whether the spell's own text adds the spellcasting modifier to its dice.
 *  Read from the text because Prayer of Healing heals without it and Spiritual
 *  Weapon, which deals damage, has it. */
export function addsSpellMod(sp: Spell): boolean {
  return !!sp.dice && !!sp.desc?.includes(`${sp.dice} plus your spellcasting ability modifier`)
}

export type DamageInfo = { count: number; sides: number; mod: number; type: string; expr: string }

function fmtExpr(count: number, sides: number, mod: number): string {
  return `${count}d${sides}${mod > 0 ? ' + ' + mod : mod < 0 ? ' - ' + Math.abs(mod) : ''}`
}

/** Resolve a spell's damage dice at a given cast level, applying `scaling`:
 *   - levelled spell: `scaling` applied once per level above the spell's own level
 *   - cantrip: `scaling` applied once per tier above tier 1 (character level, not `castLevel`)
 *  Returns null when the spell has no damage or `dice` doesn't parse — the
 *  panel shows the raw text with the roll disabled rather than throwing. */
export function damageAt(sp: Spell, castLevel: number, charLevel: number): DamageInfo | null {
  if (!sp.hasDamage || !sp.dice) return null
  const base = parseDice(sp.dice)
  if (!base) return null
  const per = sp.scaling ? parseDice(sp.scaling) : null

  // A spell that grows in rays does not also grow each ray's dice.
  const extra = sp.rays === 'tier' ? 0 : sp.level === 0
    ? cantripTier(charLevel) - 1
    : Math.max(0, castLevel - sp.level)

  const count = base.count + (per?.count ?? 0) * extra
  const mod = base.mod + (per?.mod ?? 0) * extra
  return { count, sides: base.sides, mod, type: sp.dmgType ?? '', expr: fmtExpr(count, base.sides, mod) }
}

/** How many separate rays one cast throws. */
export function rayCount(sp: Spell, castLevel: number, charLevel: number): number {
  if (sp.rays === 'tier') return cantripTier(charLevel)
  if (!sp.rays) return 1
  return sp.rays + (sp.raysPerLevel ?? 0) * Math.max(0, castLevel - sp.level)
}

/** The second damage type as a spell of its own, so `damageAt` and
 *  `rollSpellDamage` scale and roll it like the first. */
export function extraSpell(sp: Spell): Spell | null {
  const x = sp.extraDmg
  return x ? { ...sp, hasDamage: true, dice: x.dice, scaling: x.scaling ?? '', dmgType: x.dmgType } : null
}

/** The effect a cast leaves on the sheet, or null. Aid's HP grows with the slot. */
export function spellEffect(sp: Spell, castLevel: number): ActiveEffect | null {
  const x = sp.selfEffect ?? (sp.inflicts ? { effects: {}, turns: sp.inflicts.turns } : undefined)
  if (!x) return null
  const maxHp = x.effects.maxHp && x.effects.maxHp * (1 + Math.max(0, castLevel - sp.level))
  return {
    id: crypto.randomUUID(), name: sp.name, spellId: sp.id, source: sp.name,
    effects: { ...x.effects, ...(maxHp ? { maxHp } : {}) },
    note: sp.duration, at: Date.now(),
    ...(x.turns ? { turns: x.turns } : {}),
    ...(sp.concentration ? { concentration: true } : {}),
  }
}

/** The effects after a cast: a new concentration spell ends the last one's effect,
 *  and a recast replaces its own. Other effects (potions, DM conditions) stay. */
export function effectsAfterCast(current: ActiveEffect[], sp: Spell, added: ActiveEffect | null): ActiveEffect[] {
  const kept = current.filter(e => !(e.spellId && (e.spellId === sp.id || (sp.concentration && e.concentration))))
  return added ? [...kept, added] : kept
}

export type SpellRoll = {
  /** The spell's OWN dice. Graph contributions are folded into `total` and
   *  named in `riders`; they are not mixed in here, because this array is what
   *  the Spellbook's in-screen chips render as the spell's printed damage. */
  rolls: RolledDie[]
  sides: number
  mod: number
  total: number
  expr: string
  type: string
  level: number
  cantrip: boolean
  stamp: string
  /** Feature-graph contributions to this cast, already rolled and attributed
   *  (§49). Empty when nothing targets the spell. */
  riders: Rider[]
}

function nowStamp(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

/** Roll a spell's damage at the given cast level. Returns null under the same
 *  conditions as `damageAt` (no damage, or an unparseable `dice` string).
 *
 *  `contrib` is the feature engine's contribution to this cast, already resolved
 *  and rolled by the caller (`rollResolution`), so every non-manual rider is
 *  folded into `flat` and carries its own faces. A `manual` rider stays for the
 *  player to answer in the panel.
 *
 *  Omitting it is identical to "nothing targets this spell" — both add zero,
 *  which is why every existing caller keeps working untouched. */
export function rollSpellDamage(
  sp: Spell, castLevel: number, charLevel: number,
  contrib: { flat: number; riders: Rider[] } = { flat: 0, riders: [] },
  /** A critical hit on a spell ATTACK doubles the dice, exactly as a weapon
   *  crit does — and only the dice, never the modifier. Meaningless on a spell
   *  that calls for a save, which is why it is the caller's answer and not
   *  something derived here. */
  crit = false,
): SpellRoll | null {
  const info = damageAt(sp, castLevel, charLevel)
  if (!info) return null
  // The doubled half is MARKED, not just counted: "16d6" on an 8d6 Fireball is
  // only explicable if the panel can point at which dice the crit added.
  const rolls = rolledDice(crit ? info.count * 2 : info.count, info.sides)
    .map((d, i) => (crit && i >= info.count ? { ...d, crit: true } : d))
  const total = Math.max(0, rolls.reduce((a, b) => a + b.v, 0) + info.mod + contrib.flat)
  return {
    rolls, sides: info.sides, mod: info.mod + contrib.flat, total,
    expr: crit ? `${info.count * 2}d${info.sides}` : info.expr, type: info.type,
    level: castLevel, cantrip: sp.level === 0, stamp: nowStamp(), riders: contrib.riders,
  }
}

const UNIT: Record<string, [string, string]> = {
  minute: ['min', 'min'], min: ['min', 'min'], hour: ['hr', 'hr'], hr: ['hr', 'hr'],
  round: ['rnd', 'rnd'], day: ['day', 'days'],
}
/** "1 hour", "1hour", "up to 10 minutes" → "1 hr" / "10 min"; null if it isn't a count. */
function shortSpan(s: string): string | null {
  const m = /^(?:up to\s+)?(\d+)\s*(minute|min|hour|hr|round|day)s?$/.exec(s)
  return m ? `${m[1]} ${UNIT[m[2]][m[1] === '1' ? 0 : 1]}` : null
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Table-width casting time. Authored text is free-form ("action", "1 Action",
 *  "bonus-action", "1minute"), so the grimoire shows ONE spelling of each. */
export function shortTime(raw: string | undefined): string {
  const s = (raw ?? '').trim().toLowerCase()
  if (!s) return '—'
  if (s.includes('reaction')) return 'Reaction'
  if (s.includes('bonus')) return 'Bonus'
  if (/^(1\s*)?action$/.test(s)) return 'Action'
  return shortSpan(s) ?? cap(raw!.trim())
}

/** Table-width duration: "Instantaneous" → "Inst.", "8 hours" → "8 hr". */
export function shortDuration(raw: string | undefined): string {
  const s = (raw ?? '').trim().toLowerCase()
  if (!s) return '—'
  if (s.startsWith('instant')) return 'Inst.'
  return shortSpan(s) ?? cap(raw!.trim())
}

/** A library spell stamped into an owned copy (fresh id + back-ref), mirroring
 *  featureSnapshot. Cantrips are always effectively prepared; a levelled spell
 *  arrives known but unprepared. */
export function spellSnapshot(row: CatalogSpellRow): Spell {
  return {
    ...row.data,
    id: `spell-${globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)}`,
    spell_id: row.id,
    prepared: row.data.level === 0,
  }
}
