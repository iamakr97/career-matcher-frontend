import type { AssessmentOperationIntent, AssessmentPerformanceActivityStepDto, AssessmentPerformanceStepDto, AssessmentQuestionDto, ChcBatchObservationDto, ChcObservationInputDto, ChcTaskResponse, SubmitResponseDto } from '@/types/assessment'
import { validCreativeObservation, validPisaResponseShape } from '@/lib/pisa-contract'

const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown, max = 4096): value is string => typeof value === 'string' && value.length <= max
const id = (value: unknown): value is string => text(value, 128) && value.length > 0
const integer = (value: unknown, minimum = 0): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum
const duration = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0
const list = (value: unknown, check: (item: unknown) => boolean, max = 256): value is unknown[] => Array.isArray(value) && value.length <= max && value.every((item) => check(item))
const keys = (value: object, allowed: string[]): boolean => Object.keys(value).every((key) => allowed.includes(key))
const optional = (value: unknown, check: (item: unknown) => boolean): boolean => value === undefined || check(value)
const oneOf = (value: unknown, choices: string[]): boolean => typeof value === 'string' && choices.includes(value)
const events = ['acknowledgement', 'presentation', 'practice', 'study', 'hide', 'retention', 'cue', 'interference', 'playback', 'response', 'interruption', 'technical_failure']
const kinds = ['option', 'ordered', 'filtered_ordered', 'unit_stream', 'cell', 'cell_set']
const positionalDomain = (tokens: string[], rows?: number, columns?: number): boolean => {
  if (!tokens.length || tokens.length > 256 || tokens.some((token) => !/^r[1-9]\d*c[1-9]\d*$/.test(token))) return false
  const inferredRows = rows ?? Math.max(...tokens.map((token) => Number(/^r(\d+)c/.exec(token)?.[1])))
  const inferredColumns = columns ?? Math.max(...tokens.map((token) => Number(/c(\d+)$/.exec(token)?.[1])))
  return integer(inferredRows, 1) && integer(inferredColumns, 1) && inferredRows * inferredColumns === tokens.length && tokens.every((token, index) => token === `r${Math.floor(index / inferredColumns) + 1}c${index % inferredColumns + 1}`)
}
const responseDomain = (items: unknown, positional: boolean, rows?: number, columns?: number): boolean => {
  if (!Array.isArray(items) || items.length > 256 || !items.every((item: unknown): item is string => typeof item === 'string' && item.trim().length > 0)) return false
  const tokens: string[] = items
  return new Set(tokens).size === tokens.length && (!positional || positionalDomain(tokens, rows, columns))
}
const resolveStepTiming = (step: AssessmentPerformanceStepDto, boundaryStep: string): { durationMs: number | null; requiresElapsedMs: boolean; sequential: boolean; valid: boolean } => {
  const requiresElapsedMs = step.event === 'response' && step.timing.requiresElapsedMs
  const boundStep = step.stepId ?? boundaryStep
  const exposure = new RegExp(`^${step.phase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:exposure:([1-9]\\d*)$`).exec(boundStep)
  const gap = new RegExp(`^${step.phase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:gap:([1-9]\\d*)$`).exec(boundStep)
  const sequential = step.event === 'study' && (!!exposure || !!gap)
  if (step.event === 'study' && (exposure || gap)) {
    const s = step.stimulus
    const count = Number(!!s?.current) + Number(!!s?.currentEvent) + (s?.tokens?.length ?? 0) + (s?.numberTokens?.length ?? 0) + (s?.highlightOrder?.length ?? 0)
    const blank = !s?.studyText && !s?.studyPairs?.length && !s?.studyFacts?.length && !s?.rowA?.length && !s?.rowB?.length && !s?.media && !s?.optionGroup
    const durationMs = gap ? step.timing.interTokenGapMs : step.timing.perTokenExposureMs
    const gapMatches = (step.exposureGap === true) === Boolean(gap)
    if (!gapMatches && import.meta.env.DEV) console.debug('[CHC step contract]', { field: 'interaction.protocol.exposureGap', currentStep: boundStep, expected: Boolean(gap), received: step.exposureGap })
    const valid = gapMatches && blank && (gap ? count === 0 && durationMs !== null && duration(durationMs) : count === 1 && durationMs !== null && duration(durationMs) && durationMs > 0)
    return { durationMs, requiresElapsedMs, sequential, valid }
  }
  if (step.event === 'study' && (step.exposureGap || /:(?:exposure|gap):/.test(boundStep) || step.taskMode === 'sequence_memory' && (step.stimulus?.tokens?.length ?? 0) > 1 && step.phase === 'study')) return { durationMs: null, requiresElapsedMs, sequential: false, valid: false }
  const durationMs = step.event === 'response' ? step.timing.responseWindowMs : step.event === 'study' ? step.timing.studyExposureMs : step.event === 'retention' ? step.timing.retentionDelayMs : step.event === 'cue' ? step.timing.ruleCueExposureMs : step.event === 'interference' ? step.timing.interferenceDurationMs : null
  const row = step.event === 'study' && (step.phase === 'study_row_A' || step.phase === 'study_row_B')
  const rowValid = !row || durationMs !== null && durationMs > 0 && (step.phase === 'study_row_A' ? !!step.stimulus?.rowA?.length && !step.stimulus.rowB?.length : !!step.stimulus?.rowB?.length && !step.stimulus.rowA?.length)
  return { durationMs, requiresElapsedMs, sequential, valid: rowValid && (durationMs === null || duration(durationMs) && (step.event !== 'response' || durationMs > 0)) && (step.event === 'response' || !step.timing.requiresElapsedMs) && (step.event !== 'response' || durationMs === null || requiresElapsedMs) }
}
export const resolveChcStepTiming = (question: AssessmentQuestionDto, activeStep = question.interaction.kind === 'performance' ? question.interaction.protocol : undefined): { durationMs: number | null; requiresElapsedMs: boolean; sequential: boolean; valid: boolean } => {
  if (question.interaction.kind !== 'performance') return { durationMs: null, requiresElapsedMs: false, sequential: false, valid: false }
  return resolveStepTiming(activeStep ?? question.interaction.protocol, question.currentStep)
}

