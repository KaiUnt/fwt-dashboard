import { ArrowUpRight, ChevronRight, Play, Route } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { isUnavailable, useRider } from './data'
import { atVenue, clock, cueAt, inventory, mergeSequences, placeColor, placeLabel } from './format'
import { RunPanel } from './RunPanel'
import { linesTarget, linesUrl, videoTarget } from './tabs'
import { useTexts } from './texts'
import { TrickChip } from './TrickChip'
import type { Cue, OverviewRun, Trick } from './types'

const ROWS = 4
const HERE = 2

interface Props {
  athleteId: string
  /** Name of the current event, runs at the same venue come first. */
  event: string
}

/** Expanded run. Only ever one, so that videos do not play at the same time. */
interface Open { runId: string; number?: number; cue: Cue }
type OnOpen = (run: OverviewRun, trick?: Trick) => void

/** Compact overview for the dashboard. Everything else lives on the lines page. */
export function RunsOverview(props: Props) {
  // Switching the rider collapses everything again.
  return <Overview key={props.athleteId} {...props} />
}

function Overview({ athleteId, event }: Props) {
  const x = useTexts()
  const [open, setOpen] = useState<Open | null>(null)
  const { data, error, fetchStatus, refetch } = useRider(athleteId)

  // Nothing to show without the archive package or while offline.
  if (isUnavailable(error) || (!data && fetchStatus === 'paused')) return null
  if (!data && !error) return <Frame><div className="h-24 animate-pulse rounded bg-gray-100" aria-label={x.loading} /></Frame>
  if (!data) return (
    <Frame>
      <p className="text-sm text-gray-600">{x.loadError}{' '}
        <button onClick={() => void refetch()} className="font-medium text-blue-700 underline">{x.retry}</button>
      </p>
    </Frame>
  )
  const action = (
    <a href={linesUrl({ rider: data.runs.length ? athleteId : undefined, at: event })} {...linesTarget}
      className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700">
      {x.allRuns}<ArrowUpRight className="h-3.5 w-3.5" />
    </a>
  )
  if (!data.runs.length) return (
    <Frame action={action}>
      <p className="text-sm text-gray-600"><span className="font-medium text-gray-800">{x.noRuns}.</span> {x.noRunsHint}</p>
    </Frame>
  )

  const here = data.runs.filter(r => atVenue(r.venue, event)).slice(0, HERE)
  const recent = data.runs.filter(r => !here.includes(r)).slice(0, ROWS - here.length)
  const tricks = inventory(data.runs.flatMap(r => mergeSequences(r.tricks)), x)
  const seasons = data.runs.map(r => r.season)
  const first = Math.min(...seasons), last = Math.max(...seasons)
  const rows = { athleteId, event, open, onClose: () => setOpen(null), onOpen: ((run, trick) => setOpen({ runId: run.run_id, number: trick?.number, cue: cueAt(run, trick) })) as OnOpen }

  return (
    <Frame info={`${x.runs(data.runs.length)} · ${first === last ? last : `${first}–${last}`}`} action={action}>
      {tricks.length > 0 && (
        <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {tricks.slice(0, 6).map(t => (
            <li key={t.name} className="whitespace-nowrap">
              <span className="font-semibold text-gray-900">{t.count}× {t.name}</span>
              {t.crashes > 0 && <span className="ml-1 text-red-700">({x.crashes(t.crashes)})</span>}
            </li>
          ))}
        </ul>
      )}
      <Group title={x.here} runs={here} {...rows} />
      <Group title={here.length ? x.recent : undefined} runs={recent} {...rows} />
    </Frame>
  )
}

function Frame({ children, info, action }: { children: React.ReactNode; info?: string; action?: React.ReactNode }) {
  const x = useTexts()
  return (
    <section className="rounded-lg border border-blue-100 bg-white p-4 text-gray-900 shadow-sm">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Route className="h-4 w-4 text-blue-600" />
          <h4 className="text-sm font-medium text-gray-700">{x.title}</h4>
          {info && <span className="rounded-full bg-blue-100 px-2 py-1 text-xs text-blue-800">{info}</span>}
        </div>
        {action}
      </header>
      {children}
    </section>
  )
}

interface Rows { athleteId: string; event: string; open: Open | null; onOpen: OnOpen; onClose: () => void }

