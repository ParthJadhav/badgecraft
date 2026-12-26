/**
 * Public option types for badgecraft.
 *
 * Sizes that are "fractions of the badge" are relative to the badge's square
 * bounding box (1 = full width of the badge).
 */

export type MaterialPreset =
  | 'gold'
  | 'rose-gold'
  | 'white-gold'
  | 'matte-gold'
  | 'brushed-gold'
  | 'silver'
  | 'brushed-silver'
  | 'platinum'
  | 'chrome'
  | 'copper'
  | 'bronze'
  | 'brass'
  | 'titanium'
  | 'gunmetal'
  | 'black-chrome'
  | 'enamel'
  | 'matte-enamel'
  | 'candy'
  | 'glitter'
  | 'pearl'
  | 'glass'
  | 'holographic'
  | 'onyx'
  | 'obsidian'

export type BrushDirection = 'circular' | 'radial' | 'horizontal' | 'vertical'

/**
 * A physically based material. Mirrors the glTF / MeshPhysicalMaterial model:
 * a base layer (dielectric ↔ metal) with an optional clear-coat on top.
 */
export interface Material {
  /** Base color (any CSS color). For metals this is the specular (F0) tint. */
  color?: string
  /** Take the base color from the SVG instead of `color`. Defaults to true for the enamel slot. */
  useSvgColor?: boolean
  /** 0 = dielectric (enamel, paint), 1 = metal. */
  metalness?: number
  /** Microfacet roughness, 0 = mirror, 1 = fully diffuse. */
  roughness?: number
  /** Strength of a glossy clear-coat layer on top of the base (0..1). */
  clearcoat?: number
  /** Roughness of the clear-coat layer. */
  clearcoatRoughness?: number
  /** Fraction of dielectric light transmitted through the badge (0..1, default 0). */
  transmission?: number
  /** Index of refraction for dielectric reflection and transmission (default 1.5). */
  ior?: number
  /** Thin-film interference strength (soap bubble / oil slick / anodized look). */
  iridescence?: number
  /** Thin-film thickness in nanometres (100–1200). */
  iridescenceThickness?: number
  /** Amount of sparkling metallic flakes (0..1). */
  flakes?: number
  /** Flake density: number of flakes across the badge. */
  flakeScale?: number
  /** Strength of brushed-metal streaks (0..1). */
  brushed?: number
  /** Direction of the brushing pattern. */
  brushDirection?: BrushDirection
  /** Self-illumination of the base color (0..1), useful for "glowing" enamel. */
  emissive?: number
}

/** Either a preset name or a material, optionally extending a preset. */
export type MaterialInput = MaterialPreset | (Material & { preset?: MaterialPreset })

/** The four material slots every badge is built from. */
export type MaterialSlot = 'metal' | 'enamel' | 'base' | 'accent'

/**
 * How a region of the SVG is sculpted:
 * - `raised`: rounded metal wire (strokes) or bevelled plateau (fills)
 * - `inset`: recessed, slightly domed enamel pool
 * - `flat`: sits on the backplate
 * - `none`: excluded from the badge
 */
export type ReliefRole = 'raised' | 'inset' | 'flat' | 'none'

/**
 * - `cloisonne`: strokes become raised metal wires, fills become enamel.
 * - `embossed`: every shape becomes raised metal on an enamel backplate.
 * - `auto`: cloisonné if the SVG has strokes or several colours, embossed for
 *   single-colour artwork (logos, solid icons).
 */
export type BadgeMode = 'auto' | 'cloisonne' | 'embossed'

export type FrameShape =
  | 'circle'
  | 'hexagon'
  | 'octagon'
  | 'shield'
  | 'square'
  | 'diamond'
  | 'star'

export interface FrameOptions {
  /** Built-in shape, or `path` for a custom one. */
  shape?: FrameShape
  /** Custom frame path in a 0..100 coordinate space. */
  path?: string
  /** Inset of the artwork inside the frame (fraction of the frame, default 0.22). */
  padding?: number
  /** Material slot used for the frame's backplate (default `base`). */
  material?: MaterialSlot
  /** Width of an extra inner decorative wire (fraction of badge, default 0 = none). */
  innerRing?: number
}

export type ProfileShape = 'round' | 'soft' | 'chamfer' | 'pillow'

