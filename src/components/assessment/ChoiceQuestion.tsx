import { useRef, useState, type CSSProperties } from 'react'
import { Check, LoaderCircle } from 'lucide-react'
import { AssessmentMedia, type MediaReadiness } from '@/components/assessment/AssessmentMedia'
import { Button } from '@/components/ui/button'
import { choiceMedia, choicePresentationKind } from '@/lib/assessment-media'
import type { OperationOutcome } from '@/hooks/useAssessmentSession'
import type { AssessmentChoiceInteractionDto, AssessmentQuestionDto } from '@/types/assessment'
import stronglyNegative from '@/assets/svg/strongly-negative.svg'
import negative from '@/assets/svg/negative.svg'
import neutral from '@/assets/svg/neutral.svg'
import positive from '@/assets/svg/positive.svg'
import stronglyPositive from '@/assets/svg/strongly-positive.svg'

const reactionIcons: Record<string, string> = {
  'strongly dislike': stronglyNegative,
  'strongly disagree': stronglyNegative,
  dislike: negative,
  disagree: negative,
  'not sure': neutral,
  neutral,
  like: positive,
  agree: positive,
  'strongly like': stronglyPositive,
  'strongly agree': stronglyPositive,
}

interface Props { question: AssessmentQuestionDto; interaction: AssessmentChoiceInteractionDto; busy: boolean; locked: boolean; stimulusBlocked: boolean; onSubmit: (selected: string) => Promise<OperationOutcome>; onCheck: () => void; preceding: (string | undefined)[] }
const same = (a?: string, b?: string) => !!a && !!b && a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim()
const labelFor = (choice: { text?: string; value?: string; pair?: string[]; values?: string[] }) => choice.text?.trim() || choice.pair?.join(' · ').trim() || choice.values?.join(' · ').trim() || choice.value?.trim() || ''
export const ChoiceQuestion = ({ question, interaction, busy, locked, stimulusBlocked, onSubmit, onCheck, preceding }: Props) => {
  const group = question.presentation.options.find((item) => item.groupId === interaction.optionGroupId)
  const associated = group ? choiceMedia(question.presentation, group) : undefined
  const options = associated?.options ?? []
  const kind = group ? choicePresentationKind(question, group) : 'list'
  const reactionScale = options.length === 5 && (question.model === 'riasec' && question.presentation.layout === 'option_list' || interaction.responseFamily === 'agreement') && options.every(({ choice }) => !!reactionIcons[labelFor(choice).trim().toLowerCase()])
  const optionMedia = reactionScale ? [] : options.flatMap(({ media }) => media)
  const [readiness, setReadiness] = useState<Record<string, MediaReadiness>>(() => Object.fromEntries(optionMedia.map((item) => [item.mediaId, 'loading' as const])))
  const [selected, setSelected] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [submissionFailed, setSubmissionFailed] = useState(false)
  const [mediaAttempt, setMediaAttempt] = useState(0)
  const sending = useRef(false)
  const availability = (id: string, _ready: boolean, next: MediaReadiness) => setReadiness((old) => old[id] === next ? old : { ...old, [id]: next })
  const visual = (item: { mediaType: string; role: string }) => item.mediaType === 'image' || item.mediaType === 'svg'
  const unsupportedMedia = optionMedia.some((item) => !visual(item))
  const missingResponse = options.some(({ choice, media }) => !labelFor(choice) && media.length === 0)
  const missingCards = kind === 'cards' && (question.presentation.mode === 'visual' || options.some(({ media }) => media.some(visual))) && options.some(({ media }) => !media.some(visual))
  const orphanedRequired = associated?.orphaned.some((item) => item.role === 'option_image' || item.role === 'option' && visual(item)) ?? false
  const invalid = !group || !options.length || interaction.selectionMode !== 'single' || missingResponse || missingCards || unsupportedMedia || orphanedRequired
  const requiredOptionIds = options.flatMap(({ media }) => media.map((item) => item.mediaId))
  const requiredMediaBlocked = stimulusBlocked || invalid || requiredOptionIds.some((id) => readiness[id] !== 'ready')
  const failed = optionMedia.some((item) => readiness[item.mediaId] === 'failed')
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
  const scale = kind === 'scale' || kind === 'comparison' || reactionScale
  const gridStyle = kind === 'cards' ? 'choice-grid visual illustrated grid grid-cols-2' : kind === 'comparison' ? 'choice-grid scale compare-scale grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))]' : scale ? `choice-grid scale grid ${reactionScale ? 'reactions ' : ''}grid-cols-[repeat(auto-fit,minmax(120px,1fr))]` : 'choice-list grid grid-cols-1'
  const reactionArtwork = reactionScale ? options.map(({ choice }) => reactionIcons[labelFor(choice).trim().toLowerCase()]) : []
  const columns: CSSProperties & { '--cols': number } = { '--cols': Math.min(options.length, 5) }
  return <div className="answer-area" aria-busy={saving || busy}>
    {group.prompt && !preceding.some((item) => same(group.prompt, item)) && <p className="mb-3 whitespace-pre-wrap break-words text-sm font-medium text-slate-700">{group.prompt}</p>}
    <div className="answer-instruction">Choose one answer</div>
    <div role="group" aria-label="Answer choices" aria-busy={saving || busy} className={`${gridStyle} gap-3`} style={columns}>
      {options.map(({ choice, media: assets }, index) => {
        const text = labelFor(choice)
        const label = text || `Option image ${index + 1}`
        const active = selected === choice.optionId
        return <button key={choice.optionId} type="button" aria-label={label} aria-pressed={active} disabled={!canSubmit} onClick={() => void submit(choice.optionId)} className={`option relative flex min-w-0 rounded-[12px] border text-[#0f172a] transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-blue-300 disabled:cursor-default ${active ? 'selected border-[#2563eb] bg-[#eff6ff] ring-1 ring-inset ring-[#2563eb]' : 'border-[#d8e1ec] bg-white enabled:hover:border-[#8caff3] enabled:hover:bg-[#f9fbff]'} ${kind === 'cards' ? 'min-h-[92px] flex-col items-center justify-center gap-2 px-3 py-3 text-center' : scale ? 'min-h-[76px] flex-col items-center justify-center gap-2 px-2 py-4 text-center' : 'min-h-[62px] w-full items-center gap-3 px-[18px] py-4 text-left'}`}>
          {!scale && kind !== 'cards' && <span aria-hidden="true" className={`indicator grid size-5 shrink-0 place-items-center rounded-full border ${active ? 'border-[#2563eb]' : 'border-[#aebdd0]'}`}>{active && <span className="size-2.5 rounded-full bg-[#2563eb]" />}</span>}
          {reactionScale && reactionArtwork[index] ? <span className="option-visual" aria-hidden="true"><img className="reaction-face" src={reactionArtwork[index]} alt="" /></span> : assets.length > 0 && <span className="option-visual flex min-w-0 w-full flex-wrap justify-center gap-2">{assets.map((item) => <AssessmentMedia key={`${item.mediaId}:${item.url}:${mediaAttempt}`} media={item} variant={item.role === 'option_icon' ? 'icon' : kind === 'cards' ? 'visual-option' : 'option'} alt={item.role === 'option_icon' ? '' : text ? '' : label} onAvailability={availability} retryable={false} />)}</span>}
          <span className="answer-text min-w-0 whitespace-pre-wrap break-words text-sm leading-5 [overflow-wrap:anywhere]">{text || label}</span>
          <span aria-hidden="true" className="option-state grid size-5 shrink-0 place-items-center">{active && (saving || busy) ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" /> : active ? <Check className="size-4" /> : null}</span>
        </button>
      })}
    </div>
    {failed && <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-destructive"><span>A picture could not load. Retry the pictures before continuing.</span><Button type="button" variant="outline" disabled={busy || locked} onClick={() => { setReadiness(Object.fromEntries(optionMedia.map((item) => [item.mediaId, 'loading' as const]))); setMediaAttempt((value) => value + 1) }}>Retry media</Button></div>}
    {submissionFailed && <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-destructive"><span>Unable to submit this answer. Check the current state before continuing.</span><Button type="button" variant="outline" disabled={busy} onClick={onCheck}>Check current state</Button></div>}
    {(saving || busy && selected || locked) && <p role="status" aria-live="polite" className="mt-2 text-sm text-[#64748b]">{saving || busy && selected ? 'Saving your answer…' : 'Checking your saved answer before continuing.'}</p>}
  </div>
}
