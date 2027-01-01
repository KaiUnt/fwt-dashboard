import type { Cue, EventInfo, EventRun, Jump, Run, Trick } from './types'
import type { Texts } from './texts'

/** Lead before the take-off, so the approach is visible. */
const LEAD_MS = 3000
/** A bit more in the player, so YouTube overlays are gone before the take-off. */
const PLAYER_LEAD_MS = 5000

export const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  const pad = (n: number) => String(n).padStart(2, '0')
  const h = Math.floor(s / 3600)
  return h ? `${h}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`
}

export const beforeJump = (ms: number) => Math.max(0, ms - LEAD_MS)

/** Run from the start or from just before a jump. */
export const cueAt = (run: Pick<Run, 'host' | 'video_id' | 'entry_ms'>, to?: Pick<Trick, 'video_id' | 'from_ms'>, play = true): Cue =>
  ({ host: run.host, videoId: to?.video_id ?? run.video_id, ms: to ? Math.max(0, to.from_ms - PLAYER_LEAD_MS) : run.entry_ms, play })

/** Video time within the run and the jump playing right now. */
export const atTime = (run: EventRun | undefined, time: { video: string; ms: number } | null) => {
  const nowMs = run && time && time.video === run.video_id && time.ms >= run.entry_ms && time.ms <= (run.end_ms ?? Infinity) ? time.ms : null
  const playing = nowMs == null ? undefined
    : run?.jumps.findLast(j => nowMs >= j.from_ms - 500 && nowMs <= (j.to_ms ?? j.from_ms + 2000) + 500)
  return { nowMs, playing }
}

export const youtube = (videoId: string, ms: number) =>
  `https://youtu.be/${videoId}?t=${Math.floor(ms / 1000)}`

/** For 2023 and earlier the archive also has Dailymotion, where the time parameter is "start". */
export const watchUrl = (host: string, videoId: string, ms: number) =>
  host === 'YouTube' ? youtube(videoId, ms) : `https://www.dailymotion.com/video/${videoId}?start=${Math.floor(ms / 1000)}`

export const trickName = (t: Pick<Trick, 'trick' | 'trick_detail'>, x: Texts) =>
  t.trick_detail ?? x.tricks[t.trick] ?? t.trick

export const placeLabel = (run: Pick<Run, 'place' | 'status'>, x: Texts) => {
  if (run.status && run.status !== 'Finished') return x.status[run.status] ?? run.status
  return run.place ? `#${run.place}` : null
}

export const placeColor = (run: Pick<Run, 'place' | 'status'>) => {
  const p = run.status && run.status !== 'Finished' ? null : run.place
  if (p === 1) return 'bg-yellow-100 text-yellow-800 border-yellow-200'
  if (p === 2) return 'bg-gray-100 text-gray-800 border-gray-300'
  if (p === 3) return 'bg-orange-100 text-orange-800 border-orange-200'
  if (p && p <= 10) return 'bg-blue-100 text-blue-800 border-blue-200'
  return 'bg-gray-100 text-gray-600 border-gray-200'
}

/** Two jumps of a double drop become one entry, a crash is kept. */
export const mergeSequences = (tricks: Trick[]) => {
  const out: Trick[] = []
  const seen = new Map<string, Trick>()
  for (const t of tricks) {
    const first = t.sequence_id && t.trick === 'STRAIGHT_AIR' ? seen.get(t.sequence_id) : undefined
    if (first) {
      if (t.outcome === 'CRASH') first.outcome = 'CRASH'
      else if (t.outcome === 'UNKNOWN' && first.outcome !== 'CRASH') first.outcome = 'UNKNOWN'
      continue
    }
    if (t.sequence_id && t.trick === 'STRAIGHT_AIR') {
      const joined = { ...t, trick: 'DOUBLE_DROP' }
      seen.set(t.sequence_id, joined)
      out.push(joined)
    } else out.push(t)
  }
  return out
}

/** Tricks with count and crashes. Unclear names do not count as a trick. */
export const inventory = (tricks: Trick[], x: Texts) => {
  const all = new Map<string, { name: string; count: number; crashes: number }>()
  for (const t of tricks) {
    if (t.trick === 'UNKNOWN' || t.trick === 'OTHER') continue
    const name = trickName(t, x)
    const row = all.get(name) ?? { name, count: 0, crashes: 0 }
    row.count++
    if (t.outcome === 'CRASH') row.crashes++
    all.set(name, row)
  }
  return [...all.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}

/** Everything beyond a landed straight air. */
export const highlights = (jumps: Jump[]) =>
  mergeSequences(jumps.filter(j => j.trick !== 'STRAIGHT_AIR' || j.sequence_id || j.outcome === 'CRASH'))

export const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/gi, 'l').replace(/ø/gi, 'o').toLowerCase()

/**
 * The dashboard only knows the event name, the archive only the venue:
 * "2027 Open Faces Silvretta Montafon Challenger" takes place at "Silvretta-Montafon".
 */
export const atVenue = (venue: string, event = '') => {
  const words = (s: string) => plain(s).split(/[^a-z0-9]+/)
  const name = new Set(words(event))
  return words(venue.split(' · ')[0]).some(word => word.length > 4 && name.has(word))
}

export const eventName = (e: Pick<EventInfo, 'season' | 'venue' | 'series'>, x: Texts) =>
  [`${e.season} ${e.venue}`, x.series[e.series ?? '']].filter(Boolean).join(' · ')
