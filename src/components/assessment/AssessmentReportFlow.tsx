import { AlertTriangle, Check, FileText, LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { AssessmentReportStage } from '@/types/assessment'

interface Props { mode: 'complete' | 'preparing' | 'stalled' | 'failed' | 'loading_failed' | 'loading'; sections?: number; stage?: AssessmentReportStage | null; busy: boolean; onPrimary?: () => void; onCheck?: () => void; ambiguous?: boolean; canResume?: boolean; failureDescription?: string }

const stageLabels: Record<AssessmentReportStage, string> = {
  chapters: 'Preparing your assessment insights',
  summary: 'Creating your personal summary',
  render: 'Building your report',
  verify: 'Finalizing your report',
  complete: 'Finalizing your report',
}

export const AssessmentReportFlow = ({ mode, sections, stage, busy, onPrimary, onCheck, ambiguous = false, canResume = false, failureDescription }: Props) => {
  const icon = mode === 'complete' ? <Check className="size-8" aria-hidden="true" /> : mode === 'failed' || mode === 'loading_failed' || mode === 'stalled' ? <AlertTriangle className="size-8" aria-hidden="true" /> : <FileText className="size-8" aria-hidden="true" />
  const title = mode === 'complete' ? 'Assessment complete!' : mode === 'preparing' ? 'Preparing your personalized report' : mode === 'stalled' ? 'Report preparation is taking longer than expected' : mode === 'failed' ? 'Unable to prepare your report' : mode === 'loading_failed' ? 'Unable to load your report' : 'Loading your report'
  const description = mode === 'complete' ? 'You have finished your assessment. Your responses have been saved successfully.' : mode === 'stalled' ? 'Report preparation is taking longer than expected. Your assessment responses are saved.' : mode === 'failed' ? 'Your assessment responses are saved. You can retry report preparation without repeating the assessment.' : mode === 'loading_failed' ? 'Your report is ready, but it could not be loaded right now. Please try again.' : mode === 'preparing' ? 'Your responses are saved. We are putting your report together.' : 'Your report is ready. Loading the complete document now.'
  return <section className="mx-auto my-auto flex w-full max-w-[700px] flex-col items-center rounded-2xl border border-[#e2e8f0] bg-white px-6 py-12 text-center sm:px-12 sm:py-16" aria-live="polite">
    <span className={`mb-6 grid size-20 place-items-center rounded-[22px] ${mode === 'failed' || mode === 'loading_failed' ? 'bg-amber-50 text-amber-700' : 'bg-[#eff6ff] text-[#2563eb]'}`}>{icon}</span>
    <h1 className="text-3xl font-semibold text-[#0f172a] sm:text-4xl">{title}</h1>
    <p className="mt-4 max-w-lg text-[#64748b]">{failureDescription ?? description}</p>
    {mode === 'complete' && sections !== undefined && <p className="mt-5 text-sm font-medium text-[#334155]">{sections} sections finished</p>}
    {mode === 'preparing' && <div className="mt-8 flex items-center gap-3 rounded-xl bg-[#eff6ff] px-5 py-3 text-sm font-medium text-[#1e40af]"><LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />{stage ? stageLabels[stage] : 'Preparing your report'}</div>}
    {mode === 'loading' && <LoaderCircle className="mt-8 size-6 animate-spin text-[#2563eb] motion-reduce:animate-none" aria-hidden="true" />}
    {onPrimary && <Button type="button" className="mt-8 min-h-12 px-7" disabled={busy || ambiguous} onClick={onPrimary}>{mode === 'complete' ? 'Generate my report' : mode === 'stalled' || canResume ? 'Resume report preparation' : mode === 'failed' ? 'Retry report preparation' : 'Retry loading report'}</Button>}
    {ambiguous && <p className="mt-5 text-sm text-amber-800">The last request could not be confirmed. Check its current status before trying again.</p>}
    {onCheck && <Button type="button" variant="ghost" className="mt-3" disabled={busy} onClick={onCheck}>Check current state</Button>}
  </section>
}
