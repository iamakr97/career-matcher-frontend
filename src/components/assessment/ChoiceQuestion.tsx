import { useRef, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { AssessmentMedia, type MediaReadiness } from '@/components/assessment/AssessmentMedia'
import { Button } from '@/components/ui/button'
import { choiceMedia, choicePresentationKind } from '@/lib/assessment-media'
import type { OperationOutcome } from '@/hooks/useAssessmentSession'
import type { AssessmentChoiceInteractionDto, AssessmentQuestionDto } from '@/types/assessment'

interface Props { question: AssessmentQuestionDto; interaction: AssessmentChoiceInteractionDto; busy: boolean; locked: boolean; stimulusBlocked: boolean; onSubmit: (selected: string) => Promise<OperationOutcome>; onCheck: () => void; preceding: (string | undefined)[] }
const same = (a?: string, b?: string) => !!a && !!b && a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim()
const labelFor = (choice: { text?: string; value?: string; pair?: string[]; values?: string[] }) => choice.text?.trim() || choice.pair?.join(' · ').trim() || choice.values?.join(' · ').trim() || choice.value?.trim() || ''
export const ChoiceQuestion = ({ question, interaction, busy, locked, stimulusBlocked, onSubmit, onCheck, preceding }: Props) => {
  const group = question.presentation.options.find((item) => item.groupId === interaction.optionGroupId)
  const associated = group ? choiceMedia(question.presentation, group) : undefined
  const options = associated?.options ?? []
  const kind = group ? choicePresentationKind(question, group) : 'list'
  const optionMedia = options.flatMap(({ media }) => media)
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
  const scale = kind === 'scale' || kind === 'comparison'
  return <div aria-busy={saving || busy}>
    {group.prompt && !preceding.some((item) => same(group.prompt, item)) && <p className="mb-3 whitespace-pre-wrap break-words text-sm font-medium text-slate-700">{group.prompt}</p>}
    <p className="mb-3 text-sm font-medium text-[#334155]">Choose one answer</p>
    <div role="group" aria-label="Answer choices" className={scale ? 'grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fit,minmax(120px,1fr))] sm:gap-3' : kind === 'cards' ? 'grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(170px,1fr))]' : 'grid grid-cols-1 gap-3'}>
      {options.map(({ choice, media: assets }, index) => {
        const text = labelFor(choice)
        const label = text || `Option image ${index + 1}`
        const active = selected === choice.optionId
        return <button key={choice.optionId} type="button" aria-label={label} aria-pressed={active} disabled={!canSubmit} onClick={() => void submit(choice.optionId)} className={`relative flex min-h-14 min-w-0 rounded-xl border bg-white text-[#0f172a] transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-blue-300 disabled:cursor-default ${active ? 'border-[#2563eb] bg-[#eff6ff] ring-1 ring-inset ring-[#2563eb]' : 'border-[#d8e1ec] enabled:hover:border-[#8caff3] enabled:hover:bg-[#f9fbff]'} ${scale || kind === 'cards' ? 'flex-col items-center justify-center gap-2 px-2 py-4 text-center' : 'w-full items-center gap-3 px-4 py-4 text-left'}`}>
          {!scale && kind !== 'cards' && <span aria-hidden="true" className={`size-5 shrink-0 rounded-full border-2 ${active ? 'border-[#2563eb] bg-[#2563eb]' : 'border-[#aebdd0]'}`} />}
          {assets.length > 0 && <span className="flex min-w-0 w-full flex-wrap justify-center gap-2">{assets.map((item) => <AssessmentMedia key={`${item.mediaId}:${item.url}:${mediaAttempt}`} media={item} variant={item.role === 'option_icon' ? 'icon' : kind === 'cards' ? 'visual-option' : 'option'} alt={item.role === 'option_icon' ? '' : text ? '' : label} onAvailability={availability} retryable={false} />)}</span>}
          <span className={scale ? 'min-w-0 whitespace-pre-wrap break-words text-[11px] leading-4 sm:text-sm sm:leading-5 [overflow-wrap:anywhere]' : 'min-w-0 flex-1 whitespace-pre-wrap break-words text-sm leading-5 [overflow-wrap:anywhere]'}>{text || label}</span>
          <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center">{active && (saving || busy) ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" /> : active ? <span className="size-2.5 rounded-full bg-[#2563eb]" /> : null}</span>
        </button>
      })}
    </div>
    {failed && <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-destructive"><span>A picture could not load. Retry the pictures before continuing.</span><Button type="button" variant="outline" disabled={busy || locked} onClick={() => { setReadiness(Object.fromEntries(optionMedia.map((item) => [item.mediaId, 'loading' as const]))); setMediaAttempt((value) => value + 1) }}>Retry media</Button></div>}
    {submissionFailed && <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-destructive"><span>Unable to submit this answer. Check the current state before continuing.</span><Button type="button" variant="outline" disabled={busy} onClick={onCheck}>Check current state</Button></div>}
    <p role="status" aria-live="polite" className="mt-4 min-h-5 text-sm text-[#64748b]">{saving || busy && selected ? 'Saving your answer…' : locked ? 'Checking your saved answer before continuing.' : ''}</p>
  </div>
}
