// Physical checks on every drill variant. Run: node soccer/test/check-motion.js
import fs from "fs";
import { bake, orient, dir, rightOf, BALL_R, FPS } from "../js/engine.js";
import { DRILLS, buildClip } from "../js/drills.js";

const boot = JSON.parse(fs.readFileSync(new URL("./boot-points.json", import.meta.url)));
const verbose = process.argv.includes("-v");
let bad = 0;

function gap(tr, foot, ball) {
  const s = foot === "R" ? 1 : -1, F = dir(tr.yaw), R = rightOf(tr.yaw);
  let m = 9;
  for (const p of boot) {
    const [f, u, r] = orient(p, tr.pitch, tr.roll);
    const x = tr.p[0] + F[0] * f + R[0] * s * r - ball[0], y = tr.p[1] + u - BALL_R, z = tr.p[2] + F[1] * f + R[1] * s * r - ball[1];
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

for (const d of DRILLS) for (const o of variants(d)) {
  const c = buildClip(d, o), b = bake(c), err = [];
  // 1. at each touch the boot surface meets the ball
  let worstTouch = 0;
  for (const e of b.touches) {
    const g = gap({ p: e.ankle, yaw: e.footYaw, pitch: e.pitch, roll: e.roll }, e.foot, e.ball);
    worstTouch = Math.max(worstTouch, Math.abs(g));
  }
  if (worstTouch > 0.012) err.push(`touch gap ${(worstTouch * 1000).toFixed(0)}mm`);
  // 2. no boot passes through the ball between touches
  let deep = 0, when = 0, who = "";
  for (let i = 0; i < b.N; i += 1) for (const f of ["R", "L"]) {
    const t = i / FPS;
    if (Math.hypot(b.tracks[f][i].p[0] - b.bx[i], b.tracks[f][i].p[2] - b.bz[i]) > 0.45) continue;
    const g = gap(b.tracks[f][i], f, [b.bx[i], b.bz[i]]);
    if (-g > deep) { deep = -g; when = t; who = f; }
  }
  if (deep > 0.03) err.push(`${who} boot inside ball ${(deep * 1000).toFixed(0)}mm @${when.toFixed(2)}`);
  // 3. ball clears cones and poles
  let clr = 9;
  for (const q of c.obstacles || []) for (let i = 0; i < b.N; i++) clr = Math.min(clr, Math.hypot(b.bx[i] - q.x, b.bz[i] - q.z) - BALL_R - (q.type === "pole" ? 0.03 : q.r));
  if (clr < 0) err.push(`ball hits cone ${(clr * 1000).toFixed(0)}mm`);
  // the body goes around poles, not through them
  for (const q of c.props) if (q.type === "pole") {
    let near = 9;
    for (let i = 0; i < b.N; i++) near = Math.min(near, Math.hypot(b.px[i] - q.x, b.pz[i] - q.z));
    if (near < 0.27) err.push(`body ${near.toFixed(2)}m from pole`);
  }
  // 4. legs can reach, body speeds are human
  if (b.over > 0) err.push(`leg overreach ${(b.over * 1000).toFixed(0)}mm`);
  const vmax = Math.max(...b.speed), amax = Math.max(...b.ax.map((x, i) => Math.hypot(x, b.az[i])));
  if (vmax > 7) err.push(`speed ${vmax.toFixed(1)}`);
  if (amax > 9.5) err.push(`accel ${amax.toFixed(1)}`);
  const low = Math.min(...b.py);
  if (low < 0.66) err.push(`pelvis ${low.toFixed(2)}`);
  if (err.length) bad++;
  if (err.length || verbose) console.log(d.id, JSON.stringify(o), `T=${b.T.toFixed(1)} v=${vmax.toFixed(1)} a=${amax.toFixed(1)} hip=${low.toFixed(2)}`, err.join(" | ") || "ok");
}
console.log(bad ? `${bad} variants with problems` : "all variants ok");
process.exitCode = bad ? 1 : 0;