const optionGroup = (value: unknown, media: (value: unknown) => boolean): boolean => {
  if (!record(value) || !id(value.groupId) || !optional(value.prompt, text) || !list(value.choices, (choice) => record(choice) && id(choice.optionId) && optional(choice.text, text) && optional(choice.value, text) && optional(choice.values, (items) => list(items, text)) && optional(choice.pair, (items) => list(items, text)) && optional(choice.media, media))) return false
  const ids = value.choices.map((choice) => record(choice) ? choice.optionId : null)
  return new Set(ids).size === ids.length
}

export const validChcStep = (value: unknown, media: (value: unknown) => boolean): value is AssessmentPerformanceStepDto => {
  if (!record(value) || !oneOf(value.taskMode, ['static_choice', 'audio_comprehension', 'visual_memory', 'sequence_memory', 'learn_retain_retrieve', 'timed_fluency']) || !oneOf(value.questionType, ['single_select', 'multi_trial_single_select', 'ordered_sequence', 'ordered_position_sequence', 'filtered_ordered_sequence', 'multi_trial_binary', 'multi_trial_multi_select']) || !oneOf(value.responseFamily, ['picture_pattern_selection', 'logic_number_selection', 'shape_spatial', 'picture_memory_order', 'number_letter_memory', 'learn_remember', 'fast_matching', 'words_pictures_listening']) || !id(value.phase) || !oneOf(value.event, events) || !(value.responseKind === null || oneOf(value.responseKind, kinds)) || !(value.unitId === null || id(value.unitId)) || !optional(value.optionGroupId, id) || !(value.unitIndex === null || integer(value.unitIndex, 1)) || !(value.unitCount === null || integer(value.unitCount, 1)) || (value.unitIndex !== null && value.unitCount !== null && value.unitIndex > value.unitCount)) return false
  const timing = value.timing
  if (!record(timing) || typeof timing.requiresElapsedMs !== 'boolean' || !['studyExposureMs', 'perTokenExposureMs', 'interTokenGapMs', 'retentionDelayMs', 'ruleCueExposureMs', 'interferenceDurationMs', 'responseWindowMs', 'interUnitGapMs'].every((key) => timing[key] === null || duration(timing[key])) || !(timing.playbackLimit === null || integer(timing.playbackLimit, 1)) || typeof timing.allowReplay !== 'boolean' || typeof timing.studyVisibleDuringResponse !== 'boolean') return false
  const s = value.stimulus
  if (import.meta.env.DEV && record(s)) {
    const invalidTextArray = ['tokens', 'highlightOrder', 'cells', 'responseCells', 'rowA', 'rowB'].find((key) => s[key] !== undefined && !list(s[key], text))
    if (invalidTextArray) console.debug('[CHC response contract]', { field: `interaction.protocol.stimulus.${invalidTextArray}`, reason: 'Expected an array of at most 256 strings, each at most 4096 characters.' })
  }
  if (s !== undefined && (!record(s) || !['text', 'cue', 'position', 'current', 'sample', 'candidate', 'studyText'].every((key) => optional(s[key], text)) || !optional(s.currentEvent, (event) => record(event) && text(event.channel) && text(event.token)) || !['tokens', 'highlightOrder', 'cells', 'responseCells', 'rowA', 'rowB'].every((key) => optional(s[key], (items) => list(items, text))) || !optional(s.numberTokens, (items) => list(items, (item) => typeof item === 'number' && Number.isFinite(item))) || !optional(s.gridRows, (item) => integer(item, 1)) || !optional(s.gridColumns, (item) => integer(item, 1)) || (s.gridRows !== undefined && s.gridColumns !== undefined && (Number(s.gridRows) * Number(s.gridColumns) > 256 || (Array.isArray(s.cells) && s.cells.length > Number(s.gridRows) * Number(s.gridColumns)))) || !optional(s.cellMediaRows, (rows) => list(rows, (row) => list(row, media))) || !optional(s.tokenMedia, media) || !optional(s.tokenBindings, (bindings) => list(bindings, (binding) => record(binding) && id(binding.token) && media(binding.media)) && new Set(bindings.map((binding) => record(binding) ? binding.token : null)).size === bindings.length) || !optional(s.sampleMedia, media) || !optional(s.studyPairs, (items) => list(items, (pair) => record(pair) && id(pair.cue) && optional(pair.target, text) && optional(pair.targetSequence, (tokens) => list(tokens, text)) && optional(pair.context, text))) || !optional(s.studyFacts, (items) => list(items, (fact) => record(fact) && ['text', 'signal', 'object', 'destination', 'event', 'location'].every((key) => optional(fact[key], text)))) || !optional(s.optionGroup, (group) => optionGroup(group, media)) || !optional(s.media, media))) return false
  if (record(s) && Array.isArray(s.tokenBindings)) {
    const bound = new Set(s.tokenBindings.map((binding) => record(binding) ? binding.token : null))
    const pairTokens = s.tokenMedia && Array.isArray(s.studyPairs) ? s.studyPairs.flatMap((pair) => record(pair) ? [pair.cue, pair.target, ...(Array.isArray(pair.targetSequence) ? pair.targetSequence : [])] : []) : []
    const issued = [s.current, record(s.currentEvent) ? s.currentEvent.token : undefined, ...(Array.isArray(s.tokens) ? s.tokens : []), ...(s.tokenMedia && Array.isArray(s.rowA) ? s.rowA : []), ...(s.tokenMedia && Array.isArray(s.rowB) ? s.rowB : []), ...pairTokens, ...(Array.isArray(value.responseTokens) ? value.responseTokens : [])].filter((token): token is string => typeof token === 'string')
    if (issued.some((token) => !bound.has(token))) return false
  }
  const validTokens = optional(value.responseTokens, (items) => responseDomain(items, value.questionType === 'ordered_position_sequence' && value.responseKind === 'ordered', record(s) && typeof s.gridRows === 'number' ? s.gridRows : undefined, record(s) && typeof s.gridColumns === 'number' ? s.gridColumns : undefined))
  if (!validTokens && import.meta.env.DEV) console.debug('[CHC response contract]', { field: 'interaction.protocol.responseTokens', reason: 'Expected unique, non-empty response tokens within the issued position domain.' })
  return validTokens && optional(value.stepId, id) && optional(value.requiredResponseLength, (item) => integer(item, 1) && item <= 256) && optional(value.practiceCorrectOptionId, id) && (value.practiceCorrectOptionId === undefined || value.event === 'practice') && optional(value.practiceRound, (item) => integer(item, 1)) && optional(value.cellCount, (item) => integer(item, 1) && item <= 256) && optional(value.omissionAllowed, (item) => typeof item === 'boolean') && optional(value.allowRepeatedTokens, (item) => typeof item === 'boolean') && optional(value.exposureGap, (item) => typeof item === 'boolean')
}

