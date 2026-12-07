import { useRef, useState, type CSSProperties } from 'react'
import { Check, LoaderCircle } from 'lucide-react'
import { AssessmentMedia, type MediaReadiness } from '@/components/assessment/AssessmentMedia'
import { Button } from '@/components/ui/button'
import { choiceMedia, choicePresentationKind, essentialChoiceOption, invalidatePreparedMedia } from '@/lib/assessment-media'
import { assessmentMediaIdentity } from '@/lib/assessment-media'
import type { AssessmentMediaFailureInfo } from '@/hooks/useAssessmentSession'
import type { OperationOutcome } from '@/hooks/useAssessmentSession'
import type { AssessmentChoiceInteractionDto, AssessmentQuestionDto } from '@/types/assessment'
import stronglyNegative from '@/assets/svg/strongly-negative.svg'
import negative from '@/assets/svg/negative.svg'
import neutral from '@/assets/svg/neutral.svg'
import positive from '@/assets/svg/positive.svg'
import stronglyPositive from '@/assets/svg/strongly-positive.svg'
import truthNotAtAll from '@/assets/svg/truth-not-at-all.svg'
import truthALittle from '@/assets/svg/truth-a-little.svg'
import truthPartly from '@/assets/svg/truth-partly.svg'
import truthMostly from '@/assets/svg/truth-mostly.svg'
import truthVery from '@/assets/svg/truth-very.svg'
import likelihoodVeryUnlikely from '@/assets/svg/likelihood-very-unlikely.svg'
import likelihoodUnlikely from '@/assets/svg/likelihood-unlikely.svg'
import likelihoodNotSure from '@/assets/svg/likelihood-not-sure.svg'
import likelihoodLikely from '@/assets/svg/likelihood-likely.svg'
import likelihoodVeryLikely from '@/assets/svg/likelihood-very-likely.svg'
import confidenceNotAtAll from '@/assets/svg/confidence-not-at-all.svg'
import confidenceSlightly from '@/assets/svg/confidence-slightly.svg'
import confidenceModerately from '@/assets/svg/confidence-moderately.svg'
import confidenceQuite from '@/assets/svg/confidence-quite.svg'
import confidenceVery from '@/assets/svg/confidence-very.svg'
import intentionDefinitelyNot from '@/assets/svg/intention-definitely-not.svg'
import intentionProbablyNot from '@/assets/svg/intention-probably-not.svg'
import intentionNotSure from '@/assets/svg/intention-not-sure.svg'
import intentionProbablyYes from '@/assets/svg/intention-probably-yes.svg'
import intentionDefinitelyYes from '@/assets/svg/intention-definitely-yes.svg'
import frequencyNever from '@/assets/svg/frequency-never.svg'
import frequencyRarely from '@/assets/svg/frequency-rarely.svg'
import frequencySometimes from '@/assets/svg/frequency-sometimes.svg'
import frequencyOften from '@/assets/svg/frequency-often.svg'
import frequencyAlmostAlways from '@/assets/svg/frequency-almost-always.svg'

const reactionIcons: Record<string, string> = {
  'strongly dislike': stronglyNegative,
  'strongly disagree': stronglyNegative,
  dislike: negative,
  disagree: negative,
  'not sure': neutral,
  'neither agree nor disagree': neutral,
  neutral,
  like: positive,
  agree: positive,
  'strongly like': stronglyPositive,
  'strongly agree': stronglyPositive,
}
const truthIcons: Record<string, string> = { 'not true at all': truthNotAtAll, 'a little true': truthALittle, 'partly true': truthPartly, 'mostly true': truthMostly, 'very true': truthVery }
const likelihoodIcons: Record<string, string> = { 'very unlikely': likelihoodVeryUnlikely, unlikely: likelihoodUnlikely, 'not sure': likelihoodNotSure, likely: likelihoodLikely, 'very likely': likelihoodVeryLikely }
const confidenceIcons: Record<string, string> = { 'not at all confident': confidenceNotAtAll, 'slightly confident': confidenceSlightly, 'moderately confident': confidenceModerately, 'quite confident': confidenceQuite, 'very confident': confidenceVery }
const intentionIcons: Record<string, string> = { 'definitely not': intentionDefinitelyNot, 'probably not': intentionProbablyNot, 'not sure yet': intentionNotSure, 'probably yes': intentionProbablyYes, 'definitely yes': intentionDefinitelyYes }
const frequencyIcons: Record<string, string> = { never: frequencyNever, rarely: frequencyRarely, sometimes: frequencySometimes, often: frequencyOften, 'almost always': frequencyAlmostAlways }

