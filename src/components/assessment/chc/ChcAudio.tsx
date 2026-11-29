import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { safeMediaUrl } from '@/lib/assessment-contract'
import type { AssessmentMediaDto } from '@/types/assessment'

interface Props { media: AssessmentMediaDto; limit: number; allowReplay: boolean; busy: boolean; onPlayingChange: (playing: boolean) => void; onComplete: (count: number, durationMs: number) => void; onFailure: () => void }
export const ChcAudio = ({ media, limit, allowReplay, busy, onPlayingChange, onComplete, onFailure }: Props) => {
  const audio = useRef<HTMLAudioElement>(null)
  const startedAt = useRef<number | null>(null)
  const playRef = useRef(false)
  const completed = useRef(false)
  const failedRef = useRef(false)
  const mounted = useRef(true)
  const [ready, setReady] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [done, setDone] = useState(false)
  const [failed, setFailed] = useState(false)
  const [fallback, setFallback] = useState(false)
  const [playError, setPlayError] = useState(false)
  const source = fallback && media.fallback?.mediaType === 'audio' && safeMediaUrl(media.fallback.url) ? media.fallback.url : media.url
  const valid = media.mediaType === 'audio' && safeMediaUrl(source) && limit === 1 && !allowReplay
  useEffect(() => {
    mounted.current = true
    const element = audio.current
    return () => { mounted.current = false; if (element) { element.pause(); element.removeAttribute('src'); element.load() } }
  }, [])
  useEffect(() => { if (!valid && !failedRef.current) { failedRef.current = true; onFailure() } }, [valid, onFailure])
  const fail = () => {
    if (failedRef.current || completed.current) return
    playRef.current = false
    setPlaying(false)
    onPlayingChange(false)
    if (startedAt.current === null && !fallback && media.fallback?.mediaType === 'audio' && safeMediaUrl(media.fallback.url)) { setReady(false); setFallback(true); return }
    failedRef.current = true
    setFailed(true)
    onFailure()
  }
  const play = async () => {
    const element = audio.current
    if (!element || !valid || !ready || busy || playRef.current || completed.current || failedRef.current) return
    playRef.current = true
    setPlayError(false)
    try { await element.play() }
    catch { if (mounted.current && startedAt.current === null) { playRef.current = false; setPlayError(true) } else if (mounted.current) fail() }
  }
  const ended = () => {
    if (!mounted.current || completed.current || failedRef.current || startedAt.current === null) return
    const elapsed = Math.max(0, performance.now() - startedAt.current)
    if (!Number.isFinite(elapsed) || elapsed <= 0) { fail(); return }
    completed.current = true
    setDone(true)
    playRef.current = false
    setPlaying(false)
    onPlayingChange(false)
    onComplete(1, elapsed)
  }
  const interrupted = () => { if (mounted.current && !audio.current?.ended && startedAt.current !== null && !completed.current) fail() }
  useEffect(() => { const hidden = () => { if (document.hidden && startedAt.current !== null && !completed.current) { audio.current?.pause(); fail() } }; document.addEventListener('visibilitychange', hidden); return () => document.removeEventListener('visibilitychange', hidden) })
  if (!valid) return <p role="alert" className="text-sm text-destructive">Listening is unavailable. Check this activity again.</p>
  return <div className="mt-5"><audio ref={audio} key={source} src={source} preload="metadata" onCanPlay={() => setReady(true)} onPlaying={() => { if (!mounted.current || completed.current) return; if (startedAt.current === null) startedAt.current = performance.now(); setPlaying(true); onPlayingChange(true) }} onEnded={ended} onPause={interrupted} onError={fail} aria-label="Assessment audio" /><Button type="button" disabled={!ready || busy || playing || failed || done} onClick={() => void play()}>{playing ? 'Listening…' : 'Play audio'}</Button><p className="mt-2 text-sm text-slate-600">{failed ? 'Audio could not be completed.' : playing ? 'Audio is playing.' : done ? 'Playback completed.' : playError ? 'Audio could not start. Try playing it again.' : ready ? 'Ready to play.' : 'Loading audio.'}</p></div>
}
