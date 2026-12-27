import { Children, isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { CodeDialog } from '../playground/site/studio/CodeDialog'
import { defaultState, generateCode } from '../playground/site/studio/model'

vi.mock('../src/bake/client', () => ({ bakeAsync: vi.fn() }))

// Keep state across renders without a DOM. The browser suite covers effects and timers.
const state: unknown[] = []
let cursor = 0
vi.mock('react', async importOriginal => ({
  ...await importOriginal<typeof import('react')>(),
  useState(initial: unknown) {
    const index = cursor++
    if (index >= state.length) state.push(initial)
    return [state[index], (value: unknown) => { state[index] = value }]
  },
  useRef: (current: unknown) => ({ current }),
  useMemo: (compute: () => unknown) => compute(),
  useEffect: () => {},
}))

function buttons(node: ReactNode): Record<string, { click: () => Promise<void>; html: string }> {
  const result: ReturnType<typeof buttons> = {}
  Children.forEach(node, child => {
    if (!isValidElement<{ children?: ReactNode; id?: string; onClick: () => Promise<void> }>(child)) return
    if (child.type === 'button') {
      const html = renderToStaticMarkup(child)
      if (child.props.id || html.includes('Copy code')) {
        result[child.props.id ?? 'copy'] = { click: child.props.onClick, html }
      }
    } else Object.assign(result, buttons(child.props.children))
  })
  return result
}

it('confirms only the displayed snippet when switching from React to Vue', async ({ onTestFinished }) => {
  const writeText = vi.fn(async (_text: string) => {})
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  onTestFinished(() => { vi.unstubAllGlobals() })
  const props = { open: true, state: defaultState(), source: '<svg/>', onClose: vi.fn(), notify: vi.fn() }
  const render = () => {
    cursor = 0
    return buttons(CodeDialog(props))
  }

  await render().copy.click()
  expect(render().copy.html).toContain('<span>Copied</span>')
  expect(writeText).toHaveBeenNthCalledWith(1, generateCode(props.state, props.source, 'react'))

  await render()['tab-vue'].click()
  expect(render().copy.html).toContain('<span>Copy code</span>')
  await render().copy.click()
  expect(render().copy.html).toContain('<span>Copied</span>')
  expect(writeText).toHaveBeenNthCalledWith(2, generateCode(props.state, props.source, 'vue'))
})
