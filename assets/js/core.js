// Shared contract for the scene. Every module imports shared things from here;
// main.js owns the renderer, camera, loop, and the projection onto the overlay.
//
// The scene is three.js (WebGL) on canvas#scene with a 2D sensor overlay on
// canvas#overlay above it.
//
// World space: metres, Y up, mean sea level at y = 0. The camera stands on a
// bluff near the origin looking out to sea along -Z; +X is screen right.
//
// Per frame, main.js calls: sky.update, ocean.update, surface.update,
// air.update (all take the World), renders, then projects every module's
// contacts() to screen and hands them to tracks.update / tracks.draw.

/**
 * @typedef {Object} World  Passed to every 3D module's factory and update().
 * @property {import("three").Scene} scene      add your objects here in the factory
 * @property {import("three").PerspectiveCamera} camera  read only; main.js moves it
 * @property {import("three").WebGLRenderer} renderer
 * @property {number} w        viewport width, CSS px
 * @property {number} h        viewport height, CSS px
 * @property {number} focal    focal length in CSS px: apparent size = metres / distance * focal
 * @property {number} t        scene seconds since start; stops while the tab is hidden
 * @property {number} dt       seconds since the previous frame, clamped to [0, 0.05]
 * @property {boolean} reduced prefers-reduced-motion: one still frame, no actors
 * @property {{position: import("three").Vector3, intensity: number}} flash
 *   Transient explosion light. air.js writes it every update (intensity 0..1,
 *   0 when nothing burns); the ocean and anything else may read it.
 * @property {(u: number, dist: number) => number} xAt
 *   World x at screen fraction u (0 left edge, 1 right edge) on the plane
 *   z = -dist, for the camera at rest. Use it to place and cull things so
 *   they suit any aspect ratio.
 * @property {(v: number, dist: number) => number} yAt
 *   World y at screen fraction v (0 top edge, 1 bottom edge) on the plane
 *   z = -dist, for the camera at rest.
 */

/**
 * @typedef {Object} Contact  A world-space object the sensor overlay may lock onto.
 * @property {string} id    stable for the object's lifetime, unique across kinds
 * @property {'geran'|'interceptor'|'ugv'|'usv'|'sailboat'|'uap'|'star'} kind
 * @property {'GERAN-4'|'GERAN-5'|'GERAN-6'} [model]  gerans only: the airframe type
 * @property {import("three").Vector3} position  centre, world metres
 * @property {import("three").Vector3} velocity  world m/s
 * @property {number} radius  metres, enclosing the object; ignored for stars
 * @property {number} age     seconds this object has existed
 * @property {boolean} [dead] true while a destroyed object is still reported (about 1.5 s)
 * @property {string} [name]  stars only: proper name, or designation if it has none
 * @property {number} [mag]   stars only: visual magnitude
 * @property {string} [designation]  stars only: catalog designation, e.g. "ALPHA LYR", "61 CYG", "HR 1234"
 * @property {boolean} [hover]  stars only: the visitor is pointing at this star
 */

/**
 * @typedef {Object} HelmState  What the sailing HUD reads; one reused object.
 * @property {number} speed    boat speed through the water, knots
 * @property {number} twa      true wind angle, degrees, signed: 0 head to wind,
 *   +90 wind on the starboard beam, -90 on the port beam, +-180 dead downwind
 * @property {number} trim     sheet position: 0 hauled in tight, 1 eased all the way
 * @property {number} ideal    the trim that would give full drive at this twa, 0..1
 * @property {number} drive    how well the sails are working right now, 0..1
 * @property {'irons'|'luffing'|'good'|'stalled'} sails
 * @property {number} heel     degrees
 * @property {number} wind     true wind speed, knots
 * @property {boolean} turnBack  true while the boat is leaving the playable water
 */

/**
 * @typedef {Object} Helm  surface.helm: the visitor sailing the boat.
 * @property {(on: boolean) => void} engage  true: weigh anchor (or take over
 *   wherever the boat is) and hand control to the visitor; false: the boat
 *   anchors where it is and resumes its own routine
 * @property {() => boolean} engaged
 * @property {(rudder: number, sheet: number) => void} input  held controls,
 *   called every frame while engaged: rudder -1 (turn to port) .. 1 (to
 *   starboard); sheet -1 (ease out) .. 1 (haul in)
 * @property {() => HelmState} state
 */

/**
 * @typedef {Object} Light  Unused by the 3D scene; kept on Frame as a zero value.
 * @property {number} x
 * @property {number} y
 * @property {number} i
 */

