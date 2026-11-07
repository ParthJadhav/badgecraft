import { version } from '../../../package.json'

export const INSTALL = 'npm install badgecraft'

/** The custom element as a CDN module, for pages without a build step. */
export const CDN_ELEMENT = `https://cdn.jsdelivr.net/npm/badgecraft@${version}/dist/element.js`
