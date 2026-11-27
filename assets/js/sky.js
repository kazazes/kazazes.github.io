import * as THREE from "three";
import { PALETTE, STAGE, smoothstep } from "./core.js";
import {
  STAR_DATA,
  STAR_NAMES,
  STAR_DESIGNATIONS,
  BAYER_LETTERS,
  CONSTELLATIONS,
} from "./stars-data.js";
import { ZONE_NAMES, ZONE_COORDS } from "./tz-data.js";

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const wrap = (angle) => ((angle % TAU) + TAU) % TAU;

/** Greenwich mean sidereal time in radians, from a UTC Date (or epoch ms). */
export function gmst(date) {
  const jd = Number(date) / 86400000 + 2440587.5;
  const days = jd - 2451545;
  const centuries = days / 36525;
  return wrap(
    (280.46061837 +
      360.98564736629 * days +
      0.000387933 * centuries * centuries -
      (centuries * centuries * centuries) / 38710000) *
      DEG,
  );
}

/** All angles in radians; azimuth is clockwise from north, in [0, 2pi). */
export function horizontalCoordinates(ra, dec, latitude, lst) {
  const hourAngle = lst - ra;
  const east = -Math.cos(dec) * Math.sin(hourAngle);
  const north =
    Math.cos(latitude) * Math.sin(dec) -
    Math.sin(latitude) * Math.cos(dec) * Math.cos(hourAngle);
  const up =
    Math.sin(latitude) * Math.sin(dec) +
    Math.cos(latitude) * Math.cos(dec) * Math.cos(hourAngle);
  return {
    altitude: Math.asin(Math.max(-1, Math.min(1, up))),
    azimuth: wrap(Math.atan2(east, north)),
  };
}

/** Rotate equatorial (RA0, RA6h, north pole) into the shore world. Radians. */
export function equatorialToWorldRotation(
  latitude,
  lst,
  out = new THREE.Matrix4(),
) {
  const s = Math.sin(lst);
  const c = Math.cos(lst);
  const sl = Math.sin(latitude);
  const cl = Math.cos(latitude);
  const facing = latitude < 0 ? -1 : 1;
  return out.set(
    facing * s,
    -facing * c,
    0,
    0,
    cl * c,
    cl * s,
    sl,
    0,
    -facing * sl * c,
    -facing * sl * s,
    facing * cl,
    0,
    0,
    0,
    0,
    1,
  );
}

function bytes(encoded) {
  const binary = atob(encoded);
  const result = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) result[i] = binary.charCodeAt(i);
  return new DataView(result.buffer);
}

// Decode once, not per frame or per sky rebuild.
const catalog = bytes(STAR_DATA);
const designationData = bytes(STAR_DESIGNATIONS);
const count = catalog.byteLength / 10;
const positions = new Float32Array(count * 3);
const magnitudes = new Float32Array(count);
const colours = new Float32Array(count);
const phases = new Float32Array(count);
const catalogStars = [];
for (let i = 0; i < count; i++) {
  const offset = i * 10;
  const hr = catalog.getUint16(offset, true);
  const ra = (catalog.getUint16(offset + 2, true) / 65535) * TAU;
  const dec = (catalog.getInt16(offset + 4, true) / 360) * DEG;
  positions[i * 3] = Math.cos(dec) * Math.cos(ra);
  positions[i * 3 + 1] = Math.cos(dec) * Math.sin(ra);
  positions[i * 3 + 2] = Math.sin(dec);
  magnitudes[i] = catalog.getInt16(offset + 6, true) / 100;
  colours[i] = catalog.getInt16(offset + 8, true) / 100;
  phases[i] = ((Math.imul(hr, 2654435761) >>> 0) / 4294967296) * TAU;
  const d = i * 4;
  const letter = designationData.getUint8(d);
  const component = designationData.getUint8(d + 1);
  const flamsteed = designationData.getUint8(d + 2);
  const constellation = CONSTELLATIONS[designationData.getUint8(d + 3)];
  const designation = letter
    ? `${BAYER_LETTERS[letter]}${component ? ` ${component}` : ""} ${constellation}`
    : flamsteed
      ? `${flamsteed} ${constellation}`
      : `HR ${hr}`;
  catalogStars.push({
    id: `star-${hr}`,
    name: STAR_NAMES[hr] || designation,
    designation,
    named: Boolean(STAR_NAMES[hr]),
    mag: catalog.getInt16(offset + 6, true) / 100,
  });
}
const zoneBytes = bytes(ZONE_COORDS);
const zones = new Map();
let previousZone = "";
ZONE_NAMES.split("\n").forEach((row, i) => {
  const name = previousZone.slice(0, parseInt(row[0], 36)) + row.slice(1);
  zones.set(name, [
    zoneBytes.getInt16(i * 4, true) / 100,
    zoneBytes.getInt16(i * 4 + 2, true) / 100,
  ]);
  previousZone = name;
});

