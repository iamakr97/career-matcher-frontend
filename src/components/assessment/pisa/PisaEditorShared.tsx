import { useEffect, useRef, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { OperationOutcome } from '@/hooks/useAssessmentSession'
import { validPisaOutput } from '@/lib/pisa-contract'
import type { AssessmentOperationIntent } from '@/types/assessment'
import type { PisaEditor, PisaResponse } from '@/types/pisa-assessment'
import type { PisaResources } from '@/components/assessment/pisa/pisa-resources'

export type EditorFor<V extends PisaEditor['variant']> = Extract<PisaEditor, { variant: V }>
export type OutputFor<V extends PisaResponse['variant']> = Extract<PisaResponse, { variant: V }>
export interface PisaEditorProps<V extends PisaEditor['variant']> {
  editor: EditorFor<V>
  draft: PisaResponse | null
  resources: PisaResources
  blocked: boolean
  busy: boolean
  locked: boolean
  onOperation: (intent: AssessmentOperationIntent) => Promise<OperationOutcome>
  onCheck: () => void
  canInterrupt?: boolean
}

export const humanLabel = (key: string): string => key.replaceAll('_', ' ')

export const useEditorHistory = <T,>(initial: T) => {
  const [past, setPast] = useState<T[]>([])
  const [present, setPresent] = useState(initial)
  const [future, setFuture] = useState<T[]>([])
  const commit = (next: T) => {
    if (JSON.stringify(next) === JSON.stringify(present)) return
    setPast((old) => [...old.slice(-39), present])
    setPresent(next)
    setFuture([])
  }
  const undo = () => {
    if (!past.length) return
    setFuture((old) => [present, ...old])
    setPresent(past[past.length - 1])
    setPast(past.slice(0, -1))
  }
  const redo = () => {
    if (!future.length) return
    setPast((old) => [...old.slice(-39), present])
    setPresent(future[0])
    setFuture(future.slice(1))
  }
  return { present, commit, undo, redo, canUndo: past.length > 0, canRedo: future.length > 0 }
}

interface FooterProps {
  output: PisaResponse | null
  editor: PisaEditor
  blocked: boolean
  busy: boolean
  locked: boolean
  onOperation: (intent: AssessmentOperationIntent) => Promise<OperationOutcome>
  onCheck: () => void
}
export const PisaEditorFooter = ({ output, editor, blocked, busy, locked, onOperation, onCheck }: FooterProps) => {
  const sending = useRef(false)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const [action, setAction] = useState<'draft' | 'submit' | null>(null)
  const [notice, setNotice] = useState('')
  const canDraft = output !== null && validPisaOutput(output, editor)
  const canSubmit = output !== null && validPisaOutput(output, editor, true)
  const send = async (operation: 'draft' | 'submit') => {
    if (sending.current || blocked || busy || locked || output === null || !validPisaOutput(output, editor, operation === 'submit')) return
    sending.current = true
    setAction(operation)
    setNotice('')
    try {
      const response = { kind: 'constructed_activity' as const, output }
      const result = await onOperation(operation === 'draft' ? { operation: 'draft', response } : { operation: 'submit', response })
      if (!mounted.current) return
      if (result === 'accepted' && operation === 'draft') setNotice('Draft saved')
      else if (result === 'reconciled') setNotice('Current saved state recovered. Check the activity before continuing.')
      else if (result === 'rejected') setNotice('This response was not accepted. Check the current state and try again.')
      else if (result === 'not_sent') setNotice('Check current state or load the newer saved draft before continuing.')
    } finally {
      sending.current = false
      if (mounted.current) setAction(null)
    }
  }
  return <div className="grid gap-3 border-t border-slate-200 pt-4">
    {!canSubmit && <p className="text-sm text-slate-600">Complete the required fields to continue.</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" disabled={blocked || busy || locked || action !== null || !canDraft} onClick={() => void send('draft')}>{action === 'draft' && <LoaderCircle className="size-4 animate-spin" />}Save draft</Button>
      <Button type="button" disabled={blocked || busy || locked || action !== null || !canSubmit} onClick={() => void send('submit')}>{action === 'submit' && <LoaderCircle className="size-4 animate-spin" />}Submit &amp; Continue</Button>
      {!busy && !locked && <Button type="button" variant="outline" onClick={onCheck}>Check current state</Button>}
    </div>
    <p aria-live="polite" className="text-sm text-slate-600">{action ? 'Saving response…' : notice}</p>
  </div>
}
