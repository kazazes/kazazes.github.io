import * as THREE from "three";
import { PALETTE, STAGE, clamp, rand } from "./core.js";

const PARTICLE_CAP = 720;
const KNOT = 0.514444;
const RAD = Math.PI / 180;
const angle = (v) => Math.atan2(Math.sin(v), Math.cos(v));

function material(color, intensity = 1) {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color).multiplyScalar(intensity),
    roughness: 0.86,
    metalness: 0.12,
  });
}

function mesh(parent, geometry, mat, x = 0, y = 0, z = 0) {
  const part = new THREE.Mesh(geometry, mat);
  part.position.set(x, y, z);
  parent.add(part);
  return part;
}

function yachtBeam(u) {
  return Math.pow(Math.sin(Math.PI * (0.22 + 0.78 * u)), 0.72);
}

function yachtSheer(u) {
  return 0.82 + 0.3 * ((u - 0.32) / 0.68) ** 2;
}

// Elliptical sections narrow into a raked stem; the upper seam closes the deck.
function hull(length, beam, depth, freeboard, yacht = false) {
  const positions = [];
  const indices = [];
  const stations = 20;
  const sections = 12;
  for (let i = 0; i <= stations; i++) {
    const u = i / stations;
    const width =
      beam *
      0.5 *
      (yacht
        ? yachtBeam(u)
        : Math.pow(Math.sin(Math.PI * (0.06 + u * 0.94)), 0.65));
    const sheer = yacht
      ? yachtSheer(u)
      : freeboard + 0.23 * Math.pow(2 * u - 1, 2);
    for (let j = 0; j <= sections; j++) {
      const a = (j / sections) * Math.PI;
      const below = Math.sin(a);
      positions.push(
        Math.cos(a) * width * (yacht ? 1 - below * 0.18 : 1),
        sheer - below * (depth + sheer),
        (u - 0.5) * -length +
          below * (yacht ? 1.15 * u * u - 0.65 * (1 - u) ** 2 : 0.3 * u),
      );
    }
  }
  const stride = sections + 1;
  for (let i = 0; i < stations; i++) {
    for (let j = 0; j < sections; j++) {
      const a = i * stride + j;
      indices.push(a, a + stride, a + 1, a + 1, a + stride, a + stride + 1);
    }
    const a = i * stride;
    indices.push(
      a,
      a + sections,
      a + stride,
      a + sections,
      a + stride + sections,
      a + stride,
    );
  }
  for (let i = 0; i < indices.length; i += 3) {
    const swap = indices[i + 1];
    indices[i + 1] = indices[i + 2];
    indices[i + 2] = swap;
  }
  for (const i of [0, stations]) {
    const a = i * stride;
    for (let j = 1; j < sections - 1; j++) {
      if (i === 0) indices.push(a, a + j + 1, a + j);
      else indices.push(a, a + j, a + j + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function lines(parent, segments, color, opacity = 1) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(segments, 3),
  );
  const rig = new THREE.LineSegments(
    geometry,
    new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
    }),
  );
  parent.add(rig);
  return rig;
}