const validBatchObservation = (value: unknown): value is ChcBatchObservationDto => record(value) && id(value.stepId) && validChcObservation(Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'stepId')))
const validBatchObservations = (value: unknown): value is ChcBatchObservationDto[] => list(value, validBatchObservation, 256) && value.length > 0 && new Set(value.map((item) => record(item) ? item.stepId : null)).size === value.length
const validBatchMedia = (value: unknown): boolean => {
  if (!record(value) || !id(value.mediaId) || !oneOf(value.mediaType, ['image', 'audio', 'video', 'svg']) || !oneOf(value.role, ['supporting', 'stimulus', 'option_icon', 'option_image', 'option', 'palette', 'baseline']) || !text(value.url) || !optional(value.format, text) || !optional(value.altText, text) || !optional(value.optionId, id)) return false
  const validUrl = (source: unknown): boolean => {
    if (typeof source !== 'string') return false
    try { const url = new URL(source); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && (typeof window === 'undefined' || window.location.protocol !== 'https:' || url.protocol === 'https:') } catch { return false }
  }
  if (!validUrl(value.url)) return false
  return value.fallback === undefined || record(value.fallback) && oneOf(value.fallback.mediaType, ['image', 'audio', 'video', 'svg']) && validUrl(value.fallback.url) && optional(value.fallback.format, text)
}
const validBatchSteps = (steps: unknown): steps is AssessmentPerformanceActivityStepDto[] => Array.isArray(steps) && steps.length > 0 && steps.length <= 256 && steps.every((value) => record(value) && id(value.stepId) && validChcStep(value, validBatchMedia) && record(value.presentation) && Array.isArray(value.presentation.media) && value.presentation.media.every(validBatchMedia) && Array.isArray(value.presentation.options) && value.presentation.options.every((item: unknown) => optionGroup(item, validBatchMedia)) && ['questionText', 'description', 'helperText', 'instructions'].every((key) => optional(value[key], text)))

