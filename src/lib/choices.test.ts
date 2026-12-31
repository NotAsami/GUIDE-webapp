import test from 'node:test'
import assert from 'node:assert/strict'
import { dueChoices, grantSpells, snapshotChoices, takeChoice } from './choices.ts'
import type { CatalogFeatureData, CharacterSheet, ClassDef, Spell } from './database.types.ts'

const cls = {
  name: 'Rogue',
  choices: [
    { id: 'exp', level: 1, label: 'Expertise', count: 2 },
    { id: 'order', level: 2, label: 'Order', count: 1, feature_ids: ['warden'], grants: { warden: { armor: ['Medium'] } } },
  ],
} as unknown as ClassDef
const cards = new Map([['warden', { name: 'Warden' } as unknown as CatalogFeatureData]])

test('a pick waits for its level and for skills, then writes once', () => {
  let sheet: CharacterSheet = {
    pendingChoices: snapshotChoices('r', cls, cards),
    pendingSkills: { classId: 'r', className: 'Rogue', from: ['stealth'], count: 1 },
    proficiencies: { armor: ['Light'] },
  } as CharacterSheet
  assert.equal(dueChoices(sheet, 1).length, 0)
  sheet = { ...sheet, pendingSkills: undefined, skillProficiencies: ['stealth', 'perception'] }
  assert.deepEqual(dueChoices(sheet, 1).map(c => c.key), ['r:exp'])
  sheet = takeChoice(sheet, 'r:exp', 'stealth')
  sheet = takeChoice(sheet, 'r:exp', 'perception')
  assert.deepEqual(sheet.skillExpertise, ['stealth', 'perception'])
  assert.deepEqual(dueChoices(sheet, 2).map(c => c.key), ['r:order'])
  sheet = takeChoice(sheet, 'r:order', 'warden')
  assert.deepEqual(sheet.proficiencies?.armor, ['Light', 'Medium'])
  assert.equal(sheet.features?.[0].id, 'pick:r:warden')
  assert.equal(sheet.pendingChoices, undefined)
  assert.deepEqual(snapshotChoices('r', cls, cards, sheet.pickedChoices), [])
})

test('subclass spells open by level and are not doubled', () => {
  const sp = (id: string) => ({ spell_id: id, level: 1, always: true }) as unknown as Spell
  const grants = [{ level: 3, spells: [sp('a'), sp('b')] }, { level: 5, spells: [sp('c')] }]
  const out = grantSpells([{ spell_id: 'a', level: 1 } as unknown as Spell], grants, 3)
  assert.deepEqual(out.spells.map(s => [s.spell_id, s.always]), [['a', true], ['b', true]])
  assert.deepEqual(out.later.map(g => g.level), [5])
})
