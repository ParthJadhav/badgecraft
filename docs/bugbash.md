# Bugbash — 29 September 2026

The existing API is sufficient for the failures found in this pass. Fixes retain the vanilla, React, Vue and custom-element entry points. Public types now include URL strings for environments and `glint()` on the shared handle, matching supported runtime behavior.

## Fixed findings

| Area | Failure | Fix |
| --- | --- | --- |
| SVG safety | An SVG image's `onerror` executed in the application's page during classification. | Remove scripts, event attributes, embedded HTML, animation elements and external references before live DOM insertion. Apply the same parsing to fallback artwork. |
| HDR decoding | Truncated RLE data could loop forever; invalid runs and dimensions were trusted; CRLF headers failed. | Validate headers, dimensions, scanline widths, run lengths and remaining bytes. Accept CRLF. Bound decoding to 16,777,216 pixels and reject textures exceeding the GPU limit. |
| Context restoration | A pending environment download uploaded into a texture allocated before context loss. | Decode before allocation and discard work from an obsolete context generation. |
| Destruction | `ready` remained pending after destruction; late network failures could call callbacks on a destroyed badge. | Reject pending readiness with `AbortError`, invalidate request tokens, and suppress late callbacks. |
| Fallback rendering | Namespace-free SVG failed; `currentColor` was ignored; rectangular artwork stretched; old image decodes could overwrite new artwork. | Normalize SVG, preserve intrinsic aspect ratio, apply colour and padding, and commit only the latest decoded image. |
| Initial layout | One-pixel canvases never became ready. Detached unsized hosts could remain blank after attachment. | Accept positive canvas dimensions and apply size defaults after attachment, outside ResizeObserver delivery. |
| Motion | NaN/infinite spin values poisoned springs. Dragging survived interaction changes or lost capture. Glint ignored reduced motion. | Guard invalid spin values, reset motion on interaction/lock changes, handle lost capture, and respect reduced motion. |
| Material presets | An explicitly undefined override erased the preset value before defaults were applied. | Filter undefined overrides before merging with the preset. |
| Numeric inputs | Nonfinite quality, geometry, material and environment values reached allocation or rendering. | Normalize and bound numeric inputs; normalize large environment rotations. |
| SVG colours | A single gradient was classified as monochrome metal. Modern CSS material colours fell back to white. | Treat paint-server fills as enamel in auto mode and convert modern CSS colours through an sRGB canvas. |
| Workers | A synchronous `postMessage` failure rejected the bake and retained an orphaned job. | Disable the failed pool, terminate workers, revoke its URL, and bake pending jobs on the main thread. |
| Source loading | Malformed data URLs could throw synchronously; relative URL cache keys ignored changes to the document base. | Consistent promise rejection and absolute cache keys. |
| Accessibility | React erased a supplied `aria-label`; custom-element `alt` updates left stale labels; vanilla hosts had no default image role. | Preserve explicit React attributes, synchronize generated element labels, and add the vanilla default role. |
| Custom element | Removing the artwork left the previous badge visible. | Destroy and clear the stale canvas when no source remains. |
| Studio | Zero could not override brushed/iridescent presets; pasted artwork left the sample selector stale; download object URLs leaked. | Preserve explicit zero, synchronize the selector, and revoke download URLs. |

## Validation

- `pnpm typecheck` passes.
- `pnpm test`: 43 tests across five files pass (20 added).
- `pnpm test:bugbash`: 25 Chrome regression checks pass, including uncaught-browser-error checks.
- `pnpm test:browser`: the existing gallery, Studio, React StrictMode, Vue, custom element, fallback, interaction, export and shared-context checks pass.
- `pnpm test:package`: build, declaration generation, all four ESM/CJS entry points, and React/Vue SSR placeholders pass.
- `pnpm test:quality artifacts/bugbash/quality`: 108 captures across three sizes and four poses; no blank images, WebGL errors or captured runtime errors. Representative front, tilted and rear renders were visually inspected. This is a capture/smoke check, not a before/after pixel comparison.

The browser tests used installed Google Chrome on this Mac. Safari, Firefox and physical mobile hardware were not exercised. This is a bounded bugbash, not a guarantee that every possible SVG or driver failure is covered. Existing flat-fallback and external-resource limitations still apply.

The new regression entry points are `scripts/bugbash-check.mjs` and `scripts/package-check.mjs`. Unit regressions live in `test/hdr.test.ts`, `test/options.test.ts` and `test/worker.test.ts`. No dependencies were added.