export const validChcTaskResponse = (value: unknown): value is ChcTaskResponse => {
  if (!record(value)) return false
  if (value.kind === 'option') return keys(value, ['kind', 'optionId']) && id(value.optionId)
  if (value.kind === 'ordered') return keys(value, ['kind', 'tokens']) && list(value.tokens, (item) => item === null || text(item))
  if (value.kind === 'filtered_ordered') return keys(value, ['kind', 'tokens']) && list(value.tokens, text)
  if (value.kind === 'unit_stream') return keys(value, ['kind', 'units']) && list(value.units, validChcUnit)
  if (value.kind === 'cell') return keys(value, ['kind', 'position']) && integer(value.position, 1)
  if (value.kind === 'cell_set') return keys(value, ['kind', 'positions']) && list(value.positions, (item) => integer(item, 1)) && new Set(value.positions).size === value.positions.length
  return false
}

const validChcUnit = (value: unknown): boolean => {
  if (!record(value) || !keys(value, ['unitId', 'state', 'response', 'elapsedMs']) || !id(value.unitId) || !oneOf(value.state, ['submitted', 'omitted', 'not_presented', 'invalid']) || !optional(value.elapsedMs, duration)) return false
  if (value.state !== 'submitted') return value.response === undefined
  const response = value.response
  return record(response) && ((response.kind === 'option' && keys(response, ['kind', 'optionId']) && id(response.optionId)) || (response.kind === 'cell' && keys(response, ['kind', 'position']) && integer(response.position, 1)) || (response.kind === 'cell_set' && keys(response, ['kind', 'positions']) && list(response.positions, (item) => integer(item, 1)) && new Set(response.positions).size === response.positions.length))
}