const skyVertex = `
  varying vec3 vDirection;
  void main() {
    vDirection = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const skyFragment = `
  uniform vec3 uTop;
  uniform vec3 uMid;
  uniform vec3 uLow;
  uniform vec3 uHaze;
  uniform vec3 uGlow;
  uniform vec3 uEmber;
  uniform vec3 uEmberDir;
  uniform float uTime;
  varying vec3 vDirection;
  float hash(vec3 p) {
    return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453);
  }
  float noise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x),
                   mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
                   mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  void main() {
    vec3 direction = normalize(vDirection);
    float elevation = max(direction.y, 0.0);
    // Confine the luminous marine haze to the first few degrees of altitude.
    vec3 color = mix(uHaze, uLow * 0.48, smoothstep(0.0, 0.105, elevation));
    color = mix(color, uMid * 0.70, smoothstep(0.09, 0.32, elevation));
    color = mix(color, uTop, smoothstep(0.35, 0.95, elevation));
    float horizonMask = smoothstep(0.0, 0.012, elevation);
    float band = exp(-pow((elevation - 0.025) / 0.025, 2.0)) * horizonMask;
    color += uGlow * band * 0.08;
    float bearing = atan(direction.x * uEmberDir.z - direction.z * uEmberDir.x,
                         dot(direction.xz, uEmberDir.xz) + 0.000001);
    // Overlapping distant fire fronts, rather than one sunset-shaped band.
    float lobeA = 0.65 * exp(-pow((bearing + 0.045) / 0.21, 2.0) - pow(elevation / 0.036, 2.0));
    float lobeB = 0.27 * exp(-pow((bearing - 0.09) / 0.13, 2.0) - pow(elevation / 0.026, 2.0));
    float lobeC = 0.17 * exp(-pow((bearing + 0.12) / 0.095, 2.0) - pow(elevation / 0.022, 2.0));
    float warmth = (lobeA + lobeB + lobeC) * horizonMask;
    float skirt = 0.025 * exp(-pow(bearing / 0.34, 2.0) - pow(elevation / 0.055, 2.0)) * horizonMask;
    float drift = sin(uTime * 0.047) * 0.009;
    float smokeA = exp(-pow((bearing + 0.065 + elevation * 0.65 - drift) / (0.016 + elevation * 0.20), 2.0));
    float smokeB = exp(-pow((bearing - 0.085 + elevation * 0.40 - drift * 0.7) / (0.012 + elevation * 0.16), 2.0));
    float smoke = (smokeA * 0.38 + smokeB * 0.28) * smoothstep(0.014, 0.045, elevation) * exp(-elevation / 0.13);
    smoke *= 0.75 + 0.25 * noise(vec3(bearing * 24.0, elevation * 38.0, uTime * 0.018));
    float heat = clamp((lobeA + lobeB + lobeC) / 0.82, 0.0, 1.0) * exp(-elevation / 0.08);
    vec3 fireColor = uEmber * vec3(1.0, mix(0.20, 1.15, heat) * (1.0 - smoke * 0.45), 0.015);
    float fireFlicker = 1.0 + 0.025 * sin(uTime * 1.17) + 0.012 * sin(uTime * 2.03 + 0.7);
    // Smoke absorbs the blue haze locally; the fire itself remains additive.
    float absorption = smoothstep(0.001, 0.08, warmth + skirt);
    color *= vec3(1.0, 1.0 - absorption * 0.42, 1.0 - absorption * 0.97);
    color *= 1.0 - smoke * 0.16;
    color += fireColor * (warmth * 0.62 + skirt) * (1.0 - smoke * 0.35) * fireFlicker;
    float relief = noise(direction * vec3(5.0, 12.0, 5.0)) - 0.5;
    color *= 1.0 + relief * 0.055 * smoothstep(0.0, 0.08, elevation);
    gl_FragColor = vec4(color, 1.0);
  }
