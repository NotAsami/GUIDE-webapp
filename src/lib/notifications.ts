/**
 * The player's side of the history (migration 0032). Called once, from Layout.
 * No realtime subscription: every send already pings the voice channel, and the
 * row is written before the ping, so the toast layer just calls `refresh`.
 */
import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { NotificationRow } from './database.types'
import type { SentVoiceMsg } from './voice'

export interface Notification {
  id: string
  msg: SentVoiceMsg
  at: Date
  read: boolean
}

export function useNotifications(characterId: string | undefined) {
  const [items, setItems] = useState<Notification[]>([])

  const refresh = useCallback(async () => {
    if (!characterId) { setItems([]); return }
    // shortcut: newest 100 only, add paging if a campaign outgrows it
    const { data, error } = await supabase.from('notifications').select('*')
      .eq('character_id', characterId).order('created_at', { ascending: false }).limit(100)
    if (error) return
    setItems((data as NotificationRow[]).map(r => ({
      id: r.id, msg: r.payload as unknown as SentVoiceMsg, at: new Date(r.created_at), read: !!r.read_at,
    })))
  }, [characterId])

  // Again on coming back to the tab: a sleeping laptop misses the ping.
  useEffect(() => {
    void refresh()
    const wake = () => { if (document.visibilityState === 'visible') void refresh() }
    document.addEventListener('visibilitychange', wake)
    return () => document.removeEventListener('visibilitychange', wake)
  }, [refresh])

  const mark = useCallback(async (column: 'id' | 'mid' | 'all', value = '') => {
    if (!characterId) return
    const hit = (n: Notification) => column === 'all' || (column === 'id' ? n.id : n.msg.mid) === value
    setItems(prev => prev.map(n => (hit(n) ? { ...n, read: true } : n)))
    let q = supabase.from('notifications').update({ read_at: new Date().toISOString() })
      .eq('character_id', characterId).is('read_at', null)
    if (column === 'id') q = q.eq('id', value)
    if (column === 'mid') q = q.eq('payload->>mid', value)
    const { error } = await q
    if (error) void refresh()
  }, [characterId, refresh])

  return {
    items,
    unread: items.filter(n => !n.read).length,
    refresh,
    markRead: useCallback((id: string) => void mark('id', id), [mark]),
    markSent: useCallback((mid: string) => void mark('mid', mid), [mark]),
    markAll: useCallback(() => void mark('all'), [mark]),
  }
}
