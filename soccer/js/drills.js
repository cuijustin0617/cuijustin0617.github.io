// The drills: choreography (what the engine bakes) plus the coaching text shown beside it.
//
// Every build() returns a clip authored for a right-footed player; the "foot" option mirrors it.
// In the text, {K} is the working foot, {O} the other one, {l}/{r} are left/right and flip when mirrored.
// Carrying (带) and moving the ball sideways (拨) are kept apart: a carry uses drive / laces / outside / toeInside,
// toe down and inside the running stride; "inside" is only for taps, cuts and stops.

import { mirrorClip } from "./engine.js";

const D = Math.PI / 180;
const rot = ([x, z], a) => [x * Math.cos(a) + z * Math.sin(a), -x * Math.sin(a) + z * Math.cos(a)];
const disc = (x, z) => ({ type: "disc", x, z, r: 0.1 });
const gate = (x, z, yaw, side) => ({ type: "gate", x, z, yaw, side, w: 1.6 });
const discsOf = (props) => props.filter((p) => p.type === "disc");

/** Burst away after the last touch of a move: big touches at match speed, then stop the ball under the sole. */
function sprintOut(from, t, yaw, foot, { first = 2.3, second = 2.7, note } = {}) {
  const u = [Math.sin(yaw), Math.cos(yaw)];
  const p = (d) => [from[0] + u[0] * d, from[1] + u[1] * d];
  return {
    touches: [
      { t, foot, surf: "drive", ball: p(first), face: yaw, say: note || "追上球，跑步中顺势再推一脚", dir: "向前，放大" },
      { t: t + 0.66, foot, surf: "drive", ball: p(first + second), face: yaw, say: "收小，准备减速", dir: "向前，收小" },
      { t: t + 1.4, foot, surf: "sole", ball: p(first + second + 1.8), face: yaw, say: "踩停", dir: "停住" },
    ],
    T: t + 1.4 + 0.9,
  };
}

// ------------------------------------------------------------------ straight-line carrying
function drive(o) {
  const L = +o.dist, touches = [];
  let t = 1.0, z = 0, i = 0;
  const X = () => 0.05 * (i % 2 ? 1 : -1);
  const add = (x) => touches.push({ t, foot: "R", surf: "drive", ball: [X(), z], face: 0, steps: i ? 2 : undefined, ...x }), go = (dz, dt) => ((z += dz), (t += dt), i++);
  const small = { say: "脚尖朝下微内扣，跑步的步子里顺势一推，不停步", dir: "向前，一步以内" };
  add({ say: "起步就推，身体前倾", dir: "向前" });
  if (o.tech === "speed") {
    go(1.5, 0.56); add({ ...small, say: "第二脚开始放大" });
    const n = Math.max(1, Math.round((L - 4) / 3.9));
    go(2.5, 0.68);
    for (let k = 0; k < n; k++) { add({ steps: k ? 4 : 2, big: 1, say: "前面没人就趟大，跑三四步再碰下一脚，抬头", dir: "向前，三到四米" }); go(k < n - 1 ? 4.1 : 3.4, k < n - 1 ? 0.88 : 0.8); }
    add({ steps: 4, say: "收小，准备减速", dir: "向前，收小" });
    go(1.7, 0.74);
  } else {
    go(1.0, 0.5);
    const cyc = () => { add(small); go(1.35, 0.48); };
    if (o.tech === "close") { while (z < L - 2.4) cyc(); add({ say: "收小，准备减速", dir: "向前，收小" }); go(1.0, 0.52); }
    else {
      const reps = L > 12 ? 2 : 1;
      for (let r = 0; r < reps; r++) {
        for (let k = 0; k < 3; k++) cyc();
        add({ say: "突然收住：上身抬起，像要停球", dir: "向前，几乎不动" }); go(0.62, 0.52);
        add({ say: "停这半拍，防守人也会跟着停", dir: "向前，轻碰" }); go(0.55, 0.56);
        add({ surf: "laces", big: 1, say: "马上推大，两步内到全速", dir: "向前，突然变速" }); go(2.5, 0.68);
        add({ big: 1, say: "追上球再推，把人甩在身后", dir: "向前，放大" }); go(1.9, 0.58);
      }
      add({ say: "收小，准备减速", dir: "向前，收小" }); go(1.4, 0.6);
    }
  }
  add({ surf: "sole", say: "踩停", dir: "停住" });
  const props = [];
  for (const q of [-0.8, z + 0.4]) props.push(disc(-1, q), disc(1, q));
  return { start: { pos: [0.1, -1.2], face: 0 }, touches, T: t + 0.95, props, obstacles: [], lead: 2, leadTime: 0.68, lean: 0.08 };
}

