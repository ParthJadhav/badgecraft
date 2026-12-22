import type { BadgeOptions } from 'badgecraft'

/** A finished badge recipe shown on the landing page and loadable in the Studio. */
export interface Sample {
  id: string
  title: string
  sub: string
  options: Omit<BadgeOptions, 'svg'> & { svg: string }
}

/**
 * A thick, rounded body of glass in the SVG's own colours. Glass shows off
 * volume, so this drops the thin plate, metal rim and wires that suit enamel.
 */
export const solidGlass = {
  mode: 'embossed',
  metal: { preset: 'glass', useSvgColor: true },
  enamel: 'glass',
  base: 'glass',
  accent: 'glass',
  rim: 0,
  outline: 0,
  fillHoles: false,
  relief: { depth: 0.1, thickness: 0.07, floor: 0.2, profile: 'pillow', bevel: 0.08, edge: 0.045, ao: 0, smoothing: 1 },
} satisfies Omit<BadgeOptions, 'svg'>

// Logo marks are trademarks of their owners and appear here only as example artwork.
export const samples: Sample[] = [
  { id: 'google', title: 'Google', sub: 'four-colour enamel · gold', options: { svg: './logos/google.svg' } },
  { id: 'apple', title: 'Apple', sub: 'silver · obsidian circle', options: { svg: './logos/apple.svg', metal: 'silver', frame: 'circle', base: 'obsidian' } },
  { id: 'meta', title: 'Meta', sub: 'platinum · hexagon', options: { svg: './logos/meta.svg', metal: 'platinum', frame: 'hexagon' } },
  { id: 'atlassian', title: 'Atlassian', sub: 'rose gold · shield', options: { svg: './logos/atlassian.svg', metal: 'rose-gold', frame: 'shield' } },
  { id: 'google-glitter', title: 'Glitter enamel', sub: 'flakes · white gold', options: { svg: './logos/google.svg', enamel: 'glitter', metal: 'white-gold', frame: 'circle' } },
  { id: 'apple-chrome', title: 'Black chrome', sub: 'mirror finish · octagon', options: { svg: './logos/apple.svg', metal: 'black-chrome', frame: 'octagon', base: 'gunmetal' } },
  { id: 'meta-holo', title: 'Holographic', sub: 'iridescent metal', options: { svg: './logos/meta.svg', metal: 'holographic', frame: 'circle', base: 'obsidian' } },
  { id: 'glass-bloom', title: 'Bloom', sub: 'solid glass · eight colours', options: { svg: './glass/bloom.svg', ...solidGlass } },
  { id: 'glass-heart', title: 'Heart', sub: 'solid glass · gradient', options: { svg: './glass/heart.svg', ...solidGlass } },
  { id: 'glass-star', title: 'Crystal star', sub: 'cut glass · chamfered', options: { svg: './glass/star.svg', ...solidGlass, relief: { ...solidGlass.relief, profile: 'chamfer', bevel: 0.16, smoothing: 1 } } },
  { id: 'glass-google', title: 'Glass logo', sub: 'solid glass · any SVG', options: { svg: './logos/google.svg', ...solidGlass } },
  { id: 'atlassian-locked', title: 'Locked', sub: 'not yet earned', options: { svg: './logos/atlassian.svg', frame: 'hexagon', locked: true } },
]
