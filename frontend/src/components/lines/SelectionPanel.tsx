import { Check, Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useRider, useRiders } from './data'
import { eventName, highlights, inventory, mergeSequences, plain, placeColor, placeLabel, trickName } from './format'
import { useTexts } from './texts'
import type { EventInfo, EventRun, Run, Trick } from './types'

const field = 'w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-800'
const chip = (on: boolean) => `rounded-full border px-2.5 py-1 text-xs font-medium ${on ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'}`

const Tricks = ({ tricks, airs, mark }: { tricks: Trick[]; airs: number; mark?: string }) => {
  const x = useTexts()
  if (!tricks.length) return <>{airs ? x.airsOnly(airs) : x.noJumps}</>
  return <>{tricks.map((t, i) => {
    const name = trickName(t, x)
    return <span key={t.number} className={t.outcome === 'CRASH' ? 'font-medium text-red-700' : mark === name ? 'font-semibold text-blue-800' : ''}>
      {i > 0 && ', '}{name}{t.outcome === 'CRASH' && ' ✕'}
    </span>
  })}</>
}

const SearchField = ({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) => (
  <label className="relative block">
    <Search className="absolute left-2.5 top-2 h-4 w-4 text-gray-400" />
    <input value={value} onChange={e => onChange(e.target.value)} placeholder={label} aria-label={label} className={`${field} pl-8`} />
  </label>
)

interface EventProps {
  events: EventInfo[]
  event: string
  runs: EventRun[]
  loading: boolean
  error: boolean
  selected: string[]
  activeId?: string
  color: (run: Run) => string
  category: string
  trick: string
  onEvent: (code: string) => void
  onCategory: (category: string) => void
  onTrick: (trick: string) => void
  onSelect: (ids: string[]) => void
  onToggle: (run: EventRun) => void
  onShow: (run: EventRun) => void
  top: (list: EventRun[], n: number) => string[]
}

/** Choose an event, filter it and show lines one by one or together. */
export function EventPanel(p: EventProps) {
  const x = useTexts()
  const [name, setName] = useState('')
  const current = useRef<HTMLLIElement>(null)
  useEffect(() => { void current.current?.scrollIntoView({ block: 'nearest' }) }, [p.activeId])
  const categories = [...new Set(p.runs.map(r => r.category))]
  const tricks = useMemo(() => [...new Set(p.runs.flatMap(r => r.jumps.map(j => trickName(j, x))))].sort(), [p.runs, x])
  const list = p.runs.filter(r => (!p.category || r.category === p.category)
    && (!p.trick || r.jumps.some(j => trickName(j, x) === p.trick)) && plain(r.rider).includes(plain(name)))
  const on = new Set(p.selected)
  const same = (ids: string[]) => ids.length > 0 && ids.length === on.size && ids.every(id => on.has(id))
  const groups: [string, EventInfo[]][] = [
    [x.withLines, p.events.filter(e => e.lines)], [x.withJumps, p.events.filter(e => !e.lines && e.reviewed)],
    [x.withVideo, p.events.filter(e => !e.reviewed)],
  ]
  const quick: [string, string[]][] = [
    ...[3, 5, 10].map((n): [string, string[]] => [`Top ${n}`, p.top(list, n)]), [x.all, list.map(r => r.run_id)],
  ]
  return <>
    <div className="space-y-2 border-b border-gray-200 px-3 pb-3">
      <select className={`${field} font-medium`} value={p.event} onChange={e => p.onEvent(e.target.value)} aria-label={x.byEvent}>
        {groups.filter(g => g[1].length).map(([label, events]) => (
          <optgroup key={label} label={label}>{events.map(e => <option key={e.event_code} value={e.event_code}>{eventName(e, x)}</option>)}</optgroup>
        ))}
      </select>
      <div className="flex flex-wrap gap-1" role="group" aria-label={x.category}>
        <button className={chip(!p.category)} aria-pressed={!p.category} onClick={() => p.onCategory('')}>{x.all}</button>
        {categories.map(c => <button key={c} className={chip(c === p.category)} aria-pressed={c === p.category} onClick={() => p.onCategory(c)}>{c.replace('Snowboard', 'SB')}</button>)}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <SearchField value={name} onChange={setName} label={x.name} />
        <select className={field} value={p.trick} onChange={e => p.onTrick(e.target.value)} aria-label={x.trick}>
          <option value="">{x.allTricks}</option>{tricks.map(t => <option key={t}>{t}</option>)}
        </select>
      </div>
      <div>
        <div className="mb-1 text-xs font-medium text-gray-600">{x.showLines}</div>
        <div className="flex flex-wrap gap-1">
          {quick.map(([label, ids]) => <button key={label} className={chip(same(ids))} aria-pressed={same(ids)} disabled={!ids.length} onClick={() => p.onSelect(ids)}>{label}</button>)}
          <button className={chip(false)} onClick={() => p.onSelect([])}>{x.none}</button>
        </div>
      </div>
    </div>
    <ul className="max-h-80 min-h-0 flex-1 overflow-y-auto lg:max-h-none">
      {list.map((r, i) => {
        const active = r.run_id === p.activeId, checked = on.has(r.run_id)
        const head = [r.category, r.round > 1 && x.second(r.round)].filter(Boolean).join(' · ')
        const before = list[i - 1]
        return (
          <li key={r.run_id} ref={active ? current : undefined}>
            {(!before || before.category !== r.category || before.round !== r.round) && !p.category && (
              <div className="bg-gray-50 px-3 py-1 text-xs font-semibold text-gray-600">{head}</div>
            )}
            <div className={`flex items-stretch ${active ? 'bg-blue-50 shadow-[inset_3px_0_0_#2563eb]' : 'hover:bg-gray-50'}`}>
              <button role="checkbox" aria-checked={checked} aria-label={`${x.line} ${r.rider}`} title={x.toggleLine} onClick={() => p.onToggle(r)} className="grid w-10 shrink-0 place-items-center">
                <span className={`grid h-4.5 w-4.5 place-items-center rounded border-2 ${checked ? '' : 'border-gray-400 bg-white'}`}
                  style={checked ? { background: p.color(r), borderColor: p.color(r) } : active ? { borderColor: p.color(r) } : undefined}>{checked && <Check className="h-3 w-3 text-gray-900" strokeWidth={4} />}</span>
              </button>
              <button onClick={() => p.onShow(r)} aria-current={active || undefined} className="min-w-0 flex-1 py-1.5 pr-3 text-left">
                <span className="flex items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate font-medium text-gray-900">{r.rider}</span>
                  <span className={`shrink-0 rounded-full border px-1.5 text-xs font-medium ${placeColor(r)}`}>{placeLabel(r, x) ?? '–'}</span>
                </span>
                <span className="block truncate text-xs text-gray-600">{r.reviewed ? <Tricks tricks={highlights(r.jumps)} airs={r.jumps.length} mark={p.trick} /> : x.notReviewed}</span>
              </button>
            </div>
          </li>
        )
      })}
      {!list.length && <li className="p-4 text-sm text-gray-600">{p.loading ? `${x.loading} …` : p.error ? x.loadError : x.noMatch}</li>}
    </ul>
  </>
}

/** Find a rider and go through their runs. */
export function RiderPanel({ riderId, activeId, onRider, onShow, onCompare }: {
  riderId?: string; activeId?: string; onRider: (id: string) => void; onShow: (run: Run) => void; onCompare?: () => void
}) {
  const x = useTexts()
  const [name, setName] = useState('')
  const all = useRiders()
  const rider = useRider(riderId)
  const query = plain(name.trim())
  const hits = query ? (all.data ?? []).filter(r => query.split(/\s+/).every(part => plain(r.name).includes(part)))
    .sort((a, b) => b.reviewed - a.reviewed || b.runs - a.runs).slice(0, 50) : []
  const tricks = rider.data ? inventory(rider.data.runs.flatMap(r => mergeSequences(r.tricks)), x) : []
  return <>
    <div className="border-b border-gray-200 px-3 pb-3"><SearchField value={name} onChange={setName} label={x.searchRider} /></div>
    <div className="max-h-80 min-h-0 flex-1 overflow-y-auto lg:max-h-none">
      {query ? (
        <ul>
          {hits.map(r => (
            <li key={r.rider_id}><button onClick={() => { onRider(r.rider_id); setName('') }} className="flex w-full items-baseline gap-2 px-3 py-2 text-left text-sm hover:bg-gray-50">
              <span className="min-w-0 flex-1 truncate font-medium text-gray-900">{r.name}</span>
              <span className="text-xs text-gray-600">{[r.nation, x.runs(r.runs)].filter(Boolean).join(' · ')}</span>
            </button></li>
          ))}
          {!hits.length && <li className="p-4 text-sm text-gray-600">{all.isLoading ? `${x.loading} …` : x.noRider}</li>}
        </ul>
      ) : !riderId ? <p className="p-4 text-sm text-gray-600">{x.searchRiderHint}</p>
        : rider.isLoading ? <p className="p-4 text-sm text-gray-600">{x.loading} …</p>
        : !rider.data?.runs.length ? <p className="p-4 text-sm text-gray-600">{x.noRuns}</p> : <>
          <div className="border-b border-gray-100 px-3 py-2">
            <div className="font-semibold text-gray-900">{rider.data.name}</div>
            <div className="text-xs text-gray-600">{[rider.data.nation, x.runs(rider.data.runs.length)].filter(Boolean).join(' · ')}</div>
            <div className="mt-1 flex flex-wrap gap-x-3 text-xs">
              {tricks.map(t => <span key={t.name} className="whitespace-nowrap"><b className="font-semibold text-gray-900">{t.count}× {t.name}</b>{t.crashes > 0 && <span className="text-red-700"> ({x.crashes(t.crashes)})</span>}</span>)}
            </div>
          </div>
          <ul className="divide-y divide-gray-100">
            {rider.data.runs.map(r => {
              const active = r.run_id === activeId
              const own = mergeSequences([...r.tricks, ...r.air_crashes].sort((a, b) => a.number - b.number))
              return (
                <li key={r.run_id} className={active ? 'bg-blue-50 shadow-[inset_3px_0_0_#2563eb]' : ''}>
                  <button onClick={() => onShow(r)} aria-current={active || undefined} className="w-full px-3 py-2 text-left hover:bg-black/[0.03]">
                    <span className="flex items-center gap-2 text-sm">
                      <span className="font-semibold text-gray-900">{r.season}</span>
                      <span className="min-w-0 flex-1 truncate text-gray-800">{r.venue}{r.round > 1 && ` · ${x.second(r.round)}`}</span>
                      <span className={`shrink-0 rounded-full border px-1.5 text-xs font-medium ${placeColor(r)}`}>{placeLabel(r, x) ?? '–'}</span>
                    </span>
                    <span className="block text-xs text-gray-600">{r.reviewed ? <Tricks tricks={own} airs={r.airs} /> : x.notReviewed}</span>
                  </button>
                  {active && onCompare && r.has_line ? <button onClick={onCompare} className="mb-2 ml-3 text-xs font-medium text-blue-700 hover:underline">{x.compareTop}</button> : null}
                </li>
              )
            })}
          </ul>
        </>}
    </div>
  </>
}