function Group({ title, runs, ...rows }: Rows & { title?: string; runs: OverviewRun[] }) {
  if (!runs.length) return null
  return (
    <div className="mt-2">
      {title && <div className="mb-1 text-xs font-medium text-gray-500">{title}</div>}
      <ul className="divide-y divide-gray-100 border-t border-gray-100">
        {runs.map(run => <Row key={run.run_id} run={run} {...rows} />)}
      </ul>
    </div>
  )
}

function Row({ run, athleteId, event, open, onOpen, onClose }: Rows & { run: OverviewRun }) {
  const x = useTexts()
  const row = useRef<HTMLLIElement>(null)
  const top = useRef<number | null>(null)
  const mine = open?.runId === run.run_id ? open : null
  const shown = Boolean(mine)
  const place = placeLabel(run, x)
  const tricks = mergeSequences([...run.tricks, ...run.air_crashes].sort((a, b) => a.number - b.number))
  const airs = run.airs - run.air_crashes.length
  const show = (trick?: Trick) => { top.current = row.current!.getBoundingClientRect().top; onOpen(run, trick) }

  // If another row above collapses, this one stays under the mouse. Then bring the whole video into view.
  useLayoutEffect(() => {
    if (!shown || !row.current || top.current == null) return
    window.scrollBy(0, row.current.getBoundingClientRect().top - top.current)
    top.current = null
    row.current.scrollIntoView({ block: 'nearest' })
  }, [shown])

  return (
    <li ref={row} className="scroll-mb-24 scroll-mt-20 py-1">
      <div className="grid cursor-pointer grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 rounded py-1 hover:bg-gray-50 sm:grid-cols-[14rem_1fr_auto]"
        onClick={e => { if (!(e.target as HTMLElement).closest('a, button')) { if (shown) onClose(); else show() } }}>
        <button onClick={() => (shown ? onClose() : show())} aria-expanded={shown} title={shown ? x.closeRun : x.openRun}
          className="flex min-w-0 items-center gap-2 text-left text-sm">
          <ChevronRight className={`h-4 w-4 shrink-0 text-gray-500 transition-transform ${shown ? 'rotate-90' : ''}`} />
          <span className={`min-w-10 shrink-0 rounded-full border px-1.5 py-0.5 text-center text-xs font-medium ${placeColor(run)}`}>{place ?? '–'}</span>
          <span className="truncate" title={[run.event_title, run.face].filter(Boolean).join(' · ')}>
            <span className="font-medium text-gray-900">{run.season}</span>{' '}
            <span className="text-gray-700">{run.venue}</span>
            {run.round > 1 && <span className="text-gray-500"> · {x.second(run.round)}</span>}
          </span>
        </button>
        <div className="order-last col-span-2 flex flex-wrap items-center gap-1 sm:order-none sm:col-span-1">
          {tricks.map(t => <TrickChip key={t.number} trick={t} on={mine?.number === t.number} onPick={() => show(t)} />)}
          <span className="text-xs text-gray-500">
            {!run.reviewed ? x.notReviewed
              : tricks.length ? (airs > 0 && x.airs(airs))
              : airs ? x.airsOnly(airs) : x.noJumps}
          </span>
        </div>
        <div className="flex items-center gap-1">
          {run.has_line ? (
            <a href={linesUrl({ rider: athleteId, at: event, run: run.run_id })} {...linesTarget} title={x.openLine} aria-label={x.openLine}
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50">
              <Route className="h-3.5 w-3.5" /><span className="hidden sm:inline">{x.line}</span>
            </a>
          ) : null}
          <a href={run.url} {...videoTarget} title={x.watch.replace('{host}', run.host)}
            className="inline-flex items-center gap-1 rounded bg-gray-100 px-2 py-1 text-xs font-medium tabular-nums text-gray-800 hover:bg-gray-200">
            <Play className="h-3.5 w-3.5 text-red-600" /><span className="hidden sm:inline">{run.host}</span> {clock(run.entry_ms)}
          </a>
        </div>
      </div>
      {mine && <div className="pb-2 pt-1"><RunPanel run={run} cue={mine.cue} number={mine.number} onPick={trick => onOpen(run, trick)}
        onReady={() => row.current?.scrollIntoView({ block: 'nearest' })} /></div>}
    </li>
  )
}
