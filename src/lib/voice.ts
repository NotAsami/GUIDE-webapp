/**
 * The G.U.I.D.E. "voice" — a Supabase Realtime broadcast channel carrying the
 * Operator's pushes to player clients: system notices, ITEM ACQUIRED pings and
 * effect notifications. The toast is a moment; each send
 * is also filed in `notifications`, so a player who was away can read it later. The DM console SENDS on this channel; the player Layout
 * LISTENS and renders toasts (components/SystemToasts.tsx).
 *
 * Scope note: broadcast channels are not row-secured like Postgres tables — any
 * authenticated client that knows the channel name could listen. Acceptable for
 * a private 3–4 player campaign; nothing spoiler-grade is ever sent here (the
 * DM-only layer stays in the RLS-walled tables).
 */

import { useEffect, useRef } from 'react'
import { supabase } from './supabase'

export type VoiceTone = 'normal' | 'corrupted'

export type VoiceMsg =
  /** Free-text system notice (the Broadcast panel). */
  | { kind: 'notice'; target: string; message: string; tone: VoiceTone }
  /** Grant Item ping — the ITEM ACQUIRED toast. */
  | { kind: 'item'; target: string; name: string; icon?: string; rarity?: string; shard?: boolean }
  /** Apply Effect ping. `fxKind` (not `kind` — that's the VoiceMsg discriminant)
   *  tones the toast: cyan buff, gold condition, red debuff — same vocabulary
   *  as ActiveEffect.kind and the DM console's own effect list. */
  | { kind: 'effect'; target: string; name: string; dur?: string; fxKind?: 'buff' | 'cond' | 'debuff' }
  /** Currency ping — coins awarded to / deducted from the PC. */
  | { kind: 'coins'; target: string; amount: number; coin: 'gold' | 'silver' | 'copper'; op: 'award' | 'deduct' }
  /** Grant Feature ping — a roleplay boon landed on the sheet. */
  | { kind: 'feature'; target: string; name: string; icon?: string }
  /** Grant Spell ping — a spell landed in the grimoire. */
  | { kind: 'spell'; target: string; name: string; level: number }
  /** A handout FILED quietly — nothing opens, so this is the only sign it came.
   *  (A push needs no ping: the dock opening is the notice.) */
  | { kind: 'handout'; target: string; name: string; image?: boolean }

/** As received: `mid` ties a toast to its history rows. */
export type SentVoiceMsg = VoiceMsg & { mid?: string }

/** `target` is a character id, or 'all' for the whole party. */
export const ALL_PARTY = 'all'

const CHANNEL = 'guide-voice'
const EVENT = 'voice'

/** One history row per character addressed (migration 0032). A failure here
 *  must not swallow the live toast. */
async function record(msg: SentVoiceMsg): Promise<void> {
  let ids = [msg.target]
  if (msg.target === ALL_PARTY) {
    const { data, error } = await supabase.from('characters').select('id')
    if (error) console.warn('notification history not saved:', error.message)
    ids = (data ?? []).map(c => (c as { id: string }).id)
  }
  if (!ids.length) return
  const { error } = await supabase.from('notifications').insert(ids.map(id => ({ character_id: id, payload: msg })))
  if (error) console.warn('notification history not saved:', error.message)
}

/**
 * Join the voice channel. Pass `onMessage` to listen (player side); use the
 * returned `send` to push (DM side). One hook serves both ends — the callback
 * lives in a ref so re-renders never tear the subscription down.
 * `send` resolves false when the push didn't go through (still connecting).
 */
export function useGuideVoice(onMessage?: (msg: SentVoiceMsg) => void): (msg: VoiceMsg) => Promise<boolean> {
  const cbRef = useRef(onMessage)
  cbRef.current = onMessage
  const chRef = useRef<ReturnType<typeof supabase.channel> | null>(null)

  useEffect(() => {
    const ch = supabase.channel(CHANNEL)
    ch.on('broadcast', { event: EVENT }, ({ payload }) => {
      cbRef.current?.(payload as SentVoiceMsg)
    })
    ch.subscribe()
    chRef.current = ch
    return () => {
      chRef.current = null
      void supabase.removeChannel(ch)
    }
  }, [])

  return async (msg: VoiceMsg) => {
    const ch = chRef.current
    if (!ch || ch.state !== 'joined') return false
    // Filed BEFORE the broadcast, so a player who refetches on the ping finds it.
    const sent: SentVoiceMsg = { ...msg, mid: crypto.randomUUID() }
    await record(sent)
    const res = await ch.send({ type: 'broadcast', event: EVENT, payload: sent })
    return res === 'ok'
  }
}
