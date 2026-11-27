import * as THREE from "three";
import { PALETTE, STAGE } from "./core.js";

// A height field, rather than horizontally displaced Gerstner waves, lets every
// hull sample exactly the same surface without an iterative inverse mapping.
const WAVES = [
  [0.18, 0.983666, 112, 2.6, 0.73],
  [-0.32, 0.947418, 78, 1.85, 0.91],
  [0.49, 0.871722, 137, 1.5, 0.64],
  [-0.68, 0.733212, 24, 0.38, 1.63],
  [0.83, 0.557763, 13, 0.19, 2.18],
  [-0.12, 0.992774, 7.8, 0.1, 2.81],
];
const WAVE_DATA = WAVES.map(
  ([x, z, wavelength, amplitude]) =>
    new THREE.Vector4(x, z, (2 * Math.PI) / wavelength, amplitude),
);
const SPEEDS = WAVES.map((wave) => wave[4]);
const smooth = (a, b, v) => {
  const f = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return f * f * (3 - 2 * f);
};
const envelope = (t) => 0.92 + 0.06 * Math.sin(t * 0.19);
// Shoaling breaks the coherent long-wave heave before it reaches the beach.
const fade = (z) =>
  (0.12 + 0.88 * smooth(48, 115, -z)) * (1 - smooth(700, 2600, -z));

function height(x, z, t) {
  let y = 0;
  for (let i = 0; i < WAVE_DATA.length; i++) {
    const w = WAVE_DATA[i];
    const p = (x * w.x + z * w.y) * w.z - t * SPEEDS[i] + i * 1.71;
    y += w.w * (Math.sin(p) - 0.22 * Math.cos(2 * p));
  }
  return y * envelope(t) * fade(z);
}

function normal(x, z, t, out) {
  let y = 0;
  let dx = 0;
  let dz = 0;
  for (let i = 0; i < WAVE_DATA.length; i++) {
    const w = WAVE_DATA[i];
    const p = (x * w.x + z * w.y) * w.z - t * SPEEDS[i] + i * 1.71;
    const slope = w.w * w.z * (Math.cos(p) + 0.44 * Math.sin(2 * p));
    y += w.w * (Math.sin(p) - 0.22 * Math.cos(2 * p));
    dx += slope * w.x;
    dz += slope * w.y;
  }
  const f = fade(z);
  const u = Math.max(0, Math.min(1, (-z - 700) / 1900));
  const shore = Math.max(0, Math.min(1, (-z - 48) / 67));
  const df =
    ((0.12 + 0.88 * smooth(48, 115, -z)) * 6 * u * (1 - u)) / 1900 -
    ((1 - smooth(700, 2600, -z)) * 0.88 * 6 * shore * (1 - shore)) / 67;
  const set = envelope(t);
  return out.set(-dx * set * f, 1, -(dz * f + y * df) * set).normalize();
}

function jumpMounds(x, d, ridge) {
  const cell = Math.floor((x + 7) / 18);
  let lift = 0;
  for (let i = cell - 1; i <= cell + 1; i++) {
    const center = -7 + i * 18 + 0.45 * Math.sin(i * 2.17);
    const offset = x - center;
    const radius = Math.abs(offset);
    if (radius >= 8.2) continue;
    const amplitude = 1.11 + 0.025 * Math.sin(i * 1.43);
    lift +=
      amplitude *
      Math.exp(-0.5 * (offset / 2.35) ** 2) *
      (1 - smooth(6.5, 8.2, radius));
  }
  return (
    lift *
    Math.exp(-0.5 * ((d - ridge) / 3) ** 2) *
    smooth(0, 12, d) *
    (1 - smooth(32, 48, d))
  );
}

