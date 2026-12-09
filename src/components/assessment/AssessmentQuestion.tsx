import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { AssessmentMedia, type AssessmentMediaAvailability, type MediaReadiness } from '@/components/assessment/AssessmentMedia'
import { AssessmentStatus } from '@/components/assessment/AssessmentStatus'
import { ChoiceQuestion } from '@/components/assessment/ChoiceQuestion'
import { ChcQuestion } from '@/components/assessment/chc/ChcQuestion'
import { PisaQuestion } from '@/components/assessment/pisa/PisaQuestion'
import { Button } from '@/components/ui/button'
import { Info } from 'lucide-react'
import { acquirePreparedMedia, assessmentMediaIdentity, choiceMedia, essentialChoiceMedia, essentialChoiceStimulus, resolveChoicePresentation, invalidatePreparedMedia, preloadMedia, preparedMediaSource, releasePreparedMedia } from '@/lib/assessment-media'
import type { AssessmentMediaFailureInfo, AssessmentOperationBinding, OperationOutcome } from '@/hooks/useAssessmentSession'
import type { AssessmentOperationIntent, AssessmentQuestionDto } from '@/types/assessment'

interface Props { assessmentId: string; stateRevision: number; question: AssessmentQuestionDto; busy: boolean; locked: boolean; localRecoveryRequired: boolean; onMarkActivityStarted: () => boolean; onSubmit: (id: string) => Promise<OperationOutcome>; onOperation: (intent: AssessmentOperationIntent, issued?: AssessmentOperationBinding) => Promise<OperationOutcome>; onRetrySaved: () => Promise<void>; onPrepared?: (binding: AssessmentOperationBinding) => void; onPreparationBlocked?: (binding: AssessmentOperationBinding) => void; presentationVisible?: boolean; presentationMode?: 'authoritative' | 'retained'; onCheck: () => Promise<boolean> }
const same = (a?: string, b?: string) => !!a && !!b && a.replace(/\s+/g, ' ').trim().toLowerCase() === b.replace(/\s+/g, ' ').trim().toLowerCase()
export const AssessmentQuestion = ({ assessmentId, stateRevision, question, busy, locked, localRecoveryRequired, onMarkActivityStarted, onSubmit, onOperation, onRetrySaved, onPrepared, onPreparationBlocked, presentationVisible = true, presentationMode = 'authoritative', onCheck }: Props) => {
  const heading = useRef<HTMLHeadingElement>(null)
  const recoveryAttempt = useRef('')
  const [recoveryOutcome, setRecoveryOutcome] = useState<OperationOutcome | 'sending' | null>(null)
  const [mediaFailureState, setMediaFailureState] = useState<{ binding: string; failure: AssessmentMediaFailureInfo; outcome: OperationOutcome | 'pending' | 'sending' } | null>(null)
  const recoveryKey = `${assessmentId}:${question.attemptId}:${question.currentStep}:${stateRevision}`
  const recoveryReason = question.recoveryReason
  const serverRecovery = question.recoveryRequired && !!recoveryReason && question.allowedOperations.includes('interrupt')
  useEffect(() => {
    recoveryAttempt.current = ''
    setRecoveryOutcome(null)
    setMediaFailureState(null)
  }, [recoveryKey])
  useEffect(() => {
    if (presentationMode === 'retained' || !serverRecovery || busy || locked || recoveryAttempt.current === recoveryKey || !recoveryReason) return
    recoveryAttempt.current = recoveryKey
    setRecoveryOutcome('sending')
    void onOperation({ operation: 'interrupt', reason: recoveryReason }, { assessmentId, attemptId: question.attemptId, step: question.currentStep, stateRevision }).then(setRecoveryOutcome, () => setRecoveryOutcome('uncertain'))
  }, [assessmentId, busy, locked, onOperation, presentationMode, question.attemptId, question.currentStep, recoveryReason, recoveryKey, serverRecovery, stateRevision])
  const interaction = question.interaction
  const resolvedChoicePresentation = resolveChoicePresentation(question)
  const group = resolvedChoicePresentation.group
  const stimulus = useMemo(() => group ? choiceMedia(question.presentation, group).stimulus : [], [question, group])
  const comparison = interaction.kind === 'choice' && interaction.responseFamily === 'picture_comparison'
  const pictures = useMemo(() => comparison ? ['picture_a', 'picture_b'].map((id) => stimulus.filter((item) => item.mediaId.toLowerCase() === id && (item.mediaType === 'image' || item.mediaType === 'svg'))) : [], [comparison, stimulus])
  const missingComparison = comparison && (pictures.some((items) => items.length !== 1) || stimulus.length !== 2)
  const displayStimulus = useMemo(() => comparison ? pictures.flatMap((items) => items.length === 1 ? items : []) : stimulus, [comparison, stimulus, pictures])
  const meaningfulPrompt = !!question.questionText?.trim() || !!question.presentation.title?.trim()
  const requiredStimulus = displayStimulus.filter((item) => essentialChoiceStimulus(question, item))
  const labels = group?.choices.map((choice) => (choice.text?.trim() || choice.value?.trim() || '').toLowerCase()) ?? []
  const reactionLabels = new Set(['strongly dislike', 'strongly disagree', 'dislike', 'disagree', 'not sure', 'neither agree nor disagree', 'neutral', 'like', 'agree', 'strongly like', 'strongly agree'])
  const localReactions = labels.length === 5 && (question.model === 'riasec' && question.presentation.layout === 'option_list' || interaction.kind === 'choice' && interaction.responseFamily === 'agreement') && labels.every((label) => reactionLabels.has(label)) && resolvedChoicePresentation.options.every(({ media }) => media.length === 0)
  const issuedMedia = interaction.kind === 'choice' && group ? [...displayStimulus, ...(localReactions ? [] : resolvedChoicePresentation.options.flatMap(({ media }) => media))] : []
  const mediaKey = issuedMedia.map(assessmentMediaIdentity).join('|')
  const questionMedia = useMemo(() => interaction.kind === 'choice' ? essentialChoiceMedia(question) : [], [question, interaction.kind])
  const mediaBinding = `${assessmentId}:${question.attemptId}:${question.currentStep}:${stateRevision}:${mediaKey}`
  const [prepared, setPrepared] = useState<{ key: string; attempt: number; state: MediaReadiness; failed?: typeof questionMedia[number] } | null>(null)
  const [prepareAttempt, setPrepareAttempt] = useState(0)
  const preparationAttemptRef = useRef(prepareAttempt)
  useLayoutEffect(() => { preparationAttemptRef.current = prepareAttempt }, [prepareAttempt])
  const [pictureRatios, setPictureRatios] = useState<Record<string, number>>({})
  useEffect(() => {
    if (interaction.kind !== 'choice') return
    const assets = [...new Map(questionMedia.map((item) => [`${item.mediaType}:${item.url}`, item])).values()]
    acquirePreparedMedia(assets)
    return () => releasePreparedMedia(assets)
  }, [assessmentId, interaction.kind, questionMedia])
  useEffect(() => {
    if (interaction.kind !== 'choice' || presentationMode === 'retained') return
    let active = true
    const cancelers = new Set<() => void>()
    const assets = [...new Map(questionMedia.map((item) => [`${item.mediaType}:${item.url}`, item])).values()]
    if (assets.some((item) => !preparedMediaSource(item))) void Promise.all(assets.map((item) => preloadMedia(item, cancelers, () => active))).then((ready) => { if (active) setPrepared({ key: mediaBinding, attempt: prepareAttempt, state: ready.every(Boolean) ? 'ready' : 'failed', failed: assets[ready.findIndex((value) => !value)] }) })
    return () => { active = false; for (const cancel of cancelers) cancel() }
  }, [interaction.kind, mediaBinding, prepareAttempt, presentationMode, questionMedia])
  const immediatelyReady = questionMedia.every((item) => !!preparedMediaSource(item))
  const preparationState = immediatelyReady ? 'ready' : prepared?.key === mediaBinding && prepared.attempt === prepareAttempt ? prepared.state : 'loading'
  useEffect(() => {
    if (presentationMode === 'retained' || interaction.kind !== 'choice' || preparationState !== 'failed' || question.recoveryRequired || busy || locked || !question.allowedOperations.includes('submit')) return
    if (prepareAttempt === 0) { setPrepared(null); setPrepareAttempt(1); return }
    if (!prepared?.failed) return
    const failure: AssessmentMediaFailureInfo = { attemptId: question.attemptId, step: question.currentStep, stateRevision, mediaId: prepared.failed.mediaId, resourceUrl: prepared.failed.url, resourceIdentity: assessmentMediaIdentity(prepared.failed), preparationAttempt: prepareAttempt, terminal: true }
    setMediaFailureState((old) => old?.binding === mediaBinding ? old : { binding: mediaBinding, failure, outcome: 'pending' })
  }, [busy, interaction.kind, locked, mediaBinding, onOperation, prepareAttempt, preparationState, prepared, presentationMode, question.allowedOperations, question.attemptId, question.currentStep, question.recoveryRequired, stateRevision])
  const missingStimulus = missingComparison || interaction.kind === 'choice' && requiredStimulus.length === 0 && !meaningfulPrompt && stimulus.length === 0
  const [readiness, setReadiness] = useState<{ binding: string; attempt: number; resources: Record<string, MediaReadiness> }>({ binding: mediaBinding, attempt: 0, resources: {} })
  useEffect(() => { setPrepareAttempt(0); setPrepared(null); setReadiness({ binding: mediaBinding, attempt: 0, resources: {} }); setMediaFailureState(null) }, [mediaBinding])
  const currentReadiness = readiness.binding === mediaBinding && readiness.attempt === prepareAttempt ? readiness.resources : {}
  const focusedAttempt = useRef<string | null>(null)
  useEffect(() => {
    if (interaction.kind === 'choice' && presentationMode !== 'retained' && presentationVisible && preparationState === 'ready' && focusedAttempt.current !== question.attemptId) {
      focusedAttempt.current = question.attemptId
      heading.current?.focus({ preventScroll: true })
    }
  }, [question.attemptId, interaction.kind, preparationState, presentationVisible, presentationMode])
  const validChoiceDomain = resolvedChoicePresentation.valid
  const availability = (availabilityInfo: AssessmentMediaAvailability) => {
    const { media: item, resourceIdentity: identity, issuedResourceUrl, readiness: next } = availabilityInfo
    if (interaction.kind !== 'choice' || presentationMode === 'retained' || preparationAttemptRef.current !== prepareAttempt || !questionMedia.some((required) => assessmentMediaIdentity(required) === identity)) return
    setReadiness((old) => {
      const resources = old.binding === mediaBinding && old.attempt === prepareAttempt ? old.resources : {}
      if (resources[identity] === next) return old
      return { binding: mediaBinding, attempt: prepareAttempt, resources: { ...resources, [identity]: next } }
    })
    if (next !== 'failed' || question.recoveryRequired || !question.allowedOperations.includes('submit')) return
    if (prepareAttempt === 0) {
      invalidatePreparedMedia(item)
      setReadiness((old) => ({ binding: mediaBinding, attempt: 1, resources: Object.fromEntries(Object.entries(old.binding === mediaBinding ? old.resources : {}).filter(([resource]) => resource !== identity)) }))
      setPrepared(null)
      setPrepareAttempt(1)
      return
    }
    const failure: AssessmentMediaFailureInfo = { attemptId: question.attemptId, step: question.currentStep, stateRevision, mediaId: item.mediaId, resourceUrl: issuedResourceUrl, resourceIdentity: identity, preparationAttempt: prepareAttempt, terminal: true }
    setMediaFailureState((old) => old?.binding === mediaBinding ? old : { binding: mediaBinding, failure, outcome: 'pending' })
  }
  const allRequiredReady = questionMedia.every((item) => currentReadiness[assessmentMediaIdentity(item)] === 'ready')
  const requiredFailedMedia = questionMedia.find((item) => currentReadiness[assessmentMediaIdentity(item)] === 'failed')
  useEffect(() => { if (validChoiceDomain && presentationMode !== 'retained' && !missingStimulus && preparationState === 'ready' && allRequiredReady && !requiredFailedMedia && !question.recoveryRequired) onPrepared?.({ assessmentId, attemptId: question.attemptId, step: question.currentStep, stateRevision }) }, [allRequiredReady, assessmentId, missingStimulus, onPrepared, preparationState, presentationMode, question.attemptId, question.currentStep, question.recoveryRequired, requiredFailedMedia, stateRevision, validChoiceDomain])
  useEffect(() => {
    const terminalPreloadFailure = preparationState === 'failed' && prepareAttempt > 0
    const terminalRenderedFailure = prepareAttempt > 0 && !!requiredFailedMedia && questionMedia.some((item) => currentReadiness[assessmentMediaIdentity(item)] === 'failed')
    const currentTerminalFailure = mediaFailureState?.binding === mediaBinding && mediaFailureState.failure.terminal
    if (presentationMode !== 'retained' && interaction.kind === 'choice' && (!validChoiceDomain || missingStimulus || terminalPreloadFailure || terminalRenderedFailure || currentTerminalFailure)) onPreparationBlocked?.({ assessmentId, attemptId: question.attemptId, step: question.currentStep, stateRevision })
  }, [assessmentId, currentReadiness, interaction.kind, mediaBinding, mediaFailureState, missingStimulus, onPreparationBlocked, prepareAttempt, preparationState, presentationMode, question.attemptId, question.currentStep, questionMedia, stateRevision, validChoiceDomain])
  useEffect(() => {
    if (!mediaFailureState || mediaFailureState.binding !== mediaBinding || mediaFailureState.outcome !== 'pending' || busy || locked || question.recoveryRequired || !question.allowedOperations.includes('submit')) return
    setMediaFailureState((old) => old?.binding === mediaBinding ? { ...old, outcome: 'sending' } : old)
    void onOperation({ operation: 'interrupt', reason: 'MEDIA_LOAD_FAILED' }, { assessmentId, attemptId: question.attemptId, step: question.currentStep, stateRevision, mediaFailure: mediaFailureState.failure }).then((outcome) => setMediaFailureState((old) => old?.binding === mediaBinding ? { ...old, outcome } : old), () => setMediaFailureState((old) => old?.binding === mediaBinding ? { ...old, outcome: 'uncertain' } : old))
  }, [assessmentId, busy, locked, mediaBinding, mediaFailureState, onOperation, question.allowedOperations, question.attemptId, question.currentStep, question.recoveryRequired, stateRevision])
  const retryMediaInterruption = () => {
    if (busy || locked || !mediaFailureState || mediaFailureState.binding !== mediaBinding || mediaFailureState.outcome === 'sending' || mediaFailureState.outcome === 'uncertain') return
    setMediaFailureState({ ...mediaFailureState, outcome: 'pending' })
  }
  const stimulusBlocked = missingStimulus || !allRequiredReady
  if (serverRecovery) {
    return <div><AssessmentStatus title="This activity is unavailable" description={recoveryOutcome === 'rejected' ? 'The activity could not be continued. Check current state before retrying.' : recoveryOutcome === 'not_sent' ? 'The interruption was not sent. Check current state or retry when the request is clear.' : 'The issued activity cannot be displayed.'} onCheck={onCheck} busy={busy || recoveryOutcome === 'sending'} />{recoveryOutcome === 'uncertain' && <Button type="button" variant="outline" className="mt-2" disabled={busy || !locked} onClick={() => void onRetrySaved()}>Retry saved interruption</Button>}{(recoveryOutcome === 'rejected' || recoveryOutcome === 'not_sent') && <Button type="button" variant="outline" className="mt-2" disabled={busy || locked} onClick={() => { setRecoveryOutcome('sending'); void onOperation({ operation: 'interrupt', reason: recoveryReason ?? '' }, { assessmentId, attemptId: question.attemptId, step: question.currentStep, stateRevision }).then(setRecoveryOutcome, () => setRecoveryOutcome('uncertain')) }}>Retry interruption</Button>}</div>
  }
  if (interaction.kind === 'unavailable') return <AssessmentStatus title="This activity is unavailable" description="The issued activity cannot be displayed." onCheck={onCheck} busy={busy} />
  if (interaction.kind === 'performance') return <section className="performance min-w-0"><ChcQuestion assessmentId={assessmentId} stateRevision={stateRevision} question={question} step={interaction.protocol} busy={busy} locked={locked} localRecoveryRequired={localRecoveryRequired} onMarkActivityStarted={onMarkActivityStarted} onSubmit={onOperation} onCheck={onCheck} /></section>
  if (interaction.kind === 'choice' && !validChoiceDomain) return <AssessmentStatus title="This response format is unavailable" description="The issued choices could not be displayed. Check the current assessment state to continue." onCheck={onCheck} busy={busy} />
  if (interaction.kind === 'choice' && preparationState !== 'ready') return <section className="min-w-0" aria-busy={preparationState === 'loading'}><div className="question-head"><h2 ref={heading} tabIndex={-1} className="prompt-flow whitespace-pre-wrap outline-none">{question.questionText?.trim() || question.presentation.title?.trim() || 'Assessment question'}</h2></div>{preparationState === 'failed' ? <div role="alert"><p>Required question media could not be prepared after a retry.</p><Button type="button" variant="outline" className="mt-3" disabled={busy} onClick={() => void onCheck()}>Check current state</Button>{mediaFailureState?.binding === mediaBinding && mediaFailureState.outcome === 'uncertain' && <Button type="button" variant="outline" className="mt-3 ml-2" disabled={busy} onClick={() => void onRetrySaved()}>Retry saved interruption</Button>}{mediaFailureState?.binding === mediaBinding && ['rejected', 'not_sent'].includes(mediaFailureState.outcome) && <Button type="button" variant="outline" className="mt-3 ml-2" disabled={busy || locked} onClick={retryMediaInterruption}>Retry continuation</Button>}</div> : <p role="status" className="text-sm text-slate-600">Preparing question material…</p>}</section>
  const primary = question.questionText?.trim() || question.presentation.title?.trim() || 'Assessment question'
  const distinctHelper = question.helperText && ![primary, question.description, question.presentation.title, question.instructions].some((item) => same(question.helperText, item))
  const pisaConstraints = interaction.kind === 'constructed_activity' ? interaction.editor.constraints?.filter((item) => ![primary, question.description, question.presentation.title, question.instructions, question.helperText].some((shown) => same(item, shown))) ?? [] : []
  const scenario = interaction.kind === 'choice' && !same(question.description, primary) && !(question.model === 'riasec' && question.presentation.layout === 'option_list') ? question.description : undefined
  return <section className={`min-w-0 ${interaction.kind === 'choice' ? '' : 'rounded-xl border border-[#e2e8f0] bg-white p-4 sm:p-7'}`}>
    <div className="question-head">
      <h2 ref={heading} tabIndex={-1} className="prompt-flow whitespace-pre-wrap break-words outline-none [overflow-wrap:anywhere]">{scenario ? <><span className="scenario-copy">{scenario}</span>{' '}<span className="prompt-copy">{primary}</span></> : primary}</h2>
      {interaction.kind !== 'choice' && question.description && !same(question.description, primary) && <p className="context whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{question.description}</p>}
      {distinctHelper && <div className="help-line"><Info className="ico" aria-hidden="true" /><p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{question.helperText}</p></div>}
      {question.instructions && ![primary, question.description, question.presentation.title].some((item) => same(question.instructions, item)) && <p className="instructions whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{question.instructions}</p>}
      {question.presentation.title && ![primary, question.description, question.instructions].some((item) => same(question.presentation.title, item)) && <p className="instructions whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{question.presentation.title}</p>}
      {group?.prompt && ![primary, question.description, question.instructions, question.presentation.title, question.helperText].some((item) => same(group.prompt, item)) && <p className="instructions whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{group.prompt}</p>}
    </div>
    {interaction.kind === 'choice' && displayStimulus.length > 0 && <div className={comparison ? 'comparison mb-6 grid grid-cols-2 items-start gap-2 sm:gap-5' : 'question-media mb-6 grid min-w-0 justify-items-center gap-3'}>{displayStimulus.map((item, index) => { const ratioKey = `${mediaBinding}:${assessmentMediaIdentity(item)}`; const ratio = pictureRatios[ratioKey] ?? 1.333; const ratioStyle: CSSProperties & { '--picture-ratio': string } = { '--picture-ratio': String(ratio) }; return <figure key={`${assessmentMediaIdentity(item)}:${prepareAttempt}`} style={ratioStyle} className={comparison ? 'flex min-w-0 flex-col overflow-hidden rounded-xl border border-[#e2e8f0] bg-white' : 'media-pane min-w-0 w-full max-w-[850px]'}><AssessmentMedia media={item} variant={comparison ? 'comparison' : 'activity'} alt={comparison ? `Picture ${index === 0 ? 'A' : 'B'}` : 'Question illustration'} onAvailability={() => undefined} onResourceAvailability={availability} onIntrinsicSize={(media, identity, width, height) => { if (width > 0 && height > 0 && assessmentMediaIdentity(media) === identity) setPictureRatios((old) => old[ratioKey] === width / height ? old : { ...old, [ratioKey]: width / height }) }} retryable={false} retryDisabled={busy || locked} />{comparison && <figcaption className="border-t border-[#e2e8f0] p-2 text-center text-xs font-semibold text-[#334155] sm:text-sm">Picture {index === 0 ? 'A' : 'B'}</figcaption>}</figure> })}</div>}
    {interaction.kind === 'choice' && missingStimulus && <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-destructive"><span>This question is missing a required picture. Check the current state before continuing.</span><Button type="button" variant="outline" disabled={busy} onClick={onCheck}>Check current state</Button></div>}
    {interaction.kind === 'choice' && !missingStimulus && requiredFailedMedia && <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-destructive"><span>This required picture could not be loaded.</span>{mediaFailureState?.binding === mediaBinding && mediaFailureState.outcome === 'uncertain' && <Button type="button" variant="outline" disabled={busy} onClick={() => void onRetrySaved()}>Retry saved interruption</Button>}{mediaFailureState?.binding === mediaBinding && ['rejected', 'not_sent'].includes(mediaFailureState.outcome) && <Button type="button" variant="outline" disabled={busy || locked} onClick={retryMediaInterruption}>Retry continuation</Button>}</div>}
    {pisaConstraints.length > 0 && <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-slate-700">{pisaConstraints.map((item, index) => <li key={index}>{item}</li>)}</ul>}<div className={interaction.kind === 'choice' ? undefined : 'mt-5'}>{interaction.kind === 'choice' ? <ChoiceQuestion key={`${assessmentId}:${question.attemptId}:${question.currentStep}:${stateRevision}:${prepareAttempt}`} question={question} stateRevision={stateRevision} interaction={interaction} resolved={resolvedChoicePresentation} busy={busy} locked={locked || presentationMode === 'retained'} presentationVisible={presentationVisible} stimulusBlocked={stimulusBlocked} mediaPreparationAttempt={prepareAttempt} onSubmit={onSubmit} onRequiredMediaAvailability={(info, attempt) => { if (attempt === preparationAttemptRef.current) availability(info) }} onCheck={onCheck} preceding={[primary, question.description, question.presentation.title, question.instructions, question.helperText, group?.prompt]} /> : interaction.kind === 'constructed_activity' ? <PisaQuestion question={question} interaction={interaction} busy={busy} locked={locked} onOperation={onOperation} onCheck={onCheck} /> : <AssessmentStatus title="This activity is not available" description="The issued response format is unavailable." onCheck={onCheck} busy={busy} />}</div>
  </section>
}
