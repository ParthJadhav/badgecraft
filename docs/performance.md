# Profiling and performance comparisons

## 2026-12-13 — Skip empty distance-transform sites

The distance transform now skips pixels with no candidate edge or color and
leaves empty lines untouched. The first finite site starts the search. Traversal
order and ties between equally distant sites are unchanged.

Six alternating pairs after two warmups on Node 24.22.2 and an Apple M5 Pro
measured 3.5–25.0% lower paired median CPU bake times across the twelve
512px and 1024px cases. Of the 72 individual pairs at those sizes, 60 were
faster. At 256px the paired medians ranged from 5.4% faster to 0.8% slower.
These are synthetic ring, embossed and sparse fixtures with round and chamfer
profiles. All 18 outputs matched byte for byte, as did 108 Chrome RGBA captures.

In Chrome 159.0.8154.58 on ANGLE Metal, the paired median time to first draw
fell 3.5% for one badge, 12.4% for 57 small badges and 6.6% for nine large
badges. It rose 1.5% for nine small badges. Individual runs varied widely.

The baseline was commit `93e2d2a`. Local raw samples and source hashes are in
`artifacts/release-032/cpu/report.json` and `artifacts/release-032/chrome/report.json`.
The reference and comparison images are in the sibling `reference` and
`comparison` directories. The CPU result does not establish a general improvement
in browser startup or frame rate.

## 2026-10-04: second measured improvement pass

This pass compares against the completed first pass, captured before further
edits in `artifacts/improvements-2026-10-04-round2/baseline`. Its manifest pins
all files and source SHA-256
`6d709b75469acbfb939c949aa2dea5d6f507f6dc78441e18384efdd3f5999f48`.

The retained CPU changes transpose large nearest-point distance fields in blocks
for contiguous column reads, reuse distance-transform storage, set seed flags
during the existing scan, bound refinement neighborhoods outside their inner
loops, avoid copying the first box-blur input, and skip distance/blur work for an
exactly empty enamel inset. Transposition starts at 512 pixels after the
256-pixel experiment regressed. An unmeasurable Gaussian-loop rewrite and a
back-face geometry prototype were discarded.

Six alternating uninstrumented pairs, with two warmups, on Node 24.15.0 / Apple
M5 Pro measured these **additional paired median CPU bake reductions**:

| Artwork / size | Round profile | Chamfer profile |
| --- | ---: | ---: |
| Ring / 512px | 6.90% | 6.20% |
| Ring / 1024px | 8.42% | 7.54% |
| Embossed / 256px | 13.90% | 13.97% |
| Embossed / 512px | 13.72% | 15.05% |
| Embossed / 1024px | 14.91% | 14.87% |
| Sparse / 512px | 6.01% | 5.56% |
| Sparse / 1024px | 8.23% | 7.19% |

All 18 fixture/size/profile outputs preserve every surface, albedo, weight and
scalar byte. All 72 final 512/1024-pixel pairs improved, with per-case paired
median reductions of 5.56–15.05%. Ring and sparse 256-pixel results remain
inconclusive across repeated runs: paired medians and across-run timing medians
can disagree. No universal or general small-badge speedup is claimed. Raw
samples and both full source hashes are in
`artifacts/improvements-2026-10-04-round2/bake-profile-retained/report.json`.
An earlier six-round run of the same bake code measured 7.90–18.30% reductions
at 512/1024 pixels, but one sparse 1024-pixel pair was 1.4% slower and sparse
256-pixel chamfer's paired median regressed 1.20%. That run, including a later
discarded shader which the pure-CPU harness never executes, is preserved in
`artifacts/improvements-2026-10-04-round2/bake-profile-final2/report.json`.
The differing magnitudes demonstrate runtime variance rather than a fixed
performance guarantee.

A separate one-round instrumented diagnostic measured the empty-inset phase
at 1024 pixels falling from 20.8–26.0 ms to about 0.03 ms. This identifies saved
work; the six-round uninstrumented table establishes the bake comparison.
Diagnostic evidence is in `artifacts/improvements-2026-10-04-round2/bake-phases-final`.

The exact-zero material-slot shader prototype also passed 216 default/wide-edge
image captures byte-for-byte, but was rejected on timing: gallery synchronized
redraw regressed in all six pairs (paired median +7.53%, range +0.24–32.40%),
and 57-badge redraw regressed in all six (+3.38%, range +2.73–6.45%). Its
exploratory report remains in `artifacts/improvements-2026-10-04-round2/profile-final`;
that directory describes the rejected shader, not the final retained renderer.

