import { describe, expect, it } from 'vitest'
import { defaults, resolveOptions } from '../src/options'
import { environments } from '../src/environment'
import type { BadgeOptions } from '../src/types'
import { stableStringify } from '../src/util'
import { materials, resolveMaterial } from '../src/materials'
import { parseColor } from '../src/color'
import { MAX_LIGHTS } from '../src/render/shaders'
import type { EnvironmentLight } from '../src/types'

describe('public numeric options', () => {
  it('keys pillow depth only by its normalized draw value', () => {
    const pillow = (depth: number) => resolveOptions({ svg: '', relief: { profile: 'pillow', depth } })
    const shallow = pillow(-1)
    const deep = pillow(1)
    expect(shallow.bakeKey).toBe(deep.bakeKey)
    expect(shallow.renderKey).not.toBe(deep.renderKey)
    expect(shallow.renderKey).toBe(pillow(0.001).renderKey)
    expect(deep.render.pillowDepth).toBe(0.5)
    expect(pillow(NaN).render.pillowDepth).toBe(defaults.relief.depth)
  })
  it.each(['round', 'soft', 'chamfer'] as const)('keeps depth in the %s bake', profile => {
    const shallow = resolveOptions({ svg: '', relief: { profile, depth: 0.02 } })
    const deep = resolveOptions({ svg: '', relief: { profile, depth: 0.1 } })
    expect(shallow.bakeKey).not.toBe(deep.bakeKey)
    expect(shallow.renderKey).toBe(deep.renderKey)
    expect(deep.bake.params.depth).toBe(0.1)
  })
  it('tints glass fills from the SVG and keeps other glass slots clear by default', () => {
    const original = resolveOptions({ svg: '' })
    const glass = resolveOptions({ svg: '', metal: 'glass', enamel: 'glass', base: 'glass', accent: 'glass' })
    expect(glass.render.materials.map(m => m.useSvgColor)).toEqual([false, true, false, false])
    expect(glass.render.materials.every(m => m.metalness === 0 && m.transmission > 0)).toBe(true)
    expect(original.render.materials.every(m => m.transmission === 0)).toBe(true)
    expect(glass.bakeKey).toBe(original.bakeKey)
    expect(glass.renderKey).not.toBe(original.renderKey)
    expect(resolveMaterial({ preset: 'glass', color: '#abcdef' }, 'enamel').useSvgColor).toBe(false)
  })
  it('bounds transmission and accepts an explicit opaque override', () => {
    for (const [input, expected] of [[NaN, 0], [-1, 0], [0, 0], [0.6, 0.6], [2, 1]]) {
      expect(resolveMaterial({ preset: 'glass', transmission: input }, 'base').transmission).toBe(expected)
    }
  })
  it('undefined overrides preserve preset values', () => {
    expect(resolveMaterial({ preset: 'gold', roughness: undefined }, 'metal').roughness).toBe(.24)
    expect(resolveMaterial({ preset: 'glitter', flakes: undefined }, 'enamel').flakes).toBe(.9)
  })
  it.each(['enamel', 'matte-enamel', 'candy', 'glitter'] as const)('an explicit color replaces SVG colors on the %s preset', preset => {
    expect(resolveMaterial({ preset, color: '#c00' }, 'base')).toMatchObject({ color: '#c00', useSvgColor: false })
    expect(resolveMaterial(preset, 'base').useSvgColor).toBe(true)
    expect(resolveMaterial({ preset }, 'base').useSvgColor).toBe(true)
    expect(resolveMaterial({ preset, color: undefined }, 'base').useSvgColor).toBe(true)
    expect(resolveMaterial({ preset, color: '#c00', useSvgColor: true }, 'base').useSvgColor).toBe(true)
  })
  it('an explicit color replaces SVG colors in the enamel slot', () => {
    expect(resolveMaterial({ preset: 'enamel', color: '#c00' }, 'enamel').useSvgColor).toBe(false)
  })
  it.each([NaN, Infinity, -Infinity])('normalizes nonfinite quality and geometry (%s)', value => {
    const out = resolveOptions({ svg: '', quality: value, outline: value, frame: { padding: value, innerRing: value } })
    expect(out.quality).toBe('auto')
    expect(Number.isFinite(out.bake.prepare.outline)).toBe(true)
    expect(Number.isFinite(out.bake.prepare.frame?.padding)).toBe(true)
    expect(Number.isFinite(out.bake.prepare.frame?.innerRing)).toBe(true)
  })
  it('clamps material values and rejects NaN shader uniforms', () => {
    const out = resolveMaterial({ roughness: NaN, metalness: 9, ior: -1, flakeScale: Infinity }, 'metal')
    expect(out.roughness).toBe(.4)
    expect(out.metalness).toBe(1)
    expect(out.ior).toBe(1)
    expect(out.flakeScale).toBe(220)
  })
  it('bounds RGB channels and rejects partially valid hex strings', () => {
    expect(parseColor('rgb(300, -12, 127.5)')).toEqual([1, 0, .5])
    expect(parseColor('#ffoops')).toEqual([1, 1, 1])
  })
  it('parses numeric RGB colours without a canvas and ignores alpha', () => {
    expect(parseColor('rgb(200 0 0)')).toEqual([200 / 255, 0, 0])
    expect(parseColor('RGBA(100%, 12.5%, 0%, .4)')).toEqual([1, .125, 0])
    expect(parseColor('rgb(.5 127.5 255 / 50%)')).toEqual([.5 / 255, .5, 1])
  })
  it('uses the supplied fallback for complex or incomplete RGB without a canvas', () => {
    expect(parseColor('rgb(calc(255 - 55) 0 0)', [0, 1, 0])).toEqual([0, 1, 0])
    expect(parseColor('rgb(200 0 0) trailing', [0, 1, 0])).toEqual([0, 1, 0])
  })
})

