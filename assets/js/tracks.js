import { PALETTE, FONT_MONO, clamp, rand } from "./core.js";

const COLORS = [
  PALETTE.hostile,
  PALETTE.friendly,
  PALETTE.neutral,
  PALETTE.unknown,
];
const GUESSES = ["BIRD?", "LIGHT A/C?", "CRUISE MSL?", "UAS"];
const UNKNOWN = ["UNKNOWN 0.07", "BALLOON? 0.03", "VENUS? 0.02", "NO MATCH"];
const SPLASH = "SPLASH";
const LABEL_LIMIT = 4;

function prefixes(text) {
  const result = new Array(text.length + 1);
  for (let i = 0; i <= text.length; i++) result[i] = text.slice(0, i);
  return result;
}

const GUESS_TEXT = GUESSES.map(prefixes);
const UNKNOWN_TEXT = UNKNOWN.map(prefixes);

export function createTracks() {
  const states = new Map();
  const pool = [];
  const labelY = new Float64Array(LABEL_LIMIT + 1);
  const labelX = new Float64Array(LABEL_LIMIT + 1);
  const labelW = new Float64Array(LABEL_LIMIT + 1);
  let serial = 417;
  let epoch = 0;
  let nextStar = -1;
  let starId = null;
  let labelCount = 0;
  const leaderDash = [3, 6];
  const noDash = [];
  let cachedScale = -1;
  let font = "";
  let spacing = "";

  function announce(s, t) {
    s.start = t;
    s.classify = rand(0.6, 1.4) + (s.model === "GERAN-6" ? 0.65 : 0);
    s.acquire = s.kind === "sailboat" ? 0.85 : 0.5;
    s.detect = s.kind === "sailboat" ? 0.3 : 0.16;
  }

  function make(track, frame) {
    const s = pool.pop() || {};
    s.id = track.id;
    s.kind = track.kind;
    s.model = track.model || "GERAN";
    s.x = s.rawX = track.x;
    s.y = s.rawY = track.y;
    s.r = track.r;
    s.vx = track.vx;
    s.vy = track.vy;
    s.color =
      track.kind === "geran"
        ? 0
        : track.kind === "uap"
          ? 3
          : track.kind === "star" || track.kind === "sailboat"
            ? 2
            : 1;
    s.number = String(serial++).padStart(4, "0");
    s.motion = Math.hypot(track.vx, track.vy) > 2 * frame.scale;
    s.final =
      track.kind === "geran"
        ? `TRK ${s.number}  UAS  ${s.model}  HOSTILE ${s.model === "GERAN-6" ? "0.81" : "0.95"}`
        : track.kind === "ugv"
          ? `R-${s.number}  UGV  FRIENDLY`
          : track.kind === "usv"
            ? `W-${s.number}  USV  FRIENDLY`
            : track.kind === "sailboat"
              ? sailLabel(s.motion)
              : track.kind === "star"
                ? `${(track.name || "UNNAMED").toUpperCase()}  STAR  MAG ${(track.mag || 0).toFixed(1)}  NOT A THREAT`
                : "";
    s.typed = prefixes(s.final);
    s.hoverStar = false;
    s.hover = false;
    s.hoverText = "";
    s.text = "";
    s.measuredText = null;
    s.measuredFont = 0;
    s.width = 0;
    s.finalMeasured = null;
    s.finalFont = 0;
    s.finalWidth = 0;
    s.deadAt = -1;
    s.lostAt = -1;
    s.start = -1;
    s.alpha = 0;
    s.box = 1;
    s.full = false;
    s.label = false;
    s.seen = epoch;
    announce(s, frame.t);
    if (s.color !== 0 && s.kind !== "uap" && s.kind !== "interceptor")
      s.start = -1;
    states.set(s.id, s);
    return s;
  }

  function sailLabel(moving) {
    return moving ? "S/V  CIVILIAN  UNDER SAIL" : "S/V  CIVILIAN  AT ANCHOR";
  }

  function hoverStar(s, track, frame) {
    if (!s.hoverStar || !s.hover) {
      const name = (track.name || track.designation || "UNNAMED").toUpperCase();
      const designation = (track.designation || "").toUpperCase();
      const identity =
        designation && name !== designation ? `${name}  ${designation}` : name;
      s.hoverText = `${identity}  MAG ${(track.mag || 0).toFixed(1)}`;
      s.start = frame.t;
      s.detect = 0;
      s.acquire = 0.15;
      s.classify = 0;
    }
    s.hoverStar = true;
    s.hover = true;
    s.lostAt = -1;
    s.seen = epoch;
    s.x = s.rawX = track.x;
    s.y = s.rawY = track.y;
    s.r = track.r;
  }

  function updateHover(s, frame) {
    if (!s.hover && s.lostAt < 0) s.lostAt = frame.t;
    const fade = s.lostAt < 0 ? 0 : clamp((frame.t - s.lostAt) / 0.2, 0, 1);
    const age = frame.t - s.start;
    s.box = frame.reduced ? 1 : 1 + 1.5 * Math.exp((-8 * age) / 0.15);
    s.box += fade * 0.6;
    s.alpha = 0.42 * (1 - fade);
    s.full = true;
    s.label = s.hover;
    s.text = s.hoverText;
    return fade >= 1;
  }

  function update(frame, tracks) {
    epoch++;
    let hovered = null;
    for (let i = 0; i < tracks.length; i++) {
      if (tracks[i].kind === "star" && tracks[i].hover) {
        hovered = tracks[i];
        break;
      }
    }
    for (const s of states.values()) {
      s.hover = Boolean(s.hover && hovered && s.id === hovered.id);
      if (
        (frame.reduced && (!hovered || s.id !== hovered.id)) ||
        (hovered && s.kind === "star" && !s.hoverStar && s.id !== hovered.id)
      ) {
        states.delete(s.id);
        pool.push(s);
      }
    }
    if (hovered) {
      starId = null;
      nextStar = Math.max(nextStar, frame.t + 14);
    }
    if (frame.reduced) {
      starId = null;
      nextStar = -1;
      if (hovered) {
        const s = states.get(hovered.id) || make(hovered, frame);
        hoverStar(s, hovered, frame);
        updateHover(s, frame);
      }
      return;
    }
    if (nextStar < 0) nextStar = frame.t + rand(14, 26);
    let engagement = false;
    for (let i = 0; i < tracks.length; i++) {
      const track = tracks[i];
      if (
        (track.kind === "geran" && !track.dead) ||
        track.kind === "interceptor"
      )
        engagement = true;
    }
    let star = null;
    let candidates = 0;
    if (!hovered && !engagement && starId === null && frame.t >= nextStar) {
      for (let i = 0; i < tracks.length; i++) {
        if (tracks[i].kind === "star" && Math.random() < 1 / ++candidates)
          star = tracks[i];
      }
      if (star) starId = star.id;
      nextStar = frame.t + rand(14, 26);
    }
    const lag = 1 - Math.exp(-frame.dt * 12);
    for (let i = 0; i < tracks.length; i++) {
      const track = tracks[i];
      if (track.kind === "star" && track.id !== starId && track !== hovered)
        continue;
      let s = states.get(track.id);
      if (!s) {
        if (track.dead) continue;
        s = make(track, frame);
      }
      s.seen = epoch;
      if (track === hovered) {
        hoverStar(s, track, frame);
        continue;
      }
      if (s.lostAt >= 0) continue;
      if (
        s.kind === "uap" &&
        Math.hypot(track.x - s.rawX, track.y - s.rawY) >
          Math.max(45 * frame.scale, track.r * 5)
      ) {
        announce(s, frame.t);
        s.x = track.x;
        s.y = track.y;
      }
      s.rawX = track.x;
      s.rawY = track.y;
      s.x += (track.x - s.x) * lag;
      s.y += (track.y - s.y) * lag;
      s.r = track.r;
      s.vx = track.vx;
      s.vy = track.vy;
      if (track.dead && s.deadAt < 0) s.deadAt = frame.t;
      if (s.kind === "sailboat") {
        const speed = Math.hypot(track.vx, track.vy);
        const moving = s.motion ? speed > frame.scale : speed > 3 * frame.scale;
        if (moving !== s.motion) {
          s.motion = moving;
          s.final = sailLabel(moving);
          s.typed = prefixes(s.final);
          s.start = -1;
        }
      }
    }
    let slots = LABEL_LIMIT;
    // High-priority contacts reserve their labels before the quiet surface traffic.
    for (let priority = 0; priority < 2; priority++) {
      for (const s of states.values()) {
        if ((s.kind === "geran" || s.kind === "uap") !== (priority === 0))
          continue;
        if (s.hoverStar) {
          if (updateHover(s, frame)) {
            states.delete(s.id);
            pool.push(s);
          }
          continue;
        }
        s.label = false;
        if (s.seen !== epoch && s.lostAt < 0) s.lostAt = frame.t;
        if (s.lostAt >= 0 && frame.t - s.lostAt >= 0.4) {
          states.delete(s.id);
          if (s.id === starId) starId = null;
          pool.push(s);
          continue;
        }
        const low = priority === 1 && s.kind !== "interceptor";
        if (s.start < 0 && !engagement && slots > 0) announce(s, frame.t);
        if (low && engagement && s.start >= 0) s.start += frame.dt;
        const age = s.start < 0 ? 0 : frame.t - s.start;
        const classAge = age - s.detect - s.acquire;
        const resolved = classAge >= s.classify;
        s.full = s.start >= 0 && (!low || classAge < s.classify + 4);
        if (
          s.kind === "star" &&
          resolved &&
          classAge >= s.classify + 4 &&
          s.lostAt < 0
        )
          s.lostAt = frame.t;
        s.box =
          age < s.detect
            ? 2.5
            : 1 +
              1.5 *
                Math.exp((-8 * Math.max(0, age - s.detect)) / s.acquire) *
                Math.cos((9 * Math.max(0, age - s.detect)) / s.acquire);
        if (s.kind === "uap")
          s.box =
            Math.max(1.05, s.box) +
            0.13 * Math.sin(frame.t * 39 + Number(s.number));
        s.alpha = s.kind === "star" ? 0.25 : 0.48;
        if (age < s.detect) s.alpha *= 0.65;
        if (s.lostAt >= 0) {
          const fade = clamp((frame.t - s.lostAt) / 0.4, 0, 1);
          s.alpha *= 1 - fade;
          s.box += fade * 1.5;
        }
        if (s.deadAt >= 0) {
          const deadAge = frame.t - s.deadAt;
          s.alpha =
            deadAge < 0.12
              ? 0.55
              : 0.48 * clamp(1 - (deadAge - 0.12) / 0.9, 0, 1);
          s.full = true;
          s.text = SPLASH;
        } else if (s.kind === "uap") {
          const guess =
            UNKNOWN_TEXT[
              Math.floor(Math.max(0, classAge) / 0.48) % UNKNOWN_TEXT.length
            ];
          s.text =
            guess[
              Math.min(guess.length - 1, Math.floor(Math.max(0, classAge) * 30))
            ];
        } else if (!resolved && s.kind === "geran") {
          const guess =
            GUESS_TEXT[
              Math.floor(Math.max(0, classAge) / 0.17) % GUESS_TEXT.length
            ];
          s.text =
            guess[
              Math.min(guess.length - 1, Math.floor(Math.max(0, classAge) * 24))
            ];
        } else {
          s.text = resolved
            ? s.final
            : s.typed[
                Math.min(
                  s.typed.length - 1,
                  Math.floor(Math.max(0, classAge) * 38),
                )
              ];
        }
        if (
          s.kind !== "interceptor" &&
          s.full &&
          (classAge >= 0 || s.deadAt >= 0) &&
          slots > 0 &&
          (!low || !engagement) &&
          s.alpha > 0.015
        ) {
          s.label = true;
          slots--;
        }
        if (low && engagement) s.full = false;
      }
    }
  }

  function geometry(ctx, s, frame) {
    const scale = frame.scale;
    const x = s.x;
    const y = s.y;
    const r = Math.max(s.r, 4 * scale) * s.box;
    if (s.kind === "interceptor") {
      const d = 5 * scale;
      ctx.moveTo(x - d * 0.65, y - d * 0.35);
      ctx.lineTo(x, y - d);
      ctx.lineTo(x + d * 0.65, y - d * 0.35);
      ctx.moveTo(x + d * 0.65, y + d * 0.35);
      ctx.lineTo(x, y + d);
      ctx.lineTo(x - d * 0.65, y + d * 0.35);
      return;
    }
    const surface =
      s.kind === "ugv" || s.kind === "usv" || s.kind === "sailboat";
    if (surface || !s.full || frame.t - s.start < s.detect) {
      const tickY = y + s.r + 5 * scale;
      ctx.moveTo(x - 3 * scale, tickY);
      ctx.lineTo(x + 3 * scale, tickY);
      ctx.moveTo(x, tickY);
      ctx.lineTo(x, tickY + 3 * scale);
      if (!s.full || frame.t - s.start < s.detect) return;
    }
    const corner = Math.min(r * 0.4, 7 * scale);
    const jitterX = s.kind === "uap" ? Math.sin(frame.t * 53) * 2 * scale : 0;
    for (let side = -1; side <= 1; side += 2) {
      for (let vertical = -1; vertical <= 1; vertical += 2) {
        const px = x + side * r + jitterX;
        const py = y + vertical * r;
        ctx.moveTo(px - side * corner, py);
        ctx.lineTo(px, py);
        ctx.lineTo(px, py - vertical * corner);
      }
    }
    if (s.kind === "geran" && s.deadAt < 0) {
      const length = Math.hypot(s.vx, s.vy) * 0.24;
      const factor = Math.min(1, (32 * scale) / Math.max(1, length)) * 0.24;
      ctx.moveTo(x, y);
      ctx.lineTo(x + s.vx * factor, y + s.vy * factor);
    }
  }

  function draw(frame) {
    if (frame.reduced && states.size === 0) return;
    const ctx = frame.ctx;
    const scale = frame.scale;
    const fontSize = Math.max(9, 10 * scale);
    ctx.save();
    if (cachedScale !== scale) {
      cachedScale = scale;
      font = `${fontSize}px ${FONT_MONO}`;
      spacing = `${0.55 * scale}px`;
      leaderDash[0] = 3 * scale;
      leaderDash[1] = 6 * scale;
    }
    ctx.font = font;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    if ("letterSpacing" in ctx) ctx.letterSpacing = spacing;
    ctx.lineWidth = scale;
    const margin = 7 * scale;
    const available = Math.max(0, frame.w - margin * 2);
    for (const s of states.values()) {
      if (!s.full || (s.kind !== "ugv" && s.kind !== "usv")) continue;
      if (s.finalMeasured !== s.final || s.finalFont !== fontSize) {
        s.finalWidth = ctx.measureText(s.final).width;
        s.finalMeasured = s.final;
        s.finalFont = fontSize;
      }
      const edge = Math.max(s.r, 4 * scale) * s.box + 9 * scale;
      const right = s.x + edge;
      const left = s.x - edge - s.finalWidth;
      const fitsRight =
        right >= margin && right + s.finalWidth <= frame.w - margin;
      const fitsLeft =
        left >= margin && left + s.finalWidth <= frame.w - margin;
      if (s.finalWidth > available || (!fitsRight && !fitsLeft)) {
        s.full = false;
        s.label = false;
      }
    }
    // Quantized opacity keeps independent fades while sharing strokes by palette color.
    for (let color = 0; color < COLORS.length; color++) {
      ctx.strokeStyle = COLORS[color];
      for (let opacity = 1; opacity <= 6; opacity++) {
        ctx.globalAlpha = (opacity * 0.55) / 6;
        ctx.beginPath();
        for (const s of states.values()) {
          if (s.color !== color || Math.ceil((s.alpha / 0.55) * 6) !== opacity)
            continue;
          geometry(ctx, s, frame);
        }
        ctx.stroke();
      }
    }
    ctx.strokeStyle = PALETTE.friendly;
    ctx.globalAlpha = 0.18;
    ctx.setLineDash(leaderDash);
    ctx.beginPath();
    for (const s of states.values()) {
      if (s.kind !== "interceptor" || s.lostAt >= 0) continue;
      let nearest = null;
      let distance = Infinity;
      for (const target of states.values()) {
        if (target.kind !== "geran" || target.deadAt >= 0 || target.lostAt >= 0)
          continue;
        const dx = target.x - s.x;
        const dy = target.y - s.y;
        const d = dx * dx + dy * dy;
        if (d < distance) {
          nearest = target;
          distance = d;
        }
      }
      if (nearest) {
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(nearest.x, nearest.y);
      }
    }
    ctx.stroke();
    ctx.setLineDash(noDash);
    labelCount = 0;
    const lineHeight = fontSize + 6 * scale;
    // Pointer requests get first choice of placement and do not spend a calm slot.
    for (let pass = 0; pass < 2; pass++) {
      for (const s of states.values()) {
        if (s.hover !== (pass === 0)) continue;
        if (!s.label || !s.text || labelCount >= LABEL_LIMIT + 1) continue;
        if (s.measuredText !== s.text || s.measuredFont !== fontSize) {
          s.width = ctx.measureText(s.text).width;
          s.measuredText = s.text;
          s.measuredFont = fontSize;
        }
        const width = s.width;
        if (width > available) continue;
        const edge = Math.max(s.r, 4 * scale) * s.box + 9 * scale;
        let x = s.x + edge;
        if (x + width > frame.w - margin) x = s.x - edge - width;
        x = clamp(x, margin, Math.max(margin, frame.w - margin - width));
        let y = clamp(
          s.y - edge,
          margin + lineHeight / 2,
          Math.max(margin + lineHeight / 2, frame.h - margin - lineHeight / 2),
        );
        // A bounded two-way search avoids pushing a stack of labels off the bottom.
        for (let attempt = 0; attempt < 16; attempt++) {
          let overlap = false;
          for (let j = 0; j < labelCount; j++) {
            if (
              Math.abs(y - labelY[j]) < lineHeight &&
              x < labelX[j] + labelW[j] + margin &&
              x + width + margin > labelX[j]
            )
              overlap = true;
          }
          if (!overlap) break;
          const step = Math.ceil((attempt + 1) / 2) * lineHeight;
          y = clamp(
            s.y - edge + (attempt % 2 === 0 ? step : -step),
            margin + lineHeight / 2,
            Math.max(
              margin + lineHeight / 2,
              frame.h - margin - lineHeight / 2,
            ),
          );
        }
        let blocked = false;
        for (let j = 0; j < labelCount; j++) {
          if (
            Math.abs(y - labelY[j]) < lineHeight &&
            x < labelX[j] + labelW[j] + margin &&
            x + width + margin > labelX[j]
          )
            blocked = true;
        }
        if (blocked) continue;
        labelX[labelCount] = x;
        labelY[labelCount] = y;
        labelW[labelCount++] = width;
        ctx.fillStyle = COLORS[s.color];
        // A label the visitor asked for by pointing reads brighter than ambient ones.
        ctx.globalAlpha = s.hoverStar
          ? Math.min(0.9, s.alpha * 2)
          : Math.min(0.55, s.alpha);
        ctx.fillText(s.text, x, y);
      }
    }
    ctx.restore();
  }

  return { update, draw };
}
