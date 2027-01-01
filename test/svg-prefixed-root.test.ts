import { expect, it } from 'vitest'
import { ensureNamespaces } from '../src/svg/prepare'

const SVG = 'xmlns="http://www.w3.org/2000/svg"'
const XLINK = 'xmlns:xlink="http://www.w3.org/1999/xlink"'
const count = (source: string, part: string) => source.split(part).length - 1

it.each([
  ['the svg prefix', '<svg:svg xmlns:svg="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><svg:circle cx="5" cy="5" r="4"/></svg:svg>'],
  ['an XML declaration', '<?xml version="1.0"?>\n<svg:svg\n  xmlns:svg="http://www.w3.org/2000/svg"><svg:path d="M0 0H9V9Z"/></svg:svg>'],
  ['an xlink:href', `<svg:svg xmlns:svg="http://www.w3.org/2000/svg" ${XLINK}><svg:use xlink:href="#a"/></svg:svg>`],
  ['an xlink:href under another xlink declaration', `<svg:svg xmlns:svg="http://www.w3.org/2000/svg"><svg:use ${XLINK} xlink:href="#a"/></svg:svg>`],
  ['another prefix', '<s:svg xmlns:s="http://www.w3.org/2000/svg"><s:circle r="4"/></s:svg>'],
])('leaves a prefixed root with %s as written', (_name, source) => {
  expect(ensureNamespaces(source)).toBe(source)
})

it.each([
  ['attributes', '<svg viewBox="0 0 10 10"><use xlink:href="#a"/></svg>'],
  ['a line break after the name', '<svg\n  viewBox="0 0 10 10"><use xlink:href="#a"/></svg>'],
  ['no attributes', '<svg><use xlink:href="#a"/></svg>'],
])('declares each missing namespace once on a plain root with %s', (_name, source) => {
  const repaired = ensureNamespaces(source)
  expect(count(repaired, ` ${SVG}`)).toBe(1)
  expect(count(repaired, ` ${XLINK}`)).toBe(1)
  expect(repaired.replace(` ${SVG}`, '').replace(` ${XLINK}`, '')).toBe(source)
  expect(ensureNamespaces(repaired)).toBe(repaired)
})

it('repairs an empty plain root', () => {
  expect(ensureNamespaces('<svg/>')).toBe(`<svg ${SVG}/>`)
})
