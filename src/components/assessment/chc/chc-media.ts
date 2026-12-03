import { choiceMedia } from '@/lib/assessment-media'
import type { AssessmentMediaDto, AssessmentOptionGroupDto, AssessmentPerformanceStepDto, AssessmentPresentationDto } from '@/types/assessment'

const visual = (item: AssessmentMediaDto) => item.mediaType === 'image' || item.mediaType === 'svg'
const stimulus = (item: AssessmentMediaDto) => !item.optionId && ['stimulus', 'supporting', 'baseline'].includes(item.role) && visual(item)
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
  const current = bound && !(step.event === 'study' && step.stimulus?.studyPairs?.length) && !(bound.mediaId === step.stimulus?.tokenMedia?.mediaId && bound.url === step.stimulus?.tokenMedia?.url) && !bound.optionId && !['option', 'option_icon', 'option_image', 'palette', 'baseline'].includes(bound.role) && visual(bound) ? [bound] : []
  const useProjected = step.event !== 'acknowledgement' && !(step.event === 'study' && step.stimulus?.studyPairs?.length)
  const projected = useProjected ? media.filter(stimulus) : []
  const rowTokens = step.phase === 'study_row_A' ? step.stimulus?.rowA ?? [] : step.phase === 'study_row_B' ? step.stimulus?.rowB ?? [] : [...(step.stimulus?.rowA ?? []), ...(step.stimulus?.rowB ?? [])]
  const tokens = [step.stimulus?.current, step.stimulus?.currentEvent?.token, ...(step.stimulus?.tokens ?? []), ...rowTokens, ...(step.stimulus?.studyPairs?.flatMap((pair) => [pair.cue, pair.target, ...(pair.targetSequence ?? [])]) ?? [])].filter((token): token is string => !!token)
  const tokenMedia = step.stimulus?.tokenBindings?.filter((binding) => tokens.includes(binding.token)).map((binding) => binding.media) ?? []
  return unique([...projected.filter((item) => !(item.mediaId === step.stimulus?.tokenMedia?.mediaId && item.url === step.stimulus?.tokenMedia?.url)), ...current, ...tokenMedia])
}
export const chcRequiredVisualMedia = (step: AssessmentPerformanceStepDto, presentation: AssessmentPresentationDto, group: AssessmentOptionGroupDto | undefined, showOptions: boolean): AssessmentMediaDto[] => {
  const options = showOptions && group ? choiceMedia({ ...presentation, options: [group] }, group).options.flatMap(({ media }) => media.filter(visual)) : []
  const cells = (showOptions || step.event === 'presentation') ? step.stimulus?.cellMediaRows?.flat().filter(visual) ?? [] : []
  const sample = step.stimulus?.sampleMedia && visual(step.stimulus.sampleMedia) && (showOptions || ['presentation', 'study'].includes(step.event)) ? [step.stimulus.sampleMedia] : []
  const baseline = ['hide', 'retention', 'playback'].includes(step.event) || step.exposureGap ? [] : presentation.media.filter((item) => !item.optionId && item.role === 'baseline' && visual(item))
  const responseTokens = showOptions ? step.responseTokens ?? [] : []
  const tokenMedia = step.stimulus?.tokenBindings?.filter((binding) => responseTokens.includes(binding.token)).map((binding) => binding.media) ?? []
  return unique([...chcStimulusMedia(step, presentation.media), ...baseline, ...options, ...cells, ...sample, ...tokenMedia])
}
