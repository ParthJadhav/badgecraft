# Changelog

## 0.4.0

- Add the `glass` material and adjustable `transmission`. Light is traced through both faces, tinted by thickness and refracted at the bevels, and the artwork shows in reverse when the badge turns over. Studio's **Solid glass** look turns any artwork into one thick piece in its own colours, and gives single-ink icons a tint or a tinted plate. Adjust tint, frosting and transmission per slot and preview transparency on a grid before exporting PNG or WebP.
- Add the `pillow` relief profile, which inflates fills and strokes without creases along their middle.
- Fix ragged grooves around artwork on a frame when `fillHoles` is `false`. Each shape's rounded coverage was added up, which left hairline gaps in the plate. The same fix slightly smooths wires that cross other shapes in metal badges.
- Keep the SVG's stroke colours on raised strokes when `metal` sets `useSvgColor`.
- Fix dimples where strokes cross raised SVG fills. Preserve narrow gaps and keep short strokes raised when width samples are scarce. See the [rendering comparison](docs/render-quality.md).
- Render more SVG logos the way browsers do: `<symbol>` presentation, `<use>` before its definition, percentages in wide view boxes, `:root` custom properties and physical units such as `mm`. The artwork's stylesheet no longer restyles the frame.
- Add `badge.renderFrame(pose, signal)` to draw exact poses synchronously for animations and exports.
- Let touch gestures that start on a badge scroll the page unless the badge can be dragged.
- Type exact values beside Studio sliders, and tell an explicit 1.2% wire width from Auto.

## 0.3.2

- Skip empty sites when calculating distances to badge edges and artwork colors. All 18 measured bake outputs and 108 Chrome captures match the previous source byte for byte. See [performance measurements](docs/performance.md).
- Keep a moved `<badge-craft>` canvas while applying edits made during a same-turn disconnect. Follow SVG edits inside templates and clear stale artwork when a template is emptied.
- Decode percent-escaped Base64 SVG data URLs and accept mixed-case encoding labels.
- Restore phase timings in `perf:bake --phases` and share framework bindings, GPU resource caches and CLI export limits.

## 0.3.1

- Add hashed, read-only source snapshots with `perf:baseline create` and `verify`. Guard A/B runs against source or fixture drift and report overwrites, expand pure-bake comparisons to three artwork fixtures, and split GPU relief diagnostics into back, front and wall passes.
- Reduce nearest-point distance-transform and blur copying work for larger bakes, and skip distance/blur calculations for exactly empty enamel insets. Preserve complete output bytes across three measured fixture families.
- Reduce relief-bake allocations by reusing blur scratch buffers and select ridge medians without sorting the whole sample list. Reuse material uniform packing buffers during redraws, and scope GPU map caches to their owning renderer.
- Skip frame tasks removed by an earlier callback in the same animation batch. Repair the performance fixture import and add paired pure-bake timing with byte-equivalence checks.
- Wait for a positive-size fallback draw before initial readiness, redraw current fallback settings for snapshots, and reject `toBlob()` encoding failures through its promise. Reject pending custom-element readiness on disconnect and avoid an unused PNG encode during Node export.
- Add `verify:browser` and `verify:all` for sequential Chrome and installed-package validation. Check all export targets, declaration branches and React client boundaries, and require docs checks in package CI.

- Add a distributed agent guide, a source ownership map, lifecycle and API contracts, typed integration examples, and a development verification guide. Check local documentation links, package inclusion and public TypeScript examples during verification.
- Clarify that `ready` waits for the first render, updates replace nested option objects, and snapshots do not wait for later asynchronous bakes or environment loads. Separate map quality from image encoding and exported dimensions.
- Replace outdated headline speed claims with reproducible measurement guidance and identify earlier performance and quality reports as historical evidence. Correct Studio export sizes and version-independent release artifact instructions.

## 0.3.0

- Rename the package from `metallic-badge` to `badgecraft`, since finishes now go well beyond metal. Install `badgecraft`, import `Badgecraft` (formerly `MetallicBadge`) from `badgecraft`, `badgecraft/react`, or `badgecraft/vue`, and use `<badge-craft>` in HTML (`defineBadgecraft` registers it under another tag). The CLI is `npx badgecraft`, its default output is `<input>.badge.png`, and it reads `BADGECRAFT_CHROME_PATH` (`METALLIC_BADGE_CHROME_PATH` still works). Saved Studio drafts carry over.
- Redesign the website. The landing page leads with a live badge you can drag and restyle, explains the three-step flow, and mounts gallery badges only as they scroll into view.
- Rebuild the Studio in React around three steps: artwork, finish, fine-tune. Samples are visual tiles, materials and frames are swatches, and advanced controls use plain-language labels in collapsed groups.
- Add undo and redo (including for Reset), drop-anywhere SVG import, a code dialog with per-framework install steps, and a split PNG export button.
- Keep the preview responsive by debouncing only the settings that trigger a bake; material and lighting changes apply instantly.
- Add Studio controls for artwork inset and inner ring (under the frame picker), wire width, bevel, edge rounding, enamel fill and dome spread, smoothing, hole filling, tilt range, roll, icon colour, and locked colour. Export PNGs at 128 and 256 px too.
- Preview relief changes live while dragging, with a fast low-resolution bake that sharpens when the slider rests.
- Use Apple, Atlassian, Google, and Meta logo marks as the site's examples, and show framework icons on code tabs. The previous sample artwork now lives in development-only fixtures and is no longer published.
- Migrate existing Studio drafts automatically.

## 0.2.0

- Launch the bundled web Studio with `npx metallic-badge studio`, with no checkout or build tools.
- Upload SVG artwork, adjust materials, lighting, relief, frames, and pose, then export PNGs or copy integration code.
- Add `--port` and optional `--open` in Google Chrome; the server binds only to this computer.
- Offer a plain HTML/CDN embed alongside React, Vue, Web Component, and vanilla JavaScript snippets.
- Publish the web Studio to GitHub Pages while keeping the source repository private.
- Test the built editor, local server, and framework-free browser modules from the installed npm tarball.

## 0.1.0

- Render SVG artwork as physically based metallic and enamel badges with 23 material presets.
- Use React, Vue, Web Components, or vanilla JavaScript with ESM, CommonJS, and TypeScript declarations.
- Convert local or piped SVG files to PNG, WebP, or JPEG with the `metallic-badge` CLI.
- Render images programmatically with `renderBadge` from `metallic-badge/node`.
- Customize materials, frames, environments, pose, relief quality, and export background.
- Try the local Studio for importing SVG, editing materials, copying integration snippets, and exporting images.