// ------------------------------------------------------------------ cone weave
function weave(o) {
  const s = +o.gap, n = 6, touches = [], w = s < 1.2 ? 0.28 : 0.29;
  let t = 0.95;
  const at = (i) => i * s + 0.05 * s;
  const X = (i) => (i % 2 ? w : -w); // even discs on the right, odd on the left
  if (o.tech === "one") {
    const T = { 1: 0.62, 1.5: 0.68, 2: 0.92 }[s], steps = s === 2 ? 4 : 2;
    touches.push({ t, foot: "R", surf: "outside", ball: [0.02, -0.95 * s], face: 0, say: "外脚背把球带到第一个碟的{r}侧", dir: "{r}前方" });
    t += T;
    for (let i = 0; i < n; i++, t += T) {
      const even = i % 2 === 0;
      touches.push({
        t, foot: "R", surf: even ? "toeInside" : "outside", ball: [X(i), at(i)], face: even ? 0.1 : -0.1, steps, lat: even ? 0.02 : 0.1,
        say: even ? "脚尖朝下，用大脚趾根那一侧带着球走弧线" : "脚尖微内扣，外脚背顺着跑动带出去",
        dir: even ? "{l}前方" : "{r}前方",
      });
    }
  } else {
    // inside of one foot, straight onto the outside of the other
    const T = { 1: 0.8, 1.5: 0.9, 2: 1.02 }[s], q = 0.31;
    touches.push({ t, foot: "R", surf: "outside", ball: [0.02, -0.7 * s], face: 0, say: "外脚背把球带到第一个碟的{r}侧", dir: "{r}前方" });
    t += T - 0.1;
    for (let i = 0; i < n; i++, t += T) {
      const even = i % 2 === 0, a = even ? "R" : "L", b = even ? "L" : "R", x = X(i);
      touches.push({ t, foot: a, surf: "inside", ball: [x, at(i)], face: 0, lat: 0.2, steps: i ? 2 : undefined, say: "脚内侧横拨，球只走半个身位", dir: even ? "{l}" : "{r}" });
      if (i < n - 1)
        touches.push({ t: t + q, foot: b, surf: "outside", ball: [x * 0.12, at(i) + 0.36 * s], face: 0, lat: 0.1, steps: 1, say: "另一只脚马上用外脚背带走", dir: even ? "{l}前方，加速" : "{r}前方，加速" });
    }
  }
  // the exit: this is the part that wins the duel
  const zEnd = at(n - 1), end = [0, zEnd + 0.7 + 0.1 * s];
  t += 0.05;
  const props = Array.from({ length: n }, (_, i) => disc(0, i * s));
  let yaw = 0, cue = null;
  const looks = [], notes = [];
  if (o.exit === "cue") {
    const sd = o.side === "L" ? 1 : -1;
    yaw = sd * 33 * D;
    const g = (k) => [end[0] + Math.sin(k * 33 * D) * 4.3, end[1] + Math.cos(33 * D) * 4.3];
    const L = g(1), R = g(-1);
    props.push(gate(L[0], L[1], 33 * D, "L"), gate(R[0], R[1], -33 * D, "R"));
    const tc = touches[touches.length - 1].t - 0.35;
    cue = { t: tc, side: o.side };
    notes.push({ t0: tc + 0.36, t1: t - 0.2, title: "抬头", say: "哪边亮，就往哪边冲" });
    looks.push({ t0: tc + 0.42, t1: t - 0.12, at: [0, 0.8, end[1] + 4.5] });
  } else props.push(gate(0, end[1] + 4.3, 0));
  const lastFoot = touches[touches.length - 1].foot;
  let ef = "R", surf = "laces", say = "推出两三米，立刻冲刺", d = "向前，突然变速";
  if (o.exit === "cue") {
    const left = o.side === "L";
    ef = left ? "L" : "R";
    surf = "outside";
    say = "用亮灯那一侧的外脚背趟出去";
    d = left ? "{l}前方，突然变速" : "{r}前方，突然变速";
  }
  touches.push({ t, foot: ef, surf, ball: end, face: yaw * 0.55, say, dir: d, big: 1, steps: ef === lastFoot ? 2 : 3 });
  const out = sprintOut(end, t + 0.62, yaw, ef);
  touches.push(...out.touches);
  return { start: { pos: [0.12, touches[0].ball[1] - 0.95], face: 0 }, touches, looks, notes, T: out.T, props, obstacles: discsOf(props), cue, lead: 2, leadTime: 0.66, smooth: s < 1.2 ? 0.1 : 0.075 };
}