The final retained-source Chrome run is in
`artifacts/improvements-2026-10-04-round2/profile-retained/report.json`, at source
SHA-256 `3252adcc24fd938b288a02e8f414aec33668a40ed4edb839b760708d9953259a`.
All six pairs improved single-badge readiness (paired median -2.94%, range
-6.39–-0.33%). The other end-to-end results remain mixed:

| Workload | Paired median readiness change | Paired median synchronized redraw change |
| --- | ---: | ---: |
| One 320px badge | -2.94% | +8.51% |
| Nine 110px badges | -6.43% | -10.12% |
| 57 110px badges | -2.57% | -0.82% |
| Nine 640px badges | -0.23% | +2.38% |

Negative changes mean faster. These six-round Chrome 154.0.8037.97 / ANGLE Metal
results retain all outliers; redraw signs vary within every workload. The pure
CPU gains do not establish a general browser startup, GPU or frame-rate gain.
The production renderer, mesh and shaders are identical to the round-two
reference. Retained default and wide-edge quality reports contain 216 exact
image matches at this final source hash.

## 2026-10-04: bake and allocation improvements

The current change reuses blur scratch images, traverses the vertical box-blur
pass by contiguous rows, selects the exact ridge median without a full sort,
and reuses material-uniform packing buffers. The vertical pass retains each
column's original accumulation order and double precision before Float32 output.

Six alternating baseline/candidate pairs on Node 24.15.0 / Apple M5 Pro, with
two warmups per variant, measured the pure CPU bake of a ring fixture. Input
construction, bundling and output hashing are outside the timed region.

| Relief size / profile | Baseline median | Candidate median | Median paired reduction |
| --- | ---: | ---: | ---: |
| 256px / round | 18.1 ms | 14.2 ms | 22.5% |
| 256px / chamfer | 14.7 ms | 13.5 ms | 9.3% |
| 512px / round | 62.0 ms | 50.2 ms | 19.5% |
| 512px / chamfer | 65.4 ms | 51.9 ms | 20.9% |
| 1024px / round | 288.7 ms | 211.3 ms | 27.1% |
| 1024px / chamfer | 282.2 ms | 215.3 ms | 24.1% |

These are fixture-specific CPU timings, not GPU execution or interactive FPS.
The shorter 256px timings are especially sensitive to runtime scheduling.
Every pair preserves all surface, albedo, weight and scalar output bytes.
Raw samples and bundled-source hashes are recorded in
`artifacts/improvements-2026-10-04/bake-profile-final/report.json`.

Reproduce against a complete source snapshot with:

```sh
pnpm perf:bake artifacts/bake-comparison --baseline artifacts/baseline
```

The current Chrome quality comparison also preserves all 108 captured images
byte-for-byte. Its baseline and candidate reports are in
`artifacts/improvements-2026-10-04/quality-baseline` and
`artifacts/improvements-2026-10-04/quality-candidate`.

The matching six-round Chrome 154.0.8037.97 / ANGLE Metal comparison improved
nine-badge 640px startup in every pair: the paired median reduction is 5.31%,
with individual reductions of 4.41–17.09%. Across-run readiness medians are
902.8 ms before and 812.0 ms after. These summarize different statistics;
the percentage is the median of paired changes, not the ratio of those medians.
The other startup cases have broad variance: paired median changes are +1.45%
for one 320px badge, +2.87% for nine 110px badges and -2.92% for 57 110px badges.

No general redraw or frame-rate improvement is established. Paired synchronized
redraw median changes are +5.03%, -0.46%, +0.31% and +1.95% for the same four
workloads, with noisy outliers. Raw samples, source hashes, startup CPU profiles
and worker/GPU diagnostics are in
`artifacts/improvements-2026-10-04/profile-final/report.json` and its directory.

The measurement sections below record earlier revisions and local hardware runs.
They are historical evidence, not current speed or quality guarantees. Use the
reproduction commands to evaluate the current source; artifact paths refer to
local captures and are not included in the npm package.

Use `pnpm perf:profile artifacts/profile` for a current-source run. The harness
uses installed Google Chrome and saves raw samples, JSON summaries, and Chrome
CPU profiles. Open `.cpuprofile` files in Chrome DevTools' Performance panel.
It is development-only: published library code contains no profiling hooks.

## Measured change: mesh clipping fast paths

