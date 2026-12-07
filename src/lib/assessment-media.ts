import type { AssessmentMediaDto, AssessmentOptionGroupDto, AssessmentPresentationDto, AssessmentQuestionDto } from '@/types/assessment'
import { safeMediaUrl } from '@/lib/assessment-contract'

// These resources belong to the currently issued question or activity batch.
// A complete local blob avoids a second primary request after a fallback was prepared.
const prepared = new Map<string, { source: string; resource: string }>()
const owners = new Map<string, number>()
const releases = new Map<string, number>()
export const preparedMediaSource = (media: AssessmentMediaDto) => prepared.get(media.url)?.source
export const invalidatePreparedMedia = (media: AssessmentMediaDto) => {
  const entry = prepared.get(media.url)
  if (!entry) return
  prepared.delete(media.url)
  window.clearTimeout(releases.get(media.url) ?? 0)
  releases.delete(media.url)
  URL.revokeObjectURL(entry.resource)
}
export const acquirePreparedMedia = (media: AssessmentMediaDto[]) => {
  for (const url of new Set(media.map((item) => item.url))) {
    const release = releases.get(url)
    if (release !== undefined) { window.clearTimeout(release); releases.delete(url) }
    owners.set(url, (owners.get(url) ?? 0) + 1)
  }
}
export const retainPreparedMedia = (media: AssessmentMediaDto, source: string, resource: string) => {
  const previous = prepared.get(media.url)
  if (previous) { URL.revokeObjectURL(resource); return }
  prepared.set(media.url, { source, resource })
}
export const releasePreparedMedia = (media: AssessmentMediaDto[]) => {
  for (const url of new Set(media.map((item) => item.url))) {
    const remaining = (owners.get(url) ?? 1) - 1
    if (remaining > 0) { owners.set(url, remaining); continue }
    owners.delete(url)
    releases.set(url, window.setTimeout(() => {
      releases.delete(url)
      if (owners.has(url)) return
      const entry = prepared.get(url)
      if (entry) URL.revokeObjectURL(entry.resource)
      prepared.delete(url)
    }, 0))
  }
}

const optionRole = (item: AssessmentMediaDto) => item.role === 'option_icon' || item.role === 'option_image' || item.role === 'option'
export const assessmentMediaIdentity = (item: AssessmentMediaDto) => `${item.mediaId}:${item.mediaType}:${item.url}:${item.fallback?.mediaType ?? ''}:${item.fallback?.url ?? ''}`
export const essentialChoiceStimulus = (question: AssessmentQuestionDto, _media: AssessmentMediaDto) => question.interaction.kind === 'choice'
export const essentialChoiceOption = (choice: AssessmentOptionGroupDto['choices'][number], _media: AssessmentMediaDto) => !choice.text?.trim() && !choice.value?.trim() && !choice.pair?.length && !choice.values?.length
export const essentialChoiceMedia = (question: AssessmentQuestionDto): AssessmentMediaDto[] => {
  if (question.interaction.kind !== 'choice') return []
  const interaction = question.interaction
  const group = question.presentation.options.find((item) => item.groupId === interaction.optionGroupId)
  if (!group) return []
  const resolved = choiceMedia(question.presentation, group)
  const stimulus = resolved.stimulus.filter((item) => item.role !== 'supporting' && essentialChoiceStimulus(question, item))
  const options = resolved.options.flatMap(({ choice, media }) => media.filter((item) => essentialChoiceOption(choice, item)))
  const seen = new Set<string>()
  return [...stimulus, ...options].filter((item) => {
    const key = assessmentMediaIdentity(item)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
export const choiceMediaFailureResources = (question: AssessmentQuestionDto): AssessmentMediaDto[] => {
  if (question.interaction.kind !== 'choice') return []
  const interaction = question.interaction
  const group = question.presentation.options.find((item) => item.groupId === interaction.optionGroupId)
  if (!group) return []
  const resolved = choiceMedia(question.presentation, group)
  const stimulus = resolved.stimulus.filter((item) => item.role !== 'supporting' && essentialChoiceStimulus(question, item))
  const options = resolved.options.flatMap(({ choice, media }) => {
    const hasText = !!(choice.text?.trim() || choice.value?.trim() || choice.pair?.length || choice.values?.length)
    return hasText ? [] : media.filter((item) => essentialChoiceOption(choice, item))
  })
  const keys = new Set([...stimulus, ...options].map(assessmentMediaIdentity))
  return essentialChoiceMedia(question).filter((item) => keys.has(assessmentMediaIdentity(item)))
}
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

export const choicePresentationKind = (question: AssessmentQuestionDto, group: AssessmentOptionGroupDto): 'scale' | 'cards' | 'comparison' | 'compact' | 'list' => {
  const layout = group.layout ?? question.presentation.layout
  const interaction = question.interaction
  if (interaction.kind !== 'choice') return 'list'
  if (interaction.responseFamily === 'barrier_impact') return 'list'
  if (layout === 'option_cards' || layout === 'image_cards') return 'cards'
  if (layout === 'image_comparison' || interaction.responseFamily === 'picture_comparison') return 'comparison'
  const labels = group.choices.map((choice) => choice.text?.trim() || choice.value?.trim() || '')
  const longChoice = labels.some((label) => label.length > 40 || label.split(/\s+/).length > 6)
  if (['agreement', 'frequency', 'feeling_intensity', 'functioning_degree', 'future_expectation', 'NEEDS_5', 'REASONS_4', 'confidence_5', 'expectation_5', 'intention_5'].includes(interaction.responseFamily) && group.choices.length > 1 && !longChoice) return 'scale'
  if (layout === 'option_list' && choiceMedia(question.presentation, group).options.every(({ media }) => media.some((item) => item.role === 'option_icon'))) return 'scale'
  if (layout === 'option_list' && group.choices.length >= 2 && group.choices.length <= 5 && labels.every((label) => label.length > 0 && label.length <= 18 && label.split(/\s+/).length <= 3) && choiceMedia(question.presentation, group).options.every(({ media }) => media.length === 0)) return 'compact'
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

