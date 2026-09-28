import { bake, type BakeInput, type BakeOutput } from './bake'
import workerCode from './worker-code.generated'

interface Job {
  input: BakeInput
  resolve: (out: BakeOutput) => void
  reject: (err: Error) => void
}

interface PoolWorker {
  worker: Worker
  jobs: Map<number, Job>
}

const MAX_WORKERS = 3
let workers: PoolWorker[] = []
let workerUrl: string | null = null
let workersUnavailable = false
let nextId = 1

function runOnMainThread(job: Job): void {
  try {
    job.resolve(bake(job.input))
  } catch (error) {
    job.reject(error instanceof Error ? error : new Error(String(error)))
  }
}

function disablePool(): void {
  workersUnavailable = true
  const orphaned = workers.flatMap((w) => [...w.jobs.values()])
  for (const w of workers) w.worker.terminate()
  workers = []
  if (workerUrl) URL.revokeObjectURL(workerUrl)
  workerUrl = null
  orphaned.forEach(runOnMainThread)
}

function spawn(): PoolWorker | null {
  try {
    // One shared URL lives with the module's bounded worker pool; disablePool revokes it.
    // react-doctor-disable-next-line react-doctor/no-create-object-url-without-revoke
    if (!workerUrl) workerUrl = URL.createObjectURL(new Blob([workerCode], { type: 'text/javascript' }))
    const entry: PoolWorker = { worker: new Worker(workerUrl), jobs: new Map() }
    entry.worker.onmessage = (event: MessageEvent<{ id: number; out?: BakeOutput; error?: string }>) => {
      const { id, out, error } = event.data
      const job = entry.jobs.get(id)
      if (!job) return
      entry.jobs.delete(id)
      if (out) job.resolve(out)
      else job.reject(new Error(error ?? 'bake failed'))
    }
    // A worker that cannot boot (e.g. blocked by a Content-Security-Policy) disables the pool.
    entry.worker.onerror = (event) => {
      event.preventDefault()
      disablePool()
    }
    return entry
  } catch {
    disablePool()
    return null
  }
}

function pickWorker(): PoolWorker | null {
  if (workersUnavailable || typeof Worker === 'undefined' || typeof Blob === 'undefined') return null
  const limit = Math.min(MAX_WORKERS, Math.max(1, (navigator.hardwareConcurrency || 2) - 1))
  const idle = workers.find((w) => w.jobs.size === 0)
  if (idle) return idle
  if (workers.length < limit) {
    const fresh = spawn()
    if (fresh) {
      workers.push(fresh)
      return fresh
    }
  }
  return workers.reduce<PoolWorker | null>((a, w) => (!a || w.jobs.size < a.jobs.size ? w : a), null)
}

/** Bake relief maps off the main thread (falls back to the main thread if workers are unavailable). */
export function bakeAsync(input: BakeInput): Promise<BakeOutput> {
  return new Promise<BakeOutput>((resolve, reject) => {
    const job: Job = { input, resolve, reject }
    const entry = pickWorker()
    if (!entry) {
      // Yield first so callers never block synchronously.
      setTimeout(() => runOnMainThread(job), 0)
      return
    }
    const id = nextId++
    entry.jobs.set(id, job)
    // Transfer copies so the main-thread fallback still has intact inputs.
    const copy: BakeInput = {
      ...input,
      roles: input.roles.slice(),
      slotsA: input.slotsA.slice(),
      slotsB: input.slotsB.slice(),
      albedo: input.albedo.slice(),
    }
    try {
      entry.worker.postMessage({ id, input: copy }, [
        copy.roles.buffer,
        copy.slotsA.buffer,
        copy.slotsB.buffer,
        copy.albedo.buffer,
      ] as Transferable[])
    } catch {
      // Synchronous transfer/worker failures must use the same fallback as
      // asynchronous boot errors, without retaining orphaned jobs.
      disablePool()
    }
  })
}