// ------------------------------------------------------------------ ball mastery on the spot
function taps(o) {
  const n = +o.reps, touches = [], push = (x) => touches.push(x);
  let t = 1.0, z = 0;
  if (o.tech === "bell") {
    for (let i = 0; i < n * 2; i++, t += 0.34, z += 0.045) {
      const r = i % 2 === 0, x = r ? -0.09 : 0.09;
      push({ t, foot: r ? "R" : "L", surf: "inside", ball: [x, z], face: 0, fwd: 0.16, lat: 0.15, steps: i ? 1 : undefined, tap: 1, say: "两脚内侧来回拨，脚跟离地，膝盖弯", dir: r ? "{l}" : "{r}" });
    }
  } else if (o.tech === "roll") {
    for (let i = 0; i < n; i++, z += 0.1) {
      const r = i % 2 === 0, k = r ? 1 : -1;
      push({ t, foot: r ? "R" : "L", surf: "sole", ball: [-0.2 * k, z], ball2: [0.14 * k, z + 0.03], hold: 0.24, face: 0, fwd: 0.27, lat: r ? 0.12 : 0.12, steps: i ? 2 : undefined, say: "前脚掌从球顶滚过去，球横穿身前", dir: r ? "横向往{l}" : "横向往{r}" });
      push({ t: t + 0.52, foot: r ? "L" : "R", surf: "inside", ball: [0.23 * k, z + 0.05], face: 0, fwd: 0.18, lat: 0.13, steps: 1, tap: 1, say: "另一只脚内侧挡住，拨回来", dir: r ? "{r}" : "{l}" });
      t += 1.04;
    }
  } else {
    for (let i = 0; i < n; i++) {
      const r = i % 2 === 0, k = r ? 1 : -1, f = r ? "R" : "L";
      push({ t, foot: f, surf: "sole", ball: [-0.12 * k, z + 0.12], ball2: [-0.14 * k, z - 0.2], hold: 0.26, face: 0, fwd: 0.34, lat: 0.06, steps: i ? 3 : undefined, say: "前脚掌踩球顶，拉回脚下", dir: "向后拉 30 厘米" });
      push({ t: t + 0.72, foot: f, surf: "inside", ball: [-0.13 * k, z - 0.21], face: 0.14 * k, fwd: 0.12, lat: 0.16, steps: 2, tap: 1, say: "同一只脚内侧，斜前方推出去", dir: r ? "{l}前方" : "{r}前方" });
      t += 1.42; z += 0.1;
    }
  }
  const e = [-0.1, z + 0.12];
  const lf = touches[touches.length - 1].foot;
  t += 0.02;
  push({ t, foot: "R", surf: "outside", ball: e, face: -0.25, steps: lf === "R" ? 2 : 1, big: 1, say: "突然用外脚背趟出去，冲三步", dir: "{r}前方，突然变速" });
  const out = sprintOut(e, t + 0.64, -28 * D, "R", { first: 2.0, second: 2.3 });
  touches.push(...out.touches);
  const g = [e[0] + Math.sin(-28 * D) * 3.6, e[1] + Math.cos(-28 * D) * 3.6];
  return { start: { pos: [0, touches[0].ball[1] - 0.9], face: 0 }, touches, T: out.T, props: [gate(g[0], g[1], -28 * D, "R")], obstacles: [], lead: 2, leadTime: 0.68, smooth: 0.1, low: [{ t: (touches[0].t + t) / 2, d: 0.085, w: (t - touches[0].t) / 2 + 0.6 }] };
}

// ------------------------------------------------------------------ four-disc square
function square(o) {
  const L = +o.size, h = L / 2, m = 0.45, e = h + m, touches = [];
  const tech = o.tech;
  const K = tech === "outside" ? "L" : "R";
  let t = 1.0;
  const local = (z, side) => rot([-e, z], side * 90 * D);
  const push = (side, z, x) => touches.push({ ball: local(z, side), ...x });
  push(0, -e + 0.2, { t, foot: K, surf: "drive", face: 0, say: "起步推一脚", dir: "向前" });
  for (let k = 0; k < 4; k++) {
    const yaw = k * 90 * D;
    // straight: accelerate, then two shorter touches to set up the cut
    const a = k === 0 ? 0.2 : 0;
    const from = -e + a, lead = 1.25, prep = 1.15, last = 0.9;
    const mid = 2 * e - a - lead - prep - last, n = Math.max(1, Math.round(mid / 1.9)), d = mid / n;
    let z = from + lead;
    t += k === 0 ? 0.6 : tech === "sole" ? 0.66 : 0.54;
    for (let i = 0; i < n; i++) {
      push(k, z, { t, foot: K, surf: "drive", face: yaw, steps: i ? 2 : tech === "sole" && k ? 3 : 2, say: i ? "继续推，抬头看下一个碟" : "转出来第一件事是加速", dir: "向前，放大", big: 1 });
      z += d;
      t += 0.24 + d * 0.16;
    }
    push(k, z, { t, foot: K, surf: "drive", face: yaw, steps: 2, say: "收小，重心下沉", dir: "向前，收小" });
    t += 0.48;
    push(k, z + prep, { t, foot: K, surf: "drive", face: yaw, steps: 2, say: "再收一脚，小碎步", dir: "向前，更小" });
    t += 0.56;
    const ny = yaw + 90 * D;
    if (k === 3) {
      push(k, e - last + 0.7, { t: t + 0.05, foot: K, surf: "sole", face: yaw, steps: 2, say: "踩停", dir: "停住" });
      break;
    }
    if (tech === "inside") {
      push(k, e, { t, foot: "R", surf: "inside", k: 0.95, face: yaw + 38 * D, fwd: 0.3, lat: 0.24, steps: 2, cut: 1, say: "脚绕到球前，用脚内侧扣向新方向", dir: "向{l}转 90°" });
    } else if (tech === "outside") {
      push(k, e, { t, foot: "L", surf: "outsideWide", k: 0.8, face: yaw + 34 * D, fwd: 0.27, lat: 0.02, steps: 2, cut: 1, say: "脚尖内扣伸到球前，小脚趾一侧勾走", dir: "向{l}转 90°" });
    } else {
      const c = local(e, k), b = [c[0] - Math.sin(yaw) * 0.3 + Math.sin(ny) * 0.16, c[1] - Math.cos(yaw) * 0.3 + Math.cos(ny) * 0.16];
      touches.push({ t, foot: "R", surf: "sole", ball: c, ball2: b, hold: 0.28, face: yaw + 14 * D, fwd: 0.38, steps: 2, cut: 1, say: "前脚掌踩球顶，往回拉", dir: "向后拉 30 厘米" });
      // next straight starts where the drag left the ball
      touches.push({ t: t + 0.62, foot: "L", surf: "outside", ball: b, face: yaw + 62 * D, fwd: 0.2, lat: 0.06, steps: 1, cut: 1, say: "马上换脚，{O}外脚背推向新方向", dir: "向{l}转 90°" });
      t += 0.62;
    }
  }
  const lastT = touches[touches.length - 1].t;
  const props = [[-h, h], [h, h], [h, -h], [-h, -h]].map(([x, z]) => disc(x, z));
  const s0 = touches[0].ball;
  return { start: { pos: [s0[0] + (K === "R" ? 0.1 : -0.1), s0[1] - 1.05], face: 0 }, touches, T: lastT + 0.95, props, obstacles: props, lead: 2, leadTime: 0.68, smooth: 0.06, low: touches.filter((q) => q.cut).map((q) => ({ t: q.t, d: 0.05, w: 0.4 })) };
}