function sail(a, b, c, belly) {
  const p = [];
  const indices = [];
  const rows = 12;
  for (let i = 0; i <= rows; i++) {
    for (let j = 0; j <= rows - i; j++) {
      const u = i / rows;
      const v = j / rows;
      const w = 1 - u - v;
      p.push(
        a[0] * w + b[0] * u + c[0] * v + belly * 27 * u * v * w,
        a[1] * w + b[1] * u + c[1] * v,
        a[2] * w + b[2] * u + c[2] * v,
      );
    }
  }
  let start = 0;
  for (let i = 0; i < rows; i++) {
    const count = rows - i + 1;
    const next = start + count;
    for (let j = 0; j < count - 1; j++) {
      indices.push(start + j, next + j, start + j + 1);
      if (j < count - 2) indices.push(start + j + 1, next + j, next + j + 1);
    }
    start = next;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function glowMaterial(color, intensity) {
  return new THREE.MeshBasicMaterial({
    color: new THREE.Color(color).multiplyScalar(intensity),
  });
}

function makeSailboat(dark, deck, sailMat, hullMat, trimMat) {
  const root = new THREE.Group();
  root.name = "surface-sailboat";
  root.rotation.order = "YXZ";
  const topsides = hullMat.clone();
  topsides.color
    .set(PALETTE.waveMid)
    .lerp(new THREE.Color(PALETTE.neutral), 0.055);
  topsides.emissive.copy(topsides.color);
  topsides.emissiveIntensity = 0.55;
  const cabinMat = topsides.clone();
  cabinMat.color.multiplyScalar(1.6);
  cabinMat.emissive.copy(cabinMat.color);
  const furledMat = material(PALETTE.neutral, 0.12);
  furledMat.side = THREE.DoubleSide;
  mesh(root, hull(12.6, 3.55, 0.85, 0.82, true), topsides);
  mesh(root, new THREE.BoxGeometry(0.22, 1.7, 2.8), dark, 0, -1.05, 0.5);
  mesh(root, new THREE.BoxGeometry(2.2, 0.64, 4.35), cabinMat, 0, 1.17, 0.5);
  mesh(root, new THREE.BoxGeometry(1.75, 0.07, 1.5), dark, 0, 1.52, 0.6);
  const portGeo = new THREE.BoxGeometry(0.025, 0.16, 0.42);
  const ports = new THREE.InstancedMesh(portGeo, dark, 6);
  const portPose = new THREE.Object3D();
  let portIndex = 0;
  for (const side of [-1, 1])
    for (const z of [-0.85, 0.2, 1.25]) {
      portPose.position.set(side * 1.105, 1.23, z);
      portPose.updateMatrix();
      ports.setMatrixAt(portIndex++, portPose.matrix);
    }
  root.add(ports);
  const cabinGlow = glowMaterial(PALETTE.ember, 0.6);
  mesh(
    root,
    new THREE.BoxGeometry(0.018, 0.1, 0.22),
    cabinGlow,
    -1.125,
    1.23,
    1.25,
  );
  mesh(
    root,
    new THREE.BoxGeometry(0.018, 0.1, 0.22),
    cabinGlow,
    1.125,
    1.23,
    1.25,
  );
  mesh(
    root,
    new THREE.CylinderGeometry(0.115, 0.16, 16, 8),
    deck,
    0,
    8.65,
    -0.85,
  );
  mesh(root, new THREE.BoxGeometry(2.5, 0.14, 0.16), trimMat, 0, 9.2, -0.85);
  const boom = mesh(
    root,
    new THREE.BoxGeometry(0.2, 0.2, 4.5),
    deck,
    0,
    3,
    1.35,
  );
  const railSegments = [];
  for (let i = 0; i < 20; i++) {
    for (const side of [-1, 1]) {
      for (const u of [i / 20, (i + 1) / 20]) {
        railSegments.push(
          side * 1.775 * yachtBeam(u),
          yachtSheer(u) + 0.025,
          (u - 0.5) * -12.6,
        );
      }
    }
  }
  lines(
    root,
    railSegments,
    new THREE.Color(PALETTE.neutral).multiplyScalar(0.24),
    0.48,
  );
  const safetyRails = [];
  for (const stern of [false, true]) {
    let lastX = 0,
      lastY = 0,
      lastZ = 0;
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * Math.PI;
      const x = (stern ? 1.18 : 0.65) * Math.cos(a);
      const z = (stern ? 5.45 : -5.4) + Math.sin(a) * (stern ? 0.4 : -0.75);
      const y = (stern ? 0.9 : 1.12) + 0.55;
      if (i > 0) safetyRails.push(lastX, lastY, lastZ, x, y, z);
      if (i % 4 === 0) safetyRails.push(x, y, z, x, y - 0.55, z);
      lastX = x;
      lastY = y;
      lastZ = z;
    }
  }
  safetyRails.push(
    0,
    16.6,
    -0.85,
    -0.65,
    0.95,
    5.65,
    0,
    16.6,
    -0.85,
    0.65,
    0.95,
    5.65,
  );
  lines(
    root,
    safetyRails,
    new THREE.Color(PALETTE.neutral).multiplyScalar(0.18),
    0.5,
  );
  lines(
    root,
    [
      0, 16.6, -0.85, 0, 0.9, -5.9, 0, 16.6, -0.85, 0, 0.8, 5.1, 0, 16.6, -0.85,
      -1.3, 0.8, 0, 0, 16.6, -0.85, 1.3, 0.8, 0, -1.3, 0.8, 0, -1.25, 9.2,
      -0.85, 1.3, 0.8, 0, 1.25, 9.2, -0.85,
    ],
    PALETTE.shoreRim,
    0.7,
  );
  const deployed = new THREE.Group();
  const mainPivot = new THREE.Group();
  mainPivot.position.z = -0.78;
  const main = mesh(
    mainPivot,
    sail([0, 3.15, 0], [0, 15.5, 0], [0, 3.15, 4.28], 0.7),
    sailMat,
  );
  const jibPivot = new THREE.Group();
  jibPivot.position.z = -5.55;
  const headsail = mesh(
    jibPivot,
    sail([0, 1, 0], [0, 14.7, 4.15], [0, 2, 4.6], 0.35),
    sailMat,
  );
  deployed.add(mainPivot, jibPivot);
  root.add(deployed);
  const vane = new THREE.Group();
  vane.position.set(0, 16.9, -0.85);
  const vaneShape = new THREE.BufferGeometry();
  vaneShape.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [-0.16, 0, 0.65, 0.16, 0, 0.65, 0, 0, -0.65],
      3,
    ),
  );
  const cloth = new THREE.MeshBasicMaterial({
    color: new THREE.Color(PALETTE.neutral).multiplyScalar(0.25),
    side: THREE.DoubleSide,
  });
  mesh(vane, vaneShape, cloth);
  root.add(vane);
  const streamers = new THREE.Group();
  streamers.position.set(0, 6.2, -0.85);
  const streamerGeo = new THREE.PlaneGeometry(0.07, 0.85);
  streamerGeo.rotateX(Math.PI / 2);
  streamerGeo.translate(0, 0, 0.425);
  mesh(streamers, streamerGeo, cloth, -0.8, 0, 0);
  mesh(streamers, streamerGeo, cloth, 0.8, 0.65, 0);
  root.add(streamers);
  const furled = new THREE.Group();
  const mainRoll = mesh(
    furled,
    new THREE.CylinderGeometry(0.13, 0.15, 4.25, 8),
    furledMat,
    0,
    3.2,
    1.25,
  );
  mainRoll.rotation.x = Math.PI / 2;
  const jib = mesh(
    furled,
    new THREE.CylinderGeometry(0.055, 0.08, 16.5, 8),
    furledMat,
    0,
    8.7,
    -3.38,
  );
  jib.rotation.x = 0.31;
  root.add(furled);
  const anchorLight = mesh(
    root,
    new THREE.SphereGeometry(0.12, 6, 4),
    glowMaterial(PALETTE.flash, 5),
    0,
    16.7,
    -0.85,
  );
  const halo = new THREE.Sprite(
    new THREE.ShaderMaterial({
      uniforms: {
        tint: { value: new THREE.Color(PALETTE.flash).multiplyScalar(2.5) },
      },
      vertexShader:
        "varying vec2 vUv; void main(){vUv=uv;vec4 p=modelViewMatrix*vec4(0.,0.,0.,1.);p.xy+=position.xy*vec2(length(modelMatrix[0].xyz),length(modelMatrix[1].xyz));gl_Position=projectionMatrix*p;}",
      fragmentShader:
        "varying vec2 vUv;uniform vec3 tint;void main(){float d=length(vUv-.5)*2.;float a=pow(max(0.,1.-d),3.);gl_FragColor=vec4(tint,a*.35);}",
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  halo.position.copy(anchorLight.position);
  halo.scale.set(2.4, 2.4, 1);
  root.add(halo);
  const red = mesh(
    root,
    new THREE.SphereGeometry(0.085, 6, 4),
    glowMaterial(PALETTE.hostile, 2.2),
    -1.65,
    1,
    -1,
  );
  const green = mesh(
    root,
    red.geometry,
    glowMaterial(PALETTE.friendly, 1.8),
    1.65,
    1,
    -1,
  );
  const rode = lines(
    root,
    [0, 0.8, -5.8, 0, -0.15, -13, 0, -0.15, -13, 0, -3, -22],
    PALETTE.neutral,
    0.16,
  );
  root.userData.phase = "anchored";
  return {
    root,
    deployed,
    furled,
    anchorLight,
    halo,
    red,
    green,
    rode,
    mainPivot,
    jibPivot,
    main,
    headsail,
    boom,
    vane,
    streamers,
  };
}

function makeWake(scene) {
  const cap = 128;
  const history = new Float32Array(cap * 5);
  const position = new Float32Array(cap * 9);
  const alpha = new Float32Array(cap * 3);
  const index = [];
  for (let i = 0; i < cap - 1; i++)
    for (let j = 0; j < 2; j++) {
      const a = i * 3 + j;
      index.push(a, a + 3, a + 1, a + 1, a + 3, a + 4);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(position, 3).setUsage(THREE.DynamicDrawUsage),
  );
  geometry.setAttribute(
    "alpha",
    new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage),
  );
  geometry.setIndex(index);
  const ribbon = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      uniforms: {
        tint: { value: new THREE.Color(PALETTE.foam).multiplyScalar(0.96) },
      },
      vertexShader:
        "attribute float alpha;varying float vAlpha;void main(){vAlpha=alpha;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader:
        "varying float vAlpha;uniform vec3 tint;void main(){gl_FragColor=vec4(tint,vAlpha);}",
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  ribbon.name = "surface-wake";
  ribbon.userData.capacity = cap;
  ribbon.frustumCulled = false;
  scene.add(ribbon);
  let cursor = 0;
  let elapsed = 1;
  function reset() {
    history.fill(0);
    for (let i = 0; i < cap; i++) history[i * 5 + 4] = -100;
    cursor = 0;
    elapsed = 1;
    ribbon.visible = false;
  }
  function update(w, ocean, slot) {
    const yaw = slot.root.rotation.y;
    const sx = Math.sin(yaw),
      cz = Math.cos(yaw);
    const sternX = slot.root.position.x + sx * 3.5;
    const sternZ = slot.root.position.z + cz * 3.5;
    elapsed += w.dt;
    if (slot.active && elapsed >= 0.04) {
      elapsed = 0;
      const p = cursor * 5;
      history[p] = sternX;
      history[p + 1] = sternZ;
      history[p + 2] = cz;
      history[p + 3] = -sx;
      history[p + 4] = w.t;
      cursor = (cursor + 1) % cap;
    }
    let alive = false;
    let oldest = ((cursor + cap - 1) % cap) * 5;
    for (let i = 0; i < cap; i++) {
      const h = ((cursor + i) % cap) * 5;
      if (w.t - history[h + 4] < 4) {
        oldest = h;
        break;
      }
    }
    for (let i = 0; i < cap; i++) {
      const h = ((cursor + i) % cap) * 5;
      const age = Math.max(0, w.t - history[h + 4]);
      const source = age < 4 ? h : oldest;
      const newest = i === cap - 1 && slot.active;
      const x = newest ? sternX : history[source];
      const z = newest ? sternZ : history[source + 1];
      const width = 0.65 + Math.min(age, 4) * 0.8;
      const fade = age < 4 ? Math.pow(1 - age / 4, 1.3) * 0.9 : 0;
      if (fade > 0) alive = true;
      for (let j = 0; j < 3; j++) {
        const v = (i * 3 + j) * 3;
        const offset = (j - 1) * width;
        const px = x + history[source + 2] * offset;
        const pz = z + history[source + 3] * offset;
        position[v] = px;
        position[v + 1] = ocean.height(px, pz, w.t) + 0.11;
        position[v + 2] = pz;
        alpha[i * 3 + j] = j === 1 ? fade : 0;
      }
    }
    ribbon.visible = alive && !w.reduced;
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.alpha.needsUpdate = true;
  }
  reset();
  return { reset, update };
}

function makeParticles(scene) {
  const positions = new Float32Array(PARTICLE_CAP * 3);
  const colors = new Float32Array(PARTICLE_CAP * 3);
  const sizes = new Float32Array(PARTICLE_CAP);
  const alpha = new Float32Array(PARTICLE_CAP);
  const life = new Float32Array(PARTICLE_CAP);
  const duration = new Float32Array(PARTICLE_CAP);
  const velocities = new Float32Array(PARTICLE_CAP * 3);
  const types = new Uint8Array(PARTICLE_CAP);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage),
  );
  geometry.setAttribute(
    "tint",
    new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage),
  );
  geometry.setAttribute(
    "size",
    new THREE.BufferAttribute(sizes, 1).setUsage(THREE.DynamicDrawUsage),
  );
  geometry.setAttribute(
    "alpha",
    new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage),
  );
  const uniforms = { focal: { value: 800 } };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader:
      "attribute vec3 tint;attribute float size;attribute float alpha;uniform float focal;varying vec3 vTint;varying float vAlpha;void main(){vTint=tint;vAlpha=alpha;vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;gl_PointSize=clamp(size*focal/max(1.,-p.z),1.,54.);}",
    fragmentShader:
      "varying vec3 vTint;varying float vAlpha;void main(){float r=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(vTint,vAlpha*pow(max(0.,1.-r*r),2.));}",
  });
  const points = new THREE.Points(geometry, mat);
  points.name = "surface-particles";
  points.frustumCulled = false;
  scene.add(points);
  const foam = new THREE.Color(PALETTE.foam).multiplyScalar(0.45);
  const sand = new THREE.Color(PALETTE.shoreRim).multiplyScalar(0.55);
  let cursor = 0;
  function emit(x, y, z, vx, vy, vz, size, seconds, type) {
    const i = cursor;
    cursor = (cursor + 1) % PARTICLE_CAP;
    const p = i * 3;
    positions[p] = x;
    positions[p + 1] = y;
    positions[p + 2] = z;
    velocities[p] = vx;
    velocities[p + 1] = vy;
    velocities[p + 2] = vz;
    sizes[i] = size;
    duration[i] = life[i] = seconds;
    types[i] = type;
    const c = type === 2 ? sand : foam;
    colors[p] = c.r;
    colors[p + 1] = c.g;
    colors[p + 2] = c.b;
  }
  function update(world, ocean) {
    uniforms.focal.value =
      world.focal * Math.min(2, world.renderer?.getPixelRatio?.() || 1);
    for (let i = 0; i < PARTICLE_CAP; i++) {
      if (life[i] <= 0) {
        alpha[i] = 0;
        continue;
      }
      life[i] -= world.dt;
      const p = i * 3;
      positions[p] += velocities[p] * world.dt;
      positions[p + 2] += velocities[p + 2] * world.dt;
      if (types[i] === 0)
        positions[p + 1] =
          ocean.height(positions[p], positions[p + 2], world.t) + 0.08;
      else {
        velocities[p + 1] -= (types[i] === 2 ? 2 : 9.81) * world.dt;
        positions[p + 1] += velocities[p + 1] * world.dt;
        if (
          types[i] === 1 &&
          positions[p + 1] <
            ocean.height(positions[p], positions[p + 2], world.t)
        )
          life[i] = 0;
      }
      alpha[i] =
        Math.max(0, life[i] / duration[i]) * (types[i] === 2 ? 0.17 : 0.43);
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.tint.needsUpdate = true;
    geometry.attributes.size.needsUpdate = true;
    geometry.attributes.alpha.needsUpdate = true;
    points.userData.capacity = PARTICLE_CAP;
  }
  return { emit, update };
}

