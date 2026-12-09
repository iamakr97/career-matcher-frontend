import { assessmentMediaIdentity, choiceMedia, essentialChoiceOption } from '@/lib/assessment-media'
import type { AssessmentMediaDto, AssessmentOptionGroupDto, AssessmentPerformanceStepDto, AssessmentPresentationDto } from '@/types/assessment'

const visual = (item: AssessmentMediaDto) => item.mediaType === 'image' || item.mediaType === 'svg'
const authoredGlyphs: Record<string, string> = { wave: '\u223f', fork: '\u22d4', dot_bar: '\u2022\u2501', ring: '\u25ef', double_diamond: '\u25c7\u25c7', cross: '\u2715' }
export type ChcTokenResolution = { kind: 'media'; media: AssessmentMediaDto } | { kind: 'glyph'; glyph: string } | { kind: 'text'; text: string } | { kind: 'unavailable' }
const explicitCurrentMedia = (token: string, step: AssessmentPerformanceStepDto): AssessmentMediaDto | undefined => {
  const s = step.stimulus
  const currentTokens = [s?.current, s?.currentEvent?.token, ...(s?.tokens?.length === 1 ? s.tokens : [])]
  if (!currentTokens.includes(token)) return undefined
  const media = s?.media ?? s?.tokenMedia
  return media && visual(media) ? media : undefined
}
export const resolveChcToken = (token: string, step?: AssessmentPerformanceStepDto): ChcTokenResolution => {
  if (!token.trim()) return { kind: 'unavailable' }
  const bound = step?.stimulus?.tokenBindings?.find((entry) => entry.token === token)?.media
  if (bound && visual(bound)) return { kind: 'media', media: bound }
  const current = step && explicitCurrentMedia(token, step)
  if (current) return { kind: 'media', media: current }
  if (step?.stimulus?.sample === token && step.stimulus.sampleMedia && visual(step.stimulus.sampleMedia)) return { kind: 'media', media: step.stimulus.sampleMedia }
  if (token in authoredGlyphs) return { kind: 'glyph', glyph: authoredGlyphs[token] }
  if (/^\d+(?:\.\d+)?$/.test(token.trim())) return { kind: 'text', text: token }
  if (/\.(?:svg|png|jpe?g|webp)$/i.test(token.trim())) return { kind: 'unavailable' }
  return { kind: 'text', text: token }
}
export const chcResponseCompositeArtwork = (step: AssessmentPerformanceStepDto, media: AssessmentMediaDto[], group: AssessmentOptionGroupDto | undefined, responseControlsRendered: boolean): AssessmentMediaDto[] => {
  if (!group || !responseControlsRendered || !['presentation', 'response', 'practice'].includes(step.event)) return []
  const presentation: AssessmentPresentationDto = { mode: 'mixed', layout: group.layout ?? 'option_list', media, options: [group] }
  const resolved = choiceMedia(presentation, group)
  if (resolved.options.some(({ media }) => media.some(visual))) return []
  const seen = new Set<string>()
  return media.filter((item) => {
    const identity = assessmentMediaIdentity(item)
    if (item.optionId || !['option', 'option_image'].includes(item.role) || !visual(item) || seen.has(identity)) return false
    seen.add(identity)
    return true
  })
}
const compositeVisible = (step: AssessmentPerformanceStepDto, media: AssessmentMediaDto[], group?: AssessmentOptionGroupDto, responseControlsRendered = false) => {
  const s = step.stimulus
  const token = s?.currentEvent?.token ?? s?.current
  const composite = token ? s?.media ?? s?.tokenMedia : undefined
  if (!composite || !visual(composite)) return false
  const identity = assessmentMediaIdentity(composite)
  const explicitlyBound = s?.tokenBindings?.some((binding) => assessmentMediaIdentity(binding.media) === identity) ?? false
  const projected = !explicitlyBound && media.some((item) => assessmentMediaIdentity(item) === identity && stimulus(item) && item.role !== 'baseline')
  const responseOwned = chcResponseCompositeArtwork(step, media, group, responseControlsRendered).some((item) => assessmentMediaIdentity(item) === identity)
  return projected || responseOwned
}
export const chcVisibleStimulusTokens = (step: AssessmentPerformanceStepDto, media: AssessmentMediaDto[] = [], group?: AssessmentOptionGroupDto, responseControlsRendered = false): string[] => {
  if (['hide', 'retention', 'playback'].includes(step.event) || step.exposureGap) return []
  const s = step.stimulus
  if (!s) return []
  const ownsComposite = compositeVisible(step, media, group, responseControlsRendered)
  const visible: string[] = []
  if (['study', 'cue', 'interference', 'presentation', 'response', 'practice'].includes(step.event)) {
    if (s.cue && !ownsComposite) visible.push(s.cue)
    if (s.currentEvent?.token && !ownsComposite) visible.push(s.currentEvent.token)
    else if (s.current && !ownsComposite) visible.push(s.current)
  }
  if (step.event === 'study') {
    const tokens = s.tokens ?? s.numberTokens?.map(String) ?? []
    if (!s.current && !s.currentEvent && !ownsComposite) visible.push(...tokens)
    if (!ownsComposite && step.phase === 'study_row_A') visible.push(...(s.rowA ?? []))
    else if (!ownsComposite && step.phase === 'study_row_B') visible.push(...(s.rowB ?? []))
    if (s.studyPairs) visible.push(...(s.studyPairs.flatMap((pair) => [pair.cue, pair.target, ...(pair.targetSequence ?? [])].filter((token): token is string => !!token))))
  } else if (step.event === 'interference') {
    if (!s.current && !s.currentEvent && !ownsComposite) visible.push(...(s.tokens ?? s.numberTokens?.map(String) ?? []))
  } else if (step.event === 'presentation') {
    if (!s.current && !s.currentEvent && !ownsComposite) visible.push(...(s.tokens ?? s.numberTokens?.map(String) ?? []))
    if (s.rowA && !ownsComposite) visible.push(...s.rowA)
    if (s.rowB && !ownsComposite) visible.push(...s.rowB)
    if (!ownsComposite) visible.push(...(s.cells ?? []))
    if (!ownsComposite) visible.push(...(s.sample ? [s.sample] : []), ...(s.candidate ? [s.candidate] : []))
  } else if (['response', 'practice'].includes(step.event)) {
    if (!ownsComposite && s.sample) visible.push(s.sample)
    if (!ownsComposite && s.candidate) visible.push(s.candidate)
  }
  return visible.filter((token) => token.trim().length > 0)
}
export const chcVisibleResponseTokens = (step: AssessmentPerformanceStepDto, responseControlsRendered = false): string[] => {
  if (!['response', 'practice'].includes(step.event) || step.exposureGap || ['hide', 'retention', 'playback'].includes(step.event)) return []
  if (step.event === 'practice' || step.responseKind === 'option' || step.questionType === 'ordered_position_sequence' || step.responseKind === 'cell' || step.responseKind === 'cell_set') return []
  if (!responseControlsRendered) return []
  if (step.responseKind !== 'ordered' && step.responseKind !== 'filtered_ordered') return []
  if (step.event === 'interference') return []
  return step.responseTokens ?? []
}
const stimulus = (item: AssessmentMediaDto) => !item.optionId && ['stimulus', 'supporting', 'baseline', 'option', 'option_image'].includes(item.role) && visual(item)
const unique = (entries: AssessmentMediaDto[]) => {
  const bindings = new Set<string>()
  return entries.filter((item) => {
    const key = assessmentMediaIdentity(item)
    if (bindings.has(key)) return false
    bindings.add(key)
    return true
  })
}
export const chcStimulusMedia = (step: AssessmentPerformanceStepDto, media: AssessmentMediaDto[], group?: AssessmentOptionGroupDto, responseControlsRendered = false): AssessmentMediaDto[] => {
  if (['hide', 'retention', 'playback'].includes(step.event) || step.exposureGap) return []
  const bound = step.stimulus?.media ?? step.stimulus?.tokenMedia
  const current = bound && !bound.optionId && !['option', 'option_icon', 'option_image', 'palette', 'baseline'].includes(bound.role) && visual(bound) ? [bound] : []
  const useProjected = step.event !== 'acknowledgement'
  const projected = useProjected ? media.filter(stimulus) : []
  const tokens = chcVisibleStimulusTokens(step, media, group, responseControlsRendered)
  const tokenMedia = tokens.map((token) => resolveChcToken(token, step)).flatMap((result) => result.kind === 'media' ? [result.media] : [])
  const sampleMedia = step.stimulus?.sample && tokens.includes(step.stimulus.sample) ? step.stimulus.sampleMedia : undefined
  return unique([...projected, ...current, ...(sampleMedia ? [sampleMedia] : []), ...tokenMedia])
}
const requiredStimulusMedia = (step: AssessmentPerformanceStepDto, media: AssessmentMediaDto[], group?: AssessmentOptionGroupDto, responseControlsRendered = false) => {
  const explicitlyBound = new Set([step.stimulus?.media, step.stimulus?.tokenMedia, ...(step.stimulus?.tokenBindings?.map((binding) => binding.media) ?? [])].filter((item): item is AssessmentMediaDto => !!item).map((item) => `${item.mediaId}:${item.url}`))
  return chcStimulusMedia(step, media, group, responseControlsRendered).filter((item) => item.role !== 'supporting' || explicitlyBound.has(`${item.mediaId}:${item.url}`))
}
export const chcRequiredVisualMedia = (step: AssessmentPerformanceStepDto, presentation: AssessmentPresentationDto, group: AssessmentOptionGroupDto | undefined, showOptions: boolean): AssessmentMediaDto[] => {
  const options = showOptions && group ? choiceMedia({ ...presentation, options: [group] }, group).options.flatMap(({ choice, media }) => media.filter((item) => visual(item) && essentialChoiceOption(choice, item))) : []
  const cells = (showOptions || step.event === 'presentation') ? step.stimulus?.cellMediaRows?.flat().filter(visual) ?? [] : []
  const cellResponse = step.responseKind === 'cell' || step.responseKind === 'cell_set'
  const sampleVisible = step.event === 'presentation' || ['study', 'response', 'practice'].includes(step.event) && !cellResponse || showOptions && cellResponse
  const sample = step.stimulus?.sampleMedia && visual(step.stimulus.sampleMedia) && sampleVisible ? [step.stimulus.sampleMedia] : []
  const baseline = ['hide', 'retention', 'playback'].includes(step.event) || step.exposureGap ? [] : presentation.media.filter((item) => !item.optionId && item.role === 'baseline' && visual(item))
  const graphicalResponse = step.event === 'response' && (step.responseKind === 'ordered' || step.responseKind === 'filtered_ordered') && step.questionType !== 'ordered_position_sequence'
  const responseTokens = graphicalResponse ? step.responseTokens ?? [] : []
  const boundResponseMedia = step.stimulus?.tokenBindings?.filter((binding) => responseTokens.includes(binding.token)).map((binding) => binding.media) ?? []
  return unique([...requiredStimulusMedia(step, presentation.media, group, showOptions && !!group), ...baseline, ...options, ...cells, ...sample, ...boundResponseMedia])
}
