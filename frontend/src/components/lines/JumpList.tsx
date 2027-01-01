import { MapPin, Play } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { CRASH, INK } from './colors'
import { useLocation } from './data'
import { beforeJump, clock, placeLabel, trickName, youtube } from './format'
import { videoTarget } from './tabs'
import { useTexts } from './texts'
import type { EventRun, Jump, LocationJump } from './types'

export type SpotTarget = LocationJump
interface Props {
  run: EventRun
  color: string
  openId?: string
  playingId?: string
  onPick: (jump: Jump) => void
  onReplay: (replay: Jump['replays'][number]) => void
  onSpot: (target: SpotTarget) => void
  onSelectRuns?: (ids: string[]) => void
  /** When comparing years a table sits above, it must not scroll away on click. */
  scroll?: boolean
}

export function JumpList({ run, color, openId, playingId, onPick, onReplay, onSpot, onSelectRuns, scroll = true }: Props) {
  const x = useTexts()
  const open = useRef<HTMLLIElement>(null)
  useEffect(() => { if (scroll) void open.current?.scrollIntoView({ block: 'nearest' }) }, [openId, scroll])
  if (!run.jumps.length) return <p className="p-3 text-sm text-gray-600">{x.noJumps}</p>
  return (
    <ol className="divide-y divide-gray-100">
      {run.jumps.map(j => {
        const on = j.jump_id === openId, air = j.trick === 'STRAIGHT_AIR', crash = j.outcome === 'CRASH'
        const marks = [
          j.outcome === 'UNKNOWN' && x.outcomeOpen, j.uncertain && x.uncertain,
          !j.live && x.onlyReplay, j.position === 'GESCHAETZT' && x.estimatedPosition,
        ].filter(Boolean)
        return (
          <li key={j.jump_id} ref={on ? open : undefined} className={on ? 'bg-blue-50' : j.jump_id === playingId ? 'bg-yellow-50' : ''}>
            <div className="flex items-center">
              <button onClick={() => onPick(j)} aria-expanded={on} className="flex min-w-0 flex-1 items-center gap-3 px-3 py-1.5 text-left hover:bg-black/[0.03]">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 text-xs font-bold"
                  style={{ background: air ? '#fff' : color, borderColor: crash ? CRASH : color, color: INK }}>{j.number}</span>
                <span className="min-w-0 flex-1">
                  <span className={`text-sm ${air ? 'text-gray-800' : 'font-semibold text-gray-900'}`}>{trickName(j, x)}{j.sequence_id && ` · ${x.tricks.DOUBLE_DROP}`}</span>
                  {crash && <span className="ml-2 rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-800">{x.crash}</span>}
                  {j.feature && <span className={`block text-xs text-gray-600 ${on ? '' : 'truncate'}`}>{j.feature}</span>}
                </span>
              </button>
              {run.host === 'YouTube' && <YouTubeLink video={j.video_id} ms={j.from_ms} title={x.watchTrick.replace('{trick}', trickName(j, x))} />}
            </div>
            {on && (
              <div className="space-y-2 px-3 pb-3 pl-12 text-xs text-gray-700">
                {marks.length > 0 && <p className="font-medium text-amber-800">{marks.join(' · ')}</p>}
                {j.note && <p className="leading-relaxed">{j.note}</p>}
                {run.host === 'YouTube' && j.replays.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    <button onClick={() => onPick(j)} className="rounded border border-gray-300 bg-white px-2 py-1 font-medium hover:bg-gray-50">{x.live}</button>
                    {j.replays.map((r, i) => (
                      <button key={i} onClick={() => onReplay(r)} className="rounded border border-gray-300 bg-white px-2 py-1 font-medium hover:bg-gray-50">{x.replay(i + 1)}</button>
                    ))}
                  </div>
                )}
                {j.others > 0 && <SameSpot jump={j} run={run} onSpot={onSpot} onSelectRuns={onSelectRuns} />}
              </div>
            )}
          </li>
        )
      })}
    </ol>
  )
}

const YouTubeLink = ({ video, ms, title }: { video: string; ms: number; title: string }) => (
  <a href={youtube(video, beforeJump(ms))} {...videoTarget} title={title}
    className="mr-2 inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-xs font-medium tabular-nums text-gray-700 hover:bg-gray-100">
    <Play className="h-3.5 w-3.5 text-red-600" />{clock(ms)}
  </a>
)

/** Other jumps at the same spot, newest season first. */
function SameSpot({ jump, run, onSpot, onSelectRuns }: { jump: Jump; run: EventRun; onSpot: (t: SpotTarget) => void; onSelectRuns?: (ids: string[]) => void }) {
  const x = useTexts()
  const { data } = useLocation(jump.location_key)
  const list = (data ?? []).filter(j => j.run_id !== run.run_id)
  const here = [...new Set(list.filter(j => j.event_code === run.event_code).map(j => j.run_id))]
  return (
    <details className="rounded border border-gray-200 bg-white">
      <summary className="flex cursor-pointer items-center gap-1.5 px-2 py-1.5 font-medium text-gray-800 hover:bg-gray-50">
        <MapPin className="h-3.5 w-3.5 text-blue-600" />{x.others(jump.others)}
      </summary>
      {onSelectRuns && here.length > 0 && (
        <button onClick={() => onSelectRuns(here)} className="mx-2 mb-1 font-medium text-blue-700 hover:underline">{x.showSpotLines(here.length)}</button>
      )}
      <ul className="max-h-64 overflow-y-auto border-t border-gray-100">
        {list.map(j => (
          <li key={j.jump_id} className="flex items-center">
            <button onClick={() => onSpot(j)} className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1 text-left hover:bg-gray-50">
              <span className="text-gray-600">{j.season}</span>
              <span className="truncate font-medium text-gray-900">{[placeLabel(j, x), j.rider].filter(Boolean).join(' ')}</span>
              <span className={`ml-auto whitespace-nowrap ${j.outcome === 'CRASH' ? 'font-medium text-red-700' : ''}`}>{trickName(j, x)}{j.outcome === 'CRASH' && ' ✕'}</span>
            </button>
            {j.host === 'YouTube' && <YouTubeLink video={j.video_id} ms={j.from_ms} title={x.watchTrick.replace('{trick}', trickName(j, x))} />}
          </li>
        ))}
      </ul>
    </details>
  )
}
