import { useEffect, useState } from 'react'
import { AssessmentMedia, type MediaReadiness } from '@/components/assessment/AssessmentMedia'
import { PisaCanvas } from '@/components/assessment/pisa/PisaCanvas'
import { PisaEditorFooter, useEditorHistory } from '@/components/assessment/pisa/PisaEditorShared'
import type { PisaEditorProps } from '@/components/assessment/pisa/PisaEditorShared'
import { Button } from '@/components/ui/button'
import { safeMediaUrl } from '@/lib/assessment-contract'
import type { AssessmentMediaDto } from '@/types/assessment'
import type { PisaComicPanel, PisaPlacedPiece, PisaResponse } from '@/types/pisa-assessment'

const VisualFailure = ({ failed, busy, locked, onRetry, onCheck, onReport }: { failed: boolean; busy: boolean; locked: boolean; onRetry: () => void; onCheck: () => void; onReport?: () => void }) => failed && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive"><span>Required artwork could not be loaded.</span><Button type="button" variant="outline" disabled={busy || locked} onClick={onRetry}>Retry artwork</Button><Button type="button" variant="outline" disabled={busy} onClick={onCheck}>Check current state</Button>{onReport && <Button type="button" variant="outline" disabled={busy || locked} onClick={onReport}>Report technical problem</Button>}</div>
const HistoryButtons = ({ editor, history, disabled }: { editor: { allowedActions: readonly string[] }; history: { undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean }; disabled: boolean }) => <div className="flex gap-2">{editor.allowedActions.includes('undo') && <Button type="button" variant="outline" disabled={disabled || !history.canUndo} onClick={history.undo}>Undo</Button>}{editor.allowedActions.includes('redo') && <Button type="button" variant="outline" disabled={disabled || !history.canRedo} onClick={history.redo}>Redo</Button>}</div>
const report = (onOperation: PisaEditorProps<'sign_asset_palette_v1'>['onOperation']) => { void onOperation({ operation: 'interrupt', reason: 'Issued activity cannot be completed', observation: { technicalEvents: ['media_load_failed'] } }) }
const useMediaSize = (media: AssessmentMediaDto | undefined): { width: number; height: number } | null => {
  const url = media?.url
  const fallbackUrl = media?.fallback?.url
  const binding = `${url ?? ''}:${fallbackUrl ?? ''}`
  const [state, setState] = useState<{ binding: string; size: { width: number; height: number } | null }>({ binding, size: null })
  useEffect(() => {
    if (!url || !safeMediaUrl(url)) return
    let alive = true
    const handles: HTMLImageElement[] = []
    const load = (url: string, fallback: boolean) => {
      const image = new Image()
      handles.push(image)
      image.onload = () => { if (alive) setState({ binding, size: { width: image.naturalWidth, height: image.naturalHeight } }) }
      image.onerror = () => { if (alive && !fallback && fallbackUrl && safeMediaUrl(fallbackUrl)) load(fallbackUrl, true) }
      image.src = url
    }
    load(url, false)
    return () => { alive = false; for (const image of handles) { image.onload = null; image.onerror = null } }
  }, [url, fallbackUrl, binding])
  return state.binding === binding ? state.size : null
}

export const PisaSignEditor = ({ editor, draft, resources, blocked, busy, locked, onOperation, onCheck, canInterrupt }: PisaEditorProps<'sign_asset_palette_v1'>) => {
  const history = useEditorHistory<PisaPlacedPiece[]>(draft?.variant === 'sign_asset_palette_v1' ? draft.sign.objects : [])
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [ready, setReady] = useState(false)
  const unavailable = blocked || failed || !ready || resources.palettes.size !== editor.pieces.length
  const output: PisaResponse = { variant: 'sign_asset_palette_v1', sign: { objects: history.present } }
  return <div className="grid gap-4"><VisualFailure failed={failed} busy={busy} locked={locked} onRetry={() => { setReady(false); setRetry((old) => old + 1) }} onCheck={onCheck} onReport={canInterrupt ? () => report(onOperation) : undefined} /><PisaCanvas key={retry} label="Your sign" width={editor.editableCanvas.width} height={editor.editableCanvas.height} objects={history.present} pieces={editor.pieces} palette={resources.palettes} allowedActions={editor.allowedActions} disabled={unavailable || busy || locked} onChange={history.commit} onMediaFailure={() => setFailed(true)} onReadiness={(value) => { setReady(value); if (value) setFailed(false) }} /><HistoryButtons editor={editor} history={history} disabled={unavailable || busy || locked} /><PisaEditorFooter output={output} editor={editor} blocked={unavailable} busy={busy} locked={locked} onOperation={onOperation} onCheck={onCheck} /></div>
}