`;
const starVertex = `
  attribute float magnitude;
  attribute float bv;
  attribute float phase;
  uniform float uPixelRatio;
  uniform float uTime;
  varying vec3 vColor;
  varying float vEnergy;
  varying float vOpacity;
  varying float vSpikes;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    // Translation is the camera, so this direction is the horizon altitude.
    float altitude = normalize(mat3(modelMatrix) * position).y;
    float visible = smoothstep(0.0087265, 0.035, altitude);
    float airmass = 1.0 / max(altitude + 0.035, 0.035);
    float transmission = exp(-0.045 * (airmass - 1.0));
    float flux = pow(10.0, -0.4 * magnitude);
    // Compress real flux separately for bright cores and the naked-eye floor.
    float brightEnergy = min(3.8, 0.95 * pow(flux / 0.15848932, 0.60));
    float middleEnergy = 0.95 * pow(flux / 0.15848932, 0.45);
    float faintEnergy = 0.40 * pow(flux / 0.02511886, 0.50);
    float energy = magnitude < 2.0 ? brightEnergy : mix(middleEnergy, faintEnergy, smoothstep(3.5, 4.0, magnitude));
    float low = pow(1.0 - max(altitude, 0.0), 3.0);
    float bright = 1.0 - smoothstep(-1.5, 4.5, magnitude);
    float oscillation = sin(uTime * 14.45 + phase) * 0.65 + sin(uTime * 23.31 + phase * 3.7) * 0.35;
    float flicker = 1.0 + oscillation * (0.12 + low * 0.34) * (0.8 + bright * 0.2);
    // B-V interpolates linear palette colours, not display-encoded RGB.
    vec3 cool = vec3(${new THREE.Color(PALETTE.foam).toArray().join(",")});
    vec3 warm = vec3(${new THREE.Color(PALETTE.ember).toArray().join(",")});
    vec3 neutral = vec3(${new THREE.Color(PALETTE.flash).toArray().join(",")});
    vColor = mix(cool, neutral, smoothstep(-0.25, 0.65, bv));
    vColor = mix(vColor, warm, smoothstep(0.6, 1.9, bv) * 0.55);
    vColor = mix(vColor, warm, min(0.23, (1.0 - transmission) * 0.23));
    vColor *= vec3(1.0 + low * 0.10 * sin(uTime * 17.17 + phase), 1.0, 1.0 + low * 0.10 * sin(uTime * 21.43 + phase));
    vEnergy = energy * transmission * visible * flicker;
    vOpacity = mix(1.0, 0.25, smoothstep(5.0, 6.0, magnitude));
    vSpikes = (1.0 - smoothstep(0.0, 1.0, magnitude)) * 0.10;
    float faintCore = mix(1.4, 1.1, clamp(magnitude - 4.0, 0.0, 1.0));
    float middleCore = mix(2.2, 1.6, clamp((magnitude - 2.0) / 1.5, 0.0, 1.0));
    float coreSize = mix(middleCore, faintCore, smoothstep(3.5, 4.0, magnitude));
    float brightCore = mix(3.5, 2.5, clamp((magnitude + 1.5) / 3.0, 0.0, 1.0));
    coreSize = mix(brightCore, coreSize, smoothstep(1.5, 2.0, magnitude));
    // The sprite is three core FWHMs wide, leaving room for a soft halo.
    gl_PointSize = max(1.1, coreSize) * 3.0 * uPixelRatio;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;
const starFragment = `
  varying vec3 vColor;
  varying float vEnergy;
  varying float vOpacity;
  varying float vSpikes;
  void main() {
    vec2 p = (gl_PointCoord - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0 || vEnergy < 0.0001) discard;
    float core = exp(-r * r * 6.238325);
    float halo = exp(-r * r * 2.2) * 0.06;
    float spikes = (exp(-abs(p.x) * 65.0 - abs(p.y) * 3.0) + exp(-abs(p.y) * 65.0 - abs(p.x) * 3.0)) * vSpikes;
    float disc = (core + halo + spikes) * (1.0 - smoothstep(0.78, 1.0, r));
    gl_FragColor = vec4(vColor * vEnergy * disc, vOpacity);
  }
`;

