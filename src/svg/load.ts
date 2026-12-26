import { PromiseLru } from '../cache'

const fetched = new PromiseLru<string>({ entries: 32 })
// Keep sharing evicted requests until their bodies finish, with a cap for stalled fetches.
const pending = new Map<string, Promise<string>>()
const MAX_PENDING = 256

/** Resolve markup, a data URL, a URL or an element into SVG markup. */
export async function loadSvgSource(input: string | SVGElement): Promise<string> {
  if (typeof input !== 'string') return new XMLSerializer().serializeToString(input)
  const s = input.trim()
  if (!s) throw new Error('badgecraft: SVG source is empty')
  if (s.startsWith('<')) return s
  if (/^data:/i.test(s)) return shareDataUrlDecode(s, () => {
    const comma = s.indexOf(',')
    if (comma < 0) throw new Error('badgecraft: invalid SVG data URL')
    const meta = s.slice(0, comma)
    const body = decodeURIComponent(s.slice(comma + 1))
    if (!/;base64\s*$/i.test(meta)) return body
    const binary = atob(body)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  })
  const url = new URL(s, document.baseURI).href
  return fetched.get(url, () => {
    const shared = pending.get(url)
    if (shared) return shared

    const request = fetch(url).then((res) => {
      if (!res.ok) throw new Error(`badgecraft: failed to load SVG from ${s} (${res.status})`)
      return res.text()
    }).finally(() => {
      if (pending.get(url) === request) pending.delete(url)
    })
    if (pending.size >= MAX_PENDING) pending.delete(pending.keys().next().value!)
    pending.set(url, request)
    return request
  })
}

let recentDataUrl: { url: string; markup: string } | undefined

function shareDataUrlDecode(url: string, decode: () => string): string {
  // Skip timer overhead for small icons and bound both strings by the encoded length.
  if (url.length < 4096 || url.length > 2 * 1024 * 1024) return decode()
  if (recentDataUrl?.url === url) return recentDataUrl.markup
  const markup = decode()
  // Microtasks can run between badges' ResizeObserver callbacks. Keep one
  // successful decode until the timer runs, without extending it on replacement.
  if (!recentDataUrl) setTimeout(() => { recentDataUrl = undefined }, 0)
  recentDataUrl = { url, markup }
  return markup
}
