import { PromiseLru } from '../cache'

const fetched = new PromiseLru<string>({ entries: 32 })
// Keep sharing evicted requests until their bodies finish, with a cap for stalled fetches.
const pending = new Map<string, Promise<string>>()
const MAX_PENDING = 256

// A synchronous batch of badges can share a large live SVG. Keep just the
// first eligible input until the next microtask, with at most one copy.
interface Batch {
  input: SVGElement
  xml: string
  reads: number
  snapshot?: { copy: SVGElement; observer: MutationObserver }
}

let batch: Batch | undefined

function clearBatch(): void {
  batch?.snapshot?.observer.disconnect()
  batch = undefined
}

function snapshot(input: SVGElement): Batch['snapshot'] {
  // Empty text nodes don't count towards the XML size. Bound the copy too,
  // and exclude HTML (custom elements and unobserved template contents).
  const walk = document.createTreeWalker(input)
  let count = 0
  do {
    const node = walk.currentNode
    if (++count > 8192) return
    if (node.nodeType === 1 && (node as Element).namespaceURI !== 'http://www.w3.org/2000/svg') return
  } while (walk.nextNode())

  const inert = document.createElement('template').content.ownerDocument
  const copy = inert.importNode(input, true)
  const observer = new MutationObserver(clearBatch)
  observer.observe(input, { attributes: true, childList: true, characterData: true, subtree: true })
  return { copy, observer }
}

function serialize(input: SVGElement): string {
  const current = batch?.input === input ? batch : undefined
  if (current?.snapshot) {
    const { copy, observer } = current.snapshot
    // Equality misses attribute order, and SVG baseVal edits can escape
    // mutation records. Require both checks before reusing the exact XML.
    try {
      if (!observer.takeRecords().length && copy.isEqualNode(input)) return current.xml
    } catch { /* Fall through to the native serializer. */ }
    observer.disconnect()
    current.snapshot = undefined
  }

  const xml = new XMLSerializer().serializeToString(input)
  if (!batch && xml.length >= 4096 && xml.length <= 1024 * 1024 && typeof MutationObserver !== 'undefined') {
    void Promise.resolve().then(clearBatch)
    batch = { input, xml, reads: 1 }
  } else if (current && ++current.reads === 3 && xml === current.xml) {
    // Avoid cloning for pairs or repeatedly cloning an input under edit.
    try { current.snapshot = snapshot(input) } catch { /* Snapshotting is optional. */ }
  }
  return xml
}

/** Resolve markup, a data URL, a URL or an element into SVG markup. */
export async function loadSvgSource(input: string | SVGElement): Promise<string> {
  if (typeof input !== 'string') return serialize(input)
  const s = input.trim()
  if (!s) throw new Error('badgecraft: SVG source is empty')
  if (s.startsWith('<')) return s
  if (/^data:/i.test(s)) return shareDataUrlDecode(s, () => {
    // A literal # starts the URL fragment; hashes in the artwork are encoded as %23.
    const data = s.split('#', 1)[0]
    const comma = data.indexOf(',')
    if (comma < 0) throw new Error('badgecraft: invalid SVG data URL')
    const meta = data.slice(0, comma)
    const body = decodeURIComponent(data.slice(comma + 1))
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
