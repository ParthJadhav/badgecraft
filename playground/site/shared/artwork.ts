import { samples } from './samples'

/** Artwork that ships with the site. Recipes in `samples.ts` pair these with a finish. */
export const artworks = [
  { id: 'google', title: 'Google', url: './logos/google.svg' },
  { id: 'apple', title: 'Apple', url: './logos/apple.svg' },
  { id: 'meta', title: 'Meta', url: './logos/meta.svg' },
  { id: 'atlassian', title: 'Atlassian', url: './logos/atlassian.svg' },
  { id: 'bloom', title: 'Bloom', url: './glass/bloom.svg' },
  { id: 'heart', title: 'Heart', url: './glass/heart.svg' },
  { id: 'star', title: 'Star', url: './glass/star.svg' },
  { id: 'drop', title: 'Drop', url: './glass/drop.svg' },
] as const

export type ArtworkId = (typeof artworks)[number]['id']
export type ArtworkLibrary = Partial<Record<ArtworkId, string>>

export const artworkIds: readonly string[] = artworks.map((artwork) => artwork.id)
export const isArtworkId = (value: unknown): value is ArtworkId => typeof value === 'string' && artworkIds.includes(value)

/** The artwork a gallery recipe uses, e.g. `google-glitter` → `google`. */
export function recipeArtwork(sampleId: string): ArtworkId {
  const url = samples.find((sample) => sample.id === sampleId)?.options.svg
  return artworks.find((artwork) => artwork.url === url)?.id ?? 'google'
}

let library: Promise<ArtworkLibrary> | undefined

/**
 * Every sample is tiny (about 5 KB together), so the Studio fetches them once
 * up front and then switches artwork synchronously. A failed file is left out
 * rather than failing the page: imported artwork still works.
 */
export function loadArtworkLibrary(): Promise<ArtworkLibrary> {
  library ??= Promise.all(
    artworks.map(async ({ id, url }) => {
      try {
        const response = await fetch(url)
        return response.ok ? ([id, await response.text()] as const) : null
      } catch {
        return null
      }
    }),
  ).then((entries) => Object.fromEntries(entries.filter((entry) => entry !== null)))
  return library
}
