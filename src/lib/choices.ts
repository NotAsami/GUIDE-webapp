/**
 * The picks a class leaves to the player (Fighting Style, Divine Order,
 * Expertise) and the always-prepared spells a subclass adds by level.
 *
 * Both are resolved by the DM's side at assign time and parked on the sheet,
 * because the catalogs have no player policy. A pick surfaces in the Codex card
 * once the character reaches its level, so nothing needs a level-up hook.
 */
import type {
  CatalogFeatureData, CharacterSheet, ClassDef, Feature, PendingChoice, Proficiencies, Spell, SpellGrant,
} from './database.types.ts'
import { SKILLS } from './dnd.ts'

/** A picked card's id. Not under `cls:`, so re-assigning the same class keeps it. */
export const PICK_PREFIX = 'pick:'

export function snapshotChoices(
  classId: string,
  cls: ClassDef,
  featureData: Map<string, CatalogFeatureData>,
  picked: string[] = [],
): PendingChoice[] {
  return (cls.choices ?? []).flatMap((c): PendingChoice[] => {
    const key = `${classId}:${c.id}`
    if (picked.includes(key)) return []
    const base = { key, classId, className: cls.name, level: c.level, label: c.label, count: c.count, taken: [] }
    if (!c.feature_ids) return [{ ...base, skills: c.skills ?? SKILLS.map(s => s.key) }]
    const options = c.feature_ids.flatMap(id => {
      const d = featureData.get(id)
      if (!d) return []
      const feature: Feature = { ...d, id: `${PICK_PREFIX}${classId}:${id}`, feature_id: id, source: cls.name }
      return [{ feature, ...(c.grants?.[id] ? { grants: c.grants[id] } : {}) }]
    })
    return options.length ? [{ ...base, options }] : []
  })
}

/** Unlike an assign, a pick only ever ADDS training. */
export function addProficiencies(base: Proficiencies, add: Proficiencies = {}): Proficiencies {
  const out: Proficiencies = { ...base }
  for (const k of Object.keys(add) as (keyof Proficiencies)[]) {
    out[k] = [...new Set([...(base[k] ?? []), ...(add[k] ?? [])])]
  }
  return out
}

/** What the player can be asked right now. An Expertise pick waits until the
 *  class's skill proficiencies are chosen, or there is nothing to double. */
export function dueChoices(sheet: CharacterSheet, level: number): PendingChoice[] {
  const owned = new Set((sheet.features ?? []).map(f => f.feature_id))
  return (sheet.pendingChoices ?? []).flatMap((c): PendingChoice[] => {
    if (level < c.level) return []
    if (c.options) {
      const options = c.options.filter(o => !owned.has(o.feature.feature_id))
      return options.length ? [{ ...c, options }] : []
    }
    if (sheet.pendingSkills) return []
    const skills = (c.skills ?? []).filter(k => c.taken.includes(k)
      || ((sheet.skillProficiencies ?? []).includes(k) && !(sheet.skillExpertise ?? []).includes(k)))
    return skills.length ? [{ ...c, skills }] : []
  })
}

/** Take (or, for a half-made Expertise pick, give back) one option. `value` is
 *  a feature id or a skill key. */
export function takeChoice(sheet: CharacterSheet, key: string, value: string): CharacterSheet {
  const c = (sheet.pendingChoices ?? []).find(x => x.key === key)
  if (!c) return sheet
  const off = c.taken.includes(value)
  const option = c.options?.find(o => o.feature.feature_id === value)
  if (c.options && !option) return sheet
  const taken = off ? c.taken.filter(v => v !== value) : [...c.taken, value]
  const done = taken.length >= c.count
  const rest = (sheet.pendingChoices ?? []).flatMap(x => x.key !== key ? [x] : done ? [] : [{ ...x, taken }])
  const expertise = sheet.skillExpertise ?? []
  return {
    ...sheet,
    ...(option
      ? {
        features: [...(sheet.features ?? []), option.feature],
        ...(option.grants ? { proficiencies: addProficiencies(sheet.proficiencies ?? {}, option.grants) } : {}),
      }
      : { skillExpertise: off ? expertise.filter(k => k !== value) : [...new Set([...expertise, value])] }),
    pendingChoices: rest.length ? rest : undefined,
    ...(done ? { pickedChoices: [...(sheet.pickedChoices ?? []), key] } : {}),
  }
}

/** Split spell grants into what `level` has opened and what is still to come,
 *  appending the opened ones to `spells` (marking a spell already known). */
export function grantSpells(spells: Spell[], grants: SpellGrant[], level: number): { spells: Spell[]; later: SpellGrant[] } {
  const out = [...spells]
  for (const s of grants.filter(g => g.level <= level).flatMap(g => g.spells)) {
    const at = out.findIndex(x => x.spell_id === s.spell_id)
    if (at < 0) out.push(s)
    else out[at] = { ...out[at], prepared: true, always: true }
  }
  return { spells: out, later: grants.filter(g => g.level > level) }
}