export const validChcObservation = (value: unknown): value is ChcObservationInputDto => record(value) && keys(value, ['event', 'unitId', 'observedElapsedMs', 'observedDurationMs', 'playbackCount', 'presentationMode', 'practiceRound', 'unitResponse', 'response', 'reason']) && oneOf(value.event, events) && optional(value.unitId, id) && optional(value.observedElapsedMs, duration) && optional(value.observedDurationMs, duration) && optional(value.playbackCount, (item) => integer(item, 1)) && optional(value.presentationMode, (item) => item === 'audio' || item === 'text') && optional(value.practiceRound, (item) => integer(item, 1)) && optional(value.unitResponse, validChcUnit) && optional(value.response, validChcTaskResponse) && optional(value.reason, (item) => text(item, 256))

export const validSubmitPayload = (value: unknown): value is SubmitResponseDto => {
  if (!record(value) || typeof value.attemptId !== 'string' || !/^[a-fA-F0-9]{24}$/.test(value.attemptId) || !id(value.requestId) || [...value.requestId].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127) || !integer(value.expectedStateRevision) || !id(value.step)) return false
  try { if (new TextEncoder().encode(JSON.stringify(value)).length > 1024 * 1024) return false } catch { return false }
  if (value.operation === 'step') return keys(value, ['attemptId', 'requestId', 'expectedStateRevision', 'step', 'operation', 'observation', 'observations']) && (value.observations !== undefined ? !('observation' in value) && validBatchObservations(value.observations) : validChcObservation(value.observation) || validCreativeObservation(value.observation))
  if (value.operation === 'draft') return keys(value, ['attemptId', 'requestId', 'expectedStateRevision', 'step', 'operation', 'response', 'observation']) && record(value.response) && keys(value.response, ['kind', 'output']) && value.response.kind === 'constructed_activity' && validPisaResponseShape(value.response.output) && (value.observation === undefined || validCreativeObservation(value.observation))
  if (value.operation === 'skip') return keys(value, ['attemptId', 'requestId', 'expectedStateRevision', 'step', 'operation', 'reason']) && id(value.reason) && value.reason.length <= 256
  if (value.operation === 'interrupt') return keys(value, ['attemptId', 'requestId', 'expectedStateRevision', 'step', 'operation', 'reason', 'observation']) && id(value.reason) && value.reason.length <= 256 && optional(value.observation, (item) => validChcObservation(item) || validCreativeObservation(item))
  if (value.operation !== 'submit' || !record(value.response)) return false
  if (value.response.kind === 'choice') return keys(value, ['attemptId', 'requestId', 'expectedStateRevision', 'step', 'operation', 'response']) && keys(value.response, ['kind', 'selectedOptionId']) && id(value.response.selectedOptionId)
  if (value.response.kind === 'constructed_activity') return keys(value, ['attemptId', 'requestId', 'expectedStateRevision', 'step', 'operation', 'response', 'observation']) && keys(value.response, ['kind', 'output']) && validPisaResponseShape(value.response.output) && (value.observation === undefined || validCreativeObservation(value.observation))
  if (value.response.kind !== 'performance' || !keys(value.response, ['kind', 'response']) || !validChcTaskResponse(value.response.response)) return false
  return value.observations !== undefined ? keys(value, ['attemptId', 'requestId', 'expectedStateRevision', 'step', 'operation', 'response', 'observations']) && !('observation' in value) && validBatchObservations(value.observations) : keys(value, ['attemptId', 'requestId', 'expectedStateRevision', 'step', 'operation', 'response', 'observation']) && optional(value.observation, validChcObservation)
}

