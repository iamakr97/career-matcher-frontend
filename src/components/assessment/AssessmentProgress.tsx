import type { AssessmentStateDto } from '@/types/assessment'

export const AssessmentProgress = ({ state }: { state: AssessmentStateDto }) => {
  const { progress, models, currentQuestion } = state
  const index = models.findIndex((item) => item.model === state.activeModel)
  const model = index >= 0 ? models[index] : undefined
  const total = models.length
  const finalized = models.filter((item) => item.administrationFinalized ?? (item.status === 'complete' || item.status === 'incomplete')).length
  const administrationComplete = total > 0 && finalized === total && !currentQuestion && state.activeModel === null && state.phase !== 'administering'
  const completed = administrationComplete ? total : Math.min(finalized, Math.max(0, total - 1))
  const ratio = total > 0 ? completed / total * 100 : 0
  const issued = progress.issuedQuestions
  const invalidated = progress.invalidatedQuestions ?? 0
  const activityText = issued === undefined ? `${progress.answeredQuestions} activities answered` : `${progress.answeredQuestions} answered of ${issued} issued activities${invalidated ? `; ${invalidated} invalidated` : ''}`
  return <section aria-label="Assessment progress" className="progress-zone mx-auto w-full max-w-[1048px] pt-[19px] sm:pt-[25px]">
    <div className="progress-info mb-[10px] flex flex-wrap items-center justify-between gap-2 text-[13px] sm:text-[15px]"><strong className="text-base font-semibold text-[#0f172a] sm:text-[19px]">{model?.name ?? 'Assessment progress'}</strong><span className="text-[#64748b]">{model ? `Section ${index + 1} of ${total}` : `${completed} of ${total} sections complete`}</span></div>
    <div role="progressbar" aria-label="Sections complete" aria-valuemin={0} aria-valuemax={total || 1} aria-valuenow={completed} aria-valuetext={`${completed} of ${total} sections complete; ${activityText}`} className="h-[5px] overflow-hidden rounded-full bg-[#dce5f1] sm:h-[7px]"><div className="h-full rounded-full bg-[#2563eb] transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${ratio}%` }} /></div>
    <p className="mt-2 text-xs text-[#64748b]">{activityText}</p>
    {currentQuestion?.isAdditionalQuestion === true && <p className="mt-3 rounded-lg border border-[#bfdbfe] bg-[#eff6ff] px-3 py-2 text-sm text-[#1e40af]">A few additional questions will help us understand your responses more clearly.</p>}
  </section>
}
