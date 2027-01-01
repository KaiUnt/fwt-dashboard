import type { ReactNode } from 'react'
import { SlopeMap, type Drawn } from './SlopeMap'
import { useTexts } from './texts'
import type { EventLines, EventRun, Jump, MapView } from './types'

/** How much of a run is visible on a face image. Jumps count more than line points. */
export const amount = (lines: EventLines | undefined, run: EventRun, id: string) => {
  const index = lines?.maps.findIndex(m => m.map_view_id === id) ?? -1
  return run.jumps.filter(j => j.map_view_id === id && j.x != null).length * 1000
    + (lines?.lines[run.run_id] ?? []).filter(p => p.map === index).length
}

/** The wanted image or the main image showing most of the runs. */
export const pickMap = (lines: EventLines | undefined, wanted: string | null | undefined, runs: EventRun[]): MapView | undefined => {
  const maps = lines?.maps ?? []
  return maps.find(m => m.map_view_id === wanted) ?? maps
    .map(m => ({ m, n: runs.reduce((sum, r) => sum + amount(lines, r, m.map_view_id), 0) }))
    .sort((a, b) => Number(b.n > 0) - Number(a.n > 0) || b.m.main - a.m.main || b.n - a.n)[0]?.m
}

interface Props {
  lines?: EventLines
  /** Message instead of the map, for example while loading. */
  message?: string | false
  map?: MapView
  drawn: Drawn[]
  active?: EventRun
  activeId?: string
  jumpId?: string
  also?: string[]
  trick?: string
  nowMs?: number | null
  heading?: ReactNode
  /** In the quick view: fills the space next to the video and leaves the mouse wheel to the page. */
  embedded?: boolean
  onMap: (id: string) => void
  onRun: (run: EventRun) => void
  onJump: (run: EventRun, jump: Jump) => void
}

/** Face image with a choice of views. */
export function MapPane({ lines, message, map, drawn, active, activeId, heading, embedded, onMap, ...rest }: Props) {
  const x = useTexts()
  const shown = drawn.map(d => d.run)
  // Offer detail images only for the active run, otherwise there are up to 50 per event.
  const tabs = (lines?.maps ?? []).filter(m => m === map || (m.main
    ? !shown.length || shown.some(r => amount(lines, r, m.map_view_id)) : active && amount(lines, active, m.map_view_id)))
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {(heading || tabs.length > 1) && (
        <div className="flex items-center gap-1 overflow-x-auto border-b border-gray-200 px-2 py-1.5" role="group" aria-label={x.images}>
          {heading}
          {tabs.length > 1 && tabs.map(m => (
            <button key={m.map_view_id} onClick={() => onMap(m.map_view_id)} aria-pressed={m === map}
              className={`shrink-0 rounded px-2 py-1 text-xs font-medium ${m === map ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
              {m.main ? <>{m.title}{shown.length > 1 && <span className="ml-1 opacity-70">{shown.filter(r => amount(lines, r, m.map_view_id)).length}</span>}</>
                : `${x.detail} ${active?.jumps.filter(j => j.map_view_id === m.map_view_id).map(j => j.number).join(', ')}`}
            </button>
          ))}
        </div>
      )}
      <div className={embedded ? 'min-h-0 flex-1' : 'h-[24rem] min-h-0 lg:h-auto lg:flex-1'}>
        {message || !map || !lines
          ? <div className="grid h-full place-items-center bg-gray-50 p-6 text-center text-sm text-gray-600">{message || x.noMap}</div>
          : <SlopeMap maps={lines.maps} map={map} drawn={drawn} activeId={activeId} embedded={embedded} {...rest} />}
      </div>
    </div>
  )
}
