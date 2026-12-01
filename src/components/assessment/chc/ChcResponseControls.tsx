import { useEffect, useRef, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { AssessmentMedia, type MediaReadiness } from '@/components/assessment/AssessmentMedia'
import { ChcShapeToken } from '@/components/assessment/chc/ChcStimulus'
import { Button } from '@/components/ui/button'
import { choiceMedia } from '@/lib/assessment-media'
import type { OperationOutcome } from '@/hooks/useAssessmentSession'
import type { AssessmentMediaDto, AssessmentOptionGroupDto, AssessmentPerformanceStepDto, ChcCellResponse, ChcCellSetResponse, ChcOptionResponse, ChcOrderedResponse, ChcFilteredOrderedResponse } from '@/types/assessment'

export type ChcInputResponse = ChcOptionResponse | ChcCellResponse | ChcCellSetResponse | ChcOrderedResponse | ChcFilteredOrderedResponse
interface Props { step: AssessmentPerformanceStepDto; group?: AssessmentOptionGroupDto; media: AssessmentMediaDto[]; busy: boolean; mediaReady: boolean; presentationOnly?: boolean; mediaAttempt?: number; onAnswer: (response: ChcInputResponse) => Promise<OperationOutcome>; onOrderChange?: (tokens: (string | null)[]) => void; onMediaAvailability: (id: string, url: string, readiness: MediaReadiness) => void }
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
export const ChcResponseControls = ({ step, group, media, busy, mediaReady, presentationOnly = false, mediaAttempt = 0, onAnswer, onOrderChange, onMediaAvailability }: Props) => {
  const [selected, setSelected] = useState<string | null>(null)
  const [ordered, setOrdered] = useState<(string | null)[]>([])
  const [positions, setPositions] = useState<number[]>([])
  const [saving, setSaving] = useState(false)
  const sent = useRef(false)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const kind = step.event === 'practice' || presentationOnly && !!group ? 'option' : step.responseKind
  const confirmOption = kind === 'option' && step.event === 'response' && !step.timing.requiresElapsedMs && step.timing.responseWindowMs === null && step.taskMode !== 'timed_fluency'
  const tokens = step.responseTokens ?? []
  const grid = chcPositionGrid(step)
  const choices = group ? choiceMedia({ mode: 'mixed', layout: group.layout ?? 'option_list', media, options: [group] }, group).options : []
  const imageChoices = choices.some(({ media: assets }) => assets.some((item) => item.mediaType === 'image' || item.mediaType === 'svg'))
  const unavailable = busy || saving || presentationOnly || !mediaReady || !chcResponseAvailable(step, group, presentationOnly)
  const filler = step.event === 'interference'
  useEffect(() => { if (filler) onOrderChange?.(ordered) }, [filler, ordered, onOrderChange])
  const answer = async (response: ChcInputResponse) => {
    if (sent.current || unavailable) return
    sent.current = true
    setSaving(true)
    try {
      const outcome = await onAnswer(response)
      if (mounted.current && (outcome === 'accepted' || outcome === 'reconciled')) { setSelected(null); setPositions([]); setOrdered([]) }
    } finally { sent.current = false; if (mounted.current) setSaving(false) }
  }
  if (!chcResponseAvailable(step, group, presentationOnly)) return <p role="alert" className="text-sm text-destructive">{kind === 'cell' || kind === 'cell_set' ? 'This activity needs an issued mapping between picture regions and response positions. Check its current state or use recovery.' : 'This activity could not be displayed correctly. Check its current state or continue to the next question.'}</p>
  const cellRows = step.stimulus?.cellMediaRows ?? []
  return <div className="mt-3 min-w-0" aria-busy={saving || busy}>
    {kind === 'option' && <div><p className="mb-3 text-sm font-medium">{group?.prompt || (step.event === 'practice' ? 'Practice response' : 'Choose one response')}</p><div className={imageChoices ? 'grid grid-cols-2 gap-2 lg:grid-cols-[repeat(auto-fit,minmax(140px,1fr))]' : 'grid grid-cols-1 gap-2'}>{choices.map(({ choice, media: assets }, index) => {
      const label = optionLabel(choice) || `Option image ${index + 1}`
      const active = selected === choice.optionId
      return <button key={choice.optionId} type="button" aria-label={label} aria-pressed={active} disabled={unavailable} onClick={() => { if (sent.current || unavailable) return; setSelected(choice.optionId); if (!confirmOption) void answer({ kind: 'option', optionId: choice.optionId }) }} className={`flex min-h-11 min-w-0 rounded-xl border px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${imageChoices ? 'flex-col items-center gap-1 text-center' : 'items-center gap-3'} ${active ? 'border-blue-700 bg-blue-50 shadow-[inset_0_0_0_1px_#1d4ed8]' : 'border-slate-200 bg-white'}`}>
        {assets.length > 0 && <span className="flex h-20 w-full items-center justify-center">{assets.map((item) => <AssessmentMedia key={`${item.mediaId}:${item.url}:${mediaAttempt}`} media={item} variant="chc-option" alt={optionLabel(choice) ? '' : `Option ${index + 1}`} retryable={false} onAvailability={(_id, _ready, readiness) => onMediaAvailability(item.mediaId, item.url, readiness)} />)}</span>}
        <span className="min-w-0 flex-1 whitespace-pre-wrap break-words text-sm [overflow-wrap:anywhere]">{label}</span><span aria-hidden="true" className="grid size-5 shrink-0 place-items-center">{active && (saving || busy) ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" /> : active ? <span className="size-2.5 rounded-full bg-blue-700" /> : null}</span>
      </button>
    })}</div>{confirmOption && <Button type="button" className="mt-3 min-h-11" disabled={unavailable || !selected} onClick={() => { if (selected) void answer({ kind: 'option', optionId: selected }) }}>Submit answer</Button>}</div>}
    {(kind === 'ordered' || kind === 'filtered_ordered') && <div><p className="text-sm font-medium">Choose tokens in response order</p>{grid ? <div className="mx-auto mt-3 grid w-full max-w-[300px] gap-2" style={{ gridTemplateColumns: `repeat(${grid.columns}, minmax(0,1fr))` }}>{tokens.map((token, index) => { const visits = ordered.flatMap((value, order) => value === token ? [order + 1] : []); return <button key={token} type="button" aria-label={`Add row ${Math.floor(index / grid.columns) + 1}, column ${index % grid.columns + 1}${visits.length ? `; selected ${visits.join(', ')}` : ''}`} disabled={unavailable || ordered.length >= 256 || !step.allowRepeatedTokens && ordered.includes(token)} onClick={() => setOrdered((old) => [...old, token])} className={`aspect-square rounded-md border-2 p-1 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-blue-700 ${visits.length ? 'border-blue-700 bg-blue-50 text-blue-800' : 'border-slate-300 bg-white'}`}>{visits.join(', ')}</button> })}</div> : <div className="mt-3 flex flex-wrap gap-2">{tokens.map((token, index) => <Button key={token} type="button" variant="outline" aria-label={`Add choice ${index + 1}`} disabled={unavailable || ordered.length >= 256 || (filler || kind === 'filtered_ordered' || !step.allowRepeatedTokens) && ordered.includes(token)} onClick={() => setOrdered((old) => [...old, token])}>{filler ? token.replace(/[_-]+/g, ' ') : <ChcShapeToken token={token} />}</Button>)}</div>}<ol className="mt-3 flex flex-wrap gap-2" aria-label="Your response order">{ordered.map((token, index) => <li key={index}><Button type="button" variant="secondary" disabled={unavailable} aria-label={`Remove position ${index + 1}`} onClick={() => setOrdered((old) => old.filter((_, position) => position !== index))}>{index + 1}. {token === null ? 'Omitted' : filler ? token.replace(/[_-]+/g, ' ') : grid ? `Row ${Math.floor((Number(/^r(\d+)c/.exec(token)?.[1]) || 1))}, column ${Number(/c(\d+)$/.exec(token)?.[1]) || 1}` : <ChcShapeToken token={token} />} ×</Button></li>)}</ol><Button className="mt-2" type="button" variant="ghost" disabled={unavailable || ordered.length === 0} onClick={() => setOrdered([])}>Clear order</Button>{ordered.length > 0 && <Button className="mt-2" type="button" variant="ghost" disabled={unavailable} onClick={() => setOrdered((old) => old.slice(0, -1))}>Undo last</Button>}</div>}
    {(kind === 'cell' || kind === 'cell_set') && <div><p className="text-sm font-medium">{kind === 'cell' ? 'Choose one position' : 'Choose positions, then finish'}</p>{step.stimulus?.sampleMedia && <figure className="mt-3 flex flex-col items-center gap-1"><figcaption className="text-xs text-slate-600">Sample</figcaption><AssessmentMedia media={step.stimulus.sampleMedia} variant="chc-stimulus" alt="Sample pattern" retryable={false} onAvailability={(_id, _ready, readiness) => onMediaAvailability(step.stimulus?.sampleMedia?.mediaId ?? '', step.stimulus?.sampleMedia?.url ?? '', readiness)} /></figure>}<div className="mt-3 grid w-full justify-items-center gap-3 overflow-x-auto">{cellRows.map((row, rowIndex) => <div key={rowIndex} className="flex w-max flex-nowrap justify-center gap-2">{row.map((item, itemIndex) => { const position = cellRows.slice(0, rowIndex).reduce((total, prior) => total + prior.length, 0) + itemIndex + 1; const active = positions.includes(position); return <button key={`${position}:${item.mediaId}:${item.url}`} type="button" disabled={unavailable} aria-label={`Position ${position}`} aria-pressed={active} className={`flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-lg border p-2 focus-visible:outline-2 focus-visible:outline-blue-700 ${active ? 'border-blue-700 bg-blue-50' : 'border-slate-200 bg-white'}`} onClick={() => { if (sent.current || unavailable) return; if (kind === 'cell') { setPositions([position]); void answer({ kind: 'cell', position }) } else setPositions((old) => old.includes(position) ? old.filter((entry) => entry !== position) : [...old, position]) }}><AssessmentMedia media={item} variant="chc-option" alt="" retryable={false} onAvailability={(_id, _ready, readiness) => onMediaAvailability(item.mediaId, item.url, readiness)} /></button> })}</div>)}</div>{kind === 'cell_set' && <p className="mt-2 text-sm text-slate-600">{positions.length} selected</p>}</div>}
    {(kind === 'ordered' || kind === 'filtered_ordered' || kind === 'cell_set') && <Button className="mt-4" type="button" disabled={unavailable || kind === 'ordered' && (ordered.length === 0 || step.requiredResponseLength !== undefined && ordered.length !== step.requiredResponseLength) || kind === 'filtered_ordered' && ordered.length === 0 || kind === 'cell_set' && positions.length === 0 || filler} onClick={() => { if (kind === 'ordered') void answer({ kind, tokens: ordered }); else if (kind === 'filtered_ordered') void answer({ kind, tokens: ordered.filter((item): item is string => item !== null) }); else void answer({ kind: 'cell_set', positions }) }}>Finish</Button>}
    <p role="status" aria-live="polite" className="mt-2 min-h-5 text-sm text-blue-700">{saving || busy && selected ? 'Saving your answer…' : ''}</p>
  </div>
}
