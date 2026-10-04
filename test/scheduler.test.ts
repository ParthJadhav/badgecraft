import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules() })

function raf() {
  const callbacks: FrameRequestCallback[] = []
  vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => callbacks.push(callback)))
  return (now: number) => callbacks.shift()!(now)
}

it('does not tick a task another callback unscheduled', async () => {
  const tick = raf()
  const { schedule, unschedule } = await import('../src/scheduler')
  const second = { frame: vi.fn(() => false) }
  schedule({ frame: () => { unschedule(second); return false } })
  schedule(second)
  tick(100)
  expect(second.frame).not.toHaveBeenCalled()
})

it('preserves requests made from inside a one-shot callback', async () => {
  const tick = raf()
  const { schedule } = await import('../src/scheduler')
  const task = { frame: vi.fn(() => { if (task.frame.mock.calls.length === 1) schedule(task); return false }) }
  schedule(task)
  tick(100)
  tick(116)
  expect(task.frame).toHaveBeenCalledTimes(2)
})

it('isolates exceptions so other tasks finish their frame', async () => {
  const tick = raf()
  const { schedule } = await import('../src/scheduler')
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const second = { frame: vi.fn(() => false) }
  schedule({ frame: () => { throw new Error('bad callback') } })
  schedule(second)
  tick(100)
  expect(second.frame).toHaveBeenCalledOnce()
  expect(error).toHaveBeenCalledOnce()
  error.mockRestore()
})
