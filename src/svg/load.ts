const fetched = new Map<string, Promise<string>>()

/** Resolve markup, a data URL, a URL or an element into SVG markup. */
export async function loadSvgSource(input: string | SVGElement): Promise<string> {
  if (typeof input !== 'string') return Promise.resolve(new XMLSerializer().serializeToString(input))
  const s = input.trim()
  if (!s) throw new Error('metallic-badge: SVG source is empty')
  if (s.startsWith('<')) return Promise.resolve(s)
  if (s.startsWith('data:')) {
    const comma = s.indexOf(',')
    if (comma < 0) throw new Error('metallic-badge: invalid SVG data URL')
    const meta = s.slice(0, comma)
    const body = s.slice(comma + 1)
    return Promise.resolve(meta.includes(';base64') ? decodeURIComponent(escape(atob(body))) : decodeURIComponent(body))
  }
  const key = new URL(s, document.baseURI).href
  let pending = fetched.get(key)
  if (pending) {
    // Refresh recency for the LRU.
    fetched.delete(key)
    fetched.set(key, pending)
    return pending
  }
  const job = fetch(key).then((res) => {
    if (!res.ok) throw new Error(`metallic-badge: failed to load SVG from ${s} (${res.status})`)
    return res.text()
  })
  job.catch(() => fetched.get(key) === job && fetched.delete(key))
  fetched.set(key, job)
  while (fetched.size > 32) fetched.delete(fetched.keys().next().value!)
  return job
}
