import * as THREE from "three";
import { PALETTE, STAGE, TAU, clamp, rand } from "./core.js";

const HERO = STAGE.heroScale;
const AIRFRAME_SCALE = HERO * 1.2;
const FORWARD = new THREE.Vector3(0, 0, 1);
const TRAIL = 100;
const SMOKE_CAP = 640;
const SPARK_CAP = 384;
const DEBRIS_CAP = 24;

function glowMaterial(hex, power, opacity = 1) {
  return new THREE.MeshBasicMaterial({
    color: new THREE.Color(hex).multiplyScalar(power),
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
}

function particleCloud(root, cap, additive) {
  const positions = new Float32Array(cap * 3);
  const colors = new Float32Array(cap * 3);
  const sizes = new Float32Array(cap);
  const alphas = new Float32Array(cap);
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
    new THREE.BufferAttribute(alphas, 1).setUsage(THREE.DynamicDrawUsage),
  );
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { focal: { value: 900 } },
    vertexShader: `attribute vec3 tint; attribute float size; attribute float alpha;
      uniform float focal; varying vec3 vTint; varying float vAlpha;
      void main() { vec4 p = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * p; gl_PointSize = clamp(size * focal / max(1.0, -p.z), 1.0, 120.0);
        vTint = tint; vAlpha = alpha; }`,
    fragmentShader: `varying vec3 vTint; varying float vAlpha;
      void main() { float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = (1.0 - smoothstep(0.05, 1.0, r)) * vAlpha;
        if (a < 0.003) discard; gl_FragColor = vec4(vTint, a); }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = additive ? 5 : 3;
  root.add(points);
  const particles = Array.from({ length: cap }, () => ({
    life: 0,
    duration: 1,
    position: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    size: 1,
  }));
  let cursor = 0;
  return {
    particles,
    emit(position, vx, vy, vz, life, size, color) {
      const i = cursor;
      cursor = (cursor + 1) % cap;
      const p = particles[i];
      p.position.copy(position);
      p.velocity.set(vx, vy, vz);
      p.life = p.duration = life;
      p.size = size;
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
      geometry.attributes.tint.needsUpdate = true;
    },
    update(dt, focal) {
      material.uniforms.focal.value = focal;
      for (let i = 0; i < cap; i++) {
        const p = particles[i];
        p.life = Math.max(0, p.life - dt);
        if (p.life > 0) {
          p.velocity.y += (additive ? -7 : 1.4) * dt;
          p.position.addScaledVector(p.velocity, dt);
          positions[i * 3] = p.position.x;
          positions[i * 3 + 1] = p.position.y;
          positions[i * 3 + 2] = p.position.z;
          const fade = p.life / p.duration;
          sizes[i] = p.size * (additive ? 1 : 2.4 - 1.4 * fade);
          alphas[i] = fade * (additive ? 0.9 : 0.22);
        } else alphas[i] = 0;
      }
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.size.needsUpdate = true;
      geometry.attributes.alpha.needsUpdate = true;
    },
    clear() {
      for (const p of particles) p.life = 0;
      alphas.fill(0);
      geometry.attributes.alpha.needsUpdate = true;
    },
  };
}

function fuselage(length, radius, material) {
  const profile = [
    new THREE.Vector2(0.05, -length * 0.5),
    new THREE.Vector2(radius * 0.85, -length * 0.47),
    new THREE.Vector2(radius, -length * 0.32),
    new THREE.Vector2(radius, length * 0.2),
    new THREE.Vector2(radius * 0.82, length * 0.34),
    new THREE.Vector2(radius * 0.4, length * 0.46),
    new THREE.Vector2(0, length * 0.5),
  ];
  const mesh = new THREE.Mesh(new THREE.LatheGeometry(profile, 20), material);
  mesh.rotation.x = Math.PI / 2;
  return mesh;
}

function wing(points, thickness, material) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++)
    shape.lineTo(points[i][0], points[i][1]);
  shape.closePath();
  const mesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(shape, {
      depth: thickness,
      bevelEnabled: true,
      bevelSize: thickness * 0.4,
      bevelThickness: thickness * 0.3,
      bevelSegments: 1,
    }),
    material,
  );
  mesh.rotation.x = Math.PI / 2;
  return mesh;
}

function geranModel(type, solid, engineMaterial) {
  const group = new THREE.Group();
  const length = type === 0 ? 3.5 : type === 1 ? 6.2 : 7.5;
  const radius = type === 0 ? 0.225 : type === 1 ? 0.24 : 0.4;
  if (type === 0) {
    // A separate rounded centre body stays cylindrical; the wing never twists to form its nose.
    const profile = [
      new THREE.Vector2(0.16, -1.75),
      new THREE.Vector2(radius, -1.48),
      new THREE.Vector2(radius, 1.18),
      new THREE.Vector2(0.22, 1.43),
      new THREE.Vector2(0.18, 1.59),
      new THREE.Vector2(0.11, 1.7),
      new THREE.Vector2(0, 1.75),
    ];
    const body = new THREE.Mesh(new THREE.LatheGeometry(profile, 24), solid);
    body.rotation.x = Math.PI / 2;
    group.add(body);
    const deltaWing = wing(
      [
        [0, 1],
        [1.5, -0.98],
        [1.5, -1.3],
        [-1.5, -1.3],
        [-1.5, -0.98],
      ],
      0.065,
      solid,
    );
    deltaWing.position.y = 0.0325;
    group.add(deltaWing);
    for (const sign of [-1, 1]) {
      const fairing = new THREE.Mesh(
        new THREE.SphereGeometry(1, 16, 10),
        solid,
      );
      fairing.scale.set(0.31, 0.14, 0.98);
      fairing.position.set(sign * 0.18, 0, -0.3);
      group.add(fairing);
    }
    for (const x of [-1.48, 1.48]) {
      const fin = new THREE.Mesh(
        new THREE.BoxGeometry(0.045, 0.55, 0.65),
        solid,
      );
      fin.position.set(x, 0.025, -1.04);
      group.add(fin);
    }
  } else {
    group.add(fuselage(length, radius, solid));
    if (type === 1) {
      const main = wing(
        [
          [-1.6, 0],
          [1.6, 0],
          [1.6, -0.5],
          [-1.6, -0.5],
        ],
        0.065,
        solid,
      );
      main.position.z = -0.35;
      group.add(main);
      const tail = new THREE.Mesh(
        new THREE.BoxGeometry(1.8, 0.055, 0.48),
        solid,
      );
      tail.position.z = -2.6;
      group.add(tail);
      for (const x of [-0.88, 0.88]) {
        const fin = new THREE.Mesh(
          new THREE.BoxGeometry(0.045, 0.67, 0.5),
          solid,
        );
        fin.position.set(x, 0.12, -2.6);
        group.add(fin);
      }
      const pylon = new THREE.Mesh(
        new THREE.BoxGeometry(0.09, 0.45, 0.8),
        solid,
      );
      pylon.position.set(0, 0.42, -1.8);
      group.add(pylon);
    } else {
      group.add(
        wing(
          [
            [0.3, 0.55],
            [1.85, -1.55],
            [1.7, -2],
            [0, -0.75],
            [-1.7, -2],
            [-1.85, -1.55],
            [-0.3, 0.55],
          ],
          0.09,
          solid,
        ),
      );
      for (const sign of [-1, 1]) {
        const tail = new THREE.Mesh(
          new THREE.BoxGeometry(1.15, 0.065, 0.65),
          solid,
        );
        tail.rotation.z = (sign * Math.PI) / 4;
        tail.position.set(sign * 0.48, 0.4, -3.1);
        group.add(tail);
      }
      const intake = new THREE.Mesh(
        new THREE.BoxGeometry(0.48, 0.11, 0.85),
        solid,
      );
      intake.position.set(0, 0.38, -1.95);
      group.add(intake);
    }
  }
  const engineY = type === 1 ? 0.78 : 0;
  const engineZ = type === 1 ? -1.95 : -length * 0.5 + 0.12;
  const nacelle = new THREE.Mesh(
    new THREE.CylinderGeometry(
      radius * 0.75,
      radius * 0.85,
      type === 1 ? 1.45 : 0.55,
      16,
      1,
      true,
    ),
    solid,
  );
  nacelle.rotation.x = Math.PI / 2;
  nacelle.position.set(0, engineY, engineZ);
  group.add(nacelle);
  const nozzleZ = engineZ - (type === 1 ? 0.73 : 0.28);
  const nozzle = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 0.67, 0.035, 6, 16),
    solid,
  );
  nozzle.position.set(0, engineY, nozzleZ);
  group.add(nozzle);
  const exhaust = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 0.4, 8, 6),
    engineMaterial,
  );
  exhaust.position.set(0, engineY, nozzleZ - 0.025);
  exhaust.scale.z = 0.45;
  group.add(exhaust);
  group.scale.setScalar(AIRFRAME_SCALE);
  group.visible = false;
  return group;
}

function interceptorModel(solid) {
  const group = new THREE.Group();
  group.add(fuselage(0.95, 0.055, solid));
  for (let i = 0; i < 2; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.02, 0.17), solid);
    fin.rotation.z = (i * Math.PI) / 2;
    fin.position.z = -0.33;
    group.add(fin);
  }
  const hot = new THREE.Mesh(
    new THREE.SphereGeometry(1, 8, 6),
    glowMaterial(PALETTE.friendly, 2.1),
  );
  hot.position.z = -0.49;
  hot.scale.setScalar(0.045);
  group.add(hot);
  group.scale.setScalar(HERO);
  return { group, hot };
}

export function createAir(world, { ocean }) {
  const root = new THREE.Group();
  world.scene.add(root);
  const solid = new THREE.MeshStandardMaterial({
    color: PALETTE.shore,
    roughness: 0.82,
    metalness: 0.12,
  });
  const aircraftColor = new THREE.Color(PALETTE.shoreRim).lerp(
    new THREE.Color(PALETTE.neutral),
    0.16,
  );
  const luminance =
    aircraftColor.r * 0.2126 +
    aircraftColor.g * 0.7152 +
    aircraftColor.b * 0.0722;
  aircraftColor.multiplyScalar(0.05 / luminance);
  // The floor preserves night silhouettes where no rim light reaches a downward-facing wing.
  const aircraftMaterial = new THREE.MeshStandardMaterial({
    color: aircraftColor,
    roughness: 0.57,
    metalness: 0.16,
    emissive: aircraftColor,
    emissiveIntensity: 0.7,
  });
  const engine = glowMaterial(PALETTE.ember, 1.35);
  const smokeColor = new THREE.Color(PALETTE.skyMid);
  const emberColor = new THREE.Color(PALETTE.ember).multiplyScalar(4);
  const flashColor = new THREE.Color(PALETTE.flash).multiplyScalar(14);
  const friendlyColor = new THREE.Color(PALETTE.friendly).multiplyScalar(3);
  const smoke = particleCloud(root, SMOKE_CAP, false);
  const sparks = particleCloud(root, SPARK_CAP, true);
  const light = new THREE.PointLight(PALETTE.flash, 0, 240, 2);
  root.add(light);
  const scratch = new THREE.Vector3();
  const desired = new THREE.Vector3();
  const delta = new THREE.Vector3();
  const previousLos = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const cameraForward = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const contacts = [];
  let serial = 0;
  let nextEngagement = rand(3, 5);
  let pairAt = Infinity;
  let nextUap = rand(25, 50);

  const targets = Array.from({ length: 2 }, () => {
    const models = [
      geranModel(0, aircraftMaterial, engine),
      geranModel(1, aircraftMaterial, engine),
      geranModel(2, aircraftMaterial, engine),
    ];
    const model = { group: new THREE.Group() };
    model.group.add(...models);
    root.add(model.group);
    model.group.visible = false;
    const fire = new THREE.Mesh(
      new THREE.SphereGeometry(1, 16, 12),
      glowMaterial(PALETTE.flash, 14),
    );
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.992, 1, 64),
      glowMaterial(PALETTE.flash, 1.4, 0.22),
    );
    ring.material.side = THREE.DoubleSide;
    root.add(fire, ring);
    fire.visible = ring.visible = false;
    return {
      model,
      models,
      type: 0,
      fire,
      ring,
      active: false,
      dead: false,
      born: 0,
      killed: -100,
      dist: 250,
      altitude: 80,
      duration: 22,
      direction: 1,
      shotCount: 0,
      shots: 1,
      nextShot: 0,
      blast: new THREE.Vector3(),
      contact: {
        id: "",
        kind: "geran",
        model: "GERAN-4",
        position: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        radius: 2 * AIRFRAME_SCALE,
        age: 0,
        dead: false,
      },
    };
  });

  const missiles = Array.from({ length: 6 }, () => {
    const dart = interceptorModel(solid),
      model = dart.group;
    root.add(model);
    model.visible = false;
    // A chronological ring buffer is expanded into paired camera-facing ribbon vertices.
    const history = new Float32Array(TRAIL * 3);
    const times = new Float32Array(TRAIL);
    times.fill(-100);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(TRAIL * 6), 3).setUsage(
        THREE.DynamicDrawUsage,
      ),
    );
    geometry.setAttribute(
      "color",
      new THREE.BufferAttribute(new Float32Array(TRAIL * 6), 3).setUsage(
        THREE.DynamicDrawUsage,
      ),
    );
    const indices = [];
    for (let i = 0; i < TRAIL - 1; i++)
      indices.push(
        i * 2,
        i * 2 + 1,
        i * 2 + 2,
        i * 2 + 1,
        i * 2 + 3,
        i * 2 + 2,
      );
    geometry.setIndex(indices);
    const ribbon = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
        fog: false,
      }),
    );
    ribbon.frustumCulled = false;
    ribbon.visible = false;
    root.add(ribbon);
    return {
      model,
      hot: dart.hot,
      ribbon,
      history,
      times,
      cursor: 0,
      count: 0,
      active: false,
      born: 0,
      retired: -100,
      target: null,
      hit: true,
      speed: 0,
      smokeAt: 0,
      los: new THREE.Vector3(),
      contact: {
        id: "",
        kind: "interceptor",
        position: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        radius: HERO * 0.4,
        age: 0,
      },
    };
  });

  const debrisMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 0.25, 0.7),
    solid,
    DEBRIS_CAP,
  );
  debrisMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  debrisMesh.frustumCulled = false;
  root.add(debrisMesh);
  const burningMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 0.25, 0.7),
    glowMaterial(PALETTE.ember, 1.6, 0.65),
    DEBRIS_CAP,
  );
  burningMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  burningMesh.frustumCulled = false;
  root.add(burningMesh);
  const debris = Array.from({ length: DEBRIS_CAP }, () => ({
    active: false,
    life: 0,
    position: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    rotation: new THREE.Euler(),
    spin: new THREE.Vector3(),
    shape: new THREE.Vector3(),
    size: 1,
    owner: null,
    burning: false,
    smokeAt: 0,
    flicker: 0,
  }));

  const uap = {
    active: false,
    born: 0,
    duration: 10,
    behavior: 0,
    distance: 1000,
    center: new THREE.Vector3(),
    origin: new THREE.Vector3(),
    group: new THREE.Group(),
    contact: {
      id: "",
      kind: "uap",
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      radius: 8,
      age: 0,
    },
  };
  const uapMaterial = glowMaterial(PALETTE.neutral, 1.4, 0.65);
  const uapLights = [];
  const sphere = new THREE.SphereGeometry(1, 12, 8);
  for (let i = 0; i < 3; i++) {
    const mesh = new THREE.Mesh(sphere, uapMaterial);
    uapLights.push(mesh);
    uap.group.add(mesh);
  }
  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(1, 12, 8),
    glowMaterial(PALETTE.unknown, 0.35, 0.12),
  );
  uap.group.add(halo);
  root.add(uap.group);
  uap.group.visible = false;
  const waterGlow = new THREE.Mesh(
    new THREE.CircleGeometry(1, 24),
    glowMaterial(PALETTE.unknown, 0.25, 0.1),
  );
  waterGlow.rotation.x = -Math.PI / 2;
  waterGlow.visible = false;
  root.add(waterGlow);

  function puff(position, count, strength, hot = false) {
    for (let i = 0; i < count; i++) {
      smoke.emit(
        position,
        rand(-strength, strength),
        rand(0.5, strength),
        rand(-strength, strength),
        rand(1.2, 3.5),
        rand(1, 3),
        smokeColor,
      );
      if (hot)
        sparks.emit(
          position,
          rand(-strength * 3, strength * 3),
          rand(-strength, strength * 3),
          rand(-strength * 3, strength * 3),
          rand(0.25, 1.3),
          rand(0.15, 0.65),
          emberColor,
        );
    }
  }

  function spawnTarget() {
    if (world.reduced) return;
    const target = targets.find((s) => !s.active && world.t - s.killed > 3.5);
    if (!target) return;
    target.active = true;
    target.dead = false;
    target.born = world.t;
    target.contact.id = `geran-${++serial}`;
    target.contact.dead = false;
    const choice = Math.random();
    target.type = choice < 0.45 ? 0 : choice < 0.85 ? 1 : 2;
    target.contact.model =
      target.type === 0 ? "GERAN-4" : target.type === 1 ? "GERAN-5" : "GERAN-6";
    target.contact.radius =
      (target.type === 0 ? 2 : target.type === 1 ? 3.3 : 4) * AIRFRAME_SCALE;
    for (let i = 0; i < 3; i++) target.models[i].visible = i === target.type;
    target.dist = rand(...STAGE.airDist);
    target.altitude =
      target.type === 2
        ? world.yAt(0.08, target.dist)
        : Math.min(
            world.yAt(0.15, target.dist),
            rand(...STAGE.airY) + target.type * 20,
          );
    target.direction = Math.random() < 0.5 ? 1 : -1;
    target.duration =
      target.type === 0
        ? rand(16, 22)
        : target.type === 1
          ? rand(11, 15)
          : rand(8, 11);
    target.shots = Math.random() < 0.6 ? 1 : Math.random() < 0.5 ? 2 : 3;
    target.shotCount = 0;
    target.nextShot = world.t + (target.type === 0 ? 2.8 : 1.4);
    target.model.group.visible = true;
    positionTarget(target, 0);
  }

  function positionTarget(target, age) {
    const c = target.contact;
    const dist = target.dist - age * 0.85;
    const u =
      target.direction > 0
        ? -0.12 + (1.24 * age) / target.duration
        : 1.12 - (1.24 * age) / target.duration;
    const width = world.xAt(1, dist) - world.xAt(0, dist);
    let altitude = target.altitude - age * 0.65 + Math.sin(age * 7) * 0.12;
    let vertical = -0.65 + Math.cos(age * 7) * 0.84;
    if (target.type === 2) {
      const dive = Math.max(0, (age - 1.6) / (target.duration - 1.6));
      altitude = target.altitude * (1 - dive * dive);
      vertical = (-2 * target.altitude * dive) / (target.duration - 1.6);
    }
    c.position.set(world.xAt(u, dist), altitude, -dist);
    c.velocity.set(
      (target.direction * width * 1.24) / target.duration -
        (c.position.x * 0.85) / dist,
      vertical,
      0.85,
    );
    c.age = age;
    target.model.group.position.copy(c.position);
    scratch.copy(c.velocity).normalize();
    target.model.group.quaternion.setFromUnitVectors(FORWARD, scratch);
    target.model.group.rotateZ(Math.sin(age * 0.8) * 0.09);
  }

  function launch(target) {
    const m = missiles.find((s) => !s.active && world.t - s.retired > 1.6);
    if (!m) return;
    target.shotCount++;
    target.nextShot = world.t + (target.type === 0 ? 1 : 0.65);
    m.active = true;
    m.target = target;
    m.born = world.t;
    m.hit = target.shotCount === target.shots;
    m.contact.id = `interceptor-${++serial}`;
    m.contact.age = 0;
    // Launch on the approaching side: a beam intercept, not a stern chase.
    const x = world.xAt(target.direction > 0 ? 0.7 : 0.3, STAGE.ridgeDist);
    const z = -STAGE.ridgeDist;
    m.contact.position.set(x, ocean.ground(x, z) + 1.2, z);
    m.los.copy(target.contact.position).sub(m.contact.position).normalize();
    m.contact.velocity.copy(m.los).multiplyScalar(40 + target.type * 20);
    for (let i = 0; i < TRAIL; i++) {
      m.history[i * 3] = m.contact.position.x;
      m.history[i * 3 + 1] = m.contact.position.y;
      m.history[i * 3 + 2] = m.contact.position.z;
    }
    m.times.fill(-100);
    m.cursor = 0;
    m.count = 0;
    m.speed = 40 + target.type * 20;
    m.ribbon.geometry.setDrawRange(0, 0);
    m.model.visible = m.ribbon.visible = true;
    puff(m.contact.position, 12, 2.5);
  }

  function destroy(target) {
    if (!target.active || target.dead) return;
    target.dead = target.contact.dead = true;
    target.killed = world.t;
    target.blast.copy(target.contact.position);
    target.model.group.visible = false;
    scratch.copy(target.contact.velocity);
    puff(target.blast, 65, 7, true);
    let count = 0;
    for (const d of debris) {
      if (d.active) continue;
      d.active = true;
      d.life = 12;
      d.position.copy(target.blast);
      d.velocity.set(
        scratch.x * 0.15 + rand(-24, 24),
        count === 0 ? rand(-8, -2) : rand(-15, 25),
        rand(-20, 20),
      );
      d.rotation.set(rand(0, TAU), rand(0, TAU), rand(0, TAU));
      d.spin.set(rand(-5, 5), rand(-5, 5), rand(-5, 5));
      d.size = count === 0 ? HERO * rand(0.85, 1.2) : rand(0.3, 1.9);
      d.shape.set(rand(0.6, 1.8), rand(0.5, 1.6), rand(0.5, 1.8));
      d.burning = count === 0 || Math.random() < 0.35;
      d.owner = count === 0 ? target : null;
      d.smokeAt = world.t + rand(0, 0.1);
      d.flicker = rand(0, TAU);
      if (++count === 8) break;
    }
    target.contact.velocity.set(0, 0, 0);
  }

  function retire(m, explosive) {
    m.active = false;
    m.retired = world.t;
    m.model.visible = false;
    if (explosive) puff(m.contact.position, 9, 2, true);
  }

  function updateMissile(m, dt) {
    const c = m.contact;
    c.age = world.t - m.born;
    const target = m.target;
    if (target.dead) {
      retire(m, true);
      return;
    }
    delta.copy(target.contact.position).sub(c.position);
    const distance = delta.length();
    previousLos.copy(m.los);
    m.los.copy(delta).multiplyScalar(1 / Math.max(distance, 0.001));
    const maxSpeed = 185 + target.type * 90;
    m.speed = Math.min(maxSpeed, m.speed + (48 + target.type * 60) * dt);
    // Lead supplies the acquisition course; LOS rate supplies proportional-navigation correction.
    const lead = Math.min(1.2, distance / m.speed);
    desired.copy(delta).addScaledVector(target.contact.velocity, lead);
    if (!m.hit) {
      desired.y += 24 + c.age * 4;
      if (c.age > 2.8) desired.x += Math.sin(c.age * 17) * 9;
    }
    desired.normalize().multiplyScalar(m.speed);
    if (dt > 0)
      desired.addScaledVector(
        scratch.copy(m.los).sub(previousLos),
        (Math.min(60, distance) * 3) / dt,
      );
    if (!m.hit && c.age > 3.1) {
      // A failed round keeps its momentum past the intercept plane before its flight termination.
      desired.copy(c.velocity);
      desired.x += Math.sin(c.age * 17) * 7;
      desired.y += Math.cos(c.age * 13) * 3;
    }
    c.velocity
      .lerp(desired, 1 - Math.exp(-dt * 6))
      .normalize()
      .multiplyScalar(m.speed);
    c.position.addScaledVector(c.velocity, dt);
    m.model.position.copy(c.position);
    scratch.copy(c.velocity).normalize();
    m.model.quaternion.setFromUnitVectors(FORWARD, scratch);
    const headDepth = Math.max(
      1,
      scratch.copy(c.position).sub(world.camera.position).dot(cameraForward),
    );
    const headRadius = Math.min(0.055 * HERO, (5 * headDepth) / world.focal);
    m.hot.scale.setScalar(headRadius / HERO);
    if (m.hit && distance < Math.max(6.5, m.speed * dt * 1.5)) {
      destroy(target);
      retire(m, false);
    } else if (c.age > 5.4 && !m.hit) retire(m, true);
    const at = m.cursor * 3;
    m.history[at] = c.position.x;
    m.history[at + 1] = c.position.y;
    m.history[at + 2] = c.position.z;
    m.times[m.cursor] = world.t;
    m.cursor = (m.cursor + 1) % TRAIL;
    m.count = Math.min(TRAIL, m.count + 1);
  }

  function updateRibbon(m) {
    if (!m.active && world.t - m.retired > 1.5) {
      m.ribbon.visible = false;
      return;
    }
    const pos = m.ribbon.geometry.attributes.position;
    const color = m.ribbon.geometry.attributes.color;
    const start = (m.cursor - m.count + TRAIL) % TRAIL;
    for (let i = 0; i < m.count; i++) {
      const index = (start + i) % TRAIL;
      const at = index * 3;
      const neighbor =
        i + 1 < m.count ? (index + 1) % TRAIL : (index - 1 + TRAIL) % TRAIL;
      const next = neighbor * 3;
      scratch.set(m.history[at], m.history[at + 1], m.history[at + 2]);
      desired.copy(world.camera.position).sub(scratch);
      delta.set(
        m.history[next] - scratch.x,
        m.history[next + 1] - scratch.y,
        m.history[next + 2] - scratch.z,
      );
      if (i + 1 === m.count) delta.negate();
      const fade = clamp(1 - (world.t - m.times[index]) / 1.5, 0, 1);
      const taper = fade * Math.min(1, i / 12);
      const depth = Math.max(1, -desired.dot(cameraForward));
      const halfWidth = ((1.25 * depth) / world.focal) * taper;
      axis.crossVectors(delta, desired).normalize().multiplyScalar(halfWidth);
      for (let side = 0; side < 2; side++) {
        const sign = side === 0 ? -1 : 1;
        pos.setXYZ(
          i * 2 + side,
          scratch.x + axis.x * sign,
          scratch.y + axis.y * sign,
          scratch.z + axis.z * sign,
        );
        color.setXYZ(
          i * 2 + side,
          friendlyColor.r * fade * fade,
          friendlyColor.g * fade * fade,
          friendlyColor.b * fade * fade,
        );
      }
    }
    pos.needsUpdate = color.needsUpdate = true;
    m.ribbon.geometry.setDrawRange(0, Math.max(0, m.count - 1) * 6);
  }

  function spawnUap() {
    if (world.reduced) return;
    uap.active = true;
    uap.born = world.t;
    uap.duration = rand(6, 14);
    uap.behavior = Math.floor(rand(0, 3));
    uap.distance = rand(700, 1900);
    uap.origin.set(
      world.xAt(rand(0.18, 0.65), uap.distance),
      world.yAt(rand(0.2, 0.4), uap.distance),
      -uap.distance,
    );
    uap.contact.id = `uap-${++serial}`;
    uap.contact.velocity.set(0, 0, 0);
    uap.contact.radius = uap.behavior === 1 ? 28 : 8;
    uap.group.visible = true;
    nextUap = world.t + rand(70, 160);
  }

  function updateUap() {
    if (!uap.active) return;
    const age = world.t - uap.born;
    const phase = age / uap.duration;
    if (phase >= 1) {
      uap.active = false;
      uap.group.visible = waterGlow.visible = false;
      return;
    }
    uap.center.copy(uap.origin);
    waterGlow.visible = false;
    halo.visible = true;
    halo.scale.setScalar(10);
    for (let i = 0; i < 3; i++) {
      uapLights[i].visible = false;
      uapLights[i].scale.setScalar(2.5);
    }
    if (uap.behavior === 0) {
      // The discontinuities are intentional: no acceleration, exhaust, or plausible turn radius.
      const span =
        world.xAt(0.82, uap.distance) - world.xAt(0.18, uap.distance);
      if (phase > 0.42)
        uap.center.x = world.xAt(0.18, uap.distance) + span * 0.78;
      if (phase > 0.66) uap.center.y += 180;
      if (phase > 0.85)
        uap.center.x = world.xAt(0.18, uap.distance) + span * 0.25;
      uapLights[0].visible = true;
      uapLights[0].position.set(0, 0, 0);
      uapLights[0].scale.set(6, 1.8, 1.8);
      halo.scale.set(13, 5, 5);
    } else if (uap.behavior === 1) {
      uap.center.x += age * 2;
      for (let i = 0; i < 3; i++) {
        const a = age * 0.12 + (i * TAU) / 3;
        uapLights[i].position.set(Math.cos(a) * 23, Math.sin(a) * 23, 0);
        uapLights[i].visible = phase < 0.78 + i * 0.065;
      }
      halo.visible = false;
    } else {
      const low = ocean.height(uap.center.x, uap.center.z, world.t) + 6;
      if (phase < 0.35)
        uap.center.y = THREE.MathUtils.lerp(uap.origin.y, low, phase / 0.35);
      else if (phase < 0.8) uap.center.y = low;
      else uap.center.y = low + (phase - 0.8) * 13000;
      uapLights[0].visible = true;
      uapLights[0].position.set(0, 0, 0);
      uapLights[0].scale.setScalar(3);
      if (phase > 0.3 && phase < 0.82) {
        waterGlow.visible = true;
        waterGlow.position.set(uap.center.x, low - 5.7, uap.center.z);
        waterGlow.scale.setScalar(22);
      }
    }
    uap.group.position.copy(uap.center);
    uap.contact.position.copy(uap.center);
    uap.contact.age = age;
  }

  function update(currentWorld) {
    world = currentWorld;
    const dt = Math.min(0.05, Math.max(0, world.dt));
    world.flash.intensity = 0;
    light.intensity = 0;
    cameraForward.set(0, 0, -1).applyQuaternion(world.camera.quaternion);
    contacts.length = 0;
    root.visible = !world.reduced;
    if (world.reduced) {
      for (const target of targets) {
        target.active = false;
        target.model.group.visible =
          target.fire.visible =
          target.ring.visible =
            false;
      }
      for (const m of missiles) {
        m.active = false;
        m.model.visible = m.ribbon.visible = false;
      }
      for (const d of debris) d.active = false;
      uap.active = false;
      uap.group.visible = waterGlow.visible = false;
      smoke.clear();
      sparks.clear();
      return;
    }
    if (world.t >= nextEngagement) {
      spawnTarget();
      pairAt = Math.random() < 0.2 ? world.t + rand(3, 4.5) : Infinity;
      nextEngagement = world.t + rand(18, 35);
    }
    if (world.t >= pairAt) {
      spawnTarget();
      pairAt = Infinity;
    }
    if (world.t >= nextUap) spawnUap();
    for (const target of targets) {
      if (!target.active) continue;
      const age = world.t - target.born;
      if (!target.dead) {
        positionTarget(target, age);
        if (world.t >= target.nextShot && target.shotCount < target.shots)
          launch(target);
      }
    }
    for (const m of missiles) {
      if (m.active) updateMissile(m, dt);
      updateRibbon(m);
    }
    for (const target of targets) {
      if (!target.active) continue;
      if (target.dead) {
        const age = world.t - target.killed;
        const intensity =
          age < 1 / 30 ? 1 : Math.max(0, 1 - (age - 1 / 30) / 1.167) ** 4;
        if (intensity > world.flash.intensity) {
          world.flash.intensity = intensity;
          world.flash.position.copy(target.blast);
          light.position.copy(target.blast);
          light.intensity = intensity * 19000;
        }
        target.fire.visible = age < 1.2;
        target.ring.visible = age < 0.35;
        target.fire.position.copy(target.blast);
        target.ring.position.copy(target.blast);
        target.ring.quaternion.copy(world.camera.quaternion);
        target.fire.scale.setScalar(1.5 + Math.min(age, 1.2) * 7);
        target.fire.material.color.copy(age < 1 / 30 ? flashColor : emberColor);
        target.fire.material.opacity = Math.max(0, 1 - age / 1.2);
        target.ring.scale.setScalar(1 + age * 100);
        target.ring.material.opacity = Math.max(
          0,
          0.22 * (1 - age / 0.35) ** 2,
        );
        if (age < 1.5) contacts.push(target.contact);
        if (age > 3.5) target.active = false;
      } else contacts.push(target.contact);
    }
    for (const m of missiles) if (m.active) contacts.push(m.contact);
    for (let i = 0; i < DEBRIS_CAP; i++) {
      const d = debris[i];
      if (d.active) {
        d.life -= dt;
        d.velocity.y -= 9.81 * dt;
        d.position.addScaledVector(d.velocity, dt);
        d.rotation.x += d.spin.x * dt;
        d.rotation.y += d.spin.y * dt;
        d.rotation.z += d.spin.z * dt;
        if (d.owner && world.t - d.owner.killed < 1.5)
          d.owner.contact.position.copy(d.position);
        if (d.burning && world.t >= d.smokeAt) {
          d.smokeAt = world.t + rand(0.035, 0.09);
          smoke.emit(
            d.position,
            rand(-0.4, 0.4),
            rand(0.2, 1),
            rand(-0.4, 0.4),
            rand(1.5, 2.8),
            d.size * rand(0.12, 0.3),
            smokeColor,
          );
          if (d.owner) {
            scratch.copy(d.position).addScaledVector(d.velocity, -0.025);
            scratch.x += rand(-0.4, 0.4);
            scratch.y += rand(-0.3, 0.3);
            sparks.emit(
              scratch,
              rand(-1, 1),
              rand(0, 2),
              rand(-1, 1),
              rand(0.06, 0.18),
              rand(0.2, 0.7),
              emberColor,
            );
          }
        }
        if (d.position.y <= ocean.height(d.position.x, d.position.z, world.t)) {
          if (d.burning)
            ocean.splash(d.position.x, d.position.z, d.owner ? 0.85 : 0.25);
          d.active = d.burning = false;
        }
        if (d.life <= 0) d.active = false;
      }
      scale.copy(d.shape).multiplyScalar(d.active ? d.size : 0);
      quaternion.setFromEuler(d.rotation);
      matrix.compose(d.position, quaternion, scale);
      debrisMesh.setMatrixAt(i, matrix);
      const flicker = 0.18 + 0.22 * Math.sin(world.t * 23 + d.flicker) ** 2;
      scale.multiplyScalar(d.active && d.burning ? flicker : 0);
      matrix.compose(d.position, quaternion, scale);
      burningMesh.setMatrixAt(i, matrix);
    }
    debrisMesh.instanceMatrix.needsUpdate = true;
    burningMesh.instanceMatrix.needsUpdate = true;
    updateUap();
    if (uap.active) contacts.push(uap.contact);
    smoke.update(
      dt,
      world.focal * Math.min(2, world.renderer?.getPixelRatio?.() || 1),
    );
    sparks.update(
      dt,
      world.focal * Math.min(2, world.renderer?.getPixelRatio?.() || 1),
    );
  }

  return {
    update,
    contacts() {
      return contacts;
    },
    trigger(kind) {
      if (world.reduced) return;
      if (kind === "engagement") {
        spawnTarget();
        nextEngagement = world.t + rand(18, 35);
      } else if (kind === "uap") spawnUap();
    },
  };
}
