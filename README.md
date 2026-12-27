# Wyndham Court — offline 3D study

A stylized, interactive study of Wyndham Court in Southampton, designed by Lyons Israel Ellis. It is an architectural interpretation, not a measured survey or a photorealistic reconstruction.

## Open the built model

After building, open `wyndham-court-3d.html`, `dist/index.html`, or `dist/wyndham-court-3d.html` directly in a modern browser. All three generated files are byte-identical.

The distribution has a **zero-runtime-network** design: geometry, CSS, JavaScript, materials, and UI are contained in one HTML file. It loads no external script, stylesheet, image, font, module, or API. Documentation links do not affect the built model.

## Develop and build

Node.js **20 or newer** is required.

```sh
npm ci
npm run build
npm run serve
```

`npm run serve` hosts `dist/` at `http://127.0.0.1:4173` by default. `HOST` and `PORT` can override that address.

Development stays modular under `src/`: model construction, state, input, metrics, quality selection, and the WebGL2/SVG renderers are separate modules. `scripts/build.mjs` bundles the JavaScript as a classic IIFE, inlines it with `src/styles.css` into `src/index.html`, rejects external runtime references, and writes byte-identical standalone files at the repository root and under `dist/`.

## Rendering and quality

WebGL2 is the primary renderer. If WebGL2 cannot initialize, fails during rendering, or loses its context, the app switches to an SVG fallback that retains polygon nodes and performs camera transforms, culling, near-plane clipping, and stable painter sorting.

The quality selector and `quality` URL parameter accept `auto`, `high`, `balanced`, and `low`:

| Mode | Moving LOD | Settled LOD | Target |
|---|---:|---:|---:|
| `auto` | adaptive | adaptive | adapts among the profiles below |
| `high` | 2 | 3 | 60 fps |
| `balanced` | 1 | 2 | 60 fps |
| `low` | 1 | 1 | 30 fps |

| LOD | Name | Triangles |
|---:|---|---:|
| 0 | massing | 3,265 |
| 1 | coarse | 4,473 |
| 2 | balanced | 13,191 |
| 3 | fine | 18,943 |

Automatic mode uses recent render and frame timing with hysteresis so downgrades occur sooner than upgrades. Moving interaction uses the moving LOD; the scene returns to the settled LOD shortly after input stops.

## Controls and accessibility

- Drag to orbit; use the wheel to zoom.
- On touch screens, drag to orbit and pinch to zoom.
- Choose **转角 / 长立面 / 内院 / 架空层 / 鸟瞰** for camera presets.
- Choose **白昼 / 暮色 / 夜间** for the environment.
- Use the quality selector for **自动 / 精细 / 均衡 / 省电**.
- **自动环绕** is a pressed-state toggle; **重置** returns to the hero view.
- Keyboard: arrow keys orbit, `+` / `-` zoom, `Space` toggles orbit, and `R` resets.

Controls use native buttons and a select element, expose pressed state and keyboard shortcuts, and announce changes through polite live regions. `prefers-reduced-motion: reduce` disables automatic orbit and animated environment transitions. The canvas is hidden from assistive technology; the SVG fallback has an image label, and renderer failures remain available as status text.

## URL state and API

Example:

```text
?view=aerial&state=dusk&quality=high&still=1&clean=1
```

- `view=hero|facade|courtyard|undercroft|aerial`
- `state=day|dusk|night`
- `quality=auto|high|balanced|low`
- `renderer=auto|webgl|svg` is a diagnostic override; normal use should keep `auto`.
- `still=1` disables automatic orbit.
- `clean=1` hides the interface.

The frozen browser API is available as `window.__wyndham`:

```js
window.__wyndham.setState('night')
window.__wyndham.setView('courtyard')
window.__wyndham.setQuality('balanced')
window.__wyndham.setAuto(false)
window.__wyndham.reset()

window.__wyndham.getState()
window.__wyndham.getCamera()
window.__wyndham.getQuality()
window.__wyndham.getStats()
window.__wyndham.getMetrics()
await window.__wyndham.whenIdle()
```

## Browser tests

Install Chromium once, build, then run the desired suite:

```sh
npm exec -- playwright install chromium
npm run build
npm run test:unit
npm run test:interaction
npm run test:performance
```

`npm test` runs all 16 checks in sequence. The 3.25-second performance suite always enforces renderer CPU p95 ≤5 ms; headless Chromium must remain within a 34.5 ms frame p95, while `WYNDHAM_PERF_STRICT=1 npm run test:performance` enables the 20 ms real-browser target. CI records the 20 ms result as advisory because hosted headless frame pacing is not physical-device evidence.

## Recorded baseline

The previous SVG baseline contained 3,259 faces and 2,056 SVG nodes. The current WebGL build was recorded with 60 DOM elements and 13,191 moving LOD 2 triangles. On one machine with an RTX 5070 at 1280 × 720, WebGL CPU render p95 was about 0.3 ms and in-app-browser frame p95 was about 18.21 ms. These figures describe one machine and run, not expected performance on every browser or device. See [`docs/benchmark.md`](docs/benchmark.md) for scope and interpretation.

Historical facts, source links, licensing, conflicting dwelling totals, and the boundary between documented facts and photo-derived inference are in [`docs/references.md`](docs/references.md).
