import type { AssessmentStateDto } from '@/types/assessment'

export const AssessmentProgress = ({ state }: { state: AssessmentStateDto }) => {
  const { progress, models, currentQuestion } = state
  const index = models.findIndex((item) => item.model === state.activeModel)
  const model = index >= 0 ? models[index] : undefined
  const denominator = progress.plannedQuestions
  const determinate = denominator > 0 && progress.answeredQuestions <= denominator
  const ratio = denominator > 0 ? Math.min(100, Math.max(0, progress.answeredQuestions / denominator * 100)) : 0
  return <section aria-label="Assessment progress" className="mx-auto w-full max-w-[940px] pt-5 sm:pt-7">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm"><strong className="font-semibold text-[#0f172a]">{model?.name ?? 'Assessment progress'}</strong><span className="text-[#64748b]">{model ? `Section ${index + 1} of ${models.length}` : `${progress.completedModels} of ${progress.totalModels} sections complete`}</span></div>
    {determinate && <div role="progressbar" aria-label="Questions answered" aria-valuemin={0} aria-valuemax={denominator} aria-valuenow={progress.answeredQuestions} aria-valuetext={`${progress.answeredQuestions} answered out of ${denominator} currently planned questions`} className="h-[5px] overflow-hidden rounded-full bg-[#dce5f1]"><div className="h-full rounded-full bg-[#2563eb] transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${ratio}%` }} /></div>}
    <div className="mt-2 flex flex-wrap justify-between gap-2 text-xs text-[#64748b]"><span>{model && `${model.answeredQuestions} of ${model.plannedQuestions} section questions answered`}</span><span>{progress.answeredQuestions} of {progress.plannedQuestions} currently planned overall</span></div>
    {currentQuestion?.isAdditionalQuestion === true && <p className="mt-3 rounded-lg border border-[#bfdbfe] bg-[#eff6ff] px-3 py-2 text-sm text-[#1e40af]">A few additional questions will help us understand your responses more clearly.</p>}
  </section>
}
