'use client'

import { ListVideo, PanelLeftClose, PanelLeftOpen, UserRound } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { categoryColor, otherColor, SINGLE, useLineColors } from './colors'
import { useEventLines, useEventRuns, useEvents, useOverlay, useRider } from './data'
import { atTime, atVenue, cueAt, eventName, placeColor, placeLabel } from './format'
import { JumpList, type SpotTarget } from './JumpList'
import { amount, MapPane, pickMap } from './MapPane'
import { LineKinds } from './LineKinds'
import { RunPlayer } from './RunPlayer'
import { EventPanel, RiderPanel } from './SelectionPanel'
import type { Drawn } from './SlopeMap'
import { useTexts } from './texts'
import type { Cue, EventInfo, EventRun, Jump, LinePoint, Overlay, OverviewRun, Run, RiderRuns } from './types'
import { CompareJumps, YearBar, yearName } from './YearCompare'

const card = 'rounded-xl border border-gray-200 bg-white shadow-sm'

/** Start values from the address. `at` is the name of the event open in the dashboard. */
export interface LinesParams { rider?: string; at?: string; run?: string; event?: string; runs?: string[]; vs?: string }
interface Versus { event: string; run?: string }
interface Start { vs?: Versus; event: string; selected: string[]; active?: Run; activeId?: string; rider?: string }

/** Move a run of another year onto the face images of this event. */
const transfer = (run: EventRun, points: LinePoint[], from: string[], to: string[], fits: Overlay[]): { run: EventRun; points: LinePoint[] } => {
  const place = (map: string | null, px: number | null, py: number | null) => {
    const fit = fits.find(f => f.from_map === map)
    if (!fit || px == null || py == null) return null
    const [a, b, c, d, e, f] = fit.matrix
    return { map: fit.to_map, x: a * px + b * py + c, y: d * px + e * py + f }
  }
  return {
    run: { ...run, jumps: run.jumps.map(j => {
      const p = place(j.map_view_id, j.x, j.y)
      return { ...j, map_view_id: p?.map ?? null, x: p?.x ?? null, y: p?.y ?? null }
    }) },
    points: points.flatMap(p => {
      const q = place(from[p.map], p.x, p.y)
      return q ? [{ ...p, map: to.indexOf(q.map), x: q.x, y: q.y }] : []
    }),
  }
}

const resolve = (p: LinesParams, events: EventInfo[], rider?: RiderRuns): Start => {
  if (p.event && events.some(e => e.event_code === p.event))
    return { event: p.event, selected: p.runs ?? [], activeId: p.run, rider: p.rider, vs: p.vs ? { event: p.vs.split('~')[0], run: p.vs.split('~')[1] } : undefined }
  const runs = rider?.runs ?? []
  const run = runs.find(r => r.run_id === p.run) ?? runs.find(r => atVenue(r.venue, p.at) && r.reviewed)
    ?? runs.find(r => r.reviewed) ?? runs[0]
  if (run) return { event: run.event_code, selected: [], active: run, activeId: run.run_id, rider: p.rider }
  const event = events.find(e => atVenue(e.venue, p.at) && e.lines) ?? events.find(e => atVenue(e.venue, p.at))
    ?? events.find(e => e.lines) ?? events[0]
  return { event: event.event_code, selected: [] }
}

/** Lines page: choose an event or rider, show any number of lines and watch them. */
export function LinesPage({ params }: { params: LinesParams }) {
  const x = useTexts()
  const events = useEvents()
  const rider = useRider(params.event ? null : params.rider)
  if (events.error || rider.error) return (
    <p className="min-h-screen bg-slate-50 p-10 text-center text-gray-700">{x.loadError}{' '}
      <button className="font-medium text-blue-700 underline" onClick={() => { void events.refetch(); void rider.refetch() }}>{x.retry}</button>
    </p>
  )
  if (!events.data || rider.isLoading) return <p className="min-h-screen bg-slate-50 p-10 text-center text-gray-600">{x.loading} …</p>
  return <Workspace events={events.data} start={resolve(params, events.data, rider.data)} />
}

