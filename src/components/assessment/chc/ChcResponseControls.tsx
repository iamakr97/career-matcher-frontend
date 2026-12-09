import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Check, LoaderCircle } from 'lucide-react'
import { AssessmentMedia, type MediaReadiness } from '@/components/assessment/AssessmentMedia'
import { ChcShapeToken } from '@/components/assessment/chc/ChcStimulus'
import { Button } from '@/components/ui/button'
import { choiceMedia } from '@/lib/assessment-media'
import { assessmentMediaIdentity } from '@/lib/assessment-media'
import { chcResponseCompositeArtwork } from '@/components/assessment/chc/chc-media'
import type { OperationOutcome } from '@/hooks/useAssessmentSession'
import type { AssessmentMediaDto, AssessmentOptionGroupDto, AssessmentPerformanceStepDto, ChcCellResponse, ChcCellSetResponse, ChcOptionResponse, ChcOrderedResponse, ChcFilteredOrderedResponse } from '@/types/assessment'

export type ChcInputResponse = ChcOptionResponse | ChcCellResponse | ChcCellSetResponse | ChcOrderedResponse | ChcFilteredOrderedResponse
interface Props { step: AssessmentPerformanceStepDto; group?: AssessmentOptionGroupDto; media: AssessmentMediaDto[]; busy: boolean; localLocked?: boolean; localPractice?: boolean; mediaReady: boolean; presentationOnly?: boolean; mediaAttempt?: number; staticPresentation?: boolean; onAnswer: (response: ChcInputResponse) => Promise<OperationOutcome>; onOrderChange?: (tokens: (string | null)[]) => void; onMediaAvailability: (id: string, url: string, readiness: MediaReadiness) => void }
const optionLabel = (choice: { text?: string; value?: string; values?: string[]; pair?: string[] }) => choice.text?.trim() || choice.value?.trim() || choice.values?.join(' · ').trim() || choice.pair?.join(' · ').trim() || ''
export const chcPositionGrid = (step: AssessmentPerformanceStepDto): { rows: number; columns: number } | null => {
  if (step.questionType !== 'ordered_position_sequence' || step.responseKind !== 'ordered') return null
  const tokens = step.responseTokens ?? []
  const matches = tokens.map((token) => /^r([1-9]\d*)c([1-9]\d*)$/.exec(token))
  if (!tokens.length || tokens.length > 256 || matches.some((match) => !match)) return null
  const rows = step.stimulus?.gridRows ?? Math.max(...matches.map((match) => Number(match?.[1])))
  const columns = step.stimulus?.gridColumns ?? Math.max(...matches.map((match) => Number(match?.[2])))
  if (!Number.isSafeInteger(rows) || !Number.isSafeInteger(columns) || rows < 1 || columns < 1 || rows * columns !== tokens.length) return null
  return tokens.every((token, index) => token === `r${Math.floor(index / columns) + 1}c${index % columns + 1}`) ? { rows, columns } : null
}
export const chcResponseAvailable = (step: AssessmentPerformanceStepDto, group: AssessmentOptionGroupDto | undefined, presentationOnly = false): boolean => {
  const kind = step.event === 'practice' || presentationOnly && !!group ? 'option' : step.responseKind
  if (kind === 'option') return !!group && group.choices.length >= 2
  if (kind === 'ordered' || kind === 'filtered_ordered') return !!step.responseTokens?.length && step.responseTokens.length <= 256 && new Set(step.responseTokens).size === step.responseTokens.length && (step.questionType !== 'ordered_position_sequence' || !!chcPositionGrid(step))
  if (kind === 'cell' || kind === 'cell_set') {
    const rows = step.stimulus?.cellMediaRows
    return !!rows?.length && rows.every((row) => row.length > 0 && row.every((item) => item.mediaType === 'image' || item.mediaType === 'svg')) && rows.flat().length === step.cellCount
  }
  return false
}
export const ChcResponseControls = ({ step, group, media, busy, localLocked = false, localPractice = false, mediaReady, presentationOnly = false, mediaAttempt = 0, staticPresentation = false, onAnswer, onOrderChange, onMediaAvailability }: Props) => {
  const [selected, setSelected] = useState<string | null>(null)
  const [ordered, setOrdered] = useState<(string | null)[]>([])
  const [positions, setPositions] = useState<number[]>([])
  const [saving, setSaving] = useState(false)
  const sent = useRef(false)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const kind = step.event === 'practice' || presentationOnly && !!group ? 'option' : step.responseKind
  const tokens = step.responseTokens ?? []
  const selectionLimit = step.requiredResponseLength ?? 256
  const grid = chcPositionGrid(step)
  const choices = group ? choiceMedia({ mode: 'mixed', layout: group.layout ?? 'option_list', media, options: [group] }, group).options : []
  const imageChoices = choices.some(({ media: assets }) => assets.some((item) => item.mediaType === 'image' || item.mediaType === 'svg'))
  const responseControlsRendered = !!group && (step.event === 'response' || step.event === 'practice' || presentationOnly)
  const sharedAssets = chcResponseCompositeArtwork(step, media, group, responseControlsRendered)
  const sharedOptionArtwork = sharedAssets.length > 0
  const compactText = !imageChoices && choices.length >= 2 && choices.length <= 5 && choices.every(({ choice }) => { const label = optionLabel(choice).trim(); return label.length > 0 && label.length <= 14 && !label.includes('\n') })
  const optionLayout = choices.length === 2 && (step.taskMode === 'visual_memory' || step.questionType === 'multi_trial_binary' || step.event === 'practice') ? 'choice-grid binary' : imageChoices ? 'choice-grid visual cognitive' : compactText ? staticPresentation ? 'choice-grid chc-static-options' : 'choice-grid compact' : 'choice-list'
  const columns: CSSProperties & { '--cols': number } = { '--cols': Math.min(choices.length, 5) }
  const unavailable = busy || localLocked || saving || presentationOnly || !mediaReady || !chcResponseAvailable(step, group, presentationOnly)
  const filler = step.event === 'interference'
  useEffect(() => { if (filler) onOrderChange?.(ordered) }, [filler, ordered, onOrderChange])
  const answer = async (response: ChcInputResponse) => {
    if (sent.current || unavailable) return
    sent.current = true
    if (!localPractice) setSaving(true)
    try {
      const outcome = await onAnswer(response)
      if (mounted.current && outcome === 'not_sent') setSelected(null)
    } finally { sent.current = false; if (mounted.current) setSaving(false) }
  }
  if (!chcResponseAvailable(step, group, presentationOnly)) return <p role="alert" className="text-sm text-destructive">{kind === 'cell' || kind === 'cell_set' ? 'This activity needs an issued mapping between picture regions and response positions. Check its current state.' : 'This activity could not be displayed correctly. Check its current state.'}</p>
  const cellRows = step.stimulus?.cellMediaRows ?? []
  return <div className="mt-3 min-w-0" aria-busy={saving || busy}>
    {kind === 'option' && <div>{sharedOptionArtwork && <figure className="mb-3 grid justify-items-center gap-2" aria-label="Shared answer artwork">{sharedAssets.map((item) => <AssessmentMedia key={`${assessmentMediaIdentity(item)}:${mediaAttempt}`} media={item} variant="chc-stimulus" alt="Answer choices" retryable={false} onAvailability={(_id, _ready, status) => onMediaAvailability(item.mediaId, item.url, status)} />)}</figure>}<p className="answer-instruction">{step.event === 'practice' ? 'Practice response' : 'Choose one answer'}</p><div className={optionLayout} style={columns}>{choices.map(({ choice, media: assets }, index) => {
      const label = optionLabel(choice) || `Option ${index + 1}`
      const active = selected === choice.optionId
      return <button key={choice.optionId} type="button" aria-label={label} aria-pressed={active} disabled={unavailable} onClick={() => { if (sent.current || unavailable) return; setSelected(choice.optionId); void answer({ kind: 'option', optionId: choice.optionId }) }} className={`option flex min-w-0 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${imageChoices ? 'flex-col items-center gap-1 text-center' : 'items-center gap-3'} ${active ? 'selected' : ''}`}>
        {optionLayout === 'choice-list' && <span className="indicator" aria-hidden="true" />}
        {assets.length > 0 && <span className="option-visual">{assets.map((item) => <AssessmentMedia key={`${assessmentMediaIdentity(item)}:${mediaAttempt}`} media={item} variant="chc-option" alt={optionLabel(choice) ? '' : `Option ${index + 1}`} retryable={false} onAvailability={(_id, _ready, readiness) => onMediaAvailability(item.mediaId, item.url, readiness)} />)}</span>}
        <span className="answer-text min-w-0 flex-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{label}</span><span aria-hidden="true" className="option-state grid size-5 shrink-0 place-items-center">{active && (saving || busy) ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" /> : active ? <Check className="size-4" /> : null}</span>
      </button>
    })}</div></div>}
    {(kind === 'ordered' || kind === 'filtered_ordered') && <div><p className="text-sm font-medium">Choose tokens in response order</p>{grid ? <div className="recall-grid mt-3" style={{ gridTemplateColumns: `repeat(${grid.columns}, minmax(0,1fr))` }}>{tokens.map((token, index) => { const visits = ordered.flatMap((value, order) => value === token ? [order + 1] : []); return <button key={token} type="button" aria-label={`Add row ${Math.floor(index / grid.columns) + 1}, column ${index % grid.columns + 1}${visits.length ? `; selected ${visits.join(', ')}` : ''}`} disabled={unavailable || ordered.length >= selectionLimit || !step.allowRepeatedTokens && ordered.includes(token)} onClick={() => setOrdered((old) => [...old, token])} className={`cell focus-visible:outline-2 focus-visible:outline-blue-700 ${visits.length ? 'chosen' : ''}`}>{visits.join(', ')}</button> })}</div> : <div className="token-row mt-3">{tokens.map((token, index) => <Button key={token} type="button" variant="outline" className="token-btn" aria-label={`Add choice ${index + 1}`} disabled={unavailable || ordered.length >= selectionLimit || (filler || kind === 'filtered_ordered' || !step.allowRepeatedTokens) && ordered.includes(token)} onClick={() => setOrdered((old) => [...old, token])}>{filler ? token.replace(/[_-]+/g, ' ') : <ChcShapeToken token={token} step={step} mediaAttempt={mediaAttempt} onMediaAvailability={onMediaAvailability} />}</Button>)}</div>}<div className="response-tray"><div className="progress-info"><strong>Your sequence</strong><span>{ordered.length}{step.requiredResponseLength ? ` / ${step.requiredResponseLength}` : ''}</span></div><ol className="token-row" aria-label="Your response order">{ordered.length ? ordered.map((token, index) => <li key={index} className="response-chip"><small>{index + 1}</small>{token === null ? 'Omitted' : filler ? token.replace(/[_-]+/g, ' ') : grid ? token.toUpperCase().replace('C', ' C') : <ChcShapeToken token={token} step={step} mediaAttempt={mediaAttempt} onMediaAvailability={onMediaAvailability} />}</li>) : <li className="small">Tap an item to start your sequence.</li>}</ol></div><div className="response-actions"><div><Button type="button" variant="outline" disabled={unavailable || ordered.length === 0} onClick={() => setOrdered((old) => old.slice(0, -1))}>Undo</Button><Button type="button" variant="ghost" disabled={unavailable || ordered.length === 0} onClick={() => setOrdered([])}>Clear</Button></div>{!filler && <Button type="button" className="btn" disabled={unavailable || ordered.length === 0 || kind === 'ordered' && step.requiredResponseLength !== undefined && ordered.length !== step.requiredResponseLength} onClick={() => { if (kind === 'ordered') void answer({ kind, tokens: ordered }); else void answer({ kind: 'filtered_ordered', tokens: ordered.filter((item): item is string => item !== null) }) }}>{saving || busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : null}Submit answer</Button>}</div></div>}
    {(kind === 'cell' || kind === 'cell_set') && <div><p className="text-sm font-medium">{kind === 'cell' ? 'Choose one position' : 'Choose positions, then finish'}</p>{step.stimulus?.sampleMedia && <figure className="mt-3 flex flex-col items-center gap-1"><figcaption className="text-xs text-slate-600">Sample</figcaption><AssessmentMedia key={`${assessmentMediaIdentity(step.stimulus.sampleMedia)}:${mediaAttempt}`} media={step.stimulus.sampleMedia} variant="chc-stimulus" alt="Sample pattern" retryable={false} onAvailability={(_id, _ready, readiness) => onMediaAvailability(step.stimulus?.sampleMedia?.mediaId ?? '', step.stimulus?.sampleMedia?.url ?? '', readiness)} /></figure>}<div className="mt-3 grid w-full justify-items-center gap-3 overflow-x-auto">{cellRows.map((row, rowIndex) => <div key={rowIndex} className="flex w-max flex-nowrap justify-center gap-2">{row.map((item, itemIndex) => { const position = cellRows.slice(0, rowIndex).reduce((total, prior) => total + prior.length, 0) + itemIndex + 1; const active = positions.includes(position); return <button key={`${position}:${item.mediaId}:${item.url}`} type="button" disabled={unavailable} aria-label={`Position ${position}`} aria-pressed={active} className={`flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-lg border p-2 focus-visible:outline-2 focus-visible:outline-blue-700 ${active ? 'border-blue-700 bg-blue-50' : 'border-slate-200 bg-white'}`} onClick={() => { if (sent.current || unavailable) return; if (kind === 'cell') { setPositions([position]); void answer({ kind: 'cell', position }) } else setPositions((old) => old.includes(position) ? old.filter((entry) => entry !== position) : [...old, position]) }}><AssessmentMedia key={`${assessmentMediaIdentity(item)}:${mediaAttempt}`} media={item} variant="chc-option" alt="" retryable={false} onAvailability={(_id, _ready, readiness) => onMediaAvailability(item.mediaId, item.url, readiness)} /></button> })}</div>)}</div>{kind === 'cell_set' && <p className="mt-2 text-sm text-slate-600">{positions.length} selected</p>}</div>}
    {kind === 'cell_set' && <Button className="btn mt-4" type="button" disabled={unavailable || positions.length === 0} onClick={() => void answer({ kind: 'cell_set', positions })}>{saving || busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : null}Confirm selection</Button>}
  </div>
}
