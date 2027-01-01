import type { MouseEvent } from 'react'

const LINES_TAB = 'openfaces-lines'

/** `at` is the name of the current event, the page starts with runs at the same venue. */
export const linesUrl = (to: { rider?: string; at?: string; run?: string }) => {
  const q = new URLSearchParams(Object.entries(to).filter((entry): entry is [string, string] => Boolean(entry[1])))
  return `/lines?${q}`
}

/**
 * Always opens the lines page in the same tab and brings it to the front.
 * No rel="noopener" on these links, otherwise every click opens another tab.
 */
const openLines = (e: MouseEvent<HTMLAnchorElement>) => {
  if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return
  const tab = window.open(e.currentTarget.href, LINES_TAB)
  if (!tab) return // Pop-up blocked: the plain link takes over.
  e.preventDefault()
  tab.focus()
}

export const linesTarget = { target: LINES_TAB, onClick: openLines }
export const videoTarget = { target: '_blank', rel: 'noopener noreferrer' }