// ------------------------------------------------------------------ shuttle with 180-degree turns
function shuttle(o) {
  const L = +o.dist, touches = [], keys = [], tech = o.tech, low = [];
  let t = 1.0;
  const legs = 3, sideOfLeg = tech === "inside" ? 1 : -1;
  for (let k = 0; k < legs; k++) {
    const up = k % 2 === 0, yaw = sideOfLeg * k * 180 * D, sg = up ? 1 : -1;
    const z = (d) => (up ? d : L - d), X = 0.02 * sg;
    const first = k ? 1.25 : 0, end = k === legs - 1;
    let d = first;
    if (!k) { touches.push({ t, foot: "R", surf: "drive", ball: [X, z(0)], face: 0, say: "起步推大", dir: "向前" }); d = 1.3; t += 0.6; } else t += tech === "sole" ? 0.86 : 0.6;
    const mid = L - 2.0 - d, n = Math.max(1, Math.round(mid / 1.9)), st = mid / n;
    for (let i = 0; i < n; i++) { touches.push({ t, foot: "R", surf: "drive", ball: [X, z(d)], face: yaw, steps: 2, big: 1, say: i || !k ? "全速推进" : "转出来两步内到全速", dir: "向前，放大" }); d += st; t += 0.24 + st * 0.16; }
    touches.push({ t, foot: "R", surf: "drive", ball: [X, z(L - 2.0)], face: yaw, steps: 2, say: "收小，开始刹车", dir: "向前，收小" });
    t += 0.5;
    touches.push({ t, foot: "R", surf: "drive", ball: [X, z(L - 0.85)], face: yaw, steps: 2, say: "再收，屁股往下坐", dir: "向前，更小" });
    t += 0.62;
    if (end) { touches.push({ t, foot: "R", surf: "sole", ball: [X, z(L - 0.1)], face: yaw, steps: 2, say: "踩停", dir: "停住" }); break; }
    if (tech === "inside") low.push({ t, d: 0.02, w: 0.5 });
    const b = [X, z(L)];
    if (tech === "inside") touches.push({ t, foot: "R", surf: "inside", ball: b, k: 0.95, face: yaw + 72 * D, fwd: 0.24, lat: 0.2, steps: 2, cut: 1, say: "支撑脚踩过球，脚内侧从前面把球扣回来", dir: "掉头 180°" });
    else if (tech === "outside") touches.push({ t, foot: "R", surf: "outsideWide", ball: b, k: 0.95, face: yaw - 66 * D, fwd: 0.27, lat: 0.03, steps: 2, cut: 1, say: "脚尖内扣伸到球前，外脚背勾回来", dir: "掉头 180°" });
    else touches.push({ t, foot: "R", surf: "sole", ball: b, ball2: [X, z(L - 0.42)], hold: 0.3, face: yaw - 28 * D, fwd: 0.36, steps: 2, cut: 1, say: "前脚掌踩住球顶往回拉，身体跟着转", dir: "掉头 180°" });
  }
  const props = [disc(-0.9, -0.3), disc(0.9, -0.3), disc(-0.9, L + 0.35), disc(0.9, L + 0.35)];
  return { start: { pos: [0.1, -1.1], face: 0 }, touches, keys, T: t + 0.95, props, obstacles: [], lead: 2, leadTime: 0.68, low, smooth: 0.06 };
}

