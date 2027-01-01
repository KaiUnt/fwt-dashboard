export type Outcome = 'NO_CRASH' | 'CRASH' | 'UNKNOWN'

export interface Trick {
  number: number
  trick: string
  trick_detail: string | null
  outcome: Outcome
  uncertain: number
  sequence_id: string | null
  video_id: string
  from_ms: number
}

export interface Run {
  run_id: string
  rider_id: string
  rider: string
  nation: string | null
  event_code: string
  season: number
  date: string | null
  venue: string
  face: string | null
  event_title: string | null
  category: string
  bib: number | null
  round: number
  place: number | null
  score: number | null
  status: string | null
  reviewed: number
  has_line: number
  video_id: string
  host: string
  entry_ms: number
  end_ms: number | null
  url: string
}

export interface OverviewRun extends Run {
  airs: number
  air_crashes: Trick[]
  tricks: Trick[]
}

export interface Jump extends Trick {
  jump_id: string
  to_ms: number | null
  live: number
  feature: string | null
  location_key: string | null
  map_view_id: string | null
  x: number | null
  y: number | null
  position: string | null
  note: string | null
  others: number
  replays: { video_id: string; from_ms: number }[]
}

export interface EventRun extends Run { jumps: Jump[] }

export interface RiderInfo { rider_id: string; name: string; nation: string | null; runs: number; reviewed: number }
export interface RiderRuns { rider_id: string; name: string | null; nation: string | null; runs: OverviewRun[] }

export interface EventInfo {
  event_code: string
  season: number
  date: string | null
  venue: string
  face: string | null
  title: string | null
  series: string | null
  runs: number
  reviewed: number
  lines: number
}

export interface MapView {
  map_view_id: string
  title: string | null
  image: string
  width: number
  height: number
  main: number
}

/** Order for the player: this video from this position. */
export interface Cue { host: string; videoId: string; ms: number; play: boolean }

export type Segment = 'start' | 'seen' | 'estimate' | 'gap'
/** `map` is the position in the list of face images. */
export interface LinePoint { ms: number; map: number; x: number; y: number; segment: Segment }
export interface EventLines { maps: MapView[]; lines: Record<string, LinePoint[]> }

/** Transform from one face image to another, checked against shared spots. */
export interface Overlay { from_map: string; to_map: string; matrix: number[]; spots: number; error: number }

export interface LocationJump extends Trick {
  jump_id: string
  run_id: string
  rider_id: string
  rider: string
  event_code: string
  category: string
  place: number | null
  status: string | null
  entry_ms: number
  season: number
  venue: string
  host: string
}
