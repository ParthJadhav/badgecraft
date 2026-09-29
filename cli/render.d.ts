import type { BadgeOptions, EnvironmentPreset } from '../dist/index.js'

export interface RenderOptions extends Omit<BadgeOptions, 'svg' | 'onReady' | 'onError' | 'idle' | 'interaction' | 'environment'> {
  /** Output width and height in pixels (16–2048). Default 1024. */
  size?: number
  format?: 'png' | 'webp' | 'jpeg'
  /** CSS color. PNG/WebP default to transparent; JPEG defaults to white. */
  background?: string
  /** Lossy encoding quality (0–1). Default 0.92. */
  imageQuality?: number
  environment?: EnvironmentPreset
  /** Milliseconds for Chrome startup and separately for rendering. Default 60000. */
  timeout?: number
  executablePath?: string
  /** Disable only in containers that cannot run Chrome's sandbox. Default true. */
  sandbox?: boolean
}

/** Convert self-contained SVG markup to a metallic image. Requires Google Chrome. */
export function renderBadge(svg: string, options?: RenderOptions): Promise<Buffer>