export const PisaRoomLayoutEditor = ({ editor, draft, resources, blocked, busy, locked, onOperation, onCheck, canInterrupt }: PisaEditorProps<'paired_visual_layout_v1'>) => {
  const background = resources.stimulus.length === 1 ? resources.stimulus[0] : undefined
  const size = useMediaSize(background)
  const initial: [PisaPlacedPiece[], PisaPlacedPiece[]] = draft?.variant === 'paired_visual_layout_v1' ? [draft.layouts[0].objects, draft.layouts[1].objects] : [[], []]
  const history = useEditorHistory(initial)
  const [failedBoards, setFailedBoards] = useState<[boolean, boolean]>([false, false])
  const failed = failedBoards.some(Boolean)
  const [retry, setRetry] = useState(0)
  const [ready, setReady] = useState<[boolean, boolean]>([false, false])
  const unavailable = blocked || failed || !ready.every(Boolean) || !background || !size || resources.palettes.size !== editor.pieces.length
  const output: PisaResponse = { variant: 'paired_visual_layout_v1', layouts: [{ objects: history.present[0] }, { objects: history.present[1] }] }
  const update = (index: 0 | 1, objects: PisaPlacedPiece[]) => history.commit(index === 0 ? [objects, history.present[1]] : [history.present[0], objects])
  return <div className="grid gap-4"><VisualFailure failed={failed} busy={busy} locked={locked} onRetry={() => { setRetry((old) => old + 1); setFailedBoards([false, false]); setReady([false, false]) }} onCheck={onCheck} onReport={canInterrupt ? () => report(onOperation) : undefined} />{!background && <p role="alert">The original room scene is unavailable.</p>}{size && background && <div className="grid gap-4 lg:grid-cols-2">{([0, 1] as const).map((index) => <PisaCanvas key={`${retry}:${index}`} label={`Idea ${index + 1}`} width={size.width} height={size.height} objects={history.present[index]} pieces={editor.pieces} palette={resources.palettes} allowedActions={editor.allowedActions} lockedBackground={background} disabled={!!unavailable || busy || locked} onChange={(objects) => update(index, objects)} onMediaFailure={() => setFailedBoards((old) => index === 0 ? [true, old[1]] : [old[0], true])} onReadiness={(value) => { setReady((old) => { if (old[index] === value) return old; return index === 0 ? [value, old[1]] : [old[0], value] }); if (value) setFailedBoards((old) => index === 0 ? [false, old[1]] : [old[0], false]) }} />)}</div>}{editor.lockedLayers.length > 0 && <p className="text-sm text-slate-600">Fixed parts: {editor.lockedLayers.join(', ')}</p>}<HistoryButtons editor={editor} history={history} disabled={!!unavailable || busy || locked} /><PisaEditorFooter output={output} editor={editor} blocked={!!unavailable} busy={busy} locked={locked} onOperation={onOperation} onCheck={onCheck} /></div>
}

