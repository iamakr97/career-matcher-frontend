import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { AssessmentReportResponseDto } from '@/types/assessment'

export const AssessmentReport = ({ report }: { report: AssessmentReportResponseDto }) => {
  const frame = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(1)

  useEffect(() => {
    const iframe = frame.current
    if (!iframe || report.status !== 'ready' || !report.html) return

    let observer: ResizeObserver | undefined
    let viewportStyle: HTMLStyleElement | undefined
    const measure = () => {
      const document = iframe.contentDocument
      if (!document) return
      setHeight(Math.max(1, document.documentElement.scrollHeight, document.body.scrollHeight))
    }
    const loaded = () => {
      observer?.disconnect()
      const document = iframe.contentDocument
      if (!document) return
      viewportStyle = document.createElement('style')
      document.head.append(viewportStyle)
      syncViewport()
      measure()
      observer = new ResizeObserver(measure)
      observer.observe(document.body)
      void document.fonts.ready.then(measure)
    }
    const syncViewport = () => {
      if (viewportStyle) viewportStyle.textContent = `@media screen and (max-width: 700px) { .mt-cover-page { min-height: ${Math.round(window.innerHeight * 0.8)}px } }`
      measure()
    }

    iframe.addEventListener('load', loaded)
    window.addEventListener('resize', syncViewport)
    if (iframe.contentDocument?.readyState === 'complete') loaded()
    return () => {
      iframe.removeEventListener('load', loaded)
      window.removeEventListener('resize', syncViewport)
      observer?.disconnect()
      viewportStyle?.remove()
    }
  }, [report.html, report.status])

  if (report.status !== 'ready' || !report.html || !report.generatedAt) return null

  return <section className="w-full">
    <h2 className="text-2xl font-semibold">Your assessment report</h2>
    <p className="my-3 text-sm text-muted-foreground">Generated {new Date(report.generatedAt).toLocaleDateString()}</p>
    <Button type="button" className="mb-4" onClick={() => frame.current?.contentWindow?.print()}>Download PDF</Button>
    <iframe ref={frame} title="Your assessment report" sandbox="allow-same-origin allow-modals" referrerPolicy="no-referrer" srcDoc={report.html} scrolling="no" style={{ height }} className="block w-full border-0 bg-white" />
  </section>
}
