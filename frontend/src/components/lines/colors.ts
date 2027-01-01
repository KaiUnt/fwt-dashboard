import { useCallback, useState } from 'react'
import type { Run } from './types'

/**
 * Fixed order, checked for colour blindness on dark ground. Lines carry a dark edge to stay
 * readable on snow and rock. Red is reserved for crashes.
 */
const PALETTE = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef']
const CATEGORIES = ['Ski Men', 'Ski Women', 'Snowboard Men', 'Snowboard Women', 'SkiU16 Men']
export const INK = '#0b1b2b'
export const CRASH = '#dc2626'
/** Up to here every line has its own colour, above that the category counts. */
export const SINGLE = PALETTE.length

export const categoryColor = (category: string) => PALETTE[Math.max(0, CATEGORIES.indexOf(category))]

/** A single line, for example in the quick view. */
export const lineColor = PALETTE[0]

/** Second colour for comparing two years. */
export const otherColor = (first: string) => (first === PALETTE[1] ? PALETTE[0] : PALETTE[1])

type Slots = ReadonlyMap<string, number>

/** Shown runs keep their slot, new ones take the first free slot. */
const assign = (slots: Slots, shown: Run[]): Slots => {
  const next = new Map(shown.flatMap(r => (slots.has(r.run_id) ? [[r.run_id, slots.get(r.run_id)!] as const] : [])))
  for (const r of shown) {
    if (next.has(r.run_id)) continue
    const used = new Set(next.values())
    next.set(r.run_id, PALETTE.findIndex((_, i) => !used.has(i)))
  }
  return next
}

/** A line keeps its colour as long as it is shown. */
export function useLineColors(shown: Run[]) {
  const [slots, setSlots] = useState<Slots>(new Map())
  const many = shown.length > SINGLE
  const next = many ? slots : assign(slots, shown)
  if (next.size !== slots.size || [...next].some(([run, slot]) => slots.get(run) !== slot)) setSlots(next)
  return useCallback((run: Run) => (many ? categoryColor(run.category) : PALETTE[slots.get(run.run_id) ?? 0]), [many, slots])
}
