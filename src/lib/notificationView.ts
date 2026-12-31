/**
 * What a G.U.I.D.E. send says and where it leads. The pop-up and the history
 * panel both read this, so the two can never describe one message differently.
 */
import type { SentVoiceMsg } from './voice'

export type NoticeCategory = 'loot' | 'effects' | 'messages'

export interface NoticeView {
  /** Pop-up eyebrow: `tag // where`. */
  tag: string
  where: string
  /** History row heading. */
  title: string
  cat: NoticeCategory
  /** The pop-up sentence is `before` + `name` + `after`. `name` is coloured. */
  before: string
  name: string
  after: string
  /** History row text. */
  body: string
  /** History shows `body` as a name (engraved, coloured) rather than prose. */
  named: boolean
  tone: 'cyan' | 'gold' | 'danger' | 'amber' | 'beige'
  /** Colour of the name, when it is not the tone (item rarity). */
  nameColor?: string
  /** Screen to open. A plain message has none: its text is all there is. */
  to?: string
  toLabel?: string
}

const RARITY: Record<string, string> = {
  common: 'var(--rar-common)', uncommon: 'var(--rar-uncommon)', rare: 'var(--rar-rare)',
  'very rare': 'var(--rar-vrare)', legendary: 'var(--rar-legend)', artifact: 'var(--rar-artifact)',
}

const view = (v: Partial<NoticeView> & Pick<NoticeView, 'tag' | 'where' | 'title' | 'cat' | 'name'>): NoticeView =>
  ({ before: '', after: '.', body: v.name, named: true, tone: 'cyan', ...v })

export function describe(msg: SentVoiceMsg): NoticeView {
  const inventory = { to: '/inventory', toLabel: 'Inventory' }
  switch (msg.kind) {
    case 'item': return view({
      tag: 'Acquired', where: msg.shard ? 'Shard' : 'Inventory', title: msg.shard ? 'Shard acquired' : 'Item acquired',
      cat: 'loot', name: msg.name, before: 'You received ', nameColor: RARITY[msg.rarity?.toLowerCase() ?? ''] ?? 'var(--beige)',
      ...(msg.shard ? { to: '/shard', toLabel: 'Shard' } : inventory),
    })
    case 'coins': {
      const coin = msg.coin[0].toUpperCase() + msg.coin.slice(1)
      const got = msg.op === 'award'
      return view({
        tag: got ? 'Acquired' : 'Deducted', where: 'Coins', title: got ? 'Coins received' : 'Coins deducted',
        cat: 'loot', tone: 'gold', named: false,
        before: got ? 'You received ' : 'You lost ', name: `${msg.amount.toLocaleString()} ${coin}`,
        body: `${got ? '+' : '−'}${msg.amount.toLocaleString()} ${coin}`, ...inventory,
      })
    }
    case 'feature': return view({
      tag: 'Acquired', where: 'Features', title: 'Feature acquired', cat: 'loot', tone: 'beige',
      before: 'You gained ', name: msg.name, to: '/features', toLabel: 'Features',
    })
    case 'spell': return view({
      tag: 'Learned', where: 'Spellbook', title: 'Spell learned', cat: 'loot', tone: 'beige',
      before: 'You learned ', name: msg.name, after: `, ${msg.level === 0 ? 'a cantrip' : `level ${msg.level}`}.`,
      to: '/spellbook', toLabel: 'Spellbook',
    })
    case 'handout': return view({
      tag: 'Filed', where: 'Journal', title: 'Handout filed', cat: 'loot', tone: 'beige',
      before: 'A handout was filed: ', name: msg.name, to: '/journal', toLabel: 'Journal',
    })
    case 'effect': {
      const kind = msg.fxKind ?? 'buff'
      return view({
        tag: kind === 'cond' ? 'Condition' : 'Effect', where: 'Stat panel',
        title: kind === 'cond' ? 'Condition applied' : 'Effect applied', cat: 'effects',
        tone: kind === 'cond' ? 'gold' : kind === 'debuff' ? 'danger' : 'cyan',
        before: 'You are affected by ', name: msg.name, after: msg.dur ? ` (${msg.dur}).` : '.',
        body: msg.dur ? `${msg.name}, ${msg.dur}` : msg.name, to: '/stat-panel', toLabel: 'Stat panel',
      })
    }
    case 'notice': {
      const bad = msg.tone === 'corrupted'
      return view({
        tag: 'System', where: bad ? 'Corrupted' : 'Notice', title: bad ? 'S Y S T E M' : 'System message',
        cat: 'messages', tone: bad ? 'amber' : 'cyan', named: false, name: '', before: msg.message, after: '', body: msg.message,
      })
    }
  }
}
