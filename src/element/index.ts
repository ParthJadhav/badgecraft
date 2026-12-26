/**
 * `<badge-craft>` custom element. Works in plain HTML and any framework.
 *
 * ```html
 * <script type="module">import 'badgecraft/element'</script>
 * <badge-craft src="/award.svg" metal="gold" frame="hexagon"></badge-craft>
 * <badge-craft metal="silver"><svg viewBox="0 0 24 24">…</svg></badge-craft>
 * ```
 */

import { Badgecraft as Badge } from '../badge'
import { forwardHandle } from '../bindings'
import { DEFAULT_SIZE } from '../options'
import type { BadgeOptions } from '../types'

export type * from '../types'

type Parser = (value: string) => unknown

const text: Parser = (v) => v
const number: Parser = (v) => (v.trim() === '' ? undefined : Number(v))
const numberOrAuto: Parser = (v) => (v === 'auto' ? 'auto' : number(v))
const boolean: Parser = (v) => v !== 'false' && v !== '0'
const json: Parser = (v) => {
  try {
    return JSON.parse(v)
  } catch {
    return undefined
  }
}
/** Preset name or inline JSON object. */
const nameOrJson: Parser = (v) => (v.trim().startsWith('{') ? json(v) : v)

const attributes = {
  src: ['svg', text],
  mode: ['mode', text],
  metal: ['metal', nameOrJson],
  enamel: ['enamel', nameOrJson],
  base: ['base', nameOrJson],
  accent: ['accent', nameOrJson],
  color: ['color', text],
  frame: ['frame', nameOrJson],
  rim: ['rim', number],
  outline: ['outline', numberOrAuto],
  'fill-holes': ['fillHoles', boolean],
  relief: ['relief', json],
  environment: ['environment', nameOrJson],
  'environment-rotation': ['environmentRotation', number],
  exposure: ['exposure', number],
  'tone-mapping': ['toneMapping', text],
  interaction: ['interaction', text],
  'tilt-max': ['tiltMax', number],
  pose: ['pose', json],
  idle: ['idle', text],
  locked: ['locked', boolean],
  'locked-color': ['lockedColor', text],
  shadow: ['shadow', number],
  quality: ['quality', numberOrAuto],
  padding: ['padding', number],
} satisfies Record<string, [keyof BadgeOptions, Parser]>

// Compile-time guard: every badge option has an attribute (artwork can also come from children; callbacks are events).
type MissingAttribute = Exclude<keyof BadgeOptions, (typeof attributes)[keyof typeof attributes][0] | 'onReady' | 'onError'>
const exhaustive: MissingAttribute extends never ? true : MissingAttribute = true
void exhaustive

export interface BadgecraftElement extends HTMLElement {
  /** Options set from JavaScript; merged over attributes. */
  options: Partial<BadgeOptions>
  spin(turns?: number): void
  glint(): void
  toDataURL(type?: string, quality?: number): string
  toBlob(type?: string, quality?: number): Promise<Blob | null>
  readonly ready: Promise<void>
}

