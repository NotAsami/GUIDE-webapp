import { test } from 'node:test'
import assert from 'node:assert/strict'
import { equipGearPatch, equipWeaponPatch, resolveEquipTarget } from './equip.ts'
import type { CharacterRow, EquippedGear, InventoryItem } from './database.types.ts'

const me = { resources: {} } as CharacterRow
const item = (id: string, over: Partial<InventoryItem>) => ({ id, name: id, containerId: 'person', ...over }) as InventoryItem
const shield = item('shield', { slot: 'armor', isShield: true, baseAc: 2 })
const axe = item('axe', { category: 'weapon', damageDice: '1d12', twoHanded: true })

test('a Shield goes to the off hand and leaves the armour on', () => {
  const gear = { armor: item('mail', { slot: 'armor' }) } as EquippedGear
  const next = equipGearPatch(shield, 'armor', gear, [shield], me)!.equipped as unknown as EquippedGear
  assert.equal(next.armor?.id, 'mail')
  assert.equal(next.shield?.id, 'shield')
})

test('a two-hander and a Shield never share the hands', () => {
  const p = equipWeaponPatch(axe, 'main', { shield } as EquippedGear, [axe])!
  assert.equal((p.equipped as unknown as EquippedGear).shield, null)
  assert.ok((p.inventory as unknown as InventoryItem[]).some(i => i.id === 'shield'))
  const held = p.equipped as unknown as EquippedGear
  assert.equal(resolveEquipTarget(shield, held).kind, 'none')
})
