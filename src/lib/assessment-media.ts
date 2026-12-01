import type { AssessmentMediaDto, AssessmentOptionGroupDto, AssessmentPresentationDto, AssessmentQuestionDto } from '@/types/assessment'

const optionRole = (item: AssessmentMediaDto) => item.role === 'option_icon' || item.role === 'option_image' || item.role === 'option'
export const choiceMedia = (presentation: AssessmentPresentationDto, group: AssessmentOptionGroupDto) => {
  const options = group.choices.map((choice) => {
    const entries = [choice.media, ...presentation.media.filter((item) => item.optionId === choice.optionId)].filter((item): item is AssessmentMediaDto => !!item && (!item.optionId || item.optionId === choice.optionId))
    const seenIds = new Set<string>()
    const seenUrls = new Set<string>()
    const media = entries.filter((item) => {
      if (seenIds.has(item.mediaId) || seenUrls.has(item.url)) return false
      seenIds.add(item.mediaId)
      seenUrls.add(item.url)
      return true
    })
    return { choice, media }
  })
  const stimulus = presentation.media.filter((item) => !item.optionId && !optionRole(item) && item.role !== 'palette' && item.role !== 'baseline')
  const issuedIds = new Set(group.choices.map((choice) => choice.optionId))
  const orphaned = presentation.media.filter((item) => optionRole(item) && (!item.optionId || !issuedIds.has(item.optionId)))
  return { options, stimulus, orphaned }
}

export const choicePresentationKind = (question: AssessmentQuestionDto, group: AssessmentOptionGroupDto): 'scale' | 'cards' | 'comparison' | 'list' => {
  const layout = group.layout ?? question.presentation.layout
  const interaction = question.interaction
  if (interaction.kind !== 'choice') return 'list'
  if (layout === 'option_cards' || layout === 'image_cards') return 'cards'
  if (layout === 'image_comparison' || interaction.responseFamily === 'picture_comparison') return 'comparison'
  if (['agreement', 'frequency', 'feeling_intensity', 'functioning_degree', 'future_expectation', 'NEEDS_5', 'REASONS_4', 'confidence_5', 'expectation_5', 'intention_5', 'barrier_impact'].includes(interaction.responseFamily) && group.choices.length > 1) return 'scale'
  if (layout === 'option_list' && choiceMedia(question.presentation, group).options.every(({ media }) => media.some((item) => item.role === 'option_icon'))) return 'scale'
  return 'list'
}
