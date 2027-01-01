import { Equal, Layers, X } from 'lucide-react'
import { CRASH, INK } from './colors'
import { placeColor, placeLabel, trickName } from './format'
import { useTexts, type Texts } from './texts'
import type { EventRun, Jump, OverviewRun, Run } from './types'

/** Everything after " · " only names a part of the same face. */
export const sameFace = (a: Pick<Run, 'face'>, b: Pick<Run, 'face'>) =>
  Boolean(a.face && b.face) && a.face!.split(' · ')[0] === b.face!.split(' · ')[0]

export const yearName = (run: Pick<Run, 'season' | 'round'>, x: Texts) => [run.season, run.round > 1 && x.second(run.round)].filter(Boolean).join(' · ')

interface BarProps {
  run: EventRun
  /** Analysed runs of the same rider at the same venue. */
  years: OverviewRun[]
  other?: OverviewRun
  missing?: number
  canOverlay: boolean
  overlay: boolean
  onOther: (run?: OverviewRun) => void
  onOverlay: (on: boolean) => void
}

/** Bar above the map: same rider, same venue, other year. */
export function YearBar({ run, years, other, missing, canOverlay, overlay, onOther, onOverlay }: BarProps) {
  const x = useTexts()
  const different = other && !sameFace(run, other)
  const mode = (on: boolean) => `px-2 py-1 text-xs font-medium ${on ? 'bg-gray-800 text-white' : 'bg-white text-gray-700 hover:bg-gray-100'}`
  return (
    <div className="border-b border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-700">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-medium">{x.compareYears(yearName(run, x), run.venue)}</span>
        {years.filter(r => r.run_id !== run.run_id).map(r => {
          const on = r.run_id === other?.run_id
          const hint = [!sameFace(run, r) && r.face, !r.has_line && x.withoutLine].filter(Boolean).join(', ')
          return (
            <button key={r.run_id} aria-pressed={on} onClick={() => onOther(on ? undefined : r)}
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-medium ${on ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-300 bg-white hover:bg-gray-100'}`}>
              {yearName(r, x)}{hint && <span className={on ? 'opacity-80' : 'text-gray-500'}>({hint})</span>}{on && <X className="h-3 w-3" />}
            </button>
          )
        })}
        {missing && <span className="text-gray-500">{x.notInYear(run.rider, missing)}</span>}
        {canOverlay && (
          <span className="ml-auto flex overflow-hidden rounded-lg border border-gray-300">
            <button className={`inline-flex items-center gap-1 ${mode(overlay)}`} aria-pressed={overlay} onClick={() => onOverlay(true)}><Layers className="h-3.5 w-3.5" />{x.onTop}</button>
            <button className={mode(!overlay)} aria-pressed={!overlay} onClick={() => onOverlay(false)}>{x.sideBySide}</button>
          </span>
        )}
      </div>
      {different && <p className="mt-1.5 font-medium text-amber-800">{x.differentFaces(run.face ?? '–', other.face ?? '–')}</p>}
      {other && canOverlay && overlay && <p className="mt-1.5 text-gray-600">{x.overlayNote(yearName(other, x))}</p>}
    </div>
  )
}

interface Row { a?: Jump; b?: Jump }

/** Same spots side by side, everything else in between in the order it was ridden. */
const align = (a: Jump[], b: Jump[]): { rows: Row[]; linked: boolean } => {
  const linked = a.some(j => j.location_key) && b.some(j => j.location_key)
  if (!linked) return { linked, rows: Array.from({ length: Math.max(a.length, b.length) }, (_, i) => ({ a: a[i], b: b[i] })) }
  const used = new Set<number>()
  const pairs = a.map(j => {
    const at = j.location_key ? b.findIndex((k, i) => k.location_key === j.location_key && !used.has(i)) : -1
    if (at >= 0) used.add(at)
    return at
  })
  const rows: Row[] = []
  let next = 0
  const flush = (to: number) => { for (; next < to; next++) if (!used.has(next)) rows.push({ b: b[next] }) }
  a.forEach((j, i) => {
    if (pairs[i] >= 0) flush(pairs[i])
    rows.push({ a: j, b: pairs[i] >= 0 ? b[pairs[i]] : undefined })
  })
  flush(b.length)
  return { linked, rows }
}

const columns = 'grid grid-cols-[minmax(0,1fr)_1.5rem_minmax(0,1fr)]'

interface Side { run: EventRun; color: string }

export function CompareJumps({ a, b, jumpIds, onJump }: { a: Side; b: Side; jumpIds: (string | undefined)[]; onJump: (side: 'a' | 'b', jump: Jump) => void }) {
  const x = useTexts()
  const { rows, linked } = align(a.run.jumps, b.run.jumps)
  const shared = linked ? rows.filter(r => r.a && r.b).length : 0
  const head = ({ run, color }: Side) => (
    <div className="flex min-w-0 items-center gap-1.5 px-3 py-1.5">
      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} />
      <span className="font-semibold text-gray-900">{yearName(run, x)}</span>
      <span className={`rounded-full border px-1.5 font-medium ${placeColor(run)}`}>{placeLabel(run, x) ?? '–'}</span>
      <span className="truncate text-gray-600">{x.jumpCount(run.jumps.length)}</span>
    </div>
  )
  const cell = (side: 'a' | 'b', jump?: Jump) => {
    if (!jump) return <span />
    const { color } = side === 'a' ? a : b
    const air = jump.trick === 'STRAIGHT_AIR', crash = jump.outcome === 'CRASH'
    return (
      <button onClick={() => onJump(side, jump)} title={jump.feature ?? undefined}
        className={`flex min-w-0 items-center gap-2 px-3 py-1 text-left hover:bg-black/[0.04] ${jumpIds.includes(jump.jump_id) ? 'bg-blue-100 ring-1 ring-inset ring-blue-300' : ''}`}>
        <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 text-[10px] font-bold"
          style={{ background: air ? '#fff' : color, borderColor: crash ? CRASH : color, color: INK }}>{jump.number}</span>
        <span className="min-w-0">
          <span className={`block truncate ${crash ? 'font-medium text-red-700' : air ? 'text-gray-800' : 'font-semibold text-gray-900'}`}>{trickName(jump, x)}{crash && ' ✕'}</span>
          {(jump.feature || jump.x == null) && <span className="block truncate text-[11px] text-gray-500">{[jump.x == null && x.noPosition, jump.feature].filter(Boolean).join(' · ')}</span>}
        </span>
      </button>
    )
  }
  return (
    <div className="border-b border-gray-200 text-xs">
      <div className={`${columns} border-b border-gray-200 bg-gray-50`}>{head(a)}<span />{head(b)}</div>
      <p className="px-3 py-1.5 text-gray-600">{linked ? x.sharedSpots(shared) : sameFace(a.run, b.run) ? x.notLinked : x.otherFaceJumps}</p>
      <ul className="divide-y divide-gray-100">
        {rows.map((r, i) => (
          <li key={i} className={`${columns} ${linked && r.a && r.b ? 'bg-emerald-50' : ''}`}>
            {cell('a', r.a)}
            <span className="grid place-items-center">{linked && r.a && r.b && <Equal className="h-4 w-4 text-emerald-700" aria-label={x.sameSpotShort} />}</span>
            {cell('b', r.b)}
          </li>
        ))}
      </ul>
    </div>
  )
}
