import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { Landing } from '../playground/site/landing/Landing'

// The page only has to say which artwork it asks for, so no badge is drawn here.
vi.mock('badgecraft/react', () => ({
  Badgecraft: ({ svg, alt }: { svg: string; alt: string }) => createElement('img', { 'data-badge': svg, alt }),
}))

it('leads the landing page with the butterfly badge', () => {
  const [first] = renderToStaticMarkup(createElement(Landing)).match(/<img[^>]*data-badge[^>]*>/) ?? []
  expect(first).toContain('data-badge="./butterfly.svg"')
  expect(first).toContain('alt="Butterfly badge in gold"')
  expect(readFileSync(new URL('../playground/public/butterfly.svg', import.meta.url), 'utf8')).toMatch(/^<svg [^]*<\/svg>\s*$/)
})
