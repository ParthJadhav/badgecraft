# API and lifecycle contracts

The [usage guide](usage.md#options) lists options, presets and integration examples.
The [checked TypeScript examples](examples.tsx) exercise every runtime entry point.

## Entry points

| Import | Runtime exports | When to use it |
| --- | --- | --- |
| `badgecraft` | `Badgecraft`, `createBadge`, `isSupported`, `materials`, `resolveMaterial`, `environments`, `framePaths`, `defaults` | Browser JavaScript |
| `badgecraft/react` | `Badgecraft` (also default) | React component and `BadgecraftRef` |
| `badgecraft/vue` | `Badgecraft` (also default), `BadgecraftPlugin` | Vue component or global registration |
| `badgecraft/element` | `defineBadgecraft` | Registers `<badge-craft>` on import; alternative tag registration |
| `badgecraft/node` | `renderBadge` | Node image export with installed Google Chrome |

Browser entries support ESM, CommonJS and TypeScript declarations. Node export is
ESM; CommonJS callers can use `await import('badgecraft/node')`. Importing browser
entries is SSR-safe; constructing a badge requires a DOM host in a browser. React and
Vue render a sized placeholder during SSR and create the badge after mounting.
`isSupported()` returns false outside the browser; it probes WebGL2, not worker
availability or whether particular SVG artwork will load.

## Construction, updates and readiness

```ts
import { createBadge } from 'badgecraft'

export async function mountAward(host: HTMLElement, svg: string) {
  host.style.width = '240px'
  host.style.height = '240px'
  host.setAttribute('aria-label', 'Achievement award')
  const badge = createBadge(host, { svg, metal: 'gold', interaction: 'none' })
  try {
    await badge.ready
    const image = await badge.toBlob()
    if (!image) throw new Error('The browser could not encode this image')
    return image
  } finally {
    badge.destroy()
  }
}
```

`ready` resolves once the first image has been baked and drawn, including the
flat-artwork fallback. A host hidden with `display: none` may need to become
visible and obtain a nonzero layout size before readiness can complete. It is a
first-render promise, not a promise for every subsequent update or physical
display presentation. `onReady` fires once per underlying badge instance.
`onError` reports asynchronous loading, baking or environment failures. Initial
failures reject `ready`; failures after readiness still report through `onError`.
Without `onError`, failures are logged with `console.error`.

`update(partial)` merges **top-level** options. Nested objects replace the previous
object; `update({ relief: { depth: 0.06 } })` resets other relief overrides to their
defaults. `setOptions(all)` replaces all options and therefore resets omitted
options to defaults. Both methods return immediately. Material and pose changes
can reuse baked maps. Changing only `relief.depth` also reuses the maps when
`relief.profile` stays `'pillow'`. Other profiles use depth to shape the maps
and require a new bake, as do changes to artwork or frame.
Changing an environment may also load and filter a new environment.

After `await badge.ready`, call `badge.renderFrame({ pitch: 0, yaw: 45, roll: 0 }, signal)`
on a Badgecraft instance to draw a pose synchronously. Angles are absolute degrees
with the same defaults and limits as `pose`. Spin, pointer motion and glint do
not affect the sample. Locked artwork stays face-on. The call leaves animation
and options intact. Copy the returned canvas immediately with `drawImage`,
since subsequent frames reuse it. No image encoding is involved.

The optional AbortSignal is checked before drawing. An unready, destroyed,
zero-size, fallback or context-lost badge throws `InvalidStateError`. Use a
dedicated badge with fixed artwork and lighting for multi-frame exports.

`toDataURL(type?, quality?)` and `toBlob(type?, quality?)` snapshot the current
canvas. Wait for initial `ready` before exporting. An update that requires
asynchronous work can leave the previous image visible until the work finishes;
the initial `ready` promise does not wait for that update or a pending environment
load. `toBlob` can reject if canvas encoding throws; it can resolve to null if the
browser cannot encode the image. Exported dimensions
are canvas backing dimensions, not CSS dimensions. The `quality` method argument
controls browser image encoding; the `quality` **option** controls relief maps.

`destroy()` is idempotent, removes the owned canvas, disconnects observers and
listeners, and releases per-instance references to shared resources. Destruction
before readiness rejects `ready` with `AbortError`. Pending stale work cannot
invoke instance callbacks after destruction. Shared caches can retain resources
briefly for reuse; destruction does not promise to terminate the page's worker pool.

## Framework handles and accessibility

React refs expose `spin`, `glint`, `toDataURL`, `toBlob` and an `instance` getter.
Vue refs expose those methods and `instance()` to obtain the core instance.
Before mounting, snapshots return an empty string or a promise resolving to null.
React and Vue own destruction on unmount.

Custom elements expose the snapshot and motion methods plus `ready`. Set
`element.options = { ... }` for options that override attributes; this replaces
the previous JavaScript overrides. Attributes use kebab-case; object values use
JSON. A missing `src` uses an inline SVG or template. `ready` is a first-readiness
promise, so listen for `ready`/`error` events when observing recreated instances.
`error` events carry the Error in `event.detail`. The element also logs the error
with `console.error` unless a listener calls `event.preventDefault()` or
`element.options.onError` is set. The Vue component logs errors only when it has
no `error` listener.

Use `alt` on framework components and custom elements, or `aria-label` on a
vanilla host. Motion methods respect locked badges and reduced-motion settings;
idle animation is disabled under reduced motion, and hover tilt is reduced.

## Source, capability and quality boundaries

The browser SVG input accepts markup, a URL, a data URL or an SVG element.
A literal `#` in a data URL starts its fragment, which is ignored, so write hashes
in the artwork as `%23`. Fetches obey the site's origin/CORS policy. SVGs are
static images: scripts, event handlers, embedded HTML, animations and external SVG
references are stripped.
Use self-contained images and paths for consistent fonts and asset rendering.
After changing an SVG element in place, pass serialized markup or a new element
as the updated source. Custom elements observe inline artwork changes, including SVG
edits inside a child template. Moving the element within the same JavaScript turn
retains its canvas and reapplies the current attributes and options.

WebGL2 supplies the 3D effect. Without it, the browser component draws the original
flat artwork. Worker restrictions (including a CSP that blocks blob workers)
fall back to main-thread baking, which can make startup less responsive. Missing
Canvas2D support causes construction to fail. Worker support and SVG preparation
do not bypass browser resource restrictions.

`quality: 'auto'` chooses 256–1024-pixel relief maps from the actual canvas size.
Numeric quality is rounded and clamped to 64–2048 pixels; nonfinite values use
automatic quality. The display canvas longest dimension is capped at 2048 pixels.
Higher relief quality increases bake time and memory; it does not increase PNG
dimensions. Static settled badges stop drawing, while off-screen badges pause
continuous animation.

The Node renderer requires SVG **markup**, permits five built-in environments,
blocks external resources, and fails when WebGL2 is unavailable. It does not
export the flat fallback as a successful 3D render. Each call creates and closes
an isolated Chrome process; keep batch concurrency bounded. See the
[CLI and Node guide](cli.md) for size, timeout, encoding and input limits.
