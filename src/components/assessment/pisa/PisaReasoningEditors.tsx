import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { humanLabel, PisaEditorFooter } from '@/components/assessment/pisa/PisaEditorShared'
import type { PisaEditorProps } from '@/components/assessment/pisa/PisaEditorShared'
import type { PisaBaseline, PisaCauseChain, PisaCloth, PisaResponse } from '@/types/pisa-assessment'

const selectClass = 'min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus-visible:outline-2 focus-visible:outline-teal-700'
const cardClass = 'grid min-w-0 gap-3 rounded-xl border border-slate-200 bg-white p-4'
const Select = ({ label, value, options, disabled, onChange }: { label: string; value: string; options: { key: string; label: string }[]; disabled: boolean; onChange: (value: string) => void }) => <label className="grid min-w-0 gap-1 text-sm font-medium">{label}<select className={selectClass} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}><option value="">Choose an option</option>{options.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}</select></label>
const keyed = (items: readonly string[]) => items.map((key) => ({ key, label: humanLabel(key) }))
const completeOriginal = (original: PisaBaseline['generalExperiment']): boolean => {
  if (!original) return false
  switch (original.kind) {
    case 'paper_bridge': return !!original.bridgeA?.paperLength && Number.isFinite(original.bridgeA.weights) && !!original.bridgeB?.paperLength && Number.isFinite(original.bridgeB.weights) && !!original.check
    case 'toy_car': return !!original.surfaceA && !!original.surfaceB && !!original.startA && !!original.startB && !!original.check
    case 'ice_melting': return !!original.iceA && !!original.iceB && !!original.checkA && !!original.checkB && !!original.check
    case 'seed_growth': return !!original.cupA?.size && !!original.cupA.water && !!original.cupA.light && !!original.cupB?.size && !!original.cupB.water && !!original.cupB.light && !!original.check
    case 'paper_plane': return !!original.planeA?.paper && !!original.planeA.throw && !!original.planeA.start && !!original.planeB?.paper && !!original.planeB.throw && !!original.planeB.start && !!original.check
  }
}
type CausalChoice = Partial<PisaCauseChain>
export const PisaCausalEditor = ({ editor, draft, blocked, busy, locked, onOperation, onCheck }: PisaEditorProps<'causal_pair_v1'>) => {
  const [reasons, setReasons] = useState<[CausalChoice, CausalChoice]>(draft?.variant === 'causal_pair_v1' ? draft.reasons : [{}, {}])
  const disabled = blocked || busy || locked
  const change = (index: 0 | 1, field: keyof PisaCauseChain, value: string) => {
    if (disabled) return
    setReasons((old) => {
      const next: [CausalChoice, CausalChoice] = [{ ...old[0] }, { ...old[1] }]
      if (field === 'causeKey') {
        next[index].causeKey = value || undefined
        const choices = editor.parts.changesByCause.find((item) => item.causeKey === value)?.changes ?? []
        if (!choices.some((item) => item.key === next[index].changeKey)) next[index].changeKey = undefined
      } else next[index][field] = value || undefined
      return next
    })
  }
  const complete = reasons.every((reason) => reason.causeKey && reason.changeKey && reason.effectKey && reason.link)
  const output: PisaResponse | null = complete ? { variant: 'causal_pair_v1', reasons: [
    { causeKey: reasons[0].causeKey!, changeKey: reasons[0].changeKey!, effectKey: reasons[0].effectKey!, link: reasons[0].link! },
    { causeKey: reasons[1].causeKey!, changeKey: reasons[1].changeKey!, effectKey: reasons[1].effectKey!, link: reasons[1].link! },
  ] } : null
  return <div className="grid gap-5">{([0, 1] as const).map((index) => <fieldset key={index} disabled={disabled} className={cardClass}><legend className="px-1 font-semibold">Reason {index + 1}</legend><Select label="Cause" value={reasons[index].causeKey ?? ''} options={editor.parts.cause} disabled={disabled} onChange={(value) => change(index, 'causeKey', value)} /><Select label="Change" value={reasons[index].changeKey ?? ''} options={editor.parts.changesByCause.find((item) => item.causeKey === reasons[index].causeKey)?.changes ?? []} disabled={disabled || !reasons[index].causeKey} onChange={(value) => change(index, 'changeKey', value)} /><Select label="Effect" value={reasons[index].effectKey ?? ''} options={editor.parts.effect} disabled={disabled} onChange={(value) => change(index, 'effectKey', value)} /><Select label="Link" value={reasons[index].link ?? ''} options={keyed(editor.links)} disabled={disabled} onChange={(value) => change(index, 'link', value)} /><p className="text-sm text-slate-600">{[reasons[index].causeKey, reasons[index].changeKey, reasons[index].effectKey].map((key) => key ? humanLabel(key) : '…').join(' → ')}</p></fieldset>)}<PisaEditorFooter output={output} editor={editor} blocked={blocked} busy={busy} locked={locked} onOperation={onOperation} onCheck={onCheck} /></div>
}

