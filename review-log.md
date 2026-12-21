# Visual review log

Screenshots are local Chrome headless captures of the file URL with `still=1`; `clean=1` removes the HUD. Mobile captures use a 390 × 844 viewport. These rounds are visual self-reviews against the supplied reference photographs, not a measured accuracy audit.

## Round 1 — establish the read

**Reviewed:** `r1-day-hero.png`, `r1-dusk-hero.png`, `r1-night-hero.png`, `r1-day-facade.png`, `r1-day-courtyard.png`, `r1-day-undercroft.png`, `r1-day-aerial.png`, `r1-mobile-hero.png`.

**Findings:** The stepped U/courtyard mass, clipped prow, horizontal slab rhythm, and raised ground floor read clearly. Windows were too warm in daylight; the first tree read like a stacked conifer; the low undercroft view hid the underside; the hero showed too much roof; and the mobile crop was small and crowded.

**Changes:** Corrected paving planes and camera basis, fixed a reversed stair volume, replaced the conifer-like crown with a broader faceted canopy, lowered and widened the undercroft camera, and made daylight windows unlit. Night windows remain sparse and deterministic.

## Round 2 — material and states

**Reviewed:** `r2-day-hero.png`, `r2-dusk-hero.png`, `r2-night-hero.png`, `r2-day-facade.png`, `r2-day-courtyard.png`, `r2-day-undercroft.png`, `r2-day-aerial.png`, `r2-mobile-ui.png`.

**Findings:** Daylight stayed cool and unlit; dusk avoided an orange cast; night retained legible concrete with a few warm windows. Courtyard, facade, and aerial views read. The undercroft showed pilotis but little soffit. On mobile, the header metadata clipped and the control dock overlapped the lower model.

**Changes:** Added palette interpolation across state transitions, concealed the narrow-screen metadata, adjusted portrait framing, and reversed/widened the underside timber faces for visibility from below.

## Round 3 — mobile and framing

**Reviewed:** `r3-day-hero.png`, `r3-dusk-hero.png`, `r3-night-hero.png`, `r3-day-facade.png`, `r3-day-courtyard.png`, `r3-day-undercroft.png`, `r3-day-aerial.png`, `r3-mobile-ui.png`.

**Findings:** Hiding the mobile metadata fixed the clipped header. Reframing raised the building, but the model was still too large for the narrow viewport and the dock remained close to its base. The soffit winding change alone did not make its underside legible.

**Changes:** Reduced portrait scale and moved the projection center up; placed the timber boards just below the ground-floor slab rather than inside it.

## Round 4 — camera and underside

**Reviewed:** `r4-day-hero.png`, `r4-dusk-hero.png`, `r4-night-hero.png`, `r4-day-facade.png`, `r4-day-courtyard.png`, `r4-day-undercroft.png`, `r4-day-aerial.png`, `r4-mobile-ui.png`.

**Findings:** The mobile header and controls fit without covering the building, although the close corner still crops at the side edges. Lowering the hero angle reduced the roof dominance while preserving the courtyard massing. The undercroft had visible pilotis but the timber soffit was still mostly edge-on; dusk lights were too scarce to register.

**Changes:** Expanded the underside timber plane across the wing, moved it slightly below the slab, and allowed the same sparse deterministic warm-window pattern in dusk as in night.

## Round 5 — final pass

**Reviewed:** `r5-day-hero.png`, `r5-dusk-hero.png`, `r5-night-hero.png`, `r5-day-facade.png`, `r5-day-courtyard.png`, `r5-day-undercroft.png`, `r5-day-aerial.png`, `r5-mobile-ui.png`.

**Outcome:** Day remains cool and unlit; dusk and night each show a few warm windows without overwhelming the concrete. The five camera presets remain distinct. The mobile HUD no longer clips or overlaps the main model, though the hero corner is intentionally close-cropped at the sides. The undercroft reveals the pilotis and a narrow dark soffit edge rather than a fully exposed timber ceiling; accepted as a limitation of this schematic view. There are no external resources in the HTML. Chrome headless logs contain macOS `CVDisplayLinkCreateWithCGDisplay` / allocator startup diagnostics; the rendered file produced no visible JavaScript failure.

## Self-assessment

Scores are subjective visual judgments (1 = weak, 10 = strong), not measured benchmarks.

