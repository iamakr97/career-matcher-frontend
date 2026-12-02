import { useEffect, useRef, useState } from 'react'
import { AssessmentMedia, type MediaReadiness } from '@/components/assessment/AssessmentMedia'
import { AssessmentStatus } from '@/components/assessment/AssessmentStatus'
import { ChoiceQuestion } from '@/components/assessment/ChoiceQuestion'
import { ChcQuestion } from '@/components/assessment/chc/ChcQuestion'
import { PisaQuestion } from '@/components/assessment/pisa/PisaQuestion'
import { Button } from '@/components/ui/button'
import { Info } from 'lucide-react'
import { choiceMedia } from '@/lib/assessment-media'
import type { OperationOutcome } from '@/hooks/useAssessmentSession'
import type { AssessmentOperationIntent, AssessmentQuestionDto } from '@/types/assessment'

interface Props { assessmentId: string; stateRevision: number; question: AssessmentQuestionDto; busy: boolean; locked: boolean; localRecoveryRequired: boolean; onMarkActivityStarted: () => boolean; onSubmit: (id: string) => Promise<OperationOutcome>; onOperation: (intent: AssessmentOperationIntent) => Promise<OperationOutcome>; onCheck: () => void }
const same = (a?: string, b?: string) => !!a && !!b && a.replace(/\s+/g, ' ').trim().toLowerCase() === b.replace(/\s+/g, ' ').trim().toLowerCase()
export const AssessmentQuestion = ({ assessmentId, stateRevision, question, busy, locked, localRecoveryRequired, onMarkActivityStarted, onSubmit, onOperation, onCheck }: Props) => {
  const heading = useRef<HTMLHeadingElement>(null)
  const interaction = question.interaction
  const group = interaction.kind === 'choice' ? question.presentation.options.find((item) => item.groupId === interaction.optionGroupId) : undefined
  const stimulus = group ? choiceMedia(question.presentation, group).stimulus : []
  const comparison = interaction.kind === 'choice' && interaction.responseFamily === 'picture_comparison'
  const pictures = comparison ? ['picture_a', 'picture_b'].map((id) => stimulus.filter((item) => item.mediaId.toLowerCase() === id && (item.mediaType === 'image' || item.mediaType === 'svg'))) : []
  const missingComparison = comparison && (pictures.some((items) => items.length !== 1) || stimulus.length !== 2)
  const displayStimulus = comparison ? pictures.flatMap((items) => items.length === 1 ? items : []) : stimulus
  const meaningfulPrompt = !!question.questionText?.trim() || !!question.presentation.title?.trim()
  const requiredStimulus = displayStimulus
  const missingStimulus = missingComparison || interaction.kind === 'choice' && !meaningfulPrompt && stimulus.length === 0
  const [readiness, setReadiness] = useState<Record<string, MediaReadiness>>(() => Object.fromEntries(stimulus.map((item) => [item.mediaId, 'loading' as const])))
  useEffect(() => { if (interaction.kind === 'choice') heading.current?.focus({ preventScroll: true }) }, [assessmentId, question.attemptId, interaction.kind])
  const availability = (id: string, _ready: boolean, next: MediaReadiness) => setReadiness((old) => old[id] === next ? old : { ...old, [id]: next })
  const allRequiredReady = requiredStimulus.every((item) => readiness[item.mediaId] === 'ready')
  const requiredFailed = requiredStimulus.some((item) => readiness[item.mediaId] === 'failed')
  const stimulusBlocked = missingStimulus || !allRequiredReady
  if (interaction.kind === 'performance') return <section className="performance min-w-0"><ChcQuestion assessmentId={assessmentId} stateRevision={stateRevision} question={question} step={interaction.protocol} busy={busy} locked={locked} localRecoveryRequired={localRecoveryRequired} onMarkActivityStarted={onMarkActivityStarted} onSubmit={onOperation} onCheck={onCheck} /></section>
  if (question.recoveryRequired) {
    return <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 sm:p-7"><p className="mb-3 text-sm text-slate-700">This activity cannot safely continue. Check its current state before continuing.</p>{!locked && <AssessmentStatus title="Response recovery needed" description="Check the current state before continuing." onCheck={onCheck} busy={busy} />}{!locked && interaction.kind === 'constructed_activity' && question.allowedOperations.includes('interrupt') && <Button type="button" className="mt-4" disabled={busy} onClick={() => void onOperation({ operation: 'interrupt', reason: 'Recover interrupted activity', observation: { technicalEvents: ['protected_recovery_required'] } })}>Resolve interrupted activity</Button>}</section>
  }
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
    {interaction.kind === 'choice' && !missingStimulus && !requiredFailed && !allRequiredReady && <p role="status" className="mt-3 text-sm text-slate-600">Loading picture…</p>}
    {pisaConstraints.length > 0 && <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-slate-700">{pisaConstraints.map((item, index) => <li key={index}>{item}</li>)}</ul>}<div className={interaction.kind === 'choice' ? undefined : 'mt-5'}>{interaction.kind === 'choice' ? <ChoiceQuestion question={question} interaction={interaction} busy={busy} locked={locked} stimulusBlocked={stimulusBlocked} onSubmit={onSubmit} onCheck={onCheck} preceding={[primary, question.description, question.presentation.title, question.instructions, question.helperText, group?.prompt]} /> : interaction.kind === 'constructed_activity' ? <PisaQuestion question={question} interaction={interaction} busy={busy} locked={locked} onOperation={onOperation} onCheck={onCheck} /> : <AssessmentStatus title="This activity is not available" description="The issued response format is unavailable." onCheck={onCheck} busy={busy} />}</div>
  </section>
}
