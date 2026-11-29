import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ChcAudio } from '@/components/assessment/chc/ChcAudio'
import { ChcResponseControls, chcResponseAvailable, type ChcInputResponse } from '@/components/assessment/chc/ChcResponseControls'
import { ChcStimulus, supportsChcShapeToken } from '@/components/assessment/chc/ChcStimulus'
import { chcChoiceSheet, chcRequiredVisualMedia, chcStimulusMedia, hasChcChoiceSheet } from '@/components/assessment/chc/chc-media'
import { choiceMedia } from '@/lib/assessment-media'
import { safeMediaUrl } from '@/lib/assessment-contract'
import { useChcStepTiming } from '@/hooks/useChcStepTiming'
import { resolveChcStepTiming } from '@/lib/chc-contract'
import type { MediaReadiness } from '@/components/assessment/AssessmentMedia'
import type { OperationOutcome } from '@/hooks/useAssessmentSession'
import type { AssessmentMediaDto, AssessmentOperationIntent, AssessmentPerformanceStepDto, AssessmentQuestionDto, AssessmentOptionGroupDto, AssessmentPerformanceStimulusDto, ChcUnitItemResponse } from '@/types/assessment'

interface Props { question: AssessmentQuestionDto; step: AssessmentPerformanceStepDto; busy: boolean; locked: boolean; onSubmit: (intent: AssessmentOperationIntent) => Promise<OperationOutcome>; onCheck: () => void }
const isSimpleStatic = (question: AssessmentQuestionDto, step: AssessmentPerformanceStepDto) => {
  const lexical = step.taskMode === 'audio_comprehension' && step.responseFamily === 'words_pictures_listening' && question.presentation.mode === 'text' && step.timing.playbackLimit === null && !question.presentation.media.some((item) => item.mediaType === 'audio') && step.stimulus?.media?.mediaType !== 'audio'
  return (step.taskMode === 'static_choice' || lexical) && step.questionType === 'single_select' && step.unitId === null && (step.event === 'presentation' || step.event === 'response') && !step.timing.requiresElapsedMs && step.timing.responseWindowMs === null && !!groupFor(question, step)
}
const validGrid = (s: AssessmentPerformanceStimulusDto | undefined) => { const rows = s?.gridRows ?? 0; const columns = s?.gridColumns ?? 0; return Number.isSafeInteger(rows) && Number.isSafeInteger(columns) && rows > 0 && columns > 0 && rows * columns <= 256 }
const validHighlight = (s: AssessmentPerformanceStimulusDto | undefined) => !!s && validGrid(s) && !!s.highlightOrder?.length && s.highlightOrder.every((token) => { const match = /^r([1-9]\d*)c([1-9]\d*)$/.exec(token); return !!match && Number(match[1]) <= (s.gridRows ?? 0) && Number(match[2]) <= (s.gridColumns ?? 0) })
const resourceKey = (item: AssessmentMediaDto) => `${item.mediaId}:${item.url}`
const useChcVisualReadiness = (step: AssessmentPerformanceStepDto, question: AssessmentQuestionDto, group: AssessmentOptionGroupDto | undefined, showOptions: boolean) => {
  const required = chcRequiredVisualMedia(step, question.presentation, group, showOptions)
  const [readiness, setReadiness] = useState<Record<string, MediaReadiness>>({})
  const [mediaAttempt, setMediaAttempt] = useState(0)
  const attemptRef = useRef(0)
  const rawAssets = [...chcStimulusMedia(step, question.presentation.media), ...(showOptions && group ? choiceMedia({ ...question.presentation, options: [group] }, group).options.flatMap(({ media }) => media.filter((item) => item.mediaType === 'image' || item.mediaType === 'svg')) : [])]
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
const groupFor = (question: AssessmentQuestionDto, step: AssessmentPerformanceStepDto) => step.stimulus?.optionGroup ?? question.presentation.options.find((item) => item.groupId === step.optionGroupId)
const invalidOptionMedia = (question: AssessmentQuestionDto, group: AssessmentOptionGroupDto | undefined) => {
  if (!group) return false
  const associated = choiceMedia({ ...question.presentation, options: [group] }, group)
  if (hasChcChoiceSheet(question.presentation.media) && associated.options.some(({ media }) => !media.length) && !chcChoiceSheet(question.presentation.media, group)) return true
  return associated.orphaned.some((item) => item.role === 'option_image' || item.role === 'option') || associated.options.some(({ choice, media }) => !choice.text?.trim() && !choice.value?.trim() && !choice.pair?.length && !choice.values?.length && !media.length || media.some((item) => item.mediaType !== 'image' && item.mediaType !== 'svg'))
}
const unavailableText = 'This activity could not be displayed correctly. Check its current state or continue to the next question.'

const ChcStaticQuestion = ({ question, step, busy, locked, onSubmit, onCheck }: Props) => {
  const group = groupFor(question, step)
  const visuals = useChcVisualReadiness(step, question, group, step.event === 'response')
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
      void send({ operation: 'step', observation: { event: 'presentation' } })
    })
    return () => window.cancelAnimationFrame(frame)
  })
  const interrupt = () => { if (question.allowedOperations.includes('interrupt')) void send({ operation: 'interrupt', reason: 'Required activity material unavailable', observation: { event: 'interruption' } }) }
  const failed = visuals.mediaFailed
  const unavailable = invalid || visuals.conflict
  return <div className="min-w-0">
    {!unavailable && <><ChcStimulus step={step} media={question.presentation.media} visible questionText={question.questionText} mediaAttempt={visuals.mediaAttempt} onMediaAvailability={visuals.availability} />{step.event === 'response' && <ChcResponseControls key={group ? `${group.groupId}:${group.choices.map((item) => item.optionId).join(':')}` : 'missing'} step={step} group={group} media={question.presentation.media} busy={busy || locked || saving || failed} mediaReady={visuals.mediaReady} mediaAttempt={visuals.mediaAttempt} onAnswer={(response) => response.kind === 'option' ? send({ operation: 'submit', response: { kind: 'performance', response } }) : Promise.resolve('not_sent')} onMediaAvailability={visuals.availability} />}</>}
    {step.event === 'presentation' && !unavailable && !failed && !locked && <p role="status" className="mt-3 text-sm text-slate-600">Preparing this question…</p>}
    {failed && <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-destructive"><span>Required picture could not load. Retry the picture before continuing.</span><Button type="button" variant="outline" disabled={busy || locked || saving} onClick={visuals.retryMedia}>Retry media</Button></div>}
    {unavailable && <p role="alert" className="mt-3 text-sm text-destructive">{unavailableText}</p>}
    {notice && !locked && <p role="alert" className="mt-3 text-sm text-destructive">{notice}</p>}
    {!busy && !locked && (unavailable || failed || notice || presentationAttempted && step.event === 'presentation' && !saving) && <div className="mt-4 flex flex-wrap gap-2"><Button type="button" variant="outline" onClick={onCheck}>Check current state</Button>{question.allowedOperations.includes('interrupt') && (unavailable || failed) && <Button type="button" onClick={interrupt}>Continue to next question</Button>}</div>}
  </div>
}