function contact(id, kind, radius) {
  return {
    id,
    kind,
    radius,
    position: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    age: 0,
  };
}

/** Everything touching the shore or sea owns a bounded, reusable slot. */
export function createSurface(world, { ocean }) {
  const dark = material(PALETTE.shore);
  const deck = material(PALETTE.shoreRim, 0.65);
  const hullMat = material(PALETTE.shoreRim, 1.1);
  hullMat.emissive.set(PALETTE.shoreRim);
  hullMat.emissiveIntensity = 0.2;
  const trimMat = material(PALETTE.neutral, 0.28);
  const sailMat = material(PALETTE.neutral, 0.38);
  sailMat.emissive.copy(sailMat.color);
  sailMat.emissiveIntensity = 0.28;
  sailMat.side = THREE.DoubleSide;
  const sailboat = makeSailboat(dark, deck, sailMat, hullMat, trimMat);
  world.scene.add(sailboat.root);
  const particles = makeParticles(world.scene);
  const normal = new THREE.Vector3();
  const previous = new THREE.Vector3();
  const sailContact = contact("surface-cruiser", "sailboat", 12);
  const contacts = [];
  let sailDistance = rand(...STAGE.sailDist);
  sailboat.root.position.set(
    world.xAt(rand(0.15, 0.5), sailDistance),
    0,
    -sailDistance,
  );
  // Air velocity is a world-space vector, not a compass "from" bearing:
  // positive Z always blows from the sea toward the camera and the shore.
  const windVelocity = new THREE.Vector3();
  function updateWind(t) {
    const bearing =
      25 * RAD + 4 * RAD * Math.sin(t / 8.5) + RAD * Math.sin(t / 6);
    const speed = (17 + 2 * Math.sin(t / 13) + 0.9 * Math.sin(t / 4.7)) * KNOT;
    windVelocity.set(Math.sin(bearing) * speed, 0, Math.cos(bearing) * speed);
  }
  const windHeading = () => Math.atan2(windVelocity.x, windVelocity.z);
  const windStrength = () => windVelocity.length() / KNOT;
  updateWind(world.t);
  const chooseTide = () => rand(55, 75) * RAD * (Math.random() < 0.5 ? -1 : 1);
  let tideBearing = chooseTide();
  const tideHeading = (t) => tideBearing + 12 * RAD * Math.sin(t * 0.12);
  const initialYaw = tideHeading(world.t);
  const boat = {
    phase: "anchored",
    until: world.t + rand(60, 150),
    yaw: initialYaw,
    pitch: 0,
    roll: 0,
    pv: 0,
    rv: 0,
    y: 0,
    yv: 0,
    dir: 1,
    speed: 0,
    wake: 0,
    initialized: false,
    turnRate: 0,
    hoist: 0,
    boomAngle: 0,
    side: 1,
    flog: 0,
    heel: 0,
    assist: 0,
    reachSide: -1,
    rudder: 0,
    sheet: 0,
    controlled: false,
    tackSpeed: 0,
    tackSide: 0,
    tackRudder: 0,
    tackTime: 0,
  };
  const helmState = {
    speed: 0,
    twa: 0,
    trim: 0.5,
    ideal: 0.5,
    drive: 0,
    sails: "irons",
    heel: 0,
    wind: 17,
    turnBack: false,
  };
  let currentWorld = world;
  function confine(w) {
    const p = sailboat.root.position;
    p.z = -clamp(-p.z, 80, 240);
    p.x = clamp(p.x, w.xAt(0.03, -p.z), w.xAt(0.97, -p.z));
    sailDistance = -p.z;
  }
  const helm = {
    engage(on) {
      const w = currentWorld;
      if (w.reduced || on === boat.controlled) return;
      boat.controlled = on;
      boat.rudder = boat.sheet = 0;
      if (on) {
        confine(w);
        sailboat.root.visible = true;
        boat.assist =
          boat.phase === "anchored" || boat.phase === "away" ? 4.5 : 0;
        boat.reachSide =
          sailboat.root.position.x > w.xAt(0.5, -sailboat.root.position.z)
            ? 1
            : -1;
        boat.phase = "helmed";
        helmState.trim = 0.5;
        boat.flog = 0;
      } else {
        confine(w);
        tideBearing = chooseTide();
        boat.phase = "anchoring";
        helmState.turnBack = false;
      }
    },
    engaged: () => boat.controlled,
    input(rudder, sheet) {
      boat.rudder = Number.isFinite(rudder) ? clamp(rudder, -1, 1) : 0;
      boat.sheet = Number.isFinite(sheet) ? clamp(sheet, -1, 1) : 0;
    },
    state: () => helmState,
  };
  const usvs = [];
  const ugvs = [];
  const usvHull = hull(6, 1.9, 0.35, 0.5);
  const usvCabin = new THREE.BoxGeometry(1.3, 0.5, 2.1);
  const sensorPole = new THREE.CylinderGeometry(0.04, 0.05, 1, 5);
  const dome = new THREE.SphereGeometry(0.19, 8, 5);
  const navMat = glowMaterial(PALETTE.friendly, 1.5);
  const navGeo = new THREE.SphereGeometry(0.065, 5, 4);
  for (let i = 0; i < 2; i++) {
    const root = new THREE.Group();
    root.name = `surface-usv-${i}`;
    root.rotation.order = "YXZ";
    root.scale.setScalar(1.2);
    mesh(root, usvHull, hullMat);
    mesh(root, usvCabin, deck, 0, 0.65, 0.5);
    mesh(root, sensorPole, deck, 0, 1.35, 0.5);
    mesh(root, dome, trimMat, 0, 1.9, 0.5);
    mesh(root, new THREE.BoxGeometry(0.9, 0.1, 0.16), deck, 0, 1.65, 0.5);
    lines(
      root,
      [
        -0.75, 0.3, 2.4, -0.8, 0.4, -1.4, -0.8, 0.4, -1.4, -0.1, 0.65, -2.9,
        0.75, 0.3, 2.4, 0.8, 0.4, -1.4, 0.8, 0.4, -1.4, 0.1, 0.65, -2.9,
      ],
      PALETTE.neutral,
      0.33,
    );
    const bowWave = mesh(
      root,
      new THREE.RingGeometry(0.78, 1.02, 18, 1, 0, Math.PI),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(PALETTE.foam).multiplyScalar(0.85),
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
      0,
      0.07,
      -2,
    );
    bowWave.rotation.x = -Math.PI / 2;
    const light = mesh(root, navGeo, navMat, 0, 2.12, 0.5);
    root.visible = false;
    world.scene.add(root);
    usvs.push({
      root,
      light,
      active: false,
      dir: 1,
      speed: 16,
      age: 0,
      vy: 0,
      air: 0,
      distance: 90,
      lane: 0,
      phase: 0,
      wake: 0,
      lastWater: 0,
      lastRise: 0,
      ribbon: makeWake(world.scene),
      bowWave,
      contact: contact(`surface-usv-${i}`, "usv", 4.6),
    });
  }
  const wheelGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.19, 10);
  wheelGeo.rotateZ(Math.PI / 2);
  const chassisGeos = [
    new THREE.BoxGeometry(0.78, 0.18, 1.35),
    new THREE.BoxGeometry(0.84, 0.16, 1.55),
    new THREE.BoxGeometry(0.74, 0.21, 1.2),
  ];
  const ugvMast = new THREE.CylinderGeometry(0.025, 0.035, 0.55, 5);
  const sensorGeo = new THREE.BoxGeometry(0.22, 0.15, 0.17);
  const running = glowMaterial(PALETTE.ember, 1.7);
  const wheelPose = new THREE.Object3D();
  const wheelMat = material(PALETTE.shoreRim, 0.5);
  wheelMat.emissive.set(PALETTE.shoreRim);
  wheelMat.emissiveIntensity = 0.22;
  const rimMat = glowMaterial(PALETTE.shoreRim, 0.65);
  for (let i = 0; i < 3; i++) {
    const root = new THREE.Group();
    root.name = `surface-ugv-${i}`;
    root.rotation.order = "YXZ";
    root.scale.setScalar(0.85);
    const body = new THREE.Group();
    root.add(body);
    mesh(body, chassisGeos[i], hullMat, 0, 0.64, 0);
    mesh(
      body,
      new THREE.BoxGeometry(0.78, 0.018, i === 1 ? 1.55 : 1.3),
      rimMat,
      0,
      0.74,
      0,
    );
    mesh(body, ugvMast, deck, 0, 1.03, -0.2);
    mesh(body, sensorGeo, hullMat, 0, 1.33, -0.2);
    mesh(body, navGeo, running, 0, 0.69, -0.73);
    const wheels = new THREE.InstancedMesh(wheelGeo, wheelMat, 6);
    wheels.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    wheels.frustumCulled = false;
    root.add(wheels);
    root.visible = false;
    world.scene.add(root);
    ugvs.push({
      root,
      body,
      wheels,
      active: false,
      dir: 1,
      speed: 14,
      age: 0,
      vy: 0,
      grounded: true,
      pitch: 0,
      roll: 0,
      squash: 0,
      dust: 0,
      cruiseSpeed: 14,
      vz: 0,
      landingX: Infinity,
      contact: contact(`surface-ugv-${i}`, "ugv", 1.15),
    });
  }
  // Cache a continuous ridge line; only terrain queries at the wheelbase run per tick.
  const ridgeCount = 401;
  const ridgeZ = new Float32Array(ridgeCount);
  const ridgeRaw = new Float32Array(ridgeCount);
  let ridgeLeft = 0;
  let ridgeStep = 1;
  let lastWidth = -1;
  let lastHeight = -1;
  function buildRidge(w) {
    ridgeLeft = w.xAt(-0.4, STAGE.ridgeDist);
    ridgeStep = (w.xAt(1.4, STAGE.ridgeDist) - ridgeLeft) / (ridgeCount - 1);
    for (let i = 0; i < ridgeCount; i++) {
      const x = ridgeLeft + i * ridgeStep;
      let best = -Infinity;
      let zBest = -STAGE.ridgeDist;
      for (let j = 0; j <= 30; j++) {
        const z = -STAGE.ridgeDist - 9 + j * 0.6;
        const y = ocean.ground(x, z);
        if (y > best) {
          best = y;
          zBest = z;
        }
      }
      ridgeRaw[i] = zBest;
    }
    for (let i = 0; i < ridgeCount; i++) {
      ridgeZ[i] =
        (ridgeRaw[Math.max(0, i - 1)] +
          ridgeRaw[i] * 2 +
          ridgeRaw[Math.min(ridgeCount - 1, i + 1)]) *
        0.25;
    }
    lastWidth = w.w;
    lastHeight = w.h;
  }
  function ridge(x) {
    const f = clamp((x - ridgeLeft) / ridgeStep, 0, ridgeCount - 1.001);
    const i = Math.floor(f);
    return ridgeZ[i] + (ridgeZ[i + 1] - ridgeZ[i]) * (f - i);
  }
  let nextUSV = world.t + 3;
  let nextUGV = world.t + 1;
  function spawnUSV(slot, w, dir, distance, delay = 0) {
    slot.active = true;
    slot.root.visible = true;
    slot.dir = dir;
    slot.speed = rand(12, 22);
    slot.age = 0;
    slot.distance = distance;
    slot.lane = -distance;
    slot.phase = rand(0, 6.28);
    slot.vy = 0;
    slot.air = 0;
    slot.wake = 0;
    slot.root.position.set(
      w.xAt(dir > 0 ? -0.12 : 1.12, distance) - dir * delay,
      0,
      -distance,
    );
    slot.lastWater = ocean.height(slot.root.position.x, -distance, w.t);
    slot.lastRise = 0;
    slot.ribbon.reset();
  }
  function spawnUGV(slot, w, dir, delay = 0) {
    slot.active = true;
    slot.root.visible = true;
    slot.dir = dir;
    slot.speed = slot.cruiseSpeed = rand(9, 15);
    slot.age = 0;
    slot.vy = 0;
    slot.vz = 0;
    slot.grounded = true;
    slot.pitch = 0;
    slot.roll = 0;
    slot.squash = 0;
    slot.landingX = Infinity;
    const x = w.xAt(dir > 0 ? -0.15 : 1.15, STAGE.ridgeDist) - dir * delay;
    const z = ridge(x);
    slot.root.position.set(x, ocean.ground(x, z), z);
    slot.vy =
      ((ocean.ground(x + 0.05, z) - ocean.ground(x - 0.05, z)) / 0.1) *
      dir *
      slot.speed;
  }
  function spray(x, y, z, strength, sand = false) {
    for (let i = 0; i < (sand ? 10 : 12); i++)
      particles.emit(
        x + rand(-0.5, 0.5),
        y,
        z + rand(-0.4, 0.4),
        rand(-2, 2),
        rand(1, 4) * strength,
        rand(-1.5, 1.5),
        sand ? rand(0.6, 1.5) : rand(0.12, 0.3),
        sand ? 1.2 : 0.7,
        sand ? 2 : 1,
      );
  }
  function evaluateSails(w) {
    const forwardX = -Math.sin(boat.yaw),
      forwardZ = -Math.cos(boat.yaw);
    const starboardX = Math.cos(boat.yaw),
      starboardZ = -Math.sin(boat.yaw);
    const twa = Math.atan2(
      -(windVelocity.x * starboardX + windVelocity.z * starboardZ),
      -(windVelocity.x * forwardX + windVelocity.z * forwardZ),
    );
    const degrees = Math.abs(twa) / RAD;
    helmState.twa = twa / RAD;
    helmState.wind = windStrength(w.t);
    helmState.ideal =
      degrees <= 90
        ? clamp(0.05 + ((degrees - 45) / 45) * 0.45, 0, 0.5)
        : 0.5 + ((degrees - 90) / 90) * 0.5;
    const error = helmState.trim - helmState.ideal;
    if (degrees < 38) {
      helmState.sails = "irons";
      helmState.drive = 0;
    } else if (error > 0.16) {
      helmState.sails = "luffing";
      helmState.drive = Math.exp(-18 * (error - 0.06) ** 2);
    } else if (error < -0.16) {
      helmState.sails = "stalled";
      helmState.drive = 0.5 + 0.5 * Math.exp(-18 * (error + 0.06) ** 2);
    } else {
      helmState.sails = "good";
      helmState.drive = Math.exp(-3 * error * error);
    }
    if (boat.hoist < 1) helmState.drive *= boat.hoist;
    helmState.speed = boat.speed / KNOT;
    if (boat.flog > 0) helmState.drive *= Math.max(0.3, 1 - boat.flog);
  }
  function updateHelm(w) {
    const root = sailboat.root;
    const dt = w.dt;
    boat.hoist = Math.min(1, boat.hoist + dt / 1.5);
    helmState.trim = clamp(helmState.trim - boat.sheet * dt * 0.5, 0, 1);
    evaluateSails(w);
    const dist = -root.position.z;
    const left = w.xAt(0.07, dist),
      right = w.xAt(0.93, dist);
    if (
      root.position.x < left ||
      root.position.x > right ||
      dist < 86 ||
      dist > 234
    ) {
      helmState.turnBack = true;
    } else if (
      root.position.x > w.xAt(0.17, dist) &&
      root.position.x < w.xAt(0.83, dist) &&
      dist > 102 &&
      dist < 218
    ) {
      helmState.turnBack = false;
    }
    if (boat.tackSpeed > 0) {
      boat.tackTime += dt;
      if (
        Math.abs(boat.rudder) < 0.5 ||
        Math.sign(boat.rudder) !== boat.tackRudder ||
        helmState.twa * boat.tackSide < -45 ||
        boat.tackTime > 7 ||
        helmState.turnBack
      ) {
        boat.tackSpeed = 0;
      }
    } else if (
      Math.abs(boat.rudder) >= 0.5 &&
      Math.abs(helmState.twa) < 70 &&
      boat.rudder * helmState.twa > 0 &&
      boat.speed >= 2.5 * KNOT &&
      !helmState.turnBack
    ) {
      boat.tackSpeed = boat.speed;
      boat.tackSide = Math.sign(helmState.twa);
      boat.tackRudder = Math.sign(boat.rudder);
      boat.tackTime = 0;
    }
    const steerage = Math.max(boat.speed, boat.tackSpeed);
    const turnGain = boat.tackSpeed > 0 ? 0.65 : 0.38;
    let turn = -boat.rudder * (0.065 + Math.min(steerage / 3.5, 1) * turnGain);
    if (boat.assist > 0 && Math.abs(boat.rudder) < 0.01) {
      const reach = windHeading(w.t) + (boat.reachSide * Math.PI) / 2;
      turn = clamp(angle(reach - boat.yaw) * 1.8, -0.8, 0.8);
      helmState.trim += (0.5 - helmState.trim) * (1 - Math.exp(-dt * 3));
    }
    boat.assist = Math.max(0, boat.assist - dt);
    if (helmState.sails === "irons" && !helmState.turnBack) {
      const side = Math.sign(helmState.twa) || boat.side;
      turn += side * (Math.abs(boat.rudder) < 0.05 ? 0.13 : 0.02);
    }
    if (helmState.turnBack) {
      const midX = w.xAt(0.5, 160);
      let home = Math.atan2(
        -(midX - root.position.x),
        -(-160 - root.position.z),
      );
      const homeWind = angle(home - windHeading(w.t));
      if (Math.abs(homeWind) < 50 * RAD) {
        home = windHeading(w.t) + (Math.sign(homeWind) || boat.side) * 50 * RAD;
      }
      turn = clamp(angle(home - boat.yaw) * 1.4, -0.65, 0.65);
    }
    boat.turnRate += (turn - boat.turnRate) * (1 - Math.exp(-dt * 2.5));
    boat.yaw = angle(boat.yaw + boat.turnRate * dt);
    evaluateSails(w);
    const a = Math.abs(helmState.twa);
    const polar =
      a < 38
        ? 0
        : a < 90
          ? 5.5 + 2 * clamp((a - 45) / 45, 0, 1)
          : a < 120
            ? 7.5
            : 7.5 - (1.5 * (a - 120)) / 60;
    const target = (polar * KNOT * helmState.drive * helmState.wind) / 17;
    boat.speed +=
      (target - boat.speed) *
      (1 -
        Math.exp(
          -dt /
            (target > boat.speed
              ? 4
              : boat.tackSpeed > 0 && helmState.sails === "irons"
                ? 6
                : 2.5),
        ));
    const leeway = a < 85 ? boat.speed * 0.055 * Math.sin(a * RAD) : 0;
    const windSpeed = windVelocity.length();
    root.position.x +=
      (-Math.sin(boat.yaw) * boat.speed +
        (windVelocity.x / windSpeed) * leeway) *
      dt;
    root.position.z +=
      (-Math.cos(boat.yaw) * boat.speed +
        (windVelocity.z / windSpeed) * leeway) *
      dt;
    if (ocean.ground(root.position.x, root.position.z) > -0.5) {
      root.position.x = previous.x;
      root.position.z = previous.z;
      helmState.turnBack = true;
    }
    confine(w);
    boat.dir = -Math.sin(boat.yaw) >= 0 ? 1 : -1;
  }

  function updateSail(w) {
    const root = sailboat.root;
    previous.copy(root.position);
    currentWorld = w;
    updateWind(w.t);
    if (boat.controlled && !w.reduced) {
      updateHelm(w);
    } else if (boat.phase === "anchoring" && !w.reduced) {
      boat.speed *= Math.exp(-w.dt * 1.4);
      boat.yaw +=
        angle(windHeading(w.t) - boat.yaw) * (1 - Math.exp(-w.dt * 1.8));
      boat.hoist = Math.max(0, boat.hoist - w.dt / 1.5);
      root.position.x -= Math.sin(boat.yaw) * boat.speed * w.dt;
      root.position.z -= Math.cos(boat.yaw) * boat.speed * w.dt;
      confine(w);
      if (
        boat.speed < 0.08 &&
        Math.abs(angle(boat.yaw - windHeading(w.t))) < 0.08
      ) {
        boat.phase = "anchored";
        boat.speed = 0;
        boat.until = w.t + rand(60, 150);
      }
    } else if (!w.reduced) {
      if (boat.phase === "anchored" && w.t >= boat.until) {
        boat.phase = "departing";
        boat.dir = Math.random() < 0.5 ? -1 : 1;
      } else if (boat.phase === "away" && w.t >= boat.until) {
        boat.phase = "returning";
        boat.dir = Math.random() < 0.5 ? -1 : 1;
        sailDistance = rand(...STAGE.sailDist);
        root.position.set(
          w.xAt(boat.dir > 0 ? -0.18 : 1.18, sailDistance),
          boat.y,
          -sailDistance,
        );
        boat.anchorX = w.xAt(rand(0.15, 0.5), sailDistance);
      }
      if (boat.phase === "departing" || boat.phase === "returning") {
        boat.speed += (2.6 - boat.speed) * (1 - Math.exp(-w.dt * 0.3));
        root.position.x += boat.dir * boat.speed * w.dt;
        if (
          boat.phase === "departing" &&
          (root.position.x < w.xAt(-0.2, sailDistance) ||
            root.position.x > w.xAt(1.2, sailDistance))
        ) {
          boat.phase = "away";
          boat.until = w.t + rand(20, 60);
        } else if (
          boat.phase === "returning" &&
          boat.dir * (root.position.x - boat.anchorX) >= 0
        ) {
          boat.phase = "anchored";
          boat.until = w.t + rand(60, 150);
          boat.speed = 0;
          tideBearing = chooseTide();
        }
      }
    }
    const anchored = boat.phase === "anchored" || w.reduced;
    root.visible = boat.phase !== "away";
    const anchoring = boat.phase === "anchoring";
    if (!boat.controlled && !anchoring) {
      const yawTarget = anchored ? tideHeading(w.t) : (-boat.dir * Math.PI) / 2;
      boat.yaw += angle(yawTarget - boat.yaw) * (1 - Math.exp(-w.dt * 0.7));
      boat.hoist = anchored ? 0 : Math.min(1, boat.hoist + w.dt / 1.5);
      evaluateSails(w);
      helmState.trim = helmState.ideal;
    }
    evaluateSails(w);
    if (anchored || anchoring || boat.phase === "away") helmState.drive = 0;
    const twa = helmState.twa * RAD;
    const newSide = Math.sign(twa) || boat.side;
    if (newSide !== boat.side && Math.abs(twa) > 0.025) {
      boat.side = newSide;
      boat.flog = Math.abs(twa) > Math.PI / 2 ? 0.3 : 0.7;
      if (Math.abs(twa) > Math.PI / 2) boat.rv += newSide * 0.08;
    }
    boat.flog = Math.max(0, boat.flog - w.dt);
    const fluttering =
      helmState.sails === "luffing" ||
      helmState.sails === "irons" ||
      boat.flog > 0;
    const flutter = fluttering
      ? Math.sin(w.t * 24) * 0.055 + Math.sin(w.t * 39) * 0.025
      : 0;
    const maxAngle = Math.max(
      0.03,
      Math.min(Math.PI / 2, Math.abs(twa) - 0.12),
    );
    const sheetAngle = Math.min(maxAngle, 0.06 + helmState.trim * 1.48);
    const targetBoom = -boat.side * sheetAngle;
    const crossing = boat.boomAngle * targetBoom < 0;
    boat.boomAngle +=
      (targetBoom - boat.boomAngle) *
      (1 -
        Math.exp(-w.dt * (crossing && Math.abs(twa) > Math.PI / 2 ? 10 : 6)));
    sailboat.mainPivot.rotation.y = boat.boomAngle + flutter;
    sailboat.jibPivot.rotation.y = boat.boomAngle * 0.65 + flutter * 1.4;
    sailboat.main.scale.x = -boat.side * (1 + flutter * 2);
    sailboat.headsail.scale.x = -boat.side * (1 + flutter * 2);
    sailboat.deployed.scale.y = Math.max(0.001, boat.hoist);
    sailboat.boom.rotation.y = boat.boomAngle;
    sailboat.boom.position.x = Math.sin(boat.boomAngle) * 2.13;
    sailboat.boom.position.z = -0.78 + Math.cos(boat.boomAngle) * 2.13;
    sailboat.deployed.visible = boat.hoist > 0 && !anchored;
    sailboat.furled.visible = boat.hoist < 0.35;
    sailboat.anchorLight.visible =
      sailboat.halo.visible =
      sailboat.rode.visible =
        anchored;
    sailboat.red.visible = !anchored && boat.dir > 0;
    sailboat.green.visible = !anchored && boat.dir < 0;
    const apparentX = windVelocity.x + Math.sin(boat.yaw) * boat.speed;
    const apparentZ = windVelocity.z + Math.cos(boat.yaw) * boat.speed;
    const downwind = Math.atan2(apparentX, apparentZ) - boat.yaw;
    sailboat.vane.rotation.y = downwind + Math.PI;
    sailboat.streamers.children[0].rotation.y = downwind;
    sailboat.streamers.children[1].rotation.y = downwind;
    sailboat.streamers.rotation.x = flutter;
    const sx = Math.sin(boat.yaw),
      cz = Math.cos(boat.yaw);
    const x = root.position.x,
      z = root.position.z;
    const fore = ocean.height(x - sx * 4, z - cz * 4, w.t);
    const aft = ocean.height(x + sx * 4, z + cz * 4, w.t);
    const port = ocean.height(x - cz * 1.5, z + sx * 1.5, w.t);
    const starboard = ocean.height(x + cz * 1.5, z - sx * 1.5, w.t);
    const y = (fore + aft + port + starboard) * 0.25;
    ocean.normal(x, z, w.t, normal);
    const pitch = clamp(
      Math.atan2(fore - aft, 8) * 0.65 + (normal.z * cz + normal.x * sx) * 0.15,
      -0.19,
      0.19,
    );
    const windHeel =
      ((Math.sin(Math.abs(twa)) * helmState.wind) / 17) *
      (helmState.sails === "stalled" ? 0.42 : 0.27) *
      boat.hoist *
      (helmState.sails === "luffing" || helmState.sails === "irons"
        ? helmState.drive
        : 1);
    boat.heel = anchored ? 0 : boat.side * clamp(windHeel, 0, 25 * RAD);
    const roll = clamp(
      Math.atan2(starboard - port, 3) * 0.35 + boat.heel,
      -0.49,
      0.49,
    );
    if (!boat.initialized || w.reduced) {
      boat.y = y;
      boat.pitch = pitch;
      boat.roll = roll;
      boat.initialized = true;
    } else {
      boat.yv += ((y - boat.y) * 3.2 - boat.yv * 3.4) * w.dt;
      boat.y += boat.yv * w.dt;
      boat.pv += ((pitch - boat.pitch) * 3 - boat.pv * 3) * w.dt;
      boat.rv += ((roll - boat.roll) * 2.4 - boat.rv * 2.8) * w.dt;
      boat.pitch += boat.pv * w.dt;
      boat.roll += boat.rv * w.dt;
    }
    helmState.speed = boat.phase === "away" ? 0 : boat.speed / KNOT;
    helmState.heel = boat.roll / RAD;
    root.position.y = boat.y;
    root.rotation.set(boat.pitch, boat.yaw, boat.roll, "YXZ");
    root.userData.phase = boat.phase;
    sailContact.velocity
      .copy(root.position)
      .sub(previous)
      .multiplyScalar(w.dt > 0 ? 1 / w.dt : 0);
    // Report the course over the ground: heave on the swell is not travel,
    // and the overlay reads speed to tell "at anchor" from "under sail".
    sailContact.velocity.y = 0;
    if (boat.phase === "away" || !root.visible)
      sailContact.velocity.set(0, 0, 0);
    sailContact.position.set(x, boat.y + 7, z);
    sailContact.age = w.t;
    if (!w.reduced && root.visible) {
      boat.wake += w.dt;
      if (boat.wake > (anchored ? 0.12 : 0.55 / Math.max(0.5, boat.speed))) {
        boat.wake = 0;
        if (!anchored && boat.speed > 0.3)
          particles.emit(
            x + sx * 5,
            y + 0.08,
            z + cz * 5,
            rand(-0.2, 0.2),
            0,
            rand(-0.2, 0.2),
            1.8,
            3.5,
            0,
          );
        else
          for (let i = 0; i < 3; i++)
            particles.emit(
              x + rand(-0.2, 0.2),
              y,
              z + 2 + i * 1.1,
              0,
              0,
              0,
              0.25 + i * 0.09,
              0.3,
              0,
            );
      }
    }
  }
  function updateUSV(slot, w) {
    if (!slot.active) return;
    const root = slot.root;
    previous.copy(root.position);
    slot.age += w.dt;
    root.position.x += slot.dir * slot.speed * w.dt;
    root.position.z = slot.lane + Math.sin(slot.age * 0.48 + slot.phase) * 3;
    const zVelocity = Math.cos(slot.age * 0.48 + slot.phase) * 1.44;
    const yaw = Math.atan2(-slot.dir * slot.speed, -zVelocity);
    const water = ocean.height(root.position.x, root.position.z, w.t);
    const rise = (water - slot.lastWater) / Math.max(w.dt, 0.001);
    const curvature = (rise - slot.lastRise) / Math.max(w.dt, 0.001);
    if (slot.air === 0 && slot.age > 1 && rise > 0.9 && curvature < -5) {
      slot.air = w.dt;
      slot.vy = Math.min(2.5, rise + 0.4);
    }
    if (slot.air > 0) {
      slot.air += w.dt;
      slot.vy -= 9.81 * w.dt;
      root.position.y += slot.vy * w.dt;
      if (
        root.position.y <= water ||
        slot.air > 0.6 ||
        root.position.y > water + 1.1
      ) {
        root.position.y = water;
        slot.air = 0;
        slot.vy = 0;
        spray(root.position.x, water, root.position.z, 0.8);
      }
    } else root.position.y = water;
    slot.lastWater = water;
    slot.lastRise = rise;
    ocean.normal(root.position.x, root.position.z, w.t, normal);
    const pitch = clamp(
      normal.z * Math.cos(yaw) + normal.x * Math.sin(yaw),
      -0.24,
      0.24,
    );
    const roll = clamp(
      -normal.x * Math.cos(yaw) + normal.z * Math.sin(yaw),
      -0.3,
      0.3,
    );
    root.rotation.x +=
      (pitch + (slot.air > 0 ? 0.09 : 0.035) - root.rotation.x) *
      (1 - Math.exp(-w.dt * 10));
    root.rotation.z += (roll - root.rotation.z) * (1 - Math.exp(-w.dt * 9));
    root.rotation.y = yaw;
    slot.light.visible = (w.t + slot.phase) % 2.2 < 0.18;
    slot.bowWave.visible = slot.air === 0;
    slot.contact.position.copy(root.position).y += 0.8;
    slot.contact.velocity
      .copy(root.position)
      .sub(previous)
      .multiplyScalar(w.dt > 0 ? 1 / w.dt : 0);
    slot.contact.age = slot.age;
    root.userData.airborne = slot.air > 0;
    if (
      root.position.x < w.xAt(-0.24, slot.distance) ||
      root.position.x > w.xAt(1.24, slot.distance)
    ) {
      slot.active = false;
      root.visible = false;
    }
  }
  function updateUGV(slot, w) {
    if (!slot.active) return;
    const root = slot.root;
    previous.copy(root.position);
    slot.age += w.dt;
    if (slot.grounded) {
      slot.speed +=
        (slot.cruiseSpeed - slot.speed) * (1 - Math.exp(-w.dt * 1.6));
    }
    root.position.x += slot.dir * slot.speed * w.dt;
    const z = ridge(root.position.x);
    if (slot.grounded) {
      root.position.z += (z - root.position.z) * (1 - Math.exp(-w.dt * 7));
      slot.vz = (root.position.z - previous.z) / Math.max(w.dt, 0.001);
    } else {
      root.position.z += slot.vz * w.dt;
    }
    const x = root.position.x;
    const floor = ocean.ground(x, root.position.z);
    if (floor < 0) {
      slot.active = false;
      root.visible = false;
      return;
    }
    const slope =
      (ocean.ground(x + 0.05, root.position.z) -
        ocean.ground(x - 0.05, root.position.z)) /
      0.1;
    const cross =
      (ocean.ground(x, root.position.z + 0.05) -
        ocean.ground(x, root.position.z - 0.05)) /
      0.1;
    const expected = root.position.y + slot.vy * w.dt - 4.905 * w.dt * w.dt;
    const wasGrounded = slot.grounded;
    const dz = (slot.vz / (slot.dir * slot.speed)) * 0.15;
    const curvature =
      (ocean.ground(x + 0.15, root.position.z + dz) -
        2 * floor +
        ocean.ground(x - 0.15, root.position.z - dz)) /
      (0.15 * 0.15);
    const reaction = 9.81 + curvature * slot.speed * slot.speed;
    // The contact patch traverses half a wheelbase as the suspension absorbs
    // impact. There is no restitution impulse or repeated bounce at touchdown.
    const absorbing = Math.abs(x - slot.landingX) < 0.45;
    slot.grounded = wasGrounded
      ? absorbing || reaction >= 0 || expected <= floor + 0.00001
      : expected <= floor;
    if (slot.grounded) {
      root.position.y = floor;
      if (!wasGrounded) {
        slot.squash = Math.min(0.17, Math.abs(slot.vy) * 0.025);
        spray(x, floor + 0.15, root.position.z, 0.6, true);
        slot.speed *= 0.84;
        slot.landingX = x;
      }
      slot.vy = slope * slot.dir * slot.speed + cross * slot.vz;
    } else {
      slot.vy -= 9.81 * w.dt;
      root.position.y = expected;
    }
    const pitchTarget = slot.grounded
      ? Math.atan(slope * slot.dir)
      : slot.pitch + w.dt * 0.22;
    slot.pitch +=
      (clamp(pitchTarget, -0.48, 0.48) - slot.pitch) *
      (1 - Math.exp(-w.dt * 9));
    slot.roll +=
      (clamp(cross, -0.22, 0.22) - slot.roll) * (1 - Math.exp(-w.dt * 7));
    // Wheels stay on an upright support frame; the sprung chassis tilts above it.
    root.rotation.y = (-slot.dir * Math.PI) / 2;
    slot.body.rotation.x = slot.pitch;
    slot.body.rotation.z = slot.roll;
    slot.squash *= Math.exp(-w.dt * 9);
    slot.body.position.y = -slot.squash;
    for (let i = 0; i < 6; i++) {
      const wx = i < 3 ? -0.5 : 0.5;
      const wz = ((i % 3) - 1) * 0.52;
      const terrain = ocean.ground(
        x - slot.dir * wz * 0.85,
        root.position.z + slot.dir * wx * 0.85,
      );
      const suspension = slot.grounded
        ? clamp((terrain - floor) / 0.85, -0.28, 0.15)
        : 0;
      wheelPose.position.set(wx, 0.22 + suspension, wz);
      wheelPose.rotation.x = (slot.age * slot.speed) / 0.22;
      wheelPose.updateMatrix();
      slot.wheels.setMatrixAt(i, wheelPose.matrix);
    }
    slot.wheels.instanceMatrix.needsUpdate = true;
    slot.dust += w.dt;
    if (slot.grounded && slot.dust > 0.065) {
      slot.dust = 0;
      particles.emit(
        x - slot.dir * 0.7,
        floor + 0.2,
        root.position.z + rand(-0.4, 0.4),
        -slot.dir * 1.8,
        rand(0.3, 1.1),
        rand(-0.3, 0.3),
        rand(0.6, 1.2),
        1.3,
        2,
      );
    }
    slot.contact.position.copy(root.position).y += 0.6;
    slot.contact.velocity
      .copy(root.position)
      .sub(previous)
      .multiplyScalar(w.dt > 0 ? 1 / w.dt : 0);
    slot.contact.age = slot.age;
    root.userData.grounded = slot.grounded;
    if (x < w.xAt(-0.27, STAGE.ridgeDist) || x > w.xAt(1.27, STAGE.ridgeDist)) {
      slot.active = false;
      root.visible = false;
    }
  }
  function addVisible(c, w) {
    const dist = -c.position.z;
    if (c.position.x >= w.xAt(0, dist) && c.position.x <= w.xAt(1, dist))
      contacts.push(c);
  }
  function update(w) {
    contacts.length = 0;
    updateSail(w);
    if (w.reduced) {
      for (const slot of usvs) {
        slot.active = false;
        slot.root.visible = false;
        slot.ribbon.reset();
      }
      for (const slot of ugvs) {
        slot.active = false;
        slot.root.visible = false;
      }
      return;
    }
    if (w.w !== lastWidth || w.h !== lastHeight) buildRidge(w);
    if (w.t >= nextUSV) {
      nextUSV = w.t + rand(8, 20);
      const free = usvs.find((slot) => !slot.active);
      if (free) {
        const dir = Math.random() < 0.5 ? -1 : 1;
        const distance = rand(...STAGE.usvDist);
        spawnUSV(free, w, dir, distance);
        if (Math.random() < 0.35) {
          const second = usvs.find((slot) => !slot.active);
          if (second) {
            spawnUSV(second, w, dir, clamp(distance + 5, ...STAGE.usvDist), 9);
            second.speed = free.speed;
          }
        }
      }
    }
    if (w.t >= nextUGV) {
      nextUGV = w.t + rand(3, 8);
      const free = ugvs.find((slot) => !slot.active);
      if (free) {
        const dir = Math.random() < 0.5 ? -1 : 1;
        spawnUGV(free, w, dir);
        if (Math.random() < 0.3) {
          const second = ugvs.find((slot) => !slot.active);
          if (second) {
            spawnUGV(second, w, dir, 3);
            second.speed = second.cruiseSpeed = Math.min(15, free.speed * 1.04);
          }
        }
      }
    }
    for (const slot of usvs) {
      updateUSV(slot, w);
      slot.ribbon.update(w, ocean, slot);
      if (slot.active) addVisible(slot.contact, w);
    }
    for (const slot of ugvs) {
      updateUGV(slot, w);
      if (slot.active) addVisible(slot.contact, w);
    }
    if (sailboat.root.visible) addVisible(sailContact, w);
    particles.update(w, ocean);
  }
  updateSail(world);
  return { update, contacts: () => contacts, helm };
}
