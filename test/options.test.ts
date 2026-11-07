import { describe, expect, it } from 'vitest'
import { resolveOptions } from '../src/options'
import { resolveMaterial } from '../src/materials'
import { parseColor } from '../src/color'

describe('public numeric options', () => {
  it('undefined overrides preserve preset values', () => {
    expect(resolveMaterial({ preset: 'gold', roughness: undefined }, 'metal').roughness).toBe(.24)
    expect(resolveMaterial({ preset: 'glitter', flakes: undefined }, 'enamel').flakes).toBe(.9)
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