export const PisaComicEditor = ({ editor, draft, resources, blocked, busy, locked, onOperation, onCheck, canInterrupt }: PisaEditorProps<'comic_locked_panels_v1'>) => {
  const initial: [PisaComicPanel, PisaComicPanel] = draft?.variant === 'comic_locked_panels_v1' ? draft.panels : [{ index: 3, objects: [], actions: [] }, { index: 4, objects: [], actions: [] }]
  const history = useEditorHistory(initial)
  const [actor, setActor] = useState<[string, string]>(['', ''])
  const [action, setAction] = useState<[string, string]>(['', ''])
  const [target, setTarget] = useState<[string, string]>(['', ''])
  const [shortLine, setShortLine] = useState(draft?.variant === 'comic_locked_panels_v1' ? draft.shortLine ?? '' : '')
  const [failedBoards, setFailedBoards] = useState<[boolean, boolean]>([false, false])
  const failed = failedBoards.some(Boolean)
  const [retry, setRetry] = useState(0)
  const [ready, setReady] = useState<[boolean, boolean]>([false, false])
  const [referenceStatus, setReferenceStatus] = useState<[MediaReadiness, MediaReadiness]>(['loading', 'loading'])
  const lockedPanels = resources.stimulus.slice(0, 2)
  const referenceFailed = referenceStatus.includes('failed')
  const unavailable = blocked || failed || !ready.every(Boolean) || !referenceStatus.every((status) => status === 'ready') || resources.stimulus.length !== 2 || resources.palettes.size !== editor.pieces.length
  const output: PisaResponse = { variant: 'comic_locked_panels_v1', panels: history.present, ...(editor.shortLineLimit && shortLine ? { shortLine } : {}) }
  const update = (index: 0 | 1, panel: PisaComicPanel) => history.commit(index === 0 ? [panel, history.present[1]] : [history.present[0], panel])
  const objectsChanged = (index: 0 | 1, objects: PisaPlacedPiece[]) => update(index, { ...history.present[index], objects, actions: history.present[index].actions.filter((item) => objects.some((object) => object.instanceId === item.actorInstanceId) && (!item.targetInstanceId || objects.some((object) => object.instanceId === item.targetInstanceId))) })
  const addAction = (index: 0 | 1) => {
    if (unavailable || busy || locked || !actor[index] || !action[index]) return
    const objects = history.present[index].objects
    if (!editor.actions?.includes(action[index]) || !objects.some((item) => item.instanceId === actor[index]) || target[index] && !objects.some((item) => item.instanceId === target[index])) return
    update(index, { ...history.present[index], actions: [...history.present[index].actions, { actorInstanceId: actor[index], action: action[index], ...(target[index] ? { targetInstanceId: target[index] } : {}) }] })
  }
  return <div className="grid gap-4"><VisualFailure failed={failed || referenceFailed} busy={busy} locked={locked} onRetry={() => { setRetry((old) => old + 1); setReferenceStatus(['loading', 'loading']); setFailedBoards([false, false]); setReady([false, false]) }} onCheck={onCheck} onReport={canInterrupt ? () => report(onOperation) : undefined} /><div className="grid gap-4 lg:grid-cols-2">{lockedPanels.map((media, index) => <div key={`${media.mediaId}:${retry}`} className="grid gap-2 rounded-xl border border-slate-200 p-3"><h3 className="font-semibold">Panel {index + 1} · Original</h3><AssessmentMedia media={media} variant="activity" onAvailability={(_, _ready, status) => setReferenceStatus((old) => index === 0 ? [status, old[1]] : [old[0], status])} retryDisabled={busy || locked} /></div>)}{([0, 1] as const).map((index) => <div key={index} className="grid gap-3"><PisaCanvas key={`${retry}:${index}`} label={`Panel ${index + 3}`} width={400} height={240} objects={history.present[index].objects} pieces={editor.pieces} palette={resources.palettes} allowedActions={editor.allowedActions} disabled={unavailable || busy || locked} onChange={(objects) => objectsChanged(index, objects)} onMediaFailure={() => setFailedBoards((old) => index === 0 ? [true, old[1]] : [old[0], true])} onReadiness={(value) => { setReady((old) => { if (old[index] === value) return old; return index === 0 ? [value, old[1]] : [old[0], value] }); if (value) setFailedBoards((old) => index === 0 ? [false, old[1]] : [old[0], false]) }} /><fieldset disabled={unavailable || busy || locked} className="grid gap-2 rounded-xl border border-slate-200 p-3"><legend className="font-medium">Panel {index + 3} actions</legend><label className="grid gap-1 text-sm">Actor<select className="min-h-11 rounded-lg border px-3" value={actor[index]} onChange={(event) => setActor((old) => index === 0 ? [event.target.value, old[1]] : [old[0], event.target.value])}><option value="">Choose actor</option>{history.present[index].objects.map((object) => <option key={object.instanceId} value={object.instanceId}>{editor.pieces.find((piece) => piece.key === object.pieceKey)?.label ?? object.pieceKey}</option>)}</select></label><label className="grid gap-1 text-sm">Action<select className="min-h-11 rounded-lg border px-3" value={action[index]} onChange={(event) => setAction((old) => index === 0 ? [event.target.value, old[1]] : [old[0], event.target.value])}><option value="">Choose action</option>{editor.actions?.map((item) => <option key={item} value={item}>{item.replaceAll('_', ' ')}</option>)}</select></label><label className="grid gap-1 text-sm">Target<select className="min-h-11 rounded-lg border px-3" value={target[index]} onChange={(event) => setTarget((old) => index === 0 ? [event.target.value, old[1]] : [old[0], event.target.value])}><option value="">No target</option>{history.present[index].objects.map((object) => <option key={object.instanceId} value={object.instanceId}>{editor.pieces.find((piece) => piece.key === object.pieceKey)?.label ?? object.pieceKey}</option>)}</select></label><Button type="button" variant="outline" disabled={!actor[index] || !action[index]} onClick={() => addAction(index)}>Add action</Button>{history.present[index].actions.map((item, actionIndex) => <div key={actionIndex} className="flex items-center gap-2 text-sm"><span className="flex-1">{item.action.replaceAll('_', ' ')}</span><Button type="button" variant="ghost" onClick={() => update(index, { ...history.present[index], actions: history.present[index].actions.filter((_, row) => row !== actionIndex) })}>Remove</Button></div>)}</fieldset></div>)}</div>{editor.shortLineLimit && editor.shortLineLimit > 0 && <label className="grid gap-1 text-sm">Optional short line<input className="min-h-11 rounded-lg border px-3" value={shortLine} maxLength={editor.shortLineLimit} disabled={unavailable || busy || locked} onChange={(event) => setShortLine(event.target.value)} /></label>}<HistoryButtons editor={editor} history={history} disabled={unavailable || busy || locked} /><PisaEditorFooter output={output} editor={editor} blocked={unavailable} busy={busy} locked={locked} onOperation={onOperation} onCheck={onCheck} /></div>
}

