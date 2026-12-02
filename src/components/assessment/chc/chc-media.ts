import { choiceMedia } from '@/lib/assessment-media'
import type { AssessmentMediaDto, AssessmentOptionGroupDto, AssessmentPerformanceStepDto, AssessmentPresentationDto } from '@/types/assessment'

const visual = (item: AssessmentMediaDto) => item.mediaType === 'image' || item.mediaType === 'svg'
const stimulus = (item: AssessmentMediaDto) => !item.optionId && (item.role === 'stimulus' || item.role === 'baseline') && visual(item)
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
  const bound = step.stimulus?.media
  const current = bound && !(step.event === 'study' && step.stimulus?.studyPairs?.length) && !bound.optionId && !['option', 'option_icon', 'option_image', 'palette', 'baseline'].includes(bound.role) && visual(bound) ? [bound] : []
  const useProjected = step.event !== 'acknowledgement' && !(step.event === 'study' && step.stimulus?.studyPairs?.length)
  const projected = useProjected ? media.filter(stimulus) : []
  return unique([...projected, ...current])
}
export const chcRequiredVisualMedia = (step: AssessmentPerformanceStepDto, presentation: AssessmentPresentationDto, group: AssessmentOptionGroupDto | undefined, showOptions: boolean): AssessmentMediaDto[] => {
  const options = showOptions && group ? choiceMedia({ ...presentation, options: [group] }, group).options.flatMap(({ media }) => media.filter(visual)) : []
  const cells = (showOptions || step.event === 'presentation') ? step.stimulus?.cellMediaRows?.flat().filter(visual) ?? [] : []
  const sample = step.stimulus?.sampleMedia && visual(step.stimulus.sampleMedia) && (showOptions || ['presentation', 'study'].includes(step.event)) ? [step.stimulus.sampleMedia] : []
  const baseline = presentation.media.filter((item) => !item.optionId && item.role === 'baseline' && visual(item))
  return unique([...chcStimulusMedia(step, presentation.media), ...baseline, ...options, ...cells, ...sample])
}
