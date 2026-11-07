import { PromiseLru } from '../cache'

const fetched = new PromiseLru<string>({ entries: 32 })

/** Resolve markup, a data URL, a URL or an element into SVG markup. */
export async function loadSvgSource(input: string | SVGElement): Promise<string> {
  if (typeof input !== 'string') return new XMLSerializer().serializeToString(input)
  const s = input.trim()
  if (!s) throw new Error('badgecraft: SVG source is empty')
  if (s.startsWith('<')) return s
  if (s.startsWith('data:')) {
    const comma = s.indexOf(',')
    if (comma < 0) throw new Error('badgecraft: invalid SVG data URL')
    const meta = s.slice(0, comma)
    const body = s.slice(comma + 1)
    return meta.includes(';base64') ? decodeURIComponent(escape(atob(body))) : decodeURIComponent(body)
  }
  const url = new URL(s, document.baseURI).href
  return fetched.get(url, async () => {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`badgecraft: failed to load SVG from ${s} (${res.status})`)
    return res.text()
  })
}
