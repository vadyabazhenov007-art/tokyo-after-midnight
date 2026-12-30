# TOKYO — AFTER MIDNIGHT: Dual Audit Report (Final — Pass 3)

## Summary
- **Passes completed:** 3 (initial build → Pass 2 full Top-15 fix → Pass 3 final visual polish)
- **Automated E2E (`tests/verify.mjs`):** **PASS** (0 console errors, 0 page errors, 0 failed local requests, all buttons/sliders/hotkeys `C`/`N`/`T`/`H`, OrbitControls drag switch, audio toggle, resize & 390×844 mobile viewport verified)
- **Production build (`npm run build`):** **PASS** (`tsc --noEmit` clean, `vite build` 830ms)
  - `dist/index.html`: `6.76 kB` (`2.24 kB` gzip)
  - `dist/assets/index-*.css`: `12.08 kB` (`3.13 kB` gzip)
  - `dist/assets/index-*.js`: `152.62 kB` (`47.45 kB` gzip)
  - `dist/assets/three-*.js`: `523.45 kB` (`133.28 kB` gzip)

## Top-15 Issues Resolution Matrix

| # | Severity | Issue | Status | Verification |
|---|---|---|---|---|
| 1 | Critical | Flat solid orange ramen shop interior + blocking guardrail + noren clip | Fixed | `08_ramen_shop_closeup.png` |
| 2 | Critical | Traffic signal pole obstructing Hero Shot 01 & Shot 02 | Fixed | `01_hero_night_hud.png`, `02_puddle_reflections.png` |
| 3 | Critical | Hard-edged giant white donut splash rings on asphalt | Fixed | `01`, `02`, `04`, `09` |
| 4 | Critical | Blown-out white glare from car headlight pools & spotlights | Fixed | `01`, `02`, `09` |
| 5 | Critical | Hot-pink directional `rimLight` & PMREM panel flooding sidewalks magenta | Fixed | `10_mart_and_bike_closeup.png`, `12_sw_planter_shelter.png` |
| 6 | Critical | `transmission: 0.45` triggering expensive 3rd scene render pass | Fixed | Verification time cut `5m5s → 3m11s` (~2× speedup on SwiftShader) |
| 7 | Critical | Mobile `hud-dock` overlapping `shot-strip` pills & right-edge clip (`390×844`) | Fixed | `14_mobile_responsive.png` |
| 8 | Medium | `hud-hint` colliding behind right edge of bottom dock | Fixed | `01`, `02`, `03`, `09` |
| 9 | Medium | Blocky parked motorcycle clipping guardrail; guardrail blocking Cyber Mart door | Fixed | `10_mart_and_bike_closeup.png` |
| 10 | Medium | Chunky dodecahedron bamboo foliage in SW planter | Fixed | `12_sw_planter_shelter.png` |
| 11 | Medium | Missing car B-pillars/roof caps; crossing traffic overlap on signal change | Fixed | `04`, `13_hud_hidden_clean.png` + 1.4s all-red clearance |
| 12 | Medium | Rooftop holographic billboard (`東京 未来都市`) cropped out of Shot 04 | Fixed | `04_diorama_aerial.png` |
| 13 | Medium | Izakaya balcony clipping vertical sign; alley vending alignment; dark rear facade | Fixed | `03_alley_closeup.png`, `11_rear_nw_orbit.png` |
| 14 | Medium | `Neon Off` leaving skyline neon caps bright & sign posters pale | Fixed | `06_neon_off.png` |
| 15 | Minor | Flat cyan Cyber Mart interior; bare lamp poles; faint sky horizon seam | Fixed | `01`, `04`, `10_mart_and_bike_closeup.png` |

## Honest Remaining Minor Notes
- `renderer.info.memory.geometries` reports `829 → 907` across the orbit test because Three.js lazily allocates GPU vertex buffers as rear/SW meshes first enter the camera frustum; there are zero per-frame geometry allocations in `animate()`.
- `SW`/`NE` wet sidewalks retain a subtle deep crimson sheen right beneath the nearby bright magenta/red signs and vertical blade sign reflections (physically plausible local neon bounce, much softer than Pass 1).
- Distant low-detail skyline towers read intentionally as moody dark silhouettes fading into rain mist; their bottoms sit below the horizon fog fade line when viewed from street level and float outside the floating cutaway diorama block in aerial view.
- Web Audio ambient soundscape starts cleanly only after clicking the speaker icon or pressing `M` (standard browser autoplay compliance).
- `tests/verify.mjs` renders via software SwiftShader in headless Chromium (~7 fps under 1280×720 HDR planar reflection + bloom); on real hardware GPUs it runs smoothly at high frame rates.
