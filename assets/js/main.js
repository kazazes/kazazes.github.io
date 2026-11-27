import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { PALETTE, STAGE, clamp, layout } from "./core.js";
import { createSky } from "./sky.js";
import { createOcean } from "./ocean.js";
import { createSurface } from "./surface.js";
import { createAir } from "./air.js";
import { createTracks } from "./tracks.js";

function start() {
  const canvas = document.getElementById("scene");
  const overlay = document.getElementById("overlay");
  const caption = document.getElementById("sky-caption");
  const motionToggle = document.getElementById("motion-toggle");
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: "high-performance",
    });
  } catch {
    canvas.hidden = true;
    overlay.hidden = true;
    canvas.style.display = "none";
    overlay.style.display = "none";
    motionToggle.hidden = true;
    return;
  }

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.skyTop);
  scene.fog = new THREE.Fog(PALETTE.haze, 380, 1750);
  scene.add(
    new THREE.HemisphereLight(PALETTE.horizonGlow, PALETTE.shore, 0.65),
  );
  const rimColor = new THREE.Color(PALETTE.horizonGlow);
  rimColor.lerp(new THREE.Color(PALETTE.neutral), 0.35);
  const rim = new THREE.DirectionalLight(rimColor, 1.7);
  rim.position.set(STAGE.emberDir[0] * 1200, 180, STAGE.emberDir[2] * 1200);
  rim.target.position.set(0, 0, 0);
  scene.add(rim, rim.target);

  const camera = new THREE.PerspectiveCamera(STAGE.vfov, 1, 0.5, STAGE.far);
  camera.rotation.order = "YXZ";
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    depthBuffer: true,
    stencilBuffer: false,
  });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.26, 0.35, 1.05);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const ctx = overlay.getContext("2d");
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
  let motionChoice = null;
  try {
    const stored = window.localStorage.getItem("motion");
    if (stored === "on" || stored === "off") motionChoice = stored;
  } catch {
    // A blocked store must not prevent a session-local playback choice.
  }
  let playing = motionChoice === null ? !motion.matches : motionChoice === "on";
  let restPitch = 0;
  let sinPitch = 0;
  let cosPitch = 1;
  let projectionX = 1;
  let projectionY = 1;
  let offsetX = 0;
  let offsetY = 0;
  const world = {
    scene,
    camera,
    renderer,
    w: 1,
    h: 1,
    focal: 1,
    t: 0,
    dt: 0,
    reduced: !playing,
    flash: { position: new THREE.Vector3(), intensity: 0 },
    xAt(u, dist) {
      // Horizontal bounds are measured on the central screen row of z = -dist.
      const k = offsetY / projectionY;
      const depth = (dist + STAGE.eye[2]) / (cosPitch - k * sinPitch);
      return STAGE.eye[0] + ((2 * u - 1 + offsetX) * depth) / projectionX;
    },
    yAt(v, dist) {
      const k = (1 - 2 * v + offsetY) / projectionY;
      return (
        STAGE.eye[1] +
        ((dist + STAGE.eye[2]) * (sinPitch + k * cosPitch)) /
          (cosPitch - k * sinPitch)
      );
    },
  };
  const frame = {
    ctx,
    w: 1,
    h: 1,
    t: 0,
    dt: 0,
    reduced: world.reduced,
    light: { x: 0, y: 0, i: 0 },
    horizonY: 0,
    shoreY: 0,
    scale: 1,
  };
  let modules = null;

  function resize() {
    world.w = Math.max(1, window.innerWidth);
    world.h = Math.max(1, window.innerHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(ratio);
    renderer.setSize(world.w, world.h);
    composer.setPixelRatio(ratio);
    composer.setSize(world.w, world.h);
    overlay.width = Math.round(world.w * ratio);
    overlay.height = Math.round(world.h * ratio);
    overlay.style.width = `${world.w}px`;
    overlay.style.height = `${world.h}px`;
    if (ctx) ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

    camera.aspect = world.w / world.h;
    const minimumHorizontal =
      2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(40) / 2) / camera.aspect);
    camera.fov = Math.min(
      75,
      Math.max(STAGE.vfov, THREE.MathUtils.radToDeg(minimumHorizontal)),
    );
    camera.clearViewOffset();
    if (world.w > 1100) {
      const shift = 0.08 * Math.min(1, (world.w - 1100) / 340);
      camera.setViewOffset(
        world.w,
        world.h,
        shift * world.w,
        0,
        world.w,
        world.h,
      );
    }
    camera.updateProjectionMatrix();
    const projection = camera.projectionMatrix.elements;
    projectionX = projection[0];
    projectionY = projection[5];
    offsetX = projection[8];
    offsetY = projection[9];
    restPitch = Math.atan((2 * STAGE.horizonFrac - 1 - offsetY) / projectionY);
    sinPitch = Math.sin(restPitch);
    cosPitch = Math.cos(restPitch);
    world.focal = (world.h * projectionY) / 2;
    camera.position.fromArray(STAGE.eye);
    camera.rotation.set(restPitch, 0, 0);
    camera.updateMatrixWorld();
    const geometry = layout(world.w, world.h);
    frame.w = world.w;
    frame.h = world.h;
    frame.horizonY = geometry.horizonY;
    frame.shoreY = geometry.shoreY;
    frame.scale = geometry.scale;
    if (modules) {
      for (let i = 0; i < modules.length; i++) {
        if (modules[i].resize) modules[i].resize(world);
      }
    }
  }

  resize();
  const sky = createSky(world);
  const ocean = createOcean(world);
  const surface = createSurface(world, { ocean });
  const air = createAir(world, { ocean });
  const tracks = createTracks();
  modules = [sky, ocean, surface, air];
  window.__scene = { world, sky, ocean, air, surface, tracks, composer };

  // Pool entries survive culling; shrinking the active list never discards them.
  const pool = [];
  const list = [];
  const projected = new THREE.Vector3();
  const future = new THREE.Vector3();
  let trackCount = 0;
  function projectContacts(contacts) {
    for (let i = 0; i < contacts.length; i++) {
      const contact = contacts[i];
      projected.copy(contact.position).applyMatrix4(camera.matrixWorldInverse);
      if (projected.z >= -camera.near) continue;
      const distance = -projected.z;
      projected.applyMatrix4(camera.projectionMatrix);
      const x = ((projected.x + 1) * world.w) / 2;
      const y = ((1 - projected.y) * world.h) / 2;
      if (x < -60 || x > world.w + 60 || y < -60 || y > world.h + 60) continue;
      future
        .copy(contact.position)
        .addScaledVector(contact.velocity, 0.1)
        .project(camera);
      let track = pool[trackCount];
      if (!track) {
        track = {};
        pool.push(track);
      }
      track.id = contact.id;
      track.kind = contact.kind;
      track.model = contact.model;
      track.x = x;
      track.y = y;
      track.r =
        contact.kind === "star"
          ? 7 * frame.scale
          : Math.max(6, (contact.radius / distance) * world.focal);
      track.vx = (((future.x + 1) * world.w) / 2 - x) * 10;
      track.vy = (((1 - future.y) * world.h) / 2 - y) * 10;
      track.age = contact.age;
      track.dead = contact.dead;
      track.name = contact.name;
      track.mag = contact.mag;
      list[trackCount++] = track;
    }
  }

  let pointerX = 0;
  let pointerY = 0;
  let easedX = 0;
  let easedY = 0;
  window.addEventListener(
    "pointermove",
    (event) => {
      if (
        world.reduced ||
        !finePointer.matches ||
        event.pointerType === "touch"
      )
        return;
      pointerX = clamp((event.clientX / world.w) * 2 - 1, -1, 1);
      pointerY = clamp((event.clientY / world.h) * 2 - 1, -1, 1);
    },
    { passive: true },
  );
  window.addEventListener("blur", () => {
    pointerX = 0;
    pointerY = 0;
  });

  let nextCaption = 20;
  function updateCaption() {
    if (caption) caption.textContent = sky.caption();
  }
  updateCaption();

  function render() {
    const t = world.t;
    if (world.reduced) {
      camera.position.fromArray(STAGE.eye);
      camera.rotation.set(restPitch, 0, 0);
    } else {
      const ease = 1 - Math.exp(-world.dt * 3);
      const pointerEnabled = finePointer.matches;
      easedX += ((pointerEnabled ? pointerX : 0) - easedX) * ease;
      easedY += ((pointerEnabled ? pointerY : 0) - easedY) * ease;
      camera.position.set(
        STAGE.eye[0] + Math.sin(t * 0.19) * 0.12 + easedX * 0.8,
        STAGE.eye[1] + Math.sin(t * 0.27) * 0.055,
        STAGE.eye[2] + Math.sin(t * 0.13) * 0.07,
      );
      camera.rotation.set(
        restPitch +
          Math.sin(t * 0.17) * 0.0015 -
          easedY * THREE.MathUtils.degToRad(0.8),
        Math.sin(t * 0.11) * 0.0018 - easedX * THREE.MathUtils.degToRad(1.5),
        Math.sin(t * 0.23) * 0.0007,
      );
    }
    camera.updateMatrixWorld();
    sky.update(world);
    ocean.update(world);
    surface.update(world);
    air.update(world);
    composer.render();
    if (ctx) {
      ctx.clearRect(0, 0, world.w, world.h);
      if (!world.reduced) {
        frame.t = world.t;
        frame.dt = world.dt;
        frame.reduced = false;
        trackCount = 0;
        projectContacts(air.contacts());
        projectContacts(surface.contacts());
        projectContacts(sky.contacts());
        list.length = trackCount;
        tracks.update(frame, list);
        tracks.draw(frame);
      }
    }
    if (world.t >= nextCaption) {
      updateCaption();
      nextCaption = world.t + 20;
    }
  }

  let request = 0;
  let lastTime = null;
  let contextLost = false;
  let pendingResize = false;
  let needsStill = true;
  function schedule() {
    if (!request && !document.hidden && !contextLost) {
      request = window.requestAnimationFrame(tick);
    }
  }
  function stop() {
    if (request) window.cancelAnimationFrame(request);
    request = 0;
    lastTime = null;
  }
  function tick(now) {
    request = 0;
    if (document.hidden || contextLost) {
      lastTime = null;
      return;
    }
    if (pendingResize) {
      resize();
      pendingResize = false;
      needsStill = true;
    }
    world.dt =
      world.reduced || lastTime === null
        ? 0
        : clamp((now - lastTime) / 1000, 0, 0.05);
    lastTime = now;
    world.t += world.dt;
    if (!world.reduced || needsStill) {
      render();
      needsStill = false;
    }
    if (!world.reduced) schedule();
  }
  window.addEventListener(
    "resize",
    () => {
      pendingResize = true;
      schedule();
    },
    { passive: true },
  );
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
    else if (!world.reduced || pendingResize || needsStill) schedule();
  });
  function updateMotionToggle() {
    motionToggle.textContent = playing ? "PAUSE" : "PLAY";
    motionToggle.setAttribute(
      "aria-label",
      playing ? "Pause animation" : "Play animation",
    );
  }
  function setPlaying(value) {
    stop();
    playing = value;
    world.reduced = !playing;
    world.dt = 0;
    frame.reduced = world.reduced;
    pointerX = pointerY = easedX = easedY = 0;
    needsStill = true;
    updateMotionToggle();
    if (playing) schedule();
    else tick(performance.now());
  }
  motionToggle.addEventListener("click", () => {
    motionChoice = playing ? "off" : "on";
    try {
      window.localStorage.setItem("motion", motionChoice);
    } catch {
      // Keep the explicit choice for this visit even if persistence is denied.
    }
    setPlaying(motionChoice === "on");
  });
  motion.addEventListener("change", () => {
    if (motionChoice === null) setPlaying(!motion.matches);
  });
  updateMotionToggle();
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    contextLost = true;
    stop();
  });
  canvas.addEventListener("webglcontextrestored", () => {
    contextLost = false;
    pendingResize = true;
    needsStill = true;
    schedule();
  });
  schedule();
}

start();