function Workspace({ events, start }: { events: EventInfo[]; start: Start }) {
  const x = useTexts()
  const [mode, setMode] = useState<'event' | 'rider'>(start.rider ? 'rider' : 'event')
  const [riderId, setRiderId] = useState(start.rider)
  const [event, setEvent] = useState(start.event)
  const [selected, setSelected] = useState(start.selected)
  const [activeId, setActiveId] = useState(start.activeId)
  const [jumpId, setJumpId] = useState<string>()
  const [mapId, setMapId] = useState<string>()
  const [category, setCategory] = useState(start.active?.category ?? '')
  const [trick, setTrick] = useState('')
  const [cue, setCue] = useState<Cue | null>(null)
  const [time, setTime] = useState<{ video: string; ms: number } | null>(null)
  const [split, setSplit] = useState(() => Number(localStorage.getItem('lines-split')) || 50)
  const [panel, setPanel] = useState(true)
  // Comparing years: same rider, same venue. "b" is the other year.
  const [vs, setVs] = useState(start.vs)
  const [side, setSide] = useState<'a' | 'b'>('a')
  const [mapB, setMapB] = useState<string>()
  const [onTop, setOnTop] = useState(true)

  const info = events.find(e => e.event_code === event)!
  const runsQuery = useEventRuns(event)
  const linesQuery = useEventLines(info.reviewed ? event : undefined)
  const runs = useMemo(() => runsQuery.data ?? [], [runsQuery.data])
  const active = runs.find(r => r.run_id === activeId)

  // The order of selection decides the colours, the active run is always included.
  const shown = useMemo(() => {
    const ids = [...selected, ...(activeId && !selected.includes(activeId) ? [activeId] : [])]
    return ids.flatMap(id => runs.find(r => r.run_id === id) ?? [])
  }, [selected, activeId, runs])
  const color = useLineColors(shown)
  const drawn = useMemo<Drawn[]>(
    () => shown.map(run => ({ run, points: linesQuery.data?.lines[run.run_id] ?? [], color: color(run) })),
    [shown, color, linesQuery.data],
  )

  const own = useRider(active?.rider_id)
  const years = (own.data?.runs ?? []).filter(r => r.venue === info.venue && r.reviewed)
  const others = years.filter(r => r.run_id !== activeId)
  const other = vs && (others.find(r => r.run_id === vs.run) ?? others.find(r => r.event_code === vs.event))
  const otherId = other?.run_id
  const runsB = useEventRuns(other?.event_code)
  const linesB = useEventLines(other?.event_code)
  const runB = runsB.data?.find(r => r.run_id === other?.run_id)
  const overlay = useOverlay(event, other?.event_code)

  // Only one of the two runs plays, jump and time refer to it.
  const focus = side === 'b' && runB ? runB : active
  const jump = focus?.jumps.find(j => j.jump_id === jumpId)
  const map = pickMap(linesQuery.data, mapId ?? (side === 'a' ? jump?.map_view_id : undefined), active ? [active] : shown)
  const mapOther = pickMap(linesB.data, mapB ?? (side === 'b' ? jump?.map_view_id : undefined), runB ? [runB] : [])
  const missing = vs && own.data && !other && vs.event !== event ? events.find(e => e.event_code === vs.event)?.season : undefined
  const fits = overlay.data ?? []
  const canOverlay = Boolean(runB && fits.some(f => f.to_map === map?.map_view_id))
  const together = canOverlay && onTop

  const show = useCallback((run: Pick<Run, 'run_id' | 'event_code' | 'host' | 'video_id' | 'entry_ms'>,
    to?: Pick<Jump, 'jump_id' | 'video_id' | 'from_ms'> & { map_view_id?: string | null }, play = true) => {
    if (run.event_code !== event) { setEvent(run.event_code); setSelected([]); setMapId(undefined); setTrick(''); setVs(undefined) }
    else if (to) setMapId(to.map_view_id ?? undefined)
    else {
      const full = runs.find(r => r.run_id === run.run_id)
      setMapId(map && full && amount(linesQuery.data, full, map.map_view_id) ? map.map_view_id : undefined)
    }
    setSide('a'); setActiveId(run.run_id); setJumpId(to?.jump_id); setTime(null)
    setCue(cueAt(run, to, play))
  }, [event, runs, map, linesQuery.data])

  const showOther = (to?: Jump, play = true) => {
    if (!runB) return
    setSide('b'); setJumpId(to?.jump_id); setTime(null)
    if (to) setMapB(to.map_view_id ?? undefined)
    setCue(cueAt(runB, to, play))
  }
  const pick = (run: EventRun, to?: Jump) => {
    // In the overlay the positions are moved, for video and image the original jump counts.
    if (run.run_id === runB?.run_id) showOther(to && runB.jumps.find(j => j.jump_id === to.jump_id))
    else show(run, to)
  }
  const compareWith = (next?: OverviewRun) => {
    setVs(next && { event: next.event_code, run: next.run_id }); setMapB(undefined)
    if (side === 'b' && active) show(active, undefined, false)
  }

  // On first load the run is ready but does not start by itself.
  useEffect(() => {
    if (!cue && active) setCue(cueAt(active, undefined, false))
  }, [active, cue])

  const clear = () => { setSelected([]); setActiveId(undefined); setJumpId(undefined); setCue(null); setTime(null) }
  const select = (ids: string[]) => {
    setVs(undefined)
    if (!ids.length) return clear()
    setSelected(ids)
    if (!activeId || !ids.includes(activeId)) show(runs.find(r => r.run_id === ids[0])!, undefined, false)
  }
  const toggle = (run: EventRun) => {
    setVs(undefined)
    if (!selected.includes(run.run_id)) {
      setSelected([...selected, run.run_id])
      if (!activeId) show(run, undefined, false)
      return
    }
    const left = selected.filter(id => id !== run.run_id)
    setSelected(left)
    if (activeId !== run.run_id) return
    if (left.length) show(runs.find(r => r.run_id === left.at(-1))!, undefined, false)
    else clear()
  }
  const top = (list: EventRun[], n: number) => list.filter(r => r.place && r.place <= n && r.status === 'Finished').map(r => r.run_id)
  const spot = (t: SpotTarget) => show(t, t)

  const onTime = useCallback((video: string, ms: number) => setTime({ video, ms }), [])
  const at = atTime(focus, time)
  const nowMs = at.nowMs, playing = at.playing?.jump_id
  const marked = jumpId ?? playing
  // Highlight the same spot in the other year as well.
  const key = focus?.jumps.find(j => j.jump_id === marked)?.location_key
  const twin = key ? (side === 'a' ? runB : active)?.jumps.find(j => j.location_key === key)?.jump_id : undefined

  const colorA = active ? color(active) : '#338ced'
  const colorB = otherColor(colorA)
  const pointsB = runB ? linesB.data?.lines[runB.run_id] : undefined
  const drawnA = useMemo<Drawn[]>(() => (active ? [{
    run: active, points: linesQuery.data?.lines[active.run_id] ?? [], color: colorA, numbered: true, label: yearName(active, x),
  }] : []), [active, linesQuery.data, colorA, x])
  const drawnB = useMemo<Drawn[]>(() => (runB ? [{ run: runB, points: pointsB ?? [], color: colorB, numbered: true, label: yearName(runB, x) }] : []), [runB, pointsB, colorB, x])
  const drawnBoth = useMemo<Drawn[]>(() => {
    if (!runB || !linesQuery.data || !linesB.data || !overlay.data?.length) return []
    const ids = (maps: { map_view_id: string }[]) => maps.map(m => m.map_view_id)
    return [...drawnA, ...drawnB.map(d => ({ ...d, ...transfer(d.run, d.points, ids(linesB.data.maps), ids(linesQuery.data.maps), overlay.data) }))]
  }, [runB, linesQuery.data, linesB.data, overlay.data, drawnA, drawnB])

  useEffect(() => {
    const q = new URLSearchParams({ event })
    if (selected.length) q.set('runs', selected.join(','))
    if (activeId) q.set('run', activeId)
    if (mode === 'rider' && riderId) q.set('rider', riderId)
    // Without a run in that year the wish stays, so it applies again for the next rider.
    if (vs) q.set('vs', [vs.event, otherId].filter(Boolean).join('~'))
    history.replaceState(null, '', `/lines?${q}`)
    document.title = `${active?.rider ?? eventName(info, x)} · ${x.title}`
  }, [event, selected, activeId, mode, riderId, vs, otherId, active, info, x])

  const resize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    const left = e.currentTarget.previousElementSibling!.getBoundingClientRect().left
    const right = e.currentTarget.nextElementSibling!.getBoundingClientRect().right
    setSplit(Math.min(75, Math.max(25, (e.clientX - left) / (right - left) * 100)))
  }

  const tabButton = (on: boolean) => `flex-1 rounded-md px-3 py-1.5 text-sm font-medium ${on ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-900'}`
  return (
    <div className="flex min-h-screen flex-col bg-gradient-to-br from-slate-50 to-blue-50 text-gray-900 lg:h-screen">
      <header className="flex items-center gap-3 border-b border-gray-200 bg-white px-3 py-2">
        <button onClick={() => setPanel(!panel)} title={panel ? x.hidePanel : x.showPanel} aria-label={panel ? x.hidePanel : x.showPanel}
          className="rounded p-1.5 text-gray-600 hover:bg-gray-100">{panel ? <PanelLeftClose className="h-5 w-5" /> : <PanelLeftOpen className="h-5 w-5" />}</button>
        <h1 className="text-base font-bold text-gray-900">{x.title}</h1>
        <p className="min-w-0 flex-1 truncate text-sm text-gray-600">{eventName(info, x)}{info.face && ` · ${info.face}`}</p>
        <LanguageSwitcher />
      </header>

      <main className="grid min-h-0 flex-1 gap-3 p-3 lg:gap-0 lg:grid-cols-[var(--cols)] lg:grid-rows-[minmax(0,1fr)]"
        style={{ '--cols': `${panel ? '19rem ' : ''}minmax(0,${split}fr) 12px minmax(0,${100 - split}fr)` } as React.CSSProperties}>
        {panel && (
          <aside className={`${card} flex min-h-0 flex-col lg:mr-3`}>
            <div className="m-2 flex rounded-lg bg-gray-100 p-1">
              <button className={tabButton(mode === 'event')} aria-pressed={mode === 'event'} onClick={() => {
                if (mode === 'rider' && active) setCategory(active.category)
                setMode('event')
              }}>{x.byEvent}</button>
              <button className={tabButton(mode === 'rider')} aria-pressed={mode === 'rider'} onClick={() => { setRiderId(active?.rider_id ?? riderId); setMode('rider') }}>{x.byRider}</button>
            </div>
            {mode === 'event' ? (
              <EventPanel events={events} event={event} runs={runs} loading={runsQuery.isLoading} error={Boolean(runsQuery.error)}
                selected={selected} activeId={activeId} color={color} category={category} trick={trick}
                onEvent={code => { setEvent(code); setVs(undefined); clear(); setMapId(undefined); setTrick(''); setCategory('') }}
                onCategory={setCategory} onTrick={setTrick} onSelect={select} onToggle={toggle} onShow={show} top={top} />
            ) : (
              <RiderPanel riderId={riderId} activeId={activeId} onRider={setRiderId} onShow={show}
                onCompare={active ? () => { setVs(undefined); setSelected([...new Set([active.run_id, ...top(runs.filter(r => r.category === active.category && r.round === active.round), 5)])]) } : undefined} />
            )}
          </aside>
        )}

        <section className={`${card} flex min-h-0 min-w-0 flex-col overflow-hidden`}>
          {active && (others.length > 0 || missing) && (
            <YearBar run={active} years={years} other={other} canOverlay={canOverlay} overlay={onTop} onOther={compareWith} onOverlay={setOnTop} missing={missing} />
          )}
          <div className="@container flex min-h-0 flex-1 flex-col">
            <div className="flex min-h-0 flex-1 flex-col @3xl:flex-row">
              <MapPane lines={linesQuery.data} map={map} active={active} trick={trick || undefined} onMap={setMapId} onRun={pick} onJump={pick}
                message={!info.reviewed ? x.videoOnlyEvent : linesQuery.isLoading || runsQuery.isLoading ? `${x.loading} …` : Boolean(linesQuery.error) && x.loadError}
                drawn={together ? drawnBoth : other ? drawnA : drawn} activeId={together ? focus?.run_id : activeId}
                jumpId={side === 'a' || together ? marked : twin} also={together && twin ? [twin] : undefined} nowMs={side === 'a' ? nowMs : null}
                heading={other && !together && active ? <PaneTitle run={active} color={colorA} on={side === 'a'} onClick={() => show(active)} /> : undefined} />
              {other && !together && (
                <div className="flex min-h-0 min-w-0 flex-1 flex-col border-t-4 border-gray-200 @3xl:border-l-4 @3xl:border-t-0">
                  <MapPane lines={linesB.data} map={mapOther} active={runB} activeId={runB?.run_id} drawn={drawnB} onMap={setMapB} onRun={pick} onJump={pick}
                    message={linesB.isLoading || runsB.isLoading ? `${x.loading} …` : Boolean(linesB.error ?? runsB.error) && x.loadError}
                    jumpId={side === 'b' ? marked : twin} nowMs={side === 'b' ? nowMs : null}
                    heading={<PaneTitle run={other} color={colorB} on={side === 'b'} onClick={() => showOther()} />} />
                </div>
              )}
            </div>
          </div>
          <Legend shown={other ? [] : shown} color={color} activeId={activeId} onShow={show} hasLines={Boolean(info.lines)}
            pair={other && active ? [{ run: active, color: colorA }, { run: other, color: colorB }] : undefined} />
        </section>

        <div role="separator" aria-orientation="vertical" aria-label={x.resize} title={x.resize} aria-valuenow={Math.round(split)} tabIndex={0}
          className="group hidden cursor-col-resize touch-none place-items-center lg:grid"
          onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={resize}
          onPointerUp={() => localStorage.setItem('lines-split', String(Math.round(split)))}
          onDoubleClick={() => { setSplit(50); localStorage.setItem('lines-split', '50') }}
          onKeyDown={e => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
            e.stopPropagation()
            setSplit(s => Math.min(75, Math.max(25, s + (e.key === 'ArrowLeft' ? -3 : 3))))
          }}>
          <span className="h-16 w-1 rounded-full bg-gray-300 group-hover:bg-blue-500" />
        </div>

        <section className={`${card} flex min-h-0 min-w-0 flex-col overflow-hidden`}>
          {focus && active && (
            <div className="flex items-center gap-2 border-b border-gray-200 px-3 py-2">
              <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: side === 'b' ? colorB : colorA }} />
              <span className={`shrink-0 rounded-full border px-1.5 py-0.5 text-xs font-medium ${placeColor(focus)}`}>{placeLabel(focus, x) ?? '–'}</span>
              <h2 className="min-w-0 truncate text-sm font-semibold text-gray-900">{active.rider}</h2>
              {other && <span className="shrink-0 rounded bg-gray-800 px-1.5 py-0.5 text-xs font-semibold text-white">{yearName(focus, x)}</span>}
              <span className="min-w-0 shrink-[20] truncate text-xs text-gray-600">{[focus.nation, focus.category, !other && focus.round > 1 && x.second(focus.round)].filter(Boolean).join(' · ')}</span>
              {(mode !== 'rider' || riderId !== active.rider_id) && (
                <button onClick={() => { setRiderId(active.rider_id); setMode('rider'); setPanel(true) }}
                  className="ml-auto inline-flex shrink-0 items-center gap-1 rounded px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50">
                  <UserRound className="h-3.5 w-3.5" />{x.allRunsOf}
                </button>
              )}
            </div>
          )}
          <RunPlayer cue={cue} run={focus} color={side === 'b' ? colorB : colorA} jumpId={jumpId} onTime={onTime}
            title={focus ? `${focus.rider} ${focus.season} ${focus.venue}` : x.title} onJump={j => focus && pick(focus, j)} />
          {focus && active && (focus.reviewed ? (
            <div className="min-h-0 flex-1 overflow-y-auto">
              {runB && <CompareJumps a={{ run: active, color: colorA }} b={{ run: runB, color: colorB }} jumpIds={[marked, twin]} onJump={(s, j) => pick(s === 'a' ? active : runB, j)} />}
              <h3 className="flex items-center gap-2 px-3 pb-1 pt-3 text-sm font-semibold text-gray-900"><ListVideo className="h-4 w-4 text-blue-600" />{x.jumps}{runB && ` ${yearName(focus, x)}`} ({focus.jumps.length})</h3>
              <JumpList key={focus.run_id} run={focus} color={side === 'b' ? colorB : colorA} openId={jumpId} playingId={playing} onPick={j => pick(focus, j)}
                scroll={!runB} onReplay={r => setCue({ host: focus.host, videoId: r.video_id, ms: r.from_ms, play: true })} onSpot={spot}
                onSelectRuns={side === 'b' ? undefined : ids => { setVs(undefined); setSelected([...new Set([active.run_id, ...ids])]) }} />
            </div>
          ) : <p className="p-3 text-sm text-gray-600">{x.notReviewed}</p>)}
        </section>
      </main>
    </div>
  )
}

