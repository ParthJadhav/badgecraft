/**
 * WebGL2 renderer. One context is shared by every badge on the page: each
 * badge is drawn into the shared canvas and copied into its own 2D canvas,
 * which sidesteps the browser's limit on live WebGL contexts.
 */

import type { BakeOutput } from '../bake/bake'
import { SharedCache, type Lease } from '../cache'
import { linearRgb, srgbToLinear } from '../color'
import { drawBatch, resetDrawBatch } from '../scheduler'
import type { ResolvedEnvironment, ResolvedProceduralEnvironment } from '../environment'
import type { ResolvedMaterial } from '../materials'
import { decodeHdr } from './hdr'
import { reliefMesh } from './mesh'
import { multiply, normalMatrix, perspective, rotation, translation } from './math'
import {
  badgeFragment,
  badgeVertex,
  brushDirectionCodes,
  envGenerateFragment,
  fullscreenVertex,
  irradianceFragment,
  MAX_LIGHTS,
  prefilterFragment,
  shadowFragment,
  shadowVertex,
} from './shaders'

export interface BadgeTextures {
  surface: WebGLTexture
  albedo: WebGLTexture
  weights: WebGLTexture
  size: number
  heightScale: number
  mesh: WebGLVertexArrayObject
  vertexBuffer: WebGLBuffer
  indexBuffer: WebGLBuffer
  faceCount: number
  sideCount: number
  /** `Renderer.generation` when created; resources from an earlier context are already gone. */
  generation: number
}

export interface EnvTextures {
  spec: WebGLTexture
  irr: WebGLTexture
  maxLod: number
  scale: number
  generation: number
}

export interface DrawParams {
  width: number
  height: number
  maps: BadgeTextures
  env: EnvTextures
  materials: [ResolvedMaterial, ResolvedMaterial, ResolvedMaterial, ResolvedMaterial]
  pitch: number
  yaw: number
  roll: number
  thickness: number
  edge: number
  ao: number
  exposure: number
  toneMapping: number
  envRotation: number
  locked: boolean
  lockedColor: [number, number, number]
  shadow: number
  padding: number
  shine: number
}

export interface ScheduledDraw {
  params: DrawParams
  width: number
  height: number
}

// Compare the actual draw inputs, including the currently loaded resources
// (options can already describe their replacements). Material slots and the
// linear locked colour are separate values on each badge.
function sameDraw(a: DrawParams, b: DrawParams): boolean {
  if (a.maps !== b.maps || a.env !== b.env) return false
  for (const key of Object.keys(a) as (keyof DrawParams)[]) {
    if (key !== 'materials' && key !== 'lockedColor' && !Object.is(a[key], b[key])) return false
  }
  return a.lockedColor.every((value, i) => value === b.lockedColor[i]) &&
    a.materials.every((material, i) => {
      const other = b.materials[i]
      for (const key of Object.keys(material) as (keyof ResolvedMaterial)[]) {
        if (!Object.is(material[key], other[key])) return false
      }
      return true
    })
}

type Uniforms = Record<string, WebGLUniformLocation | null>

interface Program {
  program: WebGLProgram
  u: Uniforms
}

const ENV_WIDTH = 512
const ENV_LEVELS = 6
const IRR_WIDTH = 64

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
    const log = gl.getShaderInfoLog(shader)
    gl.deleteShader(shader)
    throw new Error(`badgecraft: shader compile failed\n${log}`)
  }
  return shader
}

function link(gl: WebGL2RenderingContext, vs: string, fs: string): Program {
  const program = gl.createProgram()!
  const v = compile(gl, gl.VERTEX_SHADER, vs)
  const f = compile(gl, gl.FRAGMENT_SHADER, fs)
  gl.attachShader(program, v)
  gl.attachShader(program, f)
  gl.linkProgram(program)
  gl.deleteShader(v)
  gl.deleteShader(f)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(`badgecraft: program link failed\n${gl.getProgramInfoLog(program)}`)
  }
  const u: Uniforms = {}
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(program, i)
    if (!info) continue
    const name = info.name.replace(/\[0\]$/, '')
    u[name] = gl.getUniformLocation(program, info.name)
  }
  return { program, u }
}

