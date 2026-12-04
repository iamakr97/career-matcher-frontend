import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { safeMediaUrl } from '@/lib/assessment-contract'
import { preparedMediaSource } from '@/lib/assessment-media'
import type { AssessmentMediaDto } from '@/types/assessment'

export type MediaReadiness = 'loading' | 'ready' | 'failed'
interface Props { media: AssessmentMediaDto; onAvailability: (id: string, ready: boolean, readiness: MediaReadiness) => void; variant?: 'stimulus' | 'comparison' | 'option' | 'icon' | 'activity' | 'visual-option' | 'chc-stimulus' | 'chc-option'; alt?: string; position?: 'left' | 'center' | 'right'; retryable?: boolean; retryDisabled?: boolean }
export const AssessmentMedia = ({ media, onAvailability, variant = 'stimulus', alt, position, retryable = true, retryDisabled = false }: Props) => {
  const resource = `${media.mediaId}:${media.url}`
  const [load, setLoad] = useState({ resource, fallback: false, failed: false, attempt: 0 })
  const active = load.resource === resource ? load : { resource, fallback: false, failed: false, attempt: 0 }
  const prepared = preparedMediaSource(media)
  const source = active.fallback && media.fallback ? media.fallback : media
  const sourceUrl = prepared ?? source.url
  const callback = useRef(onAvailability)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => { callback.current = onAvailability }, [onAvailability])
  const nonRenderable = !(prepared || safeMediaUrl(sourceUrl)) || active.failed
  useEffect(() => { if (nonRenderable) callback.current(media.mediaId, false, 'failed') }, [resource, sourceUrl, active.attempt, nonRenderable, media.mediaId])
  const fail = () => {
    if (!mounted.current) return
    if (!prepared && !active.fallback && media.fallback && safeMediaUrl(media.fallback.url)) setLoad({ ...active, fallback: true })
    else setLoad({ ...active, failed: true })
  }
  const retry = () => { setLoad({ resource, fallback: false, failed: false, attempt: active.attempt + 1 }); onAvailability(media.mediaId, false, 'loading') }
  if (nonRenderable) return <span role="alert" className="inline-flex items-center gap-2 text-xs text-destructive">Media unavailable {retryable && <Button type="button" variant="outline" size="sm" disabled={retryDisabled} onClick={retry}>Retry media</Button>}</span>
  const label = alt ?? media.altText ?? 'Assessment media'
  const size = variant === 'icon' ? 'mx-auto size-8 shrink-0 object-contain sm:size-12' : variant === 'option' ? 'mx-auto h-auto max-h-36 max-w-full object-contain' : variant === 'comparison' ? 'mx-auto h-auto max-h-40 w-full object-contain sm:max-h-56' : variant === 'activity' ? 'hero-media mx-auto h-auto max-h-[330px] w-full object-contain' : variant === 'visual-option' ? 'mx-auto h-auto max-h-[190px] max-w-full object-contain' : variant === 'chc-stimulus' ? 'chc-stimulus-media block h-auto max-h-[300px] w-full object-contain' : variant === 'chc-option' ? 'block h-auto max-h-28 w-auto max-w-full object-contain' : 'h-auto max-h-72 max-w-full object-contain'
  const key = `${media.mediaId}:${sourceUrl}:${active.attempt}`
  if (source.mediaType === 'image' || source.mediaType === 'svg') return <img key={key} src={sourceUrl} alt={label} style={position ? { objectPosition: position } : undefined} onLoad={(event) => { const element = event.currentTarget; void (prepared ? Promise.resolve() : element.decode()).then(() => { window.requestAnimationFrame(() => { if (!mounted.current || !element.isConnected || element.currentSrc !== sourceUrl) return; const box = element.getBoundingClientRect(); if (box.width > 0 && box.height > 0) callback.current(media.mediaId, true, 'ready'); else fail() }) }).catch(fail) }} onError={fail} className={size} />
  if (source.mediaType === 'audio') return <audio key={key} src={sourceUrl} controls onLoadedData={() => onAvailability(media.mediaId, true, 'ready')} onError={fail} aria-label={label} className="max-w-full" />
  return <video key={key} src={sourceUrl} controls onLoadedData={() => onAvailability(media.mediaId, true, 'ready')} onError={fail} aria-label={label} className="max-h-72 max-w-full" />
}
