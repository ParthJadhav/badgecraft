import { describe, expect, it, vi } from 'vitest'
import { choosePreset, currentOptions, defaultState, effectiveValue, generateCode, isSingleInk, MAX_SVG_BYTES, refitSolidGlass, restoreState, solidGlassPatch } from '../playground/site/studio/model'

const icon = '<svg><path d="M0 0h9v9z"/></svg>'
const colourful = '<svg><path fill="#ea4335"/><path fill="#4285f4"/></svg>'

describe('Studio model', () => {
  it('falls back to the default artwork for retired examples', () => {
    expect(restoreState({ sample: 'rainbow' }).artwork).toBe('google')
    expect(restoreState({ artwork: 'rainbow' }).artwork).toBe('google')
  })

  it('migrates v1 drafts that stored a gallery recipe id', () => {
    const state = restoreState({ sample: 'apple-chrome', metal: 'white-gold', enamel: 'glitter', metalBrushed: 0 })
    expect(state.artwork).toBe('apple')
    expect(state.metal).toBe('white-gold')
    expect(state.metalBrushed).toBe(0)
  })

  it('keeps custom artwork only when it exists and clamps ranges', () => {
    expect(restoreState({ artwork: 'custom', custom: '' }).artwork).toBe('google')
    const state = restoreState({ artwork: 'custom', custom: '<svg/>', depth: 99, metal: 'unobtainium', locked: 'yes' })
    expect(state.artwork).toBe('custom')
    expect(state.depth).toBe(0.12)
    expect(state.metal).toBe('gold')
    expect(state.locked).toBe(false)
  })

  it('loads gallery recipes including frames', () => {
    expect(defaultState('apple')).toMatchObject({ artwork: 'apple', metal: 'silver', frame: 'circle', base: 'obsidian' })
    expect(defaultState('atlassian-locked')).toMatchObject({ artwork: 'atlassian', frame: 'hexagon', locked: true })
  })

  it('shows preset values until overridden and clears overrides on a new preset', () => {
    const state = { ...defaultState(), metal: 'brushed-gold' as const }
    expect(effectiveValue(state, 'metalBrushed')).toBe(0.7)
    expect(effectiveValue({ ...state, metalBrushed: 0 }, 'metalBrushed')).toBe(0)
    expect(choosePreset('metal', 'silver')).toEqual({ metal: 'silver', metalColor: null, metalUseSvgColor: null, metalTransmission: null, metalRoughness: null, metalBrushed: null, metalIridescence: null })
  })

  it('round-trips glass settings and clears transmission on preset changes', () => {
    const state = restoreState({ enamel: 'glass', enamelTransmission: 0.72, base: 'glass', metal: 'glass', accent: 'glass' })
    expect(effectiveValue(state, 'baseTransmission')).toBe(1)
    const code = generateCode(state, '<svg/>', 'vanilla')
    expect(code).toContain('"transmission": 0.72')
    expect(code.match(/"glass"/g)).toHaveLength(4)
    const restored = { ...state, ...choosePreset('enamel', 'candy') }
    expect(generateCode(restored, '<svg/>', 'react')).not.toContain('"transmission"')
  })

  it.each(['metal', 'enamel', 'base', 'accent'] as const)('restores and resets independent %s glass settings', slot => {
    const state = restoreState({
      [slot]: 'glass', [`${slot}Color`]: '#eb435a', [`${slot}Transmission`]: 0.6, [`${slot}Roughness`]: 0.85,
    })
    expect(effectiveValue(state, `${slot}Color`)).toBe('#eb435a')
    expect(currentOptions(state)[slot]).toEqual({ preset: 'glass', color: '#eb435a', transmission: 0.6, roughness: 0.85 })
    expect(currentOptions({ ...state, ...choosePreset(slot, 'silver') })[slot]).toEqual({ preset: 'silver' })
  })

  it('applies, saves and exports the solid glass look', () => {
    const google = defaultState('google')
    const state = { ...google, ...solidGlassPatch(google, colourful) }
    expect(state).toMatchObject({ artwork: 'google', mode: 'embossed', metal: 'glass', metalUseSvgColor: true, rim: 0, outline: 0, profile: 'pillow' })
    expect(restoreState(structuredClone(state))).toEqual(state)
    expect(currentOptions(state).metal).toEqual({ preset: 'glass', useSvgColor: true })
    expect(generateCode(state, '<svg/>', 'react')).toContain('"useSvgColor": true')
    expect(defaultState('glass-star')).toMatchObject({ artwork: 'star', metal: 'glass', profile: 'chamfer', bevel: 0.16 })
    expect({ ...state, ...choosePreset('metal', 'gold') }.metalUseSvgColor).toBeNull()
  })

  it('recognises artwork drawn in one neutral ink', () => {
    expect(isSingleInk(icon, '#ffffff')).toBe(true)
    expect(isSingleInk('<svg fill="none" stroke="currentColor"><path d="M0 0h9"/></svg>', '#ffffff')).toBe(true)
    expect(isSingleInk('<svg fill="none" stroke="currentColor"><path d="M0 0h9"/></svg>', '#ff0000')).toBe(false)
    expect(isSingleInk('<svg><path style="fill:#000"/><path fill="black"/></svg>', '#ffffff')).toBe(true)
    expect(isSingleInk('<svg><path fill="#111"/><path fill="#fff"/></svg>', '#ffffff')).toBe(false)
    expect(isSingleInk('<svg><path fill="tomato"/></svg>', '#ffffff')).toBe(false)
    expect(isSingleInk('<svg><image href="a.png"/></svg>', '#ffffff')).toBe(false)
    expect(isSingleInk(colourful, '#ffffff')).toBe(false)
  })

  it('counts distinct inks after resolving currentColor and equivalent paint values', () => {
    const ignored = '<path fill="none" stroke="inherit"/><path fill="url(#g)" stroke="transparent"/>'
    const white = '<path fill=" WHITE " stroke="#fff"/><path style="fill:currentColor"/>'
    expect(isSingleInk(`<svg>${ignored}</svg>`, '#000000')).toBe(true)
    expect(isSingleInk(`<svg>${ignored}${white.repeat(100)}</svg>`, '#FFFFFF')).toBe(true)
    expect(isSingleInk(`<svg>${white.repeat(100)}<path fill="#eee"/></svg>`, '#FFFFFF')).toBe(false)
  })

  it('stops scanning paints at the second distinct ink', () => {
    const scan = vi.spyOn(String.prototype, 'matchAll')
    try {
      const single = isSingleInk('<svg fill="black"><path fill="#000" stroke="white"/><path fill="red"/></svg>', '#ffffff')
      const paints = scan.mock.results[0].value
      expect(single).toBe(false)
      expect(paints.next().value?.[1]).toBe('red')
    } finally {
      scan.mockRestore()
    }
  })

  it('skips the solid glass paint scan when editing a gold badge', () => {
    const gold = defaultState()
    const framed = { ...gold, frame: 'circle' as const }
    const scan = vi.spyOn(String.prototype, 'matchAll')
    let scans
    try {
      refitSolidGlass(gold, icon, framed, icon)
      refitSolidGlass(gold, icon, { ...gold, color: '#ff0000' }, icon)
      refitSolidGlass(gold, icon, gold, colourful)
      scans = scan.mock.calls.length
    } finally {
      scan.mockRestore()
    }
    expect(scans).toBe(0)
  })

  it('reuses one paint scan across solid glass frame changes and skips caching oversized pastes', () => {
    const source = '<svg fill="black"><path d="M0 0h9v9z"/></svg>'
    const oversized = source.padEnd(MAX_SVG_BYTES + 1)
    const state = defaultState()
    const scan = vi.spyOn(String.prototype, 'matchAll')
    try {
      const glass = { ...state, ...solidGlassPatch(state, source) }
      const framed = refitSolidGlass(glass, source, { ...glass, frame: 'circle' }, source)
      refitSolidGlass(framed, source, { ...framed, frame: 'none' }, source)
      expect(scan).toHaveBeenCalledTimes(1)
      solidGlassPatch(state, oversized)
      solidGlassPatch(state, oversized)
      expect(scan).toHaveBeenCalledTimes(3)
    } finally {
      scan.mockRestore()
    }
  })

  it('fits solid glass to the artwork and frame until it is customised', () => {
    const apple = defaultState('apple')
    const framed = { ...apple, ...solidGlassPatch(apple, icon) }
    expect(framed).toMatchObject({ frame: 'circle', metalTransmission: 0.3, metalUseSvgColor: null, baseColor: '#4a7dff' })
    expect(refitSolidGlass(framed, icon, { ...framed, frame: 'none' }, icon)).toMatchObject({ metalColor: '#4a7dff', baseColor: null, metalTransmission: null })
    expect(refitSolidGlass(framed, icon, { ...framed, artwork: 'google' }, colourful)).toMatchObject({ metalUseSvgColor: true, baseColor: null, baseRoughness: 0.3 })
    const custom = { ...framed, baseColor: '#ff0000' }
    const kept = { ...custom, artwork: 'google' as const }
    expect(refitSolidGlass(custom, icon, kept, colourful)).toBe(kept)
    expect(refitSolidGlass(framed, icon, custom, icon)).toBe(custom)
  })

  it('writes only the changed shape settings into code', () => {
    const state = { ...defaultState(), frame: 'hexagon' as const, framePadding: 0.3, bevel: 0.04, outline: 0.02, poseRoll: 10 }
    const code = generateCode(state, '<svg/>', 'react')
    expect(code).toContain('size={240}')
    expect(code).toMatch(/"frame": \{\s+"shape": "hexagon",\s+"padding": 0.3\s+\}/)
    expect(code).toMatch(/"relief": \{\s+"bevel": 0.04\s+\}/)
    expect(code).toContain('"outline": 0.02')
    expect(code).toMatch(/"pose": \{\s+"roll": 10\s+\}/)
    const plain = generateCode(defaultState(), '<svg/>', 'element')
    expect(plain).toContain('width:240px;height:240px')
    expect(plain).not.toMatch(/"(outline|padding|relief|pose|color|tiltMax)"/)
  })

  it('restores new fields and treats a missing wire width as automatic', () => {
    const state = restoreState({ framePadding: 9, outline: null, fillHoles: false, color: '#ff0000', lockedColor: 'red' })
    expect(state).toMatchObject({ framePadding: 0.45, outline: null, fillHoles: false, color: '#ff0000', lockedColor: '#3a3a3c' })
    expect(restoreState({ outline: 0.01 }).outline).toBe(0.01)
  })

  // The Plain HTML snippet loads a published release, which may not infer this from the colour.
  it.each(['enamel', 'matte-enamel', 'candy', 'glitter'] as const)('turns SVG colours off in copied code for a coloured %s backplate', preset => {
    const state = { ...defaultState(), frame: 'circle' as const, ...choosePreset('base', preset) }
    const copiedBase = (next: typeof state) => {
      const code = generateCode(next, '<svg/>', 'html')
      const body = code.slice(code.indexOf('const options'), code.indexOf('document.querySelector'))
      return new Function(`${body}; return options.base`)()
    }
    expect(copiedBase({ ...state, baseColor: '#cc0000' })).toEqual({ preset, color: '#cc0000', useSvgColor: false })
    expect(copiedBase(state)).toBe(preset)
  })

  it('keeps an explicit SVG colour choice alongside a colour', () => {
    const state = { ...defaultState(), metal: 'enamel' as const, metalColor: '#cc0000', metalUseSvgColor: true }
    expect(currentOptions(state).metal).toEqual({ preset: 'enamel', color: '#cc0000', useSvgColor: true })
  })

  it('embeds artwork safely in generated code', () => {
    const hostile = '<svg><text>`${alert(1)}` \\ </script><script>x</script></text></svg>'
    const code = generateCode(defaultState(), hostile, 'html')
    const script = code.slice(code.indexOf('<script type="module">') + 22, code.lastIndexOf('</script>'))
    expect(script).not.toMatch(/<\/script/i)
    const body = script.slice(script.indexOf('const options'), script.indexOf('document.querySelector'))
    expect(new Function(`${body}; return svg`)()).toBe(hostile.replace(/<\/script/gi, '</script'))
  })
})