export const validChcIntent = (question: AssessmentQuestionDto, intent: AssessmentOperationIntent): boolean => {
  if (question.interaction.kind !== 'performance') return false
  const step = question.interaction.protocol
  if (!question.allowedOperations.includes(intent.operation) || question.recoveryRequired && intent.operation !== 'interrupt') return false
  const activity = question.interaction.activity?.steps.some((item) => item.event === 'playback' && item.showTextAvailable) ? undefined : question.interaction.activity
  if (activity) {
    if (!validBatchSteps(activity.steps) || activity.boundaryStep !== question.currentStep || activity.steps[0]?.stepId !== activity.boundaryStep) return false
    if (intent.operation === 'interrupt') return id(intent.reason) && (intent.observation === undefined || validChcObservation(intent.observation))
    if (intent.operation === 'step' && 'observations' in intent) return activity.checkpoint === 'practice' && question.allowedOperations.includes('step') && intent.observations.length === activity.steps.length && intent.observations.every((observation, index) => validBatchObservation(observation) && observation.stepId === activity.steps[index]?.stepId && batchObservationMatches(activity.steps[index], observation))
    if (intent.operation === 'submit' && 'observations' in intent) return activity.checkpoint === 'final' && intent.response.kind === 'performance' && question.allowedOperations.includes('submit') && intent.observations.length === activity.steps.length && intent.observations.every((observation, index) => validBatchObservation(observation) && observation.stepId === activity.steps[index]?.stepId && batchObservationMatches(activity.steps[index], observation)) && validBatchResponse(activity.steps, intent.response.response, intent.observations)
    return false
  }
  if ('observations' in intent) return false
  if (intent.operation === 'interrupt') return id(intent.reason) && intent.observation !== undefined && validChcObservation(intent.observation) && intent.observation.event === 'interruption' && keys(intent.observation, ['event', 'unitId', 'observedElapsedMs']) && intent.observation.unitId === (step.unitId ?? undefined)
  if (intent.operation === 'skip') return id(intent.reason)
  const timing = resolveChcStepTiming(question)
  if (!timing.valid) return false
  const group = step.stimulus?.optionGroup ?? question.presentation.options.find((item) => item.groupId === step.optionGroupId)
  const responseValid = (response: unknown): boolean => {
    if (!record(response)) return false
    if (response.kind === 'option') return !!group?.choices.some((choice) => choice.optionId === response.optionId)
    if (response.kind === 'ordered' || response.kind === 'filtered_ordered') {
      if (!Array.isArray(response.tokens) || !step.responseTokens) return false
      const domain = new Set(step.responseTokens)
      const seen = new Set<string>()
      for (const token of response.tokens) {
        if (token === null && response.kind === 'ordered') continue
        if (typeof token !== 'string') return false
        if (!domain.has(token) || (response.kind === 'filtered_ordered' || !step.allowRepeatedTokens) && seen.has(token)) return false
        seen.add(token)
      }
      return true
    }
    if (response.kind === 'cell') {
      const count = step.cellCount ?? 0
      return count > 0 && integer(response.position, 1) && response.position <= count
    }
    if (response.kind === 'cell_set') {
      const count = step.cellCount ?? 0
      return count > 0 && list(response.positions, (position) => integer(position, 1) && position <= count) && new Set(response.positions).size === response.positions.length
    }
    return false
  }
  if (intent.operation === 'submit') {
    if (intent.response.kind !== 'performance' || step.event !== 'response' || step.unitId !== null || step.responseKind !== intent.response.response.kind || !responseValid(intent.response.response)) return false
    const observation = 'observation' in intent ? intent.observation : undefined
    if (!timing.requiresElapsedMs) return observation === undefined && ['option', 'ordered', 'filtered_ordered'].includes(intent.response.response.kind)
    return intent.response.response.kind === 'option' && observation !== undefined && validChcObservation(observation) && keys(observation, ['event', 'observedElapsedMs']) && observation.event === 'response' && duration(observation.observedElapsedMs) && observation.observedElapsedMs > 0
  }
  if (intent.operation !== 'step' || !('event' in intent.observation)) return false
  const observation = intent.observation
  if (!validChcObservation(observation) || observation.event !== step.event || observation.unitId !== (step.unitId ?? undefined)) return false
  if (step.event === 'practice') return keys(observation, ['event', 'unitId', 'practiceRound', 'unitResponse']) && !!step.unitId && step.practiceRound !== undefined && observation.practiceRound === step.practiceRound && observation.unitResponse?.unitId === step.unitId && observation.unitResponse.state === 'submitted' && observation.unitResponse.response?.kind === 'option' && responseValid(observation.unitResponse.response)
  if (step.event === 'playback') return step.timing.playbackLimit === 1 && step.timing.allowReplay === false && (observation.presentationMode === 'text' ? step.showTextAvailable === true && keys(observation, ['event', 'unitId', 'presentationMode']) : keys(observation, ['event', 'unitId', 'playbackCount', 'observedDurationMs']) && observation.playbackCount === 1 && duration(observation.observedDurationMs) && observation.observedDurationMs > 0)
  if (step.event === 'response') {
    const item = observation.unitResponse
    if (!keys(observation, ['event', 'unitId', 'unitResponse', 'observedElapsedMs']) || !step.unitId || !item || item.unitId !== step.unitId || observation.response !== undefined) return false
    if (item.state === 'omitted') {
      if (step.omissionAllowed !== true || item.response !== undefined) return false
    } else if (item.state !== 'submitted' || item.response?.kind !== step.responseKind || !responseValid(item.response)) return false
    return timing.requiresElapsedMs || timing.durationMs !== null ? duration(item.elapsedMs) && item.elapsedMs > 0 && item.elapsedMs === observation.observedElapsedMs : item.elapsedMs === undefined && observation.observedElapsedMs === undefined
  }
  if (step.event === 'interference') return keys(observation, ['event', 'response', 'observedDurationMs']) && step.unitId === null && step.responseKind === 'ordered' && observation.response?.kind === 'ordered' && !!step.responseTokens && observation.response.tokens.length === step.responseTokens.length && observation.response.tokens.every((token) => typeof token === 'string') && responseValid(observation.response) && duration(observation.observedDurationMs) && timing.durationMs !== null && observation.observedDurationMs >= timing.durationMs
  if (!['acknowledgement', 'presentation', 'study', 'hide', 'retention', 'cue'].includes(step.event)) return false
  return timing.durationMs === null ? keys(observation, ['event', 'unitId']) : keys(observation, ['event', 'unitId', 'observedDurationMs']) && duration(observation.observedDurationMs)
}