/**
 * @typedef {Object} Frame  The 2D overlay's view of a tick (tracks.js only).
 * @property {CanvasRenderingContext2D} ctx  overlay context; 1 unit = 1 CSS px, cleared each frame
 * @property {number} w         viewport width, CSS px
 * @property {number} h         viewport height, CSS px
 * @property {number} t         scene seconds since start
 * @property {number} dt        seconds since the previous frame, clamped to [0, 0.05]
 * @property {number} horizonY  y of the sea horizon on screen
 * @property {number} shoreY    approximate y of the foreground dune crest on screen
 * @property {number} scale     overlay scale factor; multiply hard-coded px sizes by it
 * @property {boolean} reduced  prefers-reduced-motion
 * @property {Light} light
 */

/**
 * @typedef {Object} Track  A Contact projected to the screen by main.js.
 * @property {string} id    stable for the object's lifetime, unique across kinds
 * @property {'geran'|'interceptor'|'ugv'|'usv'|'sailboat'|'uap'|'star'} kind
 * @property {'GERAN-4'|'GERAN-5'|'GERAN-6'} [model]  gerans only: the airframe type
 * @property {number} x     centre, CSS px
 * @property {number} y     centre, CSS px
 * @property {number} r     half-size of a box that encloses the sprite, CSS px
 * @property {number} vx    px/s
 * @property {number} vy    px/s
 * @property {number} age   seconds this object has been on screen
 * @property {boolean} [dead]  true while a destroyed object is still reported (about 1.5 s)
 * @property {string} [name]   stars only: proper name, or designation if it has none
 * @property {number} [mag]    stars only: visual magnitude
 * @property {string} [designation]  stars only: catalog designation
 * @property {boolean} [hover]  stars only: the visitor is pointing at this star
 */

export const TAU = Math.PI * 2;

// One palette for every module. The blues descend from the site's original
// wave gradient (#0A94FF to #054A7F), pushed into a night storm.
export const PALETTE = {
  skyTop: "#02040b",
  skyMid: "#061226",
  skyLow: "#0b2748",
  horizonGlow: "#1b5f96",
  haze: "#123f66", // the sky at altitude 0, the sea's far fade, and the scene fog
  ember: "#ff7a3c", // warm glow low on the horizon, and fire
  waveFar: "#0a3d6b",
  waveMid: "#06294c",
  waveNear: "#031629",
  waveCrest: "#0a94ff",
  foam: "#d6f1ff",
  shore: "#01060c",
  shoreRim: "#12395c",
  hostile: "#ff5a3c",
  friendly: "#6fe3ff",
  unknown: "#b48cff",
  neutral: "#cfe9ff",
  flash: "#fff4d6",
};

// Where things live, so independently written modules compose into one shot.
// Distances are metres in front of the camera (world z is the negative).
export const STAGE = {
  eye: [0, 14, 0], // camera rest position: standing on a bluff above the sea
  vfov: 52, // degrees, landscape viewports; main.js widens it on portrait
  horizonFrac: 0.6, // the sea horizon sits this far down the screen
  ridgeDist: 23, // foreground dune crest that ground vehicles run along
  ridgeY: 8, // typical crest height above sea level
  waterDist: 52, // nearest water the camera can see past the crest
  usvDist: [70, 115], // unmanned boats
  sailDist: [105, 150], // the sailboat
  airDist: [200, 320], // the Geran lane and where they die
  airY: [50, 130], // their cruise altitude band, metres above sea level
  heroScale: 3, // air vehicles are modelled this many times life size to read at range
  far: 6000, // camera far plane; put the sky dome and stars inside it
  emberDir: [-0.55, 0, -0.835], // unit direction of the warm horizon glow
};

// Canvas labels use the page's self-hosted monospace face.
export const FONT_MONO =
  '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, k) => a + (b - a) * k;
export const smoothstep = (a, b, v) => {
  const k = clamp((v - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};
export const rand = (lo = 0, hi = 1) => lo + Math.random() * (hi - lo);
export const pick = (list) => list[(Math.random() * list.length) | 0];

/** "#rrggbb" plus alpha to an rgba() string. */
export function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

/** Overlay geometry: nominal horizon and shore lines and the label scale. */
export function layout(w, h) {
  return {
    horizonY: Math.round(h * STAGE.horizonFrac),
    shoreY: Math.round(h - Math.max(56, h * 0.11)),
    scale: clamp(Math.min(h / 900, w / 700), 0.5, 1.5),
  };
}
