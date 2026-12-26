# Development and verification

Use Node.js 22+ and the pnpm version pinned in `package.json`. From the repository:

```sh
pnpm install --frozen-lockfile
pnpm verify
pnpm verify:browser
pnpm test:tarball
# Or run all three:
pnpm verify:all
```

These are verification commands, not release commands. `verify` includes docs
links and checked API examples, TypeScript, unit tests, build/export/SSR checks,
real Chrome CLI tests and React Doctor. Doctor invokes the current scanner and
requires network access; its report is saved under
`node_modules/.cache/react-doctor/report.json`.
Saved measurement snapshots under `artifacts/` are excluded from live-project
completeness checks; their file integrity is checked by `perf:baseline verify`.

`verify:browser` builds first, then runs source browser integrations, source Studio,
built Studio and adversarial regressions sequentially. `verify:all` runs the same
`test:integrations` sequence using the fresh build from `verify`. `test:tarball`
packs the existing build and installs an actual npm tarball in a temporary project, checks public
imports/types, and exercises Chrome export, bundled Studio and CDN-style embeds.
It saves the distributable under `artifacts/release/`. Run `pnpm build` or
`pnpm test:package` before running `test:tarball` on its own; `verify:all` already
builds before reaching that step.

## Focused checks

| Command | Evidence |
| --- | --- |
| `pnpm test` | Deterministic distance-field, bake, mesh and option tests |
| `pnpm typecheck` | Source and binding TypeScript contracts |
| `pnpm test:docs` | Local docs links, packaged guide inclusion and typed public examples; build first |
| `pnpm test:package` | Build, browser entry ESM/CJS imports and React/Vue SSR |
| `pnpm test:browser` | Chrome interaction, bindings, environment and fallback |
| `pnpm test:studio` | Editor import, recipes, draft, code and export flows |
| `pnpm test:studio:built` | Same editor flows against built assets; build first |
| `pnpm test:bugbash` | Loading failures, races, destruction and capability regressions |
| `pnpm test:cli` | CLI/Node export and local server boundaries |
| `pnpm test:quality artifacts/reference` | Save a pre-change image reference |
| `pnpm test:quality artifacts/current artifacts/reference` | Compare current images with that reference |
| `pnpm perf:profile artifacts/profile` | Raw timings and phase CPU/worker/GPU diagnostics |
| `pnpm perf:bake artifacts/bake-profile --baseline artifacts/baseline` | Paired CPU bake timings and complete output byte hashes |
| `pnpm perf:baseline create artifacts/baselines/name` | New read-only source snapshot with file hashes; build the worker first |
| `pnpm perf:baseline verify artifacts/baselines/name` | Verify every recorded file and the full source hash |
| `pnpm benchmark` | Gallery workload timings, triangles, context and idle checks |

Use installed **Google Chrome**. Run browser workloads sequentially and wait for
builds to finish first: regenerating the worker during a served test triggers a
reload. Do not run measurements alongside GPU-intensive work. The scripts stop
their own servers; do not stop servers owned by another checkout.

`pnpm dev --host 0.0.0.0` starts the source playground. For a cross-machine handoff,
use this machine's Tailscale MagicDNS hostname and verify its assets load before
sharing the URL. Allow that hostname in Vite's host checks when needed.

## Rendering changes

Preserve a complete source snapshot before editing, then use the paired workflow
in [performance.md](performance.md) and the pixel checks in
[render-quality.md](render-quality.md). Those documents include dated historical
measurements; they are not current promises about this revision or other hardware.

The installed-tarball check also typechecks the maintained examples against
published declarations under NodeNext and Bundler resolution, without source aliases.

Tests establish their named workload only. In particular, software WebGL CLI
tests do not measure hardware rendering speed; a headless canvas capture does
not establish physical display presentation; a local desktop run does not
qualify mobile GPUs. Report source revisions, Chrome/GPU identity, samples and
exceptions alongside performance results.

## Distribution

`pnpm build` generates browser ESM/CJS packages and declarations, the embedded
worker, the CLI browser bundle and `dist/studio/`. `package.json` owns the package
allowlist. Browser components have optional React and Vue peer dependencies;
the Node CLI additionally uses `playwright-core` and an installed Chrome.

The [agent guide](../AGENTS.md) maps changes to owning modules and checks.
[Release instructions](releasing.md) describe publication separately; publication,
tags and hosted deployments require an explicit release request.
