import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { resolveOptions } from '../src/options'
import { reliefMaps } from '../src/pipeline'
import * as util from '../src/util'

const svg = `<svg><!--${'a'.repeat(8192)}--><path fill="#abc"/></svg>`
const settings = resolveOptions({ svg }).bake
const { hashString, stableStringify } = util

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(util, 'hashString')
})
afterEach(() => {
  vi.runAllTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function hashesOf(source: string) {
  return vi.mocked(util.hashString).mock.calls.filter(([s]) => s === source)
}

it('shares only the exact source hash across a batch, even with different settings and sizes', async () => {
  const deep = resolveOptions({ svg, relief: { depth: 0.1 } }).bake
  const copy = new TextDecoder().decode(new TextEncoder().encode(svg))
  const first = reliefMaps(svg, settings, 256)
  await Promise.resolve()
  const second = reliefMaps(copy, deep, 512)
  expect(first.key).toBe(`${hashString(svg)}:${hashString(stableStringify(settings))}:256`)
  expect(second.key).toBe(`${hashString(svg)}:${hashString(stableStringify(deep))}:512`)
  expect(hashesOf(svg)).toHaveLength(1)
  vi.advanceTimersByTime(0)
  expect(reliefMaps(copy, deep, 512).key).toBe(second.key)
  expect(hashesOf(svg)).toHaveLength(2)
})

it('replaces a single entry on a same-length edit without scheduling another timer', () => {
  const edited = svg.replace('#abc', '#abd')
  const first = reliefMaps(svg, settings, 256)
  expect(reliefMaps(edited, settings, 256).key).toBe(`${hashString(edited)}:${hashString(stableStringify(settings))}:256`)
  reliefMaps(edited, settings, 256)
  expect(hashesOf(edited)).toHaveLength(1)
  expect(reliefMaps(svg, settings, 256).key).toBe(first.key)
  expect(hashesOf(svg)).toHaveLength(2)
  expect(vi.getTimerCount()).toBe(1)
})

it('backs off after consecutive same-length edits and resumes sharing when the artwork repeats', () => {
  const edited = svg.replace('#abc', '#abd')
  const last = svg.replace('#abc', '#abe')
  for (const source of [svg, edited, last, last, last]) {
    expect(reliefMaps(source, settings, 256).key).toBe(`${hashString(source)}:${hashString(stableStringify(settings))}:256`)
  }
  expect(hashesOf(last)).toHaveLength(2)
  expect(vi.getTimerCount()).toBe(1)
})

it('clears the comparison backoff with the entry', () => {
  for (const source of [svg, svg.replace('#abc', '#abd'), svg]) reliefMaps(source, settings, 256)
  vi.advanceTimersByTime(0)
  reliefMaps(svg, settings, 256)
  reliefMaps(svg, settings, 256)
  expect(hashesOf(svg)).toHaveLength(3)
})

it('still checks exact equality when two different sources produce the same hash', () => {
  const edited = svg.replace('#abc', '#abd')
  const collision = svg.replace('#abc', '#abe')
  vi.mocked(util.hashString).mockImplementation((s) => hashString(s === collision ? svg : s))
  for (const source of [svg, edited, svg, collision, svg]) reliefMaps(source, settings, 256)
  expect(hashesOf(svg)).toHaveLength(3)
  expect(hashesOf(collision)).toHaveLength(1)
})

it('skips retention and timers for small and oversized strings', () => {
  for (const length of [4095, 2 * 1024 * 1024 + 1]) {
    const source = 'x'.repeat(length)
    reliefMaps(source, settings, 256)
    reliefMaps(source, settings, 256)
    expect(hashesOf(source)).toHaveLength(2)
    expect(vi.getTimerCount()).toBe(0)
  }
})
