export { MetallicBadge, createBadge } from './badge'
export { materials, resolveMaterial } from './materials'
export { environments } from './environment'
export { framePaths } from './svg/frames'
export { defaults } from './options'
export type * from './types'

/** True when the browser can render metallic badges (WebGL2). */
export function isSupported(): boolean {
  if (typeof document === 'undefined') return false
  try {
    const gl = document.createElement('canvas').getContext('webgl2')
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    return !!gl
  } catch {
    return false
  }
}