// ------------------------------------------------------------------ beat the defender (a disc)
function feint(o) {
  const touches = [], tilt = [], props = [], low = [], n = +o.count, notes = [];
  let t = 1.0, z = 0, x = 0;
  const T = (q) => touches.push({ t, ...q });
  T({ foot: "R", surf: "drive", ball: [x, z], face: 0, say: "正对防守人带过去", dir: "向前" });
  for (let k = 0; k < n; k++) {
    // k odd: the same move with the other foot
    const M = k % 2 === 0, A = M ? "R" : "L", B = M ? "L" : "R", s = M ? 1 : -1;
    const r = M ? "{r}" : "{l}", l = M ? "{l}" : "{r}", oth = M ? "{O}" : "{K}";
    const prev = touches[touches.length - 1].foot;
    z += k ? 1.7 : 1.3; t += k ? 0.6 : 0.56;
    T({ foot: A, surf: "drive", ball: [x, z], face: 0, steps: prev === A ? 2 : 3, say: "带小一点，抬头看他的脚", dir: "向前，小" });
    z += 1.15; t += 0.5;
    T({ foot: A, surf: "drive", ball: [x, z], face: 0, steps: 2, say: "放慢半拍，引他靠近", dir: "向前，很慢" });
    const D0 = z + 2.35;
    props.push(disc(x, D0));
    if (o.tech === "scissor") {
      // circle the ball from inside to outside, land wide, leave with the other foot
      t += 0.54; z += 0.8;
      T({ foot: A, air: 1, ball: [x, z], face: 0, steps: 2, swing: 0.5, fwd: 0.33, lat: -0.02, wide: 0.1, k: 0,
        way: [[-0.11, -0.2, -0.02, 0.2, 20, 0], [-0.01, -0.06, 0.24, 0.23, 12, 0], [0.08, 0.2, 0.17, 0.17, 8, 8]], say: `从球前面绕一圈，不碰球，重重踩到${r}边`, dir: "不动" });
      tilt.push({ t: t + 0.12, r: 0.13 * s, w: 0.3 });
      t += 0.38; z += 0.36;
      const nx = x + 0.85 * s;
      T({ foot: B, surf: "outside", ball: [x, z], face: 0.3 * s, steps: 1, big: 1, cut: 1, say: `${oth}外脚背趟出去，从他身边过`, dir: `${l}前方，突然变速` });
      x = nx; z += 2.0; t += 0.64;
      T({ foot: B, surf: "drive", ball: [x, z], face: 0.12 * s, steps: 2, big: 1, say: "两步内到全速，再推一脚", dir: "向前，放大" });
    } else if (o.tech === "body") {
      t += 0.32; z += 0.5;
      T({ foot: B, air: 1, ball: [x, z], face: 0.12 * s, steps: 1, swing: 0.55, fwd: 0.33, lat: -0.16, wide: 0.24,
        way: [[-0.02, 0.24, 0.02, 0.19, 14, 6]], say: `向${l}大跨一步，肩膀跟着沉，骗他动`, dir: "不动" });
      tilt.push({ t: t + 0.14, r: -0.24 * s, w: 0.3 }); low.push({ t: t + 0.18, d: 0.07, w: 0.4 });
      t += 0.4; z += 0.36;
      T({ foot: A, surf: "outside", ball: [x, z], face: -0.3 * s, steps: 1, big: 1, cut: 1, lat: 0.02, say: "外脚背反方向趟出去", dir: `${r}前方，突然变速` });
      x -= 0.85 * s; z += 2.1; t += 0.66;
      T({ foot: A, surf: "drive", ball: [x, z], face: -0.12 * s, steps: 2, big: 1, say: "两步内到全速，再推一脚", dir: "向前，放大" });
    } else {
      t += 0.56; z += 0.95;
      T({ foot: A, surf: "inside", ball: [x - 0.05 * s, z], k: 0.6, face: 0, fwd: 0.2, lat: 0.2, steps: 2, cut: 1, say: "脚内侧横拨，球从他脚前过", dir: l });
      low.push({ t: t + 0.1, d: 0.05, w: 0.4 });
      t += 0.32; z += 0.22;
      T({ foot: B, surf: "toeInside", ball: [x + 0.5 * s, z], face: 0.06 * s, lat: 0.1, steps: 1, big: 1, say: `${oth}内侧马上推向前，一二两拍连着`, dir: "向前，突然变速" });
      x += 0.62 * s; z += 1.9; t += 0.66;
      T({ foot: B, surf: "drive", ball: [x, z], face: 0, steps: 2, big: 1, say: "两步内到全速", dir: "向前，放大" });
    }
  }
  const f = touches[touches.length - 1].foot;
  z += 2.0; t += 0.6;
  T({ foot: f, surf: "drive", ball: [x, z], face: 0, steps: 2, say: "收小，准备减速", dir: "向前，收小" });
  z += 1.7; t += 0.72;
  T({ foot: f, surf: "sole", ball: [x, z], face: 0, steps: 2, say: "踩停", dir: "停住" });
  return { start: { pos: [0.1, -1.15], face: 0 }, touches, tilt, low, notes, T: t + 0.95, props, obstacles: discsOf(props), lead: 2, leadTime: 0.68 };
}

