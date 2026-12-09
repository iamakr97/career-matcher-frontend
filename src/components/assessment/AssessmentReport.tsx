import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { AssessmentReportResponseDto, PsychometricModel } from '@/types/assessment'

const sectionIds: Record<PsychometricModel, string> = { riasec: 'riasec', big_five: 'big_five', oecd_sses: 'oecd_sses', chc: 'chc', pisa_creative_thinking: 'pisa_creative_thinking', sdt: 'sdt', scct: 'scct' }
const readinessMs = 15000

export const AssessmentReport = ({ report }: { report: AssessmentReportResponseDto }) => {
  const frame = useRef<HTMLIFrameElement>(null)
  const printing = useRef(false)
  const printGeneration = useRef(0)
  const printCleanup = useRef<(() => void) | null>(null)
  const [height, setHeight] = useState(1)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState(false)
  const [printingUi, setPrintingUi] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const iframe = frame.current
    if (!iframe || report.status !== 'ready' || !report.html || !report.content || !report.generatedAt) return
    let disposed = false
    let loadGeneration = 0
    let observer: ResizeObserver | undefined
    let frameId = 0
    let watchdog = 0
    let resourcesTimer = 0
    let preparingDocument: Document | null = null
    let completedDocument: Document | null = null
    const cleanupResourceListeners: (() => void)[] = []
    const identity = `${report.assessmentId}:${report.reportId}:${report.generatedAt}:${attempt}:${report.html}`
    const current = () => !disposed && frame.current === iframe && iframe.dataset.reportIdentity === identity
    const fail = () => {
      window.clearTimeout(watchdog)
      window.clearTimeout(resourcesTimer)
      cleanupResourceListeners.splice(0).forEach((cleanup) => cleanup())
      observer?.disconnect()
      if (current()) { setReady(false); setError(true) }
    }
    const measure = () => {
      if (!current()) return
      const doc = iframe.contentDocument
      const root = doc?.querySelector('main#psychometric-report')
      if (!doc || !root) return
      const sections = Array.from(root.children)
      const elements = [root, ...sections]
      const bounds = elements.map((element) => {
        const style = doc.defaultView?.getComputedStyle(element)
        const rect = element.getBoundingClientRect()
        const marginBottom = Number.parseFloat(style?.marginBottom ?? '0') || 0
        const marginTop = Number.parseFloat(style?.marginTop ?? '0') || 0
        return { top: rect.top - marginTop, bottom: rect.bottom + marginBottom }
      })
      const top = Math.min(...bounds.map((bound) => bound.top))
      const bottom = Math.max(...bounds.map((bound) => bound.bottom))
      const next = Math.max(1, Math.ceil(bottom - top))
      setHeight((previous) => Math.abs(previous - next) > 1 ? next : previous)
    }
    const scheduleMeasure = () => {
      window.cancelAnimationFrame(frameId)
      frameId = window.requestAnimationFrame(measure)
    }
    const loaded = async () => {
      if (!current()) return
      const run = ++loadGeneration
      const doc = iframe.contentDocument
      if (!doc || doc.URL !== 'about:srcdoc' || doc.readyState !== 'complete' || !doc.head || !doc.body) return
      if (doc === completedDocument || doc === preparingDocument) return
      const roots = doc.querySelectorAll('main#psychometric-report')
      if (roots.length !== 1) { fail(); return }
      const root = roots[0]
      const expected = ['cover', 'summary', ...report.content!.chapters.map((chapter) => sectionIds[chapter.model])]
      const actual = Array.from(root.children).map((element) => element.getAttribute('data-report-section'))
      if (actual.length !== expected.length || actual.some((section, index) => section !== expected[index])) { fail(); return }
      preparingDocument = doc
      observer?.disconnect()
      setReady(false)
      setError(false)
      const waitFor = (target: EventTarget, success: string, failure: string) => new Promise<void>((resolve, reject) => {
        const onSuccess = () => { cleanup(); resolve() }
        const onFailure = () => { cleanup(); reject(new Error('Report resource failed')) }
        const cleanup = () => { target.removeEventListener(success, onSuccess); target.removeEventListener(failure, onFailure) }
        target.addEventListener(success, onSuccess, { once: true })
        target.addEventListener(failure, onFailure, { once: true })
        cleanupResourceListeners.push(cleanup)
      })
      try {
        const styles = Array.from(doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'))
        const images = Array.from(doc.images)
        const stylesheetReady = styles.map((link) => link.sheet ? Promise.resolve() : waitFor(link, 'load', 'error'))
        const imageReady = images.map(async (item) => {
          if (!item.complete) await waitFor(item, 'load', 'error')
          if (item.naturalWidth <= 0 || item.naturalHeight <= 0) throw new Error('Report image unavailable')
          if (typeof item.decode === 'function') await item.decode()
        })
        const fonts = doc.fonts ? doc.fonts.ready.then(() => undefined) : Promise.resolve()
        await Promise.race([Promise.all([...stylesheetReady, ...imageReady, fonts]), new Promise<never>((_, reject) => { resourcesTimer = window.setTimeout(() => reject(new Error('Report resources timed out')), readinessMs) })])
        if (!current() || run !== loadGeneration || iframe.contentDocument !== doc) return
        window.clearTimeout(watchdog)
        window.clearTimeout(resourcesTimer)
        cleanupResourceListeners.splice(0).forEach((cleanup) => cleanup())
        measure()
        observer = new ResizeObserver(scheduleMeasure)
        observer.observe(root)
        Array.from(root.children).forEach((element) => observer?.observe(element))
        completedDocument = doc
        preparingDocument = null
        setReady(true)
      } catch { if (current() && run === loadGeneration && iframe.contentDocument === doc) { preparingDocument = null; fail() } }
    }
    setReady(false)
    setError(false)
    setHeight(1)
    watchdog = window.setTimeout(fail, readinessMs)
    iframe.addEventListener('load', loaded)
    window.addEventListener('resize', scheduleMeasure)
    if (iframe.contentDocument?.readyState === 'complete') void loaded()
    return () => {
      disposed = true
      loadGeneration += 1
      printGeneration.current += 1
      window.clearTimeout(watchdog)
      window.clearTimeout(resourcesTimer)
      cleanupResourceListeners.splice(0).forEach((cleanup) => cleanup())
      iframe.removeEventListener('load', loaded)
      window.removeEventListener('resize', scheduleMeasure)
      observer?.disconnect()
      window.cancelAnimationFrame(frameId)
      printCleanup.current?.()
      printCleanup.current = null
      printing.current = false
      setPrintingUi(false)
    }
  }, [report.assessmentId, report.content, report.generatedAt, report.html, report.reportId, report.status, attempt])

  if (report.status !== 'ready' || !report.html || !report.generatedAt || !report.content) return null

  const print = () => {
    const iframe = frame.current
    const win = iframe?.contentWindow
    if (!ready || error || printing.current || !iframe || !win || iframe.contentDocument?.readyState !== 'complete' || iframe.dataset.reportIdentity !== `${report.assessmentId}:${report.reportId}:${report.generatedAt}:${attempt}:${report.html}`) return
    printing.current = true
    setPrintingUi(true)
    const generation = ++printGeneration.current
    const printDocument = iframe.contentDocument
    const printIdentity = iframe.dataset.reportIdentity
    const finish = () => {
      if (printGeneration.current !== generation || frame.current !== iframe || iframe.contentWindow !== win || iframe.contentDocument !== printDocument || iframe.dataset.reportIdentity !== printIdentity) return
      cleanup()
      printing.current = false
      setPrintingUi(false)
    }
    const afterPrint = () => finish()
    const recovery = window.setTimeout(finish, 120000)
    const cleanup = () => {
      window.clearTimeout(recovery)
      win.removeEventListener('afterprint', afterPrint)
      if (printCleanup.current === cleanup) printCleanup.current = null
    }
    printCleanup.current?.()
    printCleanup.current = cleanup
    win.addEventListener('afterprint', afterPrint, { once: true })
    try { win.print() } catch { finish() }
  }

  return <section className="w-full min-w-0">
    <h2 className="text-2xl font-semibold">Your assessment report</h2>
    <p className="my-3 text-sm text-muted-foreground">Generated {new Date(report.generatedAt).toLocaleDateString()}</p>
    <Button type="button" className="mb-1" disabled={!ready || error || printingUi} onClick={print}>Download PDF</Button>
    <p className="mb-4 text-xs text-muted-foreground">Choose Save as PDF in the print dialog.</p>
    {!ready && !error && <p role="status" className="mb-3 text-sm text-slate-600">{printingUi ? 'Preparing the print dialog…' : 'Preparing your report document…'}</p>}
    {printingUi && <p role="status" className="mb-3 text-sm text-slate-600">Print dialog open. Save or cancel to continue.</p>}
    {error && <div role="alert" className="mb-3 flex flex-wrap items-center gap-3 text-sm text-red-700"><span>The report document could not be loaded. Try loading the document again.</span><Button type="button" variant="outline" onClick={() => { setReady(false); setError(false); setAttempt((value) => value + 1) }}>Retry loading document</Button></div>}
    <div className="w-full min-w-0 overflow-x-auto" tabIndex={0} aria-label="Scrollable report document">
      <iframe key={`${report.reportId}:${report.generatedAt}:${attempt}`} ref={frame} data-report-identity={`${report.assessmentId}:${report.reportId}:${report.generatedAt}:${attempt}:${report.html}`} title="Your assessment report" sandbox="allow-same-origin allow-modals" referrerPolicy="no-referrer" srcDoc={report.html} scrolling="no" style={{ height }} className="block w-full min-w-[760px] border-0 bg-white" />
    </div>
  </section>
}
