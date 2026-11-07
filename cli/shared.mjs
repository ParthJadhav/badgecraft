// Shared by the CLI (index.mjs, studio.mjs) and the Node API (render.mjs).

/** The Google Chrome executable named in the environment. METALLIC_BADGE_CHROME_PATH is the name used before 0.3. */
export function chromePathFromEnv() {
  return process.env.BADGECRAFT_CHROME_PATH || process.env.METALLIC_BADGE_CHROME_PATH || undefined
}

/** Accepted export options and their defaults. */
export const exportLimits = {
  formats: ['png', 'webp', 'jpeg'],
  svgBytes: 10 * 1024 * 1024,
  size: { min: 16, max: 2048, default: 1024 },
  imageQuality: { min: 0, max: 1, default: 0.92 },
  timeout: { min: 100, max: 300000, default: 60000 },
}

export const svgTooLarge = 'SVG exceeds the 10 MiB input limit.'
