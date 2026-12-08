import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Headphones } from 'lucide-react'
import { safeMediaUrl } from '@/lib/assessment-contract'
import { invalidatePreparedMedia, preparedMediaSource } from '@/lib/assessment-media'
import type { AssessmentMediaDto } from '@/types/assessment'
import type { OperationOutcome } from '@/hooks/useAssessmentSession'

export type ChcAudioFailure = { kind: 'recoverable_pre_exposure' | 'exhausted_pre_exposure' | 'post_exposure'; reason: string }
interface Props { currentStep: string; media: AssessmentMediaDto; limit: number; allowReplay: boolean; busy: boolean; guidance?: string; retryAllowed?: boolean; showTextAvailable?: boolean; onShowText?: () => Promise<OperationOutcome>; onCheck?: () => void; onPlayingChange: (playing: boolean) => void; onComplete: (count: number, durationMs: number) => void; onFailure: (failure: ChcAudioFailure) => void }
const LOAD_TIMEOUT_MS = 15000

export const ChcAudio = ({ currentStep, media, limit, allowReplay, busy, guidance, retryAllowed = true, showTextAvailable = false, onShowText, onCheck, onPlayingChange, onComplete, onFailure }: Props) => {
  const audio = useRef<HTMLAudioElement>(null)
  const callbacks = useRef({ onPlayingChange, onComplete, onFailure })
  useEffect(() => { callbacks.current = { onPlayingChange, onComplete, onFailure } }, [onPlayingChange, onComplete, onFailure])
  const startedAt = useRef<number | null>(null)
  const starting = useRef(false)
  const completed = useRef(false)
  const textSelected = useRef(false)
  const failed = useRef(false)
  const mounted = useRef(true)
  const generation = useRef(0)
  const retryBinding = useRef('')
  const retryCount = useRef(0)
  const fallbackAttempted = useRef(false)
  const startTimer = useRef<number | null>(null)
  const [sourceAttempt, setSourceAttempt] = useState(0)
  const [useFallback, setUseFallback] = useState(false)
  const [ready, setReady] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [startingUi, setStartingUi] = useState(false)
  const [hasStarted, setHasStarted] = useState(false)
  const [done, setDone] = useState(false)
  const [textChosen, setTextChosen] = useState(false)
  const [textUncertain, setTextUncertain] = useState(false)
  const [error, setError] = useState('')
  const [elapsed, setElapsed] = useState(0)
  const [duration, setDuration] = useState<number | null>(null)
  const source = useFallback && media.fallback ? media.fallback.url : preparedMediaSource(media) ?? media.url
  const playbackBinding = `${currentStep}:${media.mediaId}:${media.url}:${media.fallback?.url ?? ''}`
  useEffect(() => {
    if (retryBinding.current === playbackBinding) return
    retryBinding.current = playbackBinding
    retryCount.current = 0
  }, [playbackBinding])
  const valid = (useFallback ? media.fallback?.mediaType : media.mediaType) === 'audio' && !!(preparedMediaSource(media) || safeMediaUrl(source)) && limit === 1 && !allowReplay
  const diagnose = (event: string, rejection?: unknown) => {
    if (!import.meta.env.DEV) return
    const element = audio.current
    console.debug('[CHC audio]', { currentStep, mediaId: media.mediaId, url: safeMediaUrl(source) ? source : undefined, readyState: element?.readyState, networkState: element?.networkState, errorCode: element?.error?.code, errorMessage: element?.error?.message, currentSrcPresent: !!element?.currentSrc, playRejection: rejection instanceof Error ? { name: rejection.name, message: rejection.message } : undefined, lastEvent: event })
  }
  const selectAuthorizedFallback = (reason: string) => {
    if (startedAt.current !== null || !media.fallback || media.fallback.mediaType !== 'audio' || !safeMediaUrl(media.fallback.url) || fallbackAttempted.current) return false
    fallbackAttempted.current = true
    if (preparedMediaSource(media)) invalidatePreparedMedia(media)
    generation.current += 1
    if (startTimer.current !== null) window.clearTimeout(startTimer.current)
    startTimer.current = null
    failed.current = false
    starting.current = false
    setStartingUi(false)
    setReady(false)
    setError('')
    setUseFallback(true)
    setSourceAttempt((value) => value + 1)
    diagnose(`switching to authorized fallback after ${reason}`)
    return true
  }
  const fail = (reason: string) => {
    if (!mounted.current || failed.current || completed.current || textSelected.current) return
    if (selectAuthorizedFallback(reason)) return
    diagnose(reason)
    failed.current = true
    audio.current?.pause()
    if (startTimer.current !== null) window.clearTimeout(startTimer.current)
    starting.current = false
    setStartingUi(false)
    setPlaying(false)
    setError(startedAt.current === null ? 'Audio could not load.' : 'Playback was interrupted.')
    callbacks.current.onPlayingChange(false)
    callbacks.current.onFailure(startedAt.current !== null
      ? { kind: 'post_exposure', reason }
      : retryAllowed && retryCount.current < 1
        ? { kind: 'recoverable_pre_exposure', reason }
        : { kind: 'exhausted_pre_exposure', reason })
  }
  const failRef = useRef(fail)
  useEffect(() => { failRef.current = fail })
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => { if (!valid) failRef.current('invalid audio source') }, [valid, sourceAttempt, source])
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
  const play = async () => {
    const element = audio.current
    if (!element || !valid || busy || starting.current || playing || completed.current || failed.current || textSelected.current) return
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
    if (startedAt.current !== null || starting.current || busy || !failed.current || retryCount.current >= 1) return
    if (preparedMediaSource(media)) invalidatePreparedMedia(media)
    retryCount.current += 1
    fallbackAttempted.current = false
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
  const selectText = async () => {
    if (startedAt.current !== null || starting.current || completed.current || textSelected.current || textUncertain || busy || !onShowText) return
    textSelected.current = true
    generation.current += 1
    if (startTimer.current !== null) window.clearTimeout(startTimer.current)
    audio.current?.pause()
    setTextChosen(true)
    let outcome: OperationOutcome
    try { outcome = await onShowText() } catch { outcome = 'uncertain' }
    if (mounted.current && (outcome === 'rejected' || outcome === 'not_sent')) {
      textSelected.current = false
      setTextChosen(false)
      setError('Text mode was not opened. You can try again or check the current state.')
    }
    if (mounted.current && outcome === 'uncertain') { setTextUncertain(true); setError('Text mode could not be confirmed. Check the current state.') }
  }
  const mediaError = () => {
    if (textSelected.current) return
    fail('media error')
  }
  const finish = () => {
    if (!mounted.current || completed.current || failed.current || textSelected.current || startedAt.current === null) return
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
  if (!valid) return <div role="alert" className="audio-player"><p>Audio is unavailable for this activity.</p>{showTextAvailable && onShowText && <Button type="button" variant="outline" disabled={busy || textChosen} onClick={() => void selectText()}>Show Text</Button>}{textUncertain && onCheck && <Button type="button" variant="outline" onClick={onCheck}>Check current state</Button>}</div>
  return <div className="audio-player" aria-label="Listening activity">
    <audio ref={audio} key={`${media.mediaId}:${source}:${sourceAttempt}`} src={source} preload="auto" aria-label="Assessment audio" onLoadedMetadata={(event) => { diagnose('loadedmetadata'); const value = event.currentTarget.duration; if (Number.isFinite(value) && value > 0) setDuration(value) }} onLoadedData={() => { diagnose('loadeddata'); setReady(true) }} onCanPlay={() => { diagnose('canplay'); setReady(true) }} onPlaying={() => { if (completed.current || failed.current) return; diagnose('playing'); if (startTimer.current !== null) window.clearTimeout(startTimer.current); if (startedAt.current === null) { startedAt.current = performance.now(); setHasStarted(true) } starting.current = false; setStartingUi(false); setPlaying(true); callbacks.current.onPlayingChange(true) }} onWaiting={() => { if (startedAt.current !== null && !completed.current) fail('playback waiting'); else diagnose('waiting before playback') }} onStalled={() => { if (startedAt.current !== null && !completed.current) fail('playback stalled'); else diagnose('stalled before playback') }} onEnded={finish} onPause={() => { if (startedAt.current !== null && !completed.current && !failed.current && !audio.current?.ended) fail('unexpected pause') }} onError={mediaError} />
    <div className="intro-mark"><Headphones className="ico" aria-hidden="true" /></div><h2>Listen carefully</h2>{guidance && <p className="audio-guidance">{guidance}</p>}
    <div className="flex flex-wrap justify-center gap-2"><Button type="button" className="btn" disabled={busy || startingUi || playing || done || !!error && !error.startsWith('Text mode') || !ready || textChosen} onClick={() => void play()}>{playing ? 'Listening…' : done ? 'Listened' : startingUi ? 'Starting…' : 'Play recording'}</Button>{showTextAvailable && onShowText && <Button type="button" variant="outline" disabled={busy || startingUi || playing || hasStarted || done || textChosen} onClick={() => void selectText()}>Show Text</Button>}</div>
    <div role="progressbar" aria-label="Audio progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={duration ? Math.min(100, Math.round(elapsed / duration * 100)) : 0} className="audio-progress"><i style={{ width: duration ? `${Math.min(100, elapsed / duration * 100)}%` : '0%' }} /></div>
    <div className="audio-time"><span>{Math.floor(elapsed / 60)}:{String(Math.floor(elapsed % 60)).padStart(2, '0')}</span><span>{duration !== null ? `${Math.floor(duration / 60)}:${String(Math.floor(duration % 60)).padStart(2, '0')}` : '—'}</span></div>
    {(error || !ready) && <p role={error ? 'alert' : 'status'} className="small">{error || 'Preparing audio…'}</p>}
    {error && !hasStarted && retryAllowed && retryCount.current < 1 && <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={retry}>Retry audio</Button>}
    {textUncertain && onCheck && <Button type="button" variant="outline" onClick={onCheck}>Check current state</Button>}
  </div>
}
