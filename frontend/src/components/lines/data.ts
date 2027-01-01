import { useQuery } from '@tanstack/react-query'
import { useAccessToken } from '@/providers/AuthProvider'
import { ApiError, apiFetch } from '@/utils/api'
import type { EventInfo, EventLines, EventRun, LocationJump, Overlay, RiderInfo, RiderRuns, Segment } from './types'

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'
const SEGMENTS: Segment[] = ['start', 'seen', 'estimate', 'gap']

/** The archive package is not installed on this server. */
export const isUnavailable = (error: unknown) => error instanceof ApiError && error.status === 503

const retry = (count: number, error: unknown) =>
  count < 1 && !(error instanceof ApiError && [401, 403, 404, 503].includes(error.status))

function useLines<T, Raw = T>(path: string, enabled = true, read = (raw: Raw) => raw as unknown as T) {
  const { getAccessToken } = useAccessToken()
  return useQuery({
    queryKey: ['lines', path],
    queryFn: async () => read(await apiFetch<Raw>(`${API_BASE_URL}/api/lines${path}`, { getAccessToken })),
    enabled,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry,
  })
}

const id = (value?: string | null) => encodeURIComponent(value ?? '')

/** Points arrive as plain number arrays to save space. */
const readLines = (raw: { maps: EventLines['maps']; lines: Record<string, number[][]> }): EventLines => ({
  maps: raw.maps,
  lines: Object.fromEntries(Object.entries(raw.lines).map(([run, points]) =>
    [run, points.map(([ms, map, x, y, s]) => ({ ms, map, x, y, segment: SEGMENTS[s] }))])),
})

export const useEvents = () => useLines<EventInfo[]>('/events')
export const useRiders = () => useLines<RiderInfo[]>('/riders')
export const useRider = (rider?: string | null) => useLines<RiderRuns>(`/riders/${id(rider)}/overview`, Boolean(rider))
export const useEventRuns = (event?: string) => useLines<EventRun[]>(`/events/${id(event)}/runs`, Boolean(event))
export const useEventLines = (event?: string) => useLines(`/events/${id(event)}/lines`, Boolean(event), readLines)
export const useOverlay = (event: string, other?: string) =>
  useLines<Overlay[]>(`/events/${id(event)}/overlay/${id(other)}`, Boolean(other) && other !== event)
export const useLocation = (key?: string | null) => useLines<LocationJump[]>(`/locations/${id(key)}`, Boolean(key))

/**
 * Images need the access token too, which an <image> cannot send. They are loaded once and kept
 * as an object URL until the tab is closed.
 */
export function useImage(path: string) {
  const { getAccessToken } = useAccessToken()
  return useQuery({
    queryKey: ['lines-image', path],
    queryFn: async () => {
      const token = await getAccessToken()
      const response = await fetch(`${API_BASE_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      if (!response.ok) throw new ApiError('Image failed to load', response.status)
      return URL.createObjectURL(await response.blob())
    },
    staleTime: Infinity,
    gcTime: Infinity,
    retry,
  })
}
