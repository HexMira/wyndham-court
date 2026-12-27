# Benchmark and rendering notes

## Scope

This page records the current renderer comparison and explains what the numbers mean. It does not define a performance guarantee.

> **One-machine result:** the current timing snapshot was recorded at 1280 × 720 on one machine with an NVIDIA RTX 5070. Browser version, driver version, operating-system scheduling, device-pixel ratio, temperature, background load, and sampling noise can change the result. Do not treat these values as universal or as minimum supported performance.

## Current baseline comparison

| Measure | Previous SVG baseline | Current WebGL2 path |
|---|---:|---:|
| Recorded geometry | 3,259 faces | 13,191 triangles while moving at LOD 2 |
| Recorded document/renderer DOM | 2,056 SVG nodes | 60 DOM elements |
| WebGL CPU render p95 | Not applicable | about 0.3 ms |
| In-app-browser frame p95 | Not recorded in this comparison | about 18.21 ms |
| Viewport and GPU | Not part of the retained old count | 1280 × 720, RTX 5070 |

Final verification on 27 December 2026 produced three byte-identical standalone HTML files of 141,673 bytes with SHA-256 `d6a7995eaf506ec3202c7c715a34e1ebae7845360b176f852208d512fb4889c6`. All 16 automated checks passed, the responsive design audit reported zero must-fix findings, and `npm audit` reported zero known vulnerabilities.

The counts show the architectural change rather than a simple reduction in geometry. The old renderer represented visible geometry as SVG nodes. The current WebGL2 renderer submits an indexed triangle mesh to a canvas, so increasing the triangle count does not create one DOM node per triangle.

The old **face** count and new **triangle** count are also different units. A face in the earlier renderer was not necessarily equivalent to one triangle. The table must not be read as a fourfold increase in the same primitive or as a direct geometry-efficiency ratio.

The 60-element figure applies to the current **WebGL2** path and its surrounding interface. The SVG fallback retains a polygon pool sized to its active triangle mesh, so its node count and performance characteristics are different.

## Timing interpretation

- **WebGL CPU render p95, about 0.3 ms:** the 95th percentile of CPU-side renderer work for the sampled run. It covers JavaScript, uniform/state updates, and draw submission. It is not a GPU completion time because `drawElements` can return before the GPU finishes.
- **In-app-browser frame p95, about 18.21 ms:** the 95th-percentile frame interval observed by the in-app-browser measurement environment. It includes more than the renderer’s CPU call, such as animation scheduling, browser work, and presentation timing.
- **p95:** 95 percent of retained samples were at or below the value; the slowest 5 percent were above it.

The two timings answer different questions and should not be subtracted from one another. A repeatable comparison needs the same browser build, viewport, device-pixel ratio, quality mode, moving/settled state, warm-up, sample length, foreground visibility, and machine power state.

## Level-of-detail counts

The procedural scene builder produces a deterministic indexed mesh for each LOD:

| LOD | Internal name | Triangles | Intended use |
|---:|---|---:|---|
| 0 | `massing` | 3,265 | Minimum silhouette and major semantic features |
| 1 | `coarse` | 4,473 | Coarse interactive detail |
| 2 | `balanced` | 13,191 | Balanced facade and landscape detail |
| 3 | `fine` | 18,943 | Full current facade and landscape detail |

LOD 3 remains below the model’s 60,000-triangle validation cap. The renderer changes from moving to settled detail about 170 ms after interaction stops. Automatic orbit counts as moving.

## Quality profiles

The URL, UI, and API use `auto`, `high`, `balanced`, and `low`. The current profile definitions are:

| Profile | DPR cap | Moving / settled LOD | Moving / settled render scale | Target | Profile flags |
|---|---:|---:|---:|---:|---|
| `high` | 2.0 | 2 / 3 | 0.90 / 1.00 | 60 fps | antialias and shadows requested |
| `balanced` | 1.5 | 1 / 2 | 0.75 / 0.90 | 60 fps | antialias and shadows requested |
| `low` | 1.0 | 1 / 1 | 0.55 / 0.70 | 30 fps | antialias and shadows disabled in the profile |

`auto` begins at the balanced effective profile and uses recent render and frame samples. Its hysteresis reacts to sustained poor timing faster than it upgrades after spare capacity, with a cooldown after a change. This reduces rapid quality oscillation.

Render scale directly affects the WebGL drawing buffer. Some profile flags are backend-dependent: a WebGL context’s antialias setting cannot be changed after context creation, and the SVG fallback does not have the same GPU controls. `window.__wyndham.getQuality()` reports the active requested/effective profile; `getStats()` reports the renderer, scene, viewport, and quality snapshot actually in use.

## Why the DOM count changed

The current path keeps scene geometry outside the DOM:

1. `src/model/scene.js` builds one deterministic mesh from modular primitives and semantic groups.
2. `src/render/webgl.js` validates and uploads static position, normal, material, and index buffers when the scene/LOD changes.
3. Per frame, the renderer updates the camera, palette, lighting, fog, and quality-dependent drawing-buffer scale, then issues an indexed triangle draw.
4. Interface elements remain ordinary DOM controls, while the canvas is a single scene layer.

WebGL2 is attempted first. Initialization failure, a render error, or context loss activates `src/render/svg.js`. The SVG fallback is deliberately capped at LOD 0 to control DOM cost; it transforms vertices, culls backfaces, clips the near plane, depth-sorts visible triangles with a stable tie-break, and reuses polygon elements instead of recreating them each frame.

## Build and browser checks

Node.js 20 or newer is required. A first-time local setup can use:

```sh
npm ci
npm exec -- playwright install chromium
npm run build
```

Available checks:

```sh
npm run test:unit
npm run test:interaction
npm run test:performance
npm test
npm run ci
```

- `test:unit` builds twice, checks that `dist/index.html` and `dist/wyndham-court-3d.html` are byte-identical and deterministic, and scans the output for external runtime references.
- `test:interaction` runs 12 checks covering the complete state/view matrix, URL/API behavior, inputs, quality profiles, responsive layouts, WebGL2, forced and automatic SVG fallback, finite geometry, idle behavior, and zero outbound requests.
- `test:performance` samples automatic rotation for 3.25 seconds. Renderer CPU p95 must remain ≤5 ms. Headless Chromium uses a 34.5 ms frame-p95 guard because its scheduling may be 30 Hz; `WYNDHAM_PERF_STRICT=1` enables the 20 ms real-browser target, and CI records that target as advisory.
- `npm test` runs all 16 unit, interaction, and performance checks in sequence.
- `npm run ci` builds and then runs the same suites.

The automated guards detect regressions in their named environments; they do not reproduce the RTX 5070 result or establish universal hardware support. A physical-device claim still requires a separately recorded run with the strict target enabled.

For manual inspection:

```sh
npm run build
npm run serve
```

Then open, for example:

```text
http://127.0.0.1:4173/index.html?view=hero&state=day&quality=high
```

Use `window.__wyndham.getStats()`, `getMetrics()`, and `getQuality()` for diagnostics. Record the full environment and sampling method before comparing new numbers with this baseline.

## Runtime-network boundary

The build inlines the modular JavaScript and CSS into a classic single-file HTML distribution. Build-time checks reject external scripts, module scripts, linked resources, external media, `@import`, and non-data/non-fragment CSS URLs. The local server adds a Content Security Policy with `connect-src 'none'`.

This promise covers the built model at runtime. Development dependency installation, the optional local server, documentation links, and browser installation commands naturally use files or network services outside the built HTML.
