import { useEffect, useState } from 'react'
import type { AssessmentStateDto } from '@/types/assessment'

export const AssessmentProgress = ({ state }: { state: AssessmentStateDto }) => {
  const { progress, models, currentQuestion } = state
  const index = models.findIndex((item) => item.model === state.activeModel)
  const model = index >= 0 ? models[index] : undefined
  const total = models.length
  const finalized = models.filter((item) => item.administrationFinalized ?? (item.status === 'complete' || item.status === 'incomplete')).length
  const administrationComplete = total > 0 && finalized === total && !currentQuestion && state.activeModel === null && state.phase !== 'administering'
  const completed = administrationComplete ? total : Math.min(finalized, Math.max(0, total - 1))
  const [remembered, setRemembered] = useState<{ key: string; fraction: number }>({ key: '', fraction: 0 })
  const administered = model ? model.answeredQuestions + (model.invalidatedQuestions ?? 0) : 0
  const remaining = model?.remainingQuestions
  const knownWork = model ? Math.max(model.plannedQuestions, administered + (remaining ?? 0)) : 0
  const currentFraction = model && !(model.administrationFinalized ?? false) && knownWork > 0 ? administered / knownWork : 0
  const key = `${state.assessmentId}:${model?.model ?? ''}`
  useEffect(() => { setRemembered((previous) => previous.key === key && previous.fraction >= currentFraction ? previous : { key, fraction: previous.key === key ? Math.max(previous.fraction, currentFraction) : currentFraction }) }, [key, currentFraction])
  const partial = model ? Math.max(currentFraction, remembered.key === key ? remembered.fraction : 0) * 0.95 : 0
  const ratio = total > 0 ? (completed + partial) / total * 100 : 0
  const issued = progress.issuedQuestions
  const invalidated = progress.invalidatedQuestions ?? 0
  const activityText = issued === undefined ? `${progress.answeredQuestions} activities answered` : `${progress.answeredQuestions} answered of ${issued} issued activities${invalidated ? `; ${invalidated} invalidated` : ''}`
  return <section aria-label="Assessment progress" className="progress-zone mx-auto w-full max-w-[1048px] pt-[19px] sm:pt-[25px]">
    <div className="progress-info mb-[10px] flex flex-wrap items-center justify-between gap-2 text-[13px] sm:text-[15px]"><strong className="text-base font-semibold text-[#0f172a] sm:text-[19px]">{model?.name ?? 'Assessment progress'}</strong><span className="text-[#64748b]">{model ? `Section ${index + 1} of ${total}` : `${completed} of ${total} sections complete`}</span></div>
    <div role="progressbar" aria-label="Assessment administration progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, ratio)} aria-valuetext={`${completed} of ${total} sections finalized; ${activityText}`} className="h-[5px] overflow-hidden rounded-full bg-[#dce5f1] sm:h-[7px]"><div className="h-full rounded-full bg-[#2563eb] transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${Math.min(100, ratio)}%` }} /></div>
    <p className="mt-2 text-xs text-[#64748b]">{activityText}</p>
    {currentQuestion?.isAdditionalQuestion === true && <p className="mt-3 rounded-lg border border-[#bfdbfe] bg-[#eff6ff] px-3 py-2 text-sm text-[#1e40af]">A few additional questions will help us understand your responses more clearly.</p>}
  </section>
}
