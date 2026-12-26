import { PromiseLru } from '../cache'

const fetched = new PromiseLru<string>({ entries: 32 })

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
  if (/^data:/i.test(s)) {
    const comma = s.indexOf(',')
    if (comma < 0) throw new Error('badgecraft: invalid SVG data URL')
    const meta = s.slice(0, comma)
    const body = decodeURIComponent(s.slice(comma + 1))
    if (!/;base64\s*$/i.test(meta)) return body
    const bytes = Uint8Array.from(atob(body), (char) => char.charCodeAt(0))
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  }
  const url = new URL(s, document.baseURI).href
  return fetched.get(url, async () => {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`badgecraft: failed to load SVG from ${s} (${res.status})`)
    return res.text()
  })
}
