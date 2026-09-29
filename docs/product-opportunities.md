# Product and developer-experience review

Reviewed 29 September 2026. Focus: the path from seeing a badge to using your own
artwork in an application. Findings come from the source, desktop/mobile Chrome
inspection, the existing rendering reports, and the new Studio workflow checks.

## Main finding

The renderer already offers a distinctive combination: automatic SVG relief,
metal and enamel material slots, framework bindings, and a shared WebGL context.
The largest immediate gap was trying it with real artwork and carrying the result
into a project. Studio had a paste field but no file import, copy action, draft
recovery or reset. Custom SVGs became `<svg …>` in the generated React snippet.
At a 390px viewport, the page overflowed to 544px.

For context, [Paper's Liquid Metal](https://shaders.paper.design/liquid-metal)
offers a custom-image input and a React configuration example. My inference is
that a smooth artwork-to-code workflow is a useful baseline for this kind of
tool. Metallic Badge's relief geometry and separate enamel/metal treatment are
the features to demonstrate prominently. This was a focused product comparison,
not a demand or market-size study.

## Implemented

| Friction | Improvement |
| --- | --- |
| Gallery looked like a single fitness app | Product introduction, install example and a Studio entry on every badge |
| Studio sample selection discarded material/frame settings | Complete starting recipes, including accent, locked state and inner ring |
| Difficult to use personal artwork | File picker, drop zone, paste input and actionable errors |
| Sliders said “preset” while displaying zero | Actual effective values, individual reset and clean preset switching |
| Backplate colour silently overrode every preset | Base colour inherits the selected preset until explicitly changed |
| Refresh lost work | Validated local drafts, with graceful handling of unavailable storage |
| Generated code lost the imported SVG | Complete snippets for all four integrations, embedded artwork and copy action |
| PNG size depended on preview size/display | Exact 512/1024/2048px exports from an independent render of the current recipe |
| Narrow screens overflowed | Responsive stage and inspector, bounded code area, collapsed code on mobile |
| Verification could report stale generated-bundle findings | Fresh Doctor scans and a narrow exclusion for production build output |

The core renderer and public library API are unchanged. New UI code lives in the
playground and adds no library runtime dependencies. Drafts belong to this
browser/origin; there is no cloud sync. PNG exports use the configured pose,
not the transient angle of a drag or spin.

## Next opportunities, in priority order

| Priority | Opportunity | Evidence and payoff | First bounded step |
| --- | --- | --- | --- |
| 1 | Portable recipes and undo | Local drafts now recover work, but designers still cannot hand off an editable recipe or compare experiments. | Versioned JSON import/export and an undo history; include artwork and bound input sizes. Add share links after choosing how large/private artwork should be handled. |
| 2 | Awaitable updates and explicit loading state | `ready` resolves only for the first render. `setOptions()` returns void, and snapshot exports can run while a new bake is pending. Studio uses an independent render to export the intended recipe. | Design an additive completion API for a particular update, including superseded-update semantics and errors; expose it consistently in every wrapper. |
| 3 | Cancel obsolete bake work | `bakeToken` prevents stale commits, but already submitted worker jobs still run. Fast edits can spend CPU on discarded intermediate states. | Measure a rapid-relief-edit workload, then coalesce queued jobs before worker execution. Preserve shared-cache consumers and final visual quality. |
| 4 | More representative integration examples | ESM/CJS and SSR placeholders are covered, but developers benefit from complete application recipes. | A small Next.js App Router example with an accessible loading/error state and a badge collection; verify against a packed package. |
| 5 | Mobile rendering budgets | Existing performance evidence is from an Apple M-series laptop; it does not establish phone GPU or memory behavior. | Profile one interactive badge and a scrollable collection in Chrome on physical Android hardware before choosing geometry, supersampling or cache changes. |
| 6 | Guided SVG diagnostics | The library documents unsupported external resources, but importing artwork does not explain lost fonts or linked images. | Report external-image/font references and offer specific conversion guidance while preserving the raw source. |

A renderer rewrite or additional material presets should follow evidence of a
specific limitation. First validate this workflow with a few people importing
their own logos/icons: observe whether they can make a badge, obtain working
code, and restore it later without help. Time-to-first-personal-badge and
successful integration are better next signals than more controls.

## Verification

- TypeScript and the existing 43 unit tests.
- Existing Chrome browser integration and 25-case bugbash suites.
- `pnpm test:studio`: gallery recipes, effective presets and zero overrides,
  import and recovery, persistence, all four snippet syntaxes, clipboard,
  execution of the generated recipe, PNG dimensions, mobile width and blocked
  storage. Raw screenshots are in `artifacts/studio-check/`.
- Package ESM/CJS imports and React/Vue SSR checks.
- Production playground build and a full React Doctor scan.

Mobile checks use Chrome viewport emulation, not physical phone hardware.
No rendering speedup or visual-quality improvement is claimed for this pass.
