import { X } from 'lucide-react'
import { clock, trickName } from './format'
import { useTexts } from './texts'
import type { Trick } from './types'

/** Trick as a button that plays it in the expanded row. Crashes are red with a cross. */
export function TrickChip({ trick, on, onPick }: { trick: Trick; on: boolean; onPick: () => void }) {
  const x = useTexts()
  const name = trickName(trick, x)
  const crash = trick.outcome === 'CRASH'
  const title = [
    x.showTrick(name) + ` (${clock(trick.from_ms)})`,
    crash && x.crash,
    trick.outcome === 'UNKNOWN' && x.outcomeOpen,
    trick.uncertain && x.uncertain,
  ].filter(Boolean).join(' · ')
  return (
    <button onClick={onPick} title={title} aria-pressed={on}
      className={`inline-flex items-center gap-0.5 whitespace-nowrap rounded border px-1.5 py-0.5 text-xs font-medium ${
        crash ? 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100' : 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'
      } ${on ? 'ring-2 ring-blue-500' : ''}`}>
      {name}{(trick.uncertain || trick.outcome === 'UNKNOWN') ? '?' : ''}
      {crash && <X className="h-3 w-3" aria-label={x.crash} />}
    </button>
  )
}
