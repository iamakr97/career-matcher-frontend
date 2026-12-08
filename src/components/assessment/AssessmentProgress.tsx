import type { AssessmentModelProgressDto, AssessmentStateDto } from '@/types/assessment'

export const AssessmentProgress = ({ state }: { state: AssessmentStateDto }) => {
  const models = state.models
  const index = models.findIndex((item) => item.model === state.activeModel)
  const model = index >= 0 ? models[index] : undefined
  const total = models.length
  const isFinalized = (item: AssessmentModelProgressDto) => item.administrationFinalized ?? (item.status === 'complete' || item.status === 'incomplete')
  const finalized = models.filter(isFinalized).length
  const administrationComplete = total > 0 && finalized === total && !state.currentQuestion && state.activeModel === null && state.phase !== 'administering' && state.phase !== 'awaiting_evaluation'
  const completed = administrationComplete ? total : Math.min(finalized, Math.max(0, total - 1))
  const resolved = model ? model.answeredQuestions + (model.invalidatedQuestions ?? 0) : 0
  const workload = model ? model.remainingQuestions !== undefined ? resolved + model.remainingQuestions : Math.max(model.plannedQuestions + (model.additionalQuestionsIssued ?? 0), resolved) : 0
  const partial = model && !isFinalized(model) && workload > 0 ? Math.min(0.95, resolved / workload * 0.95) : 0
  const ratio = total > 0 ? Math.max(0, Math.min(administrationComplete ? 100 : 99.9, (completed + partial) / total * 100)) : 0
  const text = administrationComplete ? 'Assessment administration complete' : `${Math.floor(ratio)}% of assessment administration complete`
  return <section aria-label="Assessment progress" className="progress-zone mx-auto w-full max-w-[1048px] pt-[19px] sm:pt-[25px]">
    <div className="progress-info mb-[10px] flex flex-wrap items-center justify-between gap-2 text-[13px] sm:text-[15px]"><strong className="text-base font-semibold text-[#0f172a] sm:text-[19px]">{model?.name ?? 'Assessment progress'}</strong><span className="text-[#64748b]">{administrationComplete ? text : `${model ? `Section ${index + 1} of ${total}` : `${completed} of ${total} sections complete`} · ${Math.floor(ratio)}%`}</span></div>
    <div role="progressbar" aria-label="Assessment administration progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={ratio} aria-valuetext={text} className="h-[5px] overflow-hidden rounded-full bg-[#dce5f1] sm:h-[7px]"><div className="h-full rounded-full bg-[#2563eb] transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${ratio}%` }} /></div>
    {model && !isFinalized(model) && <span className="sr-only">{resolved} administration activities resolved in this section.</span>}
    {state.currentQuestion?.isAdditionalQuestion === true && <p className="mt-3 rounded-lg border border-[#bfdbfe] bg-[#eff6ff] px-3 py-2 text-sm text-[#1e40af]">A few additional questions will help us understand your responses more clearly.</p>}
  </section>
}
