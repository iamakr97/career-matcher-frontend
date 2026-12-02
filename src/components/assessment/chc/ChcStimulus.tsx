import { AssessmentMedia, type MediaReadiness } from '@/components/assessment/AssessmentMedia'
import { chcStimulusMedia } from '@/components/assessment/chc/chc-media'
import type { AssessmentMediaDto, AssessmentPerformanceStepDto } from '@/types/assessment'

interface Props { step: AssessmentPerformanceStepDto; media: AssessmentMediaDto[]; visible: boolean; questionText?: string; mediaAttempt?: number; onMediaAvailability: (id: string, url: string, readiness: MediaReadiness) => void }
const authoredGlyphs: Record<string, string> = { wave: '∿', fork: '⋔', dot_bar: '•━', ring: '○', double_diamond: '◇◇', cross: '✕' }
export const ChcShapeToken = ({ token }: { token: string }) => {
  return token in authoredGlyphs ? <span role="img" aria-label="Study symbol" className="text-3xl leading-none text-blue-700">{authoredGlyphs[token]}</span> : <span className="break-words [overflow-wrap:anywhere]">{token.replace(/[_-]+/g, ' ')}</span>
}
const TokenRow = ({ tokens }: { tokens: string[] }) => <div className="flex flex-wrap justify-center gap-2">{tokens.map((token, index) => <span key={`${index}:${token}`} className="flex min-h-12 min-w-12 items-center justify-center rounded-lg border border-slate-200 px-3 py-2 text-center"><ChcShapeToken token={token} /></span>)}</div>
export const ChcStimulus = ({ step, media, visible, questionText, mediaAttempt = 0, onMediaAvailability }: Props) => {
  if (!visible) return null
  if (step.event === 'hide' || step.event === 'retention' || step.exposureGap) return <div aria-label="Interval before the next part" className="mt-3 flex min-h-32 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-3">{step.exposureGap && step.stimulus?.gridRows && step.stimulus.gridColumns && <div className="grid w-full max-w-[240px] gap-2" style={{ gridTemplateColumns: `repeat(${step.stimulus.gridColumns}, minmax(0,1fr))` }}>{Array.from({ length: step.stimulus.gridRows * step.stimulus.gridColumns }, (_, index) => <span key={index} className="aspect-square rounded-md border-2 border-slate-300 bg-white" />)}</div>}</div>
  if (step.event === 'playback') return null
  if (step.event === 'acknowledgement' && step.questionType === 'ordered_position_sequence' && step.stimulus?.gridRows && step.stimulus.gridColumns && step.stimulus.gridRows * step.stimulus.gridColumns <= 256) {
    const { gridRows: rows, gridColumns: columns } = step.stimulus
    return <div className="mt-3 text-center"><p className="mb-2 text-sm text-slate-600">You will remember positions in a grid.</p><div className="mx-auto grid w-full max-w-[240px] gap-2" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0,1fr))` }}>{Array.from({ length: rows * columns }, (_, index) => <span key={index} className="aspect-square rounded-md border-2 border-slate-300 bg-white" />)}</div></div>
  }
  const s = step.stimulus
  const assets = chcStimulusMedia(step, media)
  const targetAssets = media.filter((item) => !item.optionId && item.role === 'baseline' && (item.mediaType === 'image' || item.mediaType === 'svg'))
  const visibleAssets = assets.filter((item) => item.role !== 'baseline')
  const sampleMedia = step.stimulus?.sampleMedia
  const gridRows = s?.gridRows ?? 0
  const gridColumns = s?.gridColumns ?? 0
  const highlight = step.event === 'study' && s?.highlightOrder?.length === 1 ? s.highlightOrder[0] : undefined
  const study = step.event === 'study'
  const rowA = study && step.phase === 'study_row_A'
  const rowB = study && step.phase === 'study_row_B'
  const currentPhase = ['study', 'cue', 'interference', 'presentation', 'response', 'practice'].includes(step.event)
  if (step.event === 'presentation' && !s?.text && !s?.cue && !s?.candidate && !s?.sample && !s?.sampleMedia && !s?.current && !s?.currentEvent && !s?.cells?.length && !s?.responseCells?.length && !s?.cellMediaRows?.some((row) => row.length > 0) && visibleAssets.length === 0 && targetAssets.length === 0) return <div className="mt-3 min-h-24" />
  const issuedTokens = s?.tokens ?? s?.numberTokens?.map(String) ?? []
  const currentTokens = step.event === 'study' && (step.timing.studyExposureMs !== null || step.timing.perTokenExposureMs !== null) ? issuedTokens.slice(0, 1) : issuedTokens
  const positionClass = s?.position === 'left' ? 'justify-self-start' : s?.position === 'right' ? 'justify-self-end' : 'justify-self-center'
  return <div className={`mt-3 grid min-w-0 gap-3 ${positionClass}`} aria-label="Current activity material">
    {currentPhase && s?.text && s.text.replace(/\s+/g, ' ').trim() !== questionText?.replace(/\s+/g, ' ').trim() && <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{s.text}</p>}
    {currentPhase && s?.cue && visibleAssets.length === 0 && <div className="rounded-xl border border-slate-200 bg-white p-4 text-center font-medium"><ChcShapeToken token={s.cue} /></div>}
    {study && s?.studyText && <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{s.studyText}</p>}
    {currentPhase && s?.currentEvent && <div className="mx-auto grid w-full max-w-xs grid-cols-2 gap-2">{['A', 'B'].includes(s.currentEvent.channel) ? ['A', 'B'].map((channel) => <div key={channel} className="min-h-24 rounded-lg border p-3 text-center"><p className="text-xs text-slate-500">Channel {channel}</p>{s.currentEvent?.channel === channel && <ChcShapeToken token={s.currentEvent.token} />}</div>) : <div className="col-span-2 min-h-24 rounded-lg border p-3 text-center"><p className="text-xs text-slate-500">{s.currentEvent.channel}</p><ChcShapeToken token={s.currentEvent.token} /></div>}</div>}
    {currentPhase && s?.current && !s.currentEvent && assets.length === 0 && <div className="mx-auto flex min-h-28 items-center justify-center rounded-lg border px-5"><ChcShapeToken token={s.current} /></div>}
    {(study || step.event === 'interference' || step.event === 'presentation') && !s?.currentEvent && !s?.current && currentTokens.length > 0 && <div className="min-h-28 content-center"><TokenRow tokens={currentTokens} /></div>}
    {step.event === 'presentation' && assets.length === 0 && s?.cells && s.cells.length > 0 && <div className="min-h-28 content-center"><TokenRow tokens={s.cells} /></div>}
    {step.event === 'presentation' && s?.cellMediaRows?.length && <div className="grid justify-items-center gap-3" aria-label="Pattern choices">{s.cellMediaRows.map((row, rowIndex) => <div key={rowIndex} className="flex flex-wrap justify-center gap-2">{row.map((item, itemIndex) => <div key={`${item.mediaId}:${item.url}:${itemIndex}`} className="flex min-h-16 min-w-16 items-center justify-center rounded-[10px] border border-slate-200 bg-white p-2"><AssessmentMedia media={item} variant="chc-option" alt="Pattern" retryable={false} onAvailability={(_id, _ready, readiness) => onMediaAvailability(item.mediaId, item.url, readiness)} /></div>)}</div>)}</div>}
    {study && highlight && gridRows > 0 && gridColumns > 0 && <div className="mx-auto grid w-full max-w-[240px] gap-2 sm:max-w-[300px]" style={{ gridTemplateColumns: `repeat(${gridColumns}, minmax(0,1fr))` }}>{Array.from({ length: gridRows * gridColumns }, (_, index) => <span key={index} className={`aspect-square rounded-md border-2 ${highlight === `r${Math.floor(index / gridColumns) + 1}c${index % gridColumns + 1}` ? 'border-blue-700 bg-blue-600' : 'border-slate-300 bg-white'}`} />)}</div>}
    {rowA && s?.rowA && <div><p className="mb-2 text-sm font-medium">Row A</p><TokenRow tokens={s.rowA} /></div>}{rowB && s?.rowB && <div><p className="mb-2 text-sm font-medium">Row B</p><TokenRow tokens={s.rowB} /></div>}
    {study && s?.studyPairs && <div className={`grid gap-2 rounded-xl border p-3 ${step.phase === 'study_card_B' ? 'border-dashed border-slate-300' : 'border-slate-200'}`}>{s.studyPairs.map((pair, index) => <div key={index} className="rounded-lg border border-slate-200 p-3"><p className="mb-1 text-xs font-medium text-slate-500">{pair.context ?? 'Study pair'}</p><div className="flex flex-wrap items-center gap-2"><ChcShapeToken token={pair.cue} />{pair.target && <ChcShapeToken token={pair.target} />}{pair.targetSequence && <TokenRow tokens={pair.targetSequence} />}</div></div>)}</div>}
    {study && s?.studyFacts && <div className="grid gap-2">{s.studyFacts.map((fact, index) => <div key={index} className="rounded-lg border p-3 text-sm">{Object.entries(fact).map(([name, value]) => value && <p key={name}><span className="font-medium capitalize">{name}: </span>{value}</p>)}</div>)}</div>}
    {targetAssets.map((item) => <figure key={`target:${item.mediaId}:${item.url}`} className="mx-auto grid justify-items-center gap-1"><figcaption className="text-xs text-slate-600">Target</figcaption><AssessmentMedia media={item} variant="chc-stimulus" alt="Target pattern" retryable={false} onAvailability={(_id, _ready, readiness) => onMediaAvailability(item.mediaId, item.url, readiness)} /></figure>)}
    {assets.length === 0 && ['presentation', 'response', 'practice'].includes(step.event) && s?.sample && <div className="rounded-lg border p-3"><p className="mb-1 text-xs font-medium text-slate-500">Sample</p><ChcShapeToken token={s.sample} /></div>}{assets.length === 0 && ['presentation', 'response', 'practice'].includes(step.event) && s?.candidate && <div className="rounded-lg border p-3"><p className="mb-1 text-xs font-medium text-slate-500">Candidate</p><ChcShapeToken token={s.candidate} /></div>}
    {sampleMedia && (step.event === 'presentation' || !['cell', 'cell_set'].includes(step.responseKind ?? '')) && ['presentation', 'response', 'practice', 'study'].includes(step.event) && <figure className="mx-auto grid justify-items-center gap-1"><figcaption className="text-xs text-slate-600">Sample</figcaption><AssessmentMedia media={sampleMedia} variant="chc-stimulus" alt="Sample pattern" retryable={false} onAvailability={(_id, _ready, readiness) => onMediaAvailability(sampleMedia.mediaId, sampleMedia.url, readiness)} /></figure>}
    {visibleAssets.length > 0 && <div className={`grid w-full max-w-2xl min-w-0 gap-3 ${s?.position === 'left' ? 'justify-items-start' : s?.position === 'right' ? 'justify-items-end' : 'justify-items-center'}`}>{visibleAssets.map((item) => <AssessmentMedia key={`${item.mediaId}:${item.url}:${mediaAttempt}`} media={item} variant="chc-stimulus" alt="Current activity picture" retryable={false} onAvailability={(_id, _ready, readiness) => onMediaAvailability(item.mediaId, item.url, readiness)} />)}</div>}
  </div>
}