let shared: Renderer | null | undefined

export class Renderer {
  readonly canvas: HTMLCanvasElement
  readonly gl: WebGL2RenderingContext
  /** Incremented whenever the context is restored; GPU resources must be re-created. */
  generation = 0
  private floatTargets = false
  private floatLinear = false
  private anisotropy: EXT_texture_filter_anisotropic | null = null
  private maxAnisotropy = 1
  private renderLimit = 2048
  private badgeProgram!: Program
  private shadowProgram!: Program
  private envProgram!: Program
  private prefilterProgram!: Program
  private irrProgram!: Program
  private shadowQuad!: WebGLVertexArrayObject
  private emptyVao!: WebGLVertexArrayObject
  private fbo!: WebGLFramebuffer
  // GPU resources shared by every badge showing the same artwork or environment.
  private badgeCache = new SharedCache<BadgeTextures>(4000, (t) => this.isLive(t) && this.deleteBadgeTextures(t))
  private envCache = new SharedCache<EnvTextures>(5000, (t) => {
    if (!this.isLive(t)) return
    this.gl.deleteTexture(t.spec)
    this.gl.deleteTexture(t.irr)
  })
  private listeners = new Set<() => void>()
  // Uniform uploads consume these synchronously; reuse the packing buffers
  // across every badge/frame instead of creating typed arrays per draw.
  private materialColor = new Float32Array(16)
  private materialA = new Float32Array(16)
  private materialB = new Float32Array(16)
  private materialC = new Float32Array(16)
  private transmission = new Float32Array(4)
  private ior = new Float32Array(4)

  /** The page-wide renderer, or null when WebGL2 is unavailable. */
  static shared(): Renderer | null {
    if (shared === undefined) {
      try {
        shared = new Renderer()
      } catch (error) {
        console.warn(error)
        shared = null
      }
    }
    return shared
  }

