import type { AssessmentReportResponseDto, AssessmentStateDto } from '@/types/assessment'
import type { ApiResponse } from '@/types/common'
import { validChcStep } from '@/lib/chc-contract'
import { validPisaEditor, validPisaOutput } from '@/lib/pisa-contract'

const models = ['riasec', 'big_five', 'oecd_sses', 'chc', 'pisa_creative_thinking', 'sdt', 'scct']
const statuses = ['created', 'active', 'paused', 'blocked', 'completed']
const phases = ['not_started', 'administering', 'awaiting_evaluation', 'finalizing_scientific_results', 'generating_report', 'report_failed', 'report_ready']
const modelStatuses = ['not_started', 'active', 'complete', 'incomplete']
const operations = ['step', 'draft', 'submit', 'skip', 'interrupt']
const layouts = ['option_list', 'option_cards', 'scenario_choice', 'image_cards', 'image_comparison', 'activity_workspace', 'performance_task']
const modes = ['text', 'mixed', 'visual', 'audio', 'interactive']
const families = ['single_select', 'picture_comparison', 'text_comparison', 'situational_choice', 'frequency', 'feeling_intensity', 'agreement', 'functioning_degree', 'future_expectation', 'NEEDS_5', 'REASONS_4', 'confidence_5', 'expectation_5', 'intention_5', 'experience_status', 'support_status', 'barrier_impact']
const mediaTypes = ['image', 'audio', 'video', 'svg']
const mediaRoles = ['supporting', 'stimulus', 'option_icon', 'option_image', 'option', 'palette', 'baseline']
export const validLocator = (value: unknown): value is string => typeof value === 'string' && /^PSY-ASMT-[A-F0-9]{24}$/.test(value)
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const string = (value: unknown): value is string => typeof value === 'string'
const nonempty = (value: unknown): value is string => string(value) && value.trim().length > 0
const bounded = (value: unknown, max = 128): value is string => nonempty(value) && value.length <= max
const count = (value: unknown): value is number => Number.isSafeInteger(value) && typeof value === 'number' && value >= 0
const date = (value: unknown): value is string | null => value === null || (string(value) && /^\d{4}-\d\d-\d\dT/.test(value) && Number.isFinite(Date.parse(value)))
const member = (value: unknown, choices: string[]): value is string => string(value) && choices.includes(value)
const optional = (value: unknown): boolean => value === undefined || string(value)
const safeUrls = (value: unknown): boolean => {
  if (Array.isArray(value)) return value.every(safeUrls)
  if (!record(value)) return true
  return Object.entries(value).every(([key, item]) => (key !== 'url' || safeMediaUrl(item)) && safeUrls(item))
}