/** Title of a map when comparing years, a click plays this run. */
function PaneTitle({ run, color, on, onClick }: { run: Run; color: string; on: boolean; onClick: () => void }) {
  const x = useTexts()
  return (
    <button onClick={onClick} aria-pressed={on} className={`mr-1 shrink-0 rounded px-1.5 py-1 text-xs text-gray-900 hover:bg-gray-100 ${on ? 'font-semibold' : 'font-medium'}`}>
      <Dot color={color}>{[yearName(run, x), run.face, placeLabel(run, x)].filter(Boolean).join(' · ')}</Dot>
    </button>
  )
}

function Legend({ shown, color, activeId, onShow, hasLines, pair }: {
  pair?: { run: Run; color: string }[]
  shown: EventRun[]; color: (run: Run) => string; activeId?: string; onShow: (run: EventRun) => void; hasLines: boolean
}) {
  const x = useTexts()
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-gray-200 px-3 py-2 text-xs text-gray-600">
      {pair ? pair.map(p => <Dot key={p.run.run_id} color={p.color}><span className="font-medium text-gray-800">{yearName(p.run, x)}</span></Dot>)
        : !shown.length ? <span>{x.pickLines}</span>
        : shown.length > SINGLE ? <>
          <span className="font-medium text-gray-800">{x.lines(shown.length)}</span>
          {[...new Set(shown.map(r => r.category))].map(c => <Dot key={c} color={categoryColor(c)}>{c}</Dot>)}
        </> : shown.map(r => (
          <button key={r.run_id} onClick={() => onShow(r)} className={`rounded px-1 py-0.5 hover:bg-gray-100 ${r.run_id === activeId ? 'font-semibold text-gray-900' : 'text-gray-800'}`}>
            <Dot color={color(r)}>{[placeLabel(r, x), r.rider].filter(Boolean).join(' ')}</Dot>
          </button>
        ))}
      {(pair || shown.length > 0) && (hasLines ? (
        <span className="ml-auto"><LineKinds /></span>
      ) : <span className="ml-auto">{x.noLine}</span>)}
    </div>
  )
}

const Dot = ({ color, children }: { color: string; children: React.ReactNode }) =>
  <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} />{children}</span>
