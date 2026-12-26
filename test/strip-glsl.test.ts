import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { stripGlslComments } from '../scripts/lib/strip-glsl.mjs'

it('preserves each shader line, including #version and interpolations', () => {
  const source = readFileSync(new URL('../src/render/shaders.ts', import.meta.url), 'utf8')
  const stripped = stripGlslComments(source)
  const templates = (text: string) => Array.from(text.matchAll(/\/\* glsl \*\/\s*`([^`]*)`/g), match => match[1])
  const before = templates(source)
  const after = templates(stripped)
  expect(after).toHaveLength(before.length)
  expect(stripped).not.toBe(source)
  for (const [index, shader] of after.entries()) {
    const expected = before[index].split('\n').map(line => line.split('//')[0].trimEnd())
    expect(shader.split('\n')).toEqual(expected)
    if (shader.includes('#version')) expect(shader.startsWith('#version 300 es')).toBe(true)
  }
})

it('only strips GLSL comments, leaving other strings and JavaScript expressions alone', () => {
  const start = 'const url = `https://example.com` // outside\nconst shader = /* glsl */ `${"a//b"}'
  expect(stripGlslComments(start + ' // inside`')).toBe(start + '`')
  expect(() => stripGlslComments('const shader = `plain`')).toThrow('No /* glsl */ templates')
})