export class AssessmentContractError extends Error { constructor() { super('The assessment service returned an unexpected response.') } }
const requireValid = (valid: boolean): void => { if (!valid) throw new AssessmentContractError() }
const media = (value: unknown): boolean => record(value) && bounded(value.mediaId) && member(value.mediaType, mediaTypes) && member(value.role, mediaRoles) && safeMediaUrl(value.url) && optional(value.format) && optional(value.altText) && optional(value.optionId) && (value.fallback === undefined || (record(value.fallback) && member(value.fallback.mediaType, mediaTypes) && safeMediaUrl(value.fallback.url) && optional(value.fallback.format)))
const presentation = (value: unknown): boolean => {
  if (!record(value) || !member(value.mode, modes) || !member(value.layout, layouts) || !optional(value.title) || !Array.isArray(value.media) || !value.media.every(media) || !Array.isArray(value.options)) return false
  const ids = new Set<string>()
  for (const group of value.options) {
    if (!record(group) || !bounded(group.groupId) || ids.has(group.groupId) || !optional(group.prompt) || group.layout !== undefined && !member(group.layout, layouts) || !Array.isArray(group.choices)) return false
    ids.add(group.groupId)
    const choices = new Set<string>()
    for (const choice of group.choices) {
      if (!record(choice) || !bounded(choice.optionId) || choices.has(choice.optionId) || !optional(choice.text) || !optional(choice.value) || choice.values !== undefined && (!Array.isArray(choice.values) || !choice.values.every(string)) || choice.pair !== undefined && (!Array.isArray(choice.pair) || !choice.pair.every(string)) || choice.media !== undefined && !media(choice.media)) return false
      choices.add(choice.optionId)
    }
  }
  return true
}
const validTiming = (value: unknown): boolean => record(value) && typeof value.requiresElapsedMs === 'boolean' && (value.earlyContinueAllowed === undefined || typeof value.earlyContinueAllowed === 'boolean') && ['studyExposureMs', 'perTokenExposureMs', 'interTokenGapMs', 'retentionDelayMs', 'ruleCueExposureMs', 'interferenceDurationMs', 'responseWindowMs', 'interUnitGapMs'].every((key) => value[key] === null || Number.isFinite(value[key]) && Number(value[key]) >= 0) && (value.playbackLimit === null || Number.isSafeInteger(value.playbackLimit) && Number(value.playbackLimit) >= 1) && typeof value.allowReplay === 'boolean' && typeof value.studyVisibleDuringResponse === 'boolean'
const validActivity = (value: unknown, currentStep: string, allowed: unknown, recovery: boolean): boolean => {
  if (!record(value) || !bounded(value.boundaryStep) || value.boundaryStep !== currentStep || !member(value.checkpoint, ['practice', 'final']) || !record(value.introduction) || !Array.isArray(value.steps) || value.steps.length === 0 || value.steps.length > 256) return false
  const introduction = value.introduction
  if (!Array.isArray(introduction.media) || !introduction.media.every(media) || !validTiming(introduction.timing) || !['questionText', 'title', 'description', 'helperText', 'instructions'].every((key) => optional(introduction[key]))) return false
  const ids = new Set<string>()
  for (const step of value.steps) {
    if (!record(step) || !bounded(step.stepId) || ids.has(step.stepId) || !validChcStep(step, media) || !presentation(step.presentation) || !['questionText', 'description', 'helperText', 'instructions'].every((key) => optional(step[key]))) return false
    ids.add(step.stepId)
  }
  if (value.steps[0]?.stepId !== value.boundaryStep) return false
  const requirements = value.practiceRequirements
  if (requirements !== undefined && (!record(requirements) || !Number.isSafeInteger(requirements.maxPracticeRounds) || Number(requirements.maxPracticeRounds) < 1 || !Number.isSafeInteger(requirements.requiredCorrectInFinalRound) || Number(requirements.requiredCorrectInFinalRound) < 0 || !Number.isSafeInteger(requirements.practiceUnitCount) || Number(requirements.practiceUnitCount) < 1 || Number(requirements.requiredCorrectInFinalRound) > Number(requirements.practiceUnitCount))) return false
  const feedback = value.practiceFeedback
  if (feedback !== undefined) {
    const feedbackItems = record(feedback) ? feedback.items : undefined
    const itemIds = Array.isArray(feedbackItems) ? feedbackItems.map((item) => record(item) ? item.unitId : null) : []
    const feedbackValid = record(feedback) && Number.isSafeInteger(feedback.round) && Number(feedback.round) >= 1 && Number(feedback.round) <= 256 && Number.isSafeInteger(feedback.correct) && Number(feedback.correct) >= 0 && Number(feedback.correct) <= 256 && Number.isSafeInteger(feedback.required) && Number(feedback.required) >= 0 && Number(feedback.required) <= 256 && (feedback.items === undefined || Array.isArray(feedback.items) && feedback.items.length <= 256 && feedback.items.every((item) => record(item) && bounded(item.unitId) && typeof item.correct === 'boolean') && new Set(itemIds).size === itemIds.length) && (feedback.itemCorrect === undefined || typeof feedback.itemCorrect === 'boolean' && bounded(feedback.unitId)) && (feedback.unitId === undefined || bounded(feedback.unitId)) && ['passed', 'retryRequired', 'maxRoundsReached'].every((key) => feedback[key] === undefined || typeof feedback[key] === 'boolean') && (!record(requirements) || Number(feedback.round) <= Number(requirements.maxPracticeRounds) && Number(feedback.correct) <= Number(requirements.practiceUnitCount) && Number(feedback.required) <= Number(requirements.practiceUnitCount) && (!Array.isArray(feedbackItems) || feedbackItems.length <= Number(requirements.practiceUnitCount)))
    if (!feedbackValid) return false
  }
  if (record(requirements) && value.checkpoint === 'practice' && value.steps.filter((step) => record(step) && step.event === 'practice').length !== requirements.practiceUnitCount) return false
  if (recovery) return Array.isArray(allowed) && allowed.length === 1 && allowed[0] === 'interrupt'
  const expectedOperation = value.checkpoint === 'practice' ? 'step' : 'submit'
  return Array.isArray(allowed) && allowed.includes(expectedOperation) && allowed.every((item) => item === expectedOperation || item === 'interrupt')
}
export const safeMediaUrl = (value: unknown): value is string => {
  if (!string(value)) return false
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && (window.location.protocol !== 'https:' || url.protocol === 'https:')
  } catch { return false }
}
const question = (value: unknown): boolean => {
  if (!record(value) || !string(value.attemptId) || !/^[a-fA-F0-9]{24}$/.test(value.attemptId) || !bounded(value.questionId) || !member(value.model, models) || !bounded(value.currentStep) || typeof value.recoveryRequired !== 'boolean' || value.isAdditionalQuestion !== undefined && typeof value.isAdditionalQuestion !== 'boolean' || !Array.isArray(value.allowedOperations) || !value.allowedOperations.every((item) => member(item, operations)) || ![value.questionText, value.description, value.helperText, value.instructions].every(optional)) return false
  const p = value.presentation
  const i = value.interaction
  if (!presentation(p) || !record(i) || value.recoveryReason !== undefined && !member(value.recoveryReason, ['QUESTION_DEFINITION_UNAVAILABLE', 'QUESTION_UNAVAILABLE'])) return false
  if (value.recoveryRequired) {
    if (!value.recoveryReason || value.allowedOperations.length !== 1 || value.allowedOperations[0] !== 'interrupt') return false
    if (!safeUrls(i) || !safeUrls(p)) return false
    if (i.kind === 'unavailable') return member(i.originalKind, ['choice', 'performance', 'constructed_activity']) && (value.recoveryReason === 'QUESTION_DEFINITION_UNAVAILABLE' || value.recoveryReason === 'QUESTION_UNAVAILABLE')
    if (value.recoveryReason !== 'QUESTION_UNAVAILABLE') return false
    if (i.kind === 'choice') return value.model !== 'chc' && value.model !== 'pisa_creative_thinking' && (i.responseFamily === undefined || member(i.responseFamily, families))
    if (i.kind === 'performance') return value.model === 'chc'
    if (i.kind === 'constructed_activity') return value.model === 'pisa_creative_thinking'
    return false
  }
  if (value.recoveryReason !== undefined || i.kind === 'unavailable') return false
  if (i.kind === 'choice') {
    if (!member(i.responseFamily, families) || !bounded(i.optionGroupId) || !member(i.selectionMode, ['single', 'multiple'])) return false
  } else if (i.kind === 'performance') {
    if (value.model !== 'chc' || !validChcStep(i.protocol, media) || i.activity !== undefined && !validActivity(i.activity, value.currentStep, value.allowedOperations, value.recoveryRequired)) return false
  } else if (i.kind === 'constructed_activity') {
    if (value.model !== 'pisa_creative_thinking' || (i.requiredOutputs !== 1 && i.requiredOutputs !== 2) || !validPisaEditor(i.editor) || !(i.draft === null || validPisaOutput(i.draft, i.editor))) return false
    const paired = ['meaning_roles_3part_v1', 'paired_visual_layout_v1', 'paired_space_plan_locked_v1', 'causal_pair_v1'].includes(i.editor.variant)
    if (i.requiredOutputs !== (paired ? 2 : 1) || !['media', 'practice', 'editor'].includes(value.currentStep) || !value.allowedOperations.every((item) => value.recoveryRequired ? item === 'interrupt' : value.currentStep === 'editor' ? ['draft', 'submit', 'interrupt'].includes(item) : ['step', 'interrupt'].includes(item))) return false
    if ('pieceAssets' in i.editor && i.editor.pieceAssets?.some((asset) => !safeMediaUrl(asset.url)) || 'baselineTemplateUrl' in i.editor && i.editor.baselineTemplateUrl !== undefined && !safeMediaUrl(i.editor.baselineTemplateUrl)) return false
  } else return false
  return i.kind !== 'choice' || record(p) && Array.isArray(p.options) && p.options.filter((group) => record(group) && group.groupId === i.optionGroupId).length === 1
}
const validModelProgress = (value: unknown): boolean => {
  if (!record(value) || !member(value.model, models) || !nonempty(value.name) ||
    !member(value.status, modelStatuses) || !count(value.answeredQuestions) ||
    !count(value.plannedQuestions)) return false
  const optionalCounts = ['issuedQuestions', 'invalidatedQuestions', 'remainingQuestions', 'additionalQuestionsIssued', 'additionalQuestionsAnswered']
  if (optionalCounts.some((key) => value[key] !== undefined && !count(value[key])) || ['administrationFinalized', 'scientificEvidenceComplete'].some((key) => value[key] !== undefined && typeof value[key] !== 'boolean')) return false
  const issued = value.additionalQuestionsIssued
  const answered = value.additionalQuestionsAnswered
  if (issued === undefined && answered === undefined) return true
  if (!count(issued) || !count(answered)) return false
  return answered <= issued && answered <= value.answeredQuestions &&
    value.answeredQuestions - answered <= value.plannedQuestions
}
export const parseState = (value: unknown, expectedId?: string): AssessmentStateDto => {
  const progress = record(value) ? value.progress : null
  requireValid(record(value) && validLocator(value.assessmentId) && (!expectedId || value.assessmentId === expectedId) && member(value.status, statuses) && member(value.phase, phases) && count(value.stateRevision) && (value.activeModel === null || member(value.activeModel, models)) && date(value.startedAt) && date(value.completedAt) && record(progress) && count(progress.totalModels) && count(progress.completedModels) && count(progress.answeredQuestions) && count(progress.plannedQuestions) && ['issuedQuestions', 'invalidatedQuestions', 'remainingQuestions'].every((key) => progress[key] === undefined || count(progress[key])) && progress.completedModels <= progress.totalModels && Array.isArray(value.models) && value.models.length === progress.totalModels && value.models.every(validModelProgress) && (value.models.every((model) => record(model) && model.additionalQuestionsIssued !== undefined) || value.models.every((model) => record(model) && model.additionalQuestionsIssued === undefined)) && new Set(value.models.map((model) => model.model)).size === value.models.length && (value.currentQuestion === null || (question(value.currentQuestion) && record(value.currentQuestion) && value.currentQuestion.model === value.activeModel)))
  requireValid(record(value) && typeof value.reportGenerated === 'boolean' && (value.reportId === null || string(value.reportId) && /^PSY-RPT-[A-F0-9]{24}$/.test(value.reportId)) && (value.reportStatus === null || member(value.reportStatus, ['pending', 'processing', 'failed', 'ready'])) && (value.reportStage === null || member(value.reportStage, ['chapters', 'summary', 'render', 'verify', 'complete'])))
  if (record(value) && Array.isArray(value.models) && value.models.every((model: unknown) => record(model) && model.additionalQuestionsIssued !== undefined) && value.currentQuestion !== null) requireValid(record(value.currentQuestion) && typeof value.currentQuestion.isAdditionalQuestion === 'boolean')
  return value as AssessmentStateDto
}
export const parseReport = (value: unknown, expectedId: string): AssessmentReportResponseDto => {
  const content = record(value) ? value.content : null
  const summary = record(content) ? content.summary : null
  const entries = (items: unknown, keys: string[]) => Array.isArray(items) && items.every((item) => record(item) && keys.every((key) => string(item[key])))
  const keyFindingsValid = record(summary) && entries(summary.keyFindings, ['key', 'title', 'description'])
  const overviewsValid = record(summary) && Array.isArray(summary.modelOverviews) && summary.modelOverviews.every((item) => record(item) && member(item.model, models) && string(item.heading) && string(item.description) && member(item.availability, ['available', 'partial', 'unavailable']))
  const nextStepsValid = record(summary) && entries(summary.nextSteps, ['key', 'title', 'description'])
  const chapters = record(content) && Array.isArray(content.chapters) ? content.chapters : []
  const chaptersValid = chapters.every((chapter) => record(chapter) && member(chapter.model, models) && member(chapter.availability, ['available', 'partial', 'unavailable']) && record(chapter.content)) && new Set(chapters.flatMap((chapter) => record(chapter) && member(chapter.model, models) ? [chapter.model] : [])).size === chapters.length
  const structured = record(content) && record(summary) && string(summary.title) && string(summary.overview) && keyFindingsValid && overviewsValid && nextStepsValid && Array.isArray(summary.limitations) && summary.limitations.every(string) && string(summary.closingNote) && Array.isArray(content.chapters) && chaptersValid
  requireValid(record(value) && value.assessmentId === expectedId && string(value.reportId) && /^PSY-RPT-[A-F0-9]{24}$/.test(value.reportId) && member(value.status, ['pending', 'processing', 'failed', 'ready']) && member(value.stage, ['chapters', 'summary', 'render', 'verify', 'complete']) && (value.status === 'ready' ? value.stage === 'complete' && nonempty(value.html) && date(value.generatedAt) && value.generatedAt !== null && structured : value.html === null && value.content === null && value.generatedAt === null))
  return value as AssessmentReportResponseDto
}
export const unwrap = <T>(value: unknown, parse: (data: unknown) => T): T => {
  requireValid(record(value) && value.success === true && 'data' in value)
  return parse((value as ApiResponse<unknown>).data)
}
