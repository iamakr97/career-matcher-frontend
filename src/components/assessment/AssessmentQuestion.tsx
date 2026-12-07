import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { AssessmentMedia, type MediaReadiness } from '@/components/assessment/AssessmentMedia'
import { AssessmentStatus } from '@/components/assessment/AssessmentStatus'
import { ChoiceQuestion } from '@/components/assessment/ChoiceQuestion'
import { ChcQuestion } from '@/components/assessment/chc/ChcQuestion'
import { PisaQuestion } from '@/components/assessment/pisa/PisaQuestion'
import { Button } from '@/components/ui/button'
import { Info } from 'lucide-react'
import { acquirePreparedMedia, assessmentMediaIdentity, choiceMedia, essentialChoiceMedia, essentialChoiceStimulus, invalidatePreparedMedia, preloadMedia, preparedMediaSource, releasePreparedMedia } from '@/lib/assessment-media'
import type { AssessmentMediaFailureInfo, AssessmentOperationBinding, OperationOutcome } from '@/hooks/useAssessmentSession'
import type { AssessmentMediaDto, AssessmentOperationIntent, AssessmentQuestionDto } from '@/types/assessment'

interface Props { assessmentId: string; stateRevision: number; question: AssessmentQuestionDto; busy: boolean; locked: boolean; localRecoveryRequired: boolean; onMarkActivityStarted: () => boolean; onSubmit: (id: string) => Promise<OperationOutcome>; onOperation: (intent: AssessmentOperationIntent, issued?: AssessmentOperationBinding) => Promise<OperationOutcome>; onRetrySaved: () => Promise<void>; onPrepared?: (question: AssessmentQuestionDto) => void; presentationVisible?: boolean; onCheck: () => Promise<boolean> }
const same = (a?: string, b?: string) => !!a && !!b && a.replace(/\s+/g, ' ').trim().toLowerCase() === b.replace(/\s+/g, ' ').trim().toLowerCase()
export const AssessmentQuestion = ({ assessmentId, stateRevision, question, busy, locked, localRecoveryRequired, onMarkActivityStarted, onSubmit, onOperation, onRetrySaved, onPrepared, presentationVisible = true, onCheck }: Props) => {
  const heading = useRef<HTMLHeadingElement>(null)
  const recoveryAttempt = useRef('')
  const [recoveryOutcome, setRecoveryOutcome] = useState<OperationOutcome | 'sending' | null>(null)
  const mediaRecoveryAttempt = useRef('')
  const recoveryKey = `${assessmentId}:${question.attemptId}:${question.currentStep}:${stateRevision}`
  const recoveryReason = question.recoveryReason
  const serverRecovery = question.recoveryRequired && !!recoveryReason && question.allowedOperations.includes('interrupt')
  useEffect(() => {
    recoveryAttempt.current = ''
    setRecoveryOutcome(null)
  }, [recoveryKey])
  useEffect(() => {
    if (!serverRecovery || busy || locked || recoveryAttempt.current === recoveryKey || !recoveryReason) return
    recoveryAttempt.current = recoveryKey
    setRecoveryOutcome('sending')
    void onOperation({ operation: 'interrupt', reason: recoveryReason }, { assessmentId, attemptId: question.attemptId, step: question.currentStep, stateRevision }).then(setRecoveryOutcome, () => setRecoveryOutcome('uncertain'))
  }, [assessmentId, busy, locked, onOperation, question.attemptId, question.currentStep, recoveryReason, recoveryKey, serverRecovery, stateRevision])
  const interaction = question.interaction
  const group = interaction.kind === 'choice' ? question.presentation.options.find((item) => item.groupId === interaction.optionGroupId) : undefined
  const stimulus = useMemo(() => group ? choiceMedia(question.presentation, group).stimulus : [], [question, group])
  const comparison = interaction.kind === 'choice' && interaction.responseFamily === 'picture_comparison'
  const pictures = useMemo(() => comparison ? ['picture_a', 'picture_b'].map((id) => stimulus.filter((item) => item.mediaId.toLowerCase() === id && (item.mediaType === 'image' || item.mediaType === 'svg'))) : [], [comparison, stimulus])
  const missingComparison = comparison && (pictures.some((items) => items.length !== 1) || stimulus.length !== 2)
  const displayStimulus = useMemo(() => comparison ? pictures.flatMap((items) => items.length === 1 ? items : []) : stimulus, [comparison, stimulus, pictures])
  const meaningfulPrompt = !!question.questionText?.trim() || !!question.presentation.title?.trim()
  const requiredStimulus = displayStimulus.filter((item) => essentialChoiceStimulus(question, item))
  const labels = group?.choices.map((choice) => (choice.text?.trim() || choice.value?.trim() || '').toLowerCase()) ?? []
  const reactionLabels = new Set(['strongly dislike', 'strongly disagree', 'dislike', 'disagree', 'not sure', 'neither agree nor disagree', 'neutral', 'like', 'agree', 'strongly like', 'strongly agree'])
  const localReactions = labels.length === 5 && (question.model === 'riasec' && question.presentation.layout === 'option_list' || interaction.kind === 'choice' && interaction.responseFamily === 'agreement') && labels.every((label) => reactionLabels.has(label)) && !!group && choiceMedia(question.presentation, group).options.every(({ media }) => media.length === 0)
  const issuedMedia = interaction.kind === 'choice' && group ? [...displayStimulus, ...(localReactions ? [] : choiceMedia(question.presentation, group).options.flatMap(({ media }) => media))] : []
  const mediaKey = issuedMedia.map(assessmentMediaIdentity).join('|')
  const questionMedia = interaction.kind === 'choice' ? essentialChoiceMedia(question) : []
  const mediaBinding = `${assessmentId}:${question.attemptId}:${question.currentStep}:${stateRevision}:${mediaKey}`
  const [prepared, setPrepared] = useState<{ key: string; attempt: number; state: MediaReadiness; failed?: typeof questionMedia[number] } | null>(null)
  const [prepareAttempt, setPrepareAttempt] = useState(0)
  const [pictureRatios, setPictureRatios] = useState<Record<string, number>>({})
  useEffect(() => {
    if (interaction.kind !== 'choice') return
    let active = true
    const cancelers = new Set<() => void>()
    const assets = [...new Map(questionMedia.map((item) => [`${item.mediaType}:${item.url}`, item])).values()]
    acquirePreparedMedia(assets)
    if (assets.some((item) => !preparedMediaSource(item))) void Promise.all(assets.map((item) => preloadMedia(item, cancelers))).then((ready) => { if (active) setPrepared({ key: mediaBinding, attempt: prepareAttempt, state: ready.every(Boolean) ? 'ready' : 'failed', failed: assets[ready.findIndex((value) => !value)] }) })
    return () => { active = false; for (const cancel of cancelers) cancel(); releasePreparedMedia(assets) }
  }, [interaction.kind, mediaBinding, prepareAttempt, questionMedia])
  const immediatelyReady = questionMedia.every((item) => !!preparedMediaSource(item))
  const preparationState = immediatelyReady ? 'ready' : prepared?.key === mediaBinding && prepared.attempt === prepareAttempt ? prepared.state : 'loading'
  const mediaFailureKey = mediaBinding
  useEffect(() => {
    if (interaction.kind !== 'choice' || preparationState !== 'failed' || question.recoveryRequired || busy || locked || !question.allowedOperations.includes('submit')) return
    if (prepareAttempt === 0) { setPrepared(null); setPrepareAttempt(1); return }
    if (mediaRecoveryAttempt.current === mediaFailureKey || !prepared?.failed) return
    mediaRecoveryAttempt.current = mediaFailureKey
    const failure: AssessmentMediaFailureInfo = { attemptId: question.attemptId, step: question.currentStep, stateRevision, mediaId: prepared.failed.mediaId, resourceUrl: prepared.failed.url, resourceIdentity: assessmentMediaIdentity(prepared.failed), preparationAttempt: prepareAttempt, terminal: true }
    void onOperation({ operation: 'interrupt', reason: 'MEDIA_LOAD_FAILED' }, { assessmentId, attemptId: question.attemptId, step: question.currentStep, stateRevision, mediaFailure: failure })
  }, [assessmentId, busy, interaction.kind, locked, mediaFailureKey, onOperation, prepareAttempt, preparationState, prepared, question.allowedOperations, question.attemptId, question.currentStep, question.recoveryRequired, stateRevision])
  const missingStimulus = missingComparison || interaction.kind === 'choice' && requiredStimulus.length === 0 && !meaningfulPrompt && stimulus.length === 0
  const [readiness, setReadiness] = useState<Record<string, MediaReadiness>>(() => Object.fromEntries(stimulus.map((item) => [`${mediaBinding}:${assessmentMediaIdentity(item)}`, 'loading' as const])))
  const focusedAttempt = useRef<string | null>(null)
  useEffect(() => {
    if (interaction.kind === 'choice' && presentationVisible && preparationState === 'ready' && focusedAttempt.current !== question.attemptId) {
      focusedAttempt.current = question.attemptId
      heading.current?.focus({ preventScroll: true })
    }
  }, [question.attemptId, interaction.kind, preparationState, presentationVisible])
  useEffect(() => { if (interaction.kind === 'choice' && preparationState === 'ready') onPrepared?.(question) }, [interaction.kind, onPrepared, preparationState, question])
  const availability = (item: AssessmentMediaDto, identity: string, sourceUrl: string, _attempt: number, next: MediaReadiness) => {
    if (interaction.kind !== 'choice' || !requiredStimulus.some((required) => assessmentMediaIdentity(required) === identity)) return
    const key = `${mediaBinding}:${identity}`
    setReadiness((old) => old[key] === next ? old : { ...old, [key]: next })
    if (next !== 'failed' || question.recoveryRequired || busy || locked || !question.allowedOperations.includes('submit')) return
    if (prepareAttempt === 0) {
      invalidatePreparedMedia(item)
      setReadiness((old) => ({ ...old, [key]: 'loading' }))
      setPrepared(null)
      setPrepareAttempt(1)
      return
    }
    if (mediaRecoveryAttempt.current === mediaFailureKey) return
    mediaRecoveryAttempt.current = mediaFailureKey
    const failure: AssessmentMediaFailureInfo = { attemptId: question.attemptId, step: question.currentStep, stateRevision, mediaId: item.mediaId, resourceUrl: sourceUrl, resourceIdentity: identity, preparationAttempt: prepareAttempt, terminal: true }
    void onOperation({ operation: 'interrupt', reason: 'MEDIA_LOAD_FAILED' }, { assessmentId, attemptId: question.attemptId, step: question.currentStep, stateRevision, mediaFailure: failure })
  }
  const allRequiredReady = requiredStimulus.every((item) => readiness[`${mediaBinding}:${assessmentMediaIdentity(item)}`] !== 'failed' && (!!preparedMediaSource(item) || readiness[`${mediaBinding}:${assessmentMediaIdentity(item)}`] === 'ready'))
  const requiredFailedMedia = requiredStimulus.find((item) => readiness[`${mediaBinding}:${assessmentMediaIdentity(item)}`] === 'failed')
  const stimulusBlocked = missingStimulus || !allRequiredReady
  if (serverRecovery) {
    return <div><AssessmentStatus title="This activity is unavailable" description={recoveryOutcome === 'rejected' ? 'The activity could not be continued. Check current state before retrying.' : recoveryOutcome === 'not_sent' ? 'The interruption was not sent. Check current state or retry when the request is clear.' : 'The issued activity cannot be displayed.'} onCheck={onCheck} busy={busy || recoveryOutcome === 'sending'} />{recoveryOutcome === 'uncertain' && <Button type="button" variant="outline" className="mt-2" disabled={busy || !locked} onClick={() => void onRetrySaved()}>Retry saved interruption</Button>}{(recoveryOutcome === 'rejected' || recoveryOutcome === 'not_sent') && <Button type="button" variant="outline" className="mt-2" disabled={busy || locked} onClick={() => { setRecoveryOutcome('sending'); void onOperation({ operation: 'interrupt', reason: recoveryReason ?? '' }, { assessmentId, attemptId: question.attemptId, step: question.currentStep, stateRevision }).then(setRecoveryOutcome, () => setRecoveryOutcome('uncertain')) }}>Retry interruption</Button>}</div>
  }
  if (interaction.kind === 'unavailable') return <AssessmentStatus title="This activity is unavailable" description="The issued activity cannot be displayed." onCheck={onCheck} busy={busy} />
  if (interaction.kind === 'performance') return <section className="performance min-w-0"><ChcQuestion assessmentId={assessmentId} stateRevision={stateRevision} question={question} step={interaction.protocol} busy={busy} locked={locked} localRecoveryRequired={localRecoveryRequired} onMarkActivityStarted={onMarkActivityStarted} onSubmit={onOperation} onCheck={onCheck} /></section>
  if (interaction.kind === 'choice' && preparationState !== 'ready') return <section className="min-w-0" aria-busy={preparationState === 'loading'}><div className="question-head"><h2 ref={heading} tabIndex={-1} className="prompt-flow whitespace-pre-wrap outline-none">{question.questionText?.trim() || question.presentation.title?.trim() || 'Assessment question'}</h2></div>{preparationState === 'failed' ? <div role="alert"><p>Required question media could not be prepared after a retry.</p><Button type="button" variant="outline" className="mt-3" disabled={busy} onClick={() => void onCheck()}>Check current state</Button></div> : <p role="status" className="text-sm text-slate-600">Preparing question material…</p>}</section>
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
    {interaction.kind === 'choice' && !missingStimulus && requiredFailedMedia && <p role="alert" className="mt-3 text-sm text-destructive">This required picture could not be loaded. Check current state before answering.</p>}
    {pisaConstraints.length > 0 && <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-slate-700">{pisaConstraints.map((item, index) => <li key={index}>{item}</li>)}</ul>}<div className={interaction.kind === 'choice' ? undefined : 'mt-5'}>{interaction.kind === 'choice' ? <ChoiceQuestion key={`${assessmentId}:${question.attemptId}:${question.currentStep}:${stateRevision}`} question={question} stateRevision={stateRevision} interaction={interaction} busy={busy} locked={locked} stimulusBlocked={stimulusBlocked} mediaPreparationAttempt={prepareAttempt} onSubmit={onSubmit} onRequiredMediaFailure={(failure) => void onOperation({ operation: 'interrupt', reason: 'MEDIA_LOAD_FAILED' }, { assessmentId, attemptId: question.attemptId, step: question.currentStep, stateRevision, mediaFailure: failure })} onCheck={onCheck} preceding={[primary, question.description, question.presentation.title, question.instructions, question.helperText, group?.prompt]} /> : interaction.kind === 'constructed_activity' ? <PisaQuestion question={question} interaction={interaction} busy={busy} locked={locked} onOperation={onOperation} onCheck={onCheck} /> : <AssessmentStatus title="This activity is not available" description="The issued response format is unavailable." onCheck={onCheck} busy={busy} />}</div>
  </section>
}
