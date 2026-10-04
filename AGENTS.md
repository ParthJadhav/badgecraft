# Badgecraft agent guide

Badgecraft turns static SVG artwork into interactive WebGL2 badges and image
exports. Read [README.md](README.md) for integration and
[docs/api.md](docs/api.md) for lifecycle and input contracts before changing APIs.

## Source authority

`package.json` owns entry points, scripts, engine requirements and package files.
`src/types.ts` owns browser option types; `src/options.ts` owns normalized defaults
and bake/render invalidation keys. `cli/render.d.ts` owns the Node API. Documentation
describes those contracts; dated performance reports are historical evidence.

| Area | Files | Relevant checks |
| --- | --- | --- |
| Public options, lifecycle, motion | `src/types.ts`, `src/options.ts`, `src/badge.ts`, `src/option-keys.ts` | `test`, `typecheck`, `test:bugbash` |
| React, Vue, custom element | `src/react/`, `src/vue/`, `src/element/` | `test:package`, `test:browser`, `test:bugbash` |
| SVG preparation and rasterization | `src/svg/` | `test`, `test:browser`, `test:bugbash`, `test:quality` |
| Distance fields and worker pool | `src/bake/`, `scripts/build-worker.mjs` | `test`, `test:bugbash`, `perf:profile` |
| Cache and scheduling | `src/pipeline.ts`, `src/scheduler.ts` | `test`, `test:bugbash`, `benchmark` |
| Mesh, shaders, environments | `src/render/`, `src/environment.ts`, `src/materials.ts` | `test`, `test:browser`, `test:quality`, `perf:profile` |
| CLI and Node export | `cli/` | `test:cli`, `test:tarball` |
| Landing page and Studio | `playground/site/`, `playground/public/` | `test:studio`, `test:studio:built`, `doctor` |
| Docs and package contracts | `README.md`, `docs/`, `AGENTS.md` | `test:docs`, `test:package`, `test:tarball` |

## Working rules

- Work in the assigned checkout. Preserve unrelated changes. Do not publish,
  tag, push or open a PR unless requested.
- Use the pnpm version pinned in `package.json`; install with
  `pnpm install --frozen-lockfile`. Node.js 22+ is required for local tooling.
- Do not hand-edit `src/bake/worker-code.generated.ts`, `dist/`, or lockfiles.
  Regenerate the worker with `pnpm build:worker`; regenerate builds with `pnpm build`.
- Import public APIs through documented package entries. Internal renderer fields
  used by measurement scripts are not consumer APIs.
- Keep framework bindings aligned with `BadgeOptions` and test option removal,
  reconnects, asynchronous failures, teardown, fallback and reduced motion.
- Run build commands before browser suites, then run those suites sequentially.
  Regenerating the worker while Vite serves a test can reload the page.
- Preserve explicit quality references. Do not update reference pixels or mesh
  hashes merely to make an optimization pass. Record intentional appearance changes.
- Before another optimization pass, build the worker and create a fresh snapshot
  with `pnpm perf:baseline create artifacts/baselines/<name>`. Verify its manifest
  before comparisons. Never overwrite a source reference or measurement report.
- Pair performance measurements on the same Chrome/GPU and fixture; report source
  identity and raw samples. A unit-test pass or a single timing is not a speed claim.

## Verification

`pnpm verify` checks docs, types, unit tests, build/package/SSR, real Chrome CLI
exports and React Doctor. Doctor requires network access. `pnpm verify:browser`
builds and checks browser integrations, source and built Studio, and the adversarial
bugbash. `pnpm verify:all` runs both plus clean installed-tarball checks. Installed
Google Chrome is required for browser and export checks.

For rendering changes, also capture a reference before editing and compare after
the change with `test:quality`; use paired `perf:profile` runs for speed claims.
See [docs/development.md](docs/development.md) and
[docs/performance.md](docs/performance.md) for commands and evidence limits.

Report the exact checks run, artifact paths and any remaining device/browser
coverage. Local Chrome checks do not establish mobile GPU or physical display behavior.