export interface ReliefOptions {
  /** Height of the front relief (fraction of badge, default 0.05). */
  depth?: number
  /** Thickness of the back plate (fraction of badge, default 0.03). */
  thickness?: number
  /** Height of the backplate relative to the wire tops (0..1, default 0.3). */
  floor?: number
  /**
   * Cross-section of raised wires and bevels. `pillow` inflates the whole shape
   * like a drop of glass, without creases along strokes or around corners.
   */
  profile?: ProfileShape
  /** Bevel width of raised filled shapes (fraction of badge, default 0.02). */
  bevel?: number
  /** Rounding of the outer edge (fraction of badge, default 0.014). */
  edge?: number
  /** How far enamel is filled above the floor (0..1 of depth, default 0.16). */
  enamelLevel?: number
  /** Extra doming of enamel pools (0..1 of depth, default 0.12). Negative = concave. */
  enamelDome?: number
  /** Distance over which enamel domes up from the walls (fraction of badge, default 0.05). */
  domeWidth?: number
  /** Smoothing of the height field in pixels at 512px resolution (default 0.9). */
  smoothing?: number
  /** Ambient-occlusion strength (0..1, default 0.45). */
  ao?: number
}

export type EnvironmentPreset = 'studio' | 'soft' | 'sunset' | 'night' | 'neon'

export interface EnvironmentLight {
  /** Degrees around the badge. 0 = behind the viewer, positive = right. */
  azimuth: number
  /** Degrees above the horizon. */
  elevation: number
  /** Width and height of a rectangular softbox, or the diameter of a round one (degrees). */
  size?: [number, number] | number
  shape?: 'rect' | 'circle'
  color?: string
  intensity?: number
  /** Edge softness (0..1). */
  softness?: number
}

export interface ProceduralEnvironment {
  /** Sky colour straight up. */
  top?: string
  /** Colour at the horizon. */
  horizon?: string
  /** Floor colour straight down. */
  bottom?: string
  /** Overall multiplier. */
  intensity?: number
  /** Only the first eight array slots contribute to the lighting. */
  lights?: EnvironmentLight[]
}

export interface ImageEnvironment {
  /** URL of an equirectangular image (.hdr Radiance RGBE, or any browser image format). */
  url: string
  intensity?: number
}

export type EnvironmentInput = EnvironmentPreset | (string & {}) | ProceduralEnvironment | ImageEnvironment

export type ToneMapping = 'neutral' | 'aces' | 'agx' | 'none'

export type Interaction = 'tilt' | 'drag' | 'none'

export type IdleAnimation = 'none' | 'float' | 'shine'

export interface BadgeOptions {
  /** SVG markup, a URL to an SVG, or an SVG element. */
  svg: string | SVGElement
  mode?: BadgeMode
  /** Material for raised wires and the outer rim. Default `gold`. */
  metal?: MaterialInput
  /** Material for enamel fills. Default glossy `enamel` using SVG colours. */
  enamel?: MaterialInput
  /** Material for the backplate. Default dark `onyx` enamel. */
  base?: MaterialInput
  /** Secondary material, assigned with `data-material="accent"`. Default `silver`. */
  accent?: MaterialInput
  /** Value of `currentColor` inside the SVG (default `#ffffff`). */
  color?: string
  /** Wrap the artwork in a badge shape. */
  frame?: FrameShape | FrameOptions | null
  /** Width of the metal rim around the silhouette (fraction of badge, default 0.03, 0 disables). */
  rim?: number
  /**
   * Add metal wires around every filled shape (fraction of badge). `auto` turns
   * this on for multi-colour artwork without strokes.
   */
  outline?: number | 'auto'
  /** Fill enclosed holes of the silhouette with the backplate (default true). */
  fillHoles?: boolean
  relief?: ReliefOptions
  environment?: EnvironmentInput
  /** Rotate the environment around the badge (degrees). */
  environmentRotation?: number
  exposure?: number
  toneMapping?: ToneMapping
  /** Pointer interaction. Default `tilt`. */
  interaction?: Interaction
  /** Maximum tilt angle in degrees for `tilt` interaction (default 18). */
  tiltMax?: number
  /**
   * Resting orientation in degrees. A slight 3/4 view shows the badge's metal
   * edge, like Apple's award renders. Default `{ pitch: -5, yaw: -8 }`.
   */
  pose?: { pitch?: number; yaw?: number; roll?: number }
  idle?: IdleAnimation
  /** Render the flat "not yet earned" outline instead of the rendered badge. */
  locked?: boolean
  lockedColor?: string
  /** Opacity of the soft drop shadow (0 disables, default 0.35). */
  shadow?: number
  /** Resolution of the baked relief maps in pixels, or `auto` (default). */
  quality?: 'auto' | number
  /** Empty space around the badge for tilting, as a fraction of the canvas (default 0.06). */
  padding?: number
  /** Called when the badge has been baked and drawn for the first time. */
  onReady?: () => void
  onError?: (error: Error) => void
}

export interface BadgecraftHandle {
  /** Spin the badge around its vertical axis. */
  spin(turns?: number): void
  /** Sweep a highlight across the badge once. */
  glint(): void
  /** Snapshot of the current frame. */
  toDataURL(type?: string, quality?: number): string
  toBlob(type?: string, quality?: number): Promise<Blob | null>
}
