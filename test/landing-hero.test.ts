import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { BadgeOptions } from '../src/types'
import { resolveMaterial } from '../src/materials'
import { Landing } from '../playground/site/landing/Landing'

// The page only has to say which artwork it asks for, so no badge is drawn here.
vi.mock('badgecraft/react', () => ({
  Badgecraft: ({ svg, alt, enamel }: BadgeOptions & { alt: string }) => {
    shown.push({ svg, enamel })
    return createElement('img', { 'data-badge': svg, alt })
  },
}))

const shown = vi.hoisted((): BadgeOptions[] => [])

it('leads the landing page with the butterfly badge', () => {
  const [first] = renderToStaticMarkup(createElement(Landing)).match(/<img[^>]*data-badge[^>]*>/) ?? []
  expect(first).toContain('data-badge="./butterfly.svg"')
  expect(first).toContain('alt="Butterfly badge in gold"')
  const artwork = readFileSync(new URL('../playground/public/butterfly.svg', import.meta.url), 'utf8')
  expect(artwork).toMatch(/^<svg [^]*<\/svg>\s*$/)
  // The moons, stars and beads of the README's butterfly are raised metal, so they follow the chosen finish.
  expect(artwork).toMatch(/data-material="metal" data-relief="raised"/)
})

it('keeps the glare on the butterfly low enough for its navy to stay navy', () => {
  shown.length = 0
  renderToStaticMarkup(createElement(Landing))
  const enamel = resolveMaterial(shown[0]?.enamel, 'enamel')
  expect(enamel.useSvgColor).toBe(true)
  // Light reflected straight back by the enamel and its clear coat. The key light is several times
  // brighter than white, so the default 8% lays a flat grey over the darkest colours.
  const reflected = ((enamel.ior - 1) / (enamel.ior + 1)) ** 2 + enamel.clearcoat * 0.04
  expect(reflected).toBeLessThan(0.01)
})