const ChcNativeStep = ({ question, step, busy, locked, onSubmit, onCheck }: Props) => {
  const group = groupFor(question, step)
  const showOptions = step.event === 'response' || step.event === 'practice'
  const visuals = useChcVisualReadiness(step, question, group, showOptions)
  const [notice, setNotice] = useState('')
  const [obscured, setObscured] = useState(false)
  const [saving, setSaving] = useState(false)
  const [audioPlaying, setAudioPlaying] = useState(false)
  const [visible, setVisible] = useState(() => !document.hidden)
  const sending = useRef(false)
  const mounted = useRef(true)
  const fillerOrder = useRef<(string | null)[]>([])
  const autoSent = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const s = step.stimulus
  const timing = resolveChcStepTiming(question)
  const sequential = timing.sequential
  const exposureCount = Number(!!s?.currentEvent) + Number(!!s?.current) + (s?.tokens?.length ?? 0) + (s?.numberTokens?.length ?? 0) + (s?.highlightOrder?.length ?? 0)
  const missingExposure = sequential && !step.exposureGap && (exposureCount !== 1 || !!s?.highlightOrder?.length && !validHighlight(s))
  const invalidHighlight = step.event === 'study' && !!s?.highlightOrder?.length && (s.highlightOrder.length !== 1 || !validHighlight(s))
  const hasStudyMaterial = !!(step.exposureGap || s?.currentEvent || s?.current || s?.studyText?.trim() || s?.studyPairs?.length || s?.studyFacts?.length || s?.rowA?.length || s?.rowB?.length || s?.tokens?.length || s?.numberTokens?.length || validHighlight(s) || chcStimulusMedia(step, question.presentation.media).length)
  const hasCueMaterial = !!(s?.cue?.trim() || chcStimulusMedia(step, question.presentation.media).length)
  const hasInterferenceMaterial = !!(s?.text?.trim() || s?.cue?.trim() || s?.currentEvent || s?.current || s?.tokens?.length || s?.numberTokens?.length || chcStimulusMedia(step, question.presentation.media).length)
  const visibleSymbols = [s?.current, s?.currentEvent?.token, s?.sample, s?.candidate, ...(s?.tokens ?? []), ...(s?.rowA ?? []), ...(s?.rowB ?? []), ...(step.responseTokens ?? []), ...(s?.studyPairs?.flatMap((pair) => [pair.cue, pair.target, ...(pair.targetSequence ?? [])]) ?? [])].filter((item): item is string => !!item)
  const unknownVisual = (step.responseFamily === 'shape_spatial' || step.taskMode === 'visual_memory' || step.taskMode === 'sequence_memory') && !chcStimulusMedia(step, question.presentation.media).length && visibleSymbols.some((token) => /[_-]/.test(token) && !supportsChcShapeToken(token))
  const duration = timing.durationMs
  const invalidDuration = duration !== null && (!Number.isFinite(duration) || duration < 0 || step.event === 'response' && duration === 0)
  const missingSequentialTiming = sequential && duration === null
  const audioEntries = step.event === 'playback' ? [s?.media, ...question.presentation.media.filter((item) => item.mediaType === 'audio' && !item.optionId)].filter((item): item is AssessmentMediaDto => !!item && item.mediaType === 'audio') : []
  const audioConflict = audioEntries.some((item) => item.mediaId !== audioEntries[0]?.mediaId || item.url !== audioEntries[0]?.url)
  const audio = !audioConflict ? audioEntries[0] : undefined
  const syntheticPresentation = step.event === 'presentation' && question.currentStep === `${step.phase}:present` && step.unitId === null && step.responseKind === null && ['sequence_memory', 'visual_memory', 'learn_retain_retrieve'].includes(step.taskMode)
  const hasPresentationMaterial = !!(syntheticPresentation || group || s?.text?.trim() || s?.cue?.trim() || s?.current || s?.currentEvent || s?.sample || s?.candidate || s?.cells?.length || s?.responseCells?.length || chcStimulusMedia(step, question.presentation.media).length)
  const timedStandalone = step.event === 'response' && step.unitId === null && step.responseKind === 'option' && timing.requiresElapsedMs && question.allowedOperations.includes('submit')
  const missingDomain = !timing.valid || step.event === 'response' && (!chcResponseAvailable(step, group) || !question.allowedOperations.includes(step.unitId ? 'step' : 'submit') || timing.requiresElapsedMs && !step.unitId && !timedStandalone || (step.responseKind === 'cell' || step.responseKind === 'cell_set') && chcStimulusMedia(step, question.presentation.media).length === 0) || step.event === 'practice' && (step.practiceRound === undefined || !step.unitId || !chcResponseAvailable(step, group, true) || !question.allowedOperations.includes('step')) || step.event === 'presentation' && (!hasPresentationMaterial || !!group && !chcResponseAvailable(step, group, true)) || showOptions && invalidOptionMedia(question, group) || step.event === 'study' && !hasStudyMaterial || step.event === 'cue' && !hasCueMaterial || step.event === 'interference' && (!hasInterferenceMaterial || step.responseKind !== 'ordered' || !chcResponseAvailable(step, group) || duration === null) || step.event === 'playback' && (!audio || !safeMediaUrl(audio.url) || step.timing.playbackLimit !== 1 || step.timing.allowReplay || !question.allowedOperations.includes('step')) || missingExposure || invalidHighlight || missingSequentialTiming || invalidDuration || unknownVisual || visuals.conflict
  const protectedStep = duration !== null || timing.requiresElapsedMs || step.event === 'playback'
  const send = async (intent: AssessmentOperationIntent): Promise<OperationOutcome> => {
    if (!mounted.current || sending.current || busy || locked || !question.allowedOperations.includes(intent.operation)) return 'not_sent'
    sending.current = true
    setSaving(true)
    try {
      const outcome = await onSubmit(intent)
      if (mounted.current && outcome === 'rejected') setNotice('This step was not accepted. Check the current state before continuing.')
      return outcome
    } finally { sending.current = false; if (mounted.current) setSaving(false) }
  }
  const { elapsedMs, remainingMs, stop, started, hasStarted, isExpired } = useChcStepTiming(duration, protectedStep && step.event !== 'playback' && !missingDomain && visuals.mediaReady && !obscured && !saving && !busy && !locked && visible, (elapsed) => {
    if (step.event !== 'response') setObscured(true)
    if (busy || locked || sending.current || document.hidden) { setNotice('Time ended. Check the activity or continue using the available recovery action.'); return }
    if (step.event === 'response') {
      if (step.omissionAllowed === true && step.unitId && question.allowedOperations.includes('step')) void send({ operation: 'step', observation: { event: 'response', unitId: step.unitId, unitResponse: { unitId: step.unitId, state: 'omitted', elapsedMs: elapsed }, observedElapsedMs: elapsed } })
      else setNotice('Time ended. Check the activity or continue using the available recovery action.')
    } else if (step.event === 'interference') {
      const tokens = fillerOrder.current
      if (step.responseTokens && tokens.length === step.responseTokens.length && tokens.every((token): token is string => typeof token === 'string') && new Set(tokens).size === tokens.length) void send({ operation: 'step', observation: { event: 'interference', response: { kind: 'ordered', tokens }, observedDurationMs: elapsed } })
      else setNotice('Complete the order to continue. Check current state for recovery.')
    } else if (question.allowedOperations.includes('step')) void send({ operation: 'step', observation: { event: step.event, ...(step.unitId ? { unitId: step.unitId } : {}), observedDurationMs: elapsed } })
    else setNotice(unavailableText)
  })
  useEffect(() => {
    if (!protectedStep) return
    const change = () => {
      setVisible(!document.hidden)
      if (document.hidden && (hasStarted() || audioPlaying)) { stop(); if (step.event !== 'playback') setObscured(true); setNotice('This activity was interrupted. Check its current state before continuing.') }
    }
    document.addEventListener('visibilitychange', change)
    return () => document.removeEventListener('visibilitychange', change)
  }, [protectedStep, hasStarted, audioPlaying, stop, step.event])
  useEffect(() => {
    if (protectedStep && visuals.mediaFailed && hasStarted() && !obscured) {
      stop()
      queueMicrotask(() => { if (mounted.current) { setObscured(true); setNotice('The current material could not be completed. Check its state or use the available recovery action.') } })
    }
  }, [protectedStep, visuals.mediaFailed, hasStarted, obscured, stop])
  useEffect(() => {
    if (duration !== null && started && !busy && !locked && isExpired() && !obscured) {
      stop()
      let active = true
      queueMicrotask(() => { if (active) { setObscured(true); setNotice('Time ended. Check the activity or continue using the available recovery action.') } })
      return () => { active = false }
    }
  }, [duration, started, busy, locked, isExpired, obscured, stop])
  const answer = (response: ChcInputResponse): Promise<OperationOutcome> => {
    if (step.event === 'practice') {
      if (!step.practiceRound || !step.unitId || response.kind !== 'option' || missingDomain || !visuals.mediaReady) return Promise.resolve('not_sent')
      return send({ operation: 'step', observation: { event: 'practice', unitId: step.unitId, practiceRound: step.practiceRound, unitResponse: { unitId: step.unitId, state: 'submitted', response } } })
    }
    if (step.event !== 'response' || missingDomain || !visuals.mediaReady || obscured || sending.current || busy || locked || timing.requiresElapsedMs && (!hasStarted() || isExpired())) return Promise.resolve('not_sent')
    const measured = timing.requiresElapsedMs ? elapsedMs() : null
    if (timing.requiresElapsedMs && (measured === null || !Number.isFinite(measured) || measured <= 0)) { setNotice('Timing could not be measured. Check current state before continuing.'); return Promise.resolve('not_sent') }
    if (step.unitId && (response.kind === 'option' || response.kind === 'cell' || response.kind === 'cell_set')) {
      const item: ChcUnitItemResponse = response
      if (timing.requiresElapsedMs) stop()
      return send({ operation: 'step', observation: { event: 'response', unitId: step.unitId, unitResponse: { unitId: step.unitId, state: 'submitted', response: item, ...(measured !== null ? { elapsedMs: measured } : {}) }, ...(measured !== null ? { observedElapsedMs: measured } : {}) } })
    }
    if (timedStandalone && response.kind === 'option' && measured !== null) { stop(); return send({ operation: 'submit', response: { kind: 'performance', response }, observation: { event: 'response', observedElapsedMs: measured } }) }
    if (!step.unitId && !timing.requiresElapsedMs && (response.kind === 'option' || response.kind === 'ordered' || response.kind === 'filtered_ordered')) return send({ operation: 'submit', response: { kind: 'performance', response } })
    return Promise.resolve('not_sent')
  }
  const acknowledge = () => { if (!missingDomain && !obscured && duration === null && question.allowedOperations.includes('step')) void send({ operation: 'step', observation: { event: step.event, ...(step.unitId ? { unitId: step.unitId } : {}) } }) }
  useEffect(() => {
    const internal = step.event === 'presentation' && ['static_choice', 'timed_fluency'].includes(step.taskMode) || ['hide', 'retention'].includes(step.event) && duration === null
    if (!internal || autoSent.current || missingDomain || !visuals.mediaReady || visuals.mediaFailed || obscured || busy || locked || saving || !visible || !question.allowedOperations.includes('step')) return
    const frame = window.requestAnimationFrame(() => {
      if (autoSent.current || sending.current || document.hidden) return
      autoSent.current = true
      acknowledge()
    })
    return () => window.cancelAnimationFrame(frame)
  })
  const interrupt = () => {
    if (!question.allowedOperations.includes('interrupt')) return
    const measured = protectedStep ? elapsedMs() : null
    const reason = step.event === 'playback' ? 'Audio unavailable' : 'Required activity material unavailable'
    void send({ operation: 'interrupt', reason, observation: { event: 'interruption', ...(step.unitId ? { unitId: step.unitId } : {}), ...(measured !== null ? { observedElapsedMs: measured } : {}) } })
  }
  const canRetryMedia = !protectedStep || !started && !obscured && !audioPlaying
  return <div className="min-w-0">
    {step.unitIndex !== null && step.unitCount !== null && <p className="mt-3 text-sm text-slate-500">Part {step.unitIndex} of {step.unitCount}</p>}
    {step.event === 'practice' && step.practiceRound !== undefined && <p className="mt-3 text-sm font-medium text-teal-900">Practice round {step.practiceRound}</p>}
    {obscured ? <div aria-label="Activity material hidden" className="mt-3 min-h-32 rounded-lg border border-slate-200 bg-slate-50" /> : !missingDomain && <div className={protectedStep && step.event !== 'playback' && !started ? 'invisible' : undefined} aria-hidden={protectedStep && step.event !== 'playback' && !started}><ChcStimulus step={step} media={question.presentation.media} visible questionText={question.questionText} mediaAttempt={visuals.mediaAttempt} onMediaAvailability={visuals.availability} /></div>}
    {!obscured && !missingDomain && showOptions && group && <div className={protectedStep && step.event !== 'playback' && !started ? 'invisible' : undefined} aria-hidden={protectedStep && step.event !== 'playback' && !started}><ChcResponseControls step={step} group={group} media={question.presentation.media} busy={busy || locked || saving || visuals.mediaFailed || protectedStep && step.event !== 'playback' && !started} mediaReady={visuals.mediaReady} presentationOnly={step.event === 'presentation'} mediaAttempt={visuals.mediaAttempt} onAnswer={answer} onMediaAvailability={visuals.availability} /></div>}
    {!obscured && !missingDomain && (step.event === 'response' || step.event === 'interference') && step.responseKind !== null && !group && (!protectedStep || started) && <ChcResponseControls step={step} media={question.presentation.media} busy={busy || locked || saving || visuals.mediaFailed} mediaReady={visuals.mediaReady} onAnswer={answer} onOrderChange={(tokens) => { fillerOrder.current = tokens }} onMediaAvailability={visuals.availability} />}
    {!obscured && !missingDomain && step.event === 'playback' && audio && step.timing.playbackLimit !== null && <ChcAudio key={`${question.attemptId}:${question.currentStep}:${step.unitId ?? ''}:${audio.mediaId}:${audio.url}`} currentStep={question.currentStep} media={audio} limit={step.timing.playbackLimit} allowReplay={step.timing.allowReplay} busy={busy || locked || saving} onPlayingChange={(playing) => { setAudioPlaying(playing); if (playing) setNotice('') }} onComplete={(count, elapsed) => { if (busy || locked || count !== 1) { setNotice(unavailableText); return } void send({ operation: 'step', observation: { event: 'playback', ...(step.unitId ? { unitId: step.unitId } : {}), playbackCount: 1, observedDurationMs: elapsed } }) }} onFailure={(started) => { setNotice(started ? 'Playback was interrupted. Use the recovery action below.' : 'Audio could not load. Retry audio or skip this activity.') }} />}
    {!obscured && !missingDomain && ['acknowledgement', 'presentation', 'study', 'cue'].includes(step.event) && duration === null && !(step.event === 'presentation' && ['static_choice', 'timed_fluency'].includes(step.taskMode)) && question.allowedOperations.includes('step') && <Button className="mt-3 min-h-11" type="button" disabled={busy || locked || saving || !visuals.mediaReady} onClick={acknowledge}>{step.event === 'acknowledgement' || step.event === 'presentation' ? 'Start activity' : step.event === 'study' ? 'Continue to questions' : 'Continue'}</Button>}
    {['response', 'study'].includes(step.event) && duration !== null && duration > 0 && remainingMs !== null && !obscured && started && <p role="timer" className="mt-2 text-sm font-medium text-slate-600">{step.event === 'study' ? 'Study time' : 'Time remaining'}: {String(Math.floor(Math.ceil(remainingMs / 1000) / 60)).padStart(2, '0')}:{String(Math.ceil(remainingMs / 1000) % 60).padStart(2, '0')}</p>}
    <p role="status" aria-live="polite" className="mt-2 min-h-5 text-sm text-teal-900">{saving ? 'Saving…' : ''}</p>
    {missingDomain && <p role="alert" className="mt-3 text-sm text-destructive">{audioConflict ? 'Conflicting audio bindings were issued for this step. Check the current state or skip this activity.' : step.responseKind === 'cell' || step.responseKind === 'cell_set' ? 'The issued task has no verified mapping from artwork regions to response positions. Use recovery for this activity.' : unavailableText}</p>}
    {visuals.mediaFailed && !obscured && <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-destructive"><span>Required picture could not load. Retry the picture before continuing.</span>{canRetryMedia && <Button type="button" variant="outline" disabled={busy || locked || saving} onClick={visuals.retryMedia}>Retry media</Button>}</div>}
    {notice && !locked && <p role="alert" className="mt-3 text-sm text-destructive">{notice}</p>}
    {!busy && !locked && (obscured || missingDomain || visuals.mediaFailed || notice) && <div className="mt-4 flex flex-wrap gap-2"><Button type="button" variant="outline" onClick={onCheck}>Check current state</Button>{question.allowedOperations.includes('interrupt') && <Button type="button" onClick={interrupt}>{step.event === 'playback' ? 'Skip this activity' : 'Continue to next question'}</Button>}</div>}
  </div>
}
export const ChcQuestion = (props: Props) => {
  if (props.question.recoveryRequired) return <div className="mt-5 space-y-3" role="alert"><p>This activity needs recovery before it can continue.</p><div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={props.busy || props.locked} onClick={props.onCheck}>Check current state</Button>{props.question.allowedOperations.includes('interrupt') && <Button type="button" disabled={props.busy || props.locked} onClick={() => void props.onSubmit({ operation: 'interrupt', reason: 'Recovery required for issued activity', observation: { event: 'interruption' } })}>Continue to next question</Button>}</div></div>
  return isSimpleStatic(props.question, props.step) ? <ChcStaticQuestion key={props.question.attemptId} {...props} /> : <ChcNativeStep key={`${props.question.attemptId}:${props.question.currentStep}:${props.step.unitId ?? ''}`} {...props} />
}
