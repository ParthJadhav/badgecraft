import { afterEach, expect, it, vi } from 'vitest'
import { validateSvg } from '../playground/site/studio/model'

// The model imports the package entry; stand in for the client so no built worker is needed.
vi.mock('../src/bake/client', () => ({ bakeAsync: vi.fn() }))

afterEach(() => vi.unstubAllGlobals())

it('validates SVG copied from HTML with its missing namespaces declared', () => {
  const parsed: string[] = []
  vi.stubGlobal('DOMParser', class {
    parseFromString(source: string) {
      parsed.push(source)
      return { querySelector: () => null, documentElement: { localName: 'svg' } }
    }
  })
  const body = '<defs><circle id="a" cx="5" cy="5" r="4"/></defs><use xlink:href="#a"/></svg>'
  expect(validateSvg(` <svg viewBox="0 0 10 10">${body}\n`)).toBeNull()
  expect(parsed[0].match(/ xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g)).toHaveLength(1)
  expect(parsed[0].match(/ xmlns:xlink="http:\/\/www\.w3\.org\/1999\/xlink"/g)).toHaveLength(1)
  expect(parsed[0].endsWith(` viewBox="0 0 10 10">${body}`)).toBe(true)

  const declared = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10">${body}`
  expect(validateSvg(declared)).toBeNull()
  expect(parsed[1]).toBe(declared)
})