  constructor() {
    this.canvas = document.createElement('canvas')
    this.canvas.width = 256
    this.canvas.height = 256
    const gl = this.canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: true,
      depth: true,
      stencil: false,
      preserveDrawingBuffer: false,
    })
    if (!gl) throw new Error('badgecraft: WebGL2 is not available')
    this.gl = gl
    this.canvas.addEventListener('webglcontextlost', (e) => {
      resetDrawBatch()
      e.preventDefault()
    })
    this.canvas.addEventListener('webglcontextrestored', () => {
      resetDrawBatch()
      this.badgeCache.clear()
      this.envCache.clear()
      this.init()
      this.generation++
      this.listeners.forEach((fn) => fn())
    })
    this.init()
  }

  /** Called after a lost context has been restored. */
  onRestore(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private init(): void {
    const gl = this.gl
    this.renderLimit = Math.min(2048, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number)
    this.floatTargets = !!gl.getExtension('EXT_color_buffer_float')
    this.anisotropy = gl.getExtension('EXT_texture_filter_anisotropic')
    this.maxAnisotropy = this.anisotropy
      ? Math.min(2, gl.getParameter(this.anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number)
      : 1
    this.floatLinear = !!gl.getExtension('OES_texture_float_linear')
    this.badgeProgram = link(gl, badgeVertex, badgeFragment)
    this.shadowProgram = link(gl, shadowVertex, shadowFragment)
    this.envProgram = link(gl, fullscreenVertex, envGenerateFragment)
    this.prefilterProgram = link(gl, fullscreenVertex, prefilterFragment)
    this.irrProgram = link(gl, fullscreenVertex, irradianceFragment)
    this.fbo = gl.createFramebuffer()!
    this.emptyVao = gl.createVertexArray()!

    // The shadow is planar: perspective-correct UV interpolation is identical
    // across a quad and a subdivided grid. Relief detail lives in the texture.
    const verts = new Float32Array([0, 0, 1, 0, 0, 1, 1, 1])
    const indices = new Uint16Array([0, 2, 1, 1, 2, 3])
    this.shadowQuad = gl.createVertexArray()!
    gl.bindVertexArray(this.shadowQuad)
    const vb = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, vb)
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    const ib = gl.createBuffer()
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW)
    gl.bindVertexArray(null)
  }

  get contextLost(): boolean {
    return this.gl.isContextLost()
  }

  private isLive(resource: { generation: number }): boolean {
    return resource.generation === this.generation && !this.gl.isContextLost()
  }

  private texture(
    internal: number,
    format: number,
    type: number,
    size: number,
    data: ArrayBufferView,
    mipmaps: boolean,
  ): WebGLTexture {
    const gl = this.gl
    const tex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, size, size, 0, format, type, data)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    if (mipmaps) {
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      // Preserve wire and colour detail at oblique angles. Cap the sampling
      // cost; environment maps use their own roughness convolution instead.
      if (this.anisotropy) {
        gl.texParameterf(gl.TEXTURE_2D, this.anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, this.maxAnisotropy)
      }
    } else {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    }
    return tex
  }

  /** Relief textures for `key`, baked and uploaded once for every badge that shares them. */
  acquireBadgeTextures(key: string, bake: () => Promise<BakeOutput>): Promise<Lease<BadgeTextures>> {
    return this.badgeCache.acquire(key, async () => this.createBadgeTextures(await bake()))
  }

  releaseBadgeTextures(lease: Lease<BadgeTextures>): void {
    this.badgeCache.release(lease)
  }

  private createBadgeTextures(out: BakeOutput): BadgeTextures {
    const gl = this.gl
    const data = reliefMesh(out.surface, out.size)
    const mesh = gl.createVertexArray()!
    const vertexBuffer = gl.createBuffer()!
    const indexBuffer = gl.createBuffer()!
    gl.bindVertexArray(mesh)
    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer)
    gl.bufferData(gl.ARRAY_BUFFER, data.vertices, gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 12, 0)
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 12, 8)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.indices, gl.STATIC_DRAW)
    gl.bindVertexArray(null)
    return {
      mesh, vertexBuffer, indexBuffer, faceCount: data.faceCount, sideCount: data.indices.length - data.faceCount,
      surface: this.texture(gl.RGBA16F, gl.RGBA, gl.FLOAT, out.size, out.surface, this.floatTargets),
      albedo: this.texture(gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, out.size, out.albedo, true),
      weights: this.texture(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, out.size, out.weights, true),
      size: out.size,
      heightScale: out.heightScale,
      generation: this.generation,
    }
  }

  private deleteBadgeTextures(t: BadgeTextures): void {
    const gl = this.gl
    gl.deleteVertexArray(t.mesh)
    gl.deleteBuffer(t.vertexBuffer)
    gl.deleteBuffer(t.indexBuffer)
    gl.deleteTexture(t.surface)
    gl.deleteTexture(t.albedo)
    gl.deleteTexture(t.weights)
  }

  /** Pre-filtered environment textures, shared and reference-counted across badges. */
  acquireEnvironment(env: ResolvedEnvironment): Promise<Lease<EnvTextures>> {
    return this.envCache.acquire(env.key, () => this.buildEnvironment(env))
  }

  releaseEnvironment(lease: Lease<EnvTextures>): void {
    this.envCache.release(lease)
  }

  private envFormat(): { internal: number; type: number; scale: number } {
    const gl = this.gl
    return this.floatTargets
      ? { internal: gl.RGBA16F, type: gl.HALF_FLOAT, scale: 1 }
      : { internal: gl.RGBA8, type: gl.UNSIGNED_BYTE, scale: 8 }
  }

  private allocEnvTexture(width: number, height: number, levels: number): WebGLTexture {
    const gl = this.gl
    const { internal } = this.envFormat()
    const tex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texStorage2D(gl.TEXTURE_2D, levels, internal, width, height)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
    return tex
  }

  private async buildEnvironment(env: ResolvedEnvironment): Promise<EnvTextures> {
    const gl = this.gl
    const { scale } = this.envFormat()
    const generation = this.generation
    // Fetch/decode before allocating GPU resources: an in-flight download can
    // outlive the context that requested it.
    const image = env.kind === 'image'
      ? await this.loadImageEnvironment(env.spec.url, env.spec.intensity / scale)
      : null
    if (gl.isContextLost() || generation !== this.generation) {
      throw new Error('badgecraft: environment invalidated by context loss')
    }
    const srcW = ENV_WIDTH * 2
    const srcH = ENV_WIDTH
    const srcLevels = Math.floor(Math.log2(srcW)) + 1
    const src = this.allocEnvTexture(srcW, srcH, srcLevels)

    try {
      if (env.kind === 'procedural') {
        this.renderProcedural(src, srcW, srcH, env.spec, scale)
      } else if (image) {
        this.uploadImageEnvironment(src, srcW, srcH, image)
      }
    } catch (error) {
      gl.deleteTexture(src)
      throw error
    }
    gl.bindTexture(gl.TEXTURE_2D, src)
    gl.generateMipmap(gl.TEXTURE_2D)

    const spec = this.allocEnvTexture(ENV_WIDTH, ENV_WIDTH / 2, ENV_LEVELS)
    const texelSA = (4 * Math.PI) / (srcW * srcH)
    const pre = this.prefilterProgram
    gl.useProgram(pre.program)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, src)
    gl.uniform1i(pre.u.uSrc, 0)
    gl.uniform1f(pre.u.uTexelSolidAngle, texelSA)
    for (let level = 0; level < ENV_LEVELS; level++) {
      const w = ENV_WIDTH >> level
      const h = Math.max(1, (ENV_WIDTH / 2) >> level)
      this.bindTarget(spec, level, w, h)
      gl.uniform2f(pre.u.uSize, w, h)
      gl.uniform1f(pre.u.uRoughness, level / (ENV_LEVELS - 1))
      this.fullscreen()
    }

    const irr = this.allocEnvTexture(IRR_WIDTH, IRR_WIDTH / 2, 1)
    const ip = this.irrProgram
    gl.useProgram(ip.program)
    gl.bindTexture(gl.TEXTURE_2D, src)
    gl.uniform1i(ip.u.uSrc, 0)
    gl.uniform1f(ip.u.uTexelSolidAngle, texelSA)
    this.bindTarget(irr, 0, IRR_WIDTH, IRR_WIDTH / 2)
    gl.uniform2f(ip.u.uSize, IRR_WIDTH, IRR_WIDTH / 2)
    this.fullscreen()

    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.deleteTexture(src)
    return { spec, irr, maxLod: ENV_LEVELS - 1, scale, generation }
  }

  private bindTarget(tex: WebGLTexture, level: number, w: number, h: number): void {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, level)
    gl.viewport(0, 0, w, h)
    gl.disable(gl.BLEND)
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.CULL_FACE)
    gl.disable(gl.SCISSOR_TEST)
  }

  private fullscreen(): void {
    const gl = this.gl
    gl.bindVertexArray(this.emptyVao)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.bindVertexArray(null)
  }

  private renderProcedural(
    target: WebGLTexture,
    w: number,
    h: number,
    spec: ResolvedProceduralEnvironment,
    scale: number,
  ): void {
    const gl = this.gl
    const p = this.envProgram
    const { intensity } = spec
    const lights = spec.lights.slice(0, MAX_LIGHTS)
    const dirs = new Float32Array(MAX_LIGHTS * 3)
    const colors = new Float32Array(MAX_LIGHTS * 3)
    const shapes = new Float32Array(MAX_LIGHTS * 4)
    lights.forEach((l, i) => {
      const az = (l.azimuth * Math.PI) / 180
      const el = (l.elevation * Math.PI) / 180
      dirs.set([Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)], i * 3)
      const c = linearRgb(l.color)
      const k = l.intensity * intensity
      colors.set([c[0] * k, c[1] * k, c[2] * k], i * 3)
      const t = (deg: number) => Math.tan((deg * Math.PI) / 360)
      shapes.set([t(l.size[0]), t(l.size[1]), l.softness, l.shape === 'circle' ? 1 : 0], i * 4)
    })
    const top = linearRgb(spec.top).map((v) => v * intensity)
    const horizon = linearRgb(spec.horizon).map((v) => v * intensity)
    const bottom = linearRgb(spec.bottom).map((v) => v * intensity)

    gl.useProgram(p.program)
    this.bindTarget(target, 0, w, h)
    gl.uniform2f(p.u.uSize, w, h)
    gl.uniform3fv(p.u.uTop, top)
    gl.uniform3fv(p.u.uHorizon, horizon)
    gl.uniform3fv(p.u.uBottom, bottom)
    gl.uniform1i(p.u.uLightCount, lights.length)
    gl.uniform3fv(p.u.uLightDir, dirs)
    gl.uniform3fv(p.u.uLightColor, colors)
    gl.uniform4fv(p.u.uLightShape, shapes)
    gl.uniform1f(p.u.uScale, 1 / scale)
    this.fullscreen()
  }

  private async loadImageEnvironment(
    url: string,
    intensity: number,
  ): Promise<{ width: number; height: number; data: Float32Array }> {
    let width: number
    let height: number
    let data: Float32Array
    if (/\.hdr(\?|#|$)/i.test(url)) {
      const res = await fetch(url)
      if (!res.ok) throw new Error(`badgecraft: failed to load environment ${url}`)
      ;({ width, height, data } = decodeHdr(await res.arrayBuffer()))
    } else {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.src = url
      await img.decode()
      const scale = Math.min(1, 2048 / Math.max(img.naturalWidth, img.naturalHeight))
      width = Math.max(1, Math.round(img.naturalWidth * scale))
      height = Math.max(1, Math.round(img.naturalHeight * scale))
      const c = document.createElement('canvas')
      c.width = width
      c.height = height
      const ctx = c.getContext('2d')!
      ctx.drawImage(img, 0, 0, width, height)
      const px = ctx.getImageData(0, 0, width, height).data
      data = new Float32Array(width * height * 4)
      const lut = new Float32Array(256)
      for (let i = 0; i < 256; i++) lut[i] = srgbToLinear(i / 255)
      for (let i = 0; i < width * height; i++) {
        data[i * 4] = lut[px[i * 4]]
        data[i * 4 + 1] = lut[px[i * 4 + 1]]
        data[i * 4 + 2] = lut[px[i * 4 + 2]]
        data[i * 4 + 3] = 1
      }
    }
    for (let i = 0; i < data.length; i++) if ((i & 3) !== 3) data[i] *= intensity
    return { width, height, data }
  }

  private uploadImageEnvironment(
    target: WebGLTexture,
    w: number,
    h: number,
    image: { width: number; height: number; data: Float32Array },
  ): void {
    const gl = this.gl
    const { width, height, data } = image
    const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number
    if (width > limit || height > limit) {
      throw new Error(`badgecraft: environment dimensions exceed the GPU texture limit (${limit}px)`)
    }
    // Upload at native size, then resample into the environment's base level.
    const tmp = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, tmp)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texImage2D(gl.TEXTURE_2D, 0, this.floatLinear ? gl.RGBA32F : gl.RGBA16F, width, height, 0, gl.RGBA, gl.FLOAT, data)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const pre = this.prefilterProgram
    gl.useProgram(pre.program)
    gl.activeTexture(gl.TEXTURE0)
    gl.uniform1i(pre.u.uSrc, 0)
    gl.uniform1f(pre.u.uRoughness, 0)
    gl.uniform1f(pre.u.uTexelSolidAngle, (4 * Math.PI) / (width * height))
    this.bindTarget(target, 0, w, h)
    gl.bindTexture(gl.TEXTURE_2D, tmp)
    gl.uniform2f(pre.u.uSize, w, h)
    this.fullscreen()
    gl.deleteTexture(tmp)
  }

  private ensureSize(w: number, h: number): void {
    const c = this.canvas
    if (c.width >= w && c.height >= h) return
    c.width = Math.max(c.width, Math.ceil(w / 128) * 128)
    c.height = Math.max(c.height, Math.ceil(h / 128) * 128)
  }

  /** Draw a badge and copy the result into `target`. */
  draw(p: DrawParams, target: CanvasRenderingContext2D, scheduled = false): void {
    const gl = this.gl
    // Consume before touching GL. Direct draws (resize, exports, renderFrame)
    // and failed draws must invalidate the previous result.
    const batch = scheduled ? drawBatch : undefined
    const previous = batch?.previous
    if (batch) batch.previous = undefined
    else resetDrawBatch()
    if (gl.isContextLost()) return
    // MSAA only covers triangle edges. Shade four samples per output pixel
    // as well, then resolve to the public canvas to smooth wires/reflections.
    // Bound the shared backing store for large exports and high-DPI canvases.
    const sampleScale = Math.max(1, Math.min(2, this.renderLimit / Math.max(p.width, p.height)))
    const w = Math.round(p.width * sampleScale)
    const h = Math.round(p.height * sampleScale)
    this.ensureSize(w, h)

    const { width, height } = this.canvas
    const reusable = batch && p.maps.generation === this.generation && p.env.generation === this.generation &&
      gl.drawingBufferWidth === width && gl.drawingBufferHeight === height
    if (!reusable || !previous || previous.width !== width || previous.height !== height ||
        !sameDraw(previous.params, p)) {
      this.render(p, sampleScale, w, h)
    }

    target.clearRect(0, 0, target.canvas.width, target.canvas.height)
    target.imageSmoothingEnabled = true
    target.imageSmoothingQuality = 'high'
    target.drawImage(this.canvas, 0, height - h, w, h, 0, 0, target.canvas.width, target.canvas.height)
    if (reusable && !gl.isContextLost()) batch.previous = { params: p, width, height }
  }

  private render(p: DrawParams, sampleScale: number, w: number, h: number): void {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, w, h)
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(0, 0, w, h)
    gl.clearColor(0, 0, 0, 0)
    gl.clearDepth(1)
    gl.depthMask(true)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.enable(gl.DEPTH_TEST)
    gl.depthFunc(gl.LEQUAL)

    const fov = (22 * Math.PI) / 180
    const aspect = w / h
    const extent = 0.5 / (1 - 2 * p.padding)
    const fit = aspect >= 1 ? extent : extent / aspect
    const dist = fit / Math.tan(fov / 2)
    const proj = perspective(fov, aspect, Math.max(0.05, dist - 2), dist + 2)
    const viewProj = multiply(proj, translation(0, 0, -dist))
    const model = rotation(p.pitch, p.yaw, p.roll)
    const nMat = normalMatrix(model)
    const depth = p.locked ? 0 : p.maps.heightScale
    const thickness = p.locked ? 0 : p.thickness
    const edgeTexels = Math.max(1, p.edge * p.maps.size)

    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, p.maps.surface)
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, p.maps.weights)
    p.materials.forEach((m, i) => {
      this.transmission[i] = m.transmission * (1 - m.metalness)
      this.ior[i] = m.ior
    })

    if (p.shadow > 0 && !p.locked) {
      const s = this.shadowProgram
      gl.useProgram(s.program)
      gl.depthMask(false)
      gl.disable(gl.CULL_FACE)
      gl.uniformMatrix4fv(s.u.uModel, false, model)
      gl.uniformMatrix4fv(s.u.uViewProj, false, viewProj)
      gl.uniform1i(s.u.uSurface, 0)
      gl.uniform1i(s.u.uWeights, 2)
      gl.uniform4fv(s.u.uTransmission, this.transmission)
      gl.uniform1f(s.u.uZ, -thickness - 0.01)
      gl.uniform1f(s.u.uOffset, 0.018)
      gl.uniform1f(s.u.uOpacity, p.shadow)
      gl.uniform1f(s.u.uBlur, 0.022 * p.maps.size)
      gl.uniform1f(s.u.uMapSize, p.maps.size)
      gl.bindVertexArray(this.shadowQuad)
      gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0)
      gl.depthMask(true)
    }

    const b = this.badgeProgram
    gl.useProgram(b.program)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, p.maps.albedo)
    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(gl.TEXTURE_2D, p.env.spec)
    gl.activeTexture(gl.TEXTURE4)
    gl.bindTexture(gl.TEXTURE_2D, p.env.irr)
    gl.uniform1i(b.u.uSurface, 0)
    gl.uniform1i(b.u.uAlbedo, 1)
    gl.uniform1i(b.u.uWeights, 2)
    gl.uniform1i(b.u.uEnvSpec, 3)
    gl.uniform1i(b.u.uEnvIrr, 4)
    gl.uniform1f(b.u.uEnvMaxLod, p.env.maxLod)
    gl.uniform1f(b.u.uEnvScale, p.env.scale)
    gl.uniform1f(b.u.uEnvRotation, p.envRotation / (2 * Math.PI))
    gl.uniformMatrix4fv(b.u.uModel, false, model)
    gl.uniformMatrix4fv(b.u.uViewProj, false, viewProj)
    gl.uniformMatrix3fv(b.u.uNormalMatrix, false, nMat)
    gl.uniform3f(b.u.uCamPos, 0, 0, dist)
    gl.uniform1f(b.u.uMapSize, p.maps.size)
    gl.uniform1f(b.u.uPixelScale, sampleScale)
    gl.uniform1f(b.u.uDepth, depth)
    gl.uniform1f(b.u.uThickness, thickness)
    gl.uniform1f(b.u.uEdgeTexels, edgeTexels)
    gl.uniform1f(b.u.uAo, p.ao)
    gl.uniform1f(b.u.uExposure, p.exposure)
    gl.uniform1i(b.u.uToneMap, p.toneMapping)
    gl.uniform1f(b.u.uLocked, p.locked ? 1 : 0)
    gl.uniform3fv(b.u.uLockedColor, p.lockedColor)
    gl.uniform1f(b.u.uShine, p.shine)
    this.setMaterials(b.u, p.materials)

    gl.enable(gl.CULL_FACE)
    gl.cullFace(gl.BACK)
    gl.bindVertexArray(p.maps.mesh)
    if (!p.locked) {
      gl.frontFace(gl.CW)
      gl.uniform1f(b.u.uSide, -1)
      gl.drawElements(gl.TRIANGLES, p.maps.faceCount, gl.UNSIGNED_INT, 0)
    }
    gl.frontFace(gl.CCW)
    gl.uniform1f(b.u.uSide, 1)
    gl.drawElements(gl.TRIANGLES, p.maps.faceCount, gl.UNSIGNED_INT, 0)
    if (!p.locked && p.maps.sideCount > 0) {
      gl.uniform1f(b.u.uSide, 0)
      gl.drawElements(gl.TRIANGLES, p.maps.sideCount, gl.UNSIGNED_INT, p.maps.faceCount * 4)
    }
    gl.bindVertexArray(null)
    gl.disable(gl.SCISSOR_TEST)
  }

  private setMaterials(u: Uniforms, mats: DrawParams['materials']): void {
    const gl = this.gl
    const color = this.materialColor
    const a = this.materialA
    const b = this.materialB
    const c = this.materialC
    mats.forEach((m, i) => {
      const lin = linearRgb(m.color)
      const offset = i * 4
      color[offset] = lin[0]
      color[offset + 1] = lin[1]
      color[offset + 2] = lin[2]
      color[offset + 3] = m.useSvgColor ? 1 : 0
      a[offset] = m.metalness
      a[offset + 1] = m.roughness
      a[offset + 2] = m.clearcoat
      a[offset + 3] = m.clearcoatRoughness
      const f0 = ((m.ior - 1) / (m.ior + 1)) ** 2
      // A dielectric beneath lacquer (IOR 1.5) has less index contrast than
      // against air. Compute per material, not for every shaded pixel.
      const coatedF0 = ((m.ior - 1.5) / (m.ior + 1.5)) ** 2
      const coat = Math.min(1, Math.max(0, m.clearcoat))
      b[offset] = f0 + (coatedF0 - f0) * coat
      b[offset + 1] = m.iridescence
      b[offset + 2] = m.iridescenceThickness
      b[offset + 3] = m.flakes
      c[offset] = m.brushed
      c[offset + 1] = brushDirectionCodes[m.brushDirection] ?? 0
      c[offset + 2] = m.flakeScale
      c[offset + 3] = m.emissive
    })
    gl.uniform4fv(u.uMatColor, color)
    gl.uniform4fv(u.uMatA, a)
    gl.uniform4fv(u.uMatB, b)
    gl.uniform4fv(u.uMatC, c)
    gl.uniform4fv(u.uTransmission, this.transmission)
    gl.uniform4fv(u.uIor, this.ior)
  }
}
