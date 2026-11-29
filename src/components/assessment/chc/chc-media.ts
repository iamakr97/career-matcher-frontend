import { choiceMedia } from '@/lib/assessment-media'
import type { AssessmentMediaDto, AssessmentOptionGroupDto, AssessmentPerformanceStepDto, AssessmentPresentationDto } from '@/types/assessment'

const visual = (item: AssessmentMediaDto) => item.mediaType === 'image' || item.mediaType === 'svg'
const stimulus = (item: AssessmentMediaDto) => !item.optionId && item.role === 'stimulus' && visual(item)
const sheetWidths: Record<string, { width: number; height: number }> = {
  'CHC-GL-MA-06-choices': { width: 560, height: 145 },
  'CHC-GL-MA-08-choices': { width: 560, height: 135 },
  'CHC-GL-MA-10-choices': { width: 600, height: 145 },
  'CHC-GL-MA-12-choices': { width: 560, height: 145 },
}
export const hasChcChoiceSheet = (media: AssessmentMediaDto[]) => media.some((item) => item.mediaId in sheetWidths)
export const chcChoiceSheet = (media: AssessmentMediaDto[], group: AssessmentOptionGroupDto | undefined) => {
  if (!group || group.choices.length !== 4) return null
  if (group.choices.every((choice) => choice.media || media.some((item) => item.optionId === choice.optionId))) return null
  const sheets = media.filter((item) => item.mediaId in sheetWidths && visual(item) && !item.optionId)
  if (sheets.length !== 1) return null
  const labels = group.choices.map((choice) => (choice.text ?? choice.value ?? '').trim().toUpperCase())
  if (new Set(labels).size !== 4 || labels.some((label) => !['A', 'B', 'C', 'D'].includes(label))) return null
  return { media: sheets[0], ...sheetWidths[sheets[0].mediaId] }
}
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
  const projected = useProjected ? media.filter((item) => stimulus(item) && !(item.mediaId in sheetWidths)) : []
  return unique([...projected, ...current])
}
export const chcRequiredVisualMedia = (step: AssessmentPerformanceStepDto, presentation: AssessmentPresentationDto, group: AssessmentOptionGroupDto | undefined, showOptions: boolean): AssessmentMediaDto[] => {
  const options = showOptions && group ? choiceMedia({ ...presentation, options: [group] }, group).options.flatMap(({ media }) => media.filter(visual)) : []
  const sheet = showOptions ? chcChoiceSheet(presentation.media, group)?.media : undefined
  return unique([...chcStimulusMedia(step, presentation.media), ...options, ...(sheet ? [sheet] : [])])
}