The first diagnostic profiles identified main-thread polygon clipping and
allocation/GC as a startup bottleneck: seven gallery mesh builds plus uploads
occupied 65.7 ms, with only 0.7 ms in texture upload calls. Cells wholly outside
the silhouette now skip clipping; strictly positive interior cells emit the
same two triangles directly. Contour cells, zero-distance vertices, and map
borders retain the existing clipping/wall construction path.

A subsequent diagnostic run measured 33.4 ms for those same seven mesh builds
plus uploads (49% less synchronous wall time). These are diagnostic observations,
not six-run component benchmarks. Uninstrumented paired timings confirm the
small-gallery startup benefit in **all six pairs**, ranging from 6.6% to 13.4%.

| Workload | Ready p50 before | Ready p50 after | Synchronized redraw p50 before | After |
| --- | ---: | ---: | ---: | ---: |
| One 320px badge | 122.7 ms | 117.3 ms | 3.28 ms | 3.53 ms |
| Nine 110px badges | 165.4 ms | 148.9 ms | 9.48 ms | 9.68 ms |
| 57 110px badges | 168.7 ms | 163.1 ms | 33.07 ms | 32.72 ms |
| Nine 640px badges | 703.9 ms | 708.4 ms | 13.13 ms | 12.87 ms |

These are nearest-rank p50 values across six runs, on Chrome 154.0.8037.57,
ANGLE Metal, Apple M5 Pro. Redraw figures summarize each run's p50. No redraw
speedup is claimed: only mesh construction changed. The large workload remains
worker-bake dominated and showed no reliable readiness benefit. All outliers
are retained, including candidate startup times of 210.4 ms for 57 badges and
1186.0 ms for the large workload in the first pair. Inspect the raw paired data
rather than assuming that a single summary quantile proves a universal gain.

Evidence is saved locally in `artifacts/profile-ab/report.json`, with CPU
profiles and event/query records in the same directory. Discovery captures are
in `artifacts/profile-discovery` and `artifacts/profile-instrumented`; the former
revealed the emulated-DPR gap and predates the worker execution timer. The full
source reference is `artifacts/profile-baseline/src`.

All **108 raw RGBA captures are byte-for-byte identical** between baseline and
candidate at the verified backing dimensions. Six reference mesh cases also
preserve every vertex/index byte and the face/wall split. All 23 unit tests,
TypeScript checks, package builds, and the standalone Chrome interaction suite
pass. Captures are in `artifacts/mesh-quality-before` and
`artifacts/mesh-quality-after`.

## Repeatable A/B measurement

Save a complete source snapshot **before** editing library code:

```sh
pnpm build:worker
pnpm perf:baseline create artifacts/baseline
pnpm perf:baseline verify artifacts/baseline
# Make the optimization, then:
pnpm perf:profile artifacts/comparison --baseline artifacts/baseline
pnpm perf:bake artifacts/bake-comparison --baseline artifacts/baseline
BADGE_BASELINE_DIR=artifacts/baseline pnpm test:quality artifacts/reference
pnpm test:quality artifacts/current artifacts/reference
```

The snapshot includes the generated worker bundle, browser and Node sources,
fixtures, harness scripts, configuration and documentation. A manifest records
the Git revision, dirty state, runtime, machine and SHA-256 of every captured file.
Files are read-only; `verify` detects replaced, missing or added files. Creation
refuses existing directories and fails if the source changes during copying.
The snapshot is source evidence, not a separately installed package.

The measurement scripts verify manifested snapshots before and after each run,
record fixture identity, and reject source or fixture drift. Use a fresh output
directory for each profile or image report; previous reports are never overwritten.
Older snapshots without manifests remain supported for historical comparisons.

Each server resolves all
library source modules from its own revision; the same fixture drives both.
Do not edit either source tree while a run is active. `PROFILE_ROUNDS` overrides
the default six rounds; use one only for harness smoke tests, not speed claims.
Run browser workloads sequentially and avoid other GPU-intensive work.
Run CPU comparisons separately too: other profiling or test workloads can skew
short bake timings. `perf:bake` defaults to ring, embossed and sparse fixtures at
256, 512 and 1024 pixels with round and chamfer profiles. Use
`--fixtures ring,embossed,sparse` to select fixtures. `--phases` adds diagnostic
phase timers; compare uninstrumented runs for speed claims.

The harness warms module transforms and shader disk caches for both variants,
then alternates baseline/candidate order every round. Every measured case gets
a fresh browser context and fresh library/worker caches. Workloads are one
320px badge, nine 110px badges, 57 110px badges, and nine 640px badges. The many-
badge case repeats the nine gallery styles (including locked badges), so it is
not identical to the older benchmark's 48 added badges. Actual canvas dimensions
and map resolutions are recorded and checked, along with GPU identity.

