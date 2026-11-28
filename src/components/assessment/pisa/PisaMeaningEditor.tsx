import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { PisaEditorFooter } from '@/components/assessment/pisa/PisaEditorShared'
import type { PisaEditorProps } from '@/components/assessment/pisa/PisaEditorShared'
import type { PisaResponse } from '@/types/pisa-assessment'

export const PisaMeaningEditor = ({ editor, draft, blocked, busy, locked, onOperation, onCheck }: PisaEditorProps<'meaning_roles_3part_v1'>) => {
  const initial: [Record<string, string>, Record<string, string>] = draft?.variant === 'meaning_roles_3part_v1' ? draft.ideas : [{}, {}]
  const [ideas, setIdeas] = useState<[Record<string, string>, Record<string, string>]>(initial)
  const output: PisaResponse = { variant: 'meaning_roles_3part_v1', ideas }
  const change = (index: 0 | 1, role: string, choice: string) => {
    if (blocked || busy || locked) return
    setIdeas((previous) => {
      const next: [Record<string, string>, Record<string, string>] = [{ ...previous[0] }, { ...previous[1] }]
      if (choice) next[index][role] = choice
      else delete next[index][role]
      return next
    })
  }
  return <div className="grid min-w-0 gap-5">
    {([0, 1] as const).map((index) => <fieldset key={index} disabled={blocked || busy || locked} className="min-w-0 rounded-xl border border-slate-200 bg-white p-4"><legend className="px-1 font-semibold">Idea {index + 1}</legend><div className="grid gap-5">{editor.roles.map((role) => <div key={role.key} className="grid gap-2"><h3 className="text-sm font-medium">{role.label}</h3><div className="grid gap-2 sm:grid-cols-2">{role.choices.map((choice) => <Button key={choice.key} type="button" variant="outline" aria-pressed={ideas[index][role.key] === choice.key} className="h-auto min-h-11 whitespace-normal text-left aria-pressed:border-teal-700 aria-pressed:bg-teal-50" onClick={() => change(index, role.key, choice.key)}>{choice.label}</Button>)}</div><Button type="button" variant="ghost" className="justify-self-start" disabled={!ideas[index][role.key]} onClick={() => change(index, role.key, '')}>Clear {role.label}</Button></div>)}</div><div className="mt-4 rounded-lg bg-slate-50 p-3 text-sm" aria-live="polite"><span className="font-medium">Preview: </span>{editor.roles.map((role) => role.choices.find((choice) => choice.key === ideas[index][role.key])?.label).filter(Boolean).join(' ') || 'Choose pieces to see your idea.'}</div></fieldset>)}
    <PisaEditorFooter output={output} editor={editor} blocked={blocked} busy={busy} locked={locked} onOperation={onOperation} onCheck={onCheck} />
  </div>
}