const batchObservationMatches = (step: AssessmentPerformanceActivityStepDto, observation: ChcBatchObservationDto): boolean => {
  if (step.event !== observation.event || observation.unitId !== (step.unitId ?? undefined)) return false
  const optionalUnit = step.unitId === null ? ['stepId', 'event'] : ['stepId', 'event', 'unitId']
  if (step.event === 'practice') return keys(observation, ['stepId', 'event', 'unitId', 'practiceRound', 'unitResponse']) && !!step.unitId && step.practiceRound !== undefined && observation.practiceRound === step.practiceRound && !!observation.unitResponse && observation.unitResponse.unitId === step.unitId && observation.unitResponse.state === 'submitted' && observation.unitResponse.response?.kind === 'option' && batchResponseValid(step, observation.unitResponse.response)
  if (step.event === 'response' && step.unitId) return keys(observation, ['stepId', 'event', 'unitId', 'unitResponse', 'observedElapsedMs']) && !!observation.unitResponse && observation.unitResponse.unitId === step.unitId && observation.response === undefined && (observation.unitResponse.state === 'omitted' ? step.omissionAllowed === true && observation.unitResponse.response === undefined : observation.unitResponse.state === 'submitted' && observation.unitResponse.response?.kind === step.responseKind && !!observation.unitResponse.response && batchResponseValid(step, observation.unitResponse.response)) && (step.timing.requiresElapsedMs || step.timing.responseWindowMs !== null ? duration(observation.observedElapsedMs) && observation.observedElapsedMs > 0 && observation.unitResponse.elapsedMs === observation.observedElapsedMs : observation.observedElapsedMs === undefined && observation.unitResponse.elapsedMs === undefined)
  if (step.event === 'playback') return keys(observation, ['stepId', 'event', ...(step.unitId === null ? [] : ['unitId']), 'playbackCount', 'observedDurationMs']) && observation.playbackCount === 1 && duration(observation.observedDurationMs) && observation.observedDurationMs > 0
  if (step.event === 'interference') return keys(observation, ['stepId', 'event', 'response', 'observedDurationMs']) && observation.response?.kind === 'ordered' && !!step.responseTokens && observation.response.tokens.length === step.responseTokens.length && observation.response.tokens.every((token) => typeof token === 'string' && step.responseTokens?.includes(token)) && new Set(observation.response.tokens).size === observation.response.tokens.length && duration(observation.observedDurationMs) && step.timing.interferenceDurationMs !== null && observation.observedDurationMs >= step.timing.interferenceDurationMs
  if (step.event === 'response') return keys(observation, [...optionalUnit, 'observedElapsedMs']) && observation.unitResponse === undefined && observation.response === undefined && (step.timing.requiresElapsedMs || step.timing.responseWindowMs !== null ? duration(observation.observedElapsedMs) && observation.observedElapsedMs > 0 : observation.observedElapsedMs === undefined)
  if (['study', 'retention', 'cue'].includes(step.event)) {
    const timing = resolveStepTiming(step, step.stepId)
    if (!timing.valid) return false
    const required = timing.durationMs !== null
    return keys(observation, required ? [...optionalUnit, 'observedDurationMs'] : optionalUnit) && (required ? duration(observation.observedDurationMs) : observation.observedDurationMs === undefined)
  }
  return keys(observation, optionalUnit)
}

