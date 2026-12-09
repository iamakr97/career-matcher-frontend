import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { assessmentError, type AssessmentError } from '@/lib/assessment-errors'
import { safeMediaUrl } from '@/lib/assessment-contract'
import { validChcIntent, validSubmitPayload } from '@/lib/chc-contract'
import { equalPisaValue, validPisaIntent } from '@/lib/pisa-contract'
import { assessmentMediaIdentity, choiceMediaFailureResources } from '@/lib/assessment-media'
import { useCreateAssessmentMutation, useGenerateReportMutation, useLazyGetAssessmentQuery, useLazyGetAssessmentReportQuery, useSubmitResponseMutation } from '@/services/assessmentApi'
import type { AssessmentOperationIntent, AssessmentParticipant, AssessmentReportResponseDto, AssessmentStateDto, SubmitResponseDto } from '@/types/assessment'

type Operation = 'idle' | 'loading' | 'registering' | 'submitting' | 'checking' | 'report' | 'generating'
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
export type OperationOutcome = 'accepted' | 'reconciled' | 'rejected' | 'uncertain' | 'not_sent'
export interface AssessmentMediaFailureInfo { attemptId: string; step: string; stateRevision: number; mediaId: string; resourceUrl: string; resourceIdentity: string; preparationAttempt: number; terminal: true }
export interface AssessmentOperationBinding { assessmentId: string; attemptId: string; step: string; stateRevision: number; mediaFailure?: AssessmentMediaFailureInfo }
export interface AssessmentLocalRecoveryMarker { assessmentId: string; attemptId: string; boundaryStep: string; stateRevision: number }
const processing = (state: AssessmentStateDto) => ['awaiting_evaluation', 'generating_report'].includes(state.phase)
export const awaitingConfirmation = (state: AssessmentStateDto) => state.status === 'active' && state.phase === 'finalizing_scientific_results' && state.activeModel === null && state.currentQuestion === null && state.models.length > 0 && state.models.every((model) => model.administrationFinalized) && !state.reportGenerated && state.reportId === null && state.reportStatus === null && state.reportStage === null
const continuationPhase = (state: AssessmentStateDto | null) => !!state && !state.currentQuestion && state.phase === 'awaiting_evaluation'
const classify = (state: AssessmentStateDto, payload: SubmitResponseDto): 'unchanged' | 'advanced' | 'processing' | 'draft' | 'same_step' => {
  if (state.stateRevision <= payload.expectedStateRevision) return 'unchanged'
  if (!state.currentQuestion && (processing(state) || awaitingConfirmation(state))) return 'processing'
  if (state.phase === 'report_ready' || state.phase === 'report_failed' || state.currentQuestion?.attemptId !== payload.attemptId || state.currentQuestion?.currentStep !== payload.step) return 'advanced'
  if (payload.operation === 'draft' && state.currentQuestion.interaction.kind === 'constructed_activity' && equalPisaValue(state.currentQuestion.interaction.draft, payload.response.output)) return 'draft'
  return 'same_step'
}
const trace = (event: string, payload: SubmitResponseDto | null, state?: AssessmentStateDto, outcome?: string, reason?: string) => {
  if (import.meta.env.DEV) console.debug('[assessment operation]', { event, attemptId: payload?.attemptId, requestId: payload?.requestId, step: payload?.step, expectedRevision: payload?.expectedStateRevision, operation: payload?.operation, returnedRevision: state?.stateRevision, returnedStep: state?.currentQuestion?.currentStep, outcome, reason })
}