interface Props { question: AssessmentQuestionDto; stateRevision: number; interaction: AssessmentChoiceInteractionDto; busy: boolean; locked: boolean; stimulusBlocked: boolean; mediaPreparationAttempt: number; onSubmit: (selected: string) => Promise<OperationOutcome>; onRequiredMediaFailure: (failure: AssessmentMediaFailureInfo) => void; onCheck: () => void; preceding: (string | undefined)[] }
const same = (a?: string, b?: string) => !!a && !!b && a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim()
const labelFor = (choice: { text?: string; value?: string; pair?: string[]; values?: string[] }) => choice.text?.trim() || choice.pair?.join(' · ').trim() || choice.values?.join(' · ').trim() || choice.value?.trim() || ''
export const ChoiceQuestion = ({ question, stateRevision, interaction, busy, locked, stimulusBlocked, mediaPreparationAttempt, onSubmit, onRequiredMediaFailure, onCheck, preceding }: Props) => {
  const group = question.presentation.options.find((item) => item.groupId === interaction.optionGroupId)
  const associated = group ? choiceMedia(question.presentation, group) : undefined
  const options = associated?.options ?? []
  const kind = group ? choicePresentationKind(question, group) : 'list'
  const reactionScale = options.length === 5 && (question.model === 'riasec' && question.presentation.layout === 'option_list' || interaction.responseFamily === 'agreement') && options.every(({ choice }) => !!reactionIcons[labelFor(choice).trim().toLowerCase()])
  const family = interaction.responseFamily
  const scaleIconMap = family === 'NEEDS_5' || family === 'REASONS_4' ? truthIcons : family === 'expectation_5' || family === 'future_expectation' ? likelihoodIcons : family === 'confidence_5' ? confidenceIcons : family === 'intention_5' ? intentionIcons : family === 'frequency' ? frequencyIcons : null
  const expectedScaleCount = family === 'REASONS_4' ? 4 : 5
  const mappedIcons = scaleIconMap && options.length === expectedScaleCount && options.every(({ choice, media }) => !media.length && !!scaleIconMap[labelFor(choice).toLowerCase()]) ? options.map(({ choice }) => scaleIconMap[labelFor(choice).toLowerCase()]) : []
  const localReactions = reactionScale && options.every(({ media }) => media.length === 0)
  const scaleArtwork = localReactions ? options.map(({ choice }) => reactionIcons[labelFor(choice).trim().toLowerCase()]) : mappedIcons
  const illustratedScale = scaleArtwork.length === options.length && options.length > 0
  const optionMedia = localReactions ? [] : options.flatMap(({ media }) => media)
  const [readiness, setReadiness] = useState<Record<string, MediaReadiness>>(() => Object.fromEntries(optionMedia.map((item) => [assessmentMediaIdentity(item), 'loading' as const])))
  const [selected, setSelected] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [submissionFailed, setSubmissionFailed] = useState(false)
  const [mediaAttempt, setMediaAttempt] = useState(0)
  const sending = useRef(false)
  const reportedMediaFailure = useRef(new Set<string>())
  const retryingMediaFailure = useRef(new Set<string>())
  const visual = (item: { mediaType: string; role: string }) => item.mediaType === 'image' || item.mediaType === 'svg'
  const unsupportedMedia = optionMedia.some((item) => !visual(item))
  const missingResponse = options.some(({ choice, media }) => !labelFor(choice) && media.length === 0)
  const missingCards = kind === 'cards' && (question.presentation.mode === 'visual' || options.some(({ media }) => media.some(visual))) && options.some(({ media }) => !media.some(visual))
  const orphanedRequired = associated?.orphaned.some((item) => item.role === 'option_image' || item.role === 'option' && visual(item)) ?? false
  const invalid = !group || !options.length || interaction.selectionMode !== 'single' || missingResponse || missingCards || unsupportedMedia || orphanedRequired
  const requiredOptions = options.flatMap(({ choice, media }) => media.filter((item) => essentialChoiceOption(choice, item)))
  const requiredMediaBlocked = stimulusBlocked || invalid || requiredOptions.some((item) => readiness[assessmentMediaIdentity(item)] !== 'ready')
  const failed = requiredOptions.some((item) => readiness[assessmentMediaIdentity(item)] === 'failed')
  const availability = (item: typeof optionMedia[number], identity: string, sourceUrl: string, _attempt: number, next: MediaReadiness) => {
    setReadiness((old) => old[identity] === next ? old : { ...old, [identity]: next })
    if (next !== 'failed' || !requiredOptions.some((required) => assessmentMediaIdentity(required) === identity) || reportedMediaFailure.current.has(identity)) return
    if (mediaAttempt === 0 && !retryingMediaFailure.current.has(identity)) {
      retryingMediaFailure.current.add(identity)
      invalidatePreparedMedia(item)
      setReadiness((old) => ({ ...old, [identity]: 'loading' }))
      setMediaAttempt(1)
      return
    }
    reportedMediaFailure.current.add(identity)
    onRequiredMediaFailure({ attemptId: question.attemptId, step: question.currentStep, stateRevision, mediaId: item.mediaId, resourceUrl: sourceUrl, resourceIdentity: identity, preparationAttempt: mediaPreparationAttempt, terminal: true })
  }
  const canSubmit = question.allowedOperations.includes('submit') && !busy && !locked && !saving && !requiredMediaBlocked
  const submit = async (id: string) => {
    if (sending.current || !canSubmit || !group?.choices.some((choice) => choice.optionId === id)) return
    sending.current = true
    setSelected(id)
    setSaving(true)
    setSubmissionFailed(false)
    try {
      const outcome = await onSubmit(id)
      if (outcome === 'not_sent') setSelected(null)
    } catch { setSubmissionFailed(true) }
    finally { sending.current = false; setSaving(false) }
  }
  if (invalid) return <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive"><span>This issued response format is unavailable.</span><Button type="button" variant="outline" disabled={busy} onClick={onCheck}>Check current state</Button></div>
  const scale = kind === 'scale' || kind === 'comparison' || illustratedScale
  const gridStyle = kind === 'cards' ? 'choice-grid visual illustrated grid grid-cols-2' : kind === 'comparison' ? 'choice-grid scale compare-scale grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))]' : kind === 'compact' ? 'choice-grid compact' : scale ? `choice-grid scale grid ${illustratedScale ? 'reactions ' : ''}grid-cols-[repeat(auto-fit,minmax(120px,1fr))]` : 'choice-list grid grid-cols-1'
  const columns: CSSProperties & { '--cols': number } = { '--cols': Math.min(options.length, 5) }
  return <div className="answer-area" aria-busy={saving || busy}>
    {group.prompt && !preceding.some((item) => same(group.prompt, item)) && <p className="instructions mb-3 whitespace-pre-wrap break-words">{group.prompt}</p>}
    <div className="answer-instruction">Choose one answer</div>
    <div role="group" aria-label="Answer choices" aria-busy={saving || busy} className={`${gridStyle} gap-3`} style={columns}>
      {options.map(({ choice, media: assets }, index) => {
        const text = labelFor(choice)
        const label = text || `Option image ${index + 1}`
        const active = selected === choice.optionId
        return <button key={choice.optionId} type="button" aria-label={label} aria-pressed={active} disabled={!canSubmit} onClick={() => void submit(choice.optionId)} className={`option relative flex min-w-0 rounded-[12px] border text-[#0f172a] transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-blue-300 disabled:cursor-default ${active ? 'selected border-[#2563eb] bg-[#eff6ff] ring-1 ring-inset ring-[#2563eb]' : 'border-[#d8e1ec] bg-white enabled:hover:border-[#8caff3] enabled:hover:bg-[#f9fbff]'} ${kind === 'cards' ? 'min-h-[92px] flex-col items-center justify-center gap-2 px-3 py-3 text-center' : scale ? 'min-h-[76px] flex-col items-center justify-center gap-2 px-2 py-4 text-center' : 'min-h-[62px] w-full items-center gap-3 px-[18px] py-4 text-left'}`}>
          {!scale && kind !== 'cards' && <span aria-hidden="true" className={`indicator grid size-5 shrink-0 place-items-center rounded-full border ${active ? 'border-[#2563eb]' : 'border-[#aebdd0]'}`} />}
          {illustratedScale && scaleArtwork[index] ? <span className="option-visual" aria-hidden="true"><img className="reaction-face" src={scaleArtwork[index]} alt="" width="40" height="40" /></span> : assets.length > 0 && <span className="option-visual flex min-w-0 w-full flex-wrap justify-center gap-2">{assets.map((item) => <AssessmentMedia key={`${item.mediaId}:${item.url}:${mediaAttempt}`} media={item} variant={item.role === 'option_icon' ? 'icon' : kind === 'cards' ? 'visual-option' : 'option'} alt={item.role === 'option_icon' ? '' : text ? '' : label} onAvailability={() => undefined} onResourceAvailability={availability} retryable={false} />)}</span>}
          <span className="answer-text min-w-0 whitespace-pre-wrap break-words text-sm leading-5 [overflow-wrap:anywhere]">{text || label}</span>
          <span aria-hidden="true" className="option-state grid size-5 shrink-0 place-items-center">{active && (saving || busy) ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" /> : active ? <Check className="size-4" /> : null}</span>
        </button>
      })}
    </div>
    {failed && <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-destructive"><span>A required picture could not be loaded after a retry.</span><Button type="button" variant="outline" disabled={busy} onClick={onCheck}>Check current state</Button></div>}
    {submissionFailed && <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-destructive"><span>Unable to submit this answer. Check the current state before continuing.</span><Button type="button" variant="outline" disabled={busy} onClick={onCheck}>Check current state</Button></div>}
  </div>
}