function ground(x, z) {
  const d = -z;
  const ridge =
    STAGE.ridgeDist -
    2.5 +
    1.3 * Math.sin(x * 0.035) +
    0.5 * Math.sin(x * 0.13);
  const lip = Math.pow(0.5 + 0.5 * Math.sin(x * 0.21), 12) * 0.15;
  const crest = STAGE.ridgeY - 0.75 + 0.45 * Math.sin(x * 0.052) + lip;
  if (d < 0) return STAGE.eye[1] - 1.8 + 0.3 * (Math.cos(d * 0.06) - 1);
  const mound = jumpMounds(x, d, ridge);
  if (d < 12)
    return (
      THREE.MathUtils.lerp(STAGE.eye[1] - 1.8, 6.1, smooth(0, 12, d)) + mound
    );
  if (d < ridge)
    return THREE.MathUtils.lerp(6.1, crest, smooth(12, ridge, d)) + mound;
  if (d < 36)
    return THREE.MathUtils.lerp(crest, 0.5, smooth(ridge, 36, d)) + mound;
  if (d < 48) return THREE.MathUtils.lerp(0.5, -2, smooth(36, 48, d)) + mound;
  return -2 - 12 * (1 - Math.exp(-(((d - 48) / 95) ** 2)));
}

const vertexShader = `
  uniform vec4 waves[6];
  uniform float speeds[6];
  uniform float time;
  attribute vec3 barycentric;
  varying vec3 vPosition;
  varying vec3 vBarycentric;
  varying float vHeight;
  void main() {
    vec3 p = position;
    float h = 0.0;
    for (int i = 0; i < 6; i++) {
      float phase = dot(p.xz, waves[i].xy) * waves[i].z - time * speeds[i] + float(i) * 1.71;
      h += waves[i].w * (sin(phase) - 0.22 * cos(2.0 * phase));
    }
    p.y = h * (0.92 + 0.06 * sin(time * 0.19))
      * (0.12 + 0.88 * smoothstep(48.0, 115.0, -p.z))
      * (1.0 - smoothstep(700.0, 2600.0, -p.z));
    vPosition = p;
    vHeight = p.y;
    vBarycentric = barycentric;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const fragmentShader = `
  uniform vec3 nearColor, midColor, crestColor, foamColor;
  uniform vec3 skyColor, hazeColor, horizonColor, emberColor, flashColor;
  uniform vec3 emberDirection, flashPosition;
  uniform float flashIntensity;
  varying vec3 vPosition;
  varying vec3 vBarycentric;
  varying float vHeight;
  void main() {
    vec3 n = normalize(cross(dFdx(vPosition), dFdy(vPosition)));
    if (n.y < 0.0) n = -n;
    vec3 view = normalize(cameraPosition - vPosition);
    vec3 reflected = reflect(-view, n);
    float distanceToEye = length(cameraPosition - vPosition);
    float fresnel = 0.025 + 0.975 * pow(1.0 - max(dot(n, view), 0.0), 4.0);
    float grazing = pow(1.0 - abs(reflected.y), 3.0);
    vec3 sky = mix(skyColor, hazeColor, grazing);
    sky += horizonColor * grazing * 0.22;
    // Shoaling reduces displacement, not the readability of the water's skin.
    float nearField = 1.0 - smoothstep(95.0, 185.0, distanceToEye);
    float visibleHeight = vHeight / (0.12 + 0.88 * smoothstep(48.0, 115.0, -vPosition.z));
    float crest = smoothstep(0.4, 4.8, visibleHeight);
    float steep = 1.0 - n.y;
    float horizonFacing = max(dot(n, emberDirection), 0.0);
    float relief = smoothstep(-2.4, 3.6, vHeight) * (0.2 + 0.8 * smoothstep(-0.12, 0.3, dot(n, emberDirection)));
    vec3 body = mix(nearColor * 0.35, midColor * 1.25, relief);
    vec3 nearBody = mix(nearColor, midColor, clamp(0.28 + visibleHeight * 0.07, 0.0, 1.0));
    body = mix(body, max(nearBody, midColor * 0.35), nearField);
    body += crestColor * crest * (0.035 + 0.16 * horizonFacing);
    float skyRelief = mix(0.35 + 0.65 * relief, 1.0, nearField);
    vec3 color = mix(body, sky * skyRelief, fresnel);
    // Both the reflected ray and its bearing must find the distant fire:
    // isolated near-field facets cannot turn the whole foreground pink.
    float fireRay = pow(max(dot(normalize(vec3(reflected.x, 0.0, reflected.z)), emberDirection), 0.0), 70.0);
    float firePath = pow(max(dot(normalize(vec3(vPosition.x, 0.0, vPosition.z)), emberDirection), 0.0), 55.0);
    float fire = fireRay * firePath * pow(max(0.0, 1.0 - abs(reflected.y)), 5.0)
      * (0.2 + 0.8 * smoothstep(55.0, 200.0, -vPosition.z)) * (0.35 + 0.65 * fresnel);
    // Warm illumination absorbs the blue underneath rather than whitening it.
    color *= vec3(1.0, 1.0 - fire * 0.4, 1.0 - fire * 0.92);
    color += emberColor * vec3(1.0, 1.3, 0.4) * fire * 0.7;
    float foam = smoothstep(0.045, 0.22, steep) * smoothstep(2.1, 5.4, vHeight);
    color = mix(color, foamColor * 0.45, foam * 0.65);
    vec3 edge = smoothstep(vec3(0.0), fwidth(vBarycentric) * 1.05, vBarycentric);
    float wire = 1.0 - min(min(edge.x, edge.y), edge.z);
    float edgeVisibility = max(crest, nearField * (0.25 + 0.75 * crest));
    color += crestColor * wire * edgeVisibility * 0.16 * (1.0 - smoothstep(120.0, 650.0, distanceToEye));
    color = min(color, vec3(0.93));
    vec3 toFlash = flashPosition - vPosition;
    float flashDistance = length(toFlash);
    vec3 halfVector = normalize(toFlash / max(flashDistance, 0.01) + view);
    float glint = pow(max(dot(n, halfVector), 0.0), 220.0);
    vec2 flashBearing = normalize(flashPosition.xz - cameraPosition.xz + vec2(0.0001));
    vec2 waterBearing = normalize(vPosition.xz - cameraPosition.xz);
    float crossPath = waterBearing.x * flashBearing.y - waterBearing.y * flashBearing.x;
    float flashPath = exp(-crossPath * crossPath / 0.003);
    float falloff = 1.0 / (1.0 + flashDistance * flashDistance / 32400.0);
    float specular = glint * flashPath * falloff * flashIntensity;
    vec3 flashTint = mix(emberColor, flashColor, pow(glint, 5.0) * 0.65);
    color += flashTint * specular * 2.45;
    color = mix(color, hazeColor, smoothstep(650.0, 2700.0, distanceToEye));
    gl_FragColor = vec4(color, 1.0);
  }
