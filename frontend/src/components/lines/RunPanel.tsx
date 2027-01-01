import { useCallback, useLayoutEffect, useState } from 'react'
import { CRASH, INK, lineColor } from './colors'
import { useEventLines, useEventRuns } from './data'
import { atTime, trickName } from './format'
import { LineKinds } from './LineKinds'
import { MapPane, pickMap } from './MapPane'
import { RunPlayer } from './RunPlayer'
import { useTexts } from './texts'
import type { Cue, Jump, OverviewRun, Trick } from './types'

interface Props {
  run: OverviewRun
  cue: Cue
  /** Chosen jump, without it the run plays from the start. */
  number?: number
  onPick: (trick?: Trick) => void
  /** The final height is only known once the jumps are loaded. */
  onReady: () => void
}

/** Expanded run in the quick view: video on the left, face image with the line on the right. */
export function RunPanel({ run, cue, number, onPick, onReady }: Props) {
  const x = useTexts()
  const runs = useEventRuns(run.reviewed ? run.event_code : undefined)
  const lines = useEventLines(run.reviewed ? run.event_code : undefined)
  const [time, setTime] = useState<{ video: string; ms: number } | null>(null)
  const onTime = useCallback((video: string, ms: number) => setTime({ video, ms }), [])
  // An image chosen by hand stays until another jump is clicked.
  const [chosen, setChosen] = useState<{ cue: Cue; map: string } | null>(null)

  const full = runs.data?.find(r => r.run_id === run.run_id)
  const jumps = full?.jumps ?? []
  const ready = Boolean(full)
  useLayoutEffect(() => {
    if (ready) onReady()
    // Only once after loading, otherwise the page jumps back while scrolling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])
  const { nowMs, playing } = atTime(full, time)
  const picked = jumps.find(j => j.number === number)
  // The clicked jump stays marked until the video has passed it. After that the video time counts.
  const passed = picked && nowMs != null && nowMs > (picked.to_ms ?? picked.from_ms + 2000) + 500
  const marked = picked && !passed ? picked : playing
  const main = new Set(lines.data?.maps.filter(m => m.main).map(m => m.map_view_id))
  const latest = nowMs == null ? undefined : jumps.findLast(j => j.from_ms <= nowMs + 500 && j.map_view_id && main.has(j.map_view_id))
  const map = pickMap(lines.data, (chosen?.cue === cue ? chosen.map : null) ?? (marked ?? latest)?.map_view_id, full ? [full] : [])
  const pick = (jump: Jump) => onPick(jump)
  const empty = !run.reviewed ? x.videoOnlyRun : runs.isLoading || lines.isLoading ? `${x.loading} …` : Boolean(runs.error ?? lines.error) && x.loadError

  return (
    <div className="overflow-hidden rounded-lg border border-gray-200">
      <div className="grid md:grid-cols-2">
        <RunPlayer compact cue={cue} run={full} color={lineColor} jumpId={marked?.jump_id} title={`${run.rider} ${run.season} ${run.venue}`}
          onTime={onTime} onJump={pick} />
        <div className="relative h-72 min-h-0 md:h-auto">
          <div className="absolute inset-0 flex">
            <MapPane embedded lines={lines.data} map={map} message={empty} active={full} activeId={full?.run_id} jumpId={marked?.jump_id} nowMs={nowMs}
              drawn={full ? [{ run: full, points: lines.data?.lines[full.run_id] ?? [], color: lineColor }] : []}
              onMap={id => setChosen({ cue, map: id })} onRun={() => onPick()} onJump={(_, jump) => pick(jump)} />
          </div>
        </div>
      </div>
      {jumps.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-gray-200 bg-gray-50 px-2 py-1.5 text-xs text-gray-600">
          <ol className="flex flex-wrap items-center gap-1" aria-label={x.jumps}>
            {jumps.map(j => {
              const air = j.trick === 'STRAIGHT_AIR', crash = j.outcome === 'CRASH'
              return (
                <li key={j.jump_id}>
                  <button onClick={() => pick(j)} aria-pressed={j === marked} title={[j.feature, j.x == null && x.noPosition].filter(Boolean).join(' · ') || undefined}
                    className={`inline-flex items-center gap-1 rounded-full py-0.5 pl-0.5 pr-2 hover:bg-gray-200 ${j === marked ? 'bg-blue-100 ring-1 ring-inset ring-blue-300' : ''} ${crash ? 'font-medium text-red-700' : air ? 'text-gray-700' : 'font-semibold text-gray-900'}`}>
                    <span className="grid h-5 w-5 place-items-center rounded-full border-2 text-[10px] font-bold"
                      style={{ background: air ? '#fff' : lineColor, borderColor: crash ? CRASH : lineColor, color: INK }}>{j.number}</span>
                    {trickName(j, x)}{(j.uncertain || j.outcome === 'UNKNOWN') ? '?' : ''}{crash && ' ✕'}
                  </button>
                </li>
              )
            })}
          </ol>
          <span className="ml-auto">{run.has_line ? <LineKinds /> : x.noLine}</span>
        </div>
      )}
    </div>
  )
}