| Criterion | R5 | R7 | R8 | Note |
|---|---:|---:|---:|---|
| Recognition | 8/10 | 8/10 | 8/10 | Clipped prow, courtyard, slab wings, and paired service cores give a recognizable silhouette. |
| Massing proportions | 7/10 | 8/10 | 8/10 | L/U arrangement, thicker projecting plates, switchback stair, and six/seven-level rhythm read clearly; dimensions are approximate. |
| Facade rhythm | 8/10 | 9/10 | 9/10 | Repeated slabs, recessed window bays, deep shadow bands, louvres, and shopfronts carry the long elevation. |
| Concrete material | 6/10 | 8/10 | 8/10 | Directional face values, fine board seams, faint grain, tie marks, and sparse water streaks replace the flat pale finish. |
| States and fog | 7/10 | 8/10 | 8/10 | Cool day/dusk/night palettes, sparse lamps, and near/far haze stay distinct; aerial contrast is softened. |
| Composition | 7/10 | 8/10 | 8/10 | Street-side facade and undercroft are clear; courtyard details now read, though its foreground remains open and portrait edges crop slightly. |
| Interaction / performance | 8/10 | 8/10 | 8/10 | Pointer, touch, wheel, keyboard, presets, reduced motion, and deterministic SVG rendering remain; no formal device benchmark was run. |

## Round 6 — massing, light, and surface

**Reviewed:** `r6-day-hero.png`, `r6-dusk-hero.png`, `r6-night-hero.png`, `r6-day-facade.png`, `r6-day-courtyard.png`, `r6-day-undercroft.png`, `r6-day-aerial.png`, `r6-mobile-ui.png`.

**Findings:** The stepped prow, visibly thicker slab edges, paired roof cores, shadow bands, and outer Commercial Road elevation became much clearer. Recessed shops, downpipes, paving joints, and the courtyard stair/gallery added scale. The columns still looked too pale, the tree crown too pointed, undercroft soffit too faint, and the mobile crop poorly centered.

**Changes:** Reworked face lighting and fog, added SVG board-form marks and subtle deterministic rain streaks, darkened recessed zones, widened supports and slab projections, rebuilt the prow plates, removed the cross-courtyard bridge and bus shelter, and refined facade, courtyard, and undercroft cameras.

## Round 7 — contrast and framing

**Reviewed:** `r7-final-day-hero.png`, `r7-final-dusk-hero.png`, `r7-final-night-hero.png`, `r7-final-day-facade.png`, `r7-final-day-courtyard.png`, `r7-final-day-undercroft.png`, `r7-final-day-aerial.png`, `r7-final-mobile-clean.png`, `r7-final-mobile-ui.png`.

**Outcome:** The concrete reads cooler and more tactile at close range, with board seams and subtle face variation; thick slab undersides and angular prow steps cast deeper bands. Both cores remain visible in hero and facade. The facade is now an oblique street elevation; the courtyard has no spanning bridge, and the undercroft shows substantial opaque piers with parallel timber soffit boards. Cool fog, paving grid, contact shadows, and sparse dusk/night windows are visible. Mobile HUD fits and the prow is better centered, although outer wings still approach the portrait edges. Remaining limitations are schematic geometry, low-poly trees, some painter-sort artifacts, and the softened aerial contrast. Chrome headless logs contain macOS/display, allocator, and headless shared-image diagnostics; no page JavaScript exceptions or failed resource loads were found.

## Round 8 — courtyard and hairline outlines

**Reviewed:** `r8-day-courtyard.png`, `r8-dusk-courtyard.png`, `r8-night-courtyard.png`, `r8-day-hero.png`, `r8-dusk-hero.png`, `r8-night-hero.png`, `r8-day-facade.png`, `r8-day-undercroft.png`, `r8-day-aerial.png`, `r8-mobile-ui.png`.

**Changes:** Replaced the scattered stair blocks with two supported switchback flights, a broad landing, thick sloped parapets, a recessed under-flight grille, and a short wall-connected return gallery. Added a raised masonry tree bed with dark soil and low planting, clustered broadleaf crowns, three grounded seat/retaining-wall groups, alternating paving modules, inner-court shop/door details, pipes, and small wall fixtures. Applied state-aware 0.48–0.58 px polygon outlines to architectural materials only; paving, ground, shadows, construction marks, and wood-grain lines remain unoutlined. Night outlines shift to cool gray-blue so they remain visible.

**Self-review:** The court reads richer than R7: stair flights/parapets and landings are visible, seat walls are grounded, paving has tile variation, and the thin outlines stay consistent without a heavy cartoon effect in all states/views. The planter/soil remains understated in the wide courtyard camera and the central tree still overlaps part of the rear facade; the foreground is open paving rather than a detailed landscaped plaza. Outlines are most visible on large concrete edges and less prominent at mobile scale by design. Scores are unchanged for recognition, facade, material, states, and interaction; massing/composition remain at 8/10.

