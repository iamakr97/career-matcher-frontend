import type { PisaEditor, PisaResponse } from '@/types/pisa-assessment'

export type PsychometricModel = 'riasec' | 'big_five' | 'oecd_sses' | 'chc' | 'pisa_creative_thinking' | 'sdt' | 'scct'
export type AssessmentLifecycleStatus = 'created' | 'active' | 'paused' | 'blocked' | 'completed'
export type AssessmentProcessingPhase = 'not_started' | 'administering' | 'awaiting_evaluation' | 'finalizing_scientific_results' | 'generating_report' | 'report_failed' | 'report_ready'
export type AssessmentModelStatus = 'not_started' | 'active' | 'complete' | 'incomplete'
export type AssessmentStepOperation = 'step' | 'draft' | 'submit' | 'skip' | 'interrupt'
export type AssessmentReportStatus = 'pending' | 'processing' | 'failed' | 'ready'
export type AssessmentReportStage = 'chapters' | 'summary' | 'render' | 'verify' | 'complete'
export type PsychometricPresentationMode = 'text' | 'mixed' | 'visual' | 'audio' | 'interactive'
export type PsychometricPresentationLayout = 'option_list' | 'option_cards' | 'scenario_choice' | 'image_cards' | 'image_comparison' | 'activity_workspace' | 'performance_task'
export type PsychometricMediaType = 'image' | 'audio' | 'video' | 'svg'
export type PsychometricMediaRole = 'supporting' | 'stimulus' | 'option_icon' | 'option_image' | 'option' | 'palette' | 'baseline'
export type PsychometricSelectionMode = 'single' | 'multiple'
export type PsychometricResponseFamily = 'single_select' | 'picture_comparison' | 'text_comparison' | 'situational_choice' | 'frequency' | 'feeling_intensity' | 'agreement' | 'functioning_degree' | 'future_expectation' | 'NEEDS_5' | 'REASONS_4' | 'confidence_5' | 'expectation_5' | 'intention_5' | 'experience_status' | 'support_status' | 'barrier_impact'

