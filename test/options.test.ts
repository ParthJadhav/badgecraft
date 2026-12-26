import { describe, expect, it } from 'vitest'
import { defaults, resolveOptions } from '../src/options'
import { resolveMaterial } from '../src/materials'
import { parseColor } from '../src/color'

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