const batchResponseValid = (step: AssessmentPerformanceActivityStepDto, response: unknown): boolean => {
  if (!record(response)) return false
  const group = step.stimulus?.optionGroup ?? (step.optionGroupId ? step.presentation.options.find((item) => item.groupId === step.optionGroupId) : step.presentation.options.length === 1 ? step.presentation.options[0] : undefined)
  if (response.kind === 'option') return typeof response.optionId === 'string' && !!group?.choices.some((choice) => choice.optionId === response.optionId)
  if (response.kind === 'cell') return step.cellCount !== undefined && integer(response.position, 1) && response.position <= step.cellCount
  if (response.kind === 'cell_set') { const cellCount = step.cellCount; return cellCount !== undefined && list(response.positions, (position) => integer(position, 1) && position <= cellCount) && new Set(response.positions).size === response.positions.length }
  if (response.kind === 'ordered' || response.kind === 'filtered_ordered') return !!step.responseTokens && Array.isArray(response.tokens) && response.tokens.every((token: unknown) => token === null || typeof token === 'string' && step.responseTokens?.includes(token)) && (step.requiredResponseLength === undefined || response.tokens.length === step.requiredResponseLength) && (response.kind !== 'filtered_ordered' || response.tokens.every((token: unknown) => token !== null))
  return false
}

const validBatchResponse = (steps: AssessmentPerformanceActivityStepDto[], response: ChcTaskResponse, observations: ChcBatchObservationDto[]): boolean => {
  const responseSteps = steps.filter((step) => step.event === 'response')
  if (responseSteps.length === 0) return false
  if (response.kind === 'unit_stream') {
    const expected = responseSteps.filter((step) => step.unitId !== null)
    return response.units.length === expected.length && response.units.every((unit, index) => {
      const step = expected[index]
      const observed = observations.find((item) => item.stepId === step?.stepId)?.unitResponse
      return !!step && !!observed && unit.unitId === step.unitId && unit.unitId === observed.unitId && unit.state === observed.state && JSON.stringify(unit.response) === JSON.stringify(observed.response) && unit.elapsedMs === observed.elapsedMs && (unit.state !== 'submitted' || batchResponseValid(step, unit.response))
    })
  }
  const standalone = responseSteps.find((step) => step.unitId === null)
  if (!standalone || standalone.responseKind !== response.kind) return false
  if (response.kind === 'option') {
    const group = standalone.stimulus?.optionGroup ?? (standalone.optionGroupId ? standalone.presentation.options.find((item) => item.groupId === standalone.optionGroupId) : standalone.presentation.options.length === 1 ? standalone.presentation.options[0] : undefined)
    return !!group?.choices.some((option) => option.optionId === response.optionId)
  }
  if (response.kind === 'ordered' || response.kind === 'filtered_ordered') {
    const values = response.tokens.filter((token): token is string => token !== null)
    return !!standalone.responseTokens && response.tokens.every((token) => token === null || standalone.responseTokens?.includes(token)) && (standalone.requiredResponseLength === undefined || response.tokens.length === standalone.requiredResponseLength) && (response.kind === 'filtered_ordered' || standalone.allowRepeatedTokens === true || new Set(values).size === values.length) && (response.kind !== 'filtered_ordered' || new Set(values).size === values.length)
  }
  return false
}
