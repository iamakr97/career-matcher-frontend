import type { AssessmentMediaDto, AssessmentOptionGroupDto, AssessmentPresentationDto, AssessmentQuestionDto } from '@/types/assessment'
import { safeMediaUrl } from '@/lib/assessment-contract'

// These resources belong to the currently issued question or activity batch.
// A complete local blob avoids a second primary request after a fallback was prepared.
const prepared = new Map<string, { source: string; resource: string }>()
export const preparedMediaSource = (media: AssessmentMediaDto) => prepared.get(media.url)?.source
export const retainPreparedMedia = (media: AssessmentMediaDto, source: string, resource: string) => { prepared.set(media.url, { source, resource }) }
export const releasePreparedMedia = (media: AssessmentMediaDto[]) => {
  for (const item of media) {
    const entry = prepared.get(item.url)
    if (entry) URL.revokeObjectURL(entry.resource)
    prepared.delete(item.url)
  }
}

const optionRole = (item: AssessmentMediaDto) => item.role === 'option_icon' || item.role === 'option_image' || item.role === 'option'
export const choiceMedia = (presentation: AssessmentPresentationDto, group: AssessmentOptionGroupDto) => {
  const options = group.choices.map((choice) => {
    const entries = [choice.media, ...presentation.media.filter((item) => item.optionId === choice.optionId)].filter((item): item is AssessmentMediaDto => !!item && (!item.optionId || item.optionId === choice.optionId))
    const seenIds = new Set<string>()
    const seenUrls = new Set<string>()
    const media = entries.filter((item) => {
      if (seenIds.has(item.mediaId) || seenUrls.has(item.url)) return false
      seenIds.add(item.mediaId)
      seenUrls.add(item.url)
      return true
    })
    return { choice, media }
  })
  const stimulus = presentation.media.filter((item) => !item.optionId && !optionRole(item) && item.role !== 'palette' && item.role !== 'baseline')
  const issuedIds = new Set(group.choices.map((choice) => choice.optionId))
  const orphaned = presentation.media.filter((item) => optionRole(item) && (!item.optionId || !issuedIds.has(item.optionId)))
  return { options, stimulus, orphaned }
}

export const choicePresentationKind = (question: AssessmentQuestionDto, group: AssessmentOptionGroupDto): 'scale' | 'cards' | 'comparison' | 'list' => {
  const layout = group.layout ?? question.presentation.layout
  const interaction = question.interaction
  if (interaction.kind !== 'choice') return 'list'
  if (layout === 'option_cards' || layout === 'image_cards') return 'cards'
  if (layout === 'image_comparison' || interaction.responseFamily === 'picture_comparison') return 'comparison'
  if (['agreement', 'frequency', 'feeling_intensity', 'functioning_degree', 'future_expectation', 'NEEDS_5', 'REASONS_4', 'confidence_5', 'expectation_5', 'intention_5', 'barrier_impact'].includes(interaction.responseFamily) && group.choices.length > 1) return 'scale'
  if (layout === 'option_list' && choiceMedia(question.presentation, group).options.every(({ media }) => media.some((item) => item.role === 'option_icon'))) return 'scale'
  return 'list'
}

const preloadSource = (url: string, mediaType: AssessmentMediaDto['mediaType'], cancelers: Set<() => void>): Promise<{ source: string; resource: string } | null> => new Promise((resolve) => {
  if (!safeMediaUrl(url)) { resolve(null); return }
  let finished = false
  let timeout = 0
  let objectUrl: string | null = null
  const element = new Image()
  const controller = new AbortController()
  const finish = (result: { source: string; resource: string } | null) => {
    if (finished) return
    finished = true
    window.clearTimeout(timeout)
    element.onload = null
    element.onerror = null
    cancelers.delete(cancel)
    if (!result) {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
    resolve(result)
  }
  const onError = () => finish(null)
  const cancel = () => finish(null)
  cancelers.add(cancel)
  timeout = window.setTimeout(onError, 30000)
  void fetch(url, { signal: controller.signal }).then((response) => {
    if (!response.ok) throw new Error('Media unavailable')
    return response.blob()
  }).then((blob) => {
    if (finished) return
    objectUrl = URL.createObjectURL(blob)
    if (mediaType === 'audio' || mediaType === 'video') { finish({ source: objectUrl, resource: objectUrl }); return }
    element.onload = () => { void element.decode().then(() => { if (objectUrl) finish({ source: objectUrl, resource: objectUrl }) }).catch(onError) }
    element.onerror = onError
    element.src = objectUrl
  }).catch(onError)
})

export const preloadMedia = async (media: AssessmentMediaDto, cancelers: Set<() => void>): Promise<boolean> => {
  if (preparedMediaSource(media)) return true
  const primary = await preloadSource(media.url, media.mediaType, cancelers)
  const resolved = primary ?? (media.fallback ? await preloadSource(media.fallback.url, media.fallback.mediaType, cancelers) : null)
  if (resolved) retainPreparedMedia(media, resolved.source, resolved.resource)
  return !!resolved
}

