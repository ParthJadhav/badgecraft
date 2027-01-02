import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { baseChoices, enamelChoices, metalChoices, swatch } from '../playground/site/shared/finishes'

it('draws every finish in a row differently', () => {
  for (const row of [metalChoices, enamelChoices, baseChoices]) {
    expect(new Set(row.map(swatch)).size).toBe(row.length)
  }
})

it('keeps the pure white highlight for polished metals only', () => {
  // The demo page shows these four beside its badge.
  for (const [name, tint] of [['gold', '#f7dc8f'], ['silver', '#f1f0ee'], ['rose-gold', '#f6b99c'], ['black-chrome', '#3c3d42']] as const) {
    expect(swatch(name)).toContain('#ffffff 0')
    expect(swatch(name)).toContain(tint)
  }
  expect(swatch('matte-gold')).not.toContain('#ffffff 0')
})

it('gives tablets one column per metal, so the row ends at the panel edge', () => {
  const css = readFileSync(new URL('../playground/site/studio/studio.css', import.meta.url), 'utf8')
  const columns = css.match(/\.swatches \{ grid-template-columns: repeat\((\d+), var\(--swatch\)\)/)?.[1]
  expect(Number(columns)).toBe(metalChoices.length)
})