export interface AssessmentParticipant { name: string; email: string }
export interface CreateAssessmentDto { participant: AssessmentParticipant }
export interface AssessmentProgressDto { totalModels: number; completedModels: number; answeredQuestions: number; plannedQuestions: number; issuedQuestions?: number; invalidatedQuestions?: number; remainingQuestions?: number }
export interface AssessmentModelProgressDto { model: PsychometricModel; name: string; status: AssessmentModelStatus; answeredQuestions: number; plannedQuestions: number; issuedQuestions?: number; invalidatedQuestions?: number; remainingQuestions?: number; administrationFinalized?: boolean; scientificEvidenceComplete?: boolean; additionalQuestionsIssued?: number; additionalQuestionsAnswered?: number }
export interface AssessmentMediaFallbackDto { mediaType: PsychometricMediaType; url: string; format?: string }
export interface AssessmentMediaDto { mediaId: string; mediaType: PsychometricMediaType; role: PsychometricMediaRole; url: string; format?: string; altText?: string; optionId?: string; fallback?: AssessmentMediaFallbackDto }
export interface AssessmentOptionDto { optionId: string; text?: string; value?: string; values?: string[]; pair?: string[]; media?: AssessmentMediaDto }
export interface AssessmentOptionGroupDto { groupId: string; prompt?: string; layout?: PsychometricPresentationLayout; choices: AssessmentOptionDto[] }
export interface AssessmentPresentationDto { mode: PsychometricPresentationMode; layout: PsychometricPresentationLayout; title?: string; media: AssessmentMediaDto[]; options: AssessmentOptionGroupDto[] }
export interface AssessmentChoiceInteractionDto { kind: 'choice'; responseFamily: PsychometricResponseFamily; optionGroupId: string; selectionMode: PsychometricSelectionMode }
export type PsychometricPerformanceMode = 'static_choice' | 'audio_comprehension' | 'visual_memory' | 'sequence_memory' | 'learn_retain_retrieve' | 'timed_fluency'
export type PsychometricChcQuestionType = 'single_select' | 'multi_trial_single_select' | 'ordered_sequence' | 'ordered_position_sequence' | 'filtered_ordered_sequence' | 'multi_trial_binary' | 'multi_trial_multi_select'
export type PsychometricChcResponseFamily = 'picture_pattern_selection' | 'logic_number_selection' | 'shape_spatial' | 'picture_memory_order' | 'number_letter_memory' | 'learn_remember' | 'fast_matching' | 'words_pictures_listening'
export type ChcResponseKind = 'option' | 'ordered' | 'filtered_ordered' | 'unit_stream' | 'cell' | 'cell_set'
export type ChcUnitState = 'submitted' | 'omitted' | 'not_presented' | 'invalid'
export type ChcAdministrationEvent = 'acknowledgement' | 'presentation' | 'practice' | 'study' | 'hide' | 'retention' | 'cue' | 'interference' | 'playback' | 'response' | 'interruption' | 'technical_failure'
export interface AssessmentStepTimingDto { requiresElapsedMs: boolean; studyExposureMs: number | null; perTokenExposureMs: number | null; interTokenGapMs: number | null; retentionDelayMs: number | null; ruleCueExposureMs: number | null; interferenceDurationMs: number | null; responseWindowMs: number | null; interUnitGapMs: number | null; playbackLimit: number | null; allowReplay: boolean; studyVisibleDuringResponse: boolean; earlyContinueAllowed?: boolean }
export interface ChcStudyPairDto { cue: string; target?: string; targetSequence?: string[]; context?: string }
export interface ChcStudyFactDto { text?: string; signal?: string; object?: string; destination?: string; event?: string; location?: string }
export interface AssessmentPerformanceStimulusDto { text?: string; audioScript?: string; cue?: string; position?: string; tokenMedia?: AssessmentMediaDto; tokenBindings?: { token: string; media: AssessmentMediaDto }[]; tokens?: string[]; numberTokens?: number[]; gridRows?: number; gridColumns?: number; highlightOrder?: string[]; cells?: string[]; cellMediaRows?: AssessmentMediaDto[][]; sampleMedia?: AssessmentMediaDto; responseCells?: string[]; current?: string; currentEvent?: { channel: string; token: string }; rowA?: string[]; rowB?: string[]; sample?: string; candidate?: string; studyPairs?: ChcStudyPairDto[]; studyFacts?: ChcStudyFactDto[]; studyText?: string; optionGroup?: AssessmentOptionGroupDto; media?: AssessmentMediaDto }
export interface AssessmentPerformanceStepDto { stepId?: string; taskMode: PsychometricPerformanceMode; questionType: PsychometricChcQuestionType; responseFamily: PsychometricChcResponseFamily; phase: string; unitId: string | null; event: ChcAdministrationEvent; audioAvailable?: boolean; showTextAvailable?: boolean; presentationMode?: 'audio' | 'text'; responseKind: ChcResponseKind | null; optionGroupId?: string; unitIndex: number | null; unitCount: number | null; timing: AssessmentStepTimingDto; stimulus?: AssessmentPerformanceStimulusDto; responseTokens?: string[]; practiceRound?: number; cellCount?: number; omissionAllowed?: boolean; allowRepeatedTokens?: boolean; requiredResponseLength?: number; exposureGap?: boolean }
export interface AssessmentPerformanceActivityStepDto extends AssessmentPerformanceStepDto { stepId: string; questionText?: string; description?: string; helperText?: string; instructions?: string; presentation: AssessmentPresentationDto }
export interface AssessmentPracticeFeedbackDto { round: number; correct: number; required: number; items?: { unitId: string; correct: boolean }[]; itemCorrect?: boolean; unitId?: string; passed?: boolean; retryRequired?: boolean; maxRoundsReached?: boolean }
export interface AssessmentPerformanceActivityDto { boundaryStep: string; checkpoint: 'practice' | 'final'; introduction: { questionText?: string; title?: string; description?: string; helperText?: string; instructions?: string; media: AssessmentMediaDto[]; timing: AssessmentStepTimingDto }; steps: AssessmentPerformanceActivityStepDto[]; practiceRequirements?: { maxPracticeRounds: number; requiredCorrectInFinalRound: number; practiceUnitCount: number }; practiceFeedback?: AssessmentPracticeFeedbackDto }
export interface AssessmentPerformanceInteractionDto { kind: 'performance'; protocol: AssessmentPerformanceStepDto; activity?: AssessmentPerformanceActivityDto }
export interface AssessmentConstructedInteractionDto { kind: 'constructed_activity'; requiredOutputs: 1 | 2; editor: PisaEditor; draft: PisaResponse | null }
export interface AssessmentUnavailableInteractionDto { kind: 'unavailable'; originalKind: 'choice' | 'performance' | 'constructed_activity' }
export type AssessmentInteractionDto = AssessmentChoiceInteractionDto | AssessmentPerformanceInteractionDto | AssessmentConstructedInteractionDto | AssessmentUnavailableInteractionDto
export type AssessmentRecoveryReason = 'QUESTION_DEFINITION_UNAVAILABLE' | 'QUESTION_UNAVAILABLE'
export interface AssessmentQuestionDto { attemptId: string; questionId: string; model: PsychometricModel; questionText?: string; description?: string; helperText?: string; instructions?: string; presentation: AssessmentPresentationDto; interaction: AssessmentInteractionDto; currentStep: string; allowedOperations: AssessmentStepOperation[]; recoveryRequired: boolean; recoveryReason?: AssessmentRecoveryReason; isAdditionalQuestion?: boolean }
export interface AssessmentStateDto { assessmentId: string; status: AssessmentLifecycleStatus; phase: AssessmentProcessingPhase; reportGenerated: boolean; reportId: string | null; reportStatus: AssessmentReportStatus | null; reportStage: AssessmentReportStage | null; stateRevision: number; activeModel: PsychometricModel | null; startedAt: string | null; completedAt: string | null; progress: AssessmentProgressDto; models: AssessmentModelProgressDto[]; currentQuestion: AssessmentQuestionDto | null; lastTerminalActivity?: { attemptId: string; model: PsychometricModel; status: string; terminalReason: string | null; nextActivityAvailable: boolean } | null }
export interface SubmitResponseBaseDto { attemptId: string; requestId: string; expectedStateRevision: number; step: string }
export interface AssessmentChoiceResponse { kind: 'choice'; selectedOptionId: string }
export interface SubmitChoiceResponseDto extends SubmitResponseBaseDto { operation: 'submit'; response: AssessmentChoiceResponse }
export interface ChcOptionResponse { kind: 'option'; optionId: string }
export interface ChcOrderedResponse { kind: 'ordered'; tokens: (string | null)[] }
export interface ChcFilteredOrderedResponse { kind: 'filtered_ordered'; tokens: string[] }
export interface ChcCellResponse { kind: 'cell'; position: number }
export interface ChcCellSetResponse { kind: 'cell_set'; positions: number[] }
export type ChcUnitItemResponse = ChcOptionResponse | ChcCellResponse | ChcCellSetResponse
export interface ChcUnitResponse { unitId: string; state: ChcUnitState; response?: ChcUnitItemResponse; elapsedMs?: number }
export interface ChcUnitStreamResponse { kind: 'unit_stream'; units: ChcUnitResponse[] }
export type ChcTaskResponse = ChcOptionResponse | ChcOrderedResponse | ChcFilteredOrderedResponse | ChcUnitStreamResponse
export interface AssessmentPerformanceResponse { kind: 'performance'; response: ChcTaskResponse }
export interface AssessmentCreativeResponse { kind: 'constructed_activity'; output: PisaResponse }
export interface CreativeObservationInputDto { mediaLoaded?: boolean; practiceCompleted?: boolean; technicalEvents?: string[] }
export interface ChcObservationInputDto { event: ChcAdministrationEvent; unitId?: string; observedElapsedMs?: number; observedDurationMs?: number; playbackCount?: number; presentationMode?: 'audio' | 'text'; practiceRound?: number; unitResponse?: ChcUnitResponse; response?: ChcTaskResponse; reason?: string }
export interface ChcBatchObservationDto extends ChcObservationInputDto { stepId: string }
export interface SubmitPerformanceResponseDto extends SubmitResponseBaseDto { operation: 'submit'; response: AssessmentPerformanceResponse; observation?: ChcObservationInputDto }
export interface SubmitChcPracticeBatchDto extends SubmitResponseBaseDto { operation: 'step'; observations: ChcBatchObservationDto[] }
export interface SubmitChcFinalBatchDto extends SubmitResponseBaseDto { operation: 'submit'; response: AssessmentPerformanceResponse; observations: ChcBatchObservationDto[] }
export interface SubmitChcStepDto extends SubmitResponseBaseDto { operation: 'step'; observation: ChcObservationInputDto }
export interface SubmitSkipDto extends SubmitResponseBaseDto { operation: 'skip'; reason: string }
export interface SubmitChcInterruptionDto extends SubmitResponseBaseDto { operation: 'interrupt'; reason: string; observation?: ChcObservationInputDto | CreativeObservationInputDto }
export interface SubmitCreativeStepDto extends SubmitResponseBaseDto { operation: 'step'; observation: CreativeObservationInputDto }
export interface SubmitCreativeDraftDto extends SubmitResponseBaseDto { operation: 'draft'; response: AssessmentCreativeResponse; observation?: CreativeObservationInputDto }
export interface SubmitCreativeFinalDto extends SubmitResponseBaseDto { operation: 'submit'; response: AssessmentCreativeResponse; observation?: CreativeObservationInputDto }
export type SubmitResponseDto = SubmitChoiceResponseDto | SubmitPerformanceResponseDto | SubmitChcPracticeBatchDto | SubmitChcFinalBatchDto | SubmitChcStepDto | SubmitSkipDto | SubmitChcInterruptionDto | SubmitCreativeStepDto | SubmitCreativeDraftDto | SubmitCreativeFinalDto
export type AssessmentOperationIntent =
  | { operation: 'submit'; response: AssessmentChoiceResponse }
  | { operation: 'submit'; response: AssessmentPerformanceResponse; observation?: ChcObservationInputDto }
  | { operation: 'step'; observations: ChcBatchObservationDto[]; observation?: never }
  | { operation: 'submit'; response: AssessmentPerformanceResponse; observations: ChcBatchObservationDto[] }
  | { operation: 'submit'; response: AssessmentCreativeResponse; observation?: CreativeObservationInputDto }
  | { operation: 'step'; observation: ChcObservationInputDto }
  | { operation: 'step'; observation: CreativeObservationInputDto }
  | { operation: 'draft'; response: AssessmentCreativeResponse; observation?: CreativeObservationInputDto }
  | { operation: 'skip'; reason: string }
  | { operation: 'interrupt'; reason: string; observation?: ChcObservationInputDto | CreativeObservationInputDto }
export interface AssessmentReportStatusDto { reportId: string; assessmentId: string; status: AssessmentReportStatus; stage: AssessmentReportStage; generatedAt: string | null }
export interface AssessmentReportSummaryDto { title: string; overview: string; keyFindings: { key: string; title: string; description: string }[]; modelOverviews: { model: PsychometricModel; heading: string; description: string; availability: 'available' | 'partial' | 'unavailable' }[]; nextSteps: { key: string; title: string; description: string }[]; limitations: string[]; closingNote: string }
export interface AssessmentReportContentDto { summary: AssessmentReportSummaryDto; chapters: { model: PsychometricModel; availability: 'available' | 'partial' | 'unavailable'; content: Readonly<Record<string, unknown>> }[] }
export interface AssessmentReportResponseDto extends AssessmentReportStatusDto { html: string | null; content: AssessmentReportContentDto | null }

