/**
 * The SVG is rasterised three times with flat colours, each colour channel
 * carrying one coverage mask. `svg/prepare.ts` paints these channels and
 * `bake.ts` reads them, so both follow this table.
 */
export const maskPasses = {
  roles: ['wire', 'painted', 'inset'],
  slotsA: ['flat', 'accent', 'base'],
  slotsB: ['metal', 'enamel', 'elevated'],
} as const

export type MaskPass = keyof typeof maskPasses
export type MaskName = (typeof maskPasses)[MaskPass][number]

/** The channel (0 = red) that carries `name` in `pass`. */
export function maskChannel<P extends MaskPass>(pass: P, name: (typeof maskPasses)[P][number]): number {
  return (maskPasses[pass] as readonly string[]).indexOf(name)
}