`;

function waterGeometry() {
  const columns = 256;
  const rows = 280;
  const positions = new Float32Array(columns * rows * 18);
  const barycentric = new Float32Array(positions.length);
  let offset = 0;
  const put = (column, row, corner) => {
    // Keep the entire hull lane dense; spend far fewer rows on the horizon.
    const d =
      row <= 185
        ? 18 + row * 1.2
        : 240 * Math.exp(((row - 185) / 95) * Math.log(4000 / 240));
    positions[offset] = ((column / columns) * 2 - 1) * (d * 1.65 + 40);
    positions[offset + 1] = 0;
    positions[offset + 2] = -d;
    barycentric[offset + corner] = 1;
    offset += 3;
  };
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      put(col, row, 0);
      put(col + 1, row, 1);
      put(col, row + 1, 2);
      put(col + 1, row, 0);
      put(col + 1, row + 1, 1);
      put(col, row + 1, 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute(
    "barycentric",
    new THREE.BufferAttribute(barycentric, 3),
  );
  geometry.computeBoundingSphere();
  return geometry;
}

export function createOcean(world) {
  const uniforms = {
    waves: { value: WAVE_DATA },
    speeds: { value: SPEEDS },
    time: { value: world.t },
    nearColor: { value: new THREE.Color(PALETTE.waveNear) },
    midColor: { value: new THREE.Color(PALETTE.waveMid) },
    crestColor: { value: new THREE.Color(PALETTE.waveCrest) },
    foamColor: { value: new THREE.Color(PALETTE.foam) },
    skyColor: { value: new THREE.Color(PALETTE.skyLow) },
    hazeColor: { value: new THREE.Color(PALETTE.haze) },
    horizonColor: { value: new THREE.Color(PALETTE.horizonGlow) },
    emberColor: { value: new THREE.Color(PALETTE.ember) },
    flashColor: { value: new THREE.Color(PALETTE.flash) },
    emberDirection: { value: new THREE.Vector3(...STAGE.emberDir).normalize() },
    flashPosition: { value: new THREE.Vector3() },
    flashIntensity: { value: 0 },
  };
  const water = new THREE.Mesh(
    waterGeometry(),
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      fog: false,
      side: THREE.DoubleSide,
    }),
  );
  water.frustumCulled = false;
  world.scene.add(water);

  const shoreWidth = Math.max(
    145,
    Math.abs(world.xAt(0, STAGE.waterDist)) + 35,
  );
  const terrain = new THREE.PlaneGeometry(
    shoreWidth * 2,
    76,
    Math.ceil(shoreWidth * 4),
    152,
  );
  terrain.rotateX(-Math.PI / 2);
  const terrainPositions = terrain.attributes.position;
  for (let i = 0; i < terrainPositions.count; i++) {
    const x = terrainPositions.getX(i);
    const z = terrainPositions.getZ(i) - 20;
    terrainPositions.setXYZ(i, x, ground(x, z), z);
  }
  terrain.computeVertexNormals();
  const duneColors = new Float32Array(terrainPositions.count * 3);
  const duneColor = new THREE.Color();
  const sandColor = new THREE.Color(PALETTE.shore);
  const rimColor = new THREE.Color(PALETTE.shoreRim);
  for (let i = 0; i < terrainPositions.count; i++) {
    const x = terrainPositions.getX(i);
    const d = -terrainPositions.getZ(i);
    const ridge =
      STAGE.ridgeDist -
      2.5 +
      1.3 * Math.sin(x * 0.035) +
      0.5 * Math.sin(x * 0.13);
    const crestSheen = Math.exp(-Math.pow((d - ridge) / 3.4, 2));
    const up = Math.max(0, terrain.attributes.normal.getY(i));
    duneColor
      .copy(rimColor)
      .multiplyScalar((0.045 + crestSheen * 0.22) * up * up)
      .add(sandColor);
    duneColor.toArray(duneColors, i * 3);
  }
  terrain.setAttribute("color", new THREE.BufferAttribute(duneColors, 3));
  const shoreMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.06,
    emissive: PALETTE.shoreRim,
    emissiveIntensity: 0.012,
  });
  const shore = new THREE.Mesh(terrain, shoreMaterial);
  world.scene.add(shore);

  const bladePositions = [];
  // Each instance is a whole tuft: narrow tapered ribbons bend outwards.
  for (let blade = 0; blade < 7; blade++) {
    const angle = blade * 2.39996;
    const length = 0.3 + 0.18 * (0.5 + 0.5 * Math.sin(blade * 9.7));
    const bend = 0.08 + 0.11 * (0.5 + 0.5 * Math.cos(blade * 4.3));
    const append = (step, side) => {
      const f = step / 4;
      const width = 0.008 * (1 - f);
      bladePositions.push(
        Math.cos(angle) * bend * f * f - Math.sin(angle) * side * width,
        length * (f - 0.14 * f * f),
        Math.sin(angle) * bend * f * f + Math.cos(angle) * side * width,
      );
    };
    for (let segment = 0; segment < 4; segment++) {
      append(segment, -1);
      append(segment, 1);
      append(segment + 1, -1);
      append(segment, 1);
      append(segment + 1, 1);
      append(segment + 1, -1);
    }
  }
  const tuft = new THREE.BufferGeometry();
  tuft.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(bladePositions, 3),
  );
  tuft.computeVertexNormals();
  const grassMaterial = new THREE.MeshStandardMaterial({
    color: PALETTE.shore,
    roughness: 0.97,
    side: THREE.DoubleSide,
  });
  const grass = new THREE.InstancedMesh(tuft, grassMaterial, 720);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < grass.count; i++) {
    const dense = i < 600;
    const fraction = dense ? i / 600 : (i - 600) / 120;
    const x = (fraction * 2 - 1) * shoreWidth + Math.sin(i * 23.7) * 0.2;
    const ridge =
      STAGE.ridgeDist -
      2.5 +
      1.3 * Math.sin(x * 0.035) +
      0.5 * Math.sin(x * 0.13);
    const z = dense
      ? -ridge + Math.sin(i * 14.6) * 0.85
      : -24 + Math.sin(i * 14.6) * 9;
    dummy.position.set(x, ground(x, z) - 0.015, z);
    dummy.rotation.set(
      Math.sin(i * 3.1) * 0.16,
      i * 2.4,
      Math.cos(i * 7.3) * 0.2,
    );
    dummy.scale.setScalar(1 + 0.1 * (0.5 + 0.5 * Math.sin(i * 12.7)));
    dummy.updateMatrix();
    grass.setMatrixAt(i, dummy.matrix);
  }
  world.scene.add(grass);

  const postGeometry = new THREE.CylinderGeometry(0.055, 0.085, 1.15, 5);
  postGeometry.translate(0, 0.525, 0);
  const posts = new THREE.InstancedMesh(postGeometry, grassMaterial, 3);
  const postX = [-27.4, -9.1, 18.6];
  for (let i = 0; i < postX.length; i++) {
    const x = postX[i];
    const z =
      -(
        STAGE.ridgeDist -
        2.5 +
        1.3 * Math.sin(x * 0.035) +
        0.5 * Math.sin(x * 0.13)
      ) + 0.7;
    dummy.position.set(x, ground(x, z), z);
    dummy.rotation.set(0.07 - i * 0.09, i * 0.9, [-0.14, 0.09, -0.23][i]);
    dummy.scale.set(1, 0.84 + 0.11 * i, 1);
    dummy.updateMatrix();
    posts.setMatrixAt(i, dummy.matrix);
  }
  world.scene.add(posts);

  const beachCount = 340;
  const beachPositions = new Float32Array(beachCount * 3);
  const beachGeometry = new THREE.BufferGeometry();
  beachGeometry.setAttribute(
    "position",
    new THREE.BufferAttribute(beachPositions, 3).setUsage(
      THREE.DynamicDrawUsage,
    ),
  );
  const beach = new THREE.Line(
    beachGeometry,
    new THREE.LineBasicMaterial({
      color: new THREE.Color(PALETTE.foam).multiplyScalar(0.24),
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    }),
  );
  beach.frustumCulled = false;
  world.scene.add(beach);

  const particleCount = 384;
  const sprayPositions = new Float32Array(particleCount * 3);
  const velocities = new Float32Array(particleCount * 3);
  const ages = new Float32Array(particleCount).fill(2);
  const lifetimes = new Float32Array(particleCount);
  const sizes = new Float32Array(particleCount);
  const sprayGeometry = new THREE.BufferGeometry();
  sprayGeometry.setAttribute(
    "position",
    new THREE.BufferAttribute(sprayPositions, 3).setUsage(
      THREE.DynamicDrawUsage,
    ),
  );
  sprayGeometry.setAttribute(
    "strength",
    new THREE.BufferAttribute(sizes, 1).setUsage(THREE.DynamicDrawUsage),
  );
  const spray = new THREE.Points(
    sprayGeometry,
    new THREE.ShaderMaterial({
      uniforms: {
        tint: { value: new THREE.Color(PALETTE.foam).multiplyScalar(1.15) },
        focal: { value: world.focal },
      },
      vertexShader: `attribute float strength; uniform float focal; varying float alpha; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); alpha = strength; gl_PointSize = clamp(focal * 0.8 / max(1.0, -p.z), 1.0, 18.0); gl_Position = projectionMatrix * p; }`,
      fragmentShader: `uniform vec3 tint; varying float alpha; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(tint, alpha * (1.0 - smoothstep(0.15, 1.0, r))); }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    }),
  );
  spray.frustumCulled = false;
  world.scene.add(spray);

  const ringCount = 6;
  const ringSegments = 64;
  const ringPositions = new Float32Array(ringCount * ringSegments * 6);
  const rings = Array.from({ length: ringCount }, () => ({
    x: 0,
    z: 0,
    age: 3,
    strength: 0,
  }));
  const ringGeometry = new THREE.BufferGeometry();
  ringGeometry.setAttribute(
    "position",
    new THREE.BufferAttribute(ringPositions, 3).setUsage(
      THREE.DynamicDrawUsage,
    ),
  );
  const ringColors = new Float32Array(ringPositions.length);
  ringGeometry.setAttribute(
    "color",
    new THREE.BufferAttribute(ringColors, 3).setUsage(THREE.DynamicDrawUsage),
  );
  const foamColor = new THREE.Color(PALETTE.foam).multiplyScalar(0.6);
  const ringLines = new THREE.LineSegments(
    ringGeometry,
    new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  ringLines.frustumCulled = false;
  world.scene.add(ringLines);
  let particleCursor = 0;
  let ringCursor = 0;
  let sceneTime = world.t;

  function splash(x, z, strength) {
    if (world.reduced) return;
    strength = Math.max(0, Math.min(1, strength));
    const count = Math.floor(24 + strength * 72);
    const y = height(x, z, sceneTime);
    for (let j = 0; j < count; j++) {
      const i = particleCursor;
      const p = i * 3;
      particleCursor = (particleCursor + 1) % particleCount;
      const angle = Math.random() * Math.PI * 2;
      const speed = (0.6 + Math.random() * 3.5) * (0.4 + strength);
      sprayPositions[p] = x;
      sprayPositions[p + 1] = y;
      sprayPositions[p + 2] = z;
      velocities[p] = Math.cos(angle) * speed;
      velocities[p + 1] = 3 + Math.random() * 7 * strength;
      velocities[p + 2] = Math.sin(angle) * speed;
      ages[i] = 0;
      lifetimes[i] = 1.1 + Math.random() * 0.5;
      sizes[i] = 0.85;
    }
    const ring = rings[ringCursor];
    ringCursor = (ringCursor + 1) % ringCount;
    ring.x = x;
    ring.z = z;
    ring.age = 0;
    ring.strength = strength;
  }

  function update(current) {
    sceneTime = current.t;
    uniforms.time.value = current.t;
    uniforms.flashPosition.value.copy(current.flash.position);
    uniforms.flashIntensity.value = current.flash.intensity;
    spray.material.uniforms.focal.value =
      current.focal * current.renderer.getPixelRatio();
    for (let i = 0; i < beachCount; i++) {
      const x = ((i / (beachCount - 1)) * 2 - 1) * shoreWidth;
      const z = -39.7 + Math.sin(x * 0.085 + current.t * 0.35) * 0.8;
      const p = i * 3;
      beachPositions[p] = x;
      beachPositions[p + 1] = Math.max(
        ground(x, z) + 0.045,
        height(x, z, current.t) + 0.025,
      );
      beachPositions[p + 2] = z;
    }
    beachGeometry.attributes.position.needsUpdate = true;
    if (current.reduced) return;
    for (let i = 0; i < particleCount; i++) {
      if (ages[i] > lifetimes[i]) {
        sizes[i] = 0;
        continue;
      }
      const p = i * 3;
      ages[i] += current.dt;
      velocities[p + 1] -= 9.81 * current.dt;
      sprayPositions[p] += velocities[p] * current.dt;
      sprayPositions[p + 1] += velocities[p + 1] * current.dt;
      sprayPositions[p + 2] += velocities[p + 2] * current.dt;
      sizes[i] = Math.max(0, 1 - ages[i] / lifetimes[i]) * 0.85;
    }
    sprayGeometry.attributes.position.needsUpdate = true;
    sprayGeometry.attributes.strength.needsUpdate = true;
    for (let i = 0; i < ringCount; i++) {
      const ring = rings[i];
      ring.age += current.dt;
      const alpha = Math.max(0, 1 - ring.age / 2.3);
      const radius = 0.5 + ring.age * (3 + ring.strength * 4);
      for (let j = 0; j < ringSegments * 2; j++) {
        const angle =
          ((Math.floor(j / 2) + (j % 2)) / ringSegments) * Math.PI * 2;
        const p = (i * ringSegments * 2 + j) * 3;
        const x = ring.x + Math.cos(angle) * radius;
        const z = ring.z + Math.sin(angle) * radius;
        ringPositions[p] = x;
        ringPositions[p + 1] =
          alpha > 0 ? height(x, z, current.t) + 0.12 : -100;
        ringPositions[p + 2] = z;
        ringColors[p] = foamColor.r * alpha;
        ringColors[p + 1] = foamColor.g * alpha;
        ringColors[p + 2] = foamColor.b * alpha;
      }
    }
    ringGeometry.attributes.position.needsUpdate = true;
    ringGeometry.attributes.color.needsUpdate = true;
  }

  return { update, height, normal, ground, splash };
}