// ------------------------------------------------------------------ wall pass, scan, half-turn
function wall(o) {
  const dist = +o.dist, touches = [], looks = [], cues = [], keys = [], notes = [];
  const b0 = [-0.12, 0.32], zw = dist + b0[1];
  const gR = [-3.0, -2.9], gL = [3.0, -2.9];
  const out = dist / 10.5, back = dist / 6.6;
  let t = 1.25;
  const passBall = (first, from) => {
    touches.push({ t, foot: "R", surf: "insidePass", ball: from, face: -0.16, k: first ? 0 : 0.55, swing: 0.6, back: 0.05, steps: first ? undefined : 4, big: 1,
      say: first ? "支撑脚踩在球旁，脚踝锁死，脚弓推球中部" : "身后有人：不停球，直接做回去", dir: "对墙，地面球" });
  };
  const rebound = (from, to) => {
    const tw = t + out, u = out / (out + back);
    touches.push({ t: tw, ball: [from[0] + (to[0] - from[0]) * u, zw - 0.11] });
    // over the shoulder while the ball travels to the wall, again just before it arrives
    looks.push({ t0: t + 0.14, t1: t + 0.14 + 0.36, at: [gR[0], 0.9, gR[1]] });
    const red = o.tech === "set" && touches.length < 3;
    notes.push({ t0: t + 0.12, t1: t + 0.62, title: "回头看", say: red ? "红灯：身后有人，准备一脚做回" : "绿灯：{r}后方是空的，准备转过去" });
    t = tw + back;
    notes.push({ t0: t - 0.64, t1: t - 0.34, title: "再看一眼", say: red ? "人还在，别停球" : "确认空当，侧身打开" });
    looks.push({ t0: t - 0.62, t1: t - 0.36, at: [gR[0], 0.9, gR[1]] });
  };
  let from = b0;
  passBall(true, from);
  if (o.tech === "set") {
    cues.push({ t: t + 0.2, side: "R", color: "red" }, { t: t + 0.2, side: "L", color: "red" });
    const to = [-0.16, 0.3];
    rebound(from, to);
    passBall(false, to);
    from = to;
    cues.push({ t: t + 0.2, side: "R", color: "green" }, { t: t + 0.2, side: "L", color: "" });
  } else cues.push({ t: t + 0.2, side: "R", color: "green" });
  let r;
  if (o.tech === "outside") {
    r = [-0.3, 0.2];
    rebound(from, r);
    touches.push({ t, foot: "R", surf: "outsideWide", ball: r, k: 0.6, face: -0.42, fwd: 0.22, lat: 0.12, cut: 1, big: 1, say: "脚尖内扣，外脚背顺着来球领走", dir: "{r}后方，第一脚就过人" });
    keys.push({ t: t - 0.4, face: -0.12 });
  } else {
    r = [-0.42, -0.22];
    rebound(from, r);
    keys.push({ t: t - 0.42, face: -62 * D });
    touches.push({ t, foot: "R", surf: "inside", ball: r, k: 0.7, face: -86 * D, fwd: 0.26, lat: 0.16, cut: 1, big: 1, say: "侧身让球滚过身前，后脚内侧领出去", dir: "{r}后方，朝空当" });
  }
  const yaw = Math.atan2(gR[0] - r[0], gR[1] - r[1]);
  const y = yaw > 0 ? yaw - 2 * Math.PI : yaw;
  const e = sprintOut(r, t + 0.66, y, "R", { first: 1.95, second: 2.35, note: "一步追上球，推着加速过门" });
  touches.push(...e.touches);
  const props = [{ type: "wall", x: 0, z: zw, w: 4.2, h: 2 }, gate(gR[0], gR[1], y + Math.PI, "R"), gate(gL[0], gL[1], -y + Math.PI, "L")];
  return { start: { pos: [0.12, -0.75], face: 0 }, touches, keys, looks, notes, T: e.T, props, cues, lead: 2, leadTime: 0.72, friction: 1.4, smooth: 0.05 };
}

// ------------------------------------------------------------------ flick up, juggle low, throw it high, kill it, go
function air(o) {
  const touches = [], low = [];
  let t = 1.0;
  const J = (q) => touches.push({ t, ...q }), bounce = (dt, ball) => touches.push({ t: t + dt, ball });
  J({ foot: "R", surf: "sole", ball: [-0.1, 0.46], ball2: [-0.11, 0.2], hold: 0.26, face: 0, fwd: 0.34, say: "前脚掌往回拉，让球滚起来", dir: "向后拉" });
  t += 0.72;
  J({ foot: "R", surf: "scoop", ball: [-0.11, 0.27], face: 0, fwd: 0.38, lat: 0.09, steps: 2, say: "脚尖插到球下面，往上挑", dir: "向上" });
  t += 0.62;
  for (let i = 0; i < 4; i++) {
    const r = i % 2 === 1;
    J({ foot: r ? "R" : "L", surf: "lift", h: 0.42, ball: [r ? -0.07 : 0.07, 0.24], face: 0, steps: 1, toe: 0, swing: 0.5, say: "脚踝锁死，鞋带位置碰球，不高过腰", dir: "向上，低" });
    t += 0.5;
  }
  J({ foot: "L", surf: "lift", h: 0.42, ball: [0.05, 0.26], face: 0, steps: 1, swing: 0.5, big: 1, say: "用力一脚，颠到头顶以上", dir: "高高向上" });
  t += +o.high;
  const ny = -38 * D, c = [-0.1, 0.75];
  if (o.tech === "laces") {
    J({ foot: "R", surf: "lift", h: 0.52, ball: c, ball2: [c[0] - 0.02, c[1] + 0.05], h2: 0.175, hold: 0.18, face: -0.1, steps: 3, swing: 0.45, cut: 0, say: "抬脚迎球，碰到的瞬间跟着往下撤", dir: "停在脚边" });
    low.push({ t: t + 0.15, d: 0.05, w: 0.4 });
    const g = [c[0] - 0.05, c[1] + 0.24];
    bounce(0.32, g);
    t += 0.68;
    J({ foot: "R", surf: "outside", ball: [g[0] - 0.03, g[1] + 0.08], face: ny * 0.6, steps: 2, big: 1, say: "球一落地，外脚背带走", dir: "{r}前方，加速" });
  } else {
    bounce(-0.1, [c[0], c[1]]);
    J({ foot: "R", surf: "inside", h: 0.17, ball: [c[0], c[1] + 0.02], n: ny + 0.7, face: ny - 0.5, fwd: 0.2, lat: 0.2, steps: 3, cut: 1, c: 0.07, say: "球弹起的一瞬间，脚内侧斜着压住，直接领走", dir: "{l}前方，第一脚就离开" });
    low.push({ t, d: 0.06, w: 0.4 });
  }
  const last = touches[touches.length - 1], yw = o.tech === "laces" ? ny : 34 * D, from = last.ball;
  if (o.tech !== "laces") bounce(0.22, [from[0] + Math.sin(yw) * 0.55, from[1] + Math.cos(yw) * 0.55]);
  const e = sprintOut(from, t + 0.7, yw, "R", { first: 1.9, second: 2.2, note: "追上球，跑起来带" });
  if (o.tech !== "laces") { e.touches[0].steps = 2; }
  touches.push(...e.touches);
  touches.sort((a, b) => a.t - b.t);
  const g = [from[0] + Math.sin(yw) * 3.4, from[1] + Math.cos(yw) * 3.4];
  return { start: { pos: [0.05, -0.75], face: 0 }, touches, T: e.T, props: [gate(g[0], g[1], yw, "R")], obstacles: [], low: [...low, { t: 2.6, d: 0.03, w: 2.6 }], lead: 2, leadTime: 0.7, smooth: 0.09 };
}

