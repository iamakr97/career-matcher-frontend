import { useEffect, useRef, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { AssessmentMedia, type MediaReadiness } from '@/components/assessment/AssessmentMedia'
import { ChcShapeToken } from '@/components/assessment/chc/ChcStimulus'
import { chcChoiceSheet } from '@/components/assessment/chc/chc-media'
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
    // The issued contract has cell labels/count but no mapping from an image region to a position.
    // A numbered grid beside an unrelated image would submit unverified positions.
    return false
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
  const cellCount = step.cellCount ?? 0
  const grid = chcPositionGrid(step)
  const choices = group ? choiceMedia({ mode: 'mixed', layout: group.layout ?? 'option_list', media, options: [group] }, group).options : []
  const sheet = chcChoiceSheet(media, group)
  const imageChoices = !!sheet || choices.some(({ media: assets }) => assets.some((item) => item.mediaType === 'image' || item.mediaType === 'svg'))
  const compactImages = imageChoices && choices.length === 4 && choices.every(({ choice }) => optionLabel(choice).length < 40)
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
  const labels = step.stimulus?.responseCells?.length === cellCount ? step.stimulus.responseCells : step.stimulus?.cells
  return <div className="mt-3 min-w-0" aria-busy={saving || busy}>
    {kind === 'option' && <div><p className="mb-3 text-sm font-medium">{group?.prompt || (step.event === 'practice' ? 'Practice response' : 'Choose one response')}</p><div className={imageChoices ? `grid grid-cols-2 gap-2 ${compactImages ? 'lg:grid-cols-4' : ''}` : 'grid grid-cols-1 gap-2'}>{choices.map(({ choice, media: assets }, index) => {
      const label = optionLabel(choice) || `Option image ${index + 1}`
      const active = selected === choice.optionId
      return <button key={choice.optionId} type="button" aria-label={label} aria-pressed={active} disabled={unavailable} onClick={() => { if (sent.current || unavailable) return; setSelected(choice.optionId); if (!confirmOption) void answer({ kind: 'option', optionId: choice.optionId }) }} className={`flex min-h-11 min-w-0 rounded-xl border px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 ${imageChoices ? 'flex-col items-center gap-1 text-center' : 'items-center gap-3'} ${active ? 'border-teal-800 bg-teal-50 shadow-[inset_0_0_0_1px_#115e59]' : 'border-slate-200 bg-white'}`}>
        {assets.length > 0 ? <span className="flex h-20 w-full items-center justify-center">{assets.map((item) => <AssessmentMedia key={`${item.mediaId}:${item.url}:${mediaAttempt}`} media={item} variant="chc-option" alt={optionLabel(choice) ? '' : `Option ${index + 1}`} retryable={false} onAvailability={(_id, _ready, readiness) => onMediaAvailability(item.mediaId, item.url, readiness)} />)}</span> : sheet && <span className="relative block w-full max-w-32 overflow-hidden" style={{ aspectRatio: `${sheet.width / 4} / ${sheet.height}` }}><img key={`${sheet.media.mediaId}:${mediaAttempt}`} src={sheet.media.url} alt="" className="absolute top-0 h-full max-w-none" style={{ width: '400%', left: `-${['A', 'B', 'C', 'D'].indexOf(label.toUpperCase()) * 100}%` }} onLoad={(event) => { const element = event.currentTarget; void element.decode().then(() => { if (element.isConnected) onMediaAvailability(sheet.media.mediaId, sheet.media.url, 'ready') }).catch(() => onMediaAvailability(sheet.media.mediaId, sheet.media.url, 'failed')) }} onError={() => onMediaAvailability(sheet.media.mediaId, sheet.media.url, 'failed')} /></span>}
        {(!sheet || assets.length > 0) && <span className="min-w-0 flex-1 whitespace-pre-wrap break-words text-sm [overflow-wrap:anywhere]">{label}</span>}<span aria-hidden="true" className="grid size-5 shrink-0 place-items-center">{active && (saving || busy) ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" /> : active ? <span className="size-2.5 rounded-full bg-teal-800" /> : null}</span>
      </button>
    })}</div>{confirmOption && <Button type="button" className="mt-3 min-h-11" disabled={unavailable || !selected} onClick={() => { if (selected) void answer({ kind: 'option', optionId: selected }) }}>Submit answer</Button>}</div>}
    {(kind === 'ordered' || kind === 'filtered_ordered') && <div><p className="text-sm font-medium">Choose tokens in response order</p>{grid ? <div className="mx-auto mt-3 grid w-full max-w-[300px] gap-2" style={{ gridTemplateColumns: `repeat(${grid.columns}, minmax(0,1fr))` }}>{tokens.map((token, index) => <button key={token} type="button" aria-label={`Add row ${Math.floor(index / grid.columns) + 1}, column ${index % grid.columns + 1}`} disabled={unavailable || ordered.length >= 256 || !step.allowRepeatedTokens && ordered.includes(token)} onClick={() => setOrdered((old) => [...old, token])} className="aspect-square rounded-md border-2 border-slate-300 bg-white focus-visible:outline-2 focus-visible:outline-teal-800" />)}</div> : <div className="mt-3 flex flex-wrap gap-2">{tokens.map((token, index) => <Button key={token} type="button" variant="outline" aria-label={`Add choice ${index + 1}`} disabled={unavailable || ordered.length >= 256 || (filler || kind === 'filtered_ordered' || !step.allowRepeatedTokens) && ordered.includes(token)} onClick={() => setOrdered((old) => [...old, token])}>{filler ? token.replace(/[_-]+/g, ' ') : <ChcShapeToken token={token} />}</Button>)}</div>}<ol className="mt-3 flex flex-wrap gap-2" aria-label="Your response order">{ordered.map((token, index) => <li key={index}><Button type="button" variant="secondary" disabled={unavailable} aria-label={`Remove position ${index + 1}`} onClick={() => setOrdered((old) => old.filter((_, position) => position !== index))}>{index + 1}. {token === null ? 'Omitted' : filler ? token.replace(/[_-]+/g, ' ') : grid ? `Row ${Math.floor((Number(/^r(\d+)c/.exec(token)?.[1]) || 1))}, column ${Number(/c(\d+)$/.exec(token)?.[1]) || 1}` : <ChcShapeToken token={token} />} ×</Button></li>)}</ol>{kind === 'ordered' && !filler && <Button className="mt-2" type="button" variant="outline" disabled={unavailable || ordered.length >= 256} onClick={() => setOrdered((old) => [...old, null])}>Omit position</Button>}<Button className="mt-2" type="button" variant="ghost" disabled={unavailable || ordered.length === 0} onClick={() => setOrdered([])}>Clear order</Button>{ordered.length > 0 && <Button className="mt-2" type="button" variant="ghost" disabled={unavailable} onClick={() => setOrdered((old) => old.slice(0, -1))}>Undo last</Button>}</div>}
    {(kind === 'cell' || kind === 'cell_set') && <div><p className="text-sm font-medium">{kind === 'cell' ? 'Choose one position' : 'Choose positions, then finish'}</p><div className="mt-3 overflow-x-auto"><div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${step.stimulus?.gridColumns && cellCount % step.stimulus.gridColumns === 0 ? step.stimulus.gridColumns : cellCount}, minmax(44px,1fr))`, minWidth: `${(step.stimulus?.gridColumns && cellCount % step.stimulus.gridColumns === 0 ? step.stimulus.gridColumns : cellCount) * 44}px` }}>{labels?.map((_, index) => { const position = index + 1; return <button key={position} type="button" disabled={unavailable} aria-label={`Position ${position}`} aria-pressed={positions.includes(position)} className={`flex min-h-12 min-w-0 items-center justify-center rounded-lg border p-2 focus-visible:outline-2 focus-visible:outline-teal-800 ${positions.includes(position) ? 'border-teal-800 bg-teal-50' : 'border-slate-200 bg-white'}`} onClick={() => { if (sent.current || unavailable) return; if (kind === 'cell') { setPositions([position]); void answer({ kind: 'cell', position }) } else setPositions((old) => old.includes(position) ? old.filter((item) => item !== position) : [...old, position]) }}>{position}</button> })}</div></div></div>}
    {(kind === 'ordered' || kind === 'filtered_ordered' || kind === 'cell_set') && <Button className="mt-4" type="button" disabled={unavailable || kind === 'ordered' && ordered.length === 0 || filler} onClick={() => { if (kind === 'ordered') void answer({ kind, tokens: ordered }); else if (kind === 'filtered_ordered') void answer({ kind, tokens: ordered.filter((item): item is string => item !== null) }); else void answer({ kind: 'cell_set', positions }) }}>{kind === 'filtered_ordered' && ordered.length === 0 ? 'Finish without selecting tokens' : 'Finish'}</Button>}
    <p role="status" aria-live="polite" className="mt-2 min-h-5 text-sm text-teal-900">{saving || busy && selected ? 'Saving your answer…' : ''}</p>
  </div>
}
