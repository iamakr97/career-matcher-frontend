import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Button } from '@/components/ui/button'
import { AssessmentMedia } from '@/components/assessment/AssessmentMedia'
import { ChcAudio } from '@/components/assessment/chc/ChcAudio'
import { ChcResponseControls, chcResponseAvailable, type ChcInputResponse } from '@/components/assessment/chc/ChcResponseControls'
import { ChcStimulus } from '@/components/assessment/chc/ChcStimulus'
import { chcRequiredVisualMedia, chcStimulusMedia } from '@/components/assessment/chc/chc-media'
import { choiceMedia } from '@/lib/assessment-media'
import { safeMediaUrl } from '@/lib/assessment-contract'
import { useChcStepTiming } from '@/hooks/useChcStepTiming'
import { resolveChcStepTiming, validChcIntent } from '@/lib/chc-contract'
import { useCallback, useMemo } from 'react'
import { Brain, Check, Clock, Headphones, Info, Play } from 'lucide-react'
import type { MediaReadiness } from '@/components/assessment/AssessmentMedia'
import type { OperationOutcome } from '@/hooks/useAssessmentSession'
import type { AssessmentMediaDto, AssessmentOperationIntent, AssessmentPerformanceActivityDto, AssessmentPerformanceActivityStepDto, AssessmentPerformanceStepDto, AssessmentQuestionDto, AssessmentOptionGroupDto, AssessmentPerformanceStimulusDto, ChcBatchObservationDto, ChcTaskResponse, ChcUnitItemResponse, ChcUnitResponse } from '@/types/assessment'

interface Props { assessmentId?: string; stateRevision?: number; question: AssessmentQuestionDto; step: AssessmentPerformanceStepDto; busy: boolean; locked: boolean; localRecoveryRequired?: boolean; ruleContext?: string; directContent?: string[]; onMarkActivityStarted?: () => boolean; onSubmit: (intent: AssessmentOperationIntent) => Promise<OperationOutcome>; onCheck: () => void; onLocalIntent?: (intent: AssessmentOperationIntent) => OperationOutcome; onLocalFailure?: (reason: string) => void; onLocalPresentationReady?: () => void }
const isSimpleStatic = (question: AssessmentQuestionDto, step: AssessmentPerformanceStepDto) => {
  const lexical = step.taskMode === 'audio_comprehension' && step.responseFamily === 'words_pictures_listening' && question.presentation.mode === 'text' && step.timing.playbackLimit === null && !question.presentation.media.some((item) => item.mediaType === 'audio') && step.stimulus?.media?.mediaType !== 'audio'
  return (step.taskMode === 'static_choice' || lexical) && step.questionType === 'single_select' && step.unitId === null && (step.event === 'presentation' || step.event === 'response') && !step.timing.requiresElapsedMs && step.timing.responseWindowMs === null && !!groupFor(question, step)
}
const validGrid = (s: AssessmentPerformanceStimulusDto | undefined) => { const rows = s?.gridRows ?? 0; const columns = s?.gridColumns ?? 0; return Number.isSafeInteger(rows) && Number.isSafeInteger(columns) && rows > 0 && columns > 0 && rows * columns <= 256 }
const validHighlight = (s: AssessmentPerformanceStimulusDto | undefined) => !!s && validGrid(s) && !!s.highlightOrder?.length && s.highlightOrder.every((token) => { const match = /^r([1-9]\d*)c([1-9]\d*)$/.exec(token); return !!match && Number(match[1]) <= (s.gridRows ?? 0) && Number(match[2]) <= (s.gridColumns ?? 0) })
const resourceKey = (item: AssessmentMediaDto) => `${item.mediaId}:${item.url}`
const sameText = (a?: string, b?: string) => !!a && !!b && a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase()
const missingGraphicalTokenBinding = (step: AssessmentPerformanceStepDto) => {
  const s = step.stimulus
  if (!s?.tokenMedia) return false
  const issued = [s.current, s.currentEvent?.token, ...(s.tokens ?? []), ...(s.rowA ?? []), ...(s.rowB ?? []), ...(s.studyPairs?.flatMap((pair) => [pair.cue, pair.target, ...(pair.targetSequence ?? [])]) ?? []), ...(step.responseTokens ?? [])].filter((token): token is string => !!token)
  return !s.tokenBindings?.length || issued.some((token) => !s.tokenBindings?.some((binding) => binding.token === token))
}
const useChcVisualReadiness = (step: AssessmentPerformanceStepDto, question: AssessmentQuestionDto, group: AssessmentOptionGroupDto | undefined, showOptions: boolean) => {
  const required = chcRequiredVisualMedia(step, question.presentation, group, showOptions)
  const [readiness, setReadiness] = useState<Record<string, MediaReadiness>>({})
  const [mediaAttempt, setMediaAttempt] = useState(0)
  const attemptRef = useRef(0)
  const rawAssets = [...required, ...(showOptions && group ? choiceMedia({ ...question.presentation, options: [group] }, group).options.flatMap(({ media }) => media.filter((item) => item.mediaType === 'image' || item.mediaType === 'svg')) : [])]
  const identities = new Map<string, string>()
  const conflict = rawAssets.some((item) => { const previous = identities.get(item.mediaId); identities.set(item.mediaId, item.url); return previous !== undefined && previous !== item.url })
  const mediaReady = required.every((item) => readiness[resourceKey(item)] === 'ready')
  const mediaFailed = required.some((item) => readiness[resourceKey(item)] === 'failed')
  const availability = (id: string, url: string, status: MediaReadiness) => {
    if (attemptRef.current !== mediaAttempt || !required.some((item) => item.mediaId === id && item.url === url)) return
    const key = `${id}:${url}`
    setReadiness((old) => old[key] === status ? old : { ...old, [key]: status })
  }
  const retryMedia = () => {
    setReadiness((old) => ({ ...old, ...Object.fromEntries(required.map((item) => [resourceKey(item), 'loading' as const])) }))
    attemptRef.current += 1
    setMediaAttempt(attemptRef.current)
  }
  return { required, mediaReady, mediaFailed, conflict, mediaAttempt, availability, retryMedia }
}
const groupFor = (question: AssessmentQuestionDto, step: AssessmentPerformanceStepDto) => {
  const stimulusGroup = step.stimulus?.optionGroup
  const presentationGroup = step.optionGroupId ? question.presentation.options.find((item) => item.groupId === step.optionGroupId) : question.presentation.options.length === 1 ? question.presentation.options[0] : undefined
  if (stimulusGroup && presentationGroup && (stimulusGroup.groupId !== presentationGroup.groupId || stimulusGroup.choices.length !== presentationGroup.choices.length || stimulusGroup.choices.some((choice, index) => choice.optionId !== presentationGroup.choices[index]?.optionId))) return undefined
  return stimulusGroup ?? presentationGroup
}
const invalidOptionMedia = (question: AssessmentQuestionDto, group: AssessmentOptionGroupDto | undefined) => {
  if (!group) return false
  const associated = choiceMedia({ ...question.presentation, options: [group] }, group)
  return associated.orphaned.some((item) => item.role === 'option_image' || item.role === 'option') || associated.options.some(({ choice, media }) => !choice.text?.trim() && !choice.value?.trim() && !choice.pair?.length && !choice.values?.length && !media.length || media.some((item) => item.mediaType !== 'image' && item.mediaType !== 'svg'))
}
const unavailableText = 'This activity could not be displayed correctly. Check its current state or continue to the next question.'

