/// <reference lib="webworker" />
import { bake, type BakeInput } from './bake'

const scope = self as unknown as DedicatedWorkerGlobalScope

scope.onmessage = (event: MessageEvent<{ id: number; input: BakeInput }>) => {
  const { id, input } = event.data
  try {
    const out = bake(input)
    scope.postMessage({ id, out }, [out.surface.buffer, out.albedo.buffer, out.weights.buffer])
  } catch (error) {
    scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) })
  }
}
