/** The first-run walk over the player chrome. Targets are `data-tour` attributes;
 *  several elements may share one, and the spotlight covers them all. Text is
 *  G.U.I.D.E. speaking: clinical, no personality claims. */
export const TOUR_STEPS = [
  { target: 'hp', title: 'Vitals', body: 'Current and maximum hit points. Select to record damage, healing or temporary hit points.' },
  { target: 'progress', title: 'Progress', body: 'Level and reputation. Both are set by your DM.' },
  { target: 'load', title: 'Load and coin', body: 'Carried weight against its limit, and gold held.' },
  { target: 'rest', title: 'Rest', body: 'Records a short or long rest and restores what that rest returns.' },
  { target: '/equipment', title: 'Equipment', body: 'What is worn and wielded. Inventory, Stat Panel and Shard open from this control.' },
  { target: '/lore', title: 'Lore', body: 'What is known of the world.' },
  { target: '/spellbook', title: 'Spellbook', body: 'Known and prepared spells, and remaining slots.' },
  { target: '/character', title: 'Rolls', body: 'Checks, saves and skills. Features open from this control.' },
  { target: '/journal', title: 'Journal', body: 'Your own record. Handouts are kept here.' },
  { target: 'context', title: 'Roll context', body: 'Every roll, with what contributed to it. A count marks anything left unresolved.' },
] as const

export interface Box { left: number; top: number; width: number; height: number }

export function union(boxes: Box[]): Box | null {
  if (!boxes.length) return null
  const left = Math.min(...boxes.map(b => b.left)), top = Math.min(...boxes.map(b => b.top))
  return {
    left, top,
    width: Math.max(...boxes.map(b => b.left + b.width)) - left,
    height: Math.max(...boxes.map(b => b.top + b.height)) - top,
  }
}

/** Below the target, else above it, else centred; never off the screen. */
export function calloutAt(t: Box | null, w: number, h: number, vw: number, vh: number, gap = 18) {
  const clamp = (x: number, max: number) => Math.max(gap, Math.min(x, max - gap))
  if (!t) return { left: clamp((vw - w) / 2, vw - w), top: clamp((vh - h) / 2, vh - h) }
  const below = t.top + t.height + gap
  const top = below + h + gap <= vh ? below : t.top - gap - h
  return { left: clamp(t.left + t.width / 2 - w / 2, vw - w), top: clamp(top, vh - h) }
}
