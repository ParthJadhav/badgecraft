import type { BadgeOptions } from 'badgecraft'

/** A finished badge recipe shown on the landing page and loadable in the Studio. */
export interface Sample {
  id: string
  title: string
  sub: string
  options: Omit<BadgeOptions, 'svg'> & { svg: string }
}

// Logo marks are trademarks of their owners and appear here only as example artwork.
export const samples: Sample[] = [
  { id: 'google', title: 'Google', sub: 'four-colour enamel · gold', options: { svg: './logos/google.svg' } },
  { id: 'apple', title: 'Apple', sub: 'silver · obsidian circle', options: { svg: './logos/apple.svg', metal: 'silver', frame: 'circle', base: 'obsidian' } },
  { id: 'meta', title: 'Meta', sub: 'platinum · hexagon', options: { svg: './logos/meta.svg', metal: 'platinum', frame: 'hexagon' } },
  { id: 'atlassian', title: 'Atlassian', sub: 'rose gold · shield', options: { svg: './logos/atlassian.svg', metal: 'rose-gold', frame: 'shield' } },
  { id: 'google-glitter', title: 'Glitter enamel', sub: 'flakes · white gold', options: { svg: './logos/google.svg', enamel: 'glitter', metal: 'white-gold', frame: 'circle' } },
  { id: 'apple-chrome', title: 'Black chrome', sub: 'mirror finish · octagon', options: { svg: './logos/apple.svg', metal: 'black-chrome', frame: 'octagon', base: 'gunmetal' } },
  { id: 'meta-holo', title: 'Holographic', sub: 'iridescent metal', options: { svg: './logos/meta.svg', metal: 'holographic', frame: 'circle', base: 'obsidian' } },
  { id: 'atlassian-locked', title: 'Locked', sub: 'not yet earned', options: { svg: './logos/atlassian.svg', frame: 'hexagon', locked: true } },
]