export const useAssessmentSession = (assessmentId?: string) => {
  const navigate = useNavigate()
  const [state, setState] = useState<AssessmentStateDto | null>(null)
  const [report, setReport] = useState<AssessmentReportResponseDto | null>(null)
  const [error, setError] = useState<AssessmentError | null>(null)
  const [operation, setOperation] = useState<Operation>('idle')
  const [pollCount, setPollCount] = useState(0)
  const [reportGenerationUncertain, setReportGenerationUncertain] = useState(false)
  const [resumeReportAuthorized, setResumeReportAuthorized] = useState(false)
  const [hasPending, setHasPending] = useState(false)
  const [hasContinuation, setHasContinuation] = useState(false)
  const [localRecovery, setLocalRecovery] = useState<AssessmentLocalRecoveryMarker | null>(null)
  const activityStartedRef = useRef(false)
  const [activityStarted, setActivityStarted] = useState(false)
  const [pageVisible, setPageVisible] = useState(() => !document.hidden)
  const current = useRef<AssessmentStateDto | null>(null)
  const pending = useRef<SubmitResponseDto | null>(null)
  const continuation = useRef<SubmitResponseDto | null>(null)
  const flight = useRef<object | null>(null)
  const mounted = useRef(false)
  const scope = useRef(assessmentId)
  const generation = useRef(0)
  const reportRetrievalGeneration = useRef(0)
  const reportRequested = useRef<string | null>(null)
  const reportUncertain = useRef(false)
  const markerKey = assessmentId ? `career-matcher:assessment:${assessmentId}:started` : null
  const interruptionKey = assessmentId ? `career-matcher:assessment:${assessmentId}:interrupt` : null
  const [create] = useCreateAssessmentMutation()
  const [read] = useLazyGetAssessmentQuery()
  const [submit] = useSubmitResponseMutation()
  const [generate] = useGenerateReportMutation()
  const [readReport] = useLazyGetAssessmentReportQuery()

  const owned = (id: string | undefined, token: number) => mounted.current && scope.current === id && generation.current === token
  const clearPending = (payload: SubmitResponseDto, keepError = false) => {
    if (pending.current !== payload) return
    pending.current = null
    setHasPending(false)
    if (payload.operation === 'interrupt' && interruptionKey) { try { window.sessionStorage.removeItem(interruptionKey) } catch { /* Storage may be unavailable. */ } }
    if (!keepError) setError(null)
  }
  const persistInterruption = (payload: SubmitResponseDto) => {
    if (payload.operation !== 'interrupt' || !interruptionKey) return
    try { window.sessionStorage.setItem(interruptionKey, JSON.stringify({ assessmentId, ...payload })) } catch { /* Storage may be unavailable. */ }
  }

  const commit = useCallback((next: AssessmentStateDto, token: number): boolean => {
    if (!owned(assessmentId, token) || next.assessmentId !== assessmentId || current.current && next.stateRevision < current.current.stateRevision) return false
    const previous = current.current
    if (previous && next.stateRevision === previous.stateRevision && (previous.currentQuestion?.attemptId !== next.currentQuestion?.attemptId || previous.currentQuestion?.currentStep !== next.currentQuestion?.currentStep)) {
      setError({ message: 'The assessment returned conflicting steps at the same revision. Check current state.', ambiguous: true, fields: {} })
      return false
    }
    if (previous && equalPisaValue(previous, next)) return true
    if (previous && (previous.reportId !== next.reportId || previous.phase !== next.phase)) setResumeReportAuthorized(false)
    if (previous?.reportId !== next.reportId || previous?.phase !== 'report_ready' && next.phase === 'report_ready' || previous?.phase === 'report_ready' && next.phase !== 'report_ready') {
      reportRetrievalGeneration.current += 1
      reportRequested.current = null
      setReport(null)
    }
    current.current = next
    setState(next)
    let marker: AssessmentLocalRecoveryMarker | null = null
    if (markerKey) {
      try {
        const raw = window.sessionStorage.getItem(markerKey)
        if (raw) {
          const parsed: unknown = JSON.parse(raw)
          if (record(parsed) && parsed.assessmentId === assessmentId && typeof parsed.attemptId === 'string' && typeof parsed.boundaryStep === 'string' && typeof parsed.stateRevision === 'number' && Number.isSafeInteger(parsed.stateRevision)) marker = { assessmentId, attemptId: parsed.attemptId, boundaryStep: parsed.boundaryStep, stateRevision: parsed.stateRevision }
        }
      } catch { marker = null }
    }
    const sameProtectedAttempt = marker && next.status === 'active' && next.phase === 'administering' && next.currentQuestion?.attemptId === marker.attemptId && next.currentQuestion.interaction.kind === 'performance' && (next.currentQuestion.recoveryRequired || next.currentQuestion.interaction.activity?.boundaryStep === marker.boundaryStep)
    if (marker && !sameProtectedAttempt && markerKey) { try { window.sessionStorage.removeItem(markerKey) } catch { /* Storage may be unavailable. */ } }
    setLocalRecovery(sameProtectedAttempt && !activityStartedRef.current ? marker : null)
    if (!sameProtectedAttempt) { activityStartedRef.current = false; setActivityStarted(false) }
    if (next.currentQuestion || next.phase === 'finalizing_scientific_results' || next.phase === 'report_failed' || next.phase === 'report_ready') { continuation.current = null; setHasContinuation(false) }
    if (!previous || previous.phase !== next.phase || previous.activeModel !== next.activeModel || previous.currentQuestion?.attemptId !== next.currentQuestion?.attemptId || previous.currentQuestion?.currentStep !== next.currentQuestion?.currentStep) setPollCount(0)
    return true
  }, [assessmentId, markerKey])
  const reconcile = (payload: SubmitResponseDto, source: 'post' | 'get'): OperationOutcome => {
    const authoritative = current.current
    if (!authoritative) return 'uncertain'
    const result = classify(authoritative, payload)
    trace('reconcile', payload, authoritative, result)
    const clearActivityMarker = () => {
      if (!markerKey || payload.operation !== 'step' && payload.operation !== 'submit' && payload.operation !== 'interrupt') return
      const authoritativeQuestion = current.current?.currentQuestion
      if (current.current?.status === 'active' && current.current.phase === 'administering' && authoritativeQuestion?.attemptId === payload.attemptId && authoritativeQuestion.interaction.kind === 'performance' && (authoritativeQuestion.recoveryRequired || authoritativeQuestion.interaction.activity?.boundaryStep === payload.step)) return
      try {
        const raw = window.sessionStorage.getItem(markerKey)
        if (!raw) return
        const marker: unknown = JSON.parse(raw)
        if (record(marker) && marker.attemptId === payload.attemptId && marker.boundaryStep === payload.step && marker.stateRevision === payload.expectedStateRevision) {
          window.sessionStorage.removeItem(markerKey)
          setLocalRecovery(null)
          setActivityStarted(false)
        }
      } catch { /* Keep recovery available if storage cannot be read. */ }
    }
    if (continuationPhase(authoritative) && (payload.operation === 'submit' || payload.operation === 'interrupt')) { continuation.current = payload; setHasContinuation(true) }
    if (result === 'processing' && (source === 'post' || awaitingConfirmation(authoritative))) { clearPending(payload); clearActivityMarker(); return source === 'post' ? 'accepted' : 'reconciled' }
    if (result === 'same_step' && source === 'post' && payload.operation === 'step' && 'observations' in payload) { clearPending(payload); clearActivityMarker(); return 'accepted' }
    if (result === 'advanced' || result === 'draft') {
      clearPending(payload)
      clearActivityMarker()
      if (source === 'get') {
        setError({ message: result === 'draft' ? 'The saved draft content was recovered from the current state.' : 'The assessment advanced. Check the current activity before continuing.', ambiguous: false, fields: {} })
        return 'reconciled'
      }
      return 'accepted'
    }
    setError({ message: 'The saved response is unresolved. Check current state or retry the saved answer.', ambiguous: true, fields: {} })
    return 'uncertain'
  }
  const begin = (kind: Operation) => {
    if (flight.current) return null
    const owner = {}
    flight.current = owner
    setOperation(kind)
    return owner
  }
  const end = (owner: object, id: string | undefined, token: number) => {
    if (!owned(id, token) || flight.current !== owner) return
    flight.current = null
    setOperation('idle')
  }
  const refresh = useCallback(async (initial = false, explicit = false) => {
    const requestedId = assessmentId
    const token = generation.current
    if (!requestedId || !owned(requestedId, token)) return false
    const owner = begin(initial ? 'loading' : 'checking')
    if (!owner) return false
    try {
      const next = await read({ assessmentId: requestedId }, false).unwrap()
      if (owned(requestedId, token)) {
        const applied = commit(next, token)
        if (applied && pending.current) reconcile(pending.current, 'get')
        else if (applied) {
          const accepted = current.current
          if (explicit && accepted?.assessmentId === requestedId) {
            if (awaitingConfirmation(accepted) || accepted.phase === 'report_failed') { reportUncertain.current = false; setReportGenerationUncertain(false); setResumeReportAuthorized(false) }
            else if (accepted.phase === 'generating_report' && accepted.reportId) { reportUncertain.current = false; setReportGenerationUncertain(false); setResumeReportAuthorized(true); setPollCount(0) }
            else if (accepted.phase === 'report_ready') { reportUncertain.current = false; setReportGenerationUncertain(false); setResumeReportAuthorized(false) }
          }
          if (!(reportUncertain.current && awaitingConfirmation(accepted ?? next))) setError(null)
        }
        return applied
      }
    } catch (cause) { if (owned(requestedId, token)) setError(assessmentError(cause)) }
    finally { end(owner, requestedId, token) }
    return false
  }, [assessmentId, read, commit])
  const fetchReport = useCallback(async () => {
    const requestedId = assessmentId
    const token = generation.current
    if (!requestedId || !owned(requestedId, token)) return
    const retrievalGeneration = reportRetrievalGeneration.current
    const owner = begin('report')
    if (!owner) return
    const initialIdentity = `${requestedId}:${current.current?.reportId ?? ''}`
    reportRequested.current = initialIdentity
    let reconcileReportState = false
    try {
      const next = await readReport({ assessmentId: requestedId }, false).unwrap()
      const authoritative = current.current
      const configuredModels = authoritative?.models.map((item) => item.model) ?? []
      const readyMatchesModels = next.status !== 'ready' || !!next.content && next.content.chapters.length === configuredModels.length && next.content.summary.modelOverviews.length === configuredModels.length && configuredModels.every((model, index) => next.content?.chapters[index]?.model === model && next.content.summary.modelOverviews[index]?.model === model && next.content.summary.modelOverviews[index]?.availability === next.content.chapters[index]?.availability)
      if (owned(requestedId, token) && reportRetrievalGeneration.current === retrievalGeneration && reportRequested.current === initialIdentity && next.assessmentId === requestedId && authoritative?.assessmentId === requestedId && authoritative.phase === 'report_ready' && authoritative.status === 'completed' && authoritative.reportId !== null && next.reportId === authoritative.reportId && (next.status !== 'ready' || next.stage === 'complete' && !!next.generatedAt && !!next.html && !!next.content && readyMatchesModels)) {
        setReport(next)
        if (next.status === 'failed') { setError({ message: 'The report service marked this report as failed. Checking the current assessment state.', ambiguous: false, fields: {} }); reconcileReportState = true }
        else setError(null)
      }
      else if (owned(requestedId, token) && reportRetrievalGeneration.current === retrievalGeneration) setError({ message: 'The report response did not match the current assessment report. Check its current state and try loading again.', ambiguous: false, fields: {} })
    } catch (cause) {
      if (owned(requestedId, token)) {
        const failure = assessmentError(cause)
        setError(failure)
        reconcileReportState = failure.reason === 'REPORT_NOT_STARTED' || failure.reason === 'PROCESSING_UNAVAILABLE'
      }
    } finally {
      end(owner, requestedId, token)
      if (reconcileReportState && owned(requestedId, token)) void refresh()
    }
  }, [assessmentId, readReport, refresh])
  useEffect(() => {
    const token = ++generation.current
    mounted.current = true
    scope.current = assessmentId
    current.current = null
    pending.current = null
    continuation.current = null
    flight.current = null
    reportRequested.current = null
    reportRetrievalGeneration.current += 1
    reportUncertain.current = false
    setReportGenerationUncertain(false)
    setResumeReportAuthorized(false)
    if (interruptionKey) {
      try {
        const raw = window.sessionStorage.getItem(interruptionKey)
        const parsed: unknown = raw ? JSON.parse(raw) : null
        if (record(parsed) && parsed.assessmentId === assessmentId) {
          const candidate = Object.fromEntries(Object.entries(parsed).filter(([key]) => key !== 'assessmentId'))
          if (validSubmitPayload(candidate) && candidate.operation === 'interrupt') pending.current = candidate
        }
      } catch { pending.current = null }
    }
    queueMicrotask(() => {
      if (!owned(assessmentId, token)) return
      setState(null)
      setReport(null)
      setError(null)
      setOperation('idle')
      setPollCount(0)
      setHasPending(!!pending.current)
      setHasContinuation(false)
    setLocalRecovery(null)
    activityStartedRef.current = false
    setActivityStarted(false)
      if (assessmentId) void refresh(true)
    })
    return () => { generation.current += 1; mounted.current = false; scope.current = undefined }
  }, [assessmentId, refresh])
  useEffect(() => {
    const update = () => setPageVisible(!document.hidden)
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  useEffect(() => {
    const identity = state ? `${state.assessmentId}:${state.reportId ?? ''}` : ''
    if (state?.phase === 'report_ready' && state.status === 'completed' && reportRequested.current !== identity && operation === 'idle') void fetchReport()
  }, [state, operation, fetchReport])
  useEffect(() => {
    if (!state || !processing(state) && !(state.phase === 'report_ready' && (report?.status === 'processing' || report?.status === 'pending' || error?.reason === 'REPORT_NOT_STARTED')) || state.currentQuestion || pending.current || pollCount >= 12 || operation !== 'idle' || !pageVisible) return
    const timer = window.setTimeout(() => {
      if (document.hidden) return
      setPollCount((count) => count + 1)
      if (state.phase === 'report_ready') void fetchReport()
      else void refresh()
    }, Math.min(10000, 2500 * 2 ** Math.min(pollCount, 2)))
    return () => window.clearTimeout(timer)
  }, [state, report?.status, error?.reason, pollCount, operation, pageVisible, refresh, fetchReport])
  const register = async (participant: AssessmentParticipant) => {
    const requestedId = assessmentId
    const token = generation.current
    if (requestedId || !owned(requestedId, token)) return
    const owner = begin('registering')
    if (!owner) return
    try {
      const next = await create({ participant }).unwrap()
      if (owned(requestedId, token)) navigate(`/assessment/${encodeURIComponent(next.assessmentId)}`, { state: { assessmentIntroduction: true } })
    } catch (cause) { if (owned(requestedId, token)) setError(assessmentError(cause)) }
    finally { end(owner, requestedId, token) }
  }
  const send = async (payload: SubmitResponseDto): Promise<OperationOutcome> => {
    const requestedId = assessmentId
    const token = generation.current
    if (!requestedId || !owned(requestedId, token) || pending.current !== payload && !(continuation.current === payload && continuationPhase(current.current))) return 'not_sent'
    const owner = begin('submitting')
    if (!owner) return 'not_sent'
    trace('send', payload)
    try {
      const next = await submit({ assessmentId: requestedId, payload }).unwrap()
      if (!owned(requestedId, token)) return 'not_sent'
      commit(next, token)
      const result = reconcile(payload, current.current === next ? 'post' : 'get')
      trace('response', payload, current.current ?? undefined, result)
      return result
    } catch (cause) {
      if (!owned(requestedId, token)) return 'not_sent'
      const failure = assessmentError(cause)
      if (failure.ambiguous || failure.status === 409) {
        try {
          const next = await read({ assessmentId: requestedId }, false).unwrap()
          if (!owned(requestedId, token)) return 'not_sent'
          commit(next, token)
          if (payload.operation === 'step' && 'observation' in payload && 'event' in payload.observation && payload.observation.event === 'playback' && 'presentationMode' in payload.observation && payload.observation.presentationMode === 'text' && current.current && current.current.stateRevision > payload.expectedStateRevision) {
            const result = reconcile(payload, 'get')
            if (result === 'reconciled' || result === 'accepted') return result
          }
          if (failure.reason === 'REQUEST_CONFLICT') {
            clearPending(payload, true)
            if (continuation.current === payload) { continuation.current = null; setHasContinuation(false) }
            setError({ message: 'The saved request conflicts with another response. Check current state before continuing.', ambiguous: false, fields: {} })
            return 'rejected'
          }
          const result = reconcile(payload, 'get')
          if (result === 'accepted' || result === 'reconciled') return failure.status === 409 ? 'reconciled' : result
        } catch (recoveryCause) {
          if (!owned(requestedId, token)) return 'not_sent'
          if (assessmentError(recoveryCause).status === 'PARSING_ERROR') setError({ message: 'The assessment service returned an unexpected response.', ambiguous: true, fields: {} })
        }
        if (failure.reason === 'REQUEST_CONFLICT' || failure.reason === 'STATE_CONFLICT' && current.current && current.current.stateRevision > payload.expectedStateRevision) {
          clearPending(payload, true)
          if (continuation.current === payload) { continuation.current = null; setHasContinuation(false) }
          setError({ message: 'The saved request conflicts with another response. Check current state before continuing.', ambiguous: false, fields: {} })
          trace('rejected', payload, current.current ?? undefined, 'rejected', failure.reason)
          return 'rejected'
        }
        setError({ message: 'The saved response is unresolved. Check current state or retry the saved answer.', ambiguous: true, fields: {} })
        trace('uncertain', payload, current.current ?? undefined, 'uncertain', failure.reason)
        return 'uncertain'
      }
      if (payload.operation === 'step' && 'observation' in payload && 'event' in payload.observation && payload.observation.event === 'playback' && 'presentationMode' in payload.observation && payload.observation.presentationMode === 'text') {
        try {
          const checked = await read({ assessmentId: requestedId }, false).unwrap()
          if (!owned(requestedId, token)) return 'not_sent'
          commit(checked, token)
          const authoritative = current.current
          if (authoritative && (authoritative.stateRevision > payload.expectedStateRevision || authoritative.currentQuestion?.currentStep !== payload.step || authoritative.currentQuestion?.attemptId !== payload.attemptId)) {
            const result = reconcile(payload, 'get')
            if (result === 'reconciled' || result === 'accepted') return result
            return 'uncertain'
          }
          if (!authoritative || authoritative.stateRevision !== payload.expectedStateRevision) return 'uncertain'
        } catch {
          if (!owned(requestedId, token)) return 'not_sent'
          setError({ message: 'The text request could not be confirmed. Check the current state before trying again.', ambiguous: true, fields: {} })
          return 'uncertain'
        }
      }
      clearPending(payload, true)
      if (continuation.current === payload) { continuation.current = null; setHasContinuation(false) }
      setError(failure)
      trace('rejected', payload, current.current ?? undefined, 'rejected', failure.reason)
      return 'rejected'
    } finally { end(owner, requestedId, token) }
  }
  const submitOperation = async (intent: AssessmentOperationIntent, issued: AssessmentOperationBinding): Promise<OperationOutcome> => {
    const saved = current.current
    const question = saved?.currentQuestion
    const authorizedRecovery = !!question?.recoveryRequired && intent.operation === 'interrupt' && !!question.recoveryReason && intent.reason === question.recoveryReason && intent.observation === undefined && question.allowedOperations.includes('interrupt') && !('response' in intent)
    const choiceInteraction = question?.interaction.kind === 'choice' ? question.interaction : null
    const mediaFailure = issued.mediaFailure
    const essential = question ? choiceMediaFailureResources(question) : []
    const choiceMediaFailure = !!question && !question.recoveryRequired && choiceInteraction !== null && intent.operation === 'interrupt' && intent.reason === 'MEDIA_LOAD_FAILED' && intent.observation === undefined && !('response' in intent) && question.allowedOperations.includes('submit') && !!mediaFailure && mediaFailure.attemptId === question.attemptId && mediaFailure.step === question.currentStep && mediaFailure.stateRevision === saved?.stateRevision && Number.isSafeInteger(mediaFailure.preparationAttempt) && mediaFailure.preparationAttempt >= 0 && mediaFailure.terminal === true && safeMediaUrl(mediaFailure.resourceUrl) && essential.some((item) => item.mediaId === mediaFailure.mediaId && item.url === mediaFailure.resourceUrl && assessmentMediaIdentity(item) === mediaFailure.resourceIdentity)
    if (!owned(assessmentId, generation.current) || issued.assessmentId !== assessmentId || !saved || !question || issued.attemptId !== question.attemptId || issued.step !== question.currentStep || issued.stateRevision !== saved.stateRevision || flight.current || pending.current || saved.phase !== 'administering' || saved.status !== 'active') {
      trace('stale callback', null, saved ?? undefined, 'not_sent')
      return 'not_sent'
    }
    if (question.recoveryRequired) {
      if (!authorizedRecovery) return 'not_sent'
    } else if (choiceMediaFailure) {
      if (question.interaction.kind !== 'choice') return 'not_sent'
    } else {
      if (!question.allowedOperations.includes(intent.operation)) return 'not_sent'
      if (question.interaction.kind === 'unavailable') return 'not_sent'
      if (question.interaction.kind === 'choice') {
      if (intent.operation !== 'submit' || intent.response.kind !== 'choice' || question.interaction.selectionMode !== 'single') return 'not_sent'
      const groupId = question.interaction.optionGroupId
      const selectedId = intent.response.selectedOptionId
      const group = question.presentation.options.find((item) => item.groupId === groupId)
      if (!group?.choices.some((choice) => choice.optionId === selectedId)) return 'not_sent'
      }
      if (question.interaction.kind === 'performance' && !validChcIntent(question, intent)) { setError({ message: 'This response does not match the issued performance step.', ambiguous: false, fields: {} }); return 'rejected' }
      if (question.interaction.kind === 'constructed_activity' && !validPisaIntent(question, intent)) { setError({ message: 'Complete the issued activity fields before continuing.', ambiguous: false, fields: {} }); return 'rejected' }
      if (intent.operation === 'interrupt' && question.interaction.kind === 'choice') return 'not_sent'
    }
    const common = { attemptId: issued.attemptId, requestId: crypto.randomUUID(), expectedStateRevision: issued.stateRevision, step: issued.step }
    const clonedIntent = structuredClone(intent)
    const payload: SubmitResponseDto = { ...clonedIntent, ...common }
    if (!validSubmitPayload(payload)) { setError({ message: 'The response format is invalid.', ambiguous: false, fields: {} }); return 'rejected' }
    pending.current = payload
    persistInterruption(payload)
    setHasPending(true)
    return send(payload)
  }
  const submitChoice = (selectedOptionId: string, issued: AssessmentOperationBinding) => submitOperation({ operation: 'submit', response: { kind: 'choice', selectedOptionId } }, issued)
  const inspectActivityRecovery = (): AssessmentLocalRecoveryMarker | null => localRecovery
  const markActivityStarted = (issued: AssessmentOperationBinding): boolean => {
    const accepted = current.current
    const question = accepted?.currentQuestion
    if (!accepted || !question || issued.assessmentId !== accepted.assessmentId || issued.attemptId !== question.attemptId || issued.step !== question.currentStep || issued.stateRevision !== accepted.stateRevision || question.interaction.kind !== 'performance' || !question.interaction.activity || question.interaction.activity.boundaryStep !== issued.step || question.recoveryRequired || pending.current || flight.current) return false
    const marker: AssessmentLocalRecoveryMarker = { assessmentId: accepted.assessmentId, attemptId: question.attemptId, boundaryStep: question.interaction.activity.boundaryStep, stateRevision: accepted.stateRevision }
    try {
      if (markerKey) window.sessionStorage.setItem(markerKey, JSON.stringify(marker))
    } catch { /* Storage availability does not control the issued activity. */ }
    setLocalRecovery(null)
    activityStartedRef.current = true
    setActivityStarted(true)
    return true
  }
  const retrySaved = async () => { if (pending.current) { trace('replay', pending.current); await send(pending.current) } }
  const retryContinuation = async () => { if (continuation.current && continuationPhase(current.current)) { trace('continuation replay', continuation.current); await send(continuation.current) } }
  const retryReportRetrieval = () => { setPollCount(0); void fetchReport() }
  const generateReport = async () => {
    const requestedId = assessmentId
    const token = generation.current
    const saved = current.current
    const resume = !!saved && saved.phase === 'generating_report' && resumeReportAuthorized && !reportGenerationUncertain
    if (!requestedId || !owned(requestedId, token) || !saved || pending.current || reportGenerationUncertain || !awaitingConfirmation(saved) && !(saved.phase === 'report_failed' && saved.status === 'active' && saved.activeModel === null && saved.currentQuestion === null) && !resume) return
    const owner = begin('generating')
    if (!owner) return
    reportUncertain.current = false
    setResumeReportAuthorized(false)
    setError(null)
    try {
      const next = await generate({ assessmentId: requestedId }).unwrap()
      if (owned(requestedId, token) && commit(next, token)) {
        if (next.phase === 'report_failed') setError({ message: 'Report preparation failed. Retry report preparation.', ambiguous: false, fields: {} })
        else if (next.phase === 'generating_report' || next.phase === 'report_ready') { setReportGenerationUncertain(false); setError(null) }
      }
    } catch (cause) {
      if (owned(requestedId, token)) {
        const failure = assessmentError(cause)
        if (failure.ambiguous || failure.status === 409) {
          try {
            const next = await read({ assessmentId: requestedId }, false).unwrap()
            if (owned(requestedId, token) && commit(next, token) && (next.phase === 'generating_report' || next.phase === 'report_ready')) { reportUncertain.current = false; setReportGenerationUncertain(false); setError(null); return }
            if (owned(requestedId, token) && commit(next, token) && next.phase === 'report_failed') { reportUncertain.current = false; setReportGenerationUncertain(false); setError({ message: 'Report preparation failed. Retry report preparation.', ambiguous: false, fields: {} }); return }
          } catch { /* Keep the original report request error available for retry. */ }
        }
        if (owned(requestedId, token)) { reportUncertain.current = failure.ambiguous || failure.status === 409; setReportGenerationUncertain(reportUncertain.current); setError(reportUncertain.current ? { ...failure, ambiguous: true } : failure) }
      }
    } finally { end(owner, requestedId, token) }
  }
  const checkAgain = async () => refresh(false, true)
  return { state, report, error, operation, pollCount, reportGenerationUncertain, resumeReportAuthorized, hasPending, hasContinuation, localRecoveryRequired: !!localRecovery, activityStarted, inspectActivityRecovery, markActivityStarted, register, refresh: checkAgain, fetchReport, retryReportRetrieval, generateReport, submitChoice, submitOperation, retrySaved, retryContinuation }
}