Readiness is timed in-page from host creation through all `ready` promises;
it excludes module download, Vite transformation, and automation polling.
It means the library has baked and submitted the first image, not that a physical
display has presented it. It is not a cold network-navigation measurement.

Each uninstrumented workload records 60 frames after 15 warm-up frames:

- `submitMs`: synchronous wall time for all badge draw calls, including canvas
  copies and any implicit driver/browser waits. It is not GPU execution time.
- `rafIntervalMs`: actual animation callback cadence, including browser scheduling.
  This is measured separately from draw submission and is not inferred from it.
- A separate synchronized pass records 45 frames after five warm-ups, with draw
  time, a one-pixel GPU readback wait, and their total stored separately. This
  stress measurement is not presented as interactive FPS and does not include
  physical display presentation or guarantee completion of 2D compositing.

Reports retain every sample, nearest-rank per-run quantiles, across-run ranges, and paired
percentage changes. Negative changes mean improvement. Six rounds do not prove
universal speedups; inspect outliers and the individual paired changes. Metadata
includes Chrome version, OS/CPU, workload settings, and SHA-256 hashes of both
source trees. Different machines or browser builds require a new paired run.

## Diagnostic profiling

Diagnostic runs happen **after** timing runs. They use method wrappers, a
main-thread CDP sampling profiler, and asynchronous
[WebGL timer queries](https://registry.khronos.org/webgl/extensions/EXT_disjoint_timer_query_webgl2/).
Their numbers identify bottlenecks; the extra queries/wrappers can change GPU
batching and must not be used as the end-to-end speed comparison.

Recorded phases include renderer initialization, environment preparation,
mesh construction plus upload, texture upload, material uniforms, canvas copies,
and draw submission. Durations ending in `cpuWall` measure synchronous API wall
time, which can include waiting. Nested phases overlap: do not sum them as if
they were exclusive CPU categories. Environment-ready time is submission wall
time, not completion of environment filtering on the GPU.

A diagnostic-only worker shim records synchronous bake execution inside each
worker. A listener registered before the library's completion handler separately
records round-trip time, including queueing, transport and delivery. The shim
adds startup overhead, so production readiness comes from uninstrumented runs.
Worker jobs overlap; summing round-trip times does not give page startup time.
Main-thread CPU profiles do not represent worker CPU stacks.

GPU query results distinguish environment, relief, and shadow passes; relief is
also split into back, front and wall draws. Results
are read only after yielding; disjoint results are discarded and unsupported or
timed-out queries are reported explicitly. Query objects are deleted. These
queries cover WebGL passes, not Canvas2D copying/compositing. CDP metrics also
record heap and layout data; a single heap snapshot metric is not a leak test.
Long tasks are assigned to the phase in which they started.

## Quality protection

```sh
BADGE_BASELINE_DIR=artifacts/baseline pnpm test:quality artifacts/reference
pnpm test:quality artifacts/current artifacts/reference
pnpm test
pnpm typecheck
pnpm test:browser
pnpm build
```

Repeat the reference and comparison with the same option override to cover
non-default relief settings, for example:

```sh
QUALITY_OPTIONS='{"relief":{"edge":0.1}}' BADGE_BASELINE_DIR=artifacts/baseline pnpm test:quality artifacts/reference-wide-edge
QUALITY_OPTIONS='{"relief":{"edge":0.1}}' pnpm test:quality artifacts/current-wide-edge artifacts/reference-wide-edge
```

Reports record the overrides and reject mismatched reference settings.

The quality harness supports complete `src/` snapshots as well as the older
four-file rendering snapshot. It captures nine badge styles at actual backing
sizes of 110, 400, and 640 pixels from four poses (108 images). It checks backing
dimensions rather than trusting emulated DPR: Chrome's emulated 2× DPR did not
increase `devicePixelContentBoxSize` in the original capture harness. These
larger backing sizes exercise high-resolution rendering without claiming to
test native display scaling behavior.

Pixel thresholds, GPU/browser compatibility, blank-image checks and failures
are recorded by `scripts/quality-check.mjs`. PNGs remain available for visual
inspection. Mesh compatibility tests additionally hash complete vertex/index
buffers from the pre-optimization implementation, including contours on grid
vertices, holes, islands, map boundaries, and a dense mesh. Never regenerate
those expected values merely to silence a failed optimization test.
