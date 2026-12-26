import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { loadSvgSource } from '../src/svg/load'

const prefix = 'data:image/svg+xml;base64,'
const svg = '<svg>' + ' '.repeat(8192) + '</svg>'
const url = prefix + btoa(svg).replace('P', '%50')

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  vi.runOnlyPendingTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('decodes a shared trimmed data URL once until the zero-delay timer runs', async () => {
  const decode = vi.spyOn(globalThis, 'atob')
  const batch = Array.from({ length: 16 }, () => loadSvgSource(' ' + url + '\n'))
  expect(await Promise.all(batch)).toEqual(Array(16).fill(svg))
  expect(await loadSvgSource(url)).toBe(svg)
  expect(decode).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(1)

  vi.advanceTimersByTime(0)
  expect(await loadSvgSource(url)).toBe(svg)
  expect(decode).toHaveBeenCalledTimes(2)
})

it('keeps only the last exact input, including the end of a long common prefix', async () => {
  const decode = vi.spyOn(globalThis, 'decodeURIComponent')
  const padding = ' '.repeat(64 * 1024)
  const start = 'data:image/svg+xml,%3Csvg%3E' + padding
  for (const letter of ['A', 'B', 'B', 'A']) {
    const source = start + letter + '%3C/svg%3E'
    expect(await loadSvgSource(source)).toBe('<svg>' + padding + letter + '</svg>')
  }
  expect(decode).toHaveBeenCalledTimes(3)
  expect(vi.getTimerCount()).toBe(1)
})

it('skips sharing and timers for small and oversized inputs', async () => {
  const decode = vi.spyOn(globalThis, 'decodeURIComponent')
  for (const body of ['<svg/>', 'x'.repeat(2 * 1024 * 1024)]) {
    const source = 'data:image/svg+xml,' + body
    expect(await loadSvgSource(source)).toBe(body)
    expect(await loadSvgSource(source)).toBe(body)
  }
  expect(decode).toHaveBeenCalledTimes(4)
  expect(vi.getTimerCount()).toBe(0)
})

it('retries malformed escapes, bad base64 and invalid UTF-8 independently', async () => {
  for (const [input, name] of [
    [url + '%GG', 'URIError'],
    [url + '?', 'InvalidCharacterError'],
    [prefix + btoa(svg + '\xff'), 'TypeError'],
  ]) {
    const first = await loadSvgSource(input).catch(error => error)
    const retry = await loadSvgSource(input).catch(error => error)
    expect(first).toMatchObject({ name })
    expect(retry).toMatchObject({ name })
    expect(retry).not.toBe(first)
  }
  expect(vi.getTimerCount()).toBe(0)
  expect(await loadSvgSource(url)).toBe(svg)
})
