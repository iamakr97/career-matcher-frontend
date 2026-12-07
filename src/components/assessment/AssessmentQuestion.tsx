import { useEffect, useMemo, useRef, useState } from 'react'
import { AssessmentMedia, type MediaReadiness } from '@/components/assessment/AssessmentMedia'
import { AssessmentStatus } from '@/components/assessment/AssessmentStatus'
import { ChoiceQuestion } from '@/components/assessment/ChoiceQuestion'
import { ChcQuestion } from '@/components/assessment/chc/ChcQuestion'
import { PisaQuestion } from '@/components/assessment/pisa/PisaQuestion'
import { Button } from '@/components/ui/button'
import { Info } from 'lucide-react'
import { acquirePreparedMedia, choiceMedia, essentialChoiceOption, essentialChoiceStimulus, preloadMedia, preparedMediaSource, releasePreparedMedia } from '@/lib/assessment-media'
import type { AssessmentOperationBinding, OperationOutcome } from '@/hooks/useAssessmentSession'
import type { AssessmentOperationIntent, AssessmentQuestionDto } from '@/types/assessment'

interface Props { assessmentId: string; stateRevision: number; question: AssessmentQuestionDto; busy: boolean; locked: boolean; localRecoveryRequired: boolean; onMarkActivityStarted: () => boolean; onSubmit: (id: string) => Promise<OperationOutcome>; onOperation: (intent: AssessmentOperationIntent, issued?: AssessmentOperationBinding) => Promise<OperationOutcome>; onCheck: () => Promise<boolean> }
const same = (a?: string, b?: string) => !!a && !!b && a.replace(/\s+/g, ' ').trim().toLowerCase() === b.replace(/\s+/g, ' ').trim().toLowerCase()
export const AssessmentQuestion = ({ assessmentId, stateRevision, question, busy, locked, localRecoveryRequired, onMarkActivityStarted, onSubmit, onOperation, onCheck }: Props) => {
  const heading = useRef<HTMLHeadingElement>(null)
  const recoveryAttempt = useRef('')
  const mediaRecoveryAttempt = useRef('')
  const mediaRetryBinding = useRef('')
  const recoveryKey = `${assessmentId}:${question.attemptId}:${question.currentStep}:${stateRevision}`
  const recoveryReason = question.recoveryReason
  const serverRecovery = question.recoveryRequired && !!recoveryReason && question.allowedOperations.includes('interrupt')
  useEffect(() => {
    if (!serverRecovery || busy || locked || recoveryAttempt.current === recoveryKey) return
    recoveryAttempt.current = recoveryKey
    if (!recoveryReason) return
    void onOperation({ operation: 'interrupt', reason: recoveryReason }, { assessmentId, attemptId: question.attemptId, step: question.currentStep, stateRevision }).then((outcome) => {
      if (outcome === 'not_sent' && recoveryAttempt.current === recoveryKey) recoveryAttempt.current = ''
    })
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
  const mediaKey = issuedMedia.map((item) => `${item.mediaId}:${item.mediaType}:${item.url}:${item.fallback?.url ?? ''}`).join('|')
  const questionMedia = useMemo(() => interaction.kind === 'choice' && group ? issuedMedia.filter((item) => essentialChoiceStimulus(question, item) || choiceMedia(question.presentation, group).options.some(({ choice, media }) => media.includes(item) && essentialChoiceOption(choice, item))) : [], [mediaKey])
  const [prepared, setPrepared] = useState<{ key: string; state: MediaReadiness } | null>(null)
  const [prepareAttempt, setPrepareAttempt] = useState(0)
  useEffect(() => {
    if (interaction.kind !== 'choice') return
    let active = true
    const cancelers = new Set<() => void>()
    const assets = [...new Map(questionMedia.map((item) => [`${item.mediaType}:${item.url}`, item])).values()]
    acquirePreparedMedia(assets)
    if (assets.some((item) => !preparedMediaSource(item))) void Promise.all(assets.map((item) => preloadMedia(item, cancelers))).then((ready) => { if (active) setPrepared({ key: mediaKey, state: ready.every(Boolean) ? 'ready' : 'failed' }) })
    return () => { active = false; for (const cancel of cancelers) cancel(); releasePreparedMedia(assets) }
  }, [interaction.kind, mediaKey, prepareAttempt, questionMedia])
  const immediatelyReady = questionMedia.every((item) => !!preparedMediaSource(item))
  const preparationState = immediatelyReady ? 'ready' : prepared?.key === mediaKey ? prepared.state : 'loading'
  const mediaFailureKey = `${assessmentId}:${question.attemptId}:${question.currentStep}:${stateRevision}`
  useEffect(() => {
    if (interaction.kind !== 'choice' || preparationState !== 'failed' || question.recoveryRequired || busy || locked || !question.allowedOperations.includes('submit')) return
    if (mediaRetryBinding.current !== mediaFailureKey) { mediaRetryBinding.current = mediaFailureKey; setPrepareAttempt((attempt) => attempt + 1); return }
    if (mediaRecoveryAttempt.current === mediaFailureKey) return
    mediaRecoveryAttempt.current = mediaFailureKey
    void onOperation({ operation: 'interrupt', reason: 'MEDIA_LOAD_FAILED' }, { assessmentId, attemptId: question.attemptId, step: question.currentStep, stateRevision, technicalMediaFailure: true })
  }, [assessmentId, busy, interaction.kind, locked, mediaFailureKey, onOperation, preparationState, question.allowedOperations, question.attemptId, question.currentStep, question.recoveryRequired, stateRevision])
  const missingStimulus = missingComparison || interaction.kind === 'choice' && requiredStimulus.length === 0 && !meaningfulPrompt && stimulus.length === 0
  const [readiness, setReadiness] = useState<Record<string, MediaReadiness>>(() => Object.fromEntries(stimulus.map((item) => [item.mediaId, 'loading' as const])))
  const focusedAttempt = useRef<string | null>(null)
  useEffect(() => {
    if (interaction.kind === 'choice' && preparationState === 'ready' && focusedAttempt.current !== question.attemptId) {
      focusedAttempt.current = question.attemptId
      heading.current?.focus({ preventScroll: true })
    }
  }, [question.attemptId, interaction.kind, preparationState])
  const availability = (id: string, _ready: boolean, next: MediaReadiness) => setReadiness((old) => old[id] === next ? old : { ...old, [id]: next })
  const allRequiredReady = requiredStimulus.every((item) => readiness[item.mediaId] !== 'failed' && (!!preparedMediaSource(item) || readiness[item.mediaId] === 'ready'))
  const requiredFailed = requiredStimulus.some((item) => readiness[item.mediaId] === 'failed')
  const stimulusBlocked = missingStimulus || !allRequiredReady
  if (serverRecovery) {
    return <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 sm:p-7" role="status"><p className="text-sm text-slate-700">This activity is unavailable. Moving to the next activity…</p></section>
  }
  if (interaction.kind === 'unavailable') return <AssessmentStatus title="This activity is unavailable" description="The issued activity cannot be displayed." onCheck={onCheck} busy={busy} />
  if (interaction.kind === 'performance') return <section className="performance min-w-0"><ChcQuestion assessmentId={assessmentId} stateRevision={stateRevision} question={question} step={interaction.protocol} busy={busy} locked={locked} localRecoveryRequired={localRecoveryRequired} onMarkActivityStarted={onMarkActivityStarted} onSubmit={onOperation} onCheck={onCheck} /></section>
  if (interaction.kind === 'choice' && preparationState !== 'ready') return <section className="min-w-0" aria-busy={preparationState === 'loading'}><div className="question-head"><h2 ref={heading} tabIndex={-1} className="prompt-flow whitespace-pre-wrap outline-none">{question.questionText?.trim() || question.presentation.title?.trim() || 'Assessment question'}</h2></div>{preparationState === 'failed' ? <div role="alert"><p>Required question media could not be prepared.</p><Button type="button" variant="outline" className="mt-3" onClick={() => setPrepareAttempt((value) => value + 1)}>Retry media</Button></div> : <p role="status" className="text-sm text-slate-600">Preparing question material…</p>}</section>
  const primary = question.questionText?.trim() || question.presentation.title?.trim() || 'Assessment question'
  const distinctHelper = question.helperText && ![primary, question.description, question.presentation.title, question.instructions].some((item) => same(question.helperText, item))
  const pisaConstraints = interaction.kind === 'constructed_activity' ? interaction.editor.constraints?.filter((item) => ![primary, question.description, question.presentation.title, question.instructions, question.helperText].some((shown) => same(item, shown))) ?? [] : []
  const scenario = interaction.kind === 'choice' && !same(question.description, primary) && !(question.model === 'riasec' && question.presentation.layout === 'option_list') ? question.description : undefined
  return <section className={`min-w-0 ${interaction.kind === 'choice' ? 'question-enter animate-in fade-in slide-in-from-bottom-1 duration-200 motion-reduce:animate-none' : 'rounded-xl border border-[#e2e8f0] bg-white p-4 sm:p-7'}`}>
    <div className="question-head mb-6 grid gap-2.5">
      <h2 ref={heading} tabIndex={-1} className="prompt-flow whitespace-pre-wrap break-words outline-none [overflow-wrap:anywhere]">{scenario ? <><span className="scenario-copy">{scenario}</span>{' '}<span className="prompt-copy">{primary}</span></> : primary}</h2>
      {interaction.kind !== 'choice' && question.description && !same(question.description, primary) && <p className="context whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{question.description}</p>}
      {distinctHelper && <div className="help-line"><Info className="ico" aria-hidden="true" /><p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{question.helperText}</p></div>}
      {question.instructions && ![primary, question.description, question.presentation.title].some((item) => same(question.instructions, item)) && <p className="instructions whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{question.instructions}</p>}
      {question.presentation.title && ![primary, question.description, question.instructions].some((item) => same(question.presentation.title, item)) && <p className="instructions whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{question.presentation.title}</p>}
      {group?.prompt && ![primary, question.description, question.instructions, question.presentation.title, question.helperText].some((item) => same(group.prompt, item)) && <p className="instructions whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{group.prompt}</p>}
    </div>
    {interaction.kind === 'choice' && displayStimulus.length > 0 && <div className={comparison ? 'comparison mb-6 grid grid-cols-2 items-start gap-2 sm:gap-5' : 'question-media mb-6 grid min-w-0 justify-items-center gap-3'}>{displayStimulus.map((item, index) => <figure key={`${item.mediaId}:${item.url}`} className={comparison ? 'flex min-w-0 flex-col overflow-hidden rounded-xl border border-[#e2e8f0] bg-white' : 'media-pane min-w-0 w-full max-w-[850px]'}><AssessmentMedia media={item} variant={comparison ? 'comparison' : 'activity'} alt={comparison ? `Picture ${index === 0 ? 'A' : 'B'}` : 'Question illustration'} onAvailability={availability} retryDisabled={busy || locked} />{comparison && <figcaption className="border-t border-[#e2e8f0] p-2 text-center text-xs font-semibold text-[#334155] sm:text-sm">Picture {index === 0 ? 'A' : 'B'}</figcaption>}</figure>)}</div>}
    {interaction.kind === 'choice' && missingStimulus && <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-destructive"><span>This question is missing a required picture. Check the current state before continuing.</span><Button type="button" variant="outline" disabled={busy} onClick={onCheck}>Check current state</Button></div>}
    {interaction.kind === 'choice' && !missingStimulus && requiredFailed && <p role="alert" className="mt-3 text-sm text-destructive">This picture could not be loaded yet. Retry the media before answering.</p>}
    {pisaConstraints.length > 0 && <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-slate-700">{pisaConstraints.map((item, index) => <li key={index}>{item}</li>)}</ul>}<div className={interaction.kind === 'choice' ? undefined : 'mt-5'}>{interaction.kind === 'choice' ? <ChoiceQuestion question={question} interaction={interaction} busy={busy} locked={locked} stimulusBlocked={stimulusBlocked} onSubmit={onSubmit} onCheck={onCheck} preceding={[primary, question.description, question.presentation.title, question.instructions, question.helperText, group?.prompt]} /> : interaction.kind === 'constructed_activity' ? <PisaQuestion question={question} interaction={interaction} busy={busy} locked={locked} onOperation={onOperation} onCheck={onCheck} /> : <AssessmentStatus title="This activity is not available" description="The issued response format is unavailable." onCheck={onCheck} busy={busy} />}</div>
  </section>
}
