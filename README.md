# Wyndham Court — offline 3D study

Open `wyndham-court-3d.html` directly in a modern browser. It is a single, self-contained HTML file: no server, build step, internet connection, external library, image, or font is required. The model is a stylized architectural interpretation, not a measured survey or a photorealistic reconstruction.

## Controls

- Drag to orbit; use the mouse wheel to zoom.
- On touch screens, drag to orbit and pinch to zoom.
- Choose **转角 / 长立面 / 内院 / 架空层 / 鸟瞰** for the five camera presets.
- Choose **白昼 / 暮色 / 夜间** to change the environment.
- **暂停环绕 / 继续环绕** toggles the gentle automatic orbit.
- Keyboard: arrow keys orbit, `+` / `-` zoom, `Space` toggles orbit, `R` resets.
- `?view=aerial&state=dusk&still=1&clean=1` is an example URL state. Supported values are `view=hero|facade|courtyard|undercroft|aerial` and `state=day|dusk|night`. `still=1` disables auto-orbit; `clean=1` hides the interface.

## Implementation

All geometry and rendering are handwritten in the inline script. A small world-space model is assembled from polygonal prisms, boxes, planes, and faceted trees. Each frame transforms faces into camera space, culls backfaces, clips polygons against a near plane, projects them in perspective, and painter-sorts them far-to-near with a stable face-order tie-break before writing SVG polygons. Local SVG patterns suggest board-formed concrete, with directional light, slab-shadow bands, sparse deterministic tie marks and rain streaks, window lights, ground shadows, and distance fog. Building faces use state-aware hairline outlines; ground, paving, texture marks, and shadows are excluded. The courtyard adds a two-flight switchback stair, raised tree bed, grounded seat walls, recessed shop bays, and broken-up paving modules. No WebGL, canvas, raster image texture, or external runtime is used.

The renderer precomputes static face data and reuses SVG polygon nodes to reduce per-frame JavaScript and DOM work. In same-host Chrome headless comparisons against the R8 baseline, average render-function time fell from 20.63 to 9.70 ms (desktop, CPU-only) and 18.67 to 12.99 ms (390×844 mobile, CPU-only); a desktop headless run without disabling GPU measured 22.02 to 13.40 ms. Headless frame pacing remained below 55 FPS and is not representative of a physical device; see the full methodology and results in `review-log.md`.

The frozen `window.__wyndham` test API exposes:

```js
window.__wyndham.setView('courtyard')
window.__wyndham.setState('night')
window.__wyndham.setAuto(false)
window.__wyndham.reset()
window.__wyndham.getState()
window.__wyndham.getStats()
```

`getStats()` reports the active state/view, rendered polygon count, face count, viewport, zoom, and renderer label. Reduced-motion preferences disable automatic orbit. The visual treatment is a restrained, misty architectural study with board-formed concrete cues, not a photorealistic or measured reconstruction. Painter sorting can show artifacts where intersecting faces overlap; dimensions, planting, shop details, and lighting are approximate, and the low-polygon trees and some mobile edge cropping remain stylized limitations. See `review-log.md` for the R9 courtyard/outline review, performance results, and `review/r9-final-*` screenshots.

## Reference and credit

The massing and material study was informed by the Wyndham Court photographs supplied with the project materials, including views of the clipped corner, slab balconies, courtyard, pilotis, and timber soffit. The supplied materials did not include photographer or publication credits; add those credits before redistributing any of the reference photographs. No reference photograph is embedded in this model.

Building identification follows the supplied brief: Wyndham Court, Southampton; designed by Lyons Israel Ellis; completed 1966–69; Grade II listed; approximately 184 homes with commercial units. See [`review-log.md`](review-log.md) for visual review rounds, screenshots, and self-assessment.
