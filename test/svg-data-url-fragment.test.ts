import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { loadSvgSource } from '../src/svg/load'

const base64 = 'data:image/svg+xml;base64,'
const plain = 'data:image/svg+xml,'
const svg = '<svg xmlns="http://www.w3.org/2000/svg"><g id="a" fill="#0c8"/><use href="#a"/></svg>'
const encoded = encodeURIComponent(svg)

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  vi.runOnlyPendingTimers()
  vi.useRealTimers()
})

it('ignores the fragment of a base64 data URL', async () => {
  expect(await loadSvgSource(base64 + btoa(svg))).toBe(svg)
  expect(await loadSvgSource(base64 + btoa(svg) + '#award')).toBe(svg)
  expect(await loadSvgSource(base64 + encodeURIComponent(btoa(svg)) + '#award')).toBe(svg)
})

it('ignores the fragment of a base64 data URL large enough to share', async () => {
  const large = svg + ' '.repeat(8192)
  const url = base64 + btoa(large) + '#award'
  expect(await Promise.all([loadSvgSource(url), loadSvgSource(url)])).toEqual([large, large])
})

it('ignores the fragment of a percent-encoded data URL and keeps encoded hashes', async () => {
  expect(encoded).toContain('%23')
  expect(await loadSvgSource(plain + encoded)).toBe(svg)
  expect(await loadSvgSource(plain + encoded + '#award')).toBe(svg)
  expect(await loadSvgSource(plain + encoded + '#')).toBe(svg)
})

it.each(['#a,b', '#%GG', '#a#b', '#%23'])('never decodes the fragment %s', async (fragment) => {
  expect(await loadSvgSource(base64 + btoa(svg) + fragment)).toBe(svg)
  expect(await loadSvgSource(plain + encoded + fragment)).toBe(svg)
})

it('does not take a comma in the fragment for the data separator', async () => {
  await expect(loadSvgSource('data:image/svg+xml#a,b')).rejects.toThrow('badgecraft: invalid SVG data URL')
})

it('rejects malformed data before a fragment, then loads valid artwork', async () => {
  await expect(loadSvgSource(base64 + '?#award')).rejects.toMatchObject({ name: 'InvalidCharacterError' })
  await expect(loadSvgSource(plain + '%GG#award')).rejects.toMatchObject({ name: 'URIError' })
  expect(await loadSvgSource(base64 + btoa(svg) + '#award')).toBe(svg)
})

it('keeps raw hashes in plain markup', async () => {
  expect(await loadSvgSource(svg)).toBe(svg)
})
