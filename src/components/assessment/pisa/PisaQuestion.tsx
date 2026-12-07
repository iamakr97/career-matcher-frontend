import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AssessmentMedia, type MediaReadiness } from '@/components/assessment/AssessmentMedia'
import { PisaMeaningEditor } from '@/components/assessment/pisa/PisaMeaningEditor'
import { PisaComicEditor, PisaPosterEditor, PisaRoomLayoutEditor, PisaSignEditor } from '@/components/assessment/pisa/PisaCanvasEditors'
import { PisaCausalEditor, PisaClothEditor, PisaGeneralExperimentEditor, PisaStoryRevisionEditor } from '@/components/assessment/pisa/PisaReasoningEditors'
import { PisaInvestigationEditor, PisaResourceReturnEditor, PisaScheduleEditor, PisaSocialFlowEditor, PisaSpacePlanner } from '@/components/assessment/pisa/PisaPlanEditors'
import { parsePosterBaseline, resolvePisaResources, validScheduleBaseline } from '@/components/assessment/pisa/pisa-resources'
import type { PisaNormalizedPosterBaseline } from '@/components/assessment/pisa/pisa-resources'
import { safeMediaUrl } from '@/lib/assessment-contract'
import { equalPisaValue } from '@/lib/pisa-contract'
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
const stableValue = (value: unknown): unknown => Array.isArray(value) ? value.map(stableValue) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, stableValue(item)])) : value
const identity = (value: unknown) => JSON.stringify(stableValue(value))
export const PisaQuestion = ({ question, interaction, busy, locked, onOperation, onCheck }: Props) => {
  const issuedResources = useMemo(() => resolvePisaResources(question, interaction.editor), [question, interaction.editor])
  const templateBinding = identity({ attemptId: question.attemptId, questionId: question.questionId, editor: interaction.editor })
  const templateSource = useRef({ editor: interaction.editor, questionId: question.questionId })
  useEffect(() => { templateSource.current = { editor: interaction.editor, questionId: question.questionId } }, [interaction.editor, question.questionId])
  const [template, setTemplate] = useState<{ binding: string; status: 'loading' | 'ready' | 'failed'; poster: PisaNormalizedPosterBaseline | null }>({ binding: templateBinding, status: 'loading', poster: null })
  const templateStatus = template.binding === templateBinding ? template.status : 'loading'
  const posterTemplate = template.binding === templateBinding ? template.poster : null
  const resources = { ...issuedResources, posterTemplate }
  const [templateAttempt, setTemplateAttempt] = useState(0)
  const templateFailureGuard = useRef('')
  const automaticInterruptGuard = useRef('')
  const [knownDraft, setKnownDraft] = useState(interaction.draft)
  const [draftEpoch, setDraftEpoch] = useState(0)
  const newerDraft = question.currentStep === 'editor' && !equalPisaValue(interaction.draft, knownDraft)
  const showLoadDraft = newerDraft && !busy && !locked
  const loadDraft = () => { if (busy || locked) return; setKnownDraft(interaction.draft); setDraftEpoch((old) => old + 1) }
  const editorNotice = <>{showLoadDraft && <div className="rounded-lg border border-teal-200 bg-teal-50 p-3 text-sm"><p>A newer saved draft is available for this activity. Loading it replaces your unsaved edits.</p><Button type="button" variant="outline" className="mt-2" onClick={loadDraft}>Load saved draft</Button></div>}{resources.problem && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive"><span>A required issued resource is unavailable.</span><Button type="button" variant="outline" disabled={busy} onClick={onCheck}>Check current state</Button>{question.allowedOperations.includes('interrupt') && <Button type="button" variant="outline" disabled={busy || locked} onClick={() => void onOperation({ operation: 'interrupt', reason: 'Issued activity cannot be completed', observation: { technicalEvents: [resources.problem ?? 'resource_unavailable'] } })}>Report technical problem</Button>}</div>}</>
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const editorOperation = async (intent: AssessmentOperationIntent): Promise<OperationOutcome> => {
    if (!question.allowedOperations.includes(intent.operation) || busy || locked) return 'not_sent'
    if (newerDraft && (intent.operation === 'draft' || intent.operation === 'submit')) return 'not_sent'
    const result = await onOperation(intent)
    if (mounted.current && result === 'accepted' && intent.operation === 'draft') setKnownDraft(intent.response.output)
    return result
  }
  useEffect(() => { templateFailureGuard.current = '' }, [templateBinding])
  useEffect(() => {
    if (templateStatus !== 'failed' || busy || locked || question.recoveryRequired || !question.allowedOperations.includes('interrupt')) return
    if (templateAttempt === 0) { setTemplateAttempt(1); return }
    if (templateFailureGuard.current === templateBinding) return
    templateFailureGuard.current = templateBinding
    void onOperation({ operation: 'interrupt', reason: 'Issued activity cannot be completed', observation: { technicalEvents: ['baseline_template_unverified'] } })
  }, [busy, locked, onOperation, question.allowedOperations, question.recoveryRequired, templateAttempt, templateBinding, templateStatus])
  useEffect(() => {
    const { editor, questionId } = templateSource.current
    if (editor.variant !== 'poster_template_v1' && editor.variant !== 'timed_allocation_template_v1') { queueMicrotask(() => { if (mounted.current) setTemplate({ binding: templateBinding, status: 'ready', poster: null }) }); return }
    const url = editor.baselineTemplateUrl
    if (!url) { queueMicrotask(() => { if (mounted.current) setTemplate({ binding: templateBinding, status: 'failed', poster: null }) }); return }
    if (!safeMediaUrl(url)) { queueMicrotask(() => { if (mounted.current) setTemplate({ binding: templateBinding, status: 'failed', poster: null }) }); return }
    const controller = new AbortController()
    queueMicrotask(() => { if (!controller.signal.aborted) setTemplate((old) => ({ binding: templateBinding, status: 'loading', poster: old.binding === templateBinding ? old.poster : null })) })
    const load = async () => {
      try {
        const response = await fetch(url, { method: 'GET', credentials: 'omit', redirect: 'error', signal: controller.signal })
        if (!response.ok || Number(response.headers.get('content-length') ?? 0) > 131072) throw new Error('template_unavailable')
        let body = ''
        if (response.body) {
          const reader = response.body.getReader()
          const decoder = new TextDecoder()
          let size = 0
          while (true) {
            const part = await reader.read()
            if (part.done) break
            size += part.value.byteLength
            if (size > 131072) { await reader.cancel(); throw new Error('template_too_large') }
            body += decoder.decode(part.value, { stream: true })
          }
          body += decoder.decode()
        } else {
          body = await response.text()
          if (new TextEncoder().encode(body).length > 131072) throw new Error('template_too_large')
        }
        const parsed: unknown = JSON.parse(body)
        const poster = editor.variant === 'poster_template_v1' ? parsePosterBaseline(parsed, editor, questionId) : null
        const valid = editor.variant === 'poster_template_v1' ? !!poster : validScheduleBaseline(parsed, editor, questionId)
        if (!valid) throw new Error('template_invalid')
        if (!controller.signal.aborted) setTemplate({ binding: templateBinding, status: 'ready', poster })
      } catch { if (!controller.signal.aborted) setTemplate((old) => ({ binding: templateBinding, status: 'failed', poster: old.binding === templateBinding ? old.poster : null })) }
    }
    void load()
    return () => controller.abort()
  }, [templateBinding, templateAttempt])
  const templateRequired = templateStatus !== 'ready'
  const requiredMedia = question.currentStep === 'media' ? question.presentation.media : question.currentStep === 'editor' && !['comic_locked_panels_v1', 'poster_template_v1'].includes(interaction.editor.variant) ? resources.stimulus : []
  const mediaBinding = identity({ attemptId: question.attemptId, step: question.currentStep, media: requiredMedia.map((item) => [item.mediaId, item.url, item.fallback?.url]) })
  const currentMediaBinding = useRef(mediaBinding)
  useLayoutEffect(() => { currentMediaBinding.current = mediaBinding }, [mediaBinding])
  const [mediaState, setMediaState] = useState<{ binding: string; readiness: Record<string, MediaReadiness> }>({ binding: mediaBinding, readiness: {} })
  const mediaReadiness = mediaState.binding === mediaBinding ? mediaState.readiness : {}
  const pendingMedia = requiredMedia.filter((item) => mediaReadiness[item.mediaId] !== 'ready')
  const failedMedia = requiredMedia.filter((item) => mediaReadiness[item.mediaId] === 'failed')
  const [mediaRetryAttempt, setMediaRetryAttempt] = useState(0)
  const [practiceTouched, setPracticeTouched] = useState(false)
  const stepSending = useRef(false)
  const continueMedia = async () => {
    if (stepSending.current || question.currentStep !== 'media' || !question.allowedOperations.includes('step') || !requiredMedia.length || pendingMedia.length || resources.problem || templateRequired || busy || locked) return
    stepSending.current = true
    try { await onOperation({ operation: 'step', observation: { mediaLoaded: true } }) }
    finally { stepSending.current = false }
  }
  const mediaAvailability = (id: string, _ready: boolean, readiness: MediaReadiness) => {
    if (currentMediaBinding.current !== mediaBinding || !requiredMedia.some((item) => item.mediaId === id)) return
    setMediaState((old) => {
      const prior = old.binding === mediaBinding ? old.readiness : {}
      return prior[id] === readiness ? old : { binding: mediaBinding, readiness: { ...prior, [id]: readiness } }
    })
  }
  const interrupt = (event: string) => !busy && !locked && question.allowedOperations.includes('interrupt') ? onOperation({ operation: 'interrupt', reason: 'Issued activity cannot be completed', observation: { technicalEvents: [event] } }) : Promise.resolve('not_sent' as const)
  const requiredResourceFailure = !!resources.problem && !pendingMedia.length
  useEffect(() => { setMediaRetryAttempt(0) }, [mediaBinding])
  useEffect(() => {
    if (failedMedia.length === 0 || pendingMedia.length > 0 || busy || locked || question.recoveryRequired || !question.allowedOperations.includes('interrupt')) return
    const binding = `${mediaBinding}:media_load_failed`
    if (mediaRetryAttempt === 0) { setMediaRetryAttempt(1); setMediaState({ binding: mediaBinding, readiness: {} }); return }
    if (automaticInterruptGuard.current === binding) return
    automaticInterruptGuard.current = binding
    void interrupt('media_load_failed')
  }, [automaticInterruptGuard, busy, failedMedia.length, interrupt, locked, mediaBinding, mediaRetryAttempt, pendingMedia.length, question.allowedOperations, question.currentStep, question.recoveryRequired])
  useEffect(() => {
    if (!requiredResourceFailure || busy || locked || question.recoveryRequired || !question.allowedOperations.includes('interrupt')) return
    const binding = `${question.attemptId}:${question.currentStep}:editor_resource_unavailable`
    if (automaticInterruptGuard.current === binding) return
    automaticInterruptGuard.current = binding
    void interrupt('editor_resource_unavailable')
  }, [automaticInterruptGuard, busy, locked, onOperation, question.allowedOperations, question.attemptId, question.currentStep, question.recoveryRequired, requiredResourceFailure])
  const supportedVariants = ['meaning_roles_3part_v1', 'causal_pair_v1', 'cloth_experiment_v1', 'general_experiment_v1', 'story_revision_v1', 'paired_space_plan_locked_v1', 'timed_allocation_template_v1', 'resource_return_revision_v1', 'social_flow_extended_v1', 'investigation_builder_v1', 'comic_locked_panels_v1', 'paired_visual_layout_v1', 'sign_asset_palette_v1', 'poster_template_v1']
  const unsupportedEditor = question.currentStep === 'editor' && !supportedVariants.includes(interaction.editor.variant)
  useEffect(() => {
    if (!unsupportedEditor || busy || locked || question.recoveryRequired || !question.allowedOperations.includes('interrupt')) return
    const binding = `${question.attemptId}:${question.currentStep}:editor_unavailable`
    if (automaticInterruptGuard.current === binding) return
    automaticInterruptGuard.current = binding
    void interrupt('editor_unavailable')
  }, [busy, locked, onOperation, question.allowedOperations, question.attemptId, question.currentStep, question.recoveryRequired, unsupportedEditor])
  if (question.currentStep === 'media') return <div className="grid gap-4">
    {question.presentation.media.length ? question.presentation.media.map((item) => <AssessmentMedia key={`${item.mediaId}:${mediaRetryAttempt}`} media={item} variant={item.role === 'palette' ? 'icon' : 'stimulus'} onAvailability={mediaAvailability} retryable={false} retryDisabled={busy || locked} />) : <p role="alert">This media step has no issued resources. Check again or report the unavailable activity.</p>}
    {(resources.problem || templateStatus === 'failed') && <p role="alert" className="text-sm text-destructive">A required issued resource is unavailable for this activity.</p>}
    {templateStatus === 'loading' && <p role="status" className="text-sm text-slate-600">Loading the issued template…</p>}
    {failedMedia.length > 0 && <p role="alert" className="text-sm text-destructive">Some issued media could not be loaded. Retry the media before continuing.</p>}
    <div className="flex flex-wrap gap-2"><Button type="button" disabled={busy || locked || !question.allowedOperations.includes('step') || question.presentation.media.length === 0 || pendingMedia.length > 0 || !!resources.problem || templateRequired} onClick={() => void continueMedia()}>Continue</Button><Button type="button" variant="outline" disabled={busy} onClick={onCheck}>Check again</Button>{question.allowedOperations.includes('interrupt') && (failedMedia.length > 0 || question.presentation.media.length === 0 || !!resources.problem || templateStatus === 'failed') && <Button type="button" variant="outline" disabled={busy || locked} onClick={() => interrupt(failedMedia.length ? 'media_load_failed' : resources.problem ?? (templateStatus === 'failed' ? 'baseline_template_unverified' : 'media_contract_missing'))}>Report technical problem</Button>}</div>
  </div>
  if (question.currentStep === 'practice') return interaction.editor.variant === 'meaning_roles_3part_v1' && interaction.editor.roles[0]?.choices.length ? <div className="grid gap-3"><p>Try choosing an issued role option. This practice choice will not be copied into your response.</p><label className="grid gap-1 text-sm">{interaction.editor.roles[0].label}<select className="min-h-11 rounded-lg border bg-background px-3" defaultValue="" disabled={busy || locked} onChange={(event) => setPracticeTouched(!!event.target.value)}><option value="">Choose an option</option>{interaction.editor.roles[0].choices.map((choice) => <option key={choice.key} value={choice.key}>{choice.label}</option>)}</select></label><Button type="button" disabled={busy || locked || !practiceTouched} onClick={() => onOperation({ operation: 'step', observation: { practiceCompleted: true } })}>Finish practice</Button></div> : <div role="alert" className="grid gap-3"><p>This practice step needs reviewed controls that are not available for this editor.</p><Button variant="outline" type="button" disabled={busy} onClick={onCheck}>Check again</Button>{question.allowedOperations.includes('interrupt') && <Button variant="outline" type="button" disabled={busy || locked} onClick={() => interrupt('practice_controls_missing')}>Report technical problem</Button>}</div>
  if (question.currentStep !== 'editor') return <div role="alert">This issued activity step is unsupported. <Button variant="outline" type="button" onClick={onCheck}>Check again</Button></div>
  if (interaction.editor.variant === 'meaning_roles_3part_v1') return <div className="grid gap-5">{editorNotice}{resources.stimulus.map((item) => <AssessmentMedia key={`${item.mediaId}:${mediaRetryAttempt}`} media={item} variant="activity" onAvailability={mediaAvailability} retryDisabled={busy || locked} />)}<PisaMeaningEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0} busy={busy} locked={locked} onOperation={editorOperation} canInterrupt={question.allowedOperations.includes('interrupt')} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'causal_pair_v1') return <div className="grid gap-5">{editorNotice}{resources.stimulus.map((item) => <AssessmentMedia key={`${item.mediaId}:${mediaRetryAttempt}`} media={item} variant="activity" onAvailability={mediaAvailability} retryDisabled={busy || locked} />)}<PisaCausalEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0} busy={busy} locked={locked} onOperation={editorOperation} canInterrupt={question.allowedOperations.includes('interrupt')} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'cloth_experiment_v1') return <div className="grid gap-5">{editorNotice}{resources.stimulus.map((item) => <AssessmentMedia key={`${item.mediaId}:${mediaRetryAttempt}`} media={item} variant="activity" onAvailability={mediaAvailability} retryDisabled={busy || locked} />)}<PisaClothEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0} busy={busy} locked={locked} onOperation={editorOperation} canInterrupt={question.allowedOperations.includes('interrupt')} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'general_experiment_v1') return <div className="grid gap-5">{editorNotice}{resources.stimulus.map((item) => <AssessmentMedia key={`${item.mediaId}:${mediaRetryAttempt}`} media={item} variant="activity" onAvailability={mediaAvailability} retryDisabled={busy || locked} />)}<PisaGeneralExperimentEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0} busy={busy} locked={locked} onOperation={editorOperation} canInterrupt={question.allowedOperations.includes('interrupt')} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'story_revision_v1') return <div className="grid gap-5">{editorNotice}{resources.stimulus.map((item) => <AssessmentMedia key={`${item.mediaId}:${mediaRetryAttempt}`} media={item} variant="activity" onAvailability={mediaAvailability} retryDisabled={busy || locked} />)}<PisaStoryRevisionEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0} busy={busy} locked={locked} onOperation={editorOperation} canInterrupt={question.allowedOperations.includes('interrupt')} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'paired_space_plan_locked_v1') return <div className="grid gap-5">{editorNotice}{resources.stimulus.map((item) => <AssessmentMedia key={`${item.mediaId}:${mediaRetryAttempt}`} media={item} variant="activity" onAvailability={mediaAvailability} retryDisabled={busy || locked} />)}<PisaSpacePlanner key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0} busy={busy} locked={locked} onOperation={editorOperation} canInterrupt={question.allowedOperations.includes('interrupt')} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'timed_allocation_template_v1') return <div className="grid gap-5">{editorNotice}{resources.stimulus.map((item) => <AssessmentMedia key={`${item.mediaId}:${mediaRetryAttempt}`} media={item} variant="activity" onAvailability={mediaAvailability} retryDisabled={busy || locked} />)}{templateStatus === 'failed' && <div role="alert" className="flex flex-wrap items-center gap-2"><span>The issued schedule template is unavailable.</span>{question.allowedOperations.includes('interrupt') && <Button type="button" variant="outline" disabled={busy || locked} onClick={() => interrupt('baseline_template_unverified')}>Report technical problem</Button>}</div>}<PisaScheduleEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0 || templateRequired} busy={busy} locked={locked} onOperation={editorOperation} canInterrupt={question.allowedOperations.includes('interrupt')} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'resource_return_revision_v1') return <div className="grid gap-5">{editorNotice}{resources.stimulus.map((item) => <AssessmentMedia key={`${item.mediaId}:${mediaRetryAttempt}`} media={item} variant="activity" onAvailability={mediaAvailability} retryDisabled={busy || locked} />)}<PisaResourceReturnEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0} busy={busy} locked={locked} onOperation={editorOperation} canInterrupt={question.allowedOperations.includes('interrupt')} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'social_flow_extended_v1') return <div className="grid gap-5">{editorNotice}{resources.stimulus.map((item) => <AssessmentMedia key={`${item.mediaId}:${mediaRetryAttempt}`} media={item} variant="activity" onAvailability={mediaAvailability} retryDisabled={busy || locked} />)}<PisaSocialFlowEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0} busy={busy} locked={locked} onOperation={editorOperation} canInterrupt={question.allowedOperations.includes('interrupt')} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'investigation_builder_v1') return <div className="grid gap-5">{editorNotice}{resources.stimulus.map((item) => <AssessmentMedia key={`${item.mediaId}:${mediaRetryAttempt}`} media={item} variant="activity" onAvailability={mediaAvailability} retryDisabled={busy || locked} />)}<PisaInvestigationEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0} busy={busy} locked={locked} onOperation={editorOperation} canInterrupt={question.allowedOperations.includes('interrupt')} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'comic_locked_panels_v1') return <div className="grid gap-5">{editorNotice}<PisaComicEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0} busy={busy} locked={locked} onOperation={editorOperation} canInterrupt={question.allowedOperations.includes('interrupt')} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'paired_visual_layout_v1') return <div className="grid gap-5">{editorNotice}{resources.stimulus.map((item) => <AssessmentMedia key={`${item.mediaId}:${mediaRetryAttempt}`} media={item} variant="activity" onAvailability={mediaAvailability} retryDisabled={busy || locked} />)}<PisaRoomLayoutEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0} busy={busy} locked={locked} onOperation={editorOperation} canInterrupt={question.allowedOperations.includes('interrupt')} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'sign_asset_palette_v1') return <div className="grid gap-5">{editorNotice}{resources.stimulus.map((item) => <AssessmentMedia key={`${item.mediaId}:${mediaRetryAttempt}`} media={item} variant="activity" onAvailability={mediaAvailability} retryDisabled={busy || locked} />)}<PisaSignEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || pendingMedia.length > 0} busy={busy} locked={locked} onOperation={editorOperation} canInterrupt={question.allowedOperations.includes('interrupt')} onCheck={onCheck} /></div>
  if (interaction.editor.variant === 'poster_template_v1') return <div className="grid gap-5">{editorNotice}{templateRequired && <div role="alert" className="grid gap-3"><p>{templateStatus === 'loading' ? 'Loading the issued poster template…' : 'The issued poster template is unavailable.'}</p><div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={busy} onClick={onCheck}>Check current state</Button>{templateStatus === 'failed' && question.allowedOperations.includes('interrupt') && <Button type="button" variant="outline" disabled={busy || locked} onClick={() => interrupt('baseline_template_unverified')}>Report technical problem</Button>}</div></div>}{posterTemplate && <PisaPosterEditor key={draftEpoch} editor={interaction.editor} draft={interaction.draft} resources={resources} blocked={!!resources.problem || templateRequired || newerDraft} busy={busy} locked={locked} onOperation={editorOperation} canInterrupt={question.allowedOperations.includes('interrupt')} onCheck={onCheck} />}</div>
  return <div role="alert" className="grid gap-3"><p>This issued editor variant does not have a learner control yet. Your assessment remains saved.</p><div><Button variant="outline" type="button" disabled={busy} onClick={onCheck}>Check again</Button>{question.allowedOperations.includes('interrupt') && <Button variant="outline" type="button" className="ml-2" disabled={busy || locked} onClick={() => interrupt('editor_unavailable')}>Report technical problem</Button>}</div></div>
}
