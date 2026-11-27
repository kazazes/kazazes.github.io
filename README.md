# peterk.co

Peter Kazazes's personal landing page: a 3D night ocean, a real star field, and a quiet sensor overlay. Plain HTML, CSS, and native ES modules with self-hosted three.js; no build step or runtime CDN requests. GitHub Pages serves the repository root from `master`.

## Preview

Run `python3 -m http.server` from the repository root and open `http://localhost:8000`. ES modules require HTTP rather than opening `index.html` directly.

## Module map

- `assets/js/main.js` — stage: renderer, camera, loop, and overlay projection.
- `assets/js/core.js` — shared contract: world and contact types, palette, and where each kind of object sits in the shot.
- `assets/js/sky.js` — time-zone-aware real sky and star projection.
- `assets/js/ocean.js` — 3D sea, shoreline, and water impacts.
- `assets/js/air.js` — Geran-4, -5, and -6 airframes, interceptor engagements, and occasional UAPs.
- `assets/js/surface.js` — sailboat, unmanned boats, and shoreline vehicles.
- `assets/js/tracks.js` — sensor acquisition boxes and classification labels.
- `assets/js/stars-data.js` — generated bright-star catalog data.
- `assets/js/tz-data.js` — generated time-zone location data.
- `tools/build-sky-data.mjs` — generator for the star and time-zone data.

## Notes

- The animation follows `prefers-reduced-motion`; the PLAY / PAUSE button at the bottom left overrides it and remembers the choice in `localStorage`.
- The sky is the real one above the visitor: location comes from the browser time zone (no permission prompt), star positions from the current sidereal time.
- Pointing at any star (or tapping it) names it: proper name, Bayer or Flamsteed designation, and magnitude.
- SAIL hands the cruiser to the visitor: arrows or WASD steer and trim, Escape docks; touch screens get a hold-to-press pad. The wind comes from seaward, so reaches run across the view.
- The Geran-6 airframe is an extrapolation; no imagery of it was public when this was built.
- `window.__scene` exposes the modules for debugging, for example `__scene.air.trigger("engagement")` or `__scene.air.trigger("uap")`.

## Credits

Self-hosted Latin WOFF2 fonts: [Archivo](https://github.com/google/fonts/tree/main/ofl/archivo) and [JetBrains Mono](https://github.com/google/fonts/tree/main/ofl/jetbrainsmono), under the SIL Open Font License; license files are in `assets/fonts/`. Font binaries are distributed by [Fontsource](https://fontsource.org/).

Star data: Yale Bright Star Catalog (public domain). Time-zone data: IANA Time Zone Database (public domain).

`assets/vendor/three/` contains self-hosted [three.js](https://threejs.org/) r187, under the MIT license. Both build files are the jsDelivr-minified r187 builds; `three.core.js` keeps its upstream name because `three.module.min.js` imports it by that name.