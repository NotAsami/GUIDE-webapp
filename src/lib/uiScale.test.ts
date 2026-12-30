import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { fitScale } from './uiScale.ts'

test('1080p and smaller are left alone, 1440p is a third bigger', () => {
  assert.equal(fitScale(1920, 1080, 1920, 1), 1)
  assert.equal(fitScale(1440, 900, 1440, 1), 1)
  assert.equal(fitScale(2560, 1440, 2560, 1), 4 / 3)
  assert.equal(fitScale(3440, 1440, 3440, 1), 4 / 3) // ultrawide: height decides
  assert.equal(fitScale(2560, 1440, 1280, 1), 1) // half-width window
  // Firefox zoomed out reports a bigger screen; only real pixels count
  assert.equal(fitScale(2400, 1350, 2400, 0.8), 1) // 1080p at 80%
  assert.equal(fitScale(3200, 1800, 3200, 0.8), 4 / 3) // 1440p at 80%
})

test('every vh / vw in the stylesheets is divided by --ui-scale', () => {
  const root = new URL('../', import.meta.url)
  const bad = readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter(f => f.endsWith('.css'))
    .flatMap(f => readFileSync(new URL(f, root), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/@media[^{]*/g, '')
      .replace(/[\d.]+d?v[wh] \/ var\(--ui-scale, 1\)/g, '')
      .replace(/translateY\(100vh\)/g, '') // the scan sweep leaving the screen; overshoot is invisible
      .match(/[\d.]+d?v[wh]\b/g)?.map(m => `${f}: ${m}`) ?? [])
  assert.deepEqual(bad, [])
})
