import { useEffect, useMemo, useState } from 'react'
import { AssessmentMedia } from '@/components/assessment/AssessmentMedia'
import { PisaMeaningEditor } from '@/components/assessment/pisa/PisaMeaningEditor'
import { PisaComicEditor, PisaPosterEditor, PisaRoomLayoutEditor, PisaSignEditor } from '@/components/assessment/pisa/PisaCanvasEditors'
import { PisaCausalEditor, PisaClothEditor, PisaGeneralExperimentEditor, PisaStoryRevisionEditor } from '@/components/assessment/pisa/PisaReasoningEditors'
import { PisaInvestigationEditor, PisaResourceReturnEditor, PisaScheduleEditor, PisaSocialFlowEditor, PisaSpacePlanner } from '@/components/assessment/pisa/PisaPlanEditors'
import { parsePosterBaseline, resolvePisaResources, validScheduleBaseline } from '@/components/assessment/pisa/pisa-resources'
import type { PisaNormalizedPosterBaseline } from '@/components/assessment/pisa/pisa-resources'
import { safeMediaUrl } from '@/lib/assessment-contract'
import { Button } from '@/components/ui/button'
import type { OperationOutcome } from '@/hooks/useAssessmentSession'
import type { AssessmentConstructedInteractionDto, AssessmentOperationIntent, AssessmentQuestionDto } from '@/types/assessment'

