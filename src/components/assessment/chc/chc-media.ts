import { choiceMedia } from '@/lib/assessment-media'
import type { AssessmentMediaDto, AssessmentOptionGroupDto, AssessmentPerformanceStepDto, AssessmentPresentationDto } from '@/types/assessment'

const visual = (item: AssessmentMediaDto) => item.mediaType === 'image' || item.mediaType === 'svg'
const stimulus = (item: AssessmentMediaDto) => !item.optionId && item.role === 'stimulus' && visual(item)
const unique = (entries: AssessmentMediaDto[]) => {
  const bindings = new Set<string>()
  return entries.filter((item) => {
    const key = `${item.mediaId}:${item.url}`
    if (bindings.has(key)) return false
    bindings.add(key)
    return true
  })
}
export const chcStimulusMedia = (step: AssessmentPerformanceStepDto, media: AssessmentMediaDto[]): AssessmentMediaDto[] => {
  if (['hide', 'retention', 'playback'].includes(step.event) || step.exposureGap) return []
  if (step.event === 'acknowledgement') return []
  const bound = step.stimulus?.media
  const current = bound && !bound.optionId && !['option', 'option_icon', 'option_image', 'palette', 'baseline'].includes(bound.role) && visual(bound) ? [bound] : []
  const projected = !current.length && (['study', 'presentation', 'cue'].includes(step.event) || step.event === 'response' && step.timing.studyVisibleDuringResponse) ? media.filter(stimulus) : []
  return unique([...projected, ...current])
}
export const chcRequiredVisualMedia = (step: AssessmentPerformanceStepDto, presentation: AssessmentPresentationDto, group: AssessmentOptionGroupDto | undefined, showOptions: boolean): AssessmentMediaDto[] => {
  const options = showOptions && group ? choiceMedia({ ...presentation, options: [group] }, group).options.flatMap(({ media }) => media.filter(visual)) : []
  return unique([...chcStimulusMedia(step, presentation.media), ...options])
}
