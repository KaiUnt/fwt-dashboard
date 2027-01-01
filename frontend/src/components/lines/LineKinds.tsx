import { useTexts } from './texts'

const sample = (dash?: string, width = 4) => (
  <svg width="26" height="8" aria-hidden><path d="M3 4H23" stroke="#4b5563" strokeWidth={width} strokeDasharray={dash} strokeLinecap="round" /></svg>
)

/** Explains how certain a part of the line is. */
export function LineKinds() {
  const x = useTexts()
  return (
    <span className="flex flex-wrap items-center gap-x-3">
      <span className="flex items-center gap-1">{sample()}{x.seen}</span>
      <span className="flex items-center gap-1">{sample('6 6')}{x.estimate}</span>
      <span className="flex items-center gap-1">{sample('1 6', 3)}{x.gap}</span>
    </span>
  )
}