export const PisaPosterEditor = ({ editor, draft, resources, blocked, busy, locked, onOperation, onCheck, canInterrupt }: PisaEditorProps<'poster_template_v1'>) => {
  const template = resources.posterTemplate
  const history = useEditorHistory<PisaPlacedPiece[]>(draft?.variant === 'poster_template_v1' ? draft.final.objects : template?.objects ?? [])
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [ready, setReady] = useState(false)
  const [baselineStatus, setBaselineStatus] = useState<MediaReadiness>('loading')
  const baselineReady = baselineStatus === 'ready'
  const unavailable = blocked || failed || !ready || !baselineReady || !template || !resources.baseline || resources.palettes.size !== editor.pieces.length
  const output: PisaResponse = { variant: 'poster_template_v1', final: { objects: history.present } }
  return <div className="grid gap-4"><VisualFailure failed={failed || baselineStatus === 'failed'} busy={busy} locked={locked} onRetry={() => { setRetry((old) => old + 1); setBaselineStatus('loading'); setReady(false) }} onCheck={onCheck} onReport={canInterrupt ? () => report(onOperation) : undefined} />{resources.baseline && <div className="grid gap-2 rounded-xl border border-slate-200 p-3"><h3 className="font-semibold">Original poster</h3><AssessmentMedia key={`${resources.baseline.mediaId}:${retry}`} media={resources.baseline} variant="activity" onAvailability={(_, _ready, status) => setBaselineStatus(status)} retryDisabled={busy || locked} /></div>}{template && <PisaCanvas key={retry} label="Your poster" width={template.canvas.width} height={template.canvas.height} objects={history.present} pieces={editor.pieces} palette={resources.palettes} allowedActions={editor.allowedActions} protectedTextNodes={template.protectedTextNodes} disabled={!!unavailable || busy || locked} onChange={history.commit} onMediaFailure={() => setFailed(true)} onReadiness={(value) => { setReady(value); if (value) setFailed(false) }} />}<HistoryButtons editor={editor} history={history} disabled={!!unavailable || busy || locked} /><PisaEditorFooter output={output} editor={editor} blocked={!!unavailable} busy={busy} locked={locked} onOperation={onOperation} onCheck={onCheck} /></div>
}