**Validation:** Final screenshots use `still=1`; desktop captures use `clean=1`. Mobile HUD capture is 390×844. The single HTML contains no external resource/network references. Headless logs include Chrome/macOS display and allocator diagnostics; no page JavaScript exceptions or failed resource loads were found.

## Round 9 — performance optimization

**Findings:** The R8 renderer repeated static face-normal, center, grain, and material calculations on every frame; allocated temporary camera/projection/color structures; serialized every visible shape into `world.innerHTML` (recreating the SVG nodes); and rewrote unchanged background, SVG attributes, and button status. This work targeted rendering cost while preserving the R8 output.

**Changes:** Precomputed static face properties and per-state material RGB values; reused camera scratch and projection records, added a direct camera-space transform and unclipped-face path, and reduced per-face color work. Replaced full SVG replacement with a reusable polygon pool and dirty-checked attributes, hiding unused pool entries. Cached background/UI state and button references, throttled automatic orbit painting (16 ms desktop / 22 ms portrait or coarse pointer), suspended/canceled RAF while hidden and resumed with a fresh paint, and removed the unused FPS assignment. Reduced-motion behavior remains respected. The optional P3 CSS containment/backdrop changes were not applied to avoid visual/compositing risk.

**Benchmark:** Chrome headless, 1 s warm-up followed by a 4 s sample, same host and harness for R8 baseline and R9. JS is the measured render-function duration; frame interval is wall time between completed paints. Exact viewports/DPR are shown. The “GPU enabled” run did not disable GPU, but is still headless and Chrome logged `CVDisplayLinkCreateWithCGDisplay failed` (`CVReturn -6670`), so none of these numbers should be read as a physical-device/GPU benchmark.

| Run / viewport / DPR | Avg JS, R8 → R9 | P95 JS, R8 → R9 | Avg frame interval, R8 → R9 | P95 frame interval, R8 → R9 |
|---|---:|---:|---:|---:|
| Headless `--disable-gpu`, desktop 1440×900 / 2 | 20.63 → 9.70 ms | 34.5 → 12.3 ms | 81.69 → 77.33 ms | 138 → 182.5 ms |
| Headless `--disable-gpu`, mobile 390×844 / 3 | 18.67 → 12.99 ms | 27.2 → 20.0 ms | 72.77 → 72.87 ms | 144.5 → 148.4 ms |
| Headless, GPU not disabled, desktop 1440×900 / 2 | 22.02 → 13.40 ms | 29.4 → 16.3 ms | 54.07 → 46.66 ms | 104.5 → 65.1 ms |

Render-function time improved in each run, but the constrained headless frame pacing remains well below 55 FPS and does not meet the ≤22 ms P95 frame-interval target; CPU-only mobile average frame interval was essentially unchanged. Validate on a real GPU/device before drawing conclusions about interactive frame rate.

**Visual and functional validation:** Compared the immutable R8 baseline against R9 in Chrome at 15 desktop combinations (five views × day/dusk/night, 1440×900) and two mobile combinations (hero/day and courtyard/day, 390×844), all with `still=1&clean=1`: 17/17 images were pixel-identical (maximum channel difference 0, differing pixels 0 across 20,098,320 pixels). Browser checks exercised state/view/reset, auto toggle, buttons, pointer drag, wheel, keyboard controls, hidden/visible recovery, reduced-motion handling, state transitions and viewport resize; resize from 390×844 to 800×600 updated stats and retained visible polygons. No page exceptions or external HTTP(S) resource loads were observed.

**Final captures:** `review/r9-final-day-hero.png`, `review/r9-final-dusk-hero.png`, `review/r9-final-night-hero.png`, `review/r9-final-day-courtyard.png`, `review/r9-final-dusk-courtyard.png`, `review/r9-final-night-courtyard.png`, `review/r9-final-day-facade.png`, `review/r9-final-day-undercroft.png`, `review/r9-final-day-aerial.png`, and `review/r9-final-mobile-ui.png`. Desktop captures are 1440×900; mobile is 390×844 with UI visible.

**Remaining limitations:** Headless timing is noisy and does not establish real-device FPS; the target frame interval remains unverified on hardware. Existing schematic geometry, painter-sort overlap artifacts, low-poly trees, softened aerial contrast, and close mobile edge cropping remain unchanged.