const ChcStaticQuestion = ({ question, step, busy, locked, onSubmit, onCheck }: Props) => {
  const group = groupFor(question, step)
  const primary = question.questionText?.trim() || question.presentation.title?.trim()
  const extras = [question.description, question.helperText, question.instructions, question.presentation.title, group?.prompt].filter((value, index, all): value is string => !!value?.trim() && !sameText(value, primary) && !all.slice(0, index).some((prior) => sameText(prior, value)))
  const visuals = useChcVisualReadiness(step, question, group, true)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [presentationAttempted, setPresentationAttempted] = useState(false)
  const [visible, setVisible] = useState(() => !document.hidden)
  const sending = useRef(false)
  const autoPresentationAttempted = useRef(false)
  const mounted = useRef(true)
  const currentStep = useRef(question.currentStep)
  useEffect(() => { currentStep.current = question.currentStep }, [question.currentStep])
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    const updateVisibility = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', updateVisibility)
    return () => document.removeEventListener('visibilitychange', updateVisibility)
  }, [])
  const invalid = !group || group.choices.length < 2 || !!step.optionGroupId && group.groupId !== step.optionGroupId || step.event === 'presentation' && (step.responseKind !== null || !question.allowedOperations.includes('step')) || step.event === 'response' && (step.responseKind !== 'option' || !question.allowedOperations.includes('submit')) || visuals.conflict || invalidOptionMedia(question, group) || !chcResponseAvailable(step, group, true)
  const send = async (intent: AssessmentOperationIntent): Promise<OperationOutcome> => {
    if (!mounted.current || sending.current || busy || locked || !question.allowedOperations.includes(intent.operation)) return 'not_sent'
    const issuedStep = question.currentStep
    sending.current = true
    setSaving(true)
    try {
      const outcome = await onSubmit(intent)
      if (mounted.current && currentStep.current === issuedStep && outcome === 'rejected') setNotice('This step was not accepted. Check the current state before continuing.')
      return outcome
    } finally { sending.current = false; if (mounted.current) setSaving(false) }
  }
  useEffect(() => {
    if (step.event !== 'presentation' || invalid || autoPresentationAttempted.current || !visuals.mediaReady || busy || locked || saving || !visible || document.hidden) return
    const issuedStep = question.currentStep
    const frame = window.requestAnimationFrame(() => {
      if (!mounted.current || currentStep.current !== issuedStep || autoPresentationAttempted.current || sending.current || busy || locked || document.hidden) return
      autoPresentationAttempted.current = true
      setPresentationAttempted(true)
      void send({ operation: 'step', observation: { event: 'presentation', ...(step.unitId ? { unitId: step.unitId } : {}) } })
    })
    return () => window.cancelAnimationFrame(frame)
  })
  const interrupt = () => { if (question.allowedOperations.includes('interrupt')) void send({ operation: 'interrupt', reason: 'Required activity material unavailable', observation: { event: 'interruption' } }) }
  const failed = visuals.mediaFailed
  const unavailable = invalid || visuals.conflict
  return <div className="min-w-0">
    {(primary || extras.length > 0) && <div className="question-head">{primary && <h2 className="prompt-flow whitespace-pre-wrap">{primary}</h2>}{extras.map((value) => value === question.helperText ? <div key={value} className="help-line"><Info className="ico" aria-hidden="true" /><p className="whitespace-pre-wrap">{value}</p></div> : <p key={value} className={value === question.description ? 'context whitespace-pre-wrap' : 'instructions whitespace-pre-wrap'}>{value}</p>)}</div>}
    {!unavailable && <><ChcStimulus step={step} media={question.presentation.media} visible questionText={question.questionText} mediaAttempt={visuals.mediaAttempt} onMediaAvailability={visuals.availability} /><ChcResponseControls key={group ? `${group.groupId}:${group.choices.map((item) => item.optionId).join(':')}` : 'missing'} step={step} group={group} media={question.presentation.media} busy={busy || locked || saving || failed} mediaReady={visuals.mediaReady} presentationOnly={step.event === 'presentation'} mediaAttempt={visuals.mediaAttempt} onAnswer={(response) => response.kind === 'option' ? send({ operation: 'submit', response: { kind: 'performance', response } }) : Promise.resolve('not_sent')} onMediaAvailability={visuals.availability} /></>}
    {failed && <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-destructive"><span>Required picture could not load. Retry the picture before continuing.</span><Button type="button" variant="outline" disabled={busy || locked || saving} onClick={visuals.retryMedia}>Retry media</Button></div>}
    {unavailable && <p role="alert" className="mt-3 text-sm text-destructive">{unavailableText}</p>}
    {notice && !locked && <p role="alert" className="mt-3 text-sm text-destructive">{notice}</p>}
    {!busy && !locked && (unavailable || failed || notice || presentationAttempted && step.event === 'presentation' && !saving) && <div className="mt-4 flex flex-wrap gap-2"><Button type="button" variant="outline" onClick={onCheck}>Check current state</Button>{question.allowedOperations.includes('interrupt') && (unavailable || failed) && <Button type="button" onClick={interrupt}>Continue to next question</Button>}</div>}
  </div>
}