// ------------------------------------------------------------------ library
// amount: [what, rest, minutes]. Minutes are the whole block, rests included.
export const DRILLS = [
  {
    id: "drive", cat: "直线带球", name: "直线带球变速", build: drive, metric: "dist",
    goal: "跑步和带球是同一个动作，球永远在下一步里",
    options: [
      { key: "tech", label: "带法", values: [["close", "贴身小步带"], ["speed", "大步趟球"], ["stop", "急停急起"]] },
      { key: "dist", label: "距离", values: [["10", "10 米"], ["15", "15 米"], ["20", "20 米"]] },
    ],
    amount: ["10 趟，左右脚各 5 趟", "走回起点", 6],
    setup: "起点、终点各放两个碟。",
    points: ["脚尖朝下微内扣，用鞋带外侧推球", "碰球不减速，不要为了碰球垫步", "两脚之间抬头"],
    fault: "用脚弓推着走。脚尖朝外就跑不起来，脚弓留给传球和变向。",
    match: "反击推进，或边路身前有空当。",
    call: { words: ["停", "冲"], how: "听到“停”立刻收住，听到“冲”立刻加速。" },
  },
  {
    id: "weave", cat: "绕碟", name: "绕碟接变速", build: weave, metric: "gap",
    goal: "小空间里控住球，然后突然甩开人",
    options: [
      { key: "tech", label: "触球", values: [["one", "单脚带 里外侧"], ["both", "双脚 一拨一带"]] },
      { key: "gap", label: "间距", values: [["1", "1 米"], ["1.5", "1.5 米"], ["2", "2 米"]] },
      { key: "exit", label: "出口", values: [["cue", "看灯选边"], ["straight", "直线冲刺"]] },
    ],
    amount: ["12 趟，左右脚各 6 趟", "走回起点", 6],
    setup: "6 个碟一条线，最后一个碟后 4 米摆门。",
    points: ["每一步都碰得到球", "膝盖弯，肩膀跟着球晃", "过最后一个碟，三步内到全速"],
    fault: "从头到尾一个速度。碟阵里可以慢，出口必须快。",
    match: "边路被贴住时，用小触球让他重心动，再趟开。",
    call: { words: ["左", "右"], how: "穿碟时听到哪边，马上从那边冲出去。" },
  },
  {
    id: "taps", cat: "拨球", name: "原地拨球接突破", build: taps, metric: "reps", cam: [2.6, 1.5, 3.2],
    goal: "练脚感：两只脚都能随时把球挪开",
    options: [
      { key: "tech", label: "动作", values: [["bell", "左右内侧拨"], ["roll", "脚底横拉"], ["vee", "V 字拉推"]] },
      { key: "reps", label: "几下后突破", values: [["4", "4 下"], ["6", "6 下"], ["8", "8 下"]] },
    ],
    amount: ["每个动作 2 组，每组 30 秒", "每组后 20 秒", 5],
    setup: "一块两米见方的地方，前面留 5 米冲刺。",
    points: ["脚跟离地，重心在前脚掌", "球不离开身体下方", "拨着拨着突然冲出去"],
    fault: "只在原地拨。每一组都要以突破结束。",
    match: "停住球面对防守人，等他伸脚的那一下。",
    call: { words: ["左", "右"], how: "拨球时听到哪边，马上往那边趟出去。" },
  },
  {
    id: "square", cat: "变向", name: "正方形 90° 变向", build: square, metric: "size", cam: [-4.2, 2.1, 4.4], turn: 1,
    goal: "高速中减速、变向、再加速",
    options: [
      { key: "tech", label: "动作", values: [["inside", "脚内侧扣"], ["outside", "外脚背勾"], ["sole", "脚底拉加外推"]] },
      { key: "size", label: "边长", values: [["4", "4 米"], ["6", "6 米"], ["8", "8 米"]] },
    ],
    amount: ["12 圈，左转右转各 6 圈", "每圈后 30 秒", 9],
    setup: "4 个碟摆成正方形，球走外侧。",
    points: ["进碟前先收小一脚，重心下沉", "切直角，不画弧线", "变向后两步内加速"],
    fault: "扣完站住看球。变向的一半是出来那两步。",
    match: "防守人从侧面封过来，你扣到他身后。",
    call: { words: ["内侧", "外脚背", "脚底"], how: "到碟前，用喊到的动作变向。" },
  },
  {
    id: "shuttle", cat: "折返", name: "带球折返 180° 转身", build: shuttle, metric: "dist", cam: [4.6, 1.9, 2.6],
    goal: "全速带球，急停掉头，再全速离开",
    options: [
      { key: "tech", label: "转身", values: [["inside", "脚内侧扣回"], ["outside", "外脚背勾回"], ["sole", "脚底拉回"]] },
      { key: "dist", label: "距离", values: [["5", "5 米"], ["8", "8 米"], ["10", "10 米"]] },
    ],
    amount: ["6 组，每种转身 2 组，每组 2 个来回", "每组后 45 秒", 8],
    setup: "两条线，各放两个碟。",
    points: ["转身前两步降重心", "身体始终在防守人和球之间", "转出来第一脚就推大"],
    fault: "冲过头再绕回来。最后两脚要收小。",
    match: "下底被封死，掉头回传或内切。",
    call: { words: ["转"], how: "跑动中听到“转”，马上掉头，不等到线。" },
  },
  {
    id: "feint", cat: "过人", name: "假动作过人", build: feint, metric: "count",
    goal: "先骗他的重心，再从另一边走",
    options: [
      { key: "tech", label: "动作", values: [["scissor", "单车"], ["body", "沉肩虚晃"], ["croq", "左右连拨"]] },
      { key: "count", label: "防守人", values: [["1", "1 个碟"], ["2", "连过 2 个"]] },
    ],
    amount: ["16 次，左右各 8 次", "走回起点", 7],
    setup: "碟就是防守人的脚。两个碟相隔约 7 米。",
    points: ["离他一步半时出动作", "假的那一步要踩重、肩膀要沉", "过去的第一脚要大，冲三步"],
    fault: "离得太近才做，球会直接撞到他脚上。",
    match: "边锋一对一。",
    call: { words: ["左", "右"], how: "做假动作前听方向，往喊到的那边过。" },
  },
  {
    id: "wall", cat: "接球转身", name: "对墙传球、回头看、转身", build: wall, metric: "dist", cam: [-2.4, 2.0, 6.0],
    goal: "接球前先看身后，第一脚就摆脱",
    options: [
      { key: "tech", label: "接法", values: [["half", "后脚半转身"], ["outside", "外脚背领球"], ["set", "先做回再转身"]] },
      { key: "dist", label: "离墙", values: [["5", "5 米"], ["7", "7 米"], ["9", "9 米"]] },
    ],
    amount: ["32 次，左右脚各 16 次", "16 次后歇 1 分钟", 8],
    setup: "一面墙，身后左右 4 米各摆一个门。",
    points: ["球出脚就回头，回来前再看一眼", "先侧身，再接球", "第一脚领进空当"],
    fault: "先停死再转身。慢的这半秒就会被断。",
    match: "中场背身接球，或前锋回撤接应。",
    call: { words: ["左转", "右转", "做回"], how: "传出后听口令，再决定怎么接。" },
  },
  {
    id: "air", cat: "高球", name: "颠球、停高球、带走", build: air, metric: "high", cam: [2.6, 1.5, 3.6],
    goal: "高球一脚停稳，下一步就能跑",
    options: [
      { key: "tech", label: "停法", values: [["laces", "正脚背卸球"], ["half", "脚内侧压反弹"]] },
      { key: "high", label: "颠多高", values: [["1.05", "约 1.8 米"], ["1.25", "约 2.4 米"]] },
    ],
    amount: ["20 次，左右脚各 10 次", "10 次后歇 1 分钟", 6],
    setup: "空地就行，前面 3 米摆一个门。",
    points: ["先判断落点，脚步先到", "碰球瞬间脚往下撤，像接鸡蛋", "停和带走连成一下"],
    fault: "站着等球。脚下要一直动。",
    match: "接长传和解围球。",
    call: { words: ["左", "右"], how: "球在空中时听方向，停完往那边带。" },
  },
];

