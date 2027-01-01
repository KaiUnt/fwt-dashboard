import { Maximize, Minus, Plus, Route } from 'lucide-react'
import { memo, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { CRASH, INK, SINGLE } from './colors'
import { useImage } from './data'
import { highlights, placeLabel, trickName } from './format'
import { useTexts } from './texts'
import type { EventRun, Jump, LinePoint, MapView, Segment } from './types'

interface Box { x: number; y: number; w: number; h: number }
export interface Drawn {
  run: EventRun
  points: LinePoint[]
  color: string
  /** Show jump numbers even if the run is not active. */
  numbered?: boolean
  label?: string
}
interface Props {
  maps: MapView[]
  map: MapView
  /** Runs to draw. The active one is on top and carries its jump numbers. */
  drawn: Drawn[]
  activeId?: string
  jumpId?: string
  /** More highlighted jumps, when comparing years the same spot in the other year. */
  also?: string[]
  /** Trick filter for the markers, otherwise all tricks are marked. */
  trick?: string
  nowMs?: number | null
  /** Part of a longer page: wheel and swipe scroll it, zoom only with Ctrl or the buttons. */
  embedded?: boolean
  onRun: (run: EventRun) => void
  onJump: (run: EventRun, jump: Jump) => void
}

const MAX_ZOOM = 12
const clamp = (v: number, low: number, high: number) => Math.min(Math.max(v, low), high)
const path = (points: LinePoint[]) => points.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join('')

/** Connections on one face image. Switching to another main image splits the line. */
const connections = (points: LinePoint[], map: number, maps: MapView[]) => {
  const out: { kind: Segment; points: LinePoint[] }[] = []
  if (!maps[map].main) return out
  let last: LinePoint | null = null
  for (const p of points) {
    if (!maps[p.map].main) continue
    if (p.map !== map) { last = null; continue }
    if (last) {
      const open = out.at(-1)
      if (open && open.kind === p.segment && open.points.at(-1) === last) open.points.push(p)
      else out.push({ kind: p.segment, points: [last, p] })
    }
    last = p
  }
  return out
}

/** Position at the video time, only where the path is tracked or estimated. */
const positionAt = (points: LinePoint[], map: number, ms?: number | null) => {
  if (ms == null) return null
  const next = points.findIndex(p => p.ms >= ms)
  if (next < 1) return null
  const a = points[next - 1], b = points[next]
  if (a.map !== map || b.map !== map || b.segment === 'gap') return null
  const t = b.ms === a.ms ? 0 : (ms - a.ms) / (b.ms - a.ms)
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
}

export function SlopeMap({ maps, map, drawn, activeId, jumpId, also = [], trick, nowMs, embedded, onRun, onJump }: Props) {
  const x = useTexts()
  const image = useImage(map.image)
  const frame = useRef<HTMLDivElement>(null)
  const drag = useRef<{ px: number; py: number; box: Box; moved: boolean } | null>(null)
  const [size, setSize] = useState({ w: 800, h: 600 })
  const [box, setBox] = useState<Box | null>(null)
  const [hover, setHover] = useState<{ id: string; x: number; y: number; text: string } | null>(null)
  const index = maps.indexOf(map)
  const many = drawn.length > SINGLE

  useEffect(() => {
    if (!frame.current) return
    const watch = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect
      if (width && height) setSize({ w: width, h: height })
    })
    watch.observe(frame.current)
    return () => watch.disconnect()
  }, [])

  const layers = useMemo(() => drawn.map(d => ({
    ...d,
    strokes: connections(d.points, index, maps).map(s => ({ ...s, d: path(s.points) })),
    marks: d.run.jumps.filter(j => j.map_view_id === map.map_view_id && j.x != null && j.y != null),
  })).sort((a, b) => Number(a.run.run_id === activeId) - Number(b.run.run_id === activeId)), [drawn, index, maps, map, activeId])
  const active = layers.find(l => l.run.run_id === activeId)

  const ratio = size.w / size.h
  /** Fit the section to the aspect ratio and keep it inside the image. */
  const frameBox = (cx: number, cy: number, w: number, h: number): Box => {
    const fullW = Math.max(map.width, map.height * ratio)
    const width = clamp(Math.max(w, h * ratio), fullW / MAX_ZOOM, fullW)
    const height = width / ratio
    const fit = (c: number, span: number, total: number) =>
      span >= total ? (total - span) / 2 : clamp(c - span / 2, 0, total - span)
    return { x: fit(cx, width, map.width), y: fit(cy, height, map.height), w: width, h: height }
  }
  const whole = () => frameBox(map.width / 2, map.height / 2, map.width, map.height)
  const fitted = () => {
    const all = layers.flatMap(l => [...l.strokes.flatMap(s => s.points), ...l.marks.map(m => ({ x: m.x!, y: m.y! }))])
    if (!all.length) return whole()
    let x1 = Infinity, x2 = -Infinity, y1 = Infinity, y2 = -Infinity
    for (const p of all) { x1 = Math.min(x1, p.x); x2 = Math.max(x2, p.x); y1 = Math.min(y1, p.y); y2 = Math.max(y2, p.y) }
    return frameBox((x1 + x2) / 2, (y1 + y2) / 2,
      Math.max((x2 - x1) * 1.15, map.width * 0.3), Math.max((y2 - y1) * 1.15, map.height * 0.3))
  }

  // New image: back to the automatic section. Otherwise the chosen section stays.
  useEffect(() => setBox(null), [map.map_view_id])
  const raw = box ?? fitted()
  const view = box ? frameBox(raw.x + raw.w / 2, raw.y + raw.h / 2, raw.w, raw.w / ratio) : raw
  const unit = view.w / size.w

  // Bring the chosen jump into the section, only when it changes and not on every redraw.
  const reveal = useEffectEvent(() => {
    const mark = active?.marks.find(m => m.jump_id === jumpId)
    if (!mark) return
    setBox(now => {
      if (!now) return now
      const inside = mark.x! > now.x && mark.x! < now.x + now.w && mark.y! > now.y && mark.y! < now.y + now.h
      return inside ? now : frameBox(mark.x!, mark.y!, now.w, now.h)
    })
  })
  useEffect(() => reveal(), [jumpId, active?.run.run_id, map.map_view_id])

  const zoom = (factor: number, px = size.w / 2, py = size.h / 2) => {
    const at = { x: view.x + px * unit, y: view.y + py * unit }
    const next = frameBox(at.x, at.y, view.w * factor, view.h * factor)
    const u = next.w / size.w
    setBox(frameBox(at.x - px * u + next.w / 2, at.y - py * u + next.h / 2, next.w, next.h))
  }
  const turn = useEffectEvent((e: WheelEvent) => {
    if (embedded && !e.ctrlKey) return
    e.preventDefault()
    const r = frame.current!.getBoundingClientRect()
    zoom(e.deltaY > 0 ? 1.2 : 1 / 1.2, e.clientX - r.left, e.clientY - r.top)
  })
  useEffect(() => {
    const el = frame.current
    // React registers the wheel as passive, then the page would scroll along.
    el?.addEventListener('wheel', turn, { passive: false })
    return () => el?.removeEventListener('wheel', turn)
  }, [])

  const now = active && positionAt(active.points, index, nowMs)
  const describe = useCallback((run: EventRun) => [placeLabel(run, x), run.rider].filter(Boolean).join(' '), [x])
  const point = useCallback((e: React.PointerEvent, run: EventRun, text?: string, group = false) => {
    if (drag.current?.moved) return
    const r = frame.current!.getBoundingClientRect()
    setHover({ id: group ? '' : run.run_id, x: e.clientX - r.left, y: e.clientY - r.top, text: text ?? describe(run) })
  }, [describe])
  const leave = useCallback(() => setHover(null), [])

  // Group tricks by spot: many riders jump the same edge, otherwise everything overlaps.
  const spots = useMemo(() => {
    const all = new Map<string, { x: number; y: number; items: { layer: (typeof layers)[number]; jump: Jump; trick: ReturnType<typeof highlights>[number] }[] }>()
    for (const layer of layers) for (const t of layer.numbered ? [] : highlights(layer.marks)) {
      if (trick && trickName(t, x) !== trick) continue
      const jump = layer.marks.find(m => m.number === t.number)!
      const key = `${jump.x}/${jump.y}`
      if (!all.has(key)) all.set(key, { x: jump.x!, y: jump.y!, items: [] })
      all.get(key)!.items.push({ layer, jump, trick: t })
    }
    // Fixed order, so that repeated clicks go through all riders of the spot.
    for (const spot of all.values()) spot.items.sort((a, b) => a.jump.jump_id.localeCompare(b.jump.jump_id))
    return [...all.values()]
  }, [layers, trick, x])

  // Put names in free places along the line: not on jump numbers and not on each other.
  const taken = layers.filter(l => l === active || l.numbered).flatMap(l => l.marks).map(m => ({ x: m.x! - 13 * unit, y: m.y! - 13 * unit, w: 26 * unit, h: 26 * unit }))
  const labels = many || layers.length < 2 ? [] : layers.flatMap(l => {
    const points = l.strokes.flatMap(s => s.points)
    if (!points.length) return []
    const text = l.label ?? [placeLabel(l.run, x), l.run.rider.split(' ').slice(1).join(' ') || l.run.rider].filter(Boolean).join(' ')
    const w = (text.length * 6.4 + 12) * unit, h = 18 * unit
    const spotsFree = [0.5, 0.35, 0.65, 0.2, 0.8, 0.05, 0.95].flatMap(f => {
      const p = points[Math.round((points.length - 1) * f)]
      return [{ x: p.x + 10 * unit, y: p.y - h / 2, w, h }, { x: p.x - w - 10 * unit, y: p.y - h / 2, w, h }]
    })
    const overlap = (r: Box) => taken.reduce((sum, t) => sum
      + Math.max(0, Math.min(r.x + r.w, t.x + t.w) - Math.max(r.x, t.x)) * Math.max(0, Math.min(r.y + r.h, t.y + t.h) - Math.max(r.y, t.y)), 0)
    const place = spotsFree.reduce((best, r) => (overlap(r) < overlap(best) ? r : best))
    taken.push(place)
    return [{ run: l.run, color: l.color, text, place }]
  })

  // Jump numbers of the active run and, when comparing, of the second one. If two overlap, one moves aside.
  const numbers = layers.filter(l => l === active || l.numbered).flatMap(l => l.marks.map(jump => {
    const near = l !== layers[0] && l.numbered && layers[0].marks.some(m => Math.hypot(m.x! - jump.x!, m.y! - jump.y!) < 20 * unit)
    const on = jump.jump_id === jumpId || also.includes(jump.jump_id)
    return { layer: l, jump, x: jump.x! + (near ? (on ? 34 : 21) * unit : 0), y: jump.y!, on }
  })).sort((a, b) => Number(a.on) - Number(b.on))

  return (
    <div ref={frame} className={`relative h-full touch-pan-y overflow-hidden bg-slate-800 ${embedded ? '' : 'lg:touch-none'}`}>
      <svg viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} className="absolute inset-0 h-full w-full cursor-grab select-none active:cursor-grabbing"
        onPointerDown={e => { if (e.button === 0) drag.current = { px: e.clientX, py: e.clientY, box: view, moved: false } }}
        onPointerMove={e => {
          const d = drag.current
          if (!d) return
          const dx = e.clientX - d.px, dy = e.clientY - d.py
          if (!d.moved && Math.hypot(dx, dy) < 4) return
          if (!d.moved) { d.moved = true; setHover(null); e.currentTarget.setPointerCapture(e.pointerId) }
          setBox(frameBox(d.box.x + d.box.w / 2 - dx * unit, d.box.y + d.box.h / 2 - dy * unit, d.box.w, d.box.h))
        }}
        onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}>
        {image.data && <image href={image.data} width={map.width} height={map.height} />}
        <Strokes layers={layers} activeId={activeId} hoverId={hover?.id} many={many} unit={unit} onRun={onRun} onPoint={point} onLeave={leave} />
        {spots.map(spot => {
          const others = spot.items.filter(i => i.layer.run.run_id !== activeId)
          if (!others.length) return null
          const n = others.length
          const colors = new Set(others.map(i => i.layer.color))
          const crash = others.every(i => i.trick.outcome === 'CRASH')
          const r = (n > 1 ? 9.5 : many ? 4 : 5.5) * unit
          // Move next to the jump number of the active run if there is one already.
          const shift = active?.marks.some(m => m.x === spot.x && m.y === spot.y) ? 15 * unit : 0
          const text = others.slice(0, 8).map(i => `${describe(i.layer.run)} · ${trickName(i.trick, x)}${i.trick.outcome === 'CRASH' ? ` · ${x.crash}` : ''}`)
          if (n > 8) text.push(`+${n - 8}`)
          const at = spot.items.findIndex(i => i.layer.run.run_id === activeId)
          const next = spot.items[(at + 1) % spot.items.length]
          return (
            <g key={`${spot.x}/${spot.y}`} data-spot={n} transform={`translate(${spot.x + shift} ${spot.y + shift})`} className="cursor-pointer"
              onClick={() => onJump(next.layer.run, next.jump)} onPointerMove={e => point(e, others[0].layer.run, text.join('\n'), n > 1)} onPointerLeave={leave}>
              <rect x={-r} y={-r} width={2 * r} height={2 * r} rx={1.5 * unit} transform="rotate(45)" fill={colors.size > 1 ? '#fff' : others[0].layer.color}
                stroke={crash ? CRASH : INK} strokeWidth={(crash ? 2.5 : 1.5) * unit} />
              {n > 1 && <text textAnchor="middle" dominantBaseline="central" fontSize={10.5 * unit} fontWeight="700" fill={INK}>{n}×</text>}
            </g>
          )
        })}
        {labels.map(l => (
          <g key={l.run.run_id} transform={`translate(${l.place.x} ${l.place.y})`} className="cursor-pointer" onClick={() => onRun(l.run)}>
            <rect width={l.place.w} height={l.place.h} rx={4 * unit} fill="#fff" stroke={l.color} strokeWidth={2 * unit} />
            <text x={l.place.w / 2} y={l.place.h / 2} textAnchor="middle" dominantBaseline="central" fontSize={11.5 * unit} fontWeight="600" fill={INK}>{l.text}</text>
          </g>
        ))}
        {numbers.map(({ layer, jump: j, x: jx, y: jy, on }) => {
          const air = j.trick === 'STRAIGHT_AIR'
          const r = (on ? 14 : air ? 9 : 11) * unit
          return (
            <g key={j.jump_id} transform={`translate(${jx} ${jy})`} className="cursor-pointer" role="button" tabIndex={0}
              aria-label={[layer.label, j.number, trickName(j, x)].filter(Boolean).join(' ')} aria-pressed={on} onClick={() => onJump(layer.run, j)}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onJump(layer.run, j) } }}
              onPointerMove={e => point(e, layer.run, [layer.label, `${j.number} · ${trickName(j, x)}`, j.outcome === 'CRASH' && x.crash, j.position === 'GESCHAETZT' && x.estimatedPosition].filter(Boolean).join(' · '))}
              onPointerLeave={leave}>
              <circle r={r + (on ? 5 : 2) * unit} fill={on ? '#fff' : INK} />
              <circle r={r} fill={air ? '#fff' : layer.color} stroke={layer.color} strokeWidth={2.5 * unit}
                strokeDasharray={j.position === 'GESCHAETZT' ? `${4 * unit} ${2.5 * unit}` : undefined} />
              <text textAnchor="middle" dominantBaseline="central" fontSize={(on ? 14 : air ? 10 : 12) * unit} fontWeight="700" fill={INK}>{j.number}</text>
              {j.outcome === 'CRASH' && (
                <g transform={`translate(${r * 0.9} ${-r * 0.9})`}>
                  <circle r={6.5 * unit} fill={CRASH} stroke="#fff" strokeWidth={1.5 * unit} />
                  <path d={`M${-2.5 * unit} ${-2.5 * unit}L${2.5 * unit} ${2.5 * unit}M${2.5 * unit} ${-2.5 * unit}L${-2.5 * unit} ${2.5 * unit}`} stroke="#fff" strokeWidth={1.8 * unit} />
                </g>
              )}
            </g>
          )
        })}
        {now && <circle cx={now.x} cy={now.y} r={8 * unit} fill="#facc15" stroke={INK} strokeWidth={3 * unit} pointerEvents="none" />}
      </svg>
      {hover && (
        <div className="pointer-events-none absolute z-10 whitespace-pre rounded bg-gray-900 px-2 py-1 text-xs font-medium text-white shadow-lg"
          style={{ left: Math.max(4, Math.min(hover.x + 14, size.w - 230)), top: Math.max(4, Math.min(hover.y - 30, size.h - 24 - 16 * hover.text.split('\n').length)) }}>{hover.text}</div>
      )}
      <div className="absolute right-2 top-2 flex flex-col overflow-hidden rounded-lg bg-white shadow">
        {([
          [Plus, x.zoomIn, () => zoom(1 / 1.5)], [Minus, x.zoomOut, () => zoom(1.5)],
          [Route, x.fitLine, () => setBox(null)], [Maximize, x.fitAll, () => setBox(whole())],
        ] as const).map(([Icon, label, act]) => (
          <button key={label} onClick={act} title={label} aria-label={label} className="p-2 text-gray-700 hover:bg-gray-100"><Icon className="h-4 w-4" /></button>
        ))}
      </div>
      {image.isError && <p className="absolute left-3 top-3 rounded bg-white px-3 py-2 text-sm text-gray-700">{x.loadError}</p>}
      {drawn.length > 0 && !layers.some(l => l.strokes.length || l.marks.length) && (
        <p className="absolute inset-x-4 bottom-3 rounded bg-white px-3 py-2 text-sm text-gray-700">{x.notOnMap}</p>
      )}
    </div>
  )
}

