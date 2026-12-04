import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { AssessmentReportResponseDto } from '@/types/assessment'

export const AssessmentReport = ({ report }: { report: AssessmentReportResponseDto }) => {
  const frame = useRef<HTMLIFrameElement>(null)
  const printing = useRef(false)
  const [height, setHeight] = useState(1)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const iframe = frame.current
    if (!iframe || report.status !== 'ready' || !report.html) return
    let disposed = false
    let observer: ResizeObserver | undefined
    let frameId = 0
    let loadGeneration = 0
    const current = () => !disposed && frame.current === iframe && iframe.dataset.reportId === report.reportId
    const measure = () => {
      if (!current()) return
      const doc = iframe.contentDocument
      if (!doc?.body) return
      const origin = doc.body.getBoundingClientRect().top
      const bottom = Array.from(doc.body.children).reduce((value, child) => {
        const margin = Number.parseFloat(doc.defaultView?.getComputedStyle(child).marginBottom ?? '0') || 0
        return Math.max(value, child.getBoundingClientRect().bottom + margin)
      }, origin)
      const padding = Number.parseFloat(doc.defaultView?.getComputedStyle(doc.body).paddingBottom ?? '0') || 0
      const next = Math.max(1, Math.ceil(bottom - origin + padding))
      setHeight((previous) => Math.abs(previous - next) > 1 ? next : previous)
    }
    const scheduleMeasure = () => {
      window.cancelAnimationFrame(frameId)
      frameId = window.requestAnimationFrame(measure)
    }
    const loaded = async () => {
      if (!current()) return
      const run = ++loadGeneration
      observer?.disconnect()
      setReady(false)
      setError(false)
      setHeight(1)
      const doc = iframe.contentDocument
      if (!doc?.body || !doc.head || doc.URL !== 'about:srcdoc' || !doc.body.children.length) return
      try {
        const styles = Array.from(doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'))
        const images = Array.from(doc.images)
        const resources = Promise.all([
          doc.fonts.ready,
          ...styles.map((link) => link.sheet ? Promise.resolve() : new Promise<void>((resolve, reject) => { link.addEventListener('load', () => resolve(), { once: true }); link.addEventListener('error', () => reject(new Error('Report style unavailable')), { once: true }) })),
          ...images.map((item) => item.complete ? item.naturalWidth > 0 ? Promise.resolve() : Promise.reject(new Error('Report image unavailable')) : new Promise<void>((resolve, reject) => { item.addEventListener('load', () => resolve(), { once: true }); item.addEventListener('error', () => reject(new Error('Report image unavailable')), { once: true }) })),
        ])
        await Promise.race([resources, new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error('Report resources timed out')), 15000))])
        if (!current() || run !== loadGeneration || iframe.contentDocument !== doc) return
        measure()
        observer = new ResizeObserver(scheduleMeasure)
        observer.observe(doc.body)
        Array.from(doc.body.children).forEach((child) => observer?.observe(child))
        setReady(true)
      } catch { if (current() && run === loadGeneration && iframe.contentDocument === doc) setError(true) }
    }
    iframe.addEventListener('load', loaded)
    window.addEventListener('resize', scheduleMeasure)
    if (iframe.contentDocument?.readyState === 'complete' && iframe.contentDocument.URL === 'about:srcdoc') void loaded()
    return () => { disposed = true; loadGeneration += 1; iframe.removeEventListener('load', loaded); window.removeEventListener('resize', scheduleMeasure); observer?.disconnect(); window.cancelAnimationFrame(frameId) }
  }, [report.html, report.reportId, report.status, attempt])

  if (report.status !== 'ready' || !report.html || !report.generatedAt) return null

  const print = () => {
    const iframe = frame.current
    if (!ready || error || printing.current || iframe?.dataset.reportId !== report.reportId || iframe.contentDocument?.readyState !== 'complete') return
    printing.current = true
    try { iframe.contentWindow?.print() } finally { printing.current = false }
  }

  return <section className="w-full">
    <h2 className="text-2xl font-semibold">Your assessment report</h2>
    <p className="my-3 text-sm text-muted-foreground">Generated {new Date(report.generatedAt).toLocaleDateString()}</p>
    <Button type="button" className="mb-4" disabled={!ready || error} onClick={print}>Download PDF</Button>
    {!ready && !error && <p role="status" className="mb-3 text-sm text-slate-600">Preparing your report document…</p>}
    {error && <div role="alert" className="mb-3 flex flex-wrap items-center gap-3 text-sm text-red-700"><span>Some report resources could not be loaded. Try loading the document again.</span><Button type="button" variant="outline" onClick={() => { setReady(false); setError(false); setAttempt((value) => value + 1) }}>Retry loading document</Button></div>}
    <iframe key={`${report.reportId}:${attempt}`} ref={frame} data-report-id={report.reportId} title="Your assessment report" sandbox="allow-same-origin allow-modals" referrerPolicy="no-referrer" srcDoc={report.html} scrolling="no" style={{ height }} className="block w-full border-0 bg-white" />
  </section>
}