function createElementClass(): CustomElementConstructor {
  return class BadgecraftElementImpl extends HTMLElement implements BadgecraftElement {
    static get observedAttributes() {
      return [...Object.keys(attributes), 'alt']
    }

    private badge: Badge | null = null
    private handle = forwardHandle(() => this.badge)
    private container: HTMLDivElement
    private extra: Partial<BadgeOptions> = {}
    private generatedLabel: string | null = null
    private inlineSvg?: { xml: string; snapshot?: SVGSVGElement }
    private mutations: MutationObserver
    private readyResolve!: () => void
    private readyReject!: (error: Error) => void
    readonly ready: Promise<void> = new Promise((resolve, reject) => {
      this.readyResolve = resolve
      this.readyReject = reject
    })

    constructor() {
      super()
      const root = this.attachShadow({ mode: 'open' })
      const style = document.createElement('style')
      style.textContent =
        `:host{display:inline-block;position:relative;width:${DEFAULT_SIZE}px;height:${DEFAULT_SIZE}px}:host([hidden]){display:none}div{width:100%;height:100%}`
      this.container = document.createElement('div')
      this.container.setAttribute('part', 'badge')
      root.append(style, this.container)
      // Inline <svg> children are the artwork; re-bake when they change.
      this.mutations = new MutationObserver((records) => {
        if (this.invalidateInlineSvg(records)) this.sync()
      })
      this.ready.catch(() => {})
    }

    get options(): Partial<BadgeOptions> {
      return this.extra
    }

    set options(value: Partial<BadgeOptions>) {
      this.extra = { ...value }
      this.sync()
    }

    connectedCallback(): void {
      // `el.options = …` assigned before the element was upgraded is an own property
      // shadowing the setter; re-apply it through the setter.
      if (Object.prototype.hasOwnProperty.call(this, 'options')) {
        const value = (this as { options?: Partial<BadgeOptions> }).options
        delete (this as { options?: unknown }).options
        this.extra = { ...value }
      }
      if (!this.hasAttribute('role')) this.setAttribute('role', 'img')
      // A same-turn move can keep the badge alive but change its inputs while detached.
      this.sync()
    }

    disconnectedCallback(): void {
      this.mutations.disconnect()
      this.inlineSvg = undefined
      // Defer so moving the element within the DOM doesn't rebuild it.
      queueMicrotask(() => {
        if (!this.isConnected && this.badge) {
          this.badge.destroy()
          this.badge = null
        }
      })
    }

    attributeChangedCallback(): void {
      this.sync()
    }

    spin(turns?: number): void {
      this.handle.spin(turns)
    }

    glint(): void {
      this.handle.glint()
    }

    toDataURL(type?: string, quality?: number): string {
      return this.handle.toDataURL(type, quality)
    }

    toBlob(type?: string, quality?: number): Promise<Blob | null> {
      return this.handle.toBlob(type, quality)
    }

    private invalidateInlineSvg(records: MutationRecord[]): boolean {
      // Host attributes already arrive via attributeChangedCallback.
      if (!records.some((r) => r.target !== this || r.type !== 'attributes')) return false
      this.inlineSvg = undefined
      return true
    }

    private serializeInlineSvg(svg: SVGSVGElement): string {
      // SVG baseVal edits can change the XML without queuing a mutation record.
      const cached = this.inlineSvg
      if (cached?.snapshot && svg.isEqualNode(cached.snapshot)) return cached.xml

      // outerHTML would emit HTML entities (e.g. &nbsp;) that XML can't parse.
      const xml = new XMLSerializer().serializeToString(svg)
      this.inlineSvg = { xml }
      // Only copy repeated inputs, and bound the extra DOM retained per badge.
      // Nested template contents are outside the tree compared by isEqualNode.
      if (cached?.xml === xml && xml.length <= 1024 * 1024 &&
          svg.getElementsByTagName('*').length < 10_000 && !svg.querySelector('template')) {
        // Import into an inert document to avoid upgrading custom elements.
        this.inlineSvg.snapshot = document.implementation.createDocument(null, '').importNode(svg, true)
      }
      return xml
    }

    private sync(): void {
      if (!this.isConnected) return
      // A host update can run before the observer delivers a same-turn SVG edit.
      this.invalidateInlineSvg(this.mutations.takeRecords())
      this.mutations.disconnect()
      const observe = { childList: true, subtree: true, characterData: true, attributes: true }
      this.mutations.observe(this, observe)
      // Template contents live in a separate document fragment outside the light DOM.
      const template = this.querySelector('template')
      if (template) this.mutations.observe(template.content, observe)
      const options = this.collect(template)
      if (!options) {
        this.badge?.destroy()
        this.badge = null
        return
      }
      if (this.badge) this.badge.setOptions(options)
      else this.createBadge(options)
    }

    private createBadge(options: BadgeOptions): void {
      const badge = new Badge(this.container, options)
      this.badge = badge
      // Destruction rejects the core readiness promise without firing onError.
      // Forward that rejection so disconnecting an unready element cannot hang
      // callers awaiting the element's own initial-render promise.
      badge.ready.then(this.readyResolve, this.readyReject)
    }

    private collect(template: HTMLTemplateElement | null): BadgeOptions | null {
      const label = this.getAttribute('alt')
      const current = this.getAttribute('aria-label')
      if (current === null || current === this.generatedLabel) {
        if (label !== current) {
          if (label === null) this.removeAttribute('aria-label')
          else this.setAttribute('aria-label', label)
        }
        this.generatedLabel = label
      }
      const out: Record<string, unknown> = {}
      for (const [attr, [key, parse]] of Object.entries(attributes) as [string, [keyof BadgeOptions, Parser]][]) {
        const value = this.getAttribute(attr)
        if (value !== null) {
          const parsed = parse(value)
          if (parsed !== undefined && !(typeof parsed === 'number' && Number.isNaN(parsed))) out[key] = parsed
        }
      }
      Object.assign(out, this.extra)
      if (out.svg !== undefined) {
        this.inlineSvg = undefined
      } else {
        const inline = this.querySelector('svg') ?? template?.content.querySelector('svg')
        if (inline) out.svg = this.serializeInlineSvg(inline)
        else if (template) out.svg = template.innerHTML.trim() || undefined
      }
      if (out.svg === undefined) return null
      out.onReady = () => {
        this.dispatchEvent(new CustomEvent('ready'))
        this.extra.onReady?.()
      }
      out.onError = (error: Error) => {
        const unhandled = this.dispatchEvent(new CustomEvent('error', { detail: error, cancelable: true }))
        if (this.extra.onError) this.extra.onError(error)
        else if (unhandled) console.error(error)
      }
      return out as unknown as BadgeOptions
    }
  }
}

/** Register the custom element (idempotent). Returns the constructor. */
export function defineBadgecraft(tagName = 'badge-craft'): CustomElementConstructor | undefined {
  if (typeof customElements === 'undefined') return undefined
  const existing = customElements.get(tagName)
  if (existing) return existing
  const ctor = createElementClass()
  customElements.define(tagName, ctor)
  return ctor
}

defineBadgecraft()

declare global {
  interface HTMLElementTagNameMap {
    'badge-craft': BadgecraftElement
  }
}
