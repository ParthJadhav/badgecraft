// Typechecked by scripts/docs-check.mjs; these examples are not executed.
import { createBadge, isSupported, materials, resolveMaterial, environments, framePaths, defaults, type BadgeOptions } from 'badgecraft'
import { Badgecraft as ReactBadge, type BadgecraftRef } from 'badgecraft/react'
import { Badgecraft as VueBadge, BadgecraftPlugin } from 'badgecraft/vue'
import { defineBadgecraft, type BadgecraftElement } from 'badgecraft/element'
import { renderBadge, type RenderOptions } from 'badgecraft/node'
import { createRef } from 'react'
import { createSSRApp, h } from 'vue'

export async function exportBrowserAward(host: HTMLElement, svg: string) {
  const options: BadgeOptions = { svg, metal: { preset: 'gold', roughness: 0.25 }, interaction: 'none' }
  const badge = createBadge(host, options)
  try {
    await badge.ready
    badge.update({ metal: 'silver', enamel: { preset: 'glass', transmission: 0.85 } })
    badge.setOptions(options)
    badge.spin(1)
    badge.glint()
    return await badge.toBlob('image/png')
  } finally {
    badge.destroy()
  }
}

const reactRef = createRef<BadgecraftRef>()
export const reactAward = <ReactBadge ref={reactRef} svg="/award.svg" alt="Award" size={240} />
export const vueApp = createSSRApp({ render: () => h(VueBadge, { svg: '/award.svg', alt: 'Award', size: 240 }) })
vueApp.use(BadgecraftPlugin)

export function registerElement(element: BadgecraftElement, svg: string) {
  defineBadgecraft('award-badge')
  element.options = { svg, metal: 'gold', interaction: 'none' }
  return element.ready.then(() => element.toBlob())
}

export function exportNodeAward(svg: string) {
  const options: RenderOptions = { size: 1024, format: 'png', environment: 'studio', pose: { yaw: -12 } }
  return renderBadge(svg, options)
}

export const catalog = { isSupported, materials, resolveMaterial, environments, framePaths, defaults }
