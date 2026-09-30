import { describe, expect, it } from 'vitest'
import { choosePreset, defaultState, effectiveValue, generateCode, restoreState } from '../playground/site/studio/model'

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
    expect(choosePreset('metal', 'silver')).toEqual({ metal: 'silver', metalRoughness: null, metalBrushed: null, metalIridescence: null })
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

  it('embeds artwork safely in generated code', () => {
    const hostile = '<svg><text>`${alert(1)}` \\ </script><script>x</script></text></svg>'
    const code = generateCode(defaultState(), hostile, 'html')
    const script = code.slice(code.indexOf('<script type="module">') + 22, code.lastIndexOf('</script>'))
    expect(script).not.toMatch(/<\/script/i)
    const body = script.slice(script.indexOf('const options'), script.indexOf('document.querySelector'))
    expect(new Function(`${body}; return svg`)()).toBe(hostile.replace(/<\/script/gi, '</script'))
  })
})
