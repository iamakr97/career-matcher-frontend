import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Button } from '@/components/ui/button'
import { AssessmentMedia } from '@/components/assessment/AssessmentMedia'
import { ChcAudio, type ChcAudioFailure } from '@/components/assessment/chc/ChcAudio'
import { ChcResponseControls, chcPositionGrid, chcResponseAvailable, type ChcInputResponse } from '@/components/assessment/chc/ChcResponseControls'
import { ChcShapeToken, ChcStimulus, chcTokenCanRender } from '@/components/assessment/chc/ChcStimulus'
import { chcRequiredVisualMedia, chcStimulusMedia, chcVisibleResponseTokens, chcVisibleStimulusTokens, resolveChcToken } from '@/components/assessment/chc/chc-media'
import { acquirePreparedMedia, assessmentMediaIdentity, choiceMedia, essentialChoiceOption, invalidatePreparedMedia, preloadMedia, preparedMediaSource, releasePreparedMedia } from '@/lib/assessment-media'
import { safeMediaUrl } from '@/lib/assessment-contract'
import { useChcStepTiming } from '@/hooks/useChcStepTiming'
import { resolveChcStepTiming, validChcIntent } from '@/lib/chc-contract'
import { useCallback, useMemo } from 'react'
import { Brain, Check, Clock, Headphones, Info, Play } from 'lucide-react'
import type { MediaReadiness } from '@/components/assessment/AssessmentMedia'
import type { OperationOutcome } from '@/hooks/useAssessmentSession'
import type { AssessmentMediaDto, AssessmentOperationIntent, AssessmentPerformanceActivityDto, AssessmentPerformanceActivityStepDto, AssessmentPerformanceStepDto, AssessmentQuestionDto, AssessmentOptionGroupDto, AssessmentPerformanceStimulusDto, AssessmentPracticeFeedbackDto, ChcBatchObservationDto, ChcTaskResponse, ChcUnitItemResponse, ChcUnitResponse } from '@/types/assessment'

