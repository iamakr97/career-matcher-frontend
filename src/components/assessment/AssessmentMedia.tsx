import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { safeMediaUrl } from '@/lib/assessment-contract'
import { assessmentMediaIdentity, preparedMediaSource } from '@/lib/assessment-media'
import type { AssessmentMediaDto } from '@/types/assessment'

export type MediaReadiness = 'loading' | 'ready' | 'failed'
export interface AssessmentMediaAvailability { media: AssessmentMediaDto; resourceIdentity: string; issuedResourceUrl: string; renderedSourceUrl: string; renderAttempt: number; readiness: MediaReadiness }
interface Props { media: AssessmentMediaDto; onAvailability: (id: string, ready: boolean, readiness: MediaReadiness) => void; onResourceAvailability?: (availability: AssessmentMediaAvailability) => void; onIntrinsicSize?: (media: AssessmentMediaDto, resourceIdentity: string, width: number, height: number) => void; variant?: 'stimulus' | 'comparison' | 'option' | 'icon' | 'activity' | 'visual-option' | 'chc-stimulus' | 'chc-option'; alt?: string; position?: 'left' | 'center' | 'right'; retryable?: boolean; retryDisabled?: boolean }
export const AssessmentMedia = ({ media, onAvailability, onResourceAvailability, onIntrinsicSize, variant = 'stimulus', alt, position, retryable = true, retryDisabled = false }: Props) => {
  const resource = assessmentMediaIdentity(media)
  const [load, setLoad] = useState({ resource, fallback: false, failed: false, attempt: 0 })
  const active = load.resource === resource ? load : { resource, fallback: false, failed: false, attempt: 0 }
  const prepared = preparedMediaSource(media)
  const source = active.fallback && media.fallback ? media.fallback : media
  const sourceUrl = active.fallback ? source.url : prepared ?? source.url
  const sourceIdentity = `${resource}:${sourceUrl}:${active.attempt}`
  const generation = useRef(sourceIdentity)
  const renderAttempt = useRef(0)
  const callback = useRef(onAvailability)
  const resourceCallback = useRef(onResourceAvailability)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useLayoutEffect(() => { if (generation.current !== sourceIdentity) { generation.current = sourceIdentity; renderAttempt.current += 1 } }, [sourceIdentity])
  useEffect(() => { callback.current = onAvailability }, [onAvailability])
  useEffect(() => { resourceCallback.current = onResourceAvailability }, [onResourceAvailability])
  const notify = useCallback((readiness: MediaReadiness) => {
    callback.current(media.mediaId, readiness === 'ready', readiness)
    resourceCallback.current?.({ media, resourceIdentity: resource, issuedResourceUrl: media.url, renderedSourceUrl: sourceUrl, renderAttempt: renderAttempt.current, readiness })
  }, [media, resource, sourceUrl])
  const nonRenderable = !(prepared || safeMediaUrl(sourceUrl)) || active.failed
  useEffect(() => { if (nonRenderable && generation.current === sourceIdentity) notify('failed') }, [nonRenderable, notify, sourceIdentity])
  const fail = () => {
    if (!mounted.current || generation.current !== sourceIdentity) return
    if (!active.fallback && media.fallback && safeMediaUrl(media.fallback.url)) setLoad({ ...active, fallback: true })
    else setLoad({ ...active, failed: true })
  }
  const retry = () => { setLoad({ resource, fallback: false, failed: false, attempt: active.attempt + 1 }); notify('loading') }
  if (nonRenderable) return <span role="alert" className="inline-flex items-center gap-2 text-xs text-destructive">Media unavailable {retryable && active.attempt < 1 && <Button type="button" variant="outline" size="sm" disabled={retryDisabled} onClick={retry}>Retry media</Button>}</span>
  const label = alt ?? media.altText ?? 'Assessment media'
  const size = variant === 'icon' ? 'mx-auto size-8 shrink-0 object-contain sm:size-12' : variant === 'option' ? 'mx-auto h-auto max-h-36 max-w-full object-contain' : variant === 'comparison' ? 'mx-auto h-auto max-h-40 w-full object-contain sm:max-h-56' : variant === 'activity' ? 'hero-media mx-auto h-auto max-h-[330px] w-full object-contain' : variant === 'visual-option' ? 'mx-auto h-auto max-h-[190px] max-w-full object-contain' : variant === 'chc-stimulus' ? 'chc-stimulus-media block h-auto max-h-[300px] w-full object-contain' : variant === 'chc-option' ? 'block h-auto max-h-28 w-auto max-w-full object-contain' : 'h-auto max-h-72 max-w-full object-contain'
  const key = `${media.mediaId}:${sourceUrl}:${active.attempt}`
  if (source.mediaType === 'image' || source.mediaType === 'svg') return <img key={key} src={sourceUrl} alt={label} style={position ? { objectPosition: position } : undefined} onLoad={(event) => { const element = event.currentTarget; if (generation.current === sourceIdentity) onIntrinsicSize?.(media, resource, element.naturalWidth, element.naturalHeight); void element.decode().then(() => { window.requestAnimationFrame(() => { if (!mounted.current || generation.current !== sourceIdentity || !element.isConnected || new URL(element.currentSrc, window.location.href).href !== new URL(sourceUrl, window.location.href).href) return; notify('ready') }) }).catch(() => { if (generation.current === sourceIdentity) fail() }) }} onError={fail} className={size} />
  if (source.mediaType === 'audio') return <audio key={key} src={sourceUrl} controls onLoadedData={() => { if (generation.current === sourceIdentity) notify('ready') }} onError={fail} aria-label={label} className="max-w-full" />
  return <video key={key} src={sourceUrl} controls onLoadedData={() => { if (generation.current === sourceIdentity) notify('ready') }} onError={fail} aria-label={label} className="max-h-72 max-w-full" />
}
