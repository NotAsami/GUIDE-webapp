import { test } from 'node:test'
import assert from 'node:assert/strict'
import { describe } from './notificationView.ts'

test('every kind of send has a sentence, and only plain messages lead nowhere', () => {
  const t = 'all'
  const sent = [
    describe({ kind: 'item', target: t, name: 'Rope' }),
    describe({ kind: 'item', target: t, name: 'Ember', shard: true }),
    describe({ kind: 'coins', target: t, amount: 40, coin: 'gold', op: 'deduct' }),
    describe({ kind: 'feature', target: t, name: 'Alert' }),
    describe({ kind: 'spell', target: t, name: 'Light', level: 0 }),
    describe({ kind: 'handout', target: t, name: 'Letter' }),
    describe({ kind: 'effect', target: t, name: 'Poisoned', fxKind: 'cond', dur: '3 turns' }),
  ]
  assert.deepEqual(sent.map(v => v.to), ['/inventory', '/shard', '/inventory', '/features', '/spellbook', '/journal', '/stat-panel'])
  assert.equal(sent[2].before + sent[2].name + sent[2].after, 'You lost 40 Gold.')
  assert.equal(sent[6].before + sent[6].name + sent[6].after, 'You are affected by Poisoned (3 turns).')
  const notice = describe({ kind: 'notice', target: t, message: 'Break.', tone: 'corrupted' })
  assert.equal(notice.to, undefined)
  assert.equal(notice.body, 'Break.')
  assert.equal(notice.tone, 'amber')
})
