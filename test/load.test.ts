import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { loadSvgSource } from '../src/svg/load'

const base = 'https://example.com/art/'
const fetchSvg = vi.fn(async (url: string) => new Response(url))

function loadBurst(prefix: string, count: number) {
  return Promise.all(Array.from({ length: count }, (_, i) => loadSvgSource(`${prefix}-${i}`)))
}

beforeEach(() => {
  fetchSvg.mockReset()
  vi.stubGlobal('document', { baseURI: base })
  vi.stubGlobal('fetch', fetchSvg)
})

afterEach(() => vi.unstubAllGlobals())

it('shares an evicted URL through body consumption and promotes it back into the 32-entry LRU', async () => {
  let finish!: (body: string) => void
  const body = new Promise<string>((resolve) => { finish = resolve })
  const response = new Response()
  response.text = () => body
  fetchSvg.mockResolvedValueOnce(response)

  const first = loadSvgSource(' ./icon.svg ')
  await loadBurst('other', 32)
  const again = loadSvgSource(base + 'icon.svg')
  expect(fetchSvg).toHaveBeenCalledTimes(33)
  finish('<svg/>')
  expect(await Promise.all([first, again])).toEqual(['<svg/>', '<svg/>'])

  await loadSvgSource('icon.svg')
  await loadSvgSource('other-1')
  expect(fetchSvg).toHaveBeenCalledTimes(33)
  await loadSvgSource('other-0')
  expect(fetchSvg).toHaveBeenCalledTimes(34)
})

it('forgets successful requests outside the LRU even when they settle last', async () => {
  let finish!: (response: Response) => void
  fetchSvg.mockReturnValueOnce(new Promise<Response>((resolve) => { finish = resolve }))
  const first = loadSvgSource('old.svg')
  await loadBurst('next', 32)
  finish(new Response('old'))
  expect(await first).toBe('old')
  expect(await loadSvgSource('old.svg')).toBe(base + 'old.svg')
})

it('shares failures and retries the next request', async () => {
  fetchSvg.mockResolvedValueOnce(new Response(null, { status: 503 }))
  const first = loadSvgSource('retry.svg')
  const others = loadBurst('burst', 40)
  const again = loadSvgSource('retry.svg')
  await Promise.all([first, again].map((job) => expect(job).rejects.toThrow('retry.svg (503)')))
  await others
  expect(fetchSvg).toHaveBeenCalledTimes(41)
  expect(await loadSvgSource('retry.svg')).toBe(base + 'retry.svg')
})

it('bounds pending request tracking and never lets an old rejection remove a newer request', async () => {
  let reject!: (error: Error) => void
  let finish!: (response: Response) => void
  fetchSvg.mockReturnValueOnce(new Promise<Response>((_, fail) => { reject = fail }))
  const stale = loadSvgSource('slow.svg')
  const burst = loadBurst('slow', 256)
  fetchSvg.mockReturnValueOnce(new Promise<Response>((resolve) => { finish = resolve }))
  const fresh = loadSvgSource('slow.svg')
  expect(fetchSvg).toHaveBeenCalledTimes(258)
  reject(new Error('dropped'))
  await expect(stale).rejects.toThrow('dropped')
  await burst
  await loadBurst('later', 32)
  const again = loadSvgSource('slow.svg')
  finish(new Response('fresh'))
  expect(await Promise.all([fresh, again])).toEqual(['fresh', 'fresh'])
})
