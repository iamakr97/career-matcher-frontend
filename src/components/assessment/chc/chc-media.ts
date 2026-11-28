import { choiceMedia } from '@/lib/assessment-media'
import type { AssessmentMediaDto, AssessmentOptionGroupDto, AssessmentPerformanceStepDto, AssessmentPresentationDto } from '@/types/assessment'

const visual = (item: AssessmentMediaDto) => item.mediaType === 'image' || item.mediaType === 'svg'
const stimulus = (item: AssessmentMediaDto) => !item.optionId && item.role === 'stimulus' && visual(item)
const unique = (entries: AssessmentMediaDto[]) => {
  const ids = new Set<string>()
  const urls = new Set<string>()
  return entries.filter((item) => {
    if (ids.has(item.mediaId) || urls.has(item.url)) return false
    ids.add(item.mediaId)
    urls.add(item.url)
    return true
  })
}
export const chcStimulusMedia = (step: AssessmentPerformanceStepDto, media: AssessmentMediaDto[]): AssessmentMediaDto[] => {
  if (['hide', 'retention', 'playback'].includes(step.event) || step.exposureGap) return []
  if (step.event === 'acknowledgement') return []
  const bound = step.stimulus?.media
  const current = bound && !bound.optionId && !['option', 'option_icon', 'option_image', 'palette', 'baseline'].includes(bound.role) && visual(bound) ? [bound] : []
  return unique([...media.filter(stimulus), ...current])
}
export const chcRequiredVisualMedia = (step: AssessmentPerformanceStepDto, presentation: AssessmentPresentationDto, group: AssessmentOptionGroupDto | undefined, showOptions: boolean): AssessmentMediaDto[] => {
  const options = showOptions && group ? choiceMedia({ ...presentation, options: [group] }, group).options.flatMap(({ media }) => media.filter(visual)) : []
  return unique([...chcStimulusMedia(step, presentation.media), ...options])
}
