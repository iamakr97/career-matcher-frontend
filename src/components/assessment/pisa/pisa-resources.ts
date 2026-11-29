import { safeMediaUrl } from '@/lib/assessment-contract'
import type { AssessmentMediaDto, AssessmentQuestionDto } from '@/types/assessment'
import type { PisaEditor } from '@/types/pisa-assessment'
import type { PisaPlacedPiece } from '@/types/pisa-assessment'
import { validPisaOutput } from '@/lib/pisa-contract'

export interface PisaResources {
  stimulus: AssessmentMediaDto[]
  palettes: Map<string, AssessmentMediaDto>
  baseline: AssessmentMediaDto | null
  problem: string | null
  posterTemplate?: PisaNormalizedPosterBaseline | null
}

export const resolvePisaResources = (question: AssessmentQuestionDto, editor: PisaEditor): PisaResources => {
  const mediaById = new Map<string, AssessmentMediaDto>()
  let problem: string | null = null
  for (const media of question.presentation.media) {
    const previous = mediaById.get(media.mediaId)
    if (previous) problem = 'media_binding_conflict'
    else mediaById.set(media.mediaId, media)
  }
  const stimulus: AssessmentMediaDto[] = []
  const displayed = new Set<string>()
  for (const media of question.presentation.media) {
    if ((media.role === 'stimulus' || media.role === 'supporting') && !displayed.has(media.mediaId)) {
      stimulus.push(media)
      displayed.add(media.mediaId)
    }
  }
  const palettes = new Map<string, AssessmentMediaDto>()
  if ('pieces' in editor) {
    if (!editor.pieceAssets || editor.pieceAssets.length !== editor.pieces.length || new Set(editor.pieceAssets.map((item) => item.pieceKey)).size !== editor.pieces.length) problem = 'palette_binding_missing'
    for (const piece of editor.pieces) {
      const mapping = editor.pieceAssets?.find((asset) => asset.pieceKey === piece.key)
      const media = mapping && mediaById.get(mapping.mediaId)
      if (!mapping || !media || media.role !== 'palette' || !['image', 'svg'].includes(media.mediaType) || !safeMediaUrl(mapping.url) || mapping.url !== media.url) problem = 'palette_binding_missing'
      else palettes.set(piece.key, media)
    }
  }
  let baseline: AssessmentMediaDto | null = null
  if (editor.variant === 'poster_template_v1') {
    const media = mediaById.get(editor.baselineMediaId)
    if (media?.role !== 'baseline' || !['image', 'svg'].includes(media.mediaType) || !safeMediaUrl(media.url)) problem = 'baseline_binding_missing'
    else baseline = media
  }
  if (editor.variant === 'comic_locked_panels_v1' && stimulus.length !== 2) problem = 'comic_reference_missing'
  return { stimulus, palettes, baseline, problem }
}

const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0
const normalized = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
export interface PisaNormalizedPosterBaseline {
  baselineId: string
  taskId: string
  baselineVersion: number
  canvas: { width: number; height: number; coordinateSystem: 'normalised_0_1' }
  fixedText: string[]
  protectedTextNodes: { id: string; text: string; x: number; y: number; fontSize: number; locked: true }[]
  objects: PisaPlacedPiece[]
}
const posterShape = (value: unknown): value is PisaNormalizedPosterBaseline => record(value) && typeof value.baselineId === 'string' && typeof value.taskId === 'string' && Number.isSafeInteger(value.baselineVersion) && record(value.canvas) && positive(value.canvas.width) && positive(value.canvas.height) && value.canvas.coordinateSystem === 'normalised_0_1' && Array.isArray(value.fixedText) && value.fixedText.every((text) => typeof text === 'string') && Array.isArray(value.protectedTextNodes) && value.protectedTextNodes.every((node) => record(node) && typeof node.id === 'string' && typeof node.text === 'string' && normalized(node.x) && normalized(node.y) && positive(node.fontSize) && node.locked === true) && Array.isArray(value.objects)
export const parsePosterBaseline = (value: unknown, editor: Extract<PisaEditor, { variant: 'poster_template_v1' }>, taskId: string): PisaNormalizedPosterBaseline | null => {
  if (!posterShape(value) || value.baselineId !== editor.baselineId || value.taskId !== taskId || value.baselineVersion !== editor.baselineVersion || value.fixedText.length !== editor.protectedText.length || value.fixedText.some((text, index) => text !== editor.protectedText[index])) return null
  const nodes = value.protectedTextNodes
  if (nodes.length !== editor.protectedText.length || nodes.some((node, index) => !record(node) || typeof node.id !== 'string' || !node.id || node.text !== editor.protectedText[index] || !normalized(node.x) || !normalized(node.y) || !positive(node.fontSize) || node.locked !== true) || new Set(nodes.map((node) => record(node) ? node.id : null)).size !== nodes.length) return null
  const objects = value.objects
  if (objects.length !== editor.editableDecorationIds.length || !validPisaOutput({ variant: 'poster_template_v1', final: { objects } }, editor) || new Set(objects.map((item) => record(item) ? item.instanceId : null)).size !== objects.length || objects.some((item) => !record(item) || !editor.editableDecorationIds.includes(String(item.instanceId)))) return null
  return value
}

export const validScheduleBaseline = (value: unknown, editor: Extract<PisaEditor, { variant: 'timed_allocation_template_v1' }>, taskId: string): boolean => {
  if (!record(value) || value.baselineId !== editor.baselineId || value.taskId !== taskId || value.baselineVersion !== editor.baselineVersion || value.resourceCount !== editor.resourceCount || value.totalMinutes !== editor.totalMinutes || !Number.isSafeInteger(editor.totalMinutes) || editor.totalMinutes <= 0 || !Number.isSafeInteger(editor.baselineVersion) || editor.baselineVersion <= 0 || editor.resourceCount !== 1 || editor.originalLocked !== true || !Array.isArray(value.originalTurns)) return false
  const original = editor.baseline.waterSlots ?? []
  const codes = editor.groupLabels.map((group) => group.code)
  if (codes.length !== 3 || new Set(codes).size !== 3 || editor.groupLabels.some((group) => !group.code.trim() || !group.label.trim()) || original.length !== 3 || new Set(original.map((slot) => slot.group)).size !== 3 || original.some((slot) => !codes.includes(slot.group) || !Number.isSafeInteger(slot.minutes) || slot.minutes < 0) || original.filter((slot) => slot.minutes > 0).length !== 2) return false
  let total = 0
  for (const slot of original) { total += slot.minutes; if (!Number.isSafeInteger(total)) return false }
  if (total !== editor.totalMinutes || value.originalTurns.length !== original.length || !value.originalTurns.every((turn, index) => record(turn) && turn.group === original[index].group && turn.minutes === original[index].minutes)) return false
  if (Array.isArray(value.groupLabels)) return value.groupLabels.length === 3 && value.groupLabels.every((group, index) => record(group) && group.code === editor.groupLabels[index].code && group.label === editor.groupLabels[index].label)
  return record(value.groupLabels) && Object.keys(value.groupLabels).length === 3 && editor.groupLabels.every((group) => record(value.groupLabels) && Object.hasOwn(value.groupLabels, group.code) && value.groupLabels[group.code] === group.label)
}