interface Props { assessmentId?: string; stateRevision?: number; question: AssessmentQuestionDto; step: AssessmentPerformanceStepDto; busy: boolean; locked: boolean; localRecoveryRequired?: boolean; gapActive?: boolean; phaseLabel?: string; ruleContext?: string; directContent?: string[]; protectedActivityStarted?: boolean; staticPresentation?: boolean; onMarkActivityStarted?: () => boolean; onSubmit: (intent: AssessmentOperationIntent) => Promise<OperationOutcome>; onCheck: () => Promise<boolean>; onLocalIntent?: (intent: AssessmentOperationIntent) => OperationOutcome; onLocalFailure?: (reason: string) => void; onLocalPresentationReady?: () => void }
const isSimpleStatic = (question: AssessmentQuestionDto, step: AssessmentPerformanceStepDto) => {
  const lexical = step.taskMode === 'audio_comprehension' && step.responseFamily === 'words_pictures_listening' && question.presentation.mode === 'text' && step.timing.playbackLimit === null && !question.presentation.media.some((item) => item.mediaType === 'audio') && step.stimulus?.media?.mediaType !== 'audio'
  return (step.taskMode === 'static_choice' || lexical) && step.questionType === 'single_select' && step.unitId === null && (step.event === 'presentation' || step.event === 'response') && !step.timing.requiresElapsedMs && step.timing.responseWindowMs === null && !!groupFor(question, step)
}
const validGrid = (s: AssessmentPerformanceStimulusDto | undefined) => { const rows = s?.gridRows ?? 0; const columns = s?.gridColumns ?? 0; return Number.isSafeInteger(rows) && Number.isSafeInteger(columns) && rows > 0 && columns > 0 && rows * columns <= 256 }
const validHighlight = (s: AssessmentPerformanceStimulusDto | undefined) => !!s && validGrid(s) && !!s.highlightOrder?.length && s.highlightOrder.every((token) => { const match = /^r([1-9]\d*)c([1-9]\d*)$/.exec(token); return !!match && Number(match[1]) <= (s.gridRows ?? 0) && Number(match[2]) <= (s.gridColumns ?? 0) })
const resourceKey = assessmentMediaIdentity
const sameText = (a?: string, b?: string) => !!a && !!b && a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase()
const missingGraphicalTokenBinding = (step: AssessmentPerformanceStepDto, media: AssessmentMediaDto[], group?: AssessmentOptionGroupDto, responseControlsRendered = false) => {
  if (['hide', 'retention', 'playback'].includes(step.event) || step.exposureGap) return false
  const stimulusTokens = chcVisibleStimulusTokens(step, media, group, responseControlsRendered)
  const responseTokens = chcVisibleResponseTokens(step, responseControlsRendered)
  const stimulusMissing = stimulusTokens.some((token) => resolveChcToken(token, step).kind === 'unavailable')
  const responseMissing = responseTokens.some((token) => resolveChcToken(token, step).kind === 'unavailable')
  return stimulusMissing || responseMissing
}
const useChcVisualReadiness = (step: AssessmentPerformanceStepDto, question: AssessmentQuestionDto, group: AssessmentOptionGroupDto | undefined, showOptions: boolean) => {
  const required = chcRequiredVisualMedia(step, question.presentation, group, showOptions)
  const stepKey = step.stepId ?? step.phase
  const currentStep = useRef(stepKey)
  useLayoutEffect(() => { currentStep.current = stepKey }, [stepKey])
  const [readiness, setReadiness] = useState<{ stepKey: string; values: Record<string, MediaReadiness> }>({ stepKey, values: {} })
  const values = readiness.stepKey === stepKey ? readiness.values : {}
  const [mediaAttempt, setMediaAttempt] = useState(0)
  const attemptRef = useRef(0)
  const rawAssets = [...required, ...(showOptions && group ? choiceMedia({ ...question.presentation, options: [group] }, group).options.flatMap(({ choice, media }) => media.filter((item) => (item.mediaType === 'image' || item.mediaType === 'svg') && (!choice.text?.trim() && !choice.value?.trim() && !choice.pair?.length && !choice.values?.length || item.role === 'option_image'))) : [])]
  const identities = new Map<string, string>()
  const conflict = rawAssets.some((item) => { const previous = identities.get(item.mediaId); identities.set(item.mediaId, item.url); return previous !== undefined && previous !== item.url })
  const mediaReady = required.every((item) => values[resourceKey(item)] !== 'failed' && (!!preparedMediaSource(item) || values[resourceKey(item)] === 'ready'))
  const mediaFailed = required.some((item) => values[resourceKey(item)] === 'failed')
  const availability = (id: string, url: string, status: MediaReadiness) => {
    if (currentStep.current !== stepKey || attemptRef.current !== mediaAttempt || !required.some((item) => item.mediaId === id && item.url === url)) return
    const item = required.find((resource) => resource.mediaId === id && resource.url === url)
    if (!item) return
    const key = resourceKey(item)
    setReadiness((old) => {
      const current = old.stepKey === stepKey ? old.values : {}
      return current[key] === status ? old : { stepKey, values: { ...current, [key]: status } }
    })
  }
  const retryMedia = () => {
    for (const item of required) if (values[resourceKey(item)] === 'failed') invalidatePreparedMedia(item)
    setReadiness({ stepKey, values: Object.fromEntries(required.map((item) => [resourceKey(item), 'loading' as const])) })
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
const invalidOptionMedia = (question: AssessmentQuestionDto, group: AssessmentOptionGroupDto | undefined, step: AssessmentPerformanceStepDto) => {
  if (!group) return false
  const associated = choiceMedia({ ...question.presentation, options: [group] }, group)
  const sharedArtwork = question.presentation.media.some((item) => !item.optionId && ['option_image', 'option'].includes(item.role) && ['image', 'svg'].includes(item.mediaType))
  return associated.orphaned.some((item) => !!item.optionId || !['option_image', 'option'].includes(item.role) || !['image', 'svg'].includes(item.mediaType)) || associated.options.some(({ choice, media }) => !sharedArtwork && !media.length && (!choice.text?.trim() && !choice.value?.trim() && !choice.pair?.length && !choice.values?.length || !choice.text?.trim() && !!choice.value && !chcTokenCanRender(choice.value, step)) || media.some((item) => essentialChoiceOption(choice, item) && item.mediaType !== 'image' && item.mediaType !== 'svg'))
}
const missingRequiredArtwork = (question: AssessmentQuestionDto, step: AssessmentPerformanceStepDto, group?: AssessmentOptionGroupDto, showOptions = false) => {
  if ((step.responseKind === 'cell' || step.responseKind === 'cell_set') && (showOptions || step.event === 'response')) {
    const rows = step.stimulus?.cellMediaRows
    return !rows?.length || rows.flat().length !== step.cellCount || rows.some((row) => row.some((item) => item.mediaType !== 'image' && item.mediaType !== 'svg'))
  }
  if (step.questionType === 'ordered_position_sequence' && step.responseKind === 'ordered' && step.event === 'response') return !chcPositionGrid(step)
  if (showOptions && group && invalidOptionMedia(question, group, step)) return true
  return false
}
const unavailableText = 'This activity could not be displayed correctly. Check its current state.'
const PracticeFeedback = ({ feedback }: { feedback: AssessmentPracticeFeedbackDto }) => <div className="notice mt-3" role="status"><Info className="ico" aria-hidden="true" /><div><strong>{feedback.passed === true ? 'Practice complete' : feedback.retryRequired ? 'Another practice round is required' : 'Practice feedback'}</strong>{feedback.correct !== undefined && feedback.required !== undefined && <p>Round {feedback.round}: {feedback.correct} correct; {feedback.required} required.</p>}{feedback.items?.map((item, index) => <p key={item.unitId}>Practice item {index + 1}: {item.correct ? 'Correct' : 'Incorrect'}</p>)}{feedback.itemCorrect !== undefined && <p>Practice response: {feedback.itemCorrect ? 'Correct' : 'Incorrect'}</p>}{feedback.maxRoundsReached && <p>The maximum number of practice rounds has been reached.</p>}</div></div>

const ChcStaticQuestion = ({ question, step, busy, locked, onSubmit, onCheck }: Props) => {
  const group = groupFor(question, step)
  const primary = question.questionText?.trim() || question.presentation.title?.trim()
  const extras = [question.description, question.helperText, question.instructions, question.presentation.title, group?.prompt].filter((value, index, all): value is string => !!value?.trim() && !sameText(value, primary) && !all.slice(0, index).some((prior) => sameText(prior, value)))
  const visuals = useChcVisualReadiness(step, question, group, true)
  const staticMedia = useMemo(() => chcRequiredVisualMedia(step, question.presentation, group, true), [step, question, group])
  const preload = useBatchMediaReadiness(staticMedia, true)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [presentationAttempted, setPresentationAttempted] = useState(false)
  const [presentationRetryReady, setPresentationRetryReady] = useState(false)
  const sending = useRef(false)
  const autoPresentationAttempted = useRef(false)
  const mounted = useRef(true)
  const currentStep = useRef(question.currentStep)
  useEffect(() => { currentStep.current = question.currentStep }, [question.currentStep])
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const invalid = !group || group.choices.length < 2 || !!step.optionGroupId && group.groupId !== step.optionGroupId || step.event === 'presentation' && (step.responseKind !== null || !question.allowedOperations.includes('step')) || step.event === 'response' && (step.responseKind !== 'option' || !question.allowedOperations.includes('submit')) || visuals.conflict || invalidOptionMedia(question, group, step) || missingGraphicalTokenBinding(step, question.presentation.media, group, ['response', 'practice', 'presentation'].includes(step.event)) || !chcResponseAvailable(step, group, true)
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
    if (step.event !== 'presentation' || invalid || autoPresentationAttempted.current || !visuals.mediaReady || busy || locked || saving) return
    const issuedStep = question.currentStep
    const frame = window.requestAnimationFrame(() => {
      if (!mounted.current || currentStep.current !== issuedStep || autoPresentationAttempted.current || sending.current || busy || locked) return
      autoPresentationAttempted.current = true
      setPresentationAttempted(true)
      void send({ operation: 'step', observation: { event: 'presentation', ...(step.unitId ? { unitId: step.unitId } : {}) } })
    })
    return () => window.cancelAnimationFrame(frame)
  })
  const failed = visuals.mediaFailed
  const unavailable = invalid || visuals.conflict
  const staticBinding = `${question.attemptId}:${question.currentStep}`
  const mediaRetryKey = useRef('')
  const technicalAttempt = useRef('')
  const [technicalOutcome, setTechnicalOutcome] = useState<{ binding: string; status: OperationOutcome | 'sending' } | null>(null)
  const currentTechnicalOutcome = technicalOutcome?.binding === staticBinding ? technicalOutcome.status : null
  const submitStaticTechnical = useCallback(() => {
    if (busy || locked || saving || !question.allowedOperations.includes('interrupt') || currentTechnicalOutcome === 'sending' || currentTechnicalOutcome === 'uncertain' || currentTechnicalOutcome === 'accepted') return
    setTechnicalOutcome({ binding: staticBinding, status: 'sending' })
    void onSubmit({ operation: 'interrupt', reason: 'Required CHC question material could not be administered' }).then((status) => setTechnicalOutcome((old) => old?.binding === staticBinding ? { ...old, status } : old), () => setTechnicalOutcome((old) => old?.binding === staticBinding ? { ...old, status: 'uncertain' } : old))
  }, [busy, locked, saving, question.allowedOperations, currentTechnicalOutcome, onSubmit, staticBinding])
  const retryStaticMedia = () => {
    if (busy || locked || saving || mediaRetryKey.current === staticBinding || !failed && preload.state !== 'failed') return false
    mediaRetryKey.current = staticBinding
    if (failed) visuals.retryMedia()
    if (preload.state === 'failed') preload.retry()
    return true
  }
  useEffect(() => {
    if (!(unavailable || failed || preload.state === 'failed') || busy || locked || !question.allowedOperations.includes('interrupt')) return
    if (retryStaticMedia()) return
    if (technicalAttempt.current === staticBinding) return
    technicalAttempt.current = staticBinding
    submitStaticTechnical()
  }, [busy, failed, locked, preload, question.allowedOperations, staticBinding, submitStaticTechnical, unavailable, visuals])
  return <div className="min-w-0">
    {(primary || extras.length > 0) && <div className="question-head">{primary && <h2 className="prompt-flow whitespace-pre-wrap">{primary}</h2>}{extras.map((value) => value === question.helperText ? <div key={value} className="help-line"><Info className="ico" aria-hidden="true" /><p className="whitespace-pre-wrap">{value}</p></div> : <p key={value} className={value === question.description ? 'context whitespace-pre-wrap' : 'instructions whitespace-pre-wrap'}>{value}</p>)}</div>}
    {preload.state === 'failed' && <div role="alert" className="mb-3 space-y-3"><p>Required question media could not be prepared after a retry.</p><Button type="button" variant="outline" disabled={busy || locked} onClick={onCheck}>Check current state</Button>{['rejected', 'not_sent'].includes(currentTechnicalOutcome ?? '') && <Button type="button" variant="outline" disabled={busy || locked} onClick={submitStaticTechnical}>Retry continuation</Button>}</div>}
    {!unavailable && preload.state === 'ready' && <><ChcStimulus staticPresentation step={step} media={question.presentation.media} group={group} responseControlsRendered={!!group && (step.event === 'response' || step.event === 'presentation')} visible questionText={question.questionText} mediaAttempt={visuals.mediaAttempt} onMediaAvailability={visuals.availability} /><ChcResponseControls staticPresentation key={group ? `${group.groupId}:${group.choices.map((item) => item.optionId).join(':')}` : 'missing'} step={step} group={group} media={question.presentation.media} busy={busy || locked || saving || failed} mediaReady={visuals.mediaReady} presentationOnly={step.event === 'presentation'} mediaAttempt={visuals.mediaAttempt} onAnswer={(response) => response.kind === 'option' ? send({ operation: 'submit', response: { kind: 'performance', response } }) : Promise.resolve('not_sent')} onMediaAvailability={visuals.availability} /></>}
    {preload.state === 'loading' && <p role="status" className="text-sm text-slate-600">Preparing question material…</p>}
    {failed && <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-destructive"><span>Required picture could not load.</span>{mediaRetryKey.current !== staticBinding && <Button type="button" variant="outline" disabled={busy || locked || saving} onClick={retryStaticMedia}>Retry media</Button>}{['rejected', 'not_sent'].includes(currentTechnicalOutcome ?? '') && <Button type="button" variant="outline" disabled={busy || locked || saving} onClick={submitStaticTechnical}>Retry technical continuation</Button>}</div>}
    {unavailable && <p role="alert" className="mt-3 text-sm text-destructive">{unavailableText}</p>}
    {notice && !locked && <p role="alert" className="mt-3 text-sm text-destructive">{notice}</p>}
    {!busy && !locked && (unavailable || failed || notice || presentationAttempted && step.event === 'presentation' && !saving) && <div className="mt-4 flex flex-wrap gap-2"><Button type="button" variant="outline" onClick={() => { void onCheck().then((checked) => { if (checked && mounted.current) setPresentationRetryReady(true) }) }}>Check current state</Button>{presentationRetryReady && step.event === 'presentation' && !unavailable && !failed && <Button type="button" onClick={() => { setPresentationRetryReady(false); void send({ operation: 'step', observation: { event: 'presentation', ...(step.unitId ? { unitId: step.unitId } : {}) } }) }}>Retry continue</Button>}</div>}
  </div>
}

const ChcNativeStep = ({ question, step, busy, locked, gapActive = false, phaseLabel, onSubmit, onCheck, onLocalIntent, onLocalFailure, onLocalPresentationReady, ruleContext, directContent = [], protectedActivityStarted = false, staticPresentation = false }: Props) => {
  const group = groupFor(question, step)
  const primary = question.questionText?.trim() || question.presentation.title?.trim()
  const presentingText = step.event === 'presentation' && step.presentationMode === 'text' && !!step.stimulus?.audioScript
  const concealedPhase = step.event === 'hide' || step.event === 'retention'
  const visibleContent: { value: string; kind: 'primary' | 'description' | 'helper' | 'instruction' }[] = []
  const addVisible = (value: string | undefined, kind: 'primary' | 'description' | 'helper' | 'instruction') => {
    if (!value?.trim() || visibleContent.some((item) => sameText(item.value, value))) return
    visibleContent.push({ value, kind })
  }
  if (!concealedPhase) {
    if (step.event === 'study') {
      addVisible(question.instructions, 'instruction')
      addVisible(question.helperText, 'helper')
      if (!visibleContent.length) addVisible(primary, 'primary')
      addVisible(question.description, 'description')
      for (const item of directContent) addVisible(item, 'instruction')
    } else if (step.event === 'practice') {
      addVisible(primary, 'primary')
      addVisible(question.instructions, 'instruction')
      addVisible(group?.prompt, 'instruction')
      addVisible(question.helperText, 'helper')
      addVisible(question.description, 'description')
      for (const item of directContent) addVisible(item, 'instruction')
    } else {
      addVisible(primary, 'primary')
      addVisible(question.description, 'description')
      addVisible(question.helperText, 'helper')
      addVisible(question.instructions, 'instruction')
      addVisible(group?.prompt, 'instruction')
      for (const item of directContent) addVisible(item, 'instruction')
    }
  }
  const displayPrimary = visibleContent.find((item) => item.kind === 'primary')?.value
  const displayExtras = visibleContent.filter((item) => item.kind !== 'primary')
  const showOptions = step.event === 'response' || step.event === 'practice' || step.event === 'presentation' && !!group && !presentingText
  const visuals = useChcVisualReadiness(step, question, group, showOptions)
  const [notice, setNotice] = useState('')
  const [autoRetryReady, setAutoRetryReady] = useState(false)
  const [autoAttempted, setAutoAttempted] = useState(false)
  const [obscured, setObscured] = useState(false)
  const [saving, setSaving] = useState(false)
  const [audioPlaying, setAudioPlaying] = useState(false)
  const [audioTerminalFailure, setAudioTerminalFailure] = useState<{ binding: string; reason: string; status: 'pending' | 'sending' | 'accepted' | 'reconciled' | 'uncertain' | 'rejected' | 'not_sent' } | null>(null)
  const [elapsedDisplay, setElapsedDisplay] = useState(0)
  const [practiceSelection, setPracticeSelection] = useState<string | null>(null)
  const [presentationReady, setPresentationReady] = useState(!onLocalPresentationReady)
  const sending = useRef(false)
  const mounted = useRef(true)
  const fillerOrder = useRef<(string | null)[]>([])
  const autoSent = useRef(false)
  const presentationReported = useRef(false)
  const mediaRetryKey = useRef('')
  const technicalAttempt = useRef('')
  const needsLocalPresentation = !!onLocalPresentationReady
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useLayoutEffect(() => {
    setNotice('')
    setAutoRetryReady(false)
    setAutoAttempted(false)
    setObscured(false)
    setSaving(false)
    setAudioPlaying(false)
    setPracticeSelection(null)
    setPresentationReady(!needsLocalPresentation)
    setElapsedDisplay(0)
    fillerOrder.current = []
    sending.current = false
    autoSent.current = false
    presentationReported.current = false
  }, [step.stepId, needsLocalPresentation])
  const s = step.stimulus
  const timing = resolveChcStepTiming(question, step)
  const sequential = timing.sequential
  const exposureCount = Number(!!s?.currentEvent) + Number(!!s?.current) + (s?.tokens?.length ?? 0) + (s?.numberTokens?.length ?? 0) + (s?.highlightOrder?.length ?? 0)
  const missingExposure = sequential && !step.exposureGap && (exposureCount !== 1 || !!s?.highlightOrder?.length && !validHighlight(s))
  const invalidHighlight = step.event === 'study' && !!s?.highlightOrder?.length && (s.highlightOrder.length !== 1 || !validHighlight(s))
  const hasStudyMaterial = !!(step.exposureGap || s?.currentEvent || s?.current || s?.studyText?.trim() || s?.studyPairs?.length || s?.studyFacts?.length || s?.rowA?.length || s?.rowB?.length || s?.tokens?.length || s?.numberTokens?.length || validHighlight(s) || chcStimulusMedia(step, question.presentation.media).length)
  const hasCueMaterial = !!(s?.cue?.trim() || chcStimulusMedia(step, question.presentation.media).length)
  const hasInterferenceMaterial = !!(s?.text?.trim() || s?.cue?.trim() || s?.currentEvent || s?.current || s?.tokens?.length || s?.numberTokens?.length || chcStimulusMedia(step, question.presentation.media).length)
  const responseControlVisible = showOptions || step.event === 'presentation' || step.event === 'response' && step.responseKind !== null && !group
  const missingTokenBinding = missingGraphicalTokenBinding(step, question.presentation.media, group, responseControlVisible)
  const duration = timing.durationMs
  const invalidDuration = duration !== null && (!Number.isFinite(duration) || duration < 0 || step.event === 'response' && duration === 0)
  const missingSequentialTiming = sequential && duration === null
  const audioEntries = step.event === 'playback' ? [s?.media, ...question.presentation.media.filter((item) => item.mediaType === 'audio' && !item.optionId)].filter((item): item is AssessmentMediaDto => !!item && item.mediaType === 'audio') : []
  const audioConflict = audioEntries.some((item) => item.mediaId !== audioEntries[0]?.mediaId || item.url !== audioEntries[0]?.url)
  const audio = !audioConflict ? audioEntries[0] : undefined
  const syntheticPresentation = step.event === 'presentation' && (step.stepId ?? question.currentStep) === `${step.phase}:present` && step.unitId === null && step.responseKind === null && ['sequence_memory', 'visual_memory', 'learn_retain_retrieve'].includes(step.taskMode)
  const hasPresentationMaterial = !!(syntheticPresentation || group || s?.text?.trim() || s?.cue?.trim() || s?.current || s?.currentEvent || s?.sample || s?.sampleMedia || s?.candidate || s?.cells?.length || s?.responseCells?.length || s?.cellMediaRows?.some((row) => row.length > 0) || chcStimulusMedia(step, question.presentation.media).length)
  const measuredResponse = timing.requiresElapsedMs || step.timing.responseWindowMs !== null
  const timedStandalone = step.event === 'response' && step.unitId === null && step.responseKind === 'option' && timing.requiresElapsedMs && question.allowedOperations.includes('submit')
  const canLocalStep = !!onLocalIntent
  const standaloneMedia = useMemo(() => chcRequiredVisualMedia(step, question.presentation, group, showOptions), [step, question, group, showOptions])
  const preload = useBatchMediaReadiness(standaloneMedia, !canLocalStep)
  const permitsStep = canLocalStep || question.allowedOperations.includes('step')
  const permitsSubmit = canLocalStep || question.allowedOperations.includes('submit')
  const audioAuthorized = step.audioAvailable !== false && !!audio && safeMediaUrl(audio.url) && step.timing.playbackLimit === 1 && !step.timing.allowReplay
  const textAuthorized = step.showTextAvailable === true && !canLocalStep && permitsStep
  const playbackDomainInvalid = step.event === 'playback' && (!(audioAuthorized || textAuthorized) || !permitsStep)
  const missingDomain = !timing.valid || ['interruption', 'technical_failure'].includes(step.event) || step.event === 'response' && (!chcResponseAvailable(step, group) || !(step.unitId ? permitsStep : permitsSubmit) || timing.requiresElapsedMs && !step.unitId && !timedStandalone && !canLocalStep || (step.responseKind === 'cell' || step.responseKind === 'cell_set') && !step.stimulus?.cellMediaRows?.length) || step.event === 'practice' && (step.practiceRound === undefined || !step.unitId || !chcResponseAvailable(step, group, true) || !permitsStep) || step.event === 'presentation' && !hasPresentationMaterial && !(step.presentationMode === 'text' && s?.audioScript) || showOptions && invalidOptionMedia(question, group, step) || step.event === 'study' && !hasStudyMaterial || step.event === 'cue' && !hasCueMaterial || step.event === 'interference' && (!hasInterferenceMaterial || step.responseKind !== 'ordered' || !chcResponseAvailable(step, group) || duration === null) || (step.event === 'playback' ? playbackDomainInvalid : missingExposure || invalidHighlight || missingSequentialTiming || invalidDuration || missingTokenBinding || missingRequiredArtwork(question, step, group, showOptions) || visuals.conflict)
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
  const sendRef = useRef(send)
  useEffect(() => { sendRef.current = send }, [send])
  const { elapsedMs, remainingMs, stop, started, hasStarted, isExpired } = useChcStepTiming(duration, protectedStep && step.event !== 'playback' && !missingDomain && preload.state === 'ready' && visuals.mediaReady && presentationReady && !obscured && !saving && !busy && !locked && !gapActive, (elapsed) => {
    if (step.event !== 'response') setObscured(true)
    if (busy || locked || sending.current) { setNotice('Time ended. Check the current state.'); if (canLocalStep) onLocalFailure?.('The active timing boundary could not be completed safely.'); return }
      if (step.event === 'response') {
      if (step.omissionAllowed === true && step.unitId && permitsStep) void send({ operation: 'step', observation: { event: 'response', unitId: step.unitId, unitResponse: { unitId: step.unitId, state: 'omitted', elapsedMs: elapsed }, observedElapsedMs: elapsed } })
      else { setNotice('Time ended. Check the activity or continue using the available recovery action.'); if (canLocalStep) onLocalFailure?.('The response deadline expired without a permitted omission.') }
    } else if (step.event === 'interference') {
      const tokens = fillerOrder.current
      if (step.responseTokens && tokens.length === step.responseTokens.length && tokens.every((token): token is string => typeof token === 'string') && new Set(tokens).size === tokens.length) void send({ operation: 'step', observation: { event: 'interference', response: { kind: 'ordered', tokens }, observedDurationMs: elapsed } })
      else { setNotice('Complete the order to continue. Check current state for recovery.'); if (canLocalStep) onLocalFailure?.('The interference deadline expired before the required order was complete.') }
    } else if (permitsStep) void send({ operation: 'step', observation: { event: step.event, ...(step.unitId ? { unitId: step.unitId } : {}), observedDurationMs: elapsed } })
    else { setNotice(unavailableText); if (canLocalStep) onLocalFailure?.('The issued activity step cannot be recorded with the available operations.') }
  }, step.stepId)
  const nativeBinding = `${question.attemptId}:${step.stepId ?? question.currentStep}`
  const mediaRetryBinding = canLocalStep ? `${question.attemptId}:${question.currentStep}` : nativeBinding
  const [mediaTechnicalOutcome, setMediaTechnicalOutcome] = useState<{ binding: string; status: OperationOutcome | 'sending' } | null>(null)
  const currentMediaTechnicalOutcome = mediaTechnicalOutcome?.binding === nativeBinding ? mediaTechnicalOutcome.status : null
  const submitNativeTechnical = useCallback((reason: string) => {
    if (busy || locked || saving || !question.allowedOperations.includes('interrupt') || currentMediaTechnicalOutcome === 'sending' || currentMediaTechnicalOutcome === 'uncertain' || currentMediaTechnicalOutcome === 'accepted') return
    setMediaTechnicalOutcome({ binding: nativeBinding, status: 'sending' })
    void sendRef.current({ operation: 'interrupt', reason }).then((status) => setMediaTechnicalOutcome((old) => old?.binding === nativeBinding ? { ...old, status } : old), () => setMediaTechnicalOutcome((old) => old?.binding === nativeBinding ? { ...old, status: 'uncertain' } : old))
  }, [busy, currentMediaTechnicalOutcome, locked, nativeBinding, question.allowedOperations, saving])
  const retryNativeMedia = () => {
    const mediaUnavailable = visuals.mediaFailed || preload.state === 'failed'
    if (!mediaUnavailable || busy || locked || saving || mediaRetryKey.current === mediaRetryBinding || protectedActivityStarted || protectedStep && hasStarted()) return false
    mediaRetryKey.current = mediaRetryBinding
    if (visuals.mediaFailed) visuals.retryMedia()
    if (preload.state === 'failed') preload.retry()
    return true
  }
  const handleAudioFailure = (failure: ChcAudioFailure) => {
    if (failure.kind === 'recoverable_pre_exposure') {
      setNotice(textAuthorized ? 'Audio could not load. Retry or use the authorized text option.' : 'Audio could not load before playback. Retry audio.')
      return
    }
    if (failure.kind === 'exhausted_pre_exposure' && textAuthorized) {
      setNotice('Audio could not load. Use the authorized text option or check the current state.')
      return
    }
    const reason = failure.kind === 'post_exposure' ? 'Required listening audio could not be administered after playback began.' : failure.reason
    setAudioTerminalFailure((old) => old?.binding === nativeBinding ? old : { binding: nativeBinding, reason, status: 'pending' })
    setNotice(failure.kind === 'post_exposure' ? 'Playback was interrupted after it began. Continuing with technical recovery.' : 'Audio could not be administered. Continuing with technical recovery.')
  }
  useEffect(() => {
    if (!audioTerminalFailure || audioTerminalFailure.binding !== nativeBinding || audioTerminalFailure.status !== 'pending' || busy || locked || saving || !canLocalStep && !question.allowedOperations.includes('interrupt')) return
    setAudioTerminalFailure((old) => old?.binding === nativeBinding ? { ...old, status: 'sending' } : old)
    const intent: AssessmentOperationIntent = { operation: 'interrupt', reason: 'Required listening audio could not be administered' }
    if (canLocalStep) { onLocalFailure?.(audioTerminalFailure.reason); setAudioTerminalFailure((old) => old?.binding === nativeBinding ? { ...old, status: 'accepted' } : old); return }
    void sendRef.current(intent).then((result) => setAudioTerminalFailure((old) => old?.binding === nativeBinding ? { ...old, status: result } : old), () => setAudioTerminalFailure((old) => old?.binding === nativeBinding ? { ...old, status: 'uncertain' } : old))
  }, [audioTerminalFailure, busy, canLocalStep, locked, nativeBinding, onLocalFailure, question.allowedOperations, saving])
  useEffect(() => {
    if (canLocalStep || busy || locked || saving || !question.allowedOperations.includes('interrupt')) return
    const mediaUnavailable = visuals.mediaFailed || preload.state === 'failed'
    if (!missingDomain && !mediaUnavailable) return
    if (mediaUnavailable && retryNativeMedia()) return
    if (technicalAttempt.current === nativeBinding) return
    technicalAttempt.current = nativeBinding
    if (protectedStep) { stop(); setObscured(true) }
    submitNativeTechnical(mediaUnavailable ? 'Required CHC step media could not be administered' : 'Issued CHC step cannot be administered safely')
  }, [busy, canLocalStep, hasStarted, locked, missingDomain, nativeBinding, preload, protectedStep, question.allowedOperations, retryNativeMedia, saving, stop, submitNativeTechnical, visuals])
  useEffect(() => {
    if (!canLocalStep || busy || locked || saving || !onLocalFailure) return
    const mediaUnavailable = visuals.mediaFailed || preload.state === 'failed'
    if (!missingDomain && !mediaUnavailable) return
    if (mediaUnavailable && !hasStarted() && retryNativeMedia()) return
    if (mediaUnavailable && protectedStep && hasStarted()) { stop(); setObscured(true) }
    onLocalFailure(mediaUnavailable ? 'Required CHC batch-step media could not be administered.' : 'An issued CHC batch step cannot be administered safely.')
  }, [busy, canLocalStep, hasStarted, locked, missingDomain, nativeBinding, onLocalFailure, preload, protectedStep, retryNativeMedia, saving, stop, visuals])
  useEffect(() => {
    if (step.event !== 'response' || !timing.requiresElapsedMs || duration !== null || !started || saving || busy) return
    const interval = window.setInterval(() => setElapsedDisplay(Math.floor((elapsedMs() ?? 0) / 1000)), 100)
    return () => window.clearInterval(interval)
  }, [step.event, timing.requiresElapsedMs, duration, started, saving, busy, elapsedMs])
  useEffect(() => {
    if (canLocalStep && missingDomain) onLocalFailure?.('The issued active step has no safe response domain or required timing contract.')
  }, [canLocalStep, missingDomain, onLocalFailure])
  useEffect(() => {
    if (protectedStep && visuals.mediaFailed && hasStarted() && !obscured) {
      stop()
      queueMicrotask(() => { if (mounted.current) { setObscured(true); setNotice('The current material could not be completed. Check its state or use the available recovery action.'); onLocalFailure?.('Required media failed during protected activity.') } })
    }
  }, [protectedStep, visuals.mediaFailed, hasStarted, obscured, stop, onLocalFailure])
  useEffect(() => {
    if (!canLocalStep || !onLocalPresentationReady || step.event !== 'response' || missingDomain || presentationReported.current || !visuals.mediaReady || visuals.mediaFailed || locked) return
    const frame = window.requestAnimationFrame(() => {
      if (!mounted.current || presentationReported.current) return
      presentationReported.current = true
      onLocalPresentationReady()
      setPresentationReady(true)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [canLocalStep, onLocalPresentationReady, step.event, missingDomain, visuals.mediaReady, visuals.mediaFailed, locked])
  const answer = (response: ChcInputResponse): Promise<OperationOutcome> => {
    if (step.event === 'practice') {
      if (!step.practiceRound || !step.unitId || response.kind !== 'option' || missingDomain || !visuals.mediaReady) return Promise.resolve('not_sent')
      if (canLocalStep) { setPracticeSelection(response.optionId); return Promise.resolve('accepted') }
      return send({ operation: 'step', observation: { event: 'practice', unitId: step.unitId, practiceRound: step.practiceRound, unitResponse: { unitId: step.unitId, state: 'submitted', response } } })
    }
    if (step.event !== 'response' || missingDomain || !visuals.mediaReady || !presentationReady || obscured || sending.current || busy || locked || measuredResponse && (!hasStarted() || isExpired())) return Promise.resolve('not_sent')
    const measured = measuredResponse ? elapsedMs() : null
    if (measuredResponse && (measured === null || !Number.isFinite(measured) || measured <= 0)) { setNotice('Timing could not be measured. Check current state before continuing.'); if (canLocalStep) onLocalFailure?.('Required response timing could not be measured.'); return Promise.resolve('not_sent') }
    if (step.unitId && (response.kind === 'option' || response.kind === 'cell' || response.kind === 'cell_set')) {
      const item: ChcUnitItemResponse = response
      if (measuredResponse) stop()
      return send({ operation: 'step', observation: { event: 'response', unitId: step.unitId, unitResponse: { unitId: step.unitId, state: 'submitted', response: item, ...(measured !== null ? { elapsedMs: measured } : {}) }, ...(measured !== null ? { observedElapsedMs: measured } : {}) } })
    }
    if (timedStandalone && response.kind === 'option' && measured !== null) { stop(); return send({ operation: 'submit', response: { kind: 'performance', response }, observation: { event: 'response', observedElapsedMs: measured } }) }
    if (canLocalStep && !step.unitId && (response.kind === 'option' || response.kind === 'ordered' || response.kind === 'filtered_ordered') && (!timing.requiresElapsedMs || measured !== null)) {
      if (measuredResponse) stop()
      return send({ operation: 'submit', response: { kind: 'performance', response }, ...(measured !== null ? { observation: { event: 'response', observedElapsedMs: measured } } : {}) })
    }
    if (!step.unitId && !timing.requiresElapsedMs && (response.kind === 'option' || response.kind === 'ordered' || response.kind === 'filtered_ordered')) return send({ operation: 'submit', response: { kind: 'performance', response } })
    return Promise.resolve('not_sent')
  }
  const acknowledge = (): Promise<OperationOutcome> => !missingDomain && !obscured && duration === null && permitsStep ? send({ operation: 'step', observation: { event: step.event, ...(step.unitId ? { unitId: step.unitId } : {}) } }) : Promise.resolve('not_sent')
  useEffect(() => {
    const internal = canLocalStep && step.event === 'presentation' && step.presentationMode !== 'text' || ['hide', 'retention'].includes(step.event) && duration === null
    if (!internal || autoSent.current || missingDomain || !visuals.mediaReady || visuals.mediaFailed || obscured || busy || locked || saving || !permitsStep) return
    const frame = window.requestAnimationFrame(() => {
      if (autoSent.current || sending.current) return
      autoSent.current = true
      setAutoAttempted(true)
      void acknowledge().then((outcome) => { if (mounted.current && (outcome === 'rejected' || outcome === 'not_sent')) setNotice('This step was not saved. Check the current state before retrying.') })
    })
    return () => window.cancelAnimationFrame(frame)
  })
  const continuePractice = () => {
    if (practiceSelection && step.unitId && step.practiceRound !== undefined) void send({ operation: 'step', observation: { event: 'practice', unitId: step.unitId, practiceRound: step.practiceRound, unitResponse: { unitId: step.unitId, state: 'submitted', response: { kind: 'option', optionId: practiceSelection } } } })
  }
  const canRetryMedia = mediaRetryKey.current !== mediaRetryBinding && !protectedActivityStarted && (!protectedStep || !hasStarted() && !obscured && !audioPlaying)
  const phaseName = phaseLabel ?? (presentingText ? 'Read the passage' : step.event === 'practice' ? 'Practice' : step.event === 'response' ? step.taskMode === 'static_choice' ? timing.requiresElapsedMs ? 'Activity in progress' : '' : step.unitIndex !== null && step.unitCount !== null ? `Round ${step.unitIndex} of ${step.unitCount}` : 'Recall' : step.event === 'study' ? step.phase === 'study_card_A' ? 'Study Card A' : step.phase === 'study_card_B' ? 'Study Card B' : step.phase === 'study_row_A' ? 'Study Row A' : step.phase === 'study_row_B' ? 'Study Row B' : s?.currentEvent ? 'Watch the rows' : step.taskMode === 'visual_memory' && !sequential ? 'Study the picture' : s?.studyText || s?.studyFacts?.length || s?.studyPairs?.length ? 'Study the information' : 'Watch carefully' : step.event === 'cue' ? 'Watch the rule' : step.event === 'interference' ? 'Practice' : '')
  const displayTime = remainingMs !== null ? Math.max(0, Math.ceil(remainingMs / 1000)) : null
  const showCountdown = step.event === 'study' && (step.timing.studyExposureMs !== null || step.timing.perTokenExposureMs !== null) || step.event === 'response' && timing.durationMs !== null
  const preparing = preload.state !== 'ready'
  return <div className="player min-w-0">
    {(phaseName || !gapActive && started && step.event === 'response' && timing.requiresElapsedMs || !gapActive && started && showCountdown && displayTime !== null && !obscured) && <div className="phasebar">{phaseName && <span className="phase-name">{phaseName}</span>}{!gapActive && started && showCountdown && displayTime !== null && !obscured ? <div className="time-chip" role="timer"><strong>{String(Math.floor(displayTime / 60)).padStart(2, '0')}:{String(displayTime % 60).padStart(2, '0')}</strong><span>Time remaining</span></div> : !gapActive && step.event === 'response' && timing.requiresElapsedMs && started ? <div className="time-chip" role="timer"><strong>{String(Math.floor(elapsedDisplay / 60)).padStart(2, '0')}:{String(elapsedDisplay % 60).padStart(2, '0')}</strong><span>Elapsed time</span></div> : null}</div>}
    {!presentingText && !concealedPhase && (displayPrimary || displayExtras.length > 0) && <div className="question-head">{displayPrimary && <h2 className="prompt-flow whitespace-pre-wrap">{displayPrimary}</h2>}{displayExtras.map(({ value, kind }) => kind === 'helper' ? <div key={value} className="help-line"><Info className="ico" aria-hidden="true" /><p className="whitespace-pre-wrap">{value}</p></div> : <p key={value} className={kind === 'description' ? 'context whitespace-pre-wrap' : 'instructions whitespace-pre-wrap'}>{value}</p>)}</div>}
    {ruleContext && step.event === 'response' && step.responseKind === 'filtered_ordered' && !visibleContent.some((item) => sameText(item.value, ruleContext)) && <p className="mb-3 rounded-[10px] border border-slate-200 bg-blue-50 p-3 text-sm font-medium text-slate-800">{ruleContext}</p>}
    {step.unitIndex !== null && step.unitCount !== null && !phaseName.startsWith('Round ') && <p className="mt-3 text-sm text-slate-500">Part {step.unitIndex} of {step.unitCount}</p>}
    {step.event === 'presentation' && step.presentationMode === 'text' && s?.audioScript && <div className="whitespace-pre-wrap text-left" aria-label="Listening passage in text">{s.audioScript}</div>}
    {!missingDomain && step.presentationMode !== 'text' && <div className={obscured || gapActive || preparing || protectedStep && step.event !== 'playback' && !started ? 'invisible' : undefined} aria-hidden={obscured || gapActive || preparing || protectedStep && step.event !== 'playback' && !started}><ChcStimulus staticPresentation={staticPresentation} step={step} media={question.presentation.media} group={group} responseControlsRendered={showOptions && !!group} visible questionText={question.questionText} mediaAttempt={visuals.mediaAttempt} onMediaAvailability={visuals.availability} /></div>}
    {!missingDomain && showOptions && group && <div className={obscured || gapActive || preparing || protectedStep && step.event !== 'playback' && !started ? 'invisible' : undefined} aria-hidden={obscured || gapActive || preparing || protectedStep && step.event !== 'playback' && !started}><ChcResponseControls staticPresentation={staticPresentation} key={step.stepId} step={step} group={group} media={question.presentation.media} busy={busy || locked || saving || gapActive || obscured || preparing} localLocked={!!practiceSelection || visuals.mediaFailed || protectedStep && step.event !== 'playback' && !started || step.event === 'response' && isExpired()} localPractice={canLocalStep && step.event === 'practice'} mediaReady={visuals.mediaReady && presentationReady} presentationOnly={step.event === 'presentation'} mediaAttempt={visuals.mediaAttempt} onAnswer={answer} onMediaAvailability={visuals.availability} /></div>}
    {practiceSelection && <><div className="notice mt-4" role="status"><Info className="ico" aria-hidden="true" /><div><strong>Practice response recorded.</strong><p>Continue to the next practice item.</p></div></div><div className="question-actions"><Button type="button" className="btn" disabled={busy || locked || saving} onClick={continuePractice}>{saving || busy ? <span className="spinner" aria-hidden="true" /> : null}Continue</Button></div></>}
    {!missingDomain && (step.event === 'response' || step.event === 'interference') && step.responseKind !== null && !group && <div className={obscured || gapActive || preparing || protectedStep && !started ? 'invisible' : undefined} aria-hidden={obscured || gapActive || preparing || protectedStep && !started}><ChcResponseControls staticPresentation={staticPresentation} key={step.stepId} step={step} media={question.presentation.media} busy={busy || locked || saving || visuals.mediaFailed || obscured || gapActive || preparing || protectedStep && !started} mediaReady={visuals.mediaReady} onAnswer={answer} onOrderChange={(tokens) => { fillerOrder.current = tokens }} onMediaAvailability={visuals.availability} /></div>}
    {!obscured && !missingDomain && step.event === 'playback' && audioAuthorized && audio && <ChcAudio key={`${question.attemptId}:${step.stepId ?? question.currentStep}:${step.unitId ?? ''}:${audio.mediaId}:${audio.url}`} currentStep={step.stepId ?? question.currentStep} media={audio} limit={step.timing.playbackLimit ?? 0} allowReplay={step.timing.allowReplay} busy={busy || locked || saving} showTextAvailable={textAuthorized} onCheck={onCheck} onShowText={() => !busy && !locked && !saving && !sending.current ? send({ operation: 'step', observation: { event: 'playback', ...(step.unitId ? { unitId: step.unitId } : {}), presentationMode: 'text' } }) : Promise.resolve('not_sent')} onPlayingChange={(playing) => { setAudioPlaying(playing); if (playing) setNotice('') }} onComplete={(count, elapsed) => { if (busy || locked || count !== 1) { setNotice(unavailableText); onLocalFailure?.('Audio playback completed after the activity binding changed.'); return } void send({ operation: 'step', observation: { event: 'playback', ...(step.unitId ? { unitId: step.unitId } : {}), playbackCount: 1, observedDurationMs: elapsed } }) }} onFailure={handleAudioFailure} />}
    {!obscured && !missingDomain && step.event === 'playback' && !audioAuthorized && textAuthorized && <div className="audio-player"><Headphones className="ico" aria-hidden="true" /><p>Use the passage in text.</p><Button type="button" className="btn" disabled={busy || locked || saving} onClick={() => void send({ operation: 'step', observation: { event: 'playback', ...(step.unitId ? { unitId: step.unitId } : {}), presentationMode: 'text' } })}>Show Text</Button></div>}
    {!obscured && !missingDomain && ['acknowledgement', 'presentation', 'study', 'cue'].includes(step.event) && duration === null && !(step.event === 'presentation' && !presentingText && canLocalStep) && permitsStep && <Button className="mt-3 min-h-11" type="button" disabled={busy || locked || saving || !visuals.mediaReady} onClick={acknowledge}>{presentingText ? 'Continue to question' : step.event === 'presentation' ? 'Start activity' : step.event === 'study' ? 'Continue to questions' : 'Continue'}</Button>}
    {missingDomain && <p role="alert" className="mt-3 text-sm text-destructive">{missingRequiredArtwork(question, step, group, showOptions) || missingTokenBinding ? `Required artwork for ${question.questionId}, ${step.phase}, is not available in this activity.` : audioConflict ? 'Conflicting audio bindings were issued for this step. Check the current state.' : step.responseKind === 'cell' || step.responseKind === 'cell_set' ? 'The issued task has no verified mapping from artwork regions to response positions. Check the current state.' : unavailableText}</p>}
    {preload.state === 'failed' && <div role="alert" className="mt-3 flex items-center gap-3 text-sm text-destructive"><span>Required activity artwork could not be prepared.</span>{canRetryMedia && <Button type="button" variant="outline" disabled={busy || locked || saving} onClick={retryNativeMedia}>Retry media</Button>}</div>}
    {visuals.mediaFailed && !obscured && <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-destructive"><span>Required picture could not load.</span>{canRetryMedia && <Button type="button" variant="outline" disabled={busy || locked || saving} onClick={retryNativeMedia}>Retry media</Button>}</div>}
    {notice && !locked && <p role="alert" className="mt-3 text-sm text-destructive">{notice}</p>}
    {audioTerminalFailure?.binding === nativeBinding && ['rejected', 'not_sent'].includes(audioTerminalFailure.status) && <Button type="button" variant="outline" className="mt-3" disabled={busy || locked} onClick={() => setAudioTerminalFailure({ ...audioTerminalFailure, status: 'pending' })}>Retry technical continuation</Button>}
    {audioTerminalFailure?.binding === nativeBinding && audioTerminalFailure.status === 'uncertain' && <Button type="button" variant="outline" className="mt-3" disabled={busy} onClick={() => void onCheck()}>Check current state</Button>}
    {!busy && !locked && (obscured || missingDomain || visuals.mediaFailed || notice) && <div className="mt-4 flex flex-wrap gap-2"><Button type="button" variant="outline" onClick={() => { void onCheck().then((checked) => { if (checked && mounted.current) setAutoRetryReady(true) }) }}>Check current state</Button>{!canLocalStep && ['rejected', 'not_sent'].includes(currentMediaTechnicalOutcome ?? '') && <Button type="button" variant="outline" onClick={() => submitNativeTechnical(visuals.mediaFailed || preload.state === 'failed' ? 'Required CHC step media could not be administered' : 'Issued CHC step cannot be administered safely')}>Retry technical continuation</Button>}{autoAttempted && autoRetryReady && !obscured && !missingDomain && !visuals.mediaFailed && <Button type="button" onClick={() => { setAutoRetryReady(false); void acknowledge() }}>Retry continue</Button>}</div>}
  </div>
}
const activityMedia = (activity: AssessmentPerformanceActivityDto): AssessmentMediaDto[] => {
  const media = activity.introduction.media.filter((item) => item.role !== 'supporting')
  for (const step of activity.steps) {
    const group = step.stimulus?.optionGroup ?? (step.optionGroupId ? step.presentation.options.find((item) => item.groupId === step.optionGroupId) : step.presentation.options.length === 1 ? step.presentation.options[0] : undefined)
    const showOptions = ['presentation', 'practice', 'response'].includes(step.event)
    media.push(...chcRequiredVisualMedia(step, step.presentation, group, showOptions))
    if (step.event === 'playback' && step.audioAvailable !== false) media.push(...step.presentation.media.filter((item) => item.mediaType === 'audio'), ...(step.stimulus?.media?.mediaType === 'audio' ? [step.stimulus.media] : []))
  }
  return [...new Map(media.map((item) => [`${item.mediaType}:${item.url}`, item])).values()]
}

const useBatchMediaReadiness = (activity: AssessmentPerformanceActivityDto | AssessmentMediaDto[], enabled: boolean) => {
  const issuedAssets = Array.isArray(activity) ? activity : activityMedia(activity)
  const key = issuedAssets.flatMap((item) => [item.mediaId, item.mediaType, item.url, item.fallback?.mediaType ?? '', item.fallback?.url ?? '']).join('|')
  const assets = useMemo(() => issuedAssets, [key])
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ key: string; attempt: number; ready: boolean } | null>(null)
  const immediatelyReady = assets.every((item) => !!preparedMediaSource(item))
  useEffect(() => {
    if (!enabled) return
    acquirePreparedMedia(assets)
    return () => releasePreparedMedia(assets)
  }, [assets, enabled])
  useEffect(() => {
    if (!enabled) return
    let active = true
    const cancelers = new Set<() => void>()
    const byUrl = new Map<string, AssessmentMediaDto>()
    for (const item of assets) {
      byUrl.set(`${item.mediaType}:${item.url}:${item.fallback?.mediaType ?? ''}:${item.fallback?.url ?? ''}`, item)
    }
    if (byUrl.size === 0 || byUrl.size > 0 && [...byUrl.values()].every((item) => !!preparedMediaSource(item))) return
    void Promise.all([...byUrl.values()].map((item) => preloadMedia(item, cancelers, () => active))).then((readiness) => {
      if (active) setResult({ key, attempt, ready: readiness.every(Boolean) })
    })
    return () => { active = false; for (const cancel of cancelers) cancel() }
  }, [assets, attempt, enabled, key])
  return { state: !enabled || immediatelyReady ? 'ready' as const : result?.key === key && result.attempt === attempt ? result.ready ? 'ready' as const : 'failed' as const : 'loading' as const, retry: () => setAttempt((value) => value + 1) }
}

const noIssuedTiming = (step: AssessmentPerformanceActivityStepDto): boolean => !step.timing.requiresElapsedMs && step.timing.studyExposureMs === null && step.timing.perTokenExposureMs === null && step.timing.interTokenGapMs === null && step.timing.retentionDelayMs === null && step.timing.ruleCueExposureMs === null && step.timing.interferenceDurationMs === null && step.timing.responseWindowMs === null && step.timing.interUnitGapMs === null
const issuedSymbol = (step: AssessmentPerformanceActivityStepDto) => {
  const stimulus = step.stimulus
  if (!stimulus || Number(!!stimulus.current) + (stimulus.tokens?.length ?? 0) !== 1) return null
  return stimulus.current ?? stimulus.tokens?.[0] ?? null
}
const isDirectBatchChoice = (activity: AssessmentPerformanceActivityDto): boolean => {
    if (activity.checkpoint !== 'final' || activity.practiceFeedback || activity.practiceRequirements || activity.steps.length !== 2) return false
  const [presentation, response] = activity.steps
  const intro = activity.introduction.timing
  const noIntroExposure = intro.studyExposureMs === null && intro.perTokenExposureMs === null && intro.interTokenGapMs === null && intro.retentionDelayMs === null && intro.ruleCueExposureMs === null && intro.interferenceDurationMs === null && intro.interUnitGapMs === null && intro.playbackLimit === null && !intro.allowReplay
  return presentation?.taskMode === 'static_choice' && response?.taskMode === 'static_choice' && presentation.questionType === 'single_select' && presentation.event === 'presentation' && presentation.unitId === null && presentation.responseKind === null && response.event === 'response' && response.unitId === null && response.responseKind === 'option' && response.questionType === 'single_select' && noIssuedTiming(presentation) && noIntroExposure && !response.timing.requiresElapsedMs && response.timing.responseWindowMs === null && (!intro.requiresElapsedMs || response.timing.requiresElapsedMs) && (intro.responseWindowMs === null || intro.responseWindowMs === response.timing.responseWindowMs) && response.timing.studyExposureMs === null && response.timing.perTokenExposureMs === null && response.timing.interTokenGapMs === null && response.timing.retentionDelayMs === null && response.timing.ruleCueExposureMs === null && response.timing.interferenceDurationMs === null && response.timing.interUnitGapMs === null && response.timing.playbackLimit === null && !response.timing.allowReplay
}

const coordinatedTwoBack = (question: AssessmentQuestionDto, steps: AssessmentPerformanceActivityStepDto[], index: number): boolean => {
  const study = steps[index]
  const presentation = steps[index + 1]
  const response = steps[index + 2]
  const symbolToken = study && issuedSymbol(study)
  const studyTiming = study && resolveChcStepTiming(question, study)
  if (!study || !presentation || !response || study.taskMode !== 'visual_memory' || study.event !== 'study' || study.exposureGap || !studyTiming?.valid || !studyTiming.sequential || !symbolToken || !study.timing.perTokenExposureMs || presentation.event !== 'presentation' || !presentation.unitId || study.unitId !== null && study.unitId !== presentation.unitId || presentation.unitId !== response.unitId || response.event !== 'response' || response.responseKind !== 'option' || response.taskMode !== study.taskMode || presentation.taskMode !== study.taskMode || response.questionType !== study.questionType || presentation.questionType !== study.questionType || !resolveChcStepTiming(question, response).valid || !resolveChcStepTiming(question, presentation).valid || presentation.responseKind !== null || presentation.timing.responseWindowMs !== null || presentation.timing.requiresElapsedMs || !response.optionGroupId && !response.stimulus?.optionGroup && response.presentation.options.length !== 1) return false
  const group = groupFor({ ...question, presentation: response.presentation }, response)
  const symbolAssets = chcStimulusMedia(study, study.presentation.media)
  return (symbolAssets.length > 0 || chcTokenCanRender(symbolToken, study)) && !!group && group.choices.length === 2 && chcResponseAvailable(response, group) && !response.stimulus?.current && !response.stimulus?.currentEvent
}

interface TwoBackProps { question: AssessmentQuestionDto; study: AssessmentPerformanceActivityStepDto; presentation: AssessmentPerformanceActivityStepDto; response: AssessmentPerformanceActivityStepDto; group: AssessmentOptionGroupDto; busy: boolean; gapActive: boolean; onComplete: (observations: ChcBatchObservationDto[]) => void; onFailure: (reason: string) => void }
const TwoBackRound = ({ question, study, presentation, response, group, busy, gapActive, onComplete, onFailure }: TwoBackProps) => {
  const callbacks = useRef({ onComplete, onFailure })
  useEffect(() => { callbacks.current = { onComplete, onFailure } }, [onComplete, onFailure])
  const startedAt = useRef<number | null>(null)
  const exposure = useRef<number | null>(null)
  const answer = useRef<{ optionId: string; elapsedMs: number } | null>(null)
  const omission = useRef<number | null>(null)
  const finished = useRef(false)
  const currentRound = useRef(study.stepId)
  const [readyMedia, setReadyMedia] = useState<Record<string, MediaReadiness>>({})
  const [visible, setVisible] = useState(false)
  const [symbolVisible, setSymbolVisible] = useState(true)
  const [responseClosed, setResponseClosed] = useState(false)
  useLayoutEffect(() => {
    currentRound.current = study.stepId
    startedAt.current = null
    exposure.current = null
    answer.current = null
    omission.current = null
    finished.current = false
    setVisible(false)
    setSymbolVisible(true)
    setResponseClosed(false)
  }, [study.stepId])
  const symbolToken = issuedSymbol(study)
  const exactSymbolMedia = study.stimulus?.tokenBindings?.find((binding) => binding.token === symbolToken)?.media
  const directSymbolMedia = study.stimulus?.media ?? study.stimulus?.tokenMedia
  const symbolAssets = exactSymbolMedia ? [exactSymbolMedia] : directSymbolMedia ? [directSymbolMedia] : chcStimulusMedia(study, study.presentation.media)
  const requiredMedia = [...symbolAssets, ...choiceMedia({ ...response.presentation, options: [group] }, group).options.flatMap(({ choice, media }) => media.filter((item) => (item.mediaType === 'image' || item.mediaType === 'svg') && essentialChoiceOption(choice, item)))]
  const mediaFailed = requiredMedia.some((item) => readyMedia[resourceKey(item)] === 'failed')
  const mediaReady = requiredMedia.every((item) => readyMedia[resourceKey(item)] !== 'failed' && (!!preparedMediaSource(item) || readyMedia[resourceKey(item)] === 'ready'))
  const onMediaAvailability = (id: string, url: string, readiness: MediaReadiness) => {
    const item = requiredMedia.find((resource) => resource.mediaId === id && resource.url === url)
    if (!item) return
    const key = resourceKey(item)
    setReadyMedia((old) => old[key] === readiness ? old : { ...old, [key]: readiness })
  }
  const finish = useCallback(() => {
    if (currentRound.current !== study.stepId || finished.current || exposure.current === null || (!answer.current && omission.current === null)) return
    const elapsedMs = answer.current?.elapsedMs ?? omission.current
    if (elapsedMs === null) return
    finished.current = true
    const unitId = response.unitId
    if (!unitId) { callbacks.current.onFailure('The scored unit identity was lost.'); return }
    const measured = response.timing.requiresElapsedMs || response.timing.responseWindowMs !== null
    const unitResponse: ChcUnitResponse = answer.current ? { unitId, state: 'submitted', response: { kind: 'option', optionId: answer.current.optionId }, ...(measured ? { elapsedMs } : {}) } : { unitId, state: 'omitted', ...(measured ? { elapsedMs } : {}) }
    callbacks.current.onComplete([
      { stepId: study.stepId, event: 'study', ...(study.unitId ? { unitId: study.unitId } : {}), observedDurationMs: exposure.current },
      { stepId: presentation.stepId, event: 'presentation', unitId },
      { stepId: response.stepId, event: 'response', unitId, unitResponse, ...(measured ? { observedElapsedMs: elapsedMs } : {}) },
    ])
  }, [study.stepId, study.unitId, presentation.stepId, response.stepId, response.unitId, response.timing.requiresElapsedMs, response.timing.responseWindowMs])
  useEffect(() => {
    if (!mediaReady || mediaFailed) return
    const issuedStep = study.stepId
    let exposureTimer = 0
    let responseTimer = 0
    const frame = window.requestAnimationFrame(() => {
      if (currentRound.current !== issuedStep) return
      flushSync(() => setVisible(true))
      const onset = performance.now()
      startedAt.current = onset
      exposureTimer = window.setTimeout(() => {
        if (currentRound.current !== issuedStep) return
        exposure.current = performance.now() - onset
        setSymbolVisible(false)
        finish()
      }, study.timing.perTokenExposureMs ?? 0)
      if (response.timing.responseWindowMs !== null) responseTimer = window.setTimeout(() => {
        if (currentRound.current !== issuedStep) return
        setResponseClosed(true)
        if (!answer.current) {
          if (!response.omissionAllowed) { callbacks.current.onFailure('The response deadline expired without a permitted omission.'); return }
          omission.current = performance.now() - onset
        }
        finish()
      }, response.timing.responseWindowMs)
    })
    return () => { window.cancelAnimationFrame(frame); window.clearTimeout(exposureTimer); window.clearTimeout(responseTimer) }
  }, [study.stepId, study.timing.perTokenExposureMs, response.timing.responseWindowMs, response.omissionAllowed, finish, mediaReady, mediaFailed])
  useEffect(() => { if (mediaFailed) callbacks.current.onFailure('Required symbol artwork failed before visible onset.') }, [mediaFailed])
  const choose = (value: ChcInputResponse): Promise<OperationOutcome> => {
    const onset = startedAt.current
    if (currentRound.current !== study.stepId || value.kind !== 'option' || onset === null || answer.current || omission.current !== null || responseClosed || finished.current) return Promise.resolve('not_sent')
    const elapsedMs = performance.now() - onset
    if (elapsedMs <= 0) { callbacks.current.onFailure('Response timing could not be measured.'); return Promise.resolve('not_sent') }
    answer.current = { optionId: value.optionId, elapsedMs }
    setResponseClosed(true)
    finish()
    return Promise.resolve('accepted')
  }
  const prompt = response.questionText?.trim() || response.presentation.title?.trim() || question.questionText?.trim()
  return <div className="player"><div className="phasebar"><span className="phase-name">{response.unitIndex !== null && response.unitCount !== null ? `Round ${response.unitIndex} of ${response.unitCount}` : 'Activity in progress'}</span></div>{prompt && <div className="question-head center"><h2>{prompt}</h2>{response.instructions && !sameText(response.instructions, question.instructions) && <p className="instructions whitespace-pre-wrap">{response.instructions}</p>}</div>}<div className={visible && !gapActive ? undefined : 'invisible'} aria-hidden={!visible || gapActive}><div className="focus-stage" aria-label="Current symbol">{symbolVisible && symbolAssets.length > 0 ? symbolAssets.map((item) => <span key={resourceKey(item)} className="shape-token"><AssessmentMedia media={item} variant="chc-option" alt="Current symbol" retryable={false} onAvailability={(_id, _ready, readiness) => onMediaAvailability(item.mediaId, item.url, readiness)} /></span>) : symbolVisible && symbolToken && <span className="shape-token"><ChcShapeToken token={symbolToken} step={study} onMediaAvailability={onMediaAvailability} /></span>}</div><ChcResponseControls key={response.stepId} step={response} group={group} media={response.presentation.media} busy={busy || !visible || responseClosed || gapActive} mediaReady={mediaReady} onAnswer={choose} onMediaAvailability={onMediaAvailability} /></div></div>
}

interface BatchProps extends Omit<Props, 'step' | 'onLocalIntent' | 'onLocalFailure' | 'onLocalPresentationReady'> { activity: AssessmentPerformanceActivityDto }
const BatchExecutor = ({ assessmentId, stateRevision, question, activity, busy, locked, localRecoveryRequired = false, onMarkActivityStarted, onSubmit, onCheck }: BatchProps) => {
  const directChoice = isDirectBatchChoice(activity)
  const [activeIndex, setActiveIndex] = useState(directChoice ? 1 : 0)
  const activeIndexRef = useRef(activeIndex)
  useLayoutEffect(() => { activeIndexRef.current = activeIndex }, [activeIndex])
  const [started, setStarted] = useState(false)
  const observationsRef = useRef<ChcBatchObservationDto[]>([])
  const outerResponse = useRef<ChcTaskResponse | null>(null)
  const [failedReason, setFailedReason] = useState('')
  const [technicalFailureReason, setTechnicalFailureReason] = useState('')
  const [technicalOutcome, setTechnicalOutcome] = useState<{ binding: string; status: OperationOutcome | 'sending' } | null>(null)
  const technicalAttempt = useRef('')
  const mediaRetryKey = useRef('')
  const [retainedRule, setRetainedRule] = useState('')
  const [gapTarget, setGapTarget] = useState<{ index: number; deadline: number } | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [checkpointComplete, setCheckpointComplete] = useState(false)
  const [checkpointOutcome, setCheckpointOutcome] = useState<OperationOutcome | null>(null)
  const [run, setRun] = useState(0)
  const runGeneration = useRef(0)
  const frozen = useRef(false)
  const mounted = useRef(true)
  const runKey = `${assessmentId ?? ''}:${question.attemptId}:${activity.boundaryStep}`
  const preload = useBatchMediaReadiness(activity, !localRecoveryRequired && !question.recoveryRequired)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    if (!directChoice || started || preload.state !== 'ready' || busy || locked || localRecoveryRequired || question.recoveryRequired) return
    const frame = window.requestAnimationFrame(() => {
      if ((activity.steps[1]?.timing.requiresElapsedMs || activity.steps[1]?.timing.responseWindowMs !== null) && !onMarkActivityStarted?.()) { setFailedReason('The issued activity is no longer current. Check its state before starting.'); return }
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
  const missingGraphicalStep = activity.steps.find((item) => {
    const itemGroup = groupFor({ ...question, presentation: item.presentation }, item)
    return missingGraphicalTokenBinding(item, item.presentation.media, itemGroup, !!itemGroup && ['response', 'practice', 'presentation'].includes(item.event) || item.event === 'response' && item.responseKind !== null && !itemGroup)
  })
  const missingArtworkStep = activity.steps.find((item) => missingRequiredArtwork({ ...question, presentation: item.presentation }, item, groupFor({ ...question, presentation: item.presentation }, item), item.event === 'response' || item.event === 'practice'))
  const preflightFailure = uncoordinatedOverlap ? 'Issued CHC activity cannot be administered safely' : missingGraphicalStep || missingArtworkStep ? 'Required CHC graphical material is unavailable' : ''
  const introStep = activity.steps[0]?.event === 'acknowledgement' ? activity.steps[0] : undefined
  const introPresentation = activity.steps[0]?.event === 'presentation' && activity.steps[0].taskMode === 'static_choice' && activity.steps[1]?.event === 'response' ? activity.steps[0] : undefined
  const introMedia = useMemo(() => [...activity.introduction.media, ...(introPresentation?.presentation.media ?? []), ...(introPresentation?.stimulus?.media ? [introPresentation.stimulus.media] : [])].filter((item) => item.mediaType === 'image' || item.mediaType === 'svg').filter((item, index, all) => all.findIndex((other) => other.mediaId === item.mediaId && other.url === item.url) === index), [activity, introPresentation])
  const [introReadiness, setIntroReadiness] = useState<Record<string, MediaReadiness>>({})
  const introReady = introMedia.filter((item) => item.role !== 'supporting').every((item) => introReadiness[resourceKey(item)] === 'ready')
  const onIntroMedia = (id: string, url: string, status: MediaReadiness) => {
    const item = introMedia.find((resource) => resource.mediaId === id && resource.url === url)
    if (!item) return
    const key = resourceKey(item)
    setIntroReadiness((old) => old[key] === status ? old : { ...old, [key]: status })
  }
  const appendOnly = (observation: ChcBatchObservationDto) => {
    if (observationsRef.current.some((item) => item.stepId === observation.stepId)) return false
    const next = [...observationsRef.current, observation]
    observationsRef.current = next
    return true
  }
  const sendCheckpoint = async (batch: ChcBatchObservationDto[], response: ChcTaskResponse | null) => {
    if (frozen.current || !mounted.current) return
    let intent: AssessmentOperationIntent
    if (activity.checkpoint === 'practice') {
      intent = { operation: 'step', observations: batch }
    }
    else {
      let taskResponse = response
      if (activity.steps.some((step) => step.event === 'response' && step.unitId !== null)) {
        const units = batch.flatMap((observation) => {
          const step = activity.steps.find((item) => item.stepId === observation.stepId)
          return step?.event === 'response' && step.unitId !== null && observation.unitResponse ? [observation.unitResponse] : []
        })
        taskResponse = { kind: 'unit_stream', units }
      }
      if (!taskResponse) { setFailedReason('The issued final response is unavailable. Check the current state.'); return }
      intent = { operation: 'submit', response: { kind: 'performance', response: taskResponse }, observations: batch }
    }
    if (!validChcIntent(question, intent)) { setFailedReason('The completed activity does not match its issued contract. Check the current state.'); return }
    setCheckpointComplete(true)
    frozen.current = true
    setSubmitting(true)
    const outcome = await onSubmit(intent)
    if (!mounted.current) return
    setSubmitting(false)
    setCheckpointOutcome(outcome)
    if (outcome === 'accepted' || outcome === 'reconciled') setSubmitted(true)
    else {
      frozen.current = false
      setFailedReason(outcome === 'uncertain' ? 'The checkpoint result is unresolved. Check current state or retry the saved submission.' : protectedActivity ? question.allowedOperations.includes('interrupt') ? 'The checkpoint was not accepted. End the interrupted activity to continue safely.' : 'The checkpoint was not accepted. Check current state for an authorized recovery action.' : 'The checkpoint was not accepted. Check current state before restarting the activity.')
    }
  }
  const recordIntent = (index: number, step: AssessmentPerformanceActivityStepDto, intent: AssessmentOperationIntent, issuedRun = run): OperationOutcome => {
    if (!mounted.current || frozen.current || issuedRun !== runGeneration.current || index !== activeIndexRef.current || activity.steps[index]?.stepId !== step.stepId) return 'not_sent'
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
    if (observed.event !== step.event || !appendOnly(observed)) { setFailedReason('An issued activity step could not be recorded exactly once. Check current state.'); return 'rejected' }
    const next = observationsRef.current
    if (index + 1 < activity.steps.length) {
      const nextStep = activity.steps[index + 1]
      const followingResponse = activity.steps.slice(index + 1).find((item) => item.event === 'response')
      const nextUnit = step.event === 'response' && step.unitId !== null && !!followingResponse && followingResponse.unitId !== null && followingResponse.unitId !== step.unitId
      const issuedGap = nextStep?.event === 'study' && nextStep.exposureGap === true
      const gapMs = nextUnit && !issuedGap ? step.timing.interUnitGapMs : null
      if (gapMs !== null && gapMs > 0) { activeIndexRef.current = -1; setGapTarget({ index: index + 1, deadline: performance.now() + gapMs }) }
      else { activeIndexRef.current = index + 1; setActiveIndex(index + 1) }
    }
    else void sendCheckpoint(next, response ?? outerResponse.current)
    return 'accepted'
  }
  const recordTwoBack = (index: number, observations: ChcBatchObservationDto[], issuedRun = run) => {
    if (!mounted.current || frozen.current || issuedRun !== runGeneration.current || activeIndexRef.current !== index || observations.length !== 3 || !coordinatedTwoBack(question, activity.steps, index) || observations.some((item, offset) => item.stepId !== activity.steps[index + offset]?.stepId)) { if (issuedRun === runGeneration.current) setFailedReason('The coordinated activity no longer matches its issued steps.'); return }
    for (const observation of observations) if (!appendOnly(observation)) { setFailedReason('An issued activity step could not be recorded exactly once.'); return }
    const next = observationsRef.current
    if (index + 3 >= activity.steps.length) { void sendCheckpoint(next, null); return }
    const nextStep = activity.steps[index + 3]
    const response = activity.steps[index + 2]
    const followingResponse = activity.steps.slice(index + 3).find((item) => item.event === 'response' && item.unitId !== null)
    const gapMs = followingResponse && followingResponse.unitId !== response.unitId && !(nextStep.event === 'study' && nextStep.exposureGap) ? response.timing.interUnitGapMs : null
    if (gapMs !== null && gapMs > 0) { activeIndexRef.current = -1; setGapTarget({ index: index + 3, deadline: performance.now() + gapMs }) }
    else { activeIndexRef.current = index + 3; setActiveIndex(index + 3) }
  }
  const recordDirectPresentation = () => {
    if (!directChoice || frozen.current || !mounted.current || observationsRef.current.some((item) => item.stepId === activity.steps[0]?.stepId)) return
    const step = activity.steps[0]
    if (step) appendOnly({ stepId: step.stepId, event: 'presentation' })
  }
  const start = () => {
    if (busy || locked || started || preload.state !== 'ready' || !introReady && !(activity.checkpoint === 'final' && activity.practiceFeedback)) return
    if (protectedActivity && !onMarkActivityStarted?.()) { setFailedReason('The issued activity is no longer current. Check its state before starting.'); return }
    setStarted(true)
    const first = activity.steps[0]
    if (first?.event === 'acknowledgement') recordIntent(0, first, { operation: 'step', observation: { event: 'acknowledgement', ...(first.unitId ? { unitId: first.unitId } : {}) } })
  }
  const failActivity = useCallback((reason: string) => {
    if (!mounted.current || frozen.current) return
    frozen.current = true
    setTechnicalFailureReason(reason)
    setFailedReason(reason)
  }, [])
  const retryBatchMedia = () => {
    if (preload.state !== 'failed' || started || busy || locked || mediaRetryKey.current === runKey) return false
    mediaRetryKey.current = runKey
    preload.retry()
    return true
  }
  const currentTechnicalOutcome = technicalOutcome?.binding === runKey ? technicalOutcome.status : null
  const submitBatchTechnical = useCallback((reason: string) => {
    if (busy || locked || submitting || !question.allowedOperations.includes('interrupt') || currentTechnicalOutcome === 'sending' || currentTechnicalOutcome === 'uncertain' || currentTechnicalOutcome === 'accepted') return
    setTechnicalOutcome({ binding: runKey, status: 'sending' })
    void onSubmit({ operation: 'interrupt', reason }).then((status) => setTechnicalOutcome((old) => old?.binding === runKey ? { ...old, status } : old), () => setTechnicalOutcome((old) => old?.binding === runKey ? { ...old, status: 'uncertain' } : old))
  }, [busy, currentTechnicalOutcome, locked, onSubmit, question.allowedOperations, runKey, submitting])
  useEffect(() => {
    if (!preflightFailure || busy || locked || !question.allowedOperations.includes('interrupt')) return
    if (technicalAttempt.current === runKey) return
    technicalAttempt.current = runKey
    frozen.current = true
    submitBatchTechnical(preflightFailure)
  }, [busy, locked, preflightFailure, question.allowedOperations, runKey, submitBatchTechnical])
  useEffect(() => {
    if (preload.state !== 'failed' || started || busy || locked) return
    if (retryBatchMedia()) return
    if (!question.allowedOperations.includes('interrupt') || technicalAttempt.current === runKey) return
    technicalAttempt.current = runKey
    frozen.current = true
    submitBatchTechnical('Required CHC activity media could not be prepared')
  }, [busy, locked, preload, question.allowedOperations, retryBatchMedia, runKey, started, submitBatchTechnical])
  useEffect(() => {
    if (!technicalFailureReason || busy || locked || submitting || checkpointOutcome === 'uncertain' || !question.allowedOperations.includes('interrupt') || technicalAttempt.current === runKey) return
    technicalAttempt.current = runKey
    submitBatchTechnical(technicalFailureReason)
  }, [busy, checkpointOutcome, locked, question.allowedOperations, runKey, submitting, submitBatchTechnical, technicalFailureReason])
  const restart = () => {
    if (busy || locked || submitting || checkpointOutcome === 'uncertain' || protectedActivity && started) return
    frozen.current = false
    observationsRef.current = []
    outerResponse.current = null
    activeIndexRef.current = directChoice ? 1 : 0
    setActiveIndex(activeIndexRef.current)
    setStarted(false)
    setGapTarget(null)
    setRetainedRule('')
    setCheckpointComplete(false)
    setCheckpointOutcome(null)
    setSubmitting(false)
    setSubmitted(false)
    setFailedReason('')
    setTechnicalFailureReason('')
    technicalAttempt.current = ''
    mediaRetryKey.current = ''
    runGeneration.current += 1
    setRun((value) => value + 1)
  }
  useEffect(() => {
    if (!gapTarget || failedReason) return
    let timeout = 0
    const finish = () => {
      if (!mounted.current) return
      const remaining = gapTarget.deadline - performance.now()
      if (remaining > 0) { timeout = window.setTimeout(finish, remaining); return }
      activeIndexRef.current = gapTarget.index
      setActiveIndex(gapTarget.index)
      setGapTarget(null)
    }
    timeout = window.setTimeout(finish, Math.max(0, gapTarget.deadline - performance.now()))
    return () => window.clearTimeout(timeout)
  }, [gapTarget, failedReason])
  if (question.recoveryRequired || localRecoveryRequired) return <div className="mt-5 space-y-3" role="alert"><p>This activity was interrupted and cannot resume from its protected step.</p><Button type="button" disabled={busy || locked || !question.allowedOperations.includes('interrupt')} onClick={() => void onSubmit({ operation: 'interrupt', reason: 'interrupted_activity' })}>End interrupted activity</Button><Button type="button" variant="outline" disabled={busy || locked} onClick={onCheck}>Check current state</Button></div>
  if (preflightFailure) return <div className="mt-5 space-y-3" role="alert"><p>{preflightFailure}. The assessment will continue when the service accepts recovery.</p>{['rejected', 'not_sent'].includes(currentTechnicalOutcome ?? '') && <Button type="button" disabled={busy || locked} onClick={() => submitBatchTechnical(preflightFailure)}>Retry continuation</Button>}<Button type="button" variant="outline" disabled={busy || locked} onClick={onCheck}>Check current state</Button></div>
  if (preload.state === 'failed' && !started) return <div role="alert" className="mt-5 space-y-3"><p>Required activity media could not be prepared after its available retry.</p><div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={busy || locked} onClick={onCheck}>Check current state</Button>{mediaRetryKey.current !== runKey && <Button type="button" variant="outline" disabled={busy || locked} onClick={retryBatchMedia}>Retry media</Button>}{mediaRetryKey.current === runKey && ['rejected', 'not_sent'].includes(currentTechnicalOutcome ?? '') && <Button type="button" disabled={busy || locked} onClick={() => submitBatchTechnical('Required CHC activity media could not be prepared')}>Retry technical continuation</Button>}</div></div>
  if (!activeStep || !started && !directChoice) {
    if (activity.checkpoint === 'final' && activity.practiceFeedback) return <section className="practice-result"><span className="result-icon ok"><Check className="ico" aria-hidden="true" /></span><h1>{activity.practiceFeedback.passed === true ? 'Practice complete' : 'Practice feedback'}</h1><p>The next activity is ready when you are.</p><PracticeFeedback feedback={activity.practiceFeedback} /><div className="task-start"><Button type="button" className="btn" disabled={busy || locked || preload.state !== 'ready'} onClick={start}>Start activity <Play className="ico" aria-hidden="true" /></Button></div></section>
    const intro = activity.introduction
    const acknowledgement = introStep
    const mode = activity.steps.find((step) => step.event !== 'acknowledgement')?.taskMode
    const title = intro.title ?? acknowledgement?.presentation.title ?? (mode === 'audio_comprehension' ? 'Listening activity' : mode === 'sequence_memory' ? 'Remember the sequence' : mode === 'visual_memory' ? 'Remember and compare' : mode === 'learn_retain_retrieve' ? 'Learn, then recall' : mode === 'timed_fluency' ? 'Practise the rule' : 'Solve the problem')
    const primary = intro.questionText ?? acknowledgement?.questionText ?? (mode === 'audio_comprehension' ? 'Listen to the recording, then answer a question.' : question.questionText)
    const details = [intro.description, acknowledgement?.description, intro.instructions, acknowledgement?.instructions, intro.helperText, acknowledgement?.helperText].filter((item, index, all): item is string => !!item?.trim() && !sameText(item, primary) && !sameText(item, title) && !all.slice(0, index).some((prior) => sameText(prior, item)))
    const timing = intro.timing
    const timingSteps = [
      timing.studyExposureMs && `You will have ${timing.studyExposureMs / 1000} seconds to study the material.`,
      timing.perTokenExposureMs && `Each item is shown for ${timing.perTokenExposureMs / 1000} seconds.`,
      timing.retentionDelayMs && `A short ${timing.retentionDelayMs / 1000}-second pause comes before the response.`,
      timing.responseWindowMs && `You have ${timing.responseWindowMs / 1000} seconds to respond.`,
    ].filter((item): item is string => typeof item === 'string')
    return <section className="activity-ready task-intro"><div className="task-title"><span className="task-symbol">{mode === 'audio_comprehension' ? <Headphones className="ico" /> : mode === 'timed_fluency' ? <Clock className="ico" /> : <Brain className="ico" />}</span><div><p className="eyebrow">{activity.checkpoint === 'practice' ? 'Practice before the activity' : 'Activity instructions'}</p><h1>{title}</h1></div></div>{primary && <div className="question-head"><h2>{primary}</h2>{details.map((item, index) => <p key={`${index}:${item}`} className="instructions">{item}</p>)}</div>}{activity.practiceFeedback && <PracticeFeedback feedback={activity.practiceFeedback} />}{introMedia.map((item) => <div key={`${item.mediaId}:${item.url}`} className="stimulus"><AssessmentMedia media={item} variant="chc-stimulus" alt={item.altText ?? 'Activity introduction'} onAvailability={(_id, _ready, status) => onIntroMedia(item.mediaId, item.url, status)} /></div>)}{timingSteps.length > 0 && <div className="task-steps">{timingSteps.map((item) => <div key={item}><Clock className="ico" aria-hidden="true" /><span>{item}</span></div>)}</div>}<div className="task-start"><Button type="button" className="btn" disabled={busy || locked || preload.state !== 'ready' || !introReady} onClick={start}><Play className="ico" aria-hidden="true" />{activity.checkpoint === 'practice' ? 'Start practice' : 'Start activity'}</Button></div></section>
  }
  const step = activeStep
  if (question.interaction.kind !== 'performance') return <p role="alert">This issued activity is unavailable.</p>
  if (failedReason && !checkpointComplete) return <div className="player" role="alert"><div className="phasebar"><span className="phase-name">Activity unavailable</span></div><p>{failedReason}</p><div className="question-actions">{technicalFailureReason && checkpointOutcome !== 'uncertain' && ['rejected', 'not_sent'].includes(currentTechnicalOutcome ?? '') && <Button type="button" disabled={busy || locked || submitting} onClick={() => submitBatchTechnical(technicalFailureReason)}>Retry continuation</Button>}{!protectedActivity && !technicalFailureReason && <Button type="button" disabled={busy || locked} onClick={restart}>Restart activity</Button>}<Button type="button" variant="outline" disabled={busy || locked} onClick={onCheck}>Check current state</Button></div></div>
  if (coordinatedTwoBack(question, activity.steps, activeIndex)) {
    const presentation = activity.steps[activeIndex + 1]
    const response = activity.steps[activeIndex + 2]
    const group = groupFor({ ...question, presentation: response.presentation }, response)
    if (presentation && response && group) return <div className="player chc-activity-shell"><TwoBackRound key={`${runKey}:${run}`} question={question} study={step} presentation={presentation} response={response} group={group} busy={busy || locked || submitting || submitted || !!failedReason} gapActive={!!gapTarget} onComplete={(observations) => recordTwoBack(activeIndex, observations, run)} onFailure={(reason) => { if (runGeneration.current === run) failActivity(reason) }} />{submitting && <p role="status" className="mt-3 text-sm text-slate-600">Saving your responsesâ€¦</p>}{failedReason && <div role="alert" className="mt-4 space-y-3"><p>{failedReason}</p><div className="question-actions"><Button type="button" variant="outline" disabled={busy || locked} onClick={onCheck}>Check current state</Button>{checkpointOutcome !== 'uncertain' && !protectedActivity && <Button type="button" disabled={busy || locked} onClick={restart}>Restart activity</Button>}{checkpointOutcome !== 'uncertain' && technicalFailureReason && ['rejected', 'not_sent'].includes(currentTechnicalOutcome ?? '') && <Button type="button" disabled={busy || locked} onClick={() => submitBatchTechnical(technicalFailureReason)}>Retry continuation</Button>}</div></div>}</div>
  }
  const precedingExposure = step.exposureGap ? activity.steps[activeIndex - 1] : undefined
  const gapGrid = precedingExposure?.event === 'study' && validGrid(precedingExposure.stimulus) ? precedingExposure.stimulus : undefined
  const renderedStep = gapGrid && (!step.stimulus?.gridRows || !step.stimulus.gridColumns) ? { ...step, stimulus: { ...step.stimulus, gridRows: gapGrid.gridRows, gridColumns: gapGrid.gridColumns } } : step
  const directPresentation = introPresentation
  const directMedia = directPresentation ? [...activity.introduction.media, ...directPresentation.presentation.media, ...(directPresentation.stimulus?.media ? [directPresentation.stimulus.media] : []), ...step.presentation.media].filter((item, index, all) => all.findIndex((other) => resourceKey(other) === resourceKey(item)) === index) : step.presentation.media
  const interval = step.event === 'hide' || step.event === 'retention' || step.exposureGap
  const previousRound = interval ? activity.steps.slice(0, activeIndex).reverse().find((item) => item.unitIndex !== null && item.unitCount !== null) : undefined
  const directText = (...values: (string | undefined)[]) => values.filter((value): value is string => !!value?.trim())
  const activeQuestion: AssessmentQuestionDto = { ...question, questionText: interval ? undefined : step.questionText ?? directPresentation?.questionText ?? (!protectedActivity && step.event === 'response' ? question.questionText : undefined), description: interval ? undefined : step.description ?? (directPresentation ? directPresentation.description ?? activity.introduction.description : undefined), helperText: interval ? undefined : step.helperText ?? (directPresentation ? directPresentation.helperText ?? activity.introduction.helperText : undefined), instructions: interval ? undefined : step.instructions ?? (directPresentation ? directPresentation.instructions ?? activity.introduction.instructions : undefined), presentation: { ...step.presentation, title: interval ? undefined : step.presentation.title ?? directPresentation?.presentation.title ?? (directPresentation ? activity.introduction.title : undefined), media: directMedia }, interaction: { ...question.interaction, protocol: renderedStep } }
  const directContent = directPresentation ? directText(activity.introduction.questionText, activity.introduction.description, activity.introduction.helperText, activity.introduction.instructions, directPresentation.questionText, directPresentation.description, directPresentation.helperText, directPresentation.instructions, directPresentation.presentation.title, directPresentation.stimulus?.optionGroup?.prompt, directPresentation.presentation.options.find((item) => item.groupId === directPresentation.optionGroupId)?.prompt) : []
  const phaseLabel = previousRound ? `Round ${previousRound.unitIndex} of ${previousRound.unitCount}` : undefined
  return <><ChcNativeStep key={runKey} question={activeQuestion} assessmentId={assessmentId} stateRevision={stateRevision} step={renderedStep} busy={busy || submitting || submitted} locked={locked || !!failedReason || directChoice && !started} gapActive={!!gapTarget} phaseLabel={phaseLabel} protectedActivityStarted={protectedActivity && started} staticPresentation={directChoice && !protectedActivity} ruleContext={retainedRule} directContent={interval ? [] : directContent} onSubmit={onSubmit} onCheck={onCheck} onLocalIntent={(intent) => recordIntent(activeIndex, step, intent, run)} onLocalFailure={(reason) => { if (runGeneration.current === run) failActivity(reason) }} onLocalPresentationReady={directChoice ? () => { if (runGeneration.current === run) recordDirectPresentation() } : undefined} />{failedReason && <div role="alert" className="mt-4 space-y-3"><p>{failedReason}</p><div className="question-actions"><Button type="button" variant="outline" disabled={busy || locked} onClick={onCheck}>Check current state</Button>{checkpointOutcome !== 'uncertain' && !protectedActivity && !technicalFailureReason && <Button type="button" disabled={busy || locked} onClick={restart}>Restart activity</Button>}{checkpointOutcome !== 'uncertain' && technicalFailureReason && ['rejected', 'not_sent'].includes(currentTechnicalOutcome ?? '') && <Button type="button" disabled={busy || locked} onClick={() => submitBatchTechnical(technicalFailureReason)}>Retry continuation</Button>}</div></div>}</>
}

export const ChcQuestion = (props: Props) => {
  const recoveryBinding = `${props.assessmentId ?? ''}:${props.question.attemptId}:${props.question.currentStep}:${props.stateRevision ?? 0}`
  const recoveryAttempt = useRef('')
  const [recoveryOutcome, setRecoveryOutcome] = useState<OperationOutcome | 'sending' | null>(null)
  useEffect(() => { recoveryAttempt.current = ''; setRecoveryOutcome(null) }, [recoveryBinding])
  useEffect(() => {
    if (!props.localRecoveryRequired || props.question.recoveryRequired || props.busy || props.locked || !props.question.allowedOperations.includes('interrupt') || recoveryAttempt.current === recoveryBinding) return
    recoveryAttempt.current = recoveryBinding
    setRecoveryOutcome('sending')
    void props.onSubmit({ operation: 'interrupt', reason: 'interrupted_activity' }).then(setRecoveryOutcome, () => setRecoveryOutcome('uncertain'))
  }, [props.localRecoveryRequired, props.question.recoveryRequired, props.busy, props.locked, props.question.allowedOperations, props.onSubmit, recoveryBinding])
  if (props.question.recoveryRequired || props.localRecoveryRequired) return <div className="mt-5 space-y-3" role="alert"><p>{recoveryOutcome === 'rejected' || recoveryOutcome === 'not_sent' ? 'The interrupted activity could not continue automatically. Check current state or retry.' : 'This activity was interrupted and cannot resume from its protected step.'}</p>{props.localRecoveryRequired && recoveryOutcome !== 'accepted' && recoveryOutcome !== 'reconciled' && recoveryOutcome !== 'uncertain' && props.question.allowedOperations.includes('interrupt') && <Button type="button" disabled={props.busy || props.locked || recoveryOutcome === 'sending'} onClick={() => { setRecoveryOutcome('sending'); void props.onSubmit({ operation: 'interrupt', reason: 'interrupted_activity' }).then(setRecoveryOutcome, () => setRecoveryOutcome('uncertain')) }}>Retry continuation</Button>}{props.question.recoveryRequired && props.question.allowedOperations.includes('interrupt') && <Button type="button" disabled={props.busy || props.locked} onClick={() => void props.onSubmit({ operation: 'interrupt', reason: props.question.recoveryReason ?? 'interrupted_activity' })}>End interrupted activity</Button>}<Button type="button" variant="outline" disabled={props.busy || props.locked} onClick={props.onCheck}>Check current state</Button></div>
  if (props.question.interaction.kind === 'performance' && props.question.interaction.activity) {
    if (props.question.interaction.activity.steps.some((item) => item.event === 'playback' && item.showTextAvailable)) return <ChcNativeStep key={props.question.attemptId} {...props} />
    return <BatchExecutor key={`${props.question.attemptId}:${props.question.interaction.activity.boundaryStep}`} {...props} activity={props.question.interaction.activity} />
  }
  return isSimpleStatic(props.question, props.step) ? <ChcStaticQuestion key={props.question.attemptId} {...props} /> : <ChcNativeStep key={props.question.attemptId} {...props} />
}