const ChcNativeStep = ({ question, step, busy, locked, onSubmit, onCheck, onLocalIntent, onLocalFailure, onLocalPresentationReady, ruleContext, directContent = [] }: Props) => {
  const group = groupFor(question, step)
  const primary = question.questionText?.trim() || question.presentation.title?.trim()
  const extras = [question.description, question.helperText, question.instructions, question.presentation.title, group?.prompt, ...directContent].filter((value, index, all): value is string => !!value?.trim() && !sameText(value, primary) && !all.slice(0, index).some((prior) => sameText(prior, value)))
  const showOptions = step.event === 'response' || step.event === 'practice' || step.event === 'presentation' && !!group
  const visuals = useChcVisualReadiness(step, question, group, showOptions)
  const [notice, setNotice] = useState('')
  const [obscured, setObscured] = useState(false)
  const [saving, setSaving] = useState(false)
  const [audioPlaying, setAudioPlaying] = useState(false)
  const [practiceSelection, setPracticeSelection] = useState<string | null>(null)
  const [visible, setVisible] = useState(() => !document.hidden)
  const [presentationReady, setPresentationReady] = useState(!onLocalPresentationReady)
  const sending = useRef(false)
  const mounted = useRef(true)
  const fillerOrder = useRef<(string | null)[]>([])
  const autoSent = useRef(false)
  const presentationReported = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const s = step.stimulus
  const timing = resolveChcStepTiming(question, step)
  const sequential = timing.sequential
  const exposureCount = Number(!!s?.currentEvent) + Number(!!s?.current) + (s?.tokens?.length ?? 0) + (s?.numberTokens?.length ?? 0) + (s?.highlightOrder?.length ?? 0)
  const missingExposure = sequential && !step.exposureGap && (exposureCount !== 1 || !!s?.highlightOrder?.length && !validHighlight(s))
  const invalidHighlight = step.event === 'study' && !!s?.highlightOrder?.length && (s.highlightOrder.length !== 1 || !validHighlight(s))
  const hasStudyMaterial = !!(step.exposureGap || s?.currentEvent || s?.current || s?.studyText?.trim() || s?.studyPairs?.length || s?.studyFacts?.length || s?.rowA?.length || s?.rowB?.length || s?.tokens?.length || s?.numberTokens?.length || validHighlight(s) || chcStimulusMedia(step, question.presentation.media).length)
  const hasCueMaterial = !!(s?.cue?.trim() || chcStimulusMedia(step, question.presentation.media).length)
  const hasInterferenceMaterial = !!(s?.text?.trim() || s?.cue?.trim() || s?.currentEvent || s?.current || s?.tokens?.length || s?.numberTokens?.length || chcStimulusMedia(step, question.presentation.media).length)
  const missingTokenBinding = missingGraphicalTokenBinding(step)
  const duration = timing.durationMs
  const invalidDuration = duration !== null && (!Number.isFinite(duration) || duration < 0 || step.event === 'response' && duration === 0)
  const missingSequentialTiming = sequential && duration === null
  const audioEntries = step.event === 'playback' ? [s?.media, ...question.presentation.media.filter((item) => item.mediaType === 'audio' && !item.optionId)].filter((item): item is AssessmentMediaDto => !!item && item.mediaType === 'audio') : []
  const audioConflict = audioEntries.some((item) => item.mediaId !== audioEntries[0]?.mediaId || item.url !== audioEntries[0]?.url)
  const audio = !audioConflict ? audioEntries[0] : undefined
  const syntheticPresentation = step.event === 'presentation' && (step.stepId ?? question.currentStep) === `${step.phase}:present` && step.unitId === null && step.responseKind === null && ['sequence_memory', 'visual_memory', 'learn_retain_retrieve'].includes(step.taskMode)
  const hasPresentationMaterial = !!(syntheticPresentation || group || s?.text?.trim() || s?.cue?.trim() || s?.current || s?.currentEvent || s?.sample || s?.sampleMedia || s?.candidate || s?.cells?.length || s?.responseCells?.length || s?.cellMediaRows?.some((row) => row.length > 0) || chcStimulusMedia(step, question.presentation.media).length)
  const timedStandalone = step.event === 'response' && step.unitId === null && step.responseKind === 'option' && timing.requiresElapsedMs && question.allowedOperations.includes('submit')
  const canLocalStep = !!onLocalIntent
  const permitsStep = canLocalStep || question.allowedOperations.includes('step')
  const permitsSubmit = canLocalStep || question.allowedOperations.includes('submit')
  const missingDomain = !timing.valid || ['interruption', 'technical_failure'].includes(step.event) || step.event === 'response' && (!chcResponseAvailable(step, group) || !(step.unitId ? permitsStep : permitsSubmit) || timing.requiresElapsedMs && !step.unitId && !timedStandalone && !canLocalStep || (step.responseKind === 'cell' || step.responseKind === 'cell_set') && !step.stimulus?.cellMediaRows?.length) || step.event === 'practice' && (step.practiceRound === undefined || !step.unitId || !chcResponseAvailable(step, group, true) || !permitsStep) || step.event === 'presentation' && (!hasPresentationMaterial || !!group && !chcResponseAvailable(step, group, true)) || showOptions && invalidOptionMedia(question, group) || step.event === 'study' && !hasStudyMaterial || step.event === 'cue' && !hasCueMaterial || step.event === 'interference' && (!hasInterferenceMaterial || step.responseKind !== 'ordered' || !chcResponseAvailable(step, group) || duration === null) || step.event === 'playback' && (!audio || !safeMediaUrl(audio.url) || step.timing.playbackLimit !== 1 || step.timing.allowReplay || !permitsStep) || missingExposure || invalidHighlight || missingSequentialTiming || invalidDuration || missingTokenBinding || visuals.conflict
  const protectedStep = duration !== null || timing.requiresElapsedMs || step.event === 'playback'
  const send = async (intent: AssessmentOperationIntent): Promise<OperationOutcome> => {
    if (!mounted.current || sending.current || busy || locked || !canLocalStep && !question.allowedOperations.includes(intent.operation)) return 'not_sent'
    sending.current = true
    setSaving(true)
    try {
      const outcome = canLocalStep ? onLocalIntent(intent) : await onSubmit(intent)
      if (mounted.current && outcome === 'rejected') setNotice('This step was not accepted. Check the current state before continuing.')
      return outcome
    } finally { sending.current = false; if (mounted.current) setSaving(false) }
  }
  const { elapsedMs, remainingMs, stop, started, hasStarted, isExpired } = useChcStepTiming(duration, protectedStep && step.event !== 'playback' && !missingDomain && visuals.mediaReady && presentationReady && !obscured && !saving && !busy && !locked && visible, (elapsed) => {
    if (step.event !== 'response') setObscured(true)
    if (busy || locked || sending.current || document.hidden) { setNotice('Time ended. Check the activity or continue using the available recovery action.'); if (canLocalStep) onLocalFailure?.('The active timing boundary could not be completed safely.'); return }
      if (step.event === 'response') {
      if (step.omissionAllowed === true && step.unitId && permitsStep) void send({ operation: 'step', observation: { event: 'response', unitId: step.unitId, unitResponse: { unitId: step.unitId, state: 'omitted', elapsedMs: elapsed }, observedElapsedMs: elapsed } })
      else { setNotice('Time ended. Check the activity or continue using the available recovery action.'); if (canLocalStep) onLocalFailure?.('The response deadline expired without a permitted omission.') }
    } else if (step.event === 'interference') {
      const tokens = fillerOrder.current
      if (step.responseTokens && tokens.length === step.responseTokens.length && tokens.every((token): token is string => typeof token === 'string') && new Set(tokens).size === tokens.length) void send({ operation: 'step', observation: { event: 'interference', response: { kind: 'ordered', tokens }, observedDurationMs: elapsed } })
      else { setNotice('Complete the order to continue. Check current state for recovery.'); if (canLocalStep) onLocalFailure?.('The interference deadline expired before the required order was complete.') }
    } else if (permitsStep) void send({ operation: 'step', observation: { event: step.event, ...(step.unitId ? { unitId: step.unitId } : {}), observedDurationMs: elapsed } })
    else { setNotice(unavailableText); if (canLocalStep) onLocalFailure?.('The issued activity step cannot be recorded with the available operations.') }
  })
  const [elapsedDisplay, setElapsedDisplay] = useState(0)
  useEffect(() => {
    if (step.event !== 'response' || !timing.requiresElapsedMs || duration !== null || !started || saving || busy) return
    const interval = window.setInterval(() => setElapsedDisplay(Math.floor((elapsedMs() ?? 0) / 1000)), 100)
    return () => window.clearInterval(interval)
  }, [step.event, timing.requiresElapsedMs, duration, started, saving, busy, elapsedMs])
  useEffect(() => {
    if (canLocalStep && missingDomain) onLocalFailure?.('The issued active step has no safe response domain or required timing contract.')
  }, [canLocalStep, missingDomain, onLocalFailure])
  useEffect(() => {
    if (!protectedStep) return
    const change = () => {
      setVisible(!document.hidden)
      if (document.hidden && (hasStarted() || audioPlaying)) { stop(); if (step.event !== 'playback') setObscured(true); setNotice('This activity was interrupted. Check its current state before continuing.'); onLocalFailure?.('The page became hidden during protected activity.') }
    }
    document.addEventListener('visibilitychange', change)
    return () => document.removeEventListener('visibilitychange', change)
  }, [protectedStep, hasStarted, audioPlaying, stop, step.event, onLocalFailure])
  useEffect(() => {
    if (protectedStep && visuals.mediaFailed && hasStarted() && !obscured) {
      stop()
      queueMicrotask(() => { if (mounted.current) { setObscured(true); setNotice('The current material could not be completed. Check its state or use the available recovery action.'); onLocalFailure?.('Required media failed during protected activity.') } })
    }
  }, [protectedStep, visuals.mediaFailed, hasStarted, obscured, stop, onLocalFailure])
  useEffect(() => {
    if (!canLocalStep || !onLocalPresentationReady || step.event !== 'response' || missingDomain || presentationReported.current || !visuals.mediaReady || visuals.mediaFailed || !visible || locked || document.hidden) return
    const frame = window.requestAnimationFrame(() => {
      if (!mounted.current || presentationReported.current || document.hidden) return
      presentationReported.current = true
      onLocalPresentationReady()
      setPresentationReady(true)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [canLocalStep, onLocalPresentationReady, step.event, missingDomain, visuals.mediaReady, visuals.mediaFailed, visible, locked])
  const answer = (response: ChcInputResponse): Promise<OperationOutcome> => {
    if (step.event === 'practice') {
      if (!step.practiceRound || !step.unitId || response.kind !== 'option' || missingDomain || !visuals.mediaReady) return Promise.resolve('not_sent')
      if (canLocalStep) { setPracticeSelection(response.optionId); return Promise.resolve('accepted') }
      return send({ operation: 'step', observation: { event: 'practice', unitId: step.unitId, practiceRound: step.practiceRound, unitResponse: { unitId: step.unitId, state: 'submitted', response } } })
    }
    if (step.event !== 'response' || missingDomain || !visuals.mediaReady || !presentationReady || !visible || document.hidden || obscured || sending.current || busy || locked || timing.requiresElapsedMs && (!hasStarted() || isExpired())) return Promise.resolve('not_sent')
    const measured = timing.requiresElapsedMs ? elapsedMs() : null
    if (timing.requiresElapsedMs && (measured === null || !Number.isFinite(measured) || measured <= 0)) { setNotice('Timing could not be measured. Check current state before continuing.'); if (canLocalStep) onLocalFailure?.('Required response timing could not be measured.'); return Promise.resolve('not_sent') }
    if (step.unitId && (response.kind === 'option' || response.kind === 'cell' || response.kind === 'cell_set')) {
      const item: ChcUnitItemResponse = response
      if (timing.requiresElapsedMs) stop()
      return send({ operation: 'step', observation: { event: 'response', unitId: step.unitId, unitResponse: { unitId: step.unitId, state: 'submitted', response: item, ...(measured !== null ? { elapsedMs: measured } : {}) }, ...(measured !== null ? { observedElapsedMs: measured } : {}) } })
    }
    if (timedStandalone && response.kind === 'option' && measured !== null) { stop(); return send({ operation: 'submit', response: { kind: 'performance', response }, observation: { event: 'response', observedElapsedMs: measured } }) }
    if (canLocalStep && !step.unitId && (response.kind === 'option' || response.kind === 'ordered' || response.kind === 'filtered_ordered') && (!timing.requiresElapsedMs || measured !== null)) {
      if (timing.requiresElapsedMs) stop()
      return send({ operation: 'submit', response: { kind: 'performance', response }, ...(measured !== null ? { observation: { event: 'response', observedElapsedMs: measured } } : {}) })
    }
    if (!step.unitId && !timing.requiresElapsedMs && (response.kind === 'option' || response.kind === 'ordered' || response.kind === 'filtered_ordered')) return send({ operation: 'submit', response: { kind: 'performance', response } })
    return Promise.resolve('not_sent')
  }
  const acknowledge = () => { if (!missingDomain && !obscured && duration === null && permitsStep) void send({ operation: 'step', observation: { event: step.event, ...(step.unitId ? { unitId: step.unitId } : {}) } }) }
  useEffect(() => {
    const internal = canLocalStep && step.event === 'presentation' || step.event === 'presentation' && ['static_choice', 'timed_fluency'].includes(step.taskMode) || ['hide', 'retention'].includes(step.event) && duration === null
    if (!internal || autoSent.current || missingDomain || !visuals.mediaReady || visuals.mediaFailed || obscured || busy || locked || saving || !visible || !permitsStep) return
    const frame = window.requestAnimationFrame(() => {
      if (autoSent.current || sending.current || document.hidden) return
      autoSent.current = true
      acknowledge()
    })
    return () => window.cancelAnimationFrame(frame)
  })
  const interrupt = () => {
    if (canLocalStep) { onLocalFailure?.('Learner requested activity recovery.'); return }
    if (!question.allowedOperations.includes('interrupt')) return
    const measured = protectedStep ? elapsedMs() : null
    const reason = step.event === 'playback' ? 'Audio unavailable' : 'Required activity material unavailable'
    void send({ operation: 'interrupt', reason, observation: { event: 'interruption', ...(step.unitId ? { unitId: step.unitId } : {}), ...(measured !== null ? { observedElapsedMs: measured } : {}) } })
  }
  const continuePractice = () => {
    if (practiceSelection && step.unitId && step.practiceRound !== undefined) void send({ operation: 'step', observation: { event: 'practice', unitId: step.unitId, practiceRound: step.practiceRound, unitResponse: { unitId: step.unitId, state: 'submitted', response: { kind: 'option', optionId: practiceSelection } } } })
  }
  const canRetryMedia = !protectedStep || !started && !obscured && !audioPlaying
  const practiceCorrect = !!practiceSelection && !!step.practiceCorrectOptionId && practiceSelection === step.practiceCorrectOptionId
  const practiceAnswer = group?.choices.find((choice) => choice.optionId === step.practiceCorrectOptionId)
  const practiceAnswerLabel = practiceAnswer?.text?.trim() || practiceAnswer?.value?.trim() || practiceAnswer?.values?.join(' · ') || practiceAnswer?.pair?.join(' · ')
  const phaseName = step.event === 'practice' && step.practiceRound !== undefined ? `Practice · ${step.practiceRound}` : step.event === 'response' ? step.taskMode === 'static_choice' ? timing.requiresElapsedMs ? 'Activity in progress' : '' : step.unitIndex !== null && step.unitCount !== null ? `Round ${step.unitIndex} of ${step.unitCount}` : 'Recall phase' : step.event === 'study' ? step.phase === 'study_card_A' ? 'Study Card A' : step.phase === 'study_card_B' ? 'Study Card B' : step.phase === 'study_row_A' ? 'Study Row A' : step.phase === 'study_row_B' ? 'Study Row B' : s?.currentEvent ? 'Watch the rows' : step.taskMode === 'visual_memory' && !sequential ? 'Study the picture' : s?.studyText || s?.studyFacts?.length || s?.studyPairs?.length ? 'Study the information' : 'Watch carefully' : step.event === 'cue' ? 'Watch the rule' : step.event === 'interference' ? 'Short activity' : step.event === 'retention' || step.event === 'hide' ? 'Please wait' : ''
  const displayTime = remainingMs !== null ? Math.max(0, Math.ceil(remainingMs / 1000)) : null
  return <div className="player min-w-0">
    {phaseName && <div className="phasebar"><span className="phase-name">{phaseName}</span>{displayTime !== null && !obscured && started ? <div className="time-chip" role="timer"><strong>{String(Math.floor(displayTime / 60)).padStart(2, '0')}:{String(displayTime % 60).padStart(2, '0')}</strong><span>Time remaining</span></div> : step.event === 'response' && timing.requiresElapsedMs && started && <div className="time-chip" role="timer"><strong>{String(Math.floor(elapsedDisplay / 60)).padStart(2, '0')}:{String(elapsedDisplay % 60).padStart(2, '0')}</strong><span>Elapsed time</span></div>}</div>}
    {step.event !== 'playback' && (primary || extras.length > 0) && <div className="question-head">{primary && <h2 className="prompt-flow whitespace-pre-wrap">{primary}</h2>}{extras.map((value) => value === question.helperText ? <div key={value} className="help-line"><Info className="ico" aria-hidden="true" /><p className="whitespace-pre-wrap">{value}</p></div> : <p key={value} className={value === question.description ? 'context whitespace-pre-wrap' : 'instructions whitespace-pre-wrap'}>{value}</p>)}</div>}
    {ruleContext && step.event === 'response' && step.responseKind === 'filtered_ordered' && <p className="mb-3 rounded-[10px] border border-slate-200 bg-blue-50 p-3 text-sm font-medium text-slate-800">{ruleContext}</p>}
    {step.unitIndex !== null && step.unitCount !== null && !phaseName.startsWith('Round ') && <p className="mt-3 text-sm text-slate-500">Part {step.unitIndex} of {step.unitCount}</p>}
    {obscured ? <div aria-label="Activity material hidden" className="mt-3 min-h-32 rounded-lg border border-slate-200 bg-slate-50" /> : !missingDomain && <div className={protectedStep && step.event !== 'playback' && !started ? 'invisible' : undefined} aria-hidden={protectedStep && step.event !== 'playback' && !started}><ChcStimulus step={step} media={question.presentation.media} visible questionText={question.questionText} mediaAttempt={visuals.mediaAttempt} onMediaAvailability={visuals.availability} /></div>}
    {!obscured && !missingDomain && showOptions && group && <div className={protectedStep && step.event !== 'playback' && !started ? 'invisible' : undefined} aria-hidden={protectedStep && step.event !== 'playback' && !started}><ChcResponseControls step={step} group={group} media={question.presentation.media} busy={busy || locked || saving || !!practiceSelection || visuals.mediaFailed || protectedStep && step.event !== 'playback' && !started || step.event === 'response' && isExpired()} mediaReady={visuals.mediaReady && presentationReady} presentationOnly={step.event === 'presentation'} mediaAttempt={visuals.mediaAttempt} onAnswer={answer} onMediaAvailability={visuals.availability} /></div>}
    {practiceSelection && <div className={`notice mt-4 ${practiceCorrect ? 'success' : step.practiceCorrectOptionId ? 'error' : ''}`} role="status"><Info className="ico" aria-hidden="true" /><div><strong>{step.practiceCorrectOptionId ? practiceCorrect ? 'That’s right.' : 'Not quite.' : 'Practice response recorded.'}</strong><p>{practiceCorrect ? 'Continue to the next step.' : practiceAnswerLabel ? `The intended practice answer is ${practiceAnswerLabel}.` : 'Continue to the next step.'}</p><Button type="button" className="mt-3" disabled={busy || locked || saving} onClick={continuePractice}>Continue</Button></div></div>}
    {!obscured && !missingDomain && (step.event === 'response' || step.event === 'interference') && step.responseKind !== null && !group && <div className={protectedStep && !started ? 'invisible' : undefined} aria-hidden={protectedStep && !started}><ChcResponseControls step={step} media={question.presentation.media} busy={busy || locked || saving || visuals.mediaFailed || protectedStep && !started} mediaReady={visuals.mediaReady} onAnswer={answer} onOrderChange={(tokens) => { fillerOrder.current = tokens }} onMediaAvailability={visuals.availability} /></div>}
    {!obscured && !missingDomain && step.event === 'playback' && audio && step.timing.playbackLimit !== null && <ChcAudio key={`${question.attemptId}:${step.stepId ?? question.currentStep}:${step.unitId ?? ''}:${audio.mediaId}:${audio.url}`} currentStep={step.stepId ?? question.currentStep} media={audio} guidance={question.description} limit={step.timing.playbackLimit} allowReplay={step.timing.allowReplay} busy={busy || locked || saving} onPlayingChange={(playing) => { setAudioPlaying(playing); if (playing) setNotice('') }} onComplete={(count, elapsed) => { if (busy || locked || count !== 1) { setNotice(unavailableText); onLocalFailure?.('Audio playback completed after the activity binding changed.'); return } void send({ operation: 'step', observation: { event: 'playback', ...(step.unitId ? { unitId: step.unitId } : {}), playbackCount: 1, observedDurationMs: elapsed } }) }} onFailure={(started) => { if (canLocalStep && started) onLocalFailure?.('Audio playback was interrupted.'); setNotice(started ? 'Playback was interrupted. Use the recovery action below.' : 'Audio could not load. Retry audio or resolve this activity.') }} />}
    {!obscured && !missingDomain && ['acknowledgement', 'presentation', 'study', 'cue'].includes(step.event) && duration === null && !(step.event === 'presentation' && (canLocalStep || ['static_choice', 'timed_fluency'].includes(step.taskMode))) && permitsStep && <Button className="mt-3 min-h-11" type="button" disabled={busy || locked || saving || !visuals.mediaReady} onClick={acknowledge}>{step.event === 'presentation' ? 'Start activity' : step.event === 'study' ? 'Continue to questions' : 'Continue'}</Button>}
    <p role="status" aria-live="polite" className="mt-2 min-h-5 text-sm text-blue-700">{saving ? 'Saving…' : ''}</p>
    {missingDomain && <p role="alert" className="mt-3 text-sm text-destructive">{missingTokenBinding ? 'This activity is missing issued individual artwork for one or more graphical tokens. It is unavailable until those bindings are provided.' : audioConflict ? 'Conflicting audio bindings were issued for this step. Check the current state or skip this activity.' : step.responseKind === 'cell' || step.responseKind === 'cell_set' ? 'The issued task has no verified mapping from artwork regions to response positions. Use recovery for this activity.' : unavailableText}</p>}
    {visuals.mediaFailed && !obscured && <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-destructive"><span>Required picture could not load. Retry the picture before continuing.</span>{canRetryMedia && <Button type="button" variant="outline" disabled={busy || locked || saving} onClick={visuals.retryMedia}>Retry media</Button>}</div>}
    {notice && !locked && <p role="alert" className="mt-3 text-sm text-destructive">{notice}</p>}
    {!busy && !locked && (obscured || missingDomain || visuals.mediaFailed || notice) && <div className="mt-4 flex flex-wrap gap-2"><Button type="button" variant="outline" onClick={onCheck}>Check current state</Button>{question.allowedOperations.includes('interrupt') && <Button type="button" onClick={interrupt}>{step.event === 'playback' ? 'Skip this activity' : 'Continue to next question'}</Button>}</div>}
  </div>
}
const activityMedia = (activity: AssessmentPerformanceActivityDto): AssessmentMediaDto[] => {
  const media = [...activity.introduction.media]
  for (const step of activity.steps) {
    media.push(...step.presentation.media.filter((item) => !step.stimulus?.tokenBindings?.length || item.mediaId !== step.stimulus.tokenMedia?.mediaId && item.url !== step.stimulus.tokenMedia?.url))
    if (step.stimulus?.media && (!step.stimulus.tokenBindings?.length || step.stimulus.media.mediaId !== step.stimulus.tokenMedia?.mediaId && step.stimulus.media.url !== step.stimulus.tokenMedia?.url)) media.push(step.stimulus.media)
    if (step.stimulus?.tokenBindings?.length) media.push(...step.stimulus.tokenBindings.map((binding) => binding.media))
    else if (step.stimulus?.tokenMedia) media.push(step.stimulus.tokenMedia)
    if (step.stimulus?.sampleMedia) media.push(step.stimulus.sampleMedia)
    if (step.stimulus?.cellMediaRows) media.push(...step.stimulus.cellMediaRows.flat())
    const groups = [...step.presentation.options, ...(step.stimulus?.optionGroup ? [step.stimulus.optionGroup] : [])]
    for (const group of groups) {
      const resolved = choiceMedia({ ...step.presentation, options: [group] }, group)
      media.push(...resolved.options.flatMap((item) => item.media))
    }
  }
  return media
}

const preloadSource = (url: string, mediaType: AssessmentMediaDto['mediaType'], cancelers: Set<() => void>): Promise<boolean> => new Promise((resolve) => {
  if (!safeMediaUrl(url)) { resolve(false); return }
  let finished = false
  let timeout = 0
  const element = mediaType === 'audio' ? document.createElement('audio') : mediaType === 'video' ? document.createElement('video') : new Image()
  const finish = (ready: boolean) => {
    if (finished) return
    finished = true
    window.clearTimeout(timeout)
    if (element instanceof HTMLMediaElement) {
      element.removeEventListener('loadeddata', onReady)
      element.removeEventListener('canplay', onReady)
      element.removeEventListener('error', onError)
    } else {
      element.onload = null
      element.onerror = null
    }
    cancelers.delete(cancel)
    if (!ready && element instanceof HTMLMediaElement) { element.removeAttribute('src'); element.load() }
    resolve(ready)
  }
  const onReady = () => finish(true)
  const onError = () => finish(false)
  const cancel = () => finish(false)
  cancelers.add(cancel)
  timeout = window.setTimeout(() => finish(false), 15000)
  if (element instanceof HTMLMediaElement) {
    element.preload = 'auto'
    element.addEventListener('loadeddata', onReady, { once: true })
    element.addEventListener('canplay', onReady, { once: true })
    element.addEventListener('error', onError, { once: true })
    element.src = url
    element.load()
  } else {
    element.onload = () => { void element.decode().then(() => finish(true)).catch(onError) }
    element.onerror = onError
    element.src = url
  }
})

const preloadMedia = async (media: AssessmentMediaDto, cancelers: Set<() => void>): Promise<boolean> => {
  if (await preloadSource(media.url, media.mediaType, cancelers)) return true
  return !!media.fallback && preloadSource(media.fallback.url, media.fallback.mediaType, cancelers)
}

const useBatchMediaReadiness = (activity: AssessmentPerformanceActivityDto, enabled: boolean) => {
  const assets = useMemo(() => activityMedia(activity), [activity])
  const key = assets.flatMap((item) => [item.url, item.fallback?.url ?? '']).join('|')
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ key: string; attempt: number; ready: boolean } | null>(null)
  useEffect(() => {
    if (!enabled) return
    let active = true
    const cancelers = new Set<() => void>()
    const byUrl = new Map<string, AssessmentMediaDto>()
    for (const item of assets) {
      byUrl.set(`${item.mediaType}:${item.url}:${item.fallback?.mediaType ?? ''}:${item.fallback?.url ?? ''}`, item)
    }
    void Promise.all([...byUrl.values()].map((item) => preloadMedia(item, cancelers))).then((readiness) => {
      if (active) setResult({ key, attempt, ready: readiness.every(Boolean) })
    })
    return () => { active = false; for (const cancel of cancelers) cancel() }
  }, [assets, attempt, enabled, key])
  return { state: result?.key === key && result.attempt === attempt ? result.ready ? 'ready' as const : 'failed' as const : enabled ? 'loading' as const : 'ready' as const, retry: () => setAttempt((value) => value + 1) }
}

const noIssuedTiming = (step: AssessmentPerformanceActivityStepDto): boolean => !step.timing.requiresElapsedMs && step.timing.studyExposureMs === null && step.timing.perTokenExposureMs === null && step.timing.interTokenGapMs === null && step.timing.retentionDelayMs === null && step.timing.ruleCueExposureMs === null && step.timing.interferenceDurationMs === null && step.timing.responseWindowMs === null && step.timing.interUnitGapMs === null
const isDirectBatchChoice = (activity: AssessmentPerformanceActivityDto): boolean => {
  if (activity.checkpoint !== 'final' || activity.practiceFeedback || activity.practiceRequirements || activity.steps.length !== 2) return false
  const [presentation, response] = activity.steps
  const intro = activity.introduction.timing
  const noIntroExposure = intro.studyExposureMs === null && intro.perTokenExposureMs === null && intro.interTokenGapMs === null && intro.retentionDelayMs === null && intro.ruleCueExposureMs === null && intro.interferenceDurationMs === null && intro.interUnitGapMs === null && intro.playbackLimit === null && !intro.allowReplay
  return presentation?.taskMode === 'static_choice' && response?.taskMode === 'static_choice' && presentation.questionType === 'single_select' && presentation.event === 'presentation' && presentation.unitId === null && presentation.responseKind === null && response.event === 'response' && response.unitId === null && response.responseKind === 'option' && response.questionType === 'single_select' && noIssuedTiming(presentation) && noIntroExposure && (!intro.requiresElapsedMs || response.timing.requiresElapsedMs) && (intro.responseWindowMs === null || intro.responseWindowMs === response.timing.responseWindowMs) && response.timing.studyExposureMs === null && response.timing.perTokenExposureMs === null && response.timing.interTokenGapMs === null && response.timing.retentionDelayMs === null && response.timing.ruleCueExposureMs === null && response.timing.interferenceDurationMs === null && response.timing.interUnitGapMs === null && response.timing.playbackLimit === null && !response.timing.allowReplay
}

const coordinatedTwoBack = (question: AssessmentQuestionDto, steps: AssessmentPerformanceActivityStepDto[], index: number): boolean => {
  const study = steps[index]
  const presentation = steps[index + 1]
  const response = steps[index + 2]
  if (!study || !presentation || !response || study.taskMode !== 'visual_memory' || study.event !== 'study' || study.exposureGap || !resolveChcStepTiming(question, study).sequential || !study.stimulus?.current || !study.stimulus.tokenBindings?.some((binding) => binding.token === study.stimulus?.current) || !study.timing.perTokenExposureMs || presentation.event !== 'presentation' || !presentation.unitId || study.unitId !== null && study.unitId !== presentation.unitId || presentation.unitId !== response.unitId || response.event !== 'response' || response.responseKind !== 'option' || !response.timing.requiresElapsedMs || !response.timing.responseWindowMs || !noIssuedTiming(presentation)) return false
  const group = groupFor({ ...question, presentation: response.presentation }, response)
  const symbol = study.stimulus.tokenBindings.find((binding) => binding.token === study.stimulus?.current)?.media
  return !!symbol && chcStimulusMedia(study, study.presentation.media).every((item) => item.mediaId === symbol.mediaId && item.url === symbol.url) && !!group && group.choices.length === 2 && chcResponseAvailable(response, group) && !response.stimulus?.current && !response.stimulus?.currentEvent
}

interface TwoBackProps { question: AssessmentQuestionDto; study: AssessmentPerformanceActivityStepDto; presentation: AssessmentPerformanceActivityStepDto; response: AssessmentPerformanceActivityStepDto; group: AssessmentOptionGroupDto; onComplete: (observations: ChcBatchObservationDto[]) => void; onFailure: (reason: string) => void }
const TwoBackRound = ({ question, study, presentation, response, group, onComplete, onFailure }: TwoBackProps) => {
  const callbacks = useRef({ onComplete, onFailure })
  useEffect(() => { callbacks.current = { onComplete, onFailure } }, [onComplete, onFailure])
  const startedAt = useRef<number | null>(null)
  const exposure = useRef<number | null>(null)
  const answer = useRef<{ optionId: string; elapsedMs: number } | null>(null)
  const omission = useRef<number | null>(null)
  const finished = useRef(false)
  const [readyMedia, setReadyMedia] = useState<Record<string, MediaReadiness>>({})
  const [visible, setVisible] = useState(false)
  const [symbolVisible, setSymbolVisible] = useState(true)
  const [responseClosed, setResponseClosed] = useState(false)
  const symbolMedia = study.stimulus?.tokenBindings?.find((binding) => binding.token === study.stimulus?.current)?.media
  const requiredMedia = [...(symbolMedia ? [symbolMedia] : []), ...choiceMedia({ ...response.presentation, options: [group] }, group).options.flatMap(({ media }) => media.filter((item) => item.mediaType === 'image' || item.mediaType === 'svg'))]
  const mediaFailed = requiredMedia.some((item) => readyMedia[resourceKey(item)] === 'failed')
  const mediaReady = requiredMedia.every((item) => readyMedia[resourceKey(item)] === 'ready')
  const onMediaAvailability = (id: string, url: string, readiness: MediaReadiness) => setReadyMedia((old) => old[`${id}:${url}`] === readiness ? old : { ...old, [`${id}:${url}`]: readiness })
  const finish = useCallback(() => {
    if (finished.current || exposure.current === null || (!answer.current && omission.current === null)) return
    const elapsedMs = answer.current?.elapsedMs ?? omission.current
    if (elapsedMs === null) return
    finished.current = true
    const unitId = response.unitId
    if (!unitId) { callbacks.current.onFailure('The scored unit identity was lost.'); return }
    const unitResponse: ChcUnitResponse = answer.current ? { unitId, state: 'submitted', response: { kind: 'option', optionId: answer.current.optionId }, elapsedMs } : { unitId, state: 'omitted', elapsedMs }
    callbacks.current.onComplete([
      { stepId: study.stepId, event: 'study', ...(study.unitId ? { unitId: study.unitId } : {}), observedDurationMs: exposure.current },
      { stepId: presentation.stepId, event: 'presentation', unitId },
      { stepId: response.stepId, event: 'response', unitId, unitResponse, observedElapsedMs: elapsedMs },
    ])
  }, [study.stepId, study.unitId, presentation.stepId, response.stepId, response.unitId])
  useEffect(() => {
    if (!mediaReady || mediaFailed) return
    let exposureTimer = 0
    let responseTimer = 0
    const frame = window.requestAnimationFrame(() => {
      if (document.hidden) { callbacks.current.onFailure('The page became hidden before the symbol appeared.'); return }
      flushSync(() => setVisible(true))
      const onset = performance.now()
      startedAt.current = onset
      exposureTimer = window.setTimeout(() => {
        exposure.current = performance.now() - onset
        setSymbolVisible(false)
        finish()
      }, study.timing.perTokenExposureMs ?? 0)
      responseTimer = window.setTimeout(() => {
        setResponseClosed(true)
        if (!answer.current) {
          if (!response.omissionAllowed) { callbacks.current.onFailure('The response deadline expired without a permitted omission.'); return }
          omission.current = performance.now() - onset
        }
        finish()
      }, response.timing.responseWindowMs ?? 0)
    })
    return () => { window.cancelAnimationFrame(frame); window.clearTimeout(exposureTimer); window.clearTimeout(responseTimer) }
  }, [study.timing.perTokenExposureMs, response.timing.responseWindowMs, response.omissionAllowed, finish, mediaReady, mediaFailed])
  useEffect(() => { if (mediaFailed) callbacks.current.onFailure('Required symbol artwork failed before visible onset.') }, [mediaFailed])
  const choose = (value: ChcInputResponse): Promise<OperationOutcome> => {
    const onset = startedAt.current
    if (value.kind !== 'option' || onset === null || answer.current || omission.current !== null || responseClosed || finished.current || document.hidden) return Promise.resolve('not_sent')
    const elapsedMs = performance.now() - onset
    if (elapsedMs <= 0) { callbacks.current.onFailure('Response timing could not be measured.'); return Promise.resolve('not_sent') }
    answer.current = { optionId: value.optionId, elapsedMs }
    setResponseClosed(true)
    finish()
    return Promise.resolve('accepted')
  }
  const prompt = response.questionText?.trim() || response.presentation.title?.trim() || question.questionText?.trim()
  return <div className="player"><div className="phasebar"><span className="phase-name">{response.unitIndex !== null && response.unitCount !== null ? `Round ${response.unitIndex} of ${response.unitCount}` : 'Activity in progress'}</span></div>{prompt && <div className="question-head center"><h2>{prompt}</h2></div>}<div className={visible ? undefined : 'invisible'}><div className="focus-stage" aria-label="Current symbol">{symbolVisible && symbolMedia && <span className="shape-token"><AssessmentMedia media={symbolMedia} variant="chc-stimulus" alt="Current symbol" retryable={false} onAvailability={(_id, _ready, readiness) => onMediaAvailability(symbolMedia.mediaId, symbolMedia.url, readiness)} /></span>}</div><ChcResponseControls step={response} group={group} media={response.presentation.media} busy={!visible || responseClosed} mediaReady={mediaReady} onAnswer={choose} onMediaAvailability={onMediaAvailability} /></div>{!mediaReady && <p role="status">Preparing the issued symbol and choices…</p>}</div>
}

interface BatchProps extends Omit<Props, 'step' | 'onLocalIntent' | 'onLocalFailure' | 'onLocalPresentationReady'> { activity: AssessmentPerformanceActivityDto }
const BatchExecutor = ({ assessmentId, stateRevision, question, activity, busy, locked, localRecoveryRequired = false, onMarkActivityStarted, onSubmit, onCheck }: BatchProps) => {
  const directChoice = isDirectBatchChoice(activity)
  const [activeIndex, setActiveIndex] = useState(directChoice ? 1 : 0)
  const [started, setStarted] = useState(false)
  const observationsRef = useRef<ChcBatchObservationDto[]>([])
  const outerResponse = useRef<ChcTaskResponse | null>(null)
  const [failedReason, setFailedReason] = useState('')
  const [retainedRule, setRetainedRule] = useState('')
  const [gapTarget, setGapTarget] = useState<{ index: number; deadline: number } | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const frozen = useRef(false)
  const mounted = useRef(true)
  const runKey = `${assessmentId ?? ''}:${question.attemptId}:${stateRevision ?? ''}:${activity.boundaryStep}`
  const preload = useBatchMediaReadiness(activity, !localRecoveryRequired && !question.recoveryRequired)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    if (!directChoice || started || preload.state !== 'ready' || busy || locked || document.hidden || localRecoveryRequired || question.recoveryRequired) return
    const frame = window.requestAnimationFrame(() => {
      if (document.hidden) return
      if ((activity.steps[1]?.timing.requiresElapsedMs || activity.steps[1]?.timing.responseWindowMs !== null) && !onMarkActivityStarted?.()) { setFailedReason('This browser could not save the activity recovery marker. The protected activity has not started.'); return }
      setStarted(true)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [directChoice, started, preload.state, busy, locked, localRecoveryRequired, question.recoveryRequired, activity.steps, onMarkActivityStarted])
  const activeStep = activity.steps[activeIndex]
  const protectedActivity = activity.steps.some((step) => ['practice', 'study', 'retention', 'cue', 'interference', 'playback'].includes(step.event) || step.event === 'response' && (step.timing.requiresElapsedMs || step.timing.responseWindowMs !== null))
  const uncoordinatedOverlap = activity.steps.some((step, index) => {
    const presentation = activity.steps[index + 1]
    return step.taskMode === 'visual_memory' && step.event === 'study' && resolveChcStepTiming(question, step).sequential && !step.exposureGap && presentation?.event === 'presentation' && !coordinatedTwoBack(question, activity.steps, index)
  })
  const introStep = activity.steps[0]?.event === 'acknowledgement' ? activity.steps[0] : undefined
  const introMedia = useMemo(() => [...activity.introduction.media, ...(introStep?.presentation.media ?? [])].filter((item) => item.mediaType === 'image' || item.mediaType === 'svg').filter((item, index, all) => all.findIndex((other) => other.mediaId === item.mediaId && other.url === item.url) === index), [activity, introStep])
  const [introReadiness, setIntroReadiness] = useState<Record<string, MediaReadiness>>({})
  const introReady = introMedia.every((item) => introReadiness[resourceKey(item)] === 'ready')
  const onIntroMedia = (id: string, url: string, status: MediaReadiness) => setIntroReadiness((old) => old[`${id}:${url}`] === status ? old : { ...old, [`${id}:${url}`]: status })
  const appendOnly = (observation: ChcBatchObservationDto) => {
    if (observationsRef.current.some((item) => item.stepId === observation.stepId)) return false
    const next = [...observationsRef.current, observation]
    observationsRef.current = next
    return true
  }
  const sendCheckpoint = async (batch: ChcBatchObservationDto[], response: ChcTaskResponse | null) => {
    if (frozen.current || !mounted.current) return
    let intent: AssessmentOperationIntent
    if (activity.checkpoint === 'practice') intent = { operation: 'step', observation: undefined, observations: batch }
    else {
      let taskResponse = response
      if (activity.steps.some((step) => step.event === 'response' && step.unitId !== null)) {
        const units = batch.flatMap((observation) => {
          const step = activity.steps.find((item) => item.stepId === observation.stepId)
          return step?.event === 'response' && step.unitId !== null && observation.unitResponse ? [observation.unitResponse] : []
        })
        taskResponse = { kind: 'unit_stream', units }
      }
      if (!taskResponse) { setFailedReason('The issued final response is unavailable. Check the current state or resolve this activity.'); return }
      intent = { operation: 'submit', response: { kind: 'performance', response: taskResponse }, observations: batch }
    }
    if (!validChcIntent(question, intent)) { setFailedReason('The completed activity does not match its issued contract. Check the current state or resolve this activity.'); return }
    frozen.current = true
    setSubmitting(true)
    const outcome = await onSubmit(intent)
    if (!mounted.current) return
    setSubmitting(false)
    if (outcome === 'accepted' || outcome === 'reconciled') setSubmitted(true)
    else setFailedReason(outcome === 'uncertain' ? 'The checkpoint result is unresolved. Retry the saved submission or check current state.' : 'The checkpoint was not accepted. Check current state or resolve this activity.')
  }
  const recordIntent = (index: number, step: AssessmentPerformanceActivityStepDto, intent: AssessmentOperationIntent): OperationOutcome => {
    if (!mounted.current || frozen.current || index !== activeIndex || activity.steps[index]?.stepId !== step.stepId) return 'not_sent'
    if (step.event === 'cue') setRetainedRule(step.stimulus?.cue?.trim() || step.stimulus?.text?.trim() || step.instructions?.trim() || step.questionText?.trim() || '')
    let response: ChcTaskResponse | null = null
    if (intent.operation === 'submit' && intent.response.kind === 'performance') {
      response = intent.response.response
      outerResponse.current = response
    }
    const raw = 'observation' in intent ? intent.observation : undefined
    const observed: ChcBatchObservationDto = raw && 'event' in raw
      ? { stepId: step.stepId, ...raw }
      : { stepId: step.stepId, event: step.event, ...(step.unitId ? { unitId: step.unitId } : {}) }
    if (directChoice && step.event === 'response' && !observationsRef.current.some((item) => item.stepId === activity.steps[0]?.stepId)) {
      setFailedReason('The presentation was not ready before the answer. Check current state.')
      return 'rejected'
    }
    if (observed.event !== step.event || !appendOnly(observed)) { setFailedReason('An issued activity step could not be recorded exactly once. Check current state or resolve this activity.'); return 'rejected' }
    const next = observationsRef.current
    if (index + 1 < activity.steps.length) {
      const nextStep = activity.steps[index + 1]
      const followingResponse = activity.steps.slice(index + 1).find((item) => item.event === 'response')
      const nextUnit = step.event === 'response' && step.unitId !== null && !!followingResponse && followingResponse.unitId !== null && followingResponse.unitId !== step.unitId
      const issuedGap = nextStep?.event === 'study' && nextStep.exposureGap === true
      const gapMs = nextUnit && !issuedGap ? step.timing.interUnitGapMs : null
      if (gapMs !== null && gapMs > 0) setGapTarget({ index: index + 1, deadline: performance.now() + gapMs })
      else setActiveIndex(index + 1)
    }
    else void sendCheckpoint(next, response ?? outerResponse.current)
    return 'accepted'
  }
  const recordTwoBack = (index: number, observations: ChcBatchObservationDto[]) => {
    if (!mounted.current || frozen.current || activeIndex !== index || observations.length !== 3 || !coordinatedTwoBack(question, activity.steps, index) || observations.some((item, offset) => item.stepId !== activity.steps[index + offset]?.stepId)) { setFailedReason('The coordinated activity no longer matches its issued steps.'); return }
    for (const observation of observations) if (!appendOnly(observation)) { setFailedReason('An issued activity step could not be recorded exactly once.'); return }
    const next = observationsRef.current
    if (index + 3 >= activity.steps.length) { void sendCheckpoint(next, null); return }
    const nextStep = activity.steps[index + 3]
    const response = activity.steps[index + 2]
    const followingResponse = activity.steps.slice(index + 3).find((item) => item.event === 'response' && item.unitId !== null)
    const gapMs = followingResponse && followingResponse.unitId !== response.unitId && !(nextStep.event === 'study' && nextStep.exposureGap) ? response.timing.interUnitGapMs : null
    if (gapMs !== null && gapMs > 0) setGapTarget({ index: index + 3, deadline: performance.now() + gapMs })
    else setActiveIndex(index + 3)
  }
  const recordDirectPresentation = () => {
    if (!directChoice || !mounted.current || observationsRef.current.some((item) => item.stepId === activity.steps[0]?.stepId)) return
    const step = activity.steps[0]
    if (step) appendOnly({ stepId: step.stepId, event: 'presentation' })
  }
  const start = () => {
    if (busy || locked || started || preload.state !== 'ready' || !introReady && !(activity.checkpoint === 'final' && activity.practiceFeedback) || document.hidden) return
    if (protectedActivity && !onMarkActivityStarted?.()) { setFailedReason('This browser could not save the activity recovery marker. The protected activity has not started.'); return }
    setStarted(true)
    const first = activity.steps[0]
    if (first?.event === 'acknowledgement') recordIntent(0, first, { operation: 'step', observation: { event: 'acknowledgement', ...(first.unitId ? { unitId: first.unitId } : {}) } })
  }
  const failActivity = useCallback((reason: string) => {
    if (!mounted.current) return
    frozen.current = true
    setFailedReason(reason)
  }, [])
  useEffect(() => {
    if (!gapTarget || failedReason || document.hidden) return
    let timeout = 0
    const finish = () => {
      if (!mounted.current || document.hidden) return
      const remaining = gapTarget.deadline - performance.now()
      if (remaining > 0) { timeout = window.setTimeout(finish, remaining); return }
      setActiveIndex(gapTarget.index)
      setGapTarget(null)
    }
    timeout = window.setTimeout(finish, Math.max(0, gapTarget.deadline - performance.now()))
    return () => window.clearTimeout(timeout)
  }, [gapTarget, failedReason])
  useEffect(() => {
    if (!started || !protectedActivity) return
    const visibility = () => { if (document.hidden) failActivity('The page became hidden during protected activity.') }
    document.addEventListener('visibilitychange', visibility)
    return () => document.removeEventListener('visibilitychange', visibility)
  }, [started, protectedActivity, runKey, failActivity])
  const interrupt = () => {
    if (busy || locked || submitting || !question.allowedOperations.includes('interrupt')) return
    frozen.current = true
    setSubmitting(true)
    void onSubmit({ operation: 'interrupt', reason: failedReason ? 'Protected activity interrupted' : 'Learner chose to resolve activity' }).then((outcome) => {
      if (!mounted.current) return
      setSubmitting(false)
      if (outcome !== 'accepted' && outcome !== 'reconciled') setFailedReason('The interruption is unresolved. Check current state or retry the saved operation.')
    })
  }
  if (question.recoveryRequired || localRecoveryRequired) return <div className="mt-5 space-y-3" role="alert"><p>{localRecoveryRequired ? 'This activity was started on this device but was not accepted by the service. It will not be replayed automatically.' : 'This activity needs recovery before it can continue.'}</p><div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={busy || locked} onClick={onCheck}>Check current state</Button>{question.allowedOperations.includes('interrupt') && <Button type="button" disabled={busy || locked || submitting} onClick={() => { frozen.current = true; setSubmitting(true); void onSubmit({ operation: 'interrupt', reason: 'Recover interrupted activity' }).then((outcome) => { if (mounted.current && outcome !== 'accepted' && outcome !== 'reconciled') { setSubmitting(false); setFailedReason('The interruption is unresolved. Check current state.') } }) }}>Resolve activity</Button>}</div></div>
  if (uncoordinatedOverlap) return <div className="mt-5 space-y-3" role="alert"><p>The issued symbol exposure and scored response must overlap, but this activity player cannot safely coordinate both observations. This activity has not started.</p><div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={busy || locked} onClick={onCheck}>Check current state</Button>{question.allowedOperations.includes('interrupt') && <Button type="button" disabled={busy || locked} onClick={interrupt}>Resolve activity</Button>}</div></div>
  if (activity.steps.some(missingGraphicalTokenBinding)) return <div className="mt-5 space-y-3" role="alert"><p>This activity has no issued individual artwork for its graphical tokens. It has not started.</p><div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={busy || locked} onClick={onCheck}>Check current state</Button>{question.allowedOperations.includes('interrupt') && <Button type="button" disabled={busy || locked} onClick={interrupt}>Resolve activity</Button>}</div></div>
  if (preload.state === 'loading') return <div role="status" className="mt-5 rounded-[10px] border border-slate-200 bg-white p-5">Preparing the issued activity materials…</div>
  if (preload.state === 'failed' && !started) return <div role="alert" className="mt-5 space-y-3"><p>Required activity media could not be prepared. Retry before starting.</p><div className="flex gap-2"><Button type="button" variant="outline" disabled={busy || locked} onClick={preload.retry}>Retry media</Button>{question.allowedOperations.includes('interrupt') && <Button type="button" disabled={busy || locked} onClick={interrupt}>Resolve activity</Button>}</div></div>
  if (failedReason || submitted || submitting) return <div className="mt-5 space-y-3" role={failedReason ? 'alert' : 'status'}><p>{failedReason || (submitted ? 'Checkpoint accepted. Loading the next activity…' : 'Submitting the completed activity…')}</p>{failedReason && <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={busy || locked || submitting} onClick={onCheck}>Check current state</Button>{question.allowedOperations.includes('interrupt') && <Button type="button" disabled={busy || locked || submitting} onClick={interrupt}>Resolve activity</Button>}</div>}</div>
  if (gapTarget) return <div className="mt-5 min-h-40 rounded-[10px] border border-slate-200 bg-slate-50" role="status" aria-label="Brief pause between responses" />
  if (!activeStep || !started && !directChoice) {
    if (activity.checkpoint === 'final' && activity.practiceFeedback) return <section className="practice-result"><span className="result-icon ok"><Check className="ico" aria-hidden="true" /></span><h1>Practice complete</h1><p>You have finished the practice. Use the same rule in the activity.</p><div className="task-start"><Button type="button" className="btn" disabled={busy || locked || preload.state !== 'ready'} onClick={start}>Start activity <Play className="ico" aria-hidden="true" /></Button></div></section>
    const intro = activity.introduction
    const acknowledgement = introStep
    const mode = activity.steps.find((step) => step.event !== 'acknowledgement')?.taskMode
    const title = intro.title ?? acknowledgement?.presentation.title ?? (mode === 'audio_comprehension' ? 'Listening activity' : mode === 'sequence_memory' ? 'Remember the sequence' : mode === 'visual_memory' ? 'Remember and compare' : mode === 'learn_retain_retrieve' ? 'Learn, then recall' : mode === 'timed_fluency' ? 'Practise the rule' : 'Solve the problem')
    const primary = intro.questionText ?? acknowledgement?.questionText ?? (mode === 'audio_comprehension' ? 'Listen to the recording, then answer a question.' : question.questionText)
    const details = [intro.description, acknowledgement?.description, intro.instructions, acknowledgement?.instructions, intro.helperText, acknowledgement?.helperText].filter((item): item is string => !!item?.trim() && item !== primary && item !== title)
    const timing = intro.timing
    const timingSteps = [
      timing.studyExposureMs && `You will have ${timing.studyExposureMs / 1000} seconds to study the material.`,
      timing.perTokenExposureMs && `Each item is shown for ${timing.perTokenExposureMs / 1000} seconds.`,
      timing.retentionDelayMs && `A short ${timing.retentionDelayMs / 1000}-second pause comes before the response.`,
      timing.responseWindowMs && `You have ${timing.responseWindowMs / 1000} seconds to respond.`,
    ].filter((item): item is string => typeof item === 'string')
    return <section className="activity-ready task-intro"><div className="task-title"><span className="task-symbol">{mode === 'audio_comprehension' ? <Headphones className="ico" /> : mode === 'timed_fluency' ? <Clock className="ico" /> : <Brain className="ico" />}</span><div><p className="eyebrow">{activity.checkpoint === 'practice' ? 'Practice before the activity' : 'Activity instructions'}</p><h1>{title}</h1></div></div>{primary && <div className="question-head"><h2>{primary}</h2>{details.map((item, index) => <p key={`${index}:${item}`} className="instructions">{item}</p>)}</div>}{activity.practiceFeedback && <div className="notice"><Info className="ico" /><p>Round {activity.practiceFeedback.round}: {activity.practiceFeedback.correct} correct; {activity.practiceFeedback.required} required.</p></div>}{introMedia.map((item) => <div key={`${item.mediaId}:${item.url}`} className="stimulus"><AssessmentMedia media={item} variant="chc-stimulus" alt={item.altText ?? 'Activity introduction'} onAvailability={(_id, _ready, status) => onIntroMedia(item.mediaId, item.url, status)} /></div>)}{timingSteps.length > 0 && <div className="task-steps">{timingSteps.map((item) => <div key={item}><Clock className="ico" aria-hidden="true" /><span>{item}</span></div>)}</div>}<div className="task-start"><Button type="button" className="btn" disabled={busy || locked || preload.state !== 'ready' || !introReady} onClick={start}><Play className="ico" aria-hidden="true" />{activity.checkpoint === 'practice' ? 'Start practice' : 'Start activity'}</Button></div></section>
  }
  const step = activeStep
  if (question.interaction.kind !== 'performance') return <p role="alert">This issued activity is unavailable.</p>
  if (coordinatedTwoBack(question, activity.steps, activeIndex)) {
    const presentation = activity.steps[activeIndex + 1]
    const response = activity.steps[activeIndex + 2]
    const group = groupFor({ ...question, presentation: response.presentation }, response)
    if (presentation && response && group) return <TwoBackRound key={`${runKey}:${step.stepId}`} question={question} study={step} presentation={presentation} response={response} group={group} onComplete={(observations) => recordTwoBack(activeIndex, observations)} onFailure={failActivity} />
  }
  const directPresentation = directChoice ? activity.steps[0] : undefined
  const directMedia = directPresentation ? [...activity.introduction.media, ...directPresentation.presentation.media, ...(directPresentation.stimulus?.media ? [directPresentation.stimulus.media] : []), ...step.presentation.media].filter((item, index, all) => all.findIndex((other) => resourceKey(other) === resourceKey(item)) === index) : step.presentation.media
  const activeQuestion: AssessmentQuestionDto = { ...question, questionText: step.questionText ?? (directChoice ? directPresentation?.questionText ?? activity.introduction.questionText : step.event === 'practice' ? activity.introduction.questionText : undefined), description: step.description ?? (directChoice ? directPresentation?.description ?? activity.introduction.description ?? question.description : undefined), helperText: step.helperText ?? (directChoice ? directPresentation?.helperText ?? activity.introduction.helperText ?? question.helperText : undefined), instructions: step.instructions ?? (directChoice ? directPresentation?.instructions ?? activity.introduction.instructions ?? question.instructions : undefined), presentation: { ...step.presentation, title: step.presentation.title ?? (directChoice ? directPresentation?.presentation.title ?? activity.introduction.title ?? question.presentation.title : undefined), media: directMedia }, interaction: { ...question.interaction, protocol: step } }
  const directContent = directPresentation ? [question.questionText, question.description, question.helperText, question.instructions, question.presentation.title, activity.introduction.questionText, activity.introduction.title, activity.introduction.description, activity.introduction.helperText, activity.introduction.instructions, directPresentation.questionText, directPresentation.description, directPresentation.helperText, directPresentation.instructions, directPresentation.presentation.title, groupFor({ ...question, presentation: directPresentation.presentation }, directPresentation)?.prompt].filter((value): value is string => !!value?.trim()) : []
  return <ChcNativeStep key={`${runKey}:${step.stepId}`} question={activeQuestion} assessmentId={assessmentId} stateRevision={stateRevision} step={step} busy={busy} locked={locked || directChoice && !started} ruleContext={retainedRule} directContent={directContent} onSubmit={onSubmit} onCheck={onCheck} onLocalIntent={(intent) => recordIntent(activeIndex, step, intent)} onLocalFailure={failActivity} onLocalPresentationReady={directChoice ? recordDirectPresentation : undefined} />
}

export const ChcQuestion = (props: Props) => {
  if (props.question.recoveryRequired) return <div className="mt-5 space-y-3" role="alert"><p>This activity needs recovery before it can continue.</p><div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={props.busy || props.locked} onClick={props.onCheck}>Check current state</Button>{props.question.allowedOperations.includes('interrupt') && <Button type="button" disabled={props.busy || props.locked} onClick={() => void props.onSubmit({ operation: 'interrupt', reason: 'Recovery required for issued activity' })}>Resolve activity</Button>}</div></div>
  if (props.question.interaction.kind === 'performance' && props.question.interaction.activity) return <BatchExecutor {...props} activity={props.question.interaction.activity} />
  return isSimpleStatic(props.question, props.step) ? <ChcStaticQuestion key={props.question.attemptId} {...props} /> : <ChcNativeStep key={`${props.question.attemptId}:${props.question.currentStep}:${props.step.unitId ?? ''}`} {...props} />
}
