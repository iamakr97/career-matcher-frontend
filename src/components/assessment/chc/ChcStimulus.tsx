import { AssessmentMedia, type MediaReadiness } from '@/components/assessment/AssessmentMedia'
import { chcStimulusMedia } from '@/components/assessment/chc/chc-media'
import type { AssessmentMediaDto, AssessmentPerformanceStepDto } from '@/types/assessment'

interface Props { step: AssessmentPerformanceStepDto; media: AssessmentMediaDto[]; visible: boolean; questionText?: string; mediaAttempt?: number; onMediaAvailability: (id: string, url: string, readiness: MediaReadiness) => void }
const shapes = ['circle', 'square', 'triangle', 'star', 'diamond', 'pentagon', 'hexagon', 'parallelogram']
const authoredGlyphs: Record<string, string> = { wave: '∿', fork: '⋔', dot_bar: '•━', ring: '○', double_diamond: '◇◇', cross: '✕' }
export const supportsChcShapeToken = (token: string): boolean => {
  if (token in authoredGlyphs) return true
  const words = token.toLowerCase().split(/[_\s-]+/)
  return words.filter((word) => shapes.includes(word)).length === 1 && words.every((word) => shapes.includes(word) || ['filled', 'solid', 'black', 'hollow', 'outline', 'empty', 'white', 'dot', 'dots', '1dot', '2dots', '3dots', 'line', 'bar', 'stripe'].includes(word))
}
export const ChcShapeToken = ({ token }: { token: string }) => {
  if (token in authoredGlyphs) return <span role="img" aria-label="Study symbol" className="text-3xl leading-none text-teal-900">{authoredGlyphs[token]}</span>
  const words = token.toLowerCase().split(/[_\s-]+/)
  const shape = words.find((word) => shapes.includes(word))
  const known = supportsChcShapeToken(token)
  const filled = words.some((word) => ['filled', 'solid', 'black'].includes(word))
  const label = token.replace(/[_-]+/g, ' ')
  if (!known) return <span className="break-words [overflow-wrap:anywhere]">{label}</span>
  const outer = shape === 'circle' ? <circle cx="20" cy="20" r="13" /> : shape === 'square' ? <rect x="7" y="7" width="26" height="26" /> : shape === 'triangle' ? <polygon points="20,6 34,32 6,32" /> : shape === 'diamond' ? <polygon points="20,4 36,20 20,36 4,20" /> : shape === 'pentagon' ? <polygon points="20,4 36,15 30,35 10,35 4,15" /> : shape === 'hexagon' ? <polygon points="12,5 28,5 36,20 28,35 12,35 4,20" /> : shape === 'parallelogram' ? <polygon points="12,7 36,7 28,33 4,33" /> : <polygon points="20,3 25,14 37,14 28,22 31,35 20,27 9,35 12,22 3,14 15,14" />
  const dots = words.includes('3dots') ? 3 : words.includes('2dots') ? 2 : words.some((word) => ['dot', 'dots', '1dot'].includes(word)) ? 1 : 0
  return <svg role="img" aria-label="Visual shape" viewBox="0 0 40 40" className="size-9 shrink-0 text-teal-900" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2">{outer}{Array.from({ length: dots }, (_, index) => <circle key={index} cx={20 + (index - (dots - 1) / 2) * 8} cy="20" r="2.5" fill="currentColor" />)}{words.some((word) => ['line', 'bar', 'stripe'].includes(word)) && <line x1="12" y1="20" x2="28" y2="20" strokeWidth="2" />}{words.includes('notch') && <path d="M24 7 L24 14 L31 14" fill="none" />}</svg>
}
const TokenRow = ({ tokens }: { tokens: string[] }) => <div className="flex flex-wrap justify-center gap-2">{tokens.map((token, index) => <span key={`${index}:${token}`} className="flex min-h-12 min-w-12 items-center justify-center rounded-lg border border-slate-200 px-3 py-2 text-center"><ChcShapeToken token={token} /></span>)}</div>
export const ChcStimulus = ({ step, media, visible, questionText, mediaAttempt = 0, onMediaAvailability }: Props) => {
  if (!visible) return null
  if (step.event === 'hide' || step.event === 'retention' || step.exposureGap) return <div aria-label="Interval before the next part" className="mt-3 flex min-h-32 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-3">{step.exposureGap && step.stimulus?.gridRows && step.stimulus.gridColumns && <div className="grid w-full max-w-[240px] gap-2" style={{ gridTemplateColumns: `repeat(${step.stimulus.gridColumns}, minmax(0,1fr))` }}>{Array.from({ length: step.stimulus.gridRows * step.stimulus.gridColumns }, (_, index) => <span key={index} className="aspect-square rounded-md border-2 border-slate-300 bg-white" />)}</div>}</div>
  if (step.event === 'playback') return null
  if (step.event === 'acknowledgement' && step.questionType === 'ordered_position_sequence') {
    const issuedGrid = !!step.stimulus?.gridRows && !!step.stimulus.gridColumns && step.stimulus.gridRows * step.stimulus.gridColumns <= 256
    const rows = issuedGrid ? step.stimulus?.gridRows ?? 3 : 3
    const columns = issuedGrid ? step.stimulus?.gridColumns ?? 3 : 3
    return <div className="mt-3 text-center"><p className="mb-2 text-sm text-slate-600">{issuedGrid ? 'You will remember positions in a grid.' : 'Example grid. The activity may use a different size.'}</p><div className="mx-auto grid w-full max-w-[240px] gap-2" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0,1fr))` }}>{Array.from({ length: rows * columns }, (_, index) => <span key={index} className="aspect-square rounded-md border-2 border-slate-300 bg-white" />)}</div></div>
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
  if (step.event === 'presentation' && !s?.text && !s?.cue && !s?.candidate && !s?.sample && !s?.current && !s?.currentEvent && !s?.cells?.length && !s?.responseCells?.length && visibleAssets.length === 0 && targetAssets.length === 0) return <div className="mt-3 min-h-24" />
  const currentTokens = s?.tokens ?? s?.numberTokens?.map(String) ?? []
  const positionClass = s?.position === 'left' ? 'justify-self-start' : s?.position === 'right' ? 'justify-self-end' : 'justify-self-center'
  return <div className={`mt-3 grid min-w-0 gap-3 ${positionClass}`} aria-label="Current activity material">
    {currentPhase && s?.text && s.text.replace(/\s+/g, ' ').trim() !== questionText?.replace(/\s+/g, ' ').trim() && <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{s.text}</p>}
    {currentPhase && s?.cue && <div className="rounded-xl border border-teal-200 bg-teal-50 p-4 text-center font-medium"><ChcShapeToken token={s.cue} /></div>}
    {study && s?.studyText && <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{s.studyText}</p>}
    {currentPhase && s?.currentEvent && <div className="mx-auto grid w-full max-w-xs grid-cols-2 gap-2">{['A', 'B'].includes(s.currentEvent.channel) ? ['A', 'B'].map((channel) => <div key={channel} className="min-h-24 rounded-lg border p-3 text-center"><p className="text-xs text-slate-500">Channel {channel}</p>{s.currentEvent?.channel === channel && <ChcShapeToken token={s.currentEvent.token} />}</div>) : <div className="col-span-2 min-h-24 rounded-lg border p-3 text-center"><p className="text-xs text-slate-500">{s.currentEvent.channel}</p><ChcShapeToken token={s.currentEvent.token} /></div>}</div>}
    {currentPhase && s?.current && !s.currentEvent && assets.length === 0 && <div className="mx-auto flex min-h-28 items-center justify-center rounded-lg border px-5"><ChcShapeToken token={s.current} /></div>}
    {(study || step.event === 'interference' || step.event === 'presentation') && !s?.currentEvent && !s?.current && currentTokens.length > 0 && <div className="min-h-28 content-center"><TokenRow tokens={currentTokens} /></div>}
    {step.event === 'presentation' && assets.length === 0 && s?.cells && s.cells.length > 0 && <div className="min-h-28 content-center"><TokenRow tokens={s.cells} /></div>}
    {study && highlight && gridRows > 0 && gridColumns > 0 && <div className="mx-auto grid w-full max-w-[240px] gap-2 sm:max-w-[300px]" style={{ gridTemplateColumns: `repeat(${gridColumns}, minmax(0,1fr))` }}>{Array.from({ length: gridRows * gridColumns }, (_, index) => <span key={index} className={`aspect-square rounded-md border-2 ${highlight === `r${Math.floor(index / gridColumns) + 1}c${index % gridColumns + 1}` ? 'border-teal-700 bg-teal-600' : 'border-slate-300 bg-white'}`} />)}</div>}
    {rowA && s?.rowA && <div><p className="mb-2 text-sm font-medium">Row A</p><TokenRow tokens={s.rowA} /></div>}{rowB && s?.rowB && <div><p className="mb-2 text-sm font-medium">Row B</p><TokenRow tokens={s.rowB} /></div>}
    {study && s?.studyPairs && <div className="grid gap-2">{s.studyPairs.map((pair, index) => <div key={index} className="rounded-lg border p-3"><p className="mb-1 text-xs font-medium text-slate-500">{pair.context ?? 'Study pair'}</p><div className="flex flex-wrap items-center gap-2"><ChcShapeToken token={pair.cue} />{pair.target && <ChcShapeToken token={pair.target} />}{pair.targetSequence && <TokenRow tokens={pair.targetSequence} />}</div></div>)}</div>}
    {study && s?.studyFacts && <div className="grid gap-2">{s.studyFacts.map((fact, index) => <div key={index} className="rounded-lg border p-3 text-sm">{Object.entries(fact).map(([name, value]) => value && <p key={name}><span className="font-medium capitalize">{name}: </span>{value}</p>)}</div>)}</div>}
    {targetAssets.map((item) => <figure key={`target:${item.mediaId}:${item.url}`} className="mx-auto grid justify-items-center gap-1"><figcaption className="text-xs text-slate-600">Target</figcaption><AssessmentMedia media={item} variant="chc-stimulus" alt="Target pattern" retryable={false} onAvailability={(_id, _ready, readiness) => onMediaAvailability(item.mediaId, item.url, readiness)} /></figure>)}
    {assets.length === 0 && ['presentation', 'response', 'practice'].includes(step.event) && s?.sample && <div className="rounded-lg border p-3"><p className="mb-1 text-xs font-medium text-slate-500">Sample</p><ChcShapeToken token={s.sample} /></div>}{assets.length === 0 && ['presentation', 'response', 'practice'].includes(step.event) && s?.candidate && <div className="rounded-lg border p-3"><p className="mb-1 text-xs font-medium text-slate-500">Candidate</p><ChcShapeToken token={s.candidate} /></div>}
    {sampleMedia && !['cell', 'cell_set'].includes(step.responseKind ?? '') && ['presentation', 'response', 'practice', 'study'].includes(step.event) && <figure className="mx-auto grid justify-items-center gap-1"><figcaption className="text-xs text-slate-600">Sample</figcaption><AssessmentMedia media={sampleMedia} variant="chc-stimulus" alt="Sample pattern" retryable={false} onAvailability={(_id, _ready, readiness) => onMediaAvailability(sampleMedia.mediaId, sampleMedia.url, readiness)} /></figure>}
    {visibleAssets.length > 0 && <div className="mx-auto grid w-full max-w-2xl min-w-0 justify-items-center gap-3">{visibleAssets.map((item) => <AssessmentMedia key={`${item.mediaId}:${item.url}:${mediaAttempt}`} media={item} variant="chc-stimulus" alt="Current activity picture" retryable={false} onAvailability={(_id, _ready, readiness) => onMediaAvailability(item.mediaId, item.url, readiness)} />)}</div>}
  </div>
}
