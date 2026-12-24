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
    expect(swatch(name)).toBe(`radial-gradient(circle at 32% 26%, #ffffff 0, ${tint} 30%, color-mix(in oklab, ${tint}, #000 45%) 78%, color-mix(in oklab, ${tint}, #fff 10%) 100%)`)
  }
  expect(swatch('matte-gold')).not.toContain('#ffffff 0')
})
