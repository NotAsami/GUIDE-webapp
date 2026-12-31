import test from 'node:test'
import assert from 'node:assert/strict'
import { hop, route } from './tourLiquid.ts'

test('every path starts at the callout, lands on the control and stays on screen', () => {
  const near = (p: number[], q: number[]) => assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) < 1, `${p} vs ${q}`)
  for (const [w, h] of [[1920, 1080], [390, 780]]) {
    for (const [a, b] of [[[200, 140], [60, 40]], [[100, h - 200], [w - 60, h - 40]]] as [number, number][][]) {
      for (let n = 0; n < 10; n++) {
        const go = route(a, b, hop(n)[0], w, h)
        near(go(0), a); near(go(1), b)
        for (let t = 0; t <= 1; t += 0.02) {
          const [x, y] = go(t)
          assert.ok(x >= 30 && x <= w - 30 && y >= 30 && y <= h - 30)
        }
      }
    }
  }
})

test('the first hops are calm and neighbouring hops differ', () => {
  assert.deepEqual([1, 2].map(n => hop(n)[0]), ['glide', 'sway'])
  for (let n = 3; n < 10; n++) assert.notEqual(hop(n)[0], hop(n - 1)[0])
})

test('a calm hop bows out enough to leave a visible trail', () => {
  const go = route([300, 140], [200, 40], hop(1)[0], 1920, 1080)
  let length = 0
  for (let i = 1; i <= 50; i++) { const [a, b] = go((i - 1) / 50), [c, d] = go(i / 50); length += Math.hypot(c - a, d - b) }
  assert.ok(length > 1.5 * Math.hypot(100, 100), `${length}`)
})