type Layer = Drawn & { strokes: { kind: Segment; d: string }[] }

/** Separate component, so the lines are not redrawn with every time step of the video. */
const Strokes = memo(function Strokes({ layers, activeId, hoverId, many, unit, onRun, onPoint, onLeave }: {
  layers: Layer[]; activeId?: string; hoverId?: string; many: boolean; unit: number
  onRun: (run: EventRun) => void; onPoint: (e: React.PointerEvent, run: EventRun) => void; onLeave: () => void
}) {
  const dash = { start: undefined, seen: undefined, estimate: `${9 * unit} ${6 * unit}`, gap: `${1 * unit} ${7 * unit}` }
  return layers.map(l => {
    const on = l.run.run_id === activeId, hot = hoverId === l.run.run_id
    const width = on ? 5 : hot ? 4.5 : many ? 2 : 3.5
    return (
      <g key={l.run.run_id} data-run={l.run.run_id} fill="none" strokeLinecap="round" strokeLinejoin="round"
        opacity={on || hot || !activeId ? 1 : many ? 0.6 : 0.85} className="cursor-pointer"
        onClick={() => !on && onRun(l.run)} onPointerMove={e => onPoint(e, l.run)} onPointerLeave={onLeave}>
        {l.strokes.map((s, i) => {
          const thin = s.kind === 'gap' ? 0.7 : 1
          return (
            <g key={i}>
              <path d={s.d} stroke={INK} strokeWidth={(width * thin + 3) * unit} strokeDasharray={dash[s.kind]} />
              <path d={s.d} stroke={l.color} strokeWidth={width * thin * unit} strokeDasharray={dash[s.kind]} />
              <path d={s.d} stroke="transparent" strokeWidth={14 * unit} />
            </g>
          )
        })}
      </g>
    )
  })
})