interface Props {
  question: AssessmentQuestionDto
  interaction: AssessmentConstructedInteractionDto
  busy: boolean
  locked: boolean
  onOperation: (intent: AssessmentOperationIntent) => Promise<OperationOutcome>
  onCheck: () => void
}
export const PisaQuestion = ({ question, interaction, busy, locked, onOperation, onCheck }: Props) => {
  const issuedResources = useMemo(() => resolvePisaResources(question, interaction.editor), [question, interaction.editor])
  const [posterTemplate, setPosterTemplate] = useState<PisaNormalizedPosterBaseline | null>(null)
  const resources = { ...issuedResources, posterTemplate }
  const [templateStatus, setTemplateStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [templateAttempt, setTemplateAttempt] = useState(0)
  const [knownDraft, setKnownDraft] = useState(() => JSON.stringify(interaction.draft))
  const [draftEpoch, setDraftEpoch] = useState(0)
  const serverDraft = JSON.stringify(interaction.draft)
  const showLoadDraft = question.currentStep === 'editor' && serverDraft !== knownDraft && !busy && !locked
  const loadDraft = () => { setKnownDraft(serverDraft); setDraftEpoch((old) => old + 1) }
  const editorNotice = showLoadDraft && <div className="rounded-lg border border-teal-200 bg-teal-50 p-3 text-sm"><p>A newer saved draft is available for this activity.</p><Button type="button" variant="outline" className="mt-2" onClick={loadDraft}>Load saved draft</Button></div>
  const editorOperation = async (intent: AssessmentOperationIntent): Promise<OperationOutcome> => {
    const result = await onOperation(intent)
    if (result === 'accepted' && intent.operation === 'draft') setKnownDraft(JSON.stringify(intent.response.output))
    return result
  }
  useEffect(() => {
    const editor = interaction.editor
    if (editor.variant !== 'poster_template_v1' && editor.variant !== 'timed_allocation_template_v1') { setTemplateStatus('ready'); return }
    const url = editor.baselineTemplateUrl
    if (!url) { setTemplateStatus(editor.variant === 'poster_template_v1' ? 'failed' : 'ready'); return }
    if (!safeMediaUrl(url)) { setTemplateStatus('failed'); return }
    const controller = new AbortController()
    setTemplateStatus('loading')
    const load = async () => {
      try {
        const response = await fetch(url, { method: 'GET', credentials: 'omit', redirect: 'error', signal: controller.signal })
        if (!response.ok || Number(response.headers.get('content-length') ?? 0) > 131072) throw new Error('template_unavailable')
        const text = await response.text()
        if (new TextEncoder().encode(text).length > 131072) throw new Error('template_too_large')
        const parsed: unknown = JSON.parse(text)
        const poster = editor.variant === 'poster_template_v1' ? parsePosterBaseline(parsed, editor, question.questionId) : null
        const valid = editor.variant === 'poster_template_v1' ? !!poster : validScheduleBaseline(parsed, editor, question.questionId)
        if (!valid) throw new Error('template_invalid')
        if (!controller.signal.aborted) { setPosterTemplate(poster); setTemplateStatus('ready') }
      } catch { if (!controller.signal.aborted) setTemplateStatus('failed') }
    }
    void load()
    return () => controller.abort()
  }, [interaction.editor, question.questionId, templateAttempt])
  const templateRequired = templateStatus !== 'ready'
  const [pendingMedia, setPendingMedia] = useState(() => [...new Set((question.currentStep === 'media' ? question.presentation.media : question.currentStep === 'editor' && interaction.editor.variant !== 'comic_locked_panels_v1' && interaction.editor.variant !== 'poster_template_v1' ? question.presentation.media.filter((item) => item.role === 'stimulus' || item.role === 'supporting') : []).map((item) => item.mediaId))])
  const [failedMedia, setFailedMedia] = useState<string[]>([])
  const [practiceTouched, setPracticeTouched] = useState(false)
  const mediaAvailability = (id: string, ready: boolean) => {
    setPendingMedia((old) => ready ? old.filter((item) => item !== id) : old.includes(id) ? old : [...old, id])
    setFailedMedia((old) => ready ? old.filter((item) => item !== id) : old.includes(id) ? old : [...old, id])
  }
  const interrupt = (event: string) => onOperation({ operation: 'interrupt', reason: 'Issued activity cannot be completed', observation: { technicalEvents: [event] } })
  if (question.currentStep === 'media') return <div className="grid gap-4">
    {question.presentation.media.length ? question.presentation.media.map((item) => <AssessmentMedia key={item.mediaId} media={item} variant={item.role === 'palette' ? 'icon' : 'stimulus'} onAvailability={mediaAvailability} />) : <p role="alert">This media step has no issued resources. Check again or report the unavailable activity.</p>}
    {(resources.problem || templateStatus === 'failed') && <p role="alert" className="text-sm text-destructive">A required issued resource is unavailable for this activity.</p>}
    {templateStatus === 'loading' && <p role="status" className="text-sm text-slate-600">Loading the issued template…</p>}
    {failedMedia.length > 0 && <p role="alert" className="text-sm text-destructive">Some issued media could not be loaded. Retry the media before continuing.</p>}
    <div className="flex flex-wrap gap-2"><Button type="button" disabled={busy || locked || !question.allowedOperations.includes('step') || question.presentation.media.length === 0 || pendingMedia.length > 0 || !!resources.problem || templateRequired} onClick={() => onOperation({ operation: 'step', observation: { mediaLoaded: true } })}>Continue</Button>{templateStatus === 'failed' && <Button type="button" variant="outline" disabled={busy || locked} onClick={() => setTemplateAttempt((old) => old + 1)}>Retry template</Button>}<Button type="button" variant="outline" disabled={busy} onClick={onCheck}>Check again</Button>{question.allowedOperations.includes('interrupt') && (failedMedia.length > 0 || question.presentation.media.length === 0 || !!resources.problem || templateStatus === 'failed') && <Button type="button" variant="outline" disabled={busy || locked} onClick={() => interrupt(failedMedia.length ? 'media_load_failed' : resources.problem ?? (templateStatus === 'failed' ? 'baseline_template_unverified' : 'media_contract_missing'))}>Report technical problem</Button>}</div>
  </div>
  if (question.currentStep === 'practice') return interaction.editor.variant === 'meaning_roles_3part_v1' && interaction.editor.roles[0]?.choices.length ? <div className="grid gap-3"><p>Try choosing an issued role option. This practice choice will not be copied into your response.</p><label className="grid gap-1 text-sm">{interaction.editor.roles[0].label}<select className="min-h-11 rounded-lg border bg-background px-3" defaultValue="" disabled={busy || locked} onChange={(event) => setPracticeTouched(!!event.target.value)}><option value="">Choose an option</option>{interaction.editor.roles[0].choices.map((choice) => <option key={choice.key} value={choice.key}>{choice.label}</option>)}</select></label><Button type="button" disabled={busy || locked || !practiceTouched} onClick={() => onOperation({ operation: 'step', observation: { practiceCompleted: true } })}>Finish practice</Button></div> : <div role="alert" className="grid gap-3"><p>This practice step needs reviewed controls that are not available for this editor.</p><Button variant="outline" type="button" disabled={busy} onClick={onCheck}>Check again</Button>{question.allowedOperations.includes('interrupt') && <Button variant="outline" type="button" disabled={busy || locked} onClick={() => interrupt('practice_controls_missing')}>Report technical problem</Button>}</div>
  if (question.currentStep !== 'editor') return <div role="alert">This issued activity step is unsupported. <Button variant="outline" type="button" onClick={onCheck}>Check again</Button></div>
  if (interaction.editor.variant === 'meaning_roles_3part_v1') return <div className="grid gap-5">{editorNotice}{resources.stimulus.map((item) => <AssessmentMedia key={item.mediaId} media={item} variant="activity" onAvailability={mediaAvailability} />)}<PisaMeaningEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0} busy={busy} locked={locked} onOperation={editorOperation} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'causal_pair_v1') return <div className="grid gap-5">{editorNotice}{resources.stimulus.map((item) => <AssessmentMedia key={item.mediaId} media={item} variant="activity" onAvailability={mediaAvailability} />)}<PisaCausalEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0} busy={busy} locked={locked} onOperation={editorOperation} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'cloth_experiment_v1') return <div className="grid gap-5">{editorNotice}{resources.stimulus.map((item) => <AssessmentMedia key={item.mediaId} media={item} variant="activity" onAvailability={mediaAvailability} />)}<PisaClothEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0} busy={busy} locked={locked} onOperation={editorOperation} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'general_experiment_v1') return <div className="grid gap-5">{editorNotice}{resources.stimulus.map((item) => <AssessmentMedia key={item.mediaId} media={item} variant="activity" onAvailability={mediaAvailability} />)}<PisaGeneralExperimentEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0} busy={busy} locked={locked} onOperation={editorOperation} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'story_revision_v1') return <div className="grid gap-5">{editorNotice}{resources.stimulus.map((item) => <AssessmentMedia key={item.mediaId} media={item} variant="activity" onAvailability={mediaAvailability} />)}<PisaStoryRevisionEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0} busy={busy} locked={locked} onOperation={editorOperation} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'paired_space_plan_locked_v1') return <div className="grid gap-5">{editorNotice}{resources.stimulus.map((item) => <AssessmentMedia key={item.mediaId} media={item} variant="activity" onAvailability={mediaAvailability} />)}<PisaSpacePlanner key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0} busy={busy} locked={locked} onOperation={editorOperation} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'timed_allocation_template_v1') return <div className="grid gap-5">{editorNotice}{resources.stimulus.map((item) => <AssessmentMedia key={item.mediaId} media={item} variant="activity" onAvailability={mediaAvailability} />)}{templateStatus === 'failed' && <div role="alert" className="flex flex-wrap items-center gap-2"><span>The issued schedule template is unavailable.</span><Button type="button" variant="outline" disabled={busy || locked} onClick={() => setTemplateAttempt((old) => old + 1)}>Retry template</Button>{question.allowedOperations.includes('interrupt') && <Button type="button" variant="outline" disabled={busy || locked} onClick={() => interrupt('baseline_template_unverified')}>Report technical problem</Button>}</div>}<PisaScheduleEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0 || templateRequired} busy={busy} locked={locked} onOperation={editorOperation} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'resource_return_revision_v1') return <div className="grid gap-5">{editorNotice}{resources.stimulus.map((item) => <AssessmentMedia key={item.mediaId} media={item} variant="activity" onAvailability={mediaAvailability} />)}<PisaResourceReturnEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0} busy={busy} locked={locked} onOperation={editorOperation} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'social_flow_extended_v1') return <div className="grid gap-5">{editorNotice}{resources.stimulus.map((item) => <AssessmentMedia key={item.mediaId} media={item} variant="activity" onAvailability={mediaAvailability} />)}<PisaSocialFlowEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0} busy={busy} locked={locked} onOperation={editorOperation} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'investigation_builder_v1') return <div className="grid gap-5">{editorNotice}{resources.stimulus.map((item) => <AssessmentMedia key={item.mediaId} media={item} variant="activity" onAvailability={mediaAvailability} />)}<PisaInvestigationEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0} busy={busy} locked={locked} onOperation={editorOperation} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'comic_locked_panels_v1') return <div className="grid gap-5">{editorNotice}<PisaComicEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0} busy={busy} locked={locked} onOperation={editorOperation} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'paired_visual_layout_v1') return <div className="grid gap-5">{editorNotice}{resources.stimulus.map((item) => <AssessmentMedia key={item.mediaId} media={item} variant="activity" onAvailability={mediaAvailability} />)}<PisaRoomLayoutEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0} busy={busy} locked={locked} onOperation={editorOperation} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'sign_asset_palette_v1') return <div className="grid gap-5">{editorNotice}{resources.stimulus.map((item) => <AssessmentMedia key={item.mediaId} media={item} variant="activity" onAvailability={mediaAvailability} />)}<PisaSignEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0} busy={busy} locked={locked} onOperation={editorOperation} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'poster_template_v1') return templateRequired ? <div role="alert" className="grid gap-3"><p>{templateStatus === 'loading' ? 'Loading the issued poster template…' : 'The issued poster template is unavailable.'}</p><div className="flex flex-wrap gap-2">{templateStatus === 'failed' && <Button type="button" variant="outline" disabled={busy || locked} onClick={() => setTemplateAttempt((old) => old + 1)}>Retry template</Button>}<Button type="button" variant="outline" disabled={busy} onClick={onCheck}>Check current state</Button>{templateStatus === 'failed' && question.allowedOperations.includes('interrupt') && <Button type="button" variant="outline" disabled={busy || locked} onClick={() => interrupt('baseline_template_unverified')}>Report technical problem</Button>}</div></div> : <div className="grid gap-5">{editorNotice}<PisaPosterEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem} busy={busy} locked={locked} onOperation={editorOperation} onCheck={onCheck} /></div>
  return <div role="alert" className="grid gap-3"><p>This issued editor variant does not have a learner control yet. Your assessment remains saved.</p><div><Button variant="outline" type="button" disabled={busy} onClick={onCheck}>Check again</Button>{question.allowedOperations.includes('interrupt') && <Button variant="outline" type="button" className="ml-2" disabled={busy || locked} onClick={() => interrupt('editor_unavailable')}>Report technical problem</Button>}</div></div>
}
