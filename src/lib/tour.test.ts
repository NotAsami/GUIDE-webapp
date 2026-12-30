import test from 'node:test'
import assert from 'node:assert/strict'
import { calloutAt, union } from './tour.ts'

test('callout goes below, flips above, and stays on screen', () => {
  assert.deepEqual(calloutAt({ left: 700, top: 10, width: 100, height: 40 }, 360, 200, 1440, 900), { left: 570, top: 68 })
  assert.equal(calloutAt({ left: 700, top: 850, width: 100, height: 40 }, 360, 200, 1440, 900).top, 632)
  assert.equal(calloutAt({ left: 1430, top: 10, width: 10, height: 10 }, 360, 200, 1440, 900).left, 1062)
  assert.equal(calloutAt({ left: 0, top: 10, width: 10, height: 10 }, 360, 200, 390, 844).left, 18)
})

test('union covers every box', () => {
  assert.equal(union([]), null)
  assert.deepEqual(union([{ left: 0, top: 0, width: 10, height: 10 }, { left: 20, top: 5, width: 10, height: 10 }]), { left: 0, top: 0, width: 30, height: 15 })
})