export function fill(text, foot) {
  const r = foot === "R";
  return text.replace(/\{K\}/g, r ? "右脚" : "左脚").replace(/\{O\}/g, r ? "左脚" : "右脚").replace(/\{l\}/g, r ? "左" : "右").replace(/\{r\}/g, r ? "右" : "左");
}
export const SURFACE_NAMES = {
  insidePass: "脚弓", inside: "脚内侧", toeInside: "脚内侧前部", outside: "外脚背", outsideWide: "外脚背", laces: "正脚背", drive: "正脚背外侧", sole: "前脚掌", lift: "正脚背", scoop: "脚尖",
};
/** What kind of touch it is, so carrying never reads the same as tapping the ball sideways. */
export function kindOf(e) {
  if (e.air) return "假动作";
  if (e.surf === "sole") return e.ball2 ? "拉球" : "停球";
  if (e.surf === "insidePass") return "传球";
  if (e.surf === "scoop") return "挑球";
  if (e.surf === "lift") return e.ball2 ? "停球" : "颠球";
  if (e.surf === "inside" || e.surf === "outsideWide") return e.cut ? (e.big ? "领球" : "扣球") : "拨球";
  return e.big && e.surf !== "drive" ? "趟球" : "带球";
}

/** Build the clip for the chosen options; foot "L" mirrors the whole drill. */
export function buildClip(drill, opt) {
  const clip = drill.build(opt);
  clip.cues = clip.cues || (clip.cue ? [{ ...clip.cue, color: "green" }] : []);
  if (opt.foot !== "L") return clip;
  const m = mirrorClip(clip);
  m.cues = clip.cues.map((c) => ({ ...c, side: c.side === "L" ? "R" : "L" }));
  return m;
}
