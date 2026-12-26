import { expect, it } from 'vitest'
import { loadSvgSource } from '../src/svg/load'

const prefix = 'data:image/svg+xml;base64,'

it('decodes percent-escaped base64 as UTF-8', async () => {
  const svg = '<svg><title>é 奖 🌈</title></svg>'
  const body = btoa(String.fromCharCode(...new TextEncoder().encode(svg)))
  await expect(loadSvgSource(prefix + encodeURIComponent(body))).resolves.toBe(svg)
})

it('accepts whitespace and omitted base64 padding', async () => {
  await expect(loadSvgSource(prefix + 'PHN2 \nZyAvPg')).resolves.toBe('<svg />')
})

it('rejects malformed percent escapes and invalid base64', async () => {
  await expect(loadSvgSource(prefix + '%GG')).rejects.toThrow(URIError)
  await expect(loadSvgSource(prefix + '???')).rejects.toMatchObject({ name: 'InvalidCharacterError' })
})

it('rejects invalid UTF-8, including encoded surrogates', async () => {
  await expect(loadSvgSource(prefix + btoa('\xff'))).rejects.toThrow(TypeError)
  await expect(loadSvgSource(prefix + btoa('\xed\xa0\x80'))).rejects.toThrow(TypeError)
})
