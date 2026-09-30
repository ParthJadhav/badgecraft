import { useEffect, useRef, useState } from 'react'

/** `value`, updated at most once every `interval` ms while it keeps changing (the last change always lands). */
export function useThrottledValue<T>(value: T, interval: number): T {
  const [throttled, setThrottled] = useState(value)
  const lastEmit = useRef(0)
  useEffect(() => {
    const wait = Math.max(0, lastEmit.current + interval - performance.now())
    const timer = setTimeout(() => {
      lastEmit.current = performance.now()
      setThrottled(value)
    }, wait)
    return () => clearTimeout(timer)
  }, [value, interval])
  return throttled
}

/** `value`, updated only after it stops changing for `delay` ms. */
export function useDebouncedValue<T>(value: T, delay: number): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return settled
}

/** Copy text; falls back to selecting `fallback` so the user can press ⌘C. */
export async function copyText(text: string, fallback?: HTMLElement | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    if (fallback) {
      const range = document.createRange()
      range.selectNodeContents(fallback)
      const selection = getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
      fallback.focus()
    }
    return false
  }
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

/** Signal to the browser checks in `scripts/` that the first badge has rendered. */
export function markReady() {
  ;(window as unknown as { __ready: boolean }).__ready = true
}