export function createSky(world) {
  let zone;
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    // Some embedded browsers omit Intl's zone database entirely.
  }
  const observer = zones.get(zone);
  const latitude = observer ? observer[0] : 38;
  const longitude = observer
    ? observer[1]
    : -new Date().getTimezoneOffset() / 4;
  const latitudeRadians = latitude * DEG;
  const facing = latitude < 0 ? "N" : "S";
  const timeUniform = { value: 0 };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(STAGE.far * 0.92, 48, 24),
    new THREE.ShaderMaterial({
      vertexShader: skyVertex,
      fragmentShader: skyFragment,
      uniforms: {
        uTop: { value: new THREE.Color(PALETTE.skyTop) },
        uMid: { value: new THREE.Color(PALETTE.skyMid) },
        uLow: { value: new THREE.Color(PALETTE.skyLow) },
        uHaze: { value: new THREE.Color(PALETTE.haze) },
        uGlow: { value: new THREE.Color(PALETTE.horizonGlow) },
        uEmber: { value: new THREE.Color(PALETTE.ember) },
        uEmberDir: { value: new THREE.Vector3(...STAGE.emberDir).normalize() },
        uTime: timeUniform,
      },
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
      fog: false,
    }),
  );
  sky.renderOrder = -100;
  sky.frustumCulled = false;
  world.scene.add(sky);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("magnitude", new THREE.BufferAttribute(magnitudes, 1));
  geometry.setAttribute("bv", new THREE.BufferAttribute(colours, 1));
  geometry.setAttribute("phase", new THREE.BufferAttribute(phases, 1));
  const uniforms = {
    uPixelRatio: { value: world.renderer.getPixelRatio() },
    uTime: timeUniform,
  };
  const cloud = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      vertexShader: starVertex,
      fragmentShader: starFragment,
      uniforms,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      fog: false,
    }),
  );
  cloud.renderOrder = -90;
  cloud.frustumCulled = false;
  const equatorial = new THREE.Group();
  equatorial.scale.setScalar(STAGE.far * 0.8);
  equatorial.add(cloud);
  world.scene.add(equatorial);

  const rotation = new THREE.Matrix4();
  const viewProjection = new THREE.Matrix4();
  const frustum = new THREE.Frustum();
  const direction = new THREE.Vector3();
  const projected = new THREE.Vector3();
  const candidates = [];
  const visible = [];
  const reports = [];
  const stars = catalogStars.map((metadata, index) => ({
    direction: new THREE.Vector3().fromArray(positions, index * 3),
    local: new THREE.Vector3(),
    named: metadata.named,
    index,
    energy: 0,
    scintillation: 0,
    reportedFrame: -1,
    first: -1,
    contact: {
      id: metadata.id,
      kind: "star",
      name: metadata.name,
      designation: metadata.designation,
      hover: false,
      mag: metadata.mag,
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      radius: 0,
      age: 0,
    },
  }));
  let pointerX = null;
  let pointerY = 0;
  let hovered = null;
  let frame = 0;

  function hover(x, y) {
    pointerX = Number.isFinite(x) && Number.isFinite(y) ? x : null;
    pointerY = pointerX === null ? 0 : y;
  }
  let nextOrientation = 0;
  let captionText = "";

  function update(current) {
    const now = Date.now();
    if (now >= nextOrientation) {
      const lst = wrap(gmst(now) + longitude * DEG);
      equatorialToWorldRotation(latitudeRadians, lst, rotation);
      equatorial.quaternion.setFromRotationMatrix(rotation);
      candidates.length = 0;
      visible.length = 0;
      for (let i = 0; i < stars.length; i++) {
        const star = stars[i];
        star.local.copy(star.direction).applyMatrix4(rotation);
        const altitude = star.local.y;
        if (star.named && altitude > Math.sin(8 * DEG)) candidates.push(star);
        if (altitude <= 0.0087265) continue;
        // Mirror the shader's visibility floor, not the named-label cutoff.
        const magnitude = magnitudes[i];
        const flux = Math.pow(10, -0.4 * magnitude);
        const brightEnergy = Math.min(
          3.8,
          0.95 * Math.pow(flux / 0.15848932, 0.6),
        );
        const middleEnergy = 0.95 * Math.pow(flux / 0.15848932, 0.45);
        const faintEnergy = 0.4 * Math.pow(flux / 0.02511886, 0.5);
        const blend = smoothstep(3.5, 4.0, magnitude);
        const energy =
          magnitude < 2
            ? brightEnergy
            : middleEnergy + (faintEnergy - middleEnergy) * blend;
        const transmission = Math.exp(
          -0.045 * (1 / Math.max(altitude + 0.035, 0.035) - 1),
        );
        star.energy =
          energy * transmission * smoothstep(0.0087265, 0.035, altitude);
        const low = Math.pow(1 - Math.max(altitude, 0), 3);
        const bright = 1 - smoothstep(-1.5, 4.5, magnitude);
        star.scintillation = (0.12 + low * 0.34) * (0.8 + bright * 0.2);
        visible.push(star);
      }
      const minutes = Math.floor((lst / TAU) * 1440) % 1440;
      captionText = `SKY ${Math.abs(latitude).toFixed(1)}${latitude < 0 ? "S" : "N"} ${Math.abs(longitude).toFixed(1)}${longitude < 0 ? "W" : "E"}  LST ${String(Math.floor(minutes / 60)).padStart(2, "0")}h${String(minutes % 60).padStart(2, "0")}m  FACING ${facing}`;
      nextOrientation = current.reduced ? Infinity : now + 5000;
    }
    sky.position.copy(current.camera.position);
    equatorial.position.copy(current.camera.position);
    uniforms.uPixelRatio.value = current.renderer.getPixelRatio();
    uniforms.uTime.value = current.reduced ? 0 : current.t;
    // Camera sway and resizing can change the frustum between sidereal updates.
    current.camera.updateMatrixWorld();
    viewProjection.multiplyMatrices(
      current.camera.projectionMatrix,
      current.camera.matrixWorldInverse,
    );
    frustum.setFromProjectionMatrix(viewProjection);
    reports.length = 0;
    frame++;
    if (hovered) hovered.contact.hover = false;
    hovered = null;
    for (let i = 0; i < candidates.length; i++) {
      const star = candidates[i];
      direction
        .copy(star.local)
        .multiplyScalar(STAGE.far * 0.8)
        .add(current.camera.position);
      star.contact.position.copy(direction);
      if (!frustum.containsPoint(direction)) continue;
      if (star.first < 0) star.first = current.t;
      star.contact.age = current.t - star.first;
      star.reportedFrame = frame;
      reports.push(star.contact);
    }
    if (pointerX !== null) {
      let bestScore = Infinity;
      for (let i = 0; i < visible.length; i++) {
        const star = visible[i];
        direction
          .copy(star.local)
          .multiplyScalar(STAGE.far * 0.8)
          .add(current.camera.position);
        if (!frustum.containsPoint(direction)) continue;
        projected.copy(direction).applyMatrix4(viewProjection);
        const dx = (projected.x * 0.5 + 0.5) * current.w - pointerX;
        const dy = (0.5 - projected.y * 0.5) * current.h - pointerY;
        const distanceSquared = dx * dx + dy * dy;
        if (distanceSquared > 256) continue;
        const phase = phases[star.index];
        const time = uniforms.uTime.value;
        const oscillation =
          Math.sin(time * 14.45 + phase) * 0.65 +
          Math.sin(time * 23.31 + phase * 3.7) * 0.35;
        if (star.energy * (1 + oscillation * star.scintillation) < 0.0001)
          continue;
        // A bright neighbour can win at 5px, but cannot steal a direct hit at 14px.
        const score = distanceSquared + Math.max(0, star.contact.mag) * 12;
        if (score < bestScore) {
          bestScore = score;
          hovered = star;
        }
      }
      if (hovered) {
        const contact = hovered.contact;
        contact.hover = true;
        if (hovered.reportedFrame !== frame) {
          contact.position
            .copy(hovered.local)
            .multiplyScalar(STAGE.far * 0.8)
            .add(current.camera.position);
          if (hovered.first < 0) hovered.first = current.t;
          contact.age = current.t - hovered.first;
          reports.push(contact);
        }
      }
    }
  }
  update(world);
  return { update, hover, contacts: () => reports, caption: () => captionText };
}
