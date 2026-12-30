// Run: node --test src/lib/titleRender.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { asciiRows, band, composition, ditherInto, hexRgb, inDie, lake, landscape, sky, warmPalette } from './titleRender.ts'

const pal = warmPalette({ violet: '#a07ad6', cyanDim: '#0d6e8c', cyan: '#00a6d6', beige: '#d4bf7d' })

test('dither paints only palette colours, opaque', () => {
  const w = 40, h = 20, data = new Uint8ClampedArray(w * h * 4)
  ditherInto(data, w, h, pal, (u, v) => (u + v) / 2, 2)
  const keys = new Set(pal.map(c => c.join()))
  for (let i = 0; i < data.length; i += 4) {
    assert.ok(keys.has(`${data[i]},${data[i + 1]},${data[i + 2]}`))
    assert.equal(data[i + 3], 255)
  }
})

test('palette comes from the tokens; a missing token reads as black', () => {
  assert.deepEqual(pal[5], [212, 191, 125])
  assert.deepEqual(hexRgb(''), [0, 0, 0])
})

test('the sky and lake meet the band without a seam', () => {
  // A wide band (a = 4), the sky 0.4 and the lake 0.5 band heights tall.
  const a = 4, k = composition(a), t = 0
  for (const u of [0.1, 0.3, 0.6, 0.9]) {
    const skyFoot = sky(u, 0.999, t, a / 0.4, 0.4, k)
    const bandTop = landscape(u, 0, t, k.sunU, k.sunV, a)
    assert.ok(Math.abs(skyFoot - bandTop) < 0.02, `sky ${skyFoot} vs band ${bandTop} at u=${u}`)
    assert.ok(lake(u, 0, t, a / 0.5, 0.5, k) <= 0.06, 'the lake starts as dark as the band foot')
  }
})

test('the die sits where the sun was, centred on portrait screens', () => {
  assert.equal(composition(4).sunU, 0.3)
  assert.equal(composition(0.9).sunU, 0.5)
  assert.ok(inDie(0, 0) && !inDie(0.4, 0))
  const k = composition(4)
  assert.ok(band(k.sunU, k.sunV, 0, 4, k) > 0.5, 'the top face is lit')
})

test('ascii rows are cols × rows', () => {
  const s = asciiRows(5, 3, () => 0.5)
  assert.deepEqual(s.split('\n').map(r => r.length), [5, 5, 5])
})
