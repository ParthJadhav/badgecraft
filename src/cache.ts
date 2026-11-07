/** Recently used results by key. A rejected result is forgotten so the next request retries. */
export class PromiseLru<T> {
  private readonly entries = new Map<string, Promise<T>>()
  private readonly bytes = new Map<string, number>()

  constructor(private readonly limits: { entries: number; bytes?: number; sizeOf?: (value: T) => number }) {}

  get(key: string, produce: () => Promise<T>): Promise<T> {
    const cached = this.entries.get(key)
    if (cached) {
      this.entries.delete(key)
      this.entries.set(key, cached)
      return cached
    }
    const job = produce()
    job.then(
      (value) => {
        if (this.entries.get(key) !== job || !this.limits.sizeOf) return
        this.bytes.set(key, this.limits.sizeOf(value))
        this.trim()
      },
      () => {
        if (this.entries.get(key) === job) this.entries.delete(key)
      },
    )
    this.entries.set(key, job)
    this.trim()
    return job
  }

  /** Evict oldest first, but always keep the newest entry. */
  private trim(): void {
    let total = 0
    for (const size of this.bytes.values()) total += size
    const maxBytes = this.limits.bytes ?? Infinity
    while (this.entries.size > 1 && (this.entries.size > this.limits.entries || total > maxBytes)) {
      const oldest = this.entries.keys().next().value!
      total -= this.bytes.get(oldest) ?? 0
      this.entries.delete(oldest)
      this.bytes.delete(oldest)
    }
  }
}

interface SharedEntry<T> {
  refs: number
  promise: Promise<T>
  value?: T
  disposeTimer?: ReturnType<typeof setTimeout>
}

/** A reference to a shared value; hand it back with `SharedCache.release`. */
export interface Lease<T> {
  readonly key: string
  readonly value: T
  readonly entry: SharedEntry<T>
}

/**
 * Values shared by every holder of the same key. The last release disposes the
 * value after `keepAliveMs`, so quick remounts and preset switches reuse it.
 */
export class SharedCache<T> {
  private readonly entries = new Map<string, SharedEntry<T>>()

  constructor(
    private readonly keepAliveMs: number,
    private readonly dispose: (value: T) => void,
  ) {}

  async acquire(key: string, create: () => Promise<T>): Promise<Lease<T>> {
    let entry = this.entries.get(key)
    if (!entry) {
      const created: SharedEntry<T> = { refs: 0, promise: create() }
      created.promise.then(
        (value) => (created.value = value),
        () => this.entries.get(key) === created && this.entries.delete(key),
      )
      this.entries.set(key, created)
      entry = created
    }
    entry.refs++
    clearTimeout(entry.disposeTimer)
    entry.disposeTimer = undefined
    try {
      return { key, value: await entry.promise, entry }
    } catch (error) {
      entry.refs--
      throw error
    }
  }

  release(lease: Lease<T>): void {
    const { key, entry } = lease
    entry.refs--
    if (entry.refs > 0) return
    entry.disposeTimer = setTimeout(() => {
      if (entry.refs > 0) return
      if (this.entries.get(key) === entry) this.entries.delete(key)
      if (entry.value !== undefined) this.dispose(entry.value)
    }, this.keepAliveMs)
  }

  /**
   * Forget every entry, so the next acquire creates a fresh value. Leases
   * already handed out can still be released; `dispose` decides whether their
   * values are still worth freeing.
   */
  clear(): void {
    this.entries.clear()
  }
}
