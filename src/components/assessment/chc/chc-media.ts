import { choiceMedia, essentialChoiceOption } from '@/lib/assessment-media'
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
  const graphicalFamily = !!step && ['picture_pattern_selection', 'shape_spatial', 'learn_remember'].includes(step.responseFamily)
  if (graphicalFamily && /^(?:star|square|triangle|circle|diamond|striped|dotted)(?:[_ -].*)?$/i.test(token.trim())) return { kind: 'unavailable' }
  if (token.includes('_') || /\.(?:svg|png|jpe?g|webp)$/i.test(token)) return { kind: 'unavailable' }
  return { kind: 'text', text: token }
}
export const chcResponseCompositeArtwork = (step: AssessmentPerformanceStepDto, media: AssessmentMediaDto[], showOptions: boolean): AssessmentMediaDto[] => {
  if (!showOptions || !['presentation', 'response', 'practice'].includes(step.event)) return []
  return media.filter((item) => !item.optionId && ['option', 'option_image'].includes(item.role) && visual(item))
}
export const chcVisibleTokens = (step: AssessmentPerformanceStepDto): string[] => {
  if (['hide', 'retention', 'playback'].includes(step.event) || step.exposureGap) return []
  const s = step.stimulus
  if (!s) return step.event === 'response' || step.event === 'practice' || step.event === 'interference' ? step.responseTokens ?? [] : []
  const current = [s.cue, s.current, s.currentEvent?.token, s.sample, s.candidate].filter((token): token is string => !!token)
  if (step.event === 'study') {
    const row = step.phase === 'study_row_A' ? s.rowA ?? [] : step.phase === 'study_row_B' ? s.rowB ?? [] : [...(s.rowA ?? []), ...(s.rowB ?? [])]
    return [...current, ...(s.tokens ?? []), ...(s.numberTokens?.map(String) ?? []), ...row, ...(s.studyPairs?.flatMap((pair) => [pair.cue, pair.target, ...(pair.targetSequence ?? [])]) ?? [])].filter((token): token is string => !!token)
  }
  if (['response', 'practice', 'interference'].includes(step.event)) return [...current, ...(step.event === 'interference' ? s.tokens ?? [] : []), ...(step.responseTokens ?? [])]
  if (step.event === 'presentation' || step.event === 'cue') return [...current, ...(s.tokens ?? []), ...(s.numberTokens?.map(String) ?? []), ...(s.rowA ?? []), ...(s.rowB ?? [])]
  return []
}
const stimulus = (item: AssessmentMediaDto) => !item.optionId && ['stimulus', 'supporting', 'baseline', 'option', 'option_image'].includes(item.role) && visual(item)
const unique = (entries: AssessmentMediaDto[]) => {
  const bindings = new Set<string>()
  return entries.filter((item) => {
    const key = `${item.mediaId}:${item.mediaType}:${item.url}:${item.fallback?.url ?? ''}`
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
  const tokens = chcVisibleTokens(step)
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
  const responseTokens = showOptions ? step.responseTokens ?? [] : []
  const tokenMedia = step.stimulus?.tokenBindings?.filter((binding) => responseTokens.includes(binding.token)).map((binding) => binding.media) ?? []
  return unique([...requiredStimulusMedia(step, presentation.media), ...baseline, ...options, ...cells, ...sample, ...tokenMedia])
}
