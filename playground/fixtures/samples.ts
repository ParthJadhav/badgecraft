import type { BadgeOptions } from 'badgecraft'

export interface Sample {
  id: string
  title: string
  sub: string
  options: Omit<BadgeOptions, 'svg'> & { svg: string }
}

export const samples: Sample[] = [
  { id: 'rainbow', title: 'Ring in the New Year', sub: 'cloisonné · gold', options: { svg: './fixtures/svgs/rainbow.svg' } },
  { id: 'parks', title: 'National Parks', sub: 'gradients · gold', options: { svg: './fixtures/svgs/parks.svg' } },
  {
    id: 'heart',
    title: 'Heart Month',
    sub: 'silver · candy accent',
    options: { svg: './fixtures/svgs/heart.svg', metal: 'silver', accent: 'candy' },
  },
  { id: 'lightning', title: 'Lightning', sub: 'gold wire · onyx', options: { svg: './fixtures/svgs/lightning.svg' } },
  {
    id: 'trophy',
    title: 'Any icon',
    sub: 'stroke icon · hexagon frame',
    options: { svg: './fixtures/svgs/trophy.svg', frame: 'hexagon' },
  },
  {
    id: 'star',
    title: 'Solid icon',
    sub: 'auto-embossed · circle frame',
    options: { svg: './fixtures/svgs/star.svg', frame: { shape: 'circle', innerRing: 0.018 }, base: 'obsidian' },
  },
  { id: 'planet', title: 'Flat illustration', sub: 'auto wires · rose gold', options: { svg: './fixtures/svgs/planet.svg', metal: 'rose-gold' } },
  {
    id: 'glitter',
    title: 'Glitter enamel',
    sub: 'flakes · white gold',
    options: { svg: './fixtures/svgs/rainbow.svg', enamel: 'glitter', metal: 'white-gold' },
  },
  {
    id: 'locked',
    title: 'Locked',
    sub: 'not yet earned',
    options: { svg: './fixtures/svgs/rainbow.svg', locked: true },
  },
]
