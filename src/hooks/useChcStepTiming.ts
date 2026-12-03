import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

export const useChcStepTiming = (durationMs: number | null, enabled: boolean, onExpire: (elapsedMs: number) => void, stepKey?: string) => {
  const startedAt = useRef<number | null>(null)
  const deadline = useRef<number | null>(null)
  const finishedElapsed = useRef<number | null>(null)
  const fired = useRef(false)
  const stopped = useRef(false)
  const currentStep = useRef(stepKey)
  const callback = useRef(onExpire)
  const [remainingMs, setRemainingMs] = useState<number | null>(durationMs)
  const [started, setStarted] = useState(false)
  useLayoutEffect(() => {
    currentStep.current = stepKey
    startedAt.current = null
    deadline.current = null
    finishedElapsed.current = null
    fired.current = false
    stopped.current = false
    setRemainingMs(durationMs)
    setStarted(false)
  }, [stepKey, durationMs])
  useEffect(() => { callback.current = onExpire }, [onExpire])
  useEffect(() => {
    if (!enabled || durationMs !== null && (!Number.isFinite(durationMs) || durationMs < 0) || stopped.current || fired.current) return
    const scheduledStep = stepKey
    let firstFrame = 0
    let secondFrame = 0
    let interval = 0
    let timeout = 0
    let scheduled = false
    const tick = () => {
      if (currentStep.current !== scheduledStep || stopped.current || fired.current || deadline.current === null || startedAt.current === null) return
      const now = performance.now()
      const remaining = Math.max(0, deadline.current - now)
      setRemainingMs(remaining)
      if (remaining <= 0) {
        fired.current = true
        finishedElapsed.current = Math.max(0, now - startedAt.current)
        callback.current(finishedElapsed.current)
      }
    }
    const schedule = () => {
      if (currentStep.current !== scheduledStep || stopped.current || fired.current || scheduled) return
      scheduled = true
      if (startedAt.current === null) {
        flushSync(() => setStarted(true))
        startedAt.current = performance.now()
        deadline.current = durationMs === null ? null : startedAt.current + durationMs
      }
      tick()
      if (!fired.current && deadline.current !== null) {
        interval = window.setInterval(tick, Math.min(250, Math.max(25, durationMs ?? 250)))
        timeout = window.setTimeout(tick, Math.max(0, deadline.current - performance.now()))
      }
    }
    firstFrame = window.requestAnimationFrame(() => { secondFrame = window.requestAnimationFrame(schedule) })
    return () => { window.cancelAnimationFrame(firstFrame); window.cancelAnimationFrame(secondFrame); window.clearInterval(interval); window.clearTimeout(timeout) }
  }, [durationMs, enabled, stepKey])
  const elapsedMs = () => finishedElapsed.current ?? (startedAt.current === null ? null : Math.max(0, performance.now() - startedAt.current))
  const stop = () => {
    if (stopped.current) return
    finishedElapsed.current = elapsedMs()
    stopped.current = true
  }
  return { elapsedMs, remainingMs, stop, started, hasStarted: () => startedAt.current !== null, isExpired: () => fired.current || deadline.current !== null && performance.now() >= deadline.current }
}
