import { ChevronsLeft, ChevronsRight, ExternalLink, Maximize, Minimize, Pause, Play, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react'
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { CRASH, INK } from './colors'
import { clock, trickName, watchUrl } from './format'
import { videoTarget } from './tabs'
import { useTexts } from './texts'
import type { Cue, EventRun, Jump } from './types'

const YOUTUBE = 'https://www.youtube.com'
const SPEEDS = [1, 0.5, 0.25]
const PLAYING = 1, BUFFERING = 3
/**
 * After every load and seek YouTube shows title, logo and suggestions for about 4 seconds, in a fixed size.
 * The frame is therefore up to three times as large inside and shown scaled down: the overlays stay
 * fully visible but small, and YouTube delivers a sharper picture.
 */
const INNER = 3, INNER_MAX = 1920

interface Props {
  cue: Cue | null
  run?: EventRun
  color: string
  jumpId?: string
  title: string
  /** Quick view: fewer buttons, always starts muted, and the keyboard stays with the dashboard. */
  compact?: boolean
  onJump: (jump: Jump) => void
  onTime: (video: string, ms: number) => void
}

/**
 * YouTube without its own controls, driven by our buttons and a timeline of the run.
 * Commands go to the frame via postMessage, no third-party script is needed.
 * The frame survives a change of run, otherwise YouTube shows the title every time.
 */
export function RunPlayer({ cue, run, color, jumpId, title, compact, onJump, onTime }: Props) {
  const x = useTexts()
  const box = useRef<HTMLDivElement>(null)
  const screen = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const ready = useRef(false)
  const video = useRef('')
  const handled = useRef<Cue | null>(null)
  const sound = useRef(!compact && localStorage.getItem('lines-sound') === '1')
  const [first, setFirst] = useState<Cue | null>(null)
  const [full, setFull] = useState(false)
  const [inner, setInner] = useState(INNER)
  const [state, setState] = useState({ ms: 0, status: -1, rate: 1, muted: true })
  const playing = state.status === PLAYING || state.status === BUFFERING
  const playable = cue?.host === 'YouTube'

  const send = useCallback((message: object) => frame.current?.contentWindow?.postMessage(JSON.stringify(message), YOUTUBE), [])
  const command = useCallback((func: string, args: unknown[] = []) => send({ event: 'command', func, args }), [send])
  const play = useCallback(() => { if (sound.current) command('unMute'); command('playVideo') }, [command])
  const seek = (ms: number) => { command('seekTo', [Math.max(0, ms / 1000), true]); setState(s => ({ ...s, ms })) }

  useEffect(() => {
    if (handled.current === cue) return
    handled.current = cue
    if (!cue || cue.host !== 'YouTube') { ready.current = false; setFirst(null); return }
    const seconds = Math.floor(cue.ms / 1000)
    setState(s => ({ ...s, ms: cue.ms }))
    if (!ready.current) { video.current = cue.videoId; setFirst(cue); return }
    if (video.current === cue.videoId) {
      command('seekTo', [seconds, true])
      if (cue.play) play()
    } else {
      video.current = cue.videoId
      command(cue.play ? 'loadVideoById' : 'cueVideoById', [{ videoId: cue.videoId, startSeconds: seconds }])
    }
  }, [cue, command, play])

  useEffect(() => {
    const listen = (e: MessageEvent) => {
      if (e.origin !== YOUTUBE || e.source !== frame.current?.contentWindow) return
      let info
      try { info = JSON.parse(e.data)?.info } catch { return }
      ready.current = true
      if (!info || typeof info !== 'object') return
      setState(s => ({
        ms: typeof info.currentTime === 'number' ? info.currentTime * 1000 : s.ms,
        status: typeof info.playerState === 'number' ? info.playerState : s.status,
        rate: typeof info.playbackRate === 'number' ? info.playbackRate : s.rate,
        muted: typeof info.muted === 'boolean' ? info.muted : s.muted,
      }))
      if (typeof info.currentTime === 'number') onTime(video.current, info.currentTime * 1000)
    }
    window.addEventListener('message', listen)
    // The frame only answers once its player is ready.
    const hello = setInterval(() => { if (!ready.current) send({ event: 'listening', id: 'rider-lines', channel: 'widget' }) }, 400)
    return () => { window.removeEventListener('message', listen); clearInterval(hello) }
  }, [onTime, send])

  useLayoutEffect(() => {
    if (!screen.current) return
    const watch = new ResizeObserver(([e]) => { const w = e.contentRect.width; if (w) setInner(Math.max(1, Math.min(INNER, INNER_MAX / w))) })
    watch.observe(screen.current)
    return () => watch.disconnect()
  }, [])

  const jumps = run?.jumps ?? []
  const at = jumps.findIndex(j => j.jump_id === jumpId)
  const here = at >= 0 ? at : jumps.findLastIndex(j => j.from_ms <= state.ms)
  const step = (by: number) => { const j = jumps[here + by]; if (j) onJump(j) }
  const toggle = () => (playing ? command('pauseVideo') : play())
  const press = useEffectEvent((e: KeyboardEvent) => {
    const on = e.target as HTMLElement
    if (compact || on.closest('input, select, textarea') || e.ctrlKey || e.metaKey || e.altKey) return
    if (e.key === ' ' && !on.closest('button, a, [role=button]')) { e.preventDefault(); toggle() }
    if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1) }
    if (e.key === 'ArrowRight') { e.preventDefault(); step(1) }
  })
  useEffect(() => {
    // After a click into the video YouTube would get all keys, including those for switching riders.
    const back = () => setTimeout(() => { if (frame.current && document.activeElement === frame.current) { frame.current.blur(); window.focus() } })
    const change = () => setFull(document.fullscreenElement === box.current)
    window.addEventListener('keydown', press)
    window.addEventListener('blur', back)
    document.addEventListener('fullscreenchange', change)
    return () => { window.removeEventListener('keydown', press); window.removeEventListener('blur', back); document.removeEventListener('fullscreenchange', change) }
  }, [])

  const query = first && new URLSearchParams({
    enablejsapi: '1', origin: window.location.origin, start: String(Math.floor(first.ms / 1000)),
    controls: '0', disablekb: '1', fs: '0', iv_load_policy: '3', mute: '1', playsinline: '1', rel: '0',
    ...(first.play ? { autoplay: '1' } : {}),
  })
  /** Keyboard shortcuts only exist on the lines page. */
  const hint = (text: string) => (compact ? text.replace(/ \(.*\)$/, '') : text)
  const button = 'grid h-8 min-w-8 place-items-center rounded px-1.5 text-xs font-semibold text-gray-200 hover:bg-white/15 disabled:opacity-40'
  return (
    <div ref={box} className="flex flex-col bg-gray-900 text-white">
      <div ref={screen} className={`relative w-full overflow-hidden bg-black ${full ? 'min-h-0 flex-1' : 'aspect-video'}`}>
        {playable && first ? (
          <iframe ref={frame} key={`${first.videoId}-${first.ms}`} title={title} tabIndex={-1} className="absolute left-0 top-0 origin-top-left"
            style={{ width: `${inner * 100}%`, height: `${inner * 100}%`, transform: `scale(${1 / inner})` }}
            src={`${YOUTUBE}/embed/${first.videoId}?${query}`} allow="autoplay; encrypted-media; picture-in-picture"
            referrerPolicy="strict-origin-when-cross-origin" />
        ) : <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-gray-300">{cue ? x.externalVideo : x.pickRun}</p>}
      </div>
      {cue && <>
        {playable && run && <Timeline run={run} color={color} ms={state.ms} jumpId={jumps[here]?.jump_id} onSeek={seek} onJump={onJump} />}
        <div className="flex flex-wrap items-center gap-0.5 px-2 pb-1.5">
          {playable && <>
            <button className={button} onClick={() => step(-1)} disabled={here < 1} title={hint(x.previousJump)} aria-label={hint(x.previousJump)}><SkipBack className="h-4 w-4" /></button>
            {!compact && <button className={button} onClick={() => seek(state.ms - 5000)} title={x.back5} aria-label={x.back5}><ChevronsLeft className="h-4 w-4" /></button>}
            <button className={`${button} bg-white/10`} onClick={toggle} title={hint(playing ? x.pause : x.play)} aria-label={hint(playing ? x.pause : x.play)}>
              {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            </button>
            {!compact && <button className={button} onClick={() => seek(state.ms + 5000)} title={x.forward5} aria-label={x.forward5}><ChevronsRight className="h-4 w-4" /></button>}
            <button className={button} onClick={() => step(1)} disabled={here + 1 >= jumps.length} title={hint(x.nextJump)} aria-label={hint(x.nextJump)}><SkipForward className="h-4 w-4" /></button>
            <span className="mx-1 h-4 w-px bg-white/20" />
            {SPEEDS.map(s => (
              <button key={s} className={`${button} ${state.rate === s ? 'bg-white/20 text-white' : ''}`} aria-pressed={state.rate === s}
                onClick={() => { command('setPlaybackRate', [s]); setState(v => ({ ...v, rate: s })) }} title={x.speed(s)}>{s === 1 ? '1×' : s === 0.5 ? '½×' : '¼×'}</button>
            ))}
            <span className="mx-1 h-4 w-px bg-white/20" />
            <button className={button} title={state.muted ? x.soundOn : x.soundOff} aria-label={state.muted ? x.soundOn : x.soundOff}
              onClick={() => {
                sound.current = state.muted
                if (!compact) localStorage.setItem('lines-sound', state.muted ? '1' : '0')
                command(state.muted ? 'unMute' : 'mute'); setState(s => ({ ...s, muted: !s.muted }))
              }}>{state.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}</button>
            <button className={button} title={full ? x.exitFull : x.full} aria-label={full ? x.exitFull : x.full}
              onClick={() => void (full ? document.exitFullscreen() : box.current?.requestFullscreen())}>{full ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}</button>
          </>}
          <a href={watchUrl(cue.host, cue.videoId, playable ? state.ms : cue.ms)} {...videoTarget}
            title={x.watch.replace('{host}', cue.host)}
            className="ml-auto inline-flex items-center gap-1.5 rounded px-2 py-1.5 text-xs font-medium text-gray-200 hover:bg-white/15">
            <ExternalLink className="h-3.5 w-3.5" />{!(compact && playable) && cue.host} <span className="tabular-nums">{clock(playable ? state.ms : cue.ms)}</span>
          </a>
        </div>
      </>}
    </div>
  )
}

/** Only the run instead of the whole stream, with all jumps to click. */
function Timeline({ run, color, ms, jumpId, onSeek, onJump }: {
  run: EventRun; color: string; ms: number; jumpId?: string; onSeek: (ms: number) => void; onJump: (jump: Jump) => void
}) {
  const x = useTexts()
  const last = run.jumps.at(-1)
  const end = Math.max(run.end_ms ?? 0, last ? last.from_ms + 8000 : 0, run.entry_ms + 20000)
  const part = (t: number) => `${Math.min(1, Math.max(0, (t - run.entry_ms) / (end - run.entry_ms))) * 100}%`
  return (
    <div className="px-4 pb-1 pt-3">
      <div className="relative h-6 cursor-pointer" role="presentation"
        onClick={e => { const r = e.currentTarget.getBoundingClientRect(); onSeek(run.entry_ms + (e.clientX - r.left) / r.width * (end - run.entry_ms)) }}>
        <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 overflow-hidden rounded-full bg-white/20">
          <div className="h-full" style={{ width: part(ms), background: color }} />
        </div>
        <div className="absolute top-1/2 h-4 w-1 -translate-x-1/2 -translate-y-1/2 rounded bg-white" style={{ left: part(ms) }} />
        {run.jumps.filter(j => j.video_id === run.video_id && j.live).map(j => {
          const air = j.trick === 'STRAIGHT_AIR'
          return (
            <button key={j.jump_id} onClick={e => { e.stopPropagation(); onJump(j) }}
              title={`${j.number} · ${trickName(j, x)}${j.outcome === 'CRASH' ? ` · ${x.crash}` : ''}`}
              className={`absolute top-1/2 grid h-5 w-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 text-[10px] font-bold hover:z-10 hover:scale-125 ${j.jump_id === jumpId ? 'z-10 ring-2 ring-white' : ''}`}
              style={{ left: part(j.from_ms), background: air ? '#fff' : color, borderColor: j.outcome === 'CRASH' ? CRASH : color, color: INK }}>{j.number}</button>
          )
        })}
      </div>
    </div>
  )
}