export const PisaClothEditor = ({ editor, draft, blocked, busy, locked, onOperation, onCheck }: PisaEditorProps<'cloth_experiment_v1'>) => {
  const original = editor.baseline.clothExperiment
  const initial = (cloth?: PisaCloth) => ({ size: cloth && editor.sizes.includes(cloth.size) ? cloth.size : '', cups: cloth && editor.cupCounts.includes(cloth.cups) ? String(cloth.cups) : '' })
  const [clothA, setClothA] = useState(() => draft?.variant === 'cloth_experiment_v1' ? { size: draft.clothA.size, cups: String(draft.clothA.cups) } : initial(original?.clothA))
  const [clothB, setClothB] = useState(() => draft?.variant === 'cloth_experiment_v1' ? { size: draft.clothB.size, cups: String(draft.clothB.cups) } : initial(original?.clothB))
  const [check, setCheck] = useState(() => draft?.variant === 'cloth_experiment_v1' ? draft.check : editor.checks.some((item) => item.key === original?.check) ? original?.check ?? '' : '')
  const [repeats, setRepeats] = useState(() => draft?.variant === 'cloth_experiment_v1' ? String(draft.repeats) : original && editor.repeatCounts.includes(original.repeats) ? String(original.repeats) : '')
  const disabled = blocked || busy || locked
  const output: PisaResponse | null = clothA.size && clothA.cups && clothB.size && clothB.cups && check && repeats ? { variant: 'cloth_experiment_v1', clothA: { size: clothA.size, cups: Number(clothA.cups) }, clothB: { size: clothB.size, cups: Number(clothB.cups) }, check, repeats: Number(repeats) } : null
  return <div className="grid gap-5">{original && <section className={cardClass}><h3 className="font-semibold">Original experiment</h3><p className="text-sm">Cloth A: {humanLabel(original.clothA.size)}, {original.clothA.cups} cups · Cloth B: {humanLabel(original.clothB.size)}, {original.clothB.cups} cups</p><p className="text-sm">Check: {humanLabel(original.check)} · Repeats: {original.repeats}</p></section>}{([{ label: 'Cloth A', value: clothA, set: setClothA }, { label: 'Cloth B', value: clothB, set: setClothB }] as const).map((cloth) => <fieldset key={cloth.label} disabled={disabled} className={cardClass}><legend className="px-1 font-semibold">{cloth.label}</legend><Select label="Size" value={cloth.value.size} options={keyed(editor.sizes)} disabled={disabled} onChange={(value) => cloth.set((old) => ({ ...old, size: value }))} /><Select label="Cups" value={cloth.value.cups} options={editor.cupCounts.map((count) => ({ key: String(count), label: String(count) }))} disabled={disabled} onChange={(value) => cloth.set((old) => ({ ...old, cups: value }))} /></fieldset>)}<Select label="Check" value={check} options={editor.checks} disabled={disabled} onChange={setCheck} /><Select label="Repeats" value={repeats} options={editor.repeatCounts.map((count) => ({ key: String(count), label: String(count) }))} disabled={disabled} onChange={setRepeats} /><PisaEditorFooter output={output} editor={editor} blocked={blocked} busy={busy} locked={locked} onOperation={onOperation} onCheck={onCheck} /></div>
}

