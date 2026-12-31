// Physical checks on every drill variant. Run: node soccer/test/check-motion.js [drill ids] [-v]
import fs from "fs";
import { bake, orient, dir, rightOf, BALL_R, FPS } from "../js/engine.js";
import { DRILLS, buildClip } from "../js/drills.js";

const boot = JSON.parse(fs.readFileSync(new URL("./boot-points.json", import.meta.url)));
const verbose = process.argv.includes("-v");
const only = process.argv.slice(2).filter((a) => a !== "-v");
let bad = 0;

function gap(tr, foot, ball, h = BALL_R) {
  const s = foot === "R" ? 1 : -1, F = dir(tr.yaw), R = rightOf(tr.yaw);
  let m = 9;
  for (const p of boot) {
    const [f, u, r] = orient(p, tr.pitch, tr.roll);
    const x = tr.p[0] + F[0] * f + R[0] * s * r - ball[0], y = tr.p[1] + u - h, z = tr.p[2] + F[1] * f + R[1] * s * r - ball[1];
    m = Math.min(m, Math.hypot(x, y, z));
  }
  return m - BALL_R;
}
function* variants(d) {
  const go = function* (i, o) {
    if (i === d.options.length) return yield o;
    for (const [v] of d.options[i].values) yield* go(i + 1, { ...o, [d.options[i].key]: v });
  };
  for (const foot of ["R", "L"]) for (const side of ["L", "R"]) for (const o of go(0, {})) if (side === "L" || o.exit === "cue") yield { ...o, foot, side };
}

for (const d of DRILLS) if (!only.length || only.includes(d.id)) for (const o of variants(d)) {
  const c = buildClip(d, o), b = bake(c), err = [];
  // 1. at each touch the boot surface meets the ball
  let worstTouch = 0;
  for (const e of b.touches) {
    if (e.air) continue;
    const g = gap({ p: e.ankle, yaw: e.footYaw, pitch: e.pitch, roll: e.roll }, e.foot, e.ball, e.p[1]);
    worstTouch = Math.max(worstTouch, Math.abs(g));
  }
  if (worstTouch > 0.012) err.push(`touch gap ${(worstTouch * 1000).toFixed(0)}mm`);
  // 2. no boot passes through the ball between touches
  let deep = 0, when = 0, who = "";
  for (let i = 0; i < b.N; i += 1) for (const f of ["R", "L"]) {
    const t = i / FPS;
    if (Math.hypot(b.tracks[f][i].p[0] - b.bx[i], b.tracks[f][i].p[2] - b.bz[i]) > 0.45) continue;
    const g = gap(b.tracks[f][i], f, [b.bx[i], b.bz[i]], b.by[i]);
    if (-g > deep) { deep = -g; when = t; who = f; }
  }
  if (deep > 0.03) err.push(`${who} boot inside ball ${(deep * 1000).toFixed(0)}mm @${when.toFixed(2)}`);
  // 3. ball clears the discs
  let clr = 9;
  for (const q of c.obstacles || []) for (let i = 0; i < b.N; i++) clr = Math.min(clr, Math.hypot(b.bx[i] - q.x, b.bz[i] - q.z) - BALL_R - q.r);
  if (clr < 0) err.push(`ball hits disc ${(clr * 1000).toFixed(0)}mm`);
  // 4. legs can reach, body speeds are human
  if (b.over > 0) err.push(`leg overreach ${(b.over * 1000).toFixed(0)}mm`);
  const vmax = Math.max(...b.speed), amax = Math.max(...b.ax.map((x, i) => Math.hypot(x, b.az[i])));
  if (vmax > 7) err.push(`speed ${vmax.toFixed(1)}`);
  if (amax > 9.5) err.push(`accel ${amax.toFixed(1)}`);
  // 5. nothing jumps: ball and boot speed may not change faster than a real touch changes them
  let jump = 0, jt = 0;
  for (let i = 2; i < b.N; i++) for (const f of ["R", "L"]) {
    const p = (k) => b.tracks[f][k].p, d = Math.hypot(...[0, 1, 2].map((k) => (p(i)[k] - 2 * p(i - 1)[k] + p(i - 2)[k]) * FPS));
    if (d > jump) { jump = d; jt = i / FPS; }
  }
  const strike = b.touches.some((e) => e.surf === "insidePass" && Math.abs(e.t - jt) < 0.1);
  if (jump > (strike ? 9 : 3.2)) err.push(`boot jerks ${jump.toFixed(1)}m/s in a frame @${jt.toFixed(2)}`);
  const low = Math.min(...b.py);
  if (low < 0.66) err.push(`pelvis ${low.toFixed(2)}`);
  if (err.length) bad++;
  if (err.length || verbose) console.log(d.id, JSON.stringify(o), `T=${b.T.toFixed(1)} v=${vmax.toFixed(1)} a=${amax.toFixed(1)} hip=${low.toFixed(2)}`, err.join(" | ") || "ok");
}
console.log(bad ? `${bad} variants with problems` : "all variants ok");
process.exitCode = bad ? 1 : 0;
