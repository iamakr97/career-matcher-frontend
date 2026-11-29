import { useEffect, useMemo, useRef, useState } from 'react'
import { Group, Image as KonvaImage, Layer, Rect, Stage, Text, Transformer } from 'react-konva'
import type Konva from 'konva'
import { Button } from '@/components/ui/button'
import { safeMediaUrl } from '@/lib/assessment-contract'
import type { AssessmentMediaDto } from '@/types/assessment'
import type { PisaAction, PisaPiece, PisaPlacedPiece } from '@/types/pisa-assessment'

interface PisaCanvasProps {
  label: string
  width: number
  height: number
  objects: PisaPlacedPiece[]
  pieces: PisaPiece[]
  palette: ReadonlyMap<string, AssessmentMediaDto>
  allowedActions: readonly PisaAction[]
  lockedBackground?: AssessmentMediaDto
  protectedTextNodes?: readonly { id: string; text: string; x: number; y: number; fontSize: number }[]
  initialSelectedId?: string
  disabled: boolean
  onChange: (objects: PisaPlacedPiece[]) => void
  onMediaFailure: (mediaId: string) => void
  onReadiness?: (ready: boolean) => void
}
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const geometry = (piece: PisaPlacedPiece, width: number, height: number): PisaPlacedPiece => {
  const w = clamp(piece.width, 20 / width, 1)
  const h = clamp(piece.height, 20 / height, 1)
  const angle = piece.rotationDeg * Math.PI / 180
  const halfX = (Math.abs(Math.cos(angle)) * w * width + Math.abs(Math.sin(angle)) * h * height) / (2 * width)
  const halfY = (Math.abs(Math.sin(angle)) * w * width + Math.abs(Math.cos(angle)) * h * height) / (2 * height)
  if (halfX > .5 || halfY > .5) return piece
  return { ...piece, width: w, height: h, x: clamp(piece.x, halfX, 1 - halfX), y: clamp(piece.y, halfY, 1 - halfY) }
}
const TintedPiece = ({ image, color, width, height }: { image: HTMLImageElement; color?: string; width: number; height: number }) => {
  const displayed = useMemo(() => {
    if (!color) return image
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const context = canvas.getContext('2d')
    if (!context) return image
    context.drawImage(image, 0, 0)
    context.globalCompositeOperation = 'source-in'
    context.fillStyle = color
    context.fillRect(0, 0, canvas.width, canvas.height)
    return canvas
  }, [image, color])
  return <KonvaImage image={displayed} width={width} height={height} />
}
export const PisaCanvas = ({ label, width, height, objects, pieces, palette, allowedActions, lockedBackground, protectedTextNodes, initialSelectedId, disabled, onChange, onMediaFailure, onReadiness }: PisaCanvasProps) => {
  const wrapper = useRef<HTMLDivElement>(null)
  const transformer = useRef<Konva.Transformer>(null)
  const failure = useRef(onMediaFailure)
  const readiness = useRef(onReadiness)
  useEffect(() => { failure.current = onMediaFailure }, [onMediaFailure])
  useEffect(() => { readiness.current = onReadiness }, [onReadiness])
  const nodes = useRef(new Map<string, Konva.Group>())
  const [displayWidth, setDisplayWidth] = useState(width)
  const requiredMedia = [...palette.values(), ...(lockedBackground ? [lockedBackground] : [])]
  const mediaBinding = JSON.stringify(requiredMedia.map((item) => [item.mediaId, item.url, item.mediaType, item.fallback?.url, item.fallback?.mediaType]))
  const [imageState, setImageState] = useState<{ binding: string; images: Map<string, HTMLImageElement> }>({ binding: mediaBinding, images: new Map() })
  const images = useMemo(() => imageState.binding === mediaBinding ? imageState.images : new Map<string, HTMLImageElement>(), [imageState, mediaBinding])
  const resourceList = useRef(requiredMedia)
  useEffect(() => { resourceList.current = [...palette.values(), ...(lockedBackground ? [lockedBackground] : [])] }, [palette, lockedBackground])
  const [selected, setSelected] = useState<string | null>(initialSelectedId ?? null)
  const active = objects.find((object) => object.instanceId === selected)
  useEffect(() => {
    const element = wrapper.current
    if (!element) return
    const observer = new ResizeObserver(() => setDisplayWidth(Math.min(width, element.clientWidth || width)))
    observer.observe(element)
    return () => observer.disconnect()
  }, [width])
  useEffect(() => {
    let alive = true
    const handles: HTMLImageElement[] = []
    const entries = resourceList.current
    queueMicrotask(() => { if (alive) setImageState({ binding: mediaBinding, images: new Map() }) })
    for (const media of entries) {
      if (!safeMediaUrl(media.url)) { failure.current(media.mediaId); continue }
      const load = (url: string, fallback: boolean) => {
        const image = new Image()
        handles.push(image)
        image.onload = () => { if (alive) setImageState((old) => ({ binding: mediaBinding, images: new Map(old.binding === mediaBinding ? old.images : []).set(media.mediaId, image) })) }
        image.onerror = () => {
          if (!alive) return
          if (!fallback && media.fallback && safeMediaUrl(media.fallback.url)) load(media.fallback.url, true)
          else failure.current(media.mediaId)
        }
        image.src = url
      }
      load(media.url, false)
    }
    return () => { alive = false; for (const image of handles) { image.onload = null; image.onerror = null } }
  }, [mediaBinding])
  useEffect(() => {
    readiness.current?.(resourceList.current.every((media) => images.has(media.mediaId)))
  }, [images, mediaBinding])
  useEffect(() => {
    if (selected && !objects.some((object) => object.instanceId === selected)) setSelected(null)
  }, [objects, selected])
  useEffect(() => {
    const node = selected ? nodes.current.get(selected) : undefined
    if (node && transformer.current && !disabled) { transformer.current.nodes([node]); transformer.current.getLayer()?.batchDraw() }
    else transformer.current?.nodes([])
  }, [selected, objects, disabled])
  const commit = (id: string, update: (item: PisaPlacedPiece) => PisaPlacedPiece) => {
    if (disabled) return
    onChange(objects.map((item) => {
      if (item.instanceId !== id) return item
      const next = update(item)
      if (![next.x, next.y, next.width, next.height, next.rotationDeg].every(Number.isFinite) || next.x < 0 || next.x > 1 || next.y < 0 || next.y > 1 || next.width <= 0 || next.width > 1 || next.height <= 0 || next.height > 1 || next.rotationDeg < 0 || next.rotationDeg >= 360) return item
      return geometry(next, width, height)
    }))
  }
  const add = (piece: PisaPiece) => {
    if (disabled || !allowedActions.includes('add')) return
    const media = palette.get(piece.key)
    const image = media && images.get(media.mediaId)
    if (!image) { if (media) onMediaFailure(media.mediaId); return }
    const side = .18 * Math.min(width, height)
    const ratio = image.naturalWidth / Math.max(1, image.naturalHeight)
    const pixelWidth = ratio >= 1 ? side : side * ratio
    const pixelHeight = ratio >= 1 ? side / ratio : side
    const object: PisaPlacedPiece = { instanceId: crypto.randomUUID(), pieceKey: piece.key, x: .5, y: .5, width: pixelWidth / width, height: pixelHeight / height, rotationDeg: 0, zIndex: Math.max(-1, ...objects.map((item) => item.zIndex)) + 1 }
    onChange([...objects, object])
    setSelected(object.instanceId)
  }
  const scale = Math.min(1, displayWidth / width)
  return <div className="grid min-w-0 gap-3 rounded-xl border border-slate-200 bg-white p-3"><h3 className="font-semibold">{label}</h3><div ref={wrapper} className="min-w-0 w-full overflow-hidden rounded-lg border border-slate-200 bg-white"><Stage width={width * scale} height={height * scale} scaleX={scale} scaleY={scale} onMouseDown={(event) => { if (event.target === event.target.getStage()) setSelected(null) }}><Layer listening={false}><Rect width={width} height={height} fill="white" />{lockedBackground && images.get(lockedBackground.mediaId) && <KonvaImage image={images.get(lockedBackground.mediaId)} width={width} height={height} />}{protectedTextNodes?.map((node) => <Text key={node.id} text={node.text} x={node.x * width} y={node.y * height} fontSize={node.fontSize} fill="#0f172a" />)}</Layer><Layer>{[...objects].sort((a, b) => a.zIndex - b.zIndex).map((object) => {
    const media = palette.get(object.pieceKey)
    const image = media && images.get(media.mediaId)
    if (!image) return null
    const pixelWidth = object.width * width
    const pixelHeight = object.height * height
    return <Group key={object.instanceId} ref={(node) => { if (node) nodes.current.set(object.instanceId, node); else nodes.current.delete(object.instanceId) }} x={object.x * width} y={object.y * height} offsetX={pixelWidth / 2} offsetY={pixelHeight / 2} rotation={object.rotationDeg} draggable={!disabled && allowedActions.includes('move')} onClick={() => setSelected(object.instanceId)} onTap={() => setSelected(object.instanceId)} onDragEnd={(event) => commit(object.instanceId, (item) => ({ ...item, x: event.target.x() / width, y: event.target.y() / height }))} onTransformEnd={(event) => { const node = event.target; const nextWidth = pixelWidth * node.scaleX(); const nextHeight = pixelHeight * node.scaleY(); node.scaleX(1); node.scaleY(1); commit(object.instanceId, (item) => ({ ...item, x: node.x() / width, y: node.y() / height, width: nextWidth / width, height: nextHeight / height, rotationDeg: ((node.rotation() % 360) + 360) % 360 })) }}><TintedPiece image={image} color={object.color} width={pixelWidth} height={pixelHeight} /></Group>
  })}{!disabled && active && <Transformer ref={transformer} flipEnabled={false} rotateEnabled={allowedActions.includes('rotate')} enabledAnchors={allowedActions.includes('resize') ? undefined : []} boundBoxFunc={(oldBox, newBox) => newBox.width >= 20 && newBox.height >= 20 && newBox.width <= width && newBox.height <= height ? newBox : oldBox} />}</Layer></Stage></div><div className="grid gap-2"><p className="text-sm font-medium">Pieces</p><div className="flex flex-wrap gap-2">{pieces.map((piece) => <Button key={piece.key} type="button" variant="outline" className="min-h-11 whitespace-normal" disabled={disabled || !images.has(palette.get(piece.key)?.mediaId ?? '') || !allowedActions.includes('add')} onClick={() => add(piece)}>{piece.label}</Button>)}</div></div><div className="grid gap-2"><p className="text-sm font-medium">Placed pieces</p><div className="flex flex-wrap gap-2">{objects.map((object, index) => <Button key={object.instanceId} type="button" variant="outline" aria-pressed={selected === object.instanceId} disabled={disabled} onClick={() => setSelected(object.instanceId)}>{index + 1}. {pieces.find((piece) => piece.key === object.pieceKey)?.label ?? object.pieceKey}</Button>)}</div></div>{active && <div className="grid gap-2 rounded-lg bg-slate-50 p-3"><p className="text-sm font-medium">Selected: {pieces.find((piece) => piece.key === active.pieceKey)?.label ?? active.pieceKey}</p><div className="flex flex-wrap gap-2">{allowedActions.includes('move') && ([['Left', -.02, 0], ['Right', .02, 0], ['Up', 0, -.02], ['Down', 0, .02]] as const).map(([name, dx, dy]) => <Button key={name} type="button" variant="outline" disabled={disabled} onClick={() => commit(active.instanceId, (item) => ({ ...item, x: item.x + dx, y: item.y + dy }))}>Move {name}</Button>)}{allowedActions.includes('resize') && ([['Smaller', .9], ['Larger', 1.1]] as const).map(([name, factor]) => <Button key={name} type="button" variant="outline" disabled={disabled} onClick={() => commit(active.instanceId, (item) => ({ ...item, width: item.width * factor, height: item.height * factor }))}>{name}</Button>)}{allowedActions.includes('rotate') && <><Button type="button" variant="outline" disabled={disabled} onClick={() => commit(active.instanceId, (item) => ({ ...item, rotationDeg: (item.rotationDeg + 345) % 360 }))}>Rotate left</Button><Button type="button" variant="outline" disabled={disabled} onClick={() => commit(active.instanceId, (item) => ({ ...item, rotationDeg: (item.rotationDeg + 15) % 360 }))}>Rotate right</Button></>}{allowedActions.includes('remove') && <Button type="button" variant="outline" disabled={disabled} onClick={() => { onChange(objects.filter((item) => item.instanceId !== active.instanceId)); setSelected(null) }}>Remove piece</Button>}</div>{allowedActions.includes('recolour') && <label className="flex items-center gap-2 text-sm">Colour<input type="color" value={active.color ?? '#000000'} disabled={disabled} onChange={(event) => commit(active.instanceId, (item) => ({ ...item, color: event.target.value }))} /></label>}</div>}</div>
}
