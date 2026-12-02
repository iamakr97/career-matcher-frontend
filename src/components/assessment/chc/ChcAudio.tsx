import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Headphones } from 'lucide-react'
import { safeMediaUrl } from '@/lib/assessment-contract'
import type { AssessmentMediaDto } from '@/types/assessment'

interface Props { currentStep: string; media: AssessmentMediaDto; limit: number; allowReplay: boolean; busy: boolean; guidance?: string; retryAllowed?: boolean; onPlayingChange: (playing: boolean) => void; onComplete: (count: number, durationMs: number) => void; onFailure: (started: boolean) => void }
const LOAD_TIMEOUT_MS = 15000

export const ChcAudio = ({ currentStep, media, limit, allowReplay, busy, guidance, retryAllowed = true, onPlayingChange, onComplete, onFailure }: Props) => {
  const audio = useRef<HTMLAudioElement>(null)
  const callbacks = useRef({ onPlayingChange, onComplete, onFailure })
  useEffect(() => { callbacks.current = { onPlayingChange, onComplete, onFailure } }, [onPlayingChange, onComplete, onFailure])
  const startedAt = useRef<number | null>(null)
  const starting = useRef(false)
  const completed = useRef(false)
  const failed = useRef(false)
  const mounted = useRef(true)
  const generation = useRef(0)
  const startTimer = useRef<number | null>(null)
  const [sourceAttempt, setSourceAttempt] = useState(0)
  const [useFallback, setUseFallback] = useState(false)
  const [ready, setReady] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [startingUi, setStartingUi] = useState(false)
  const [hasStarted, setHasStarted] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const [elapsed, setElapsed] = useState(0)
  const [duration, setDuration] = useState<number | null>(null)
  const source = useFallback && media.fallback ? media.fallback.url : media.url
  const valid = (useFallback ? media.fallback?.mediaType : media.mediaType) === 'audio' && !!safeMediaUrl(source) && limit === 1 && !allowReplay
  const diagnose = (event: string, rejection?: unknown) => {
    if (!import.meta.env.DEV) return
    const element = audio.current
    console.debug('[CHC audio]', { currentStep, mediaId: media.mediaId, url: safeMediaUrl(source) ? source : undefined, readyState: element?.readyState, networkState: element?.networkState, errorCode: element?.error?.code, errorMessage: element?.error?.message, currentSrcPresent: !!element?.currentSrc, playRejection: rejection instanceof Error ? { name: rejection.name, message: rejection.message } : undefined, lastEvent: event })
  }
  const fail = (reason: string) => {
    if (!mounted.current || failed.current || completed.current) return
    diagnose(reason)
    failed.current = true
    audio.current?.pause()
    if (startTimer.current !== null) window.clearTimeout(startTimer.current)
    starting.current = false
    setStartingUi(false)
    setPlaying(false)
    setError(startedAt.current === null ? 'Audio could not load.' : 'Playback was interrupted.')
    callbacks.current.onPlayingChange(false)
    callbacks.current.onFailure(startedAt.current !== null)
  }
  const failRef = useRef(fail)
  useEffect(() => { failRef.current = fail })
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    const element = audio.current
    if (!element || !valid) return
    generation.current += 1
    const currentGeneration = generation.current
    setReady(element.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA)
    if (Number.isFinite(element.duration) && element.duration > 0) setDuration(element.duration)
    const timeout = window.setTimeout(() => {
      if (generation.current === currentGeneration && startedAt.current === null && !completed.current && !failed.current && element.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) failRef.current('load timeout')
    }, LOAD_TIMEOUT_MS)
    return () => { window.clearTimeout(timeout); if (startTimer.current !== null) window.clearTimeout(startTimer.current); generation.current += 1; element.pause() }
  }, [sourceAttempt, source, valid])
  useEffect(() => {
    if (!playing) return
    const interval = window.setInterval(() => { if (audio.current) setElapsed(audio.current.currentTime) }, 250)
    return () => window.clearInterval(interval)
  }, [playing])
  useEffect(() => {
    const hidden = () => { if (document.hidden && startedAt.current !== null && !completed.current) { audio.current?.pause(); failRef.current('document hidden') } }
    document.addEventListener('visibilitychange', hidden)
    return () => document.removeEventListener('visibilitychange', hidden)
  }, [])
  const play = async () => {
    const element = audio.current
    if (!element || !valid || busy || starting.current || playing || completed.current || failed.current) return
    starting.current = true
    setStartingUi(true)
    diagnose('play requested')
    const currentGeneration = generation.current
    startTimer.current = window.setTimeout(() => { if (generation.current === currentGeneration && startedAt.current === null) fail('start timeout') }, LOAD_TIMEOUT_MS)
    try {
      await element.play()
      if (generation.current === currentGeneration) diagnose('play resolved')
    } catch (rejection) {
      if (generation.current !== currentGeneration) return
      diagnose('play rejected', rejection)
      fail(rejection instanceof Error ? rejection.name : 'play rejected')
    }
  }
  const retry = () => {
    if (hasStarted || busy || !failed.current) return
    generation.current += 1
    if (startTimer.current !== null) window.clearTimeout(startTimer.current)
    failed.current = false
    starting.current = false
    setStartingUi(false)
    setError('')
    setReady(false)
    setElapsed(0)
    setDuration(null)
    setUseFallback(false)
    setSourceAttempt((value) => value + 1)
  }
  const mediaError = () => {
    if (startedAt.current === null && !useFallback && media.fallback?.mediaType === 'audio' && safeMediaUrl(media.fallback.url)) {
      setReady(false)
      setUseFallback(true)
      return
    }
    fail('media error')
  }
  const finish = () => {
    if (!mounted.current || completed.current || failed.current || startedAt.current === null) return
    const observed = performance.now() - startedAt.current
    if (!Number.isFinite(observed) || observed <= 0) { fail('invalid observed duration'); return }
    diagnose('ended')
    completed.current = true
    starting.current = false
    setDone(true)
    setPlaying(false)
    setElapsed(audio.current?.duration ?? 0)
    callbacks.current.onPlayingChange(false)
    callbacks.current.onComplete(1, observed)
  }
  if (!valid) return <p role="alert" className="text-sm text-destructive">Audio binding is unavailable.</p>
  return <div className="audio-player" aria-label="Listening activity">
    <audio ref={audio} key={`${media.mediaId}:${source}:${sourceAttempt}`} src={source} preload="auto" aria-label="Assessment audio" onLoadedMetadata={(event) => { diagnose('loadedmetadata'); const value = event.currentTarget.duration; if (Number.isFinite(value) && value > 0) setDuration(value) }} onLoadedData={() => { diagnose('loadeddata'); setReady(true) }} onCanPlay={() => { diagnose('canplay'); setReady(true) }} onPlaying={() => { if (completed.current || failed.current) return; diagnose('playing'); if (startTimer.current !== null) window.clearTimeout(startTimer.current); if (startedAt.current === null) { startedAt.current = performance.now(); setHasStarted(true) } starting.current = false; setStartingUi(false); setPlaying(true); callbacks.current.onPlayingChange(true) }} onWaiting={() => { if (startedAt.current !== null && !completed.current) fail('playback waiting'); else diagnose('waiting before playback') }} onStalled={() => { if (startedAt.current !== null && !completed.current) fail('playback stalled'); else diagnose('stalled before playback') }} onEnded={finish} onPause={() => { if (startedAt.current !== null && !completed.current && !failed.current && !audio.current?.ended && !document.hidden) fail('unexpected pause') }} onError={mediaError} />
    <div className="intro-mark"><Headphones className="ico" aria-hidden="true" /></div><h2>Listen carefully</h2>{guidance && <p className="audio-guidance">{guidance}</p>}<p className="muted center">The question will appear when the recording ends.</p>
    <Button type="button" className="btn" disabled={busy || startingUi || playing || done || !!error} onClick={() => void play()}>{playing ? 'Listening…' : done ? 'Listened' : startingUi ? 'Starting…' : 'Play recording'}</Button>
    <div className={`wave ${playing ? 'playing' : ''}`} aria-hidden="true">{Array.from({ length: 27 }, (_, index) => <i key={index} style={{ height: `${15 + 36 * Math.abs(Math.sin(index * 1.9))}px`, animationDelay: `${index % 7 * 70}ms` }} />)}</div>
    <div role="progressbar" aria-label="Audio progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={duration ? Math.min(100, Math.round(elapsed / duration * 100)) : 0} className="audio-progress"><i style={{ width: duration ? `${Math.min(100, elapsed / duration * 100)}%` : '0%' }} /></div>
    <div className="audio-time"><span>{Math.floor(elapsed / 60)}:{String(Math.floor(elapsed % 60)).padStart(2, '0')}</span><span>{duration !== null ? `${Math.floor(duration / 60)}:${String(Math.floor(duration % 60)).padStart(2, '0')}` : '—'}</span></div>
    <p role={error ? 'alert' : 'status'} className="small">{error || (done ? 'Playback completed.' : playing ? 'Playing recording…' : startingUi ? 'Buffering audio…' : ready ? 'Ready to play.' : 'Preparing audio. You can press Play recording now.')}</p>
    {error && !hasStarted && retryAllowed && <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={retry}>Retry audio</Button>}
  </div>
}