it('keys procedural environments and redraws by the first eight light slots in order', () => {
  const lights = Array.from({ length: MAX_LIGHTS + 1 }, (_, i) => ({ azimuth: -i, elevation: 0 }))
  const resolve = () => resolveOptions({ svg: '', environment: { lights } })
  const before = resolve()
  expect(before.render.environment).toMatchObject({ spec: { lights: lights.slice(0, MAX_LIGHTS) } })
  lights[MAX_LIGHTS].azimuth = 90
  const tailEdit = resolve()
  expect(tailEdit.render.environment).toEqual(before.render.environment)
  expect(tailEdit.renderKey).toBe(before.renderKey)

  // Moving the edited light into the last visible slot must invalidate both keys.
  const last = lights.pop()!
  lights.splice(MAX_LIGHTS - 1, 0, last)
  const reordered = resolve()
  expect(reordered.render.environment.key).not.toBe(before.render.environment.key)
  expect(reordered.renderKey).not.toBe(before.renderKey)
  expect(reordered.bakeKey).toBe(before.bakeKey)
})

it('preserves empty light slots without reading beyond the shader limit', () => {
  const lights = new Array<EnvironmentLight>(MAX_LIGHTS)
  lights[MAX_LIGHTS - 1] = Object.freeze({ azimuth: 370, elevation: 0 })
  Object.defineProperty(lights, MAX_LIGHTS, { get() { throw new Error('unused light') } })
  Object.freeze(lights)
  const { environment } = resolveOptions({ svg: '', environment: { lights } }).render
  if (environment.kind !== 'procedural') throw new Error('Expected a procedural environment')
  expect(environment.spec.lights).toHaveLength(MAX_LIGHTS)
  expect(0 in environment.spec.lights).toBe(false)
  expect(environment.spec.lights[MAX_LIGHTS - 1]).toMatchObject({ azimuth: 10, size: [30, 30], intensity: 1 })
})

it('keeps embedded image data out of the render key and preserves the texture cache key', () => {
  const url = 'data:image/jpeg;base64,' + 'AAAA'.repeat(1024)
  const image = resolveOptions({ svg: '', environment: { url, intensity: 2 } })
  expect(image.render.environment.key).toBe(`url:${url}|2`)
  expect(image.renderKey).not.toContain(url)
  expect(image.renderKey).not.toBe(resolveOptions({ svg: '', environment: { url, intensity: 2 }, exposure: 2 }).renderKey)
})

it('normalizes malformed environment values and extreme rotations', async () => {
  const {resolveEnvironment} = await import('../src/environment')
  const out = resolveEnvironment({intensity: NaN, lights:[{azimuth:Infinity, elevation:NaN, size:NaN, intensity:-3, softness:Infinity}]})
  expect(out.kind).toBe('procedural')
  if (out.kind === 'procedural') {
    expect(out.spec.intensity).toBe(1)
    expect(out.spec.lights?.[0]).toMatchObject({azimuth:0, elevation:0, size:[30,30], intensity:0, softness:.5})
  }
  expect(resolveEnvironment({url:'/studio.hdr', intensity:NaN})).toMatchObject({spec:{intensity:1}})
  expect(Number.isFinite(resolveOptions({svg:'',environmentRotation:1e308}).render.envRotation)).toBe(true)
})

describe('option comparison keys', () => {
  it('compares extra material fields canonically without calling serialization hooks', () => {
    const toJSON = () => { throw new Error('unexpected toJSON') }
    const first = { preset: 'gold' as const, toJSON, id: 3, data: { b: 2, a: 1, toJSON } }
    const second = { preset: 'gold' as const, data: { a: 1, b: 2 }, id: 3 }
    const key = resolveOptions({ svg: '', metal: first }).renderKey
    expect(resolveOptions({ svg: '', metal: second }).renderKey).toBe(key)
    second.data.b++
    expect(resolveOptions({ svg: '', metal: second }).renderKey).not.toBe(key)
    const callbackOnly = { preset: 'gold' as const, toJSON }
    expect(resolveOptions({ svg: '', metal: callbackOnly }).renderKey).toBe(resolveOptions({ svg: '' }).renderKey)
  })

  it('reads current values from mutable presets on every update', () => {
    const options = { svg: '', metal: 'gold', environment: 'studio' } as const
    const light = environments.studio.lights![0]
    const { roughness } = materials.gold
    const { azimuth } = light
    try {
      const initial = resolveOptions(options)
      materials.gold.roughness = 0.77
      const changed = resolveOptions(options)
      expect(changed.renderKey).not.toBe(initial.renderKey)
      light.azimuth += 5
      const relit = resolveOptions(options)
      expect(relit.renderKey).not.toBe(changed.renderKey)
      expect(relit.bakeKey).toBe(initial.bakeKey)
    } finally {
      materials.gold.roughness = roughness
      light.azimuth = azimuth
    }
  })
})

it('keeps the same canonical keys across preset and custom shapes', () => {
  const toJSON = () => { throw new Error('unexpected toJSON') }
  const oddColor = { value: '#abc', toJSON } as unknown as string
  for (const options of [
    { svg: '', frame: 'circle' },
    { svg: '', environment: 'soft', relief: { profile: 'pillow' } },
    { svg: '', color: oddColor, metal: { color: oddColor }, environment: { lights: [{ azimuth: 1, elevation: 2, color: oddColor }] } },
    { svg: '', frame: { path: 'M0 1Z' }, environment: { lights: [] } },
  ] satisfies BadgeOptions[]) {
    const { bake, render, bakeKey, renderKey } = resolveOptions(options)
    expect(bakeKey).toBe(stableStringify(bake))
    expect(renderKey).toBe(stableStringify(render))
  }
})
