# Changelog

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