export const PisaGeneralExperimentEditor = ({ editor, draft, blocked, busy, locked, onOperation, onCheck }: PisaEditorProps<'general_experiment_v1'>) => {
  const original = editor.baseline.generalExperiment
  const originalReady = completeOriginal(original)
  const [changes, setChanges] = useState<string[]>(draft?.variant === 'general_experiment_v1' ? draft.changes : [])
  const [check, setCheck] = useState(() => draft?.variant === 'general_experiment_v1' ? draft.check : editor.checks.some((item) => item.key === original?.check) ? original?.check ?? '' : '')
  const [repeats, setRepeats] = useState(() => draft?.variant === 'general_experiment_v1' ? String(draft.repeats) : original && editor.repeatCounts.includes(original.repeats) ? String(original.repeats) : '')
  const disabled = blocked || busy || locked
  const output: PisaResponse | null = check && repeats ? { variant: 'general_experiment_v1', changes, check, repeats: Number(repeats) } : null
  const originalDetails = original ? Object.entries(original).filter(([key]) => key !== 'kind').map(([key, value]) => <p key={key} className="text-sm"><span className="font-medium">{humanLabel(key)}:</span> {typeof value === 'object' && value !== null ? Object.entries(value).map(([part, detail]) => `${humanLabel(part)} ${detail}`).join(', ') : String(value)}</p>) : null
  return <div className="grid gap-5">{!originalReady && <p role="alert">The issued original experiment is incomplete. Check the current state before continuing.</p>}{original && <section className={cardClass}><h3 className="font-semibold">Original {humanLabel(original.kind)} experiment</h3>{originalDetails}</section>}<fieldset disabled={disabled} className={cardClass}><legend className="px-1 font-semibold">Changes</legend>{editor.changeChoices.map((choice) => <label key={choice} className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={changes.includes(choice)} onChange={() => setChanges((old) => old.includes(choice) ? old.filter((item) => item !== choice) : [...old, choice])} />{humanLabel(choice)}</label>)}{changes.map((choice, index) => <div key={choice} className="flex items-center gap-2 text-sm"><span>{index + 1}. {humanLabel(choice)}</span><Button type="button" variant="outline" disabled={disabled || index === 0} onClick={() => setChanges((old) => { const next = [...old]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; return next })}>Up</Button><Button type="button" variant="outline" disabled={disabled || index === changes.length - 1} onClick={() => setChanges((old) => { const next = [...old]; [next[index], next[index + 1]] = [next[index + 1], next[index]]; return next })}>Down</Button></div>)}</fieldset><Select label="Check" value={check} options={editor.checks} disabled={disabled} onChange={setCheck} /><Select label="Repeats" value={repeats} options={editor.repeatCounts.map((count) => ({ key: String(count), label: String(count) }))} disabled={disabled} onChange={setRepeats} /><PisaEditorFooter output={output} editor={editor} blocked={blocked || !originalReady} busy={busy} locked={locked} onOperation={onOperation} onCheck={onCheck} /></div>
}

export const PisaStoryRevisionEditor = ({ editor, draft, blocked, busy, locked, onOperation, onCheck }: PisaEditorProps<'story_revision_v1'>) => {
  const original = editor.baseline.storyRevision
  const [choices, setChoices] = useState<Record<string, string>>(draft?.variant === 'story_revision_v1' ? draft.choices : {})
  const [shortLine, setShortLine] = useState(draft?.variant === 'story_revision_v1' ? draft.shortLine ?? '' : '')
  const disabled = blocked || busy || locked
  const canWrite = editor.optionalShortLine && Number.isSafeInteger(editor.shortLineLimit) && (editor.shortLineLimit ?? 0) > 0
  const output: PisaResponse = { variant: 'story_revision_v1', choices, ...(canWrite && shortLine ? { shortLine } : {}) }
  return <div className="grid gap-5">{original && <section className={cardClass}><h3 className="font-semibold">Original story</h3><p className="whitespace-pre-wrap text-sm">{original.story}</p><p className="text-sm"><span className="font-medium">Original ending:</span> {original.originalEnding}</p><ul className="list-disc pl-5 text-sm">{original.lockedFacts.map((fact, index) => <li key={index}>{fact}</li>)}</ul></section>}<fieldset disabled={disabled} className={cardClass}><legend className="px-1 font-semibold">Your revision</legend>{editor.storyPieces.groups.map((group) => <div key={group.key} className="grid gap-2"><h3 className="text-sm font-medium">{humanLabel(group.key)}</h3><div className="grid gap-2 sm:grid-cols-2">{group.choices.map((choice) => <Button key={choice.key} type="button" variant="outline" aria-pressed={choices[group.key] === choice.key} className="h-auto min-h-11 whitespace-normal aria-pressed:border-teal-700 aria-pressed:bg-teal-50" onClick={() => setChoices((old) => ({ ...old, [group.key]: choice.key }))}>{choice.label}</Button>)}</div><Button type="button" variant="ghost" className="justify-self-start" disabled={disabled || !choices[group.key]} onClick={() => setChoices((old) => { const next = { ...old }; delete next[group.key]; return next })}>Clear</Button></div>)}<p className="rounded-lg bg-slate-50 p-3 text-sm" aria-live="polite">{editor.storyPieces.groups.map((group) => group.choices.find((choice) => choice.key === choices[group.key])?.label).filter(Boolean).join(' · ') || 'Choose story pieces to preview your revision.'}</p></fieldset>{canWrite && <label className="grid gap-1 text-sm">Optional short line<input className={selectClass} value={shortLine} maxLength={editor.shortLineLimit ?? undefined} disabled={disabled} onChange={(event) => setShortLine(event.target.value)} /></label>}<PisaEditorFooter output={output} editor={editor} blocked={blocked || !original} busy={busy} locked={locked} onOperation={onOperation} onCheck={onCheck} /></div>
}
