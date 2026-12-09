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
export const chcVisibleTokens = (step: AssessmentPerformanceStepDto): string[] => {
  if (['hide', 'retention', 'playback'].includes(step.event) || step.exposureGap) return []
  const s = step.stimulus
  if (!s) return step.event === 'response' || step.event === 'practice' || step.event === 'interference' ? step.responseTokens ?? [] : []
  const currentPhase = ['study', 'cue', 'interference', 'presentation', 'response', 'practice'].includes(step.event)
  const visibleComposite = !!(s.current || s.currentEvent?.token) && !!(s.media || s.tokenMedia)
  const current = currentPhase ? [s.cue, visibleComposite ? undefined : s.current, visibleComposite ? undefined : s.currentEvent?.token].filter((token): token is string => !!token) : []
  if (step.event === 'study') {
    const row = step.phase === 'study_row_A' ? s.rowA ?? [] : step.phase === 'study_row_B' ? s.rowB ?? [] : [...(s.rowA ?? []), ...(s.rowB ?? [])]
    const direct = !s.current && !s.currentEvent && !visibleComposite ? [...(s.tokens ?? []), ...(s.numberTokens?.map(String) ?? [])] : []
    return [...current, ...direct, ...row, ...(s.studyPairs?.flatMap((pair) => [pair.cue, pair.target, ...(pair.targetSequence ?? [])]) ?? [])].filter((token): token is string => !!token)
  }
  if (['response', 'practice'].includes(step.event)) {
    const graphicalResponse = step.questionType !== 'ordered_position_sequence' && step.responseKind !== 'cell' && step.responseKind !== 'cell_set'
    const sample = !visibleComposite && ['presentation', 'response', 'practice'].includes(step.event) ? [s.sample, s.candidate] : []
    return [...current, ...sample.filter((token): token is string => !!token), ...(graphicalResponse ? step.responseTokens ?? [] : [])]
  }
  if (step.event === 'interference') return [...current, ...(!s.current && !s.currentEvent && !visibleComposite ? s.tokens ?? [] : [])]
  if (step.event === 'presentation' || step.event === 'cue') {
    const direct = !s.current && !s.currentEvent && !visibleComposite ? [...(s.tokens ?? []), ...(s.numberTokens?.map(String) ?? [])] : []
    const rows = step.event === 'presentation' && !visibleComposite ? [...(s.rowA ?? []), ...(s.rowB ?? []), ...(s.cells ?? [])] : []
    const sample = step.event === 'presentation' && !visibleComposite ? [s.sample, s.candidate] : []
    return [...current, ...direct, ...rows, ...sample.filter((token): token is string => !!token)]
  }
  return []
}
export const chcVisibleStimulusTokens = (step: AssessmentPerformanceStepDto): string[] => {
  if (['hide', 'retention', 'playback'].includes(step.event) || step.exposureGap) return []
  const s = step.stimulus
  if (!s) return []
  const currentToken = s.currentEvent?.token ?? s.current
  const currentMedia = s.media ?? s.tokenMedia
  const currentResolution = currentToken ? resolveChcToken(currentToken, step) : { kind: 'unavailable' as const }
  const compositeVisible = !!currentMedia && currentResolution.kind === 'media' && assessmentMediaIdentity(currentResolution.media) === assessmentMediaIdentity(currentMedia)
  const visible: string[] = []
  if (['study', 'cue', 'interference', 'presentation', 'response', 'practice'].includes(step.event)) {
    if (s.cue && !compositeVisible) visible.push(s.cue)
    if (s.currentEvent?.token && !compositeVisible) visible.push(s.currentEvent.token)
    else if (s.current && !compositeVisible) visible.push(s.current)
  }
  if (step.event === 'study') {
    const tokens = s.tokens ?? s.numberTokens?.map(String) ?? []
    if (!s.current && !s.currentEvent && !compositeVisible) visible.push(...tokens)
    if (!compositeVisible && step.phase === 'study_row_A') visible.push(...(s.rowA ?? []))
    else if (!compositeVisible && step.phase === 'study_row_B') visible.push(...(s.rowB ?? []))
    else if (!compositeVisible && !step.phase?.startsWith('study_row_')) visible.push(...(s.rowA ?? []), ...(s.rowB ?? []))
    if (!step.phase?.startsWith('study_row_')) visible.push(...(s.studyPairs?.flatMap((pair) => [pair.cue, pair.target, ...(pair.targetSequence ?? [])].filter((token): token is string => !!token)) ?? []))
  } else if (step.event === 'interference') {
    if (!s.current && !s.currentEvent && !compositeVisible) visible.push(...(s.tokens ?? []))
  } else if (step.event === 'presentation') {
    if (!s.current && !s.currentEvent && !compositeVisible) visible.push(...(s.tokens ?? s.numberTokens?.map(String) ?? []))
    if (!compositeVisible) visible.push(...(s.cells ?? []))
    if (!compositeVisible) visible.push(...(s.sample ? [s.sample] : []), ...(s.candidate ? [s.candidate] : []))
  } else if (['response', 'practice'].includes(step.event)) {
    if (!compositeVisible && s.sample) visible.push(s.sample)
    if (!compositeVisible && s.candidate) visible.push(s.candidate)
  }
  return visible.filter((token) => token.trim().length > 0)
}
export const chcVisibleResponseTokens = (step: AssessmentPerformanceStepDto): string[] => {
  if (!['response', 'practice'].includes(step.event) || step.exposureGap || ['hide', 'retention', 'playback'].includes(step.event)) return []
  if (step.questionType === 'ordered_position_sequence' || step.responseKind === 'cell' || step.responseKind === 'cell_set') return []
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
export const chcStimulusMedia = (step: AssessmentPerformanceStepDto, media: AssessmentMediaDto[]): AssessmentMediaDto[] => {
  if (['hide', 'retention', 'playback'].includes(step.event) || step.exposureGap) return []
  const bound = step.stimulus?.media ?? step.stimulus?.tokenMedia
  const current = bound && !bound.optionId && !['option', 'option_icon', 'option_image', 'palette', 'baseline'].includes(bound.role) && visual(bound) ? [bound] : []
  const useProjected = step.event !== 'acknowledgement'
  const projected = useProjected ? media.filter(stimulus) : []
  const tokens = chcVisibleStimulusTokens(step)
  const tokenMedia = tokens.map((token) => resolveChcToken(token, step)).flatMap((result) => result.kind === 'media' ? [result.media] : [])
  const sampleMedia = step.stimulus?.sample && tokens.includes(step.stimulus.sample) ? step.stimulus.sampleMedia : undefined
  return unique([...projected, ...current, ...(sampleMedia ? [sampleMedia] : []), ...tokenMedia])
}
const requiredStimulusMedia = (step: AssessmentPerformanceStepDto, media: AssessmentMediaDto[]) => {
  const explicitlyBound = new Set([step.stimulus?.media, step.stimulus?.tokenMedia, ...(step.stimulus?.tokenBindings?.map((binding) => binding.media) ?? [])].filter((item): item is AssessmentMediaDto => !!item).map((item) => `${item.mediaId}:${item.url}`))
  return chcStimulusMedia(step, media).filter((item) => item.role !== 'supporting' || explicitlyBound.has(`${item.mediaId}:${item.url}`))
}
export const chcRequiredVisualMedia = (step: AssessmentPerformanceStepDto, presentation: AssessmentPresentationDto, group: AssessmentOptionGroupDto | undefined, showOptions: boolean): AssessmentMediaDto[] => {
  const options = showOptions && group ? choiceMedia({ ...presentation, options: [group] }, group).options.flatMap(({ choice, media }) => media.filter((item) => visual(item) && essentialChoiceOption(choice, item))) : []
  const cells = (showOptions || step.event === 'presentation') ? step.stimulus?.cellMediaRows?.flat().filter(visual) ?? [] : []
  const sample = step.stimulus?.sampleMedia && visual(step.stimulus.sampleMedia) && (showOptions || ['presentation', 'study'].includes(step.event)) ? [step.stimulus.sampleMedia] : []
  const baseline = ['hide', 'retention', 'playback'].includes(step.event) || step.exposureGap ? [] : presentation.media.filter((item) => !item.optionId && item.role === 'baseline' && visual(item))
  const graphicalResponse = step.event === 'response' && (step.responseKind === 'ordered' || step.responseKind === 'filtered_ordered') && step.questionType !== 'ordered_position_sequence'
  const responseTokens = graphicalResponse ? step.responseTokens ?? [] : []
  const tokenMedia = step.stimulus?.tokenBindings?.filter((binding) => responseTokens.includes(binding.token)).map((binding) => binding.media) ?? []
  return unique([...requiredStimulusMedia(step, presentation.media), ...baseline, ...options, ...cells, ...sample, ...tokenMedia])
}
