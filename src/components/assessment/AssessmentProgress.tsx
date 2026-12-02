import type { AssessmentStateDto } from '@/types/assessment'

export const AssessmentProgress = ({ state }: { state: AssessmentStateDto }) => {
  const { progress, models, currentQuestion } = state
  const index = models.findIndex((item) => item.model === state.activeModel)
  const model = index >= 0 ? models[index] : undefined
  const denominator = progress.plannedQuestions
  const determinate = denominator > 0 && progress.answeredQuestions <= denominator
  const ratio = denominator > 0 ? Math.min(100, Math.max(0, progress.answeredQuestions / denominator * 100)) : 0
  return <section aria-label="Assessment progress" className="progress-zone mx-auto w-full max-w-[1048px] pt-[19px] sm:pt-[25px]">
    <div className="progress-info mb-[10px] flex flex-wrap items-center justify-between gap-2 text-[13px] sm:text-[15px]"><strong className="text-base font-semibold text-[#0f172a] sm:text-[19px]">{model?.name ?? 'Assessment progress'}</strong><span className="text-[#64748b]">{model ? `Section ${index + 1} of ${models.length}` : `${progress.completedModels} of ${progress.totalModels} sections complete`}</span></div>
    {determinate && <div role="progressbar" aria-label="Questions answered" aria-valuemin={0} aria-valuemax={denominator} aria-valuenow={progress.answeredQuestions} aria-valuetext={`${progress.answeredQuestions} answered out of ${denominator} currently planned questions`} className="h-[5px] overflow-hidden rounded-full bg-[#dce5f1] sm:h-[7px]"><div className="h-full rounded-full bg-[#2563eb] transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${ratio}%` }} /></div>}
    {currentQuestion?.isAdditionalQuestion === true && <p className="mt-3 rounded-lg border border-[#bfdbfe] bg-[#eff6ff] px-3 py-2 text-sm text-[#1e40af]">A few additional questions will help us understand your responses more clearly.</p>}
  </section>
}
