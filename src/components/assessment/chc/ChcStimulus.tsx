import { AssessmentMedia, type MediaReadiness } from '@/components/assessment/AssessmentMedia'
import { chcStimulusMedia } from '@/components/assessment/chc/chc-media'
import type { AssessmentMediaDto, AssessmentPerformanceStepDto } from '@/types/assessment'

interface Props { step: AssessmentPerformanceStepDto; media: AssessmentMediaDto[]; visible: boolean; questionText?: string; mediaAttempt?: number; onMediaAvailability: (id: string, url: string, readiness: MediaReadiness) => void }
const authoredGlyphs: Record<string, string> = { wave: '∿', fork: '⋔', dot_bar: '•━', ring: '○', double_diamond: '◇◇', cross: '✕' }
export const chcTokenCanRender = (token: string, step?: AssessmentPerformanceStepDto) => {
  if (step?.stimulus?.tokenBindings?.some((item) => item.token === token)) return true
  if (token in authoredGlyphs) return true
  if (step?.stimulus?.tokenMedia) return false
  if (step && ['picture_pattern_selection', 'shape_spatial', 'learn_remember'].includes(step.responseFamily) && (token.includes('_') || /\.(?:svg|png|jpe?g|webp)$/i.test(token))) return false
  return !!token.trim()
}
export const ChcShapeToken = ({ token, step, onMediaAvailability }: { token: string; step?: AssessmentPerformanceStepDto; onMediaAvailability?: Props['onMediaAvailability'] }) => {
  const binding = step?.stimulus?.tokenBindings?.find((item) => item.token === token)
  if (binding) return <AssessmentMedia media={binding.media} variant="chc-option" alt="" retryable={false} onAvailability={(_id, _ready, readiness) => onMediaAvailability?.(binding.media.mediaId, binding.media.url, readiness)} />
  if (token in authoredGlyphs) return <span role="img" aria-label="Study symbol" className="text-3xl leading-none text-blue-700">{authoredGlyphs[token]}</span>
  return chcTokenCanRender(token, step) ? <span className="break-words [overflow-wrap:anywhere]">{token}</span> : null
}
const TokenRow = ({ tokens, step, onMediaAvailability }: { tokens: string[]; step: AssessmentPerformanceStepDto; onMediaAvailability: Props['onMediaAvailability'] }) => <div className="token-row">{tokens.map((token, index) => <span key={`${index}:${token}`} className="shape-token"><ChcShapeToken token={token} step={step} onMediaAvailability={onMediaAvailability} /></span>)}</div>
export const ChcStimulus = ({ step, media, visible, questionText, mediaAttempt = 0, onMediaAvailability }: Props) => {
  if (!visible) return null
  if (step.event === 'hide' || step.event === 'retention' || step.exposureGap) return step.exposureGap && step.stimulus?.gridRows && step.stimulus.gridColumns ? <div className="mt-3 grid w-full min-w-0 gap-3" aria-label="Interval before the next part"><div className="recall-grid" style={{ gridTemplateColumns: `repeat(${step.stimulus.gridColumns}, minmax(0,1fr))` }}>{Array.from({ length: step.stimulus.gridRows * step.stimulus.gridColumns }, (_, index) => <span key={index} className="cell" />)}</div></div> : ['visual_memory', 'sequence_memory', 'learn_retain_retrieve'].includes(step.taskMode) ? <div className="chc-visual-interval" aria-label="Stimulus concealed" /> : null
  if (step.event === 'playback') return null
  if (step.event === 'acknowledgement' && step.questionType === 'ordered_position_sequence' && step.stimulus?.gridRows && step.stimulus.gridColumns && step.stimulus.gridRows * step.stimulus.gridColumns <= 256) {
    const { gridRows: rows, gridColumns: columns } = step.stimulus
    return <div className="mt-3 text-center"><p className="mb-2 text-sm text-slate-600">You will remember positions in a grid.</p><div className="mx-auto grid w-full max-w-[240px] gap-2" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0,1fr))` }}>{Array.from({ length: rows * columns }, (_, index) => <span key={index} className="aspect-square rounded-md border-2 border-slate-300 bg-white" />)}</div></div>
  }
  const s = step.stimulus
  const assets = chcStimulusMedia(step, media)
  const targetAssets = media.filter((item) => !item.optionId && item.role === 'baseline' && (item.mediaType === 'image' || item.mediaType === 'svg'))
  const boundTokenAssets = new Set(s?.tokenBindings?.map((binding) => `${binding.media.mediaId}:${binding.media.url}`) ?? [])
  const visibleAssets = assets.filter((item) => item.role !== 'baseline' && !boundTokenAssets.has(`${item.mediaId}:${item.url}`))
  const sampleMedia = step.stimulus?.sampleMedia
  const gridRows = s?.gridRows ?? 0
  const gridColumns = s?.gridColumns ?? 0
  const highlight = step.event === 'study' && s?.highlightOrder?.length === 1 ? s.highlightOrder[0] : undefined
  const study = step.event === 'study'
  const rowA = study && step.phase === 'study_row_A'
  const rowB = study && step.phase === 'study_row_B'
  const currentPhase = ['study', 'cue', 'interference', 'presentation', 'response', 'practice'].includes(step.event)
  if (step.event === 'presentation' && !s?.text && !s?.cue && !s?.candidate && !s?.sample && !s?.sampleMedia && !s?.current && !s?.currentEvent && !s?.cells?.length && !s?.responseCells?.length && !s?.cellMediaRows?.some((row) => row.length > 0) && visibleAssets.length === 0 && targetAssets.length === 0) return null
  const issuedTokens = s?.tokens ?? s?.numberTokens?.map(String) ?? []
  const currentTokens = step.event === 'study' && (step.timing.studyExposureMs !== null || step.timing.perTokenExposureMs !== null) ? issuedTokens.slice(0, 1) : issuedTokens
  const hasContent = !!(currentPhase && (s?.text && s.text.replace(/\s+/g, ' ').trim() !== questionText?.replace(/\s+/g, ' ').trim() || s?.cue && visibleAssets.length === 0 && chcTokenCanRender(s.cue, step) || s?.currentEvent || s?.current && visibleAssets.length === 0) || study && (s?.studyText || s?.studyPairs?.length && visibleAssets.length === 0 || s?.studyFacts?.length || highlight || rowA && s?.rowA?.length || rowB && s?.rowB?.length) || (study || step.event === 'interference' || step.event === 'presentation') && currentTokens.length || step.event === 'presentation' && (s?.cells?.length || s?.cellMediaRows?.length) || targetAssets.length || visibleAssets.length || sampleMedia || assets.length === 0 && ['presentation', 'response', 'practice'].includes(step.event) && (s?.sample || s?.candidate))
  if (!hasContent) return null
  return <div className="mt-3 grid w-full min-w-0 gap-3" aria-label="Current activity material">
    {currentPhase && s?.text && s.text.replace(/\s+/g, ' ').trim() !== questionText?.replace(/\s+/g, ' ').trim() && <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{s.text}</p>}
    {currentPhase && s?.cue && visibleAssets.length === 0 && chcTokenCanRender(s.cue, step) && <div className="rounded-xl border border-slate-200 bg-white p-4 text-center font-medium"><ChcShapeToken token={s.cue} step={step} onMediaAvailability={onMediaAvailability} /></div>}
    {study && s?.studyText && <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{s.studyText}</p>}
    {currentPhase && s?.currentEvent && <div className="channel-grid">{['A', 'B'].includes(s.currentEvent.channel) ? ['A', 'B'].map((channel) => <div key={channel} className="channel"><h3>Row {channel}</h3>{s.currentEvent?.channel === channel && <span className="shape-token"><ChcShapeToken token={s.currentEvent.token} step={step} onMediaAvailability={onMediaAvailability} /></span>}</div>) : <div className="channel"><h3>{s.currentEvent.channel}</h3><span className="shape-token"><ChcShapeToken token={s.currentEvent.token} step={step} onMediaAvailability={onMediaAvailability} /></span></div>}</div>}
    {currentPhase && s?.current && !s.currentEvent && visibleAssets.length === 0 && <div className="focus-stage"><span className="shape-token"><ChcShapeToken token={s.current} step={step} onMediaAvailability={onMediaAvailability} /></span></div>}
    {(study || step.event === 'interference' || step.event === 'presentation') && !s?.currentEvent && !s?.current && currentTokens.length > 0 && <div className={study && currentTokens.length === 1 ? 'focus-stage' : 'min-h-28 content-center'}><TokenRow tokens={currentTokens} step={step} onMediaAvailability={onMediaAvailability} /></div>}
    {step.event === 'presentation' && assets.length === 0 && s?.cells && s.cells.length > 0 && <div className="min-h-28 content-center"><TokenRow tokens={s.cells} step={step} onMediaAvailability={onMediaAvailability} /></div>}
    {step.event === 'presentation' && s?.cellMediaRows?.length && <div className="grid justify-items-center gap-3" aria-label="Pattern choices">{s.cellMediaRows.map((row, rowIndex) => <div key={rowIndex} className="flex flex-wrap justify-center gap-2">{row.map((item, itemIndex) => <div key={`${item.mediaId}:${item.url}:${itemIndex}`} className="flex min-h-16 min-w-16 items-center justify-center rounded-[10px] border border-slate-200 bg-white p-2"><AssessmentMedia media={item} variant="chc-option" alt="Pattern" retryable={false} onAvailability={(_id, _ready, readiness) => onMediaAvailability(item.mediaId, item.url, readiness)} /></div>)}</div>)}</div>}
    {study && highlight && gridRows > 0 && gridColumns > 0 && <div className="recall-grid" style={{ gridTemplateColumns: `repeat(${gridColumns}, minmax(0,1fr))` }}>{Array.from({ length: gridRows * gridColumns }, (_, index) => <span key={index} className={`cell ${highlight === `r${Math.floor(index / gridColumns) + 1}c${index % gridColumns + 1}` ? 'active' : ''}`} />)}</div>}
    {rowA && s?.rowA && <div><p className="mb-2 text-sm font-medium">Row A</p><TokenRow tokens={s.rowA} step={step} onMediaAvailability={onMediaAvailability} /></div>}{rowB && s?.rowB && <div><p className="mb-2 text-sm font-medium">Row B</p><TokenRow tokens={s.rowB} step={step} onMediaAvailability={onMediaAvailability} /></div>}
    {study && s?.studyPairs && visibleAssets.length === 0 && <div className="study-pairs">{s.studyPairs.map((pair, index) => <div key={index} className={`pair ${step.phase === 'study_card_B' ? 'border-dashed' : ''}`}>{pair.context && <p className="small">{pair.context}</p>}<ChcShapeToken token={pair.cue} step={step} onMediaAvailability={onMediaAvailability} />{pair.target && <ChcShapeToken token={pair.target} step={step} onMediaAvailability={onMediaAvailability} />}{pair.targetSequence && <TokenRow tokens={pair.targetSequence} step={step} onMediaAvailability={onMediaAvailability} />}</div>)}</div>}
    {study && s?.studyFacts && <div className="grid gap-2">{s.studyFacts.map((fact, index) => <div key={index} className="rounded-lg border p-3 text-sm">{Object.entries(fact).map(([name, value]) => value && <p key={name}><span className="font-medium capitalize">{name}: </span>{value}</p>)}</div>)}</div>}
    {targetAssets.map((item) => <figure key={`target:${item.mediaId}:${item.url}`} className="mx-auto grid w-full max-w-[850px] justify-items-center gap-1"><figcaption className="text-xs text-slate-600">Target</figcaption><AssessmentMedia media={item} variant="chc-stimulus" alt="Target pattern" retryable={false} onAvailability={(_id, _ready, readiness) => onMediaAvailability(item.mediaId, item.url, readiness)} /></figure>)}
    {assets.length === 0 && ['presentation', 'response', 'practice'].includes(step.event) && s?.sample && <div className="rounded-lg border p-3"><p className="mb-1 text-xs font-medium text-slate-500">Sample</p><ChcShapeToken token={s.sample} step={step} onMediaAvailability={onMediaAvailability} /></div>}{assets.length === 0 && ['presentation', 'response', 'practice'].includes(step.event) && s?.candidate && <div className="rounded-lg border p-3"><p className="mb-1 text-xs font-medium text-slate-500">Candidate</p><ChcShapeToken token={s.candidate} step={step} onMediaAvailability={onMediaAvailability} /></div>}
    {sampleMedia && (step.event === 'presentation' || !['cell', 'cell_set'].includes(step.responseKind ?? '')) && ['presentation', 'response', 'practice', 'study'].includes(step.event) && <figure className="mx-auto grid w-full max-w-[850px] justify-items-center gap-1"><figcaption className="text-xs text-slate-600">Sample</figcaption><AssessmentMedia media={sampleMedia} variant="chc-stimulus" alt="Sample pattern" retryable={false} onAvailability={(_id, _ready, readiness) => onMediaAvailability(sampleMedia.mediaId, sampleMedia.url, readiness)} /></figure>}
    {visibleAssets.length > 0 && <div className={step.event === 'study' ? 'focus-stage' : step.event === 'cue' || step.event === 'response' || step.event === 'practice' ? 'stimulus compact' : 'stimulus'} style={{ justifyItems: s?.position === 'left' ? 'start' : s?.position === 'right' ? 'end' : 'center' }}>{visibleAssets.map((item) => <AssessmentMedia key={`${item.mediaId}:${item.url}:${mediaAttempt}`} media={item} variant="chc-stimulus" position={s?.position === 'left' || s?.position === 'right' ? s.position : 'center'} alt="Current activity picture" retryable={false} onAvailability={(_id, _ready, readiness) => onMediaAvailability(item.mediaId, item.url, readiness)} />)}</div>}
  </div>
}
