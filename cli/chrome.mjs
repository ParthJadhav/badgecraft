/** The Google Chrome executable named in the environment. METALLIC_BADGE_CHROME_PATH is the name used before 0.3. */
export function chromePathFromEnv() {
  return process.env.BADGECRAFT_CHROME_PATH || process.env.METALLIC_BADGE_CHROME_PATH || undefined
}
