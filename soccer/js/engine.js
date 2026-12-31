// Motion engine. Pure maths, no rendering, so it also runs in Node for the checks in soccer/test.
//
// A drill is authored as a list of ball touches (when, which foot, which part of the boot, where the ball is).
// From that, bake() derives everything else: the ball's roll or flight between touches, a short push while boot
// and ball travel together (so neither ever jumps in speed), the boot pose that puts the chosen surface exactly on
// the ball, the body path and every footstep. How a leg swings and how the trunk and arms move with the stride
// comes from motion-captured running (gait-data.js), chosen by speed and scaled to the length of each step.
//
// Axes: metres, y up. Yaw 0 faces +z; yaw grows when turning left; the player's left is +x at yaw 0.

import { GAIT } from "./gait-data.js";

export const BALL_R = 0.11;
export const FPS = 120;
const G = 9.81;
const D = Math.PI / 180;

export const BODY = { hipHalf: 0.088, thigh: 0.3985, shin: 0.396, ankleH: 0.1, toeF: 0.139, standH: 0.885 };

// Ball centre relative to the ankle for each contact surface, measured on the boot mesh:
// [toe-ward, up, outward]. alpha is the push direction, in degrees from the toe toward the outside of the foot.
// c is how long boot and ball travel together, in seconds. kind: carry = inside the running stride,
// cut = redirects the ball, strike = pass or shot, cushion = takes speed out of a ball in the air.
export const SURFACES = {
  insidePass: { kind: "strike", c: 0.018, pitch: -10, roll: 0, alpha: -85, ball: [0.0731, -0.0384, -0.1534], fwd: 0.27, lat: 0.17 },
  inside: { kind: "cut", c: 0.08, pitch: -4, roll: 0, alpha: -78, ball: [0.1353, -0.0279, -0.1457], fwd: 0.24, lat: 0.25 },
  toeInside: { kind: "carry", c: 0.075, pitch: 16, roll: 0, alpha: -52, ball: [0.2263, -0.062, -0.1017], fwd: 0.3, lat: 0.1 },
  outside: { kind: "carry", c: 0.07, pitch: 22, roll: -8, alpha: 52, ball: [0.191, -0.0813, 0.1045], fwd: 0.3, lat: 0.06 },
  outsideWide: { kind: "cut", c: 0.09, pitch: 14, roll: -8, alpha: 75, ball: [0.1318, -0.062, 0.136], fwd: 0.24, lat: 0.06 },
  laces: { kind: "carry", c: 0.06, pitch: 34, roll: 0, alpha: 12, ball: [0.221, -0.0968, 0.033], fwd: 0.38, lat: 0.1 },
  drive: { kind: "carry", c: 0.06, pitch: 26, roll: -5, alpha: 26, ball: [0.2354, -0.08, 0.0458], fwd: 0.38, lat: 0.09 },
  scoop: { kind: "cushion", c: 0.09, pitch: 10, roll: 0, alpha: 0, ball: [0.2874, -0.032, 0.004], fwd: 0.4, lat: 0.1 },
  lift: { kind: "cushion", c: 0.05, pitch: 8, roll: 0, alpha: 0, ball: [0.17, 0.0444, 0], fwd: 0.36, lat: 0.1 },
  sole: { kind: "hold", c: 0.1, pitch: -14, roll: 0, alpha: 0, ball: [0.1406, -0.192, 0], fwd: 0.3, lat: 0.1 },
};

// Coarse sample of the boot surface (right foot, ankle frame), used to keep the swinging boot out of the ball.
const BOOT = [[-0.036,-0.036,0.036],[-0.018,-0.03,0.04],[-0.04,-0.027,0.028],[-0.047,-0.013,0.016],[0.018,-0.033,-0.034],[0.049,-0.024,-0.03],[0.01,-0.029,-0.033],[-0.024,-0.019,-0.029],[-0.006,-0.028,0.038],[0.018,-0.023,0.033],[0.042,-0.018,0.028],[-0.006,-0.034,0.04],[0.064,-0.011,0.001],[0.063,-0.014,0.007],[-0.051,-0.012,-0.006],[-0.046,-0.018,-0.011],[-0.042,-0.024,-0.017],[-0.067,-0.043,0.02],[-0.066,-0.038,0.019],[-0.048,-0.042,0.037],[0.037,-0.014,-0.039],[0.03,-0.013,-0.039],[0.01,-0.026,-0.043],[-0.016,-0.09,0.046],[-0.017,-0.095,0.042],[-0.042,-0.093,0.039],[-0.05,-0.089,0.039],[0.131,-0.096,0.057],[0.13,-0.087,0.057],[0.144,-0.09,0.055],[0.157,-0.091,0.052],[-0.064,-0.09,0.023],[-0.066,-0.085,0.024],[-0.055,-0.091,0.032],[0.203,-0.087,-0.026],[-0.015,-0.094,-0.033],[0,-0.093,-0.028],[0.023,-0.092,-0.021],[0.016,-0.09,-0.031],[0.002,-0.089,-0.036],[-0.048,-0.087,-0.035],[-0.041,-0.091,-0.033],[-0.021,-0.09,-0.036],[-0.013,-0.074,0.051],[-0.028,-0.063,0.046],[-0.043,-0.062,0.042],[0.107,-0.063,0.05],[0.107,-0.066,0.051],[0.088,-0.069,0.05],[0.061,-0.077,0.051],[0.065,-0.063,0.05],[0.067,-0.059,0.049],[0.007,-0.05,-0.048],[-0.005,-0.068,-0.047],[0.022,-0.065,-0.044],[0.019,-0.069,-0.044],[-0.038,-0.048,-0.039],[-0.041,-0.057,-0.039],[-0.044,-0.066,-0.04],[-0.036,-0.067,-0.041],[0.029,-0.076,0.048],[0.038,-0.064,0.049],[0.063,-0.077,-0.039],[0.071,-0.078,-0.039],[0.093,-0.079,-0.041],[0.106,-0.064,-0.041],[0.086,-0.06,-0.041],[0.096,-0.092,-0.036],[0.076,-0.083,-0.038],[0.063,-0.079,-0.037],[0.22,-0.075,-0.003],[0.222,-0.075,0.005],[0.214,-0.065,-0.008],[0.059,-0.091,0.049],[0.129,-0.082,-0.043],[0.144,-0.082,-0.042],[0.168,-0.077,-0.038],[0.128,-0.091,-0.041],[0.152,-0.091,-0.038],[0.177,-0.087,0.046],[0.198,-0.084,0.038],[0.178,-0.091,0.045],[0.194,-0.082,-0.03],[0.175,-0.091,-0.034],[0.194,-0.069,0.038],[0.112,-0.04,0.026],[0.114,-0.035,0.013],[0.117,-0.045,0.033],[0.118,-0.037,0.013],[0.127,-0.041,0.012],[0.062,-0.065,-0.041],[0.007,-0.062,0.049],[0.021,-0.091,0.043],[0.013,-0.091,0.044],[0.083,-0.045,-0.037],[0.073,-0.034,-0.036],[0.054,-0.026,-0.04],[0.087,-0.035,0.042],[0.094,-0.051,-0.038],[0.094,-0.037,-0.03],[0.152,-0.065,0.045],[0.132,-0.064,0.047],[0.152,-0.059,0.038],[0.166,-0.061,-0.028],[0.134,-0.058,-0.031],[0.175,-0.061,0.035],[0.184,-0.062,-0.026],[0.122,-0.065,-0.04],[0.055,-0.098,0.014],[0.071,-0.099,0.024],[0.095,-0.099,0.04],[0.102,-0.099,0.032],[-0.051,-0.002,-0.019],[0.017,-0.098,0.008],[0.047,-0.098,0.013],[0.058,-0.092,-0.018],[-0.064,-0.044,-0.023],[-0.066,-0.07,-0.024],[0.211,-0.065,0.022],[0.079,-0.006,0.005],[0.07,-0.008,0.022],[0.071,-0.016,0.033],[0.065,-0.005,0.029],[0.091,-0.028,0.031],[-0.073,-0.041,-0.002],[-0.068,-0.026,-0.001],[-0.067,-0.089,0.006],[0.171,-0.054,0.004],[0.043,-0.001,-0.032],[0.153,-0.051,0.005],[-0.067,-0.064,-0.02],[0.058,-0.009,0.042],[0.053,-0.016,0.044],[0.016,-0.03,0.046],[0.088,-0.095,-0.029],[0.075,-0.097,-0.005],[0.033,-0.096,0.027],[0.113,-0.117,0.041],[0.117,-0.102,0.034],[0.175,-0.111,0.028],[0.162,-0.101,0.035],[0.173,-0.1,-0.012],[0.159,-0.095,-0.009],[0.122,-0.114,-0.027],[0.114,-0.098,-0.008],[0.128,-0.097,-0.013],[-0.034,-0.114,-0.013],[-0.042,-0.096,-0.003],[-0.038,-0.114,0.021],[0.084,-0.096,0.05],[0.196,-0.091,-0.003],[0.195,-0.091,0.015],[-0.064,-0.09,-0.002],[0.001,-0.096,0.026],[0.001,-0.097,-0.002],[0.078,-0.015,-0.013]];

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, u) => a + (b - a) * u;
const smooth = (u) => ((u = clamp(u, 0, 1)), u * u * (3 - 2 * u));
export const dir = (yaw) => [Math.sin(yaw), Math.cos(yaw)];
export const rightOf = (yaw) => [-Math.cos(yaw), Math.sin(yaw)];
const yawOf = (x, z) => Math.atan2(x, z);
const near = (a, ref) => a + Math.round((ref - a) / (2 * Math.PI)) * 2 * Math.PI;
const sideOf = (foot) => (foot === "R" ? 1 : -1);

/** Rotate a foot-frame vector [toe, up, outward] by pitch (toe down +) and roll (outer edge up +). */
export function orient([f, u, r], pitch, roll) {
  const f1 = f * Math.cos(pitch) + u * Math.sin(pitch);
  const u1 = -f * Math.sin(pitch) + u * Math.cos(pitch);
  return [f1, u1 * Math.cos(roll) + r * Math.sin(roll), -u1 * Math.sin(roll) + r * Math.cos(roll)];
}

// ---------- interpolation helpers ----------
function bracket(ts, t) {
  let i = 0;
  while (i < ts.length - 2 && t > ts[i + 1]) i++;
  return i;
}
/** C2 cubic spline with zero velocity at both ends. */
function clampedSpline(ts, ys) {
  const n = ts.length;
  const m = new Array(n).fill(0);
  const a = [], b = [], c = [], d = [];
  for (let i = 0; i < n; i++) {
    if (i === 0 || i === n - 1) {
      a[i] = 0; b[i] = 1; c[i] = 0; d[i] = 0;
      continue;
    }
    const h0 = ts[i] - ts[i - 1], h1 = ts[i + 1] - ts[i];
    a[i] = 1 / h0; b[i] = 2 * (1 / h0 + 1 / h1); c[i] = 1 / h1;
    d[i] = 3 * ((ys[i] - ys[i - 1]) / (h0 * h0) + (ys[i + 1] - ys[i]) / (h1 * h1));
  }
  for (let i = 1; i < n; i++) {
    const w = a[i] / b[i - 1];
    b[i] -= w * c[i - 1];
    d[i] -= w * d[i - 1];
  }
  m[n - 1] = d[n - 1] / b[n - 1];
  for (let i = n - 2; i >= 0; i--) m[i] = (d[i] - c[i] * m[i + 1]) / b[i];
  return (t) => {
    if (t <= ts[0]) return ys[0];
    if (t >= ts[n - 1]) return ys[n - 1];
    const i = bracket(ts, t), h = ts[i + 1] - ts[i], u = (t - ts[i]) / h;
    return hermite(ys[i], m[i] * h, ys[i + 1], m[i + 1] * h, u);
  };
}
/** Monotone cubic interpolation: never overshoots its keys. */
function pchip(ts, ys) {
  const n = ts.length;
  if (n === 1) return () => ys[0];
  const s = [], m = [];
  for (let i = 0; i < n - 1; i++) s[i] = (ys[i + 1] - ys[i]) / (ts[i + 1] - ts[i]);
  m[0] = s[0]; m[n - 1] = s[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = s[i - 1] * s[i] <= 0 ? 0 : (2 * s[i - 1] * s[i]) / (s[i - 1] + s[i]);
  return (t) => {
    if (t <= ts[0]) return ys[0];
    if (t >= ts[n - 1]) return ys[n - 1];
    const i = bracket(ts, t), h = ts[i + 1] - ts[i];
    return hermite(ys[i], m[i] * h, ys[i + 1], m[i + 1] * h, (t - ts[i]) / h);
  };
}
function hermite(p0, m0, p1, m1, u) {
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * m1;
}
function gauss(arr, sigmaSec) {
  const s = sigmaSec * FPS, r = Math.ceil(s * 3), k = [];
  let sum = 0;
  for (let i = -r; i <= r; i++) sum += k[i + r] = Math.exp(-(i * i) / (2 * s * s));
  return arr.map((_, i) => {
    let v = 0;
    for (let j = -r; j <= r; j++) v += k[j + r] * arr[clamp(i + j, 0, arr.length - 1)];
    return v / sum;
  });
}

// ---------- captured gait ----------
const GV = GAIT.clips.map((c) => c.v), NAT = [0.6, 0.92, 1.05, 1.75]; // speed and step length of each captured clip
/** Which two captured clips surround this speed, and how far between them we are. */
export function gaitMix(v) {
  let i = 0;
  while (i < GV.length - 2 && v > GV[i + 1]) i++;
  return [i, clamp((v - GV[i]) / (GV[i + 1] - GV[i]), 0, 1)];
}
const curve = (a, u) => {
  const f = clamp(u, 0, 1) * (a.length - 1), i = Math.min(Math.floor(f), a.length - 2);
  return a[i].map((x, k) => lerp(x, a[i + 1][k], f - i));
};
/** Ankle height and boot pitch through a captured swing. u: 0 toe-off, 1 landing. amp: step length against natural. */
function swingShape(u, v, amp) {
  const [i, w] = gaitMix(v), a = curve(GAIT.clips[i].swing, u), b = curve(GAIT.clips[i + 1].swing, u);
  return [0.112 + (lerp(a[1], b[1], w) - 0.112) * amp, lerp(a[2], b[2], w) * Math.min(1, 0.25 + 0.75 * amp)];
}
const bob = GAIT.clips.map((c) => { const m = c.y.reduce((a, b) => a + b) / c.y.length; return c.y.map((y) => y - m); });
function bobAt(p, v) {
  const [i, w] = gaitMix(v), n = bob[0].length, f = (((p % 2) + 2) % 2) * (n / 2), k = Math.floor(f);
  const g = (a) => lerp(a[k % n], a[(k + 1) % n], f - k);
  return lerp(g(bob[i]), g(bob[i + 1]), w);
}

// ---------- ball ----------
/** The ball between two contacts: a roll that friction slows by `a`, or a flight under gravity. Points are [x, y, z]. */
function travel(p0, p1, t0, t1, a) {
  const T = Math.max(t1 - t0, 1e-3), dx = p1[0] - p0[0], dz = p1[2] - p0[2];
  if (Math.max(p0[1], p1[1]) > BALL_R + 0.012) {
    const vx = dx / T, vz = dz / T, vy = (p1[1] - p0[1]) / T + (G * T) / 2;
    return { t0, t1, v0: [vx, vy, vz], v1: [vx, vy - G * T, vz], at: (t) => { const s = clamp(t - t0, 0, T); return [p0[0] + vx * s, p0[1] + vy * s - (G * s * s) / 2, p0[2] + vz * s]; } };
  }
  const dist = Math.hypot(dx, dz), ux = dist > 1e-6 ? dx / dist : 0, uz = dist > 1e-6 ? dz / dist : 0;
  let v0 = dist / T + (a * T) / 2;
  if (v0 - a * T < 0) {
    // would have stopped early: use the friction that brings it to rest exactly on arrival
    v0 = (2 * dist) / T;
    a = v0 / T;
  }
  return {
    t0, t1,
    v0: [ux * v0, 0, uz * v0],
    v1: [ux * (v0 - a * T), 0, uz * (v0 - a * T)],
    at(t) {
      const s = clamp(t - t0, 0, T), q = v0 * s - (a * s * s) / 2;
      return [p0[0] + ux * q, BALL_R, p0[2] + uz * q];
    },
  };
}
const herm3 = (a, va, b, vb, c, u) => [0, 1, 2].map((i) => hermite(a[i], va[i] * c, b[i], vb[i] * c, u));
const mix3 = (a, b, u) => a.map((x, i) => lerp(x, b[i], u));

export function bake(clip) {
  const T = clip.T;
  const N = Math.ceil(T * FPS) + 1;
  const time = Array.from({ length: N }, (_, i) => i / FPS);

  // ----- 1. ball path -----
  const all = clip.touches.map((t) => ({ ...t }));
  const ev = all.filter((e) => !e.air);
  const segs = [];
  for (const e of ev) {
    const S = SURFACES[e.surf];
    e.p = [e.ball[0], e.h ?? BALL_R, e.ball[1]];
    e.c = e.foot ? e.hold || e.c || S.c : 0;
    e.t0 = e.hold ? e.t : e.t - e.c / 2;
    e.t1 = e.t0 + e.c;
    e.a = e.p;
    e.b = e.ball2 ? [e.ball2[0], e.h2 ?? BALL_R, e.ball2[1]] : e.p;
    e.vin = e.vout = [0, 0, 0];
  }
  for (let it = 0; it < 6; it++) {
    for (let i = 0; i < ev.length - 1; i++) segs[i] = travel(ev[i].b, ev[i + 1].a, ev[i].t1, ev[i + 1].t0, clip.friction ?? 0.9);
    ev.forEach((e, i) => {
      if (i) e.vin = segs[i - 1].v1;
      if (segs[i]) e.vout = segs[i].v0;
      if (e.ball2 || !e.c) return;
      // the push is centred on the authored point
      e.a = e.p.map((x, k) => x - (e.vin[k] * e.c) / 2);
      e.b = e.p.map((x, k) => x + (e.vout[k] * e.c) / 2);
      if (e.p[1] <= BALL_R + 0.012) e.a[1] = BALL_R;
      if (e.p[1] <= BALL_R + 0.012 && e.vout[1] === 0) e.b[1] = BALL_R;
    });
  }
  const last = ev[ev.length - 1];
  const ball3 = (t) => {
    if (t <= ev[0].t0) return ev[0].a;
    for (let i = 0; i < ev.length; i++) {
      const e = ev[i];
      if (e.c && t >= e.t0 && t <= e.t1) return herm3(e.a, e.vin, e.b, e.vout, e.c, (t - e.t0) / e.c);
      if (segs[i] && t >= segs[i].t0 && t <= segs[i].t1) return segs[i].at(t);
    }
    return last.b;
  };
  const ballAt = (t) => { const b = ball3(t); return [b[0], b[2]]; };

  // ----- 2. boot pose at every touch -----
  const feet = all.filter((e) => e.foot).sort((a, b) => a.t - b.t);
  let prevYaw = clip.start.face;
  const yawV = (v) => yawOf(v[0], v[2]), len2 = (v) => Math.hypot(v[0], v[2]);
  for (const e of feet) {
    const s = sideOf(e.foot);
    if (e.air) {
      // a feint: the boot travels past the ball on way points given relative to the moving ball
      e.face = near(e.face ?? prevYaw, prevYaw);
      prevYaw = e.face;
      const F = dir(e.face), R = rightOf(e.face), b = ballAt(e.t);
      e.ball = b;
      e.t0 = e.t1 = e.t; e.c = 0; e.vin = e.vout = [0, 0, 0];
      e.way = e.way.map(([dt, lat, fw, y, pitch, toe]) => {
        const q = ballAt(e.t + dt);
        return { t: e.t + dt, p: [q[0] + F[0] * fw + R[0] * s * lat, y, q[1] + F[1] * fw + R[1] * s * lat], pitch: pitch * D, yaw: e.face - s * (toe || 0) * D };
      });
      e.pelvis = [b[0] - F[0] * (e.fwd ?? 0.35) - R[0] * s * (e.lat ?? 0), b[1] - F[1] * (e.fwd ?? 0.35) - R[1] * s * (e.lat ?? 0)];
      continue;
    }
    const { vin, vout } = e, k = e.k ?? 0.35, S = SURFACES[e.surf];
    if (e.face === undefined) {
      const a = len2(vin) > 0.3 ? near(yawV(vin), prevYaw) : prevYaw;
      const b = len2(vout) > 0.3 ? near(yawV(vout), a) : a;
      e.face = lerp(a, b, 0.5);
    }
    e.face = near(e.face, prevYaw);
    prevYaw = e.face;
    if (e.surf === "sole" || e.surf === "lift" || e.surf === "scoop") e.footYaw = e.face + (e.toe || 0) * D;
    else {
      // The boot pushes along the change it makes to the ball's velocity.
      const n = e.n !== undefined ? e.n : yawOf(vout[0] - k * vin[0], vout[2] - k * vin[2]);
      e.footYaw = near(n + s * S.alpha * D, e.face);
    }
    const F = dir(e.footYaw), R = rightOf(e.footYaw);
    e.off = [-S.ball[0] * F[0] - s * S.ball[2] * R[0], -S.ball[1], -S.ball[0] * F[1] - s * S.ball[2] * R[1]];
    const add = (b) => b.map((x, i) => x + e.off[i]);
    e.ankle = add(e.p); e.ankleA = add(e.a); e.ankleB = add(e.b);
    e.pitch = S.pitch * D; e.roll = S.roll * D;
    // boot speed as it meets and leaves the ball
    const kind = e.cut ? "cut" : S.kind;
    const [ka, kb] = { carry: [0.6, 0.92], cut: [0.3, 0.85], strike: [0.5, 0.72], cushion: [0.35, 0.8], hold: [0, 1] }[kind];
    e.va = mix3(vin, vout, ka); e.vb = mix3(vin, vout, kb);
    if (kind === "hold") { e.va = mix3([0, 0, 0], vin, 0.8); e.vb = mix3([0, 0, 0], vout, 0.5); }
    if (e.surf === "lift" && e.hold) { e.va = mix3([0, 0, 0], vin, 0.92); e.vb = mix3([0, 0, 0], vout, 0.3); } // gives way with the ball, then lets it roll off
    let best = 9;
    for (const p of BOOT) {
      const [f, u, r] = orient(p, e.pitch, e.roll);
      const c = [e.ankle[0] + F[0] * f + R[0] * s * r, e.ankle[1] + u, e.ankle[2] + F[1] * f + R[1] * s * r];
      const d = Math.hypot(c[0] - e.p[0], c[1] - e.p[1], c[2] - e.p[2]);
      if (d < best) { best = d; e.contact = c; }
    }
    const bf = dir(e.face), br = rightOf(e.face);
    const fw = e.fwd ?? S.fwd, la = e.lat ?? S.lat;
    e.pelvis = [e.ankle[0] - bf[0] * fw - br[0] * s * la, e.ankle[2] - bf[1] * fw - br[1] * s * la];
  }

  // ----- 3. body path and facing -----
  const first = feet[0], end = feet[feet.length - 1];
  const lead = clip.lead ?? 2; // steps taken before the first touch
  const tGo = first.t - (clip.leadTime ?? lead * 0.3);
  const ef = dir(end.face);
  let keys = [
    { t: 0, pos: clip.start.pos, face: clip.start.face },
    { t: tGo, pos: clip.start.pos, face: clip.start.face },
    ...feet.map((e) => ({ t: e.t, pos: e.pelvis, face: e.face })),
    ...(clip.keys || []),
    { t: end.t + 0.35, pos: [end.pelvis[0] + ef[0] * 0.06, end.pelvis[1] + ef[1] * 0.06], face: end.face },
  ].sort((a, b) => a.t - b.t);
  const pk = keys.filter((k) => k.pos).slice(1), fk = keys.filter((k) => k.face !== undefined);
  let ref = clip.start.face;
  for (const k of fk) ref = k.face = near(k.face, ref);
  const sx = clampedSpline(pk.map((k) => k.t), pk.map((k) => k.pos[0]));
  const sz = clampedSpline(pk.map((k) => k.t), pk.map((k) => k.pos[1]));
  const sf = pchip(fk.map((k) => k.t), fk.map((k) => k.face));
  const sm = clip.smooth ?? 0.075;
  const px = gauss(time.map(sx), sm), pz = gauss(time.map(sz), sm);
  const face = gauss(time.map(sf), 0.06);
  const deriv = (a) => a.map((_, i) => ((a[Math.min(i + 1, N - 1)] - a[Math.max(i - 1, 0)]) * FPS) / (Math.min(i + 1, N - 1) - Math.max(i - 1, 0)));
  const vx = deriv(px), vz = deriv(pz);
  const ax = gauss(deriv(vx), 0.05), az = gauss(deriv(vz), 0.05);
  const speed = vx.map((v, i) => Math.hypot(v, vz[i]));
  const at = (arr, t) => {
    const f = clamp(t * FPS, 0, N - 1), i = Math.min(Math.floor(f), N - 2);
    return arr.length > 1 ? lerp(arr[i], arr[i + 1], f - i) : arr[0];
  };

  // ----- 4. gait phase: right foot swings while floor(phase) is even, left while odd -----
  let m = first.foot === "R" ? 0 : 1;
  const swingAt = (e) => e.swing ?? ({ carry: 0.64, cut: 0.6, strike: 0.6 }[e.air ? "" : SURFACES[e.surf].kind] || 0.56);
  const ph = [{ t: tGo, p: m - (lead - 1) - 0.0 }];
  if (lead === 1) ph[0].p = m;
  feet.forEach((e, i) => {
    if (i) {
      const q = feet[i - 1], gap = e.t - q.t - (q.hold || 0);
      const odd = e.foot !== q.foot ? 1 : 0;
      let n = e.steps;
      if (!n) {
        const v = Math.hypot(e.pelvis[0] - q.pelvis[0], e.pelvis[1] - q.pelvis[1]) / gap;
        const want = gap * clamp(3.2 + v * 0.22, 3, 4.4);
        n = Math.max(odd ? 1 : 2, Math.round((want - odd) / 2) * 2 + odd);
      }
      e.nSteps = n;
      m += n;
    }
    e.m = m;
    ph.push({ t: e.t, p: m + swingAt(e) });
    if (e.hold) ph.push({ t: e.t + e.hold, p: m + swingAt(e) + 0.1 });
  });
  ph.push({ t: end.t + 0.3, p: m + swingAt(end) + 0.12 });
  const pf = pchip(ph.map((k) => k.t), ph.map((k) => k.p));
  const phase = time.map(pf);
  const timeAt = (p) => {
    if (p <= phase[0]) return tGo;
    for (let i = 1; i < N; i++) if (phase[i] >= p) return time[i - 1] + ((p - phase[i - 1]) / (phase[i] - phase[i - 1] || 1)) / FPS;
    return Infinity;
  };

  // how the captured running is applied: its speed, and how big these steps are against a natural stride
  const cad = gauss(deriv(phase), 0.12);
  const style = gauss(speed.map((v) => clamp(v * 1.05 + 0.25, 1.95, 6)), 0.12);
  const ampl = gauss(speed.map((v, i) => {
    const [a, w] = gaitMix(style[i]);
    return clamp(v / Math.max(cad[i], 1.5) / lerp(NAT[a], NAT[a + 1], w), 0.12, 1.1);
  }), 0.12);

  // ----- 5. footsteps -----
  const obstacles = clip.obstacles || [];
  const p0 = ph[0].p;
  const gait = {};
  for (const foot of ["R", "L"]) {
    const s = sideOf(foot), par = foot === "R" ? 1 : 0;
    const st = [];
    for (let k = Math.floor(p0) - 2; k <= m + 2; k++) {
      if (Math.abs(k % 2) !== par || k + 1 < p0 - 1e-6) continue;
      const v = at(speed, timeAt(k));
      const o = v < 1 ? 0.13 - 0.03 * v : clamp(0.1 - (v - 1) * 0.08, -0.17, 0.1); // double support when slow, flight when fast
      const ta = k - o <= p0 ? 0 : timeAt(k - o);
      let tb = k + 1 + o <= p0 ? 0 : timeAt(k + 1 + o);
      if (!isFinite(ta) || ta > T) continue;
      if (st.length && st[st.length - 1].tb > ta) continue;
      if (k + 1 <= p0) tb = timeAt(p0 + Math.max(o, 0.05));
      const tm = ta === 0 ? 0 : Math.min(timeAt(k + 0.5), T);
      const v2 = at(speed, tm), yaw = at(face, tm);
      const F = dir(yaw), R = rightOf(yaw);
      const lat = lerp(0.125, 0.075, clamp(v2 / 5, 0, 1));
      const h = 0.055, gx = clamp(at(ax, tm), -7, 7) * h, gz = clamp(at(az, tm), -7, 7) * h;
      const lunge = feet.find((e) => e.wide && e.foot === foot && e.m === k - 1), wide = lat + (lunge ? lunge.wide : 0);
      const P = [at(px, tm) + R[0] * s * wide + F[0] * 0.05 - gx, at(pz, tm) + R[1] * s * wide + F[1] * 0.05 - gz];
      const fy = yaw - s * 8 * D, FF = dir(fy);
      // keep the planted boot clear of the ball and of the discs
      for (let it = 0; it < 14; it++) {
        let worst = 0, push = [0, 0];
        const test = (c, need) => {
          const u = clamp((c[0] - P[0]) * FF[0] + (c[1] - P[1]) * FF[1], -0.2, 0.08);
          const qx = P[0] + FF[0] * u - c[0], qz = P[1] + FF[1] * u - c[1], q = Math.hypot(qx, qz);
          if (need - q > worst) {
            worst = need - q;
            const w = qx * R[0] * s + qz * R[1] * s >= -0.02 ? 1 : 0; // prefer stepping outward
            push = w ? [R[0] * s, R[1] * s] : [qx / (q || 1), qz / (q || 1)];
          }
        };
        const tz = Math.min(isFinite(tb) ? tb : T, T);
        for (let t = ta; t <= tz; t += 1 / 60) { const b = ball3(t); if (b[1] < 0.35) test([b[0], b[2]], BALL_R + 0.065); }
        for (const c of obstacles) test([c.x, c.z], c.r + 0.055);
        if (worst < 1e-3) break;
        P[0] += push[0] * worst; P[1] += push[1] * worst;
      }
      // a boot leaves the ground once the leg cannot trail any further, and lands within reach
      let a1 = ta, b1 = tb;
      const reachAt = (t) => Math.hypot(at(px, t) - (P[0] - FF[0] * 0.09), at(pz, t) - (P[1] - FF[1] * 0.09));
      const ahead = (t) => (P[0] - FF[0] * 0.09 - at(px, t)) * F[0] + (P[1] - FF[1] * 0.09 - at(pz, t)) * F[1] > 0;
      while (a1 > 0 && a1 < tm - 0.03 && reachAt(a1) > 0.4 && ahead(a1)) a1 += 0.004;
      if (isFinite(b1)) while (b1 > tm + 0.03 && reachAt(b1) > 0.46 && !ahead(b1)) b1 -= 0.004;
      st.push({ k, ta: a1, tb: b1, P, yaw: fy, v: v2 });
    }
    // leave the leg time to swing into a touch and to come down after it
    const room = (e, inn) => (e.air ? (inn ? 0.13 : 0.12) : e.surf === "sole" ? (inn ? 0.16 : 0.2) : inn ? 0.17 : 0.13);
    for (const e of feet) {
      if (e.foot !== foot) continue;
      const from = e.air ? e.way[0].t : e.t0, to = e.air ? e.way[e.way.length - 1].t : e.t1;
      for (const q of st) {
        if (q.ta < e.t && q.tb > from - room(e, true)) q.tb = from - room(e, true);
        if (q.ta >= e.t && q.ta < to + room(e, false)) q.ta = to + room(e, false);
      }
    }
    for (let i = st.length - 1; i >= 0; i--) if (st[i].tb - st[i].ta < 0.05) {
      const mid = (st[i].ta + st[i].tb) / 2; // too squeezed: a quick tap of the toe
      st[i].ta = mid - 0.025; st[i].tb = mid + 0.025;
    }
    gait[foot] = st;
  }

  // ----- 6. ankle tracks -----
  const stancePose = (s, t) => {
    const top = lerp(16, 52, clamp(s.v / 5.5, 0, 1)) * D;
    const len = s.tb - s.ta, roll = Math.min(len * 0.55, 0.2);
    let pitch = isFinite(s.tb) ? top * smooth((t - (s.tb - roll)) / roll) : 0;
    const land = s.ta > 0 ? lerp(-5, 9, clamp((s.v - 1) / 3, 0, 1)) * D : 0;
    pitch += land * (1 - smooth((t - s.ta) / 0.07));
    const o = pitch >= 0 ? orient([-BODY.toeF, BODY.ankleH, 0], pitch, 0) : null;
    const F = dir(s.yaw);
    let f, y;
    if (o) [f, y] = o;
    else {
      const q = orient([0.055, BODY.ankleH, 0], pitch, 0); // rolling off the heel
      f = -BODY.toeF - 0.055 + q[0]; y = q[1];
    }
    return { p: [s.P[0] + F[0] * f, y, s.P[1] + F[1] * f], yaw: s.yaw, pitch, roll: 0, toe: Math.max(0, pitch) };
  };
  const minAnkle = (pitch) => (pitch > 0 ? BODY.toeF * Math.sin(pitch) + BODY.ankleH * Math.cos(pitch) : BODY.ankleH * Math.cos(pitch) - 0.055 * Math.sin(pitch));
  const tracks = {};
  for (const foot of ["R", "L"]) {
    const st = gait[foot], mine = feet.filter((e) => e.foot === foot);
    tracks[foot] = time.map((t) => {
      const cur = st.find((s) => t >= s.ta && t <= s.tb);
      if (cur) return { ...stancePose(cur, t), plant: 1 };
      let a = null, b = null;
      for (const s of st) {
        if (s.tb < t) a = s;
        if (s.ta > t && !b) b = s;
      }
      const A = stancePose(a, a.tb);
      const B = b ? stancePose(b, b.ta) : null;
      const e = mine.find((q) => q.t > a.tb - 0.02 && (!b || q.t < b.ta + 0.02));
      const v = at(style, t), amp = at(ampl, t);
      const toeOff = Math.max(0, A.pitch);
      // captured swing, bent at both ends to start and land exactly where the steps are
      const s0 = swingShape(0, v, amp), s1 = swingShape(1, v, amp);
      const shape = (u, end) => {
        const q = swingShape(u, v, amp), w = smooth(u), y1 = end ? end.p[1] : s1[0], p1 = end ? end.pitch : s1[1];
        const pitch = q[1] + (A.pitch - s0[1]) * (1 - smooth(u * 2.5)) + (p1 - s1[1]) * w;
        return [Math.max(q[0] + (A.p[1] - s0[0]) * (1 - w) + (y1 - s1[0]) * w, minAnkle(pitch) + 0.014 * Math.sin(Math.PI * u)), pitch];
      };
      if (!e) {
        const u = (t - a.tb) / (b.ta - a.tb), w = smooth(u), [y, pitch] = shape(u, B);
        return { p: [lerp(A.p[0], B.p[0], w), y, lerp(A.p[2], B.p[2], w)], yaw: lerp(A.yaw, near(B.yaw, A.yaw), w), pitch, roll: 0, toe: toeOff * (1 - smooth(u * 4)), plant: 0 };
      }
      if (e.air) {
        const end = b || { ta: a.tb + 0.6 }, Bq = B || A;
        if (!e.fn) {
          const pts = [{ t: a.tb, ...A }, ...e.way, { t: end.ta, ...Bq }].filter((q, i, l) => !i || q.t > l[i - 1].t + 0.02);
          const ts = pts.map((q) => q.t);
          let r = A.yaw;
          for (const q of pts) r = q.yaw = near(q.yaw, r);
          e.fn = [0, 1, 2].map((k) => clampedSpline(ts, pts.map((q) => q.p[k])));
          e.fnP = pchip(ts, pts.map((q) => q.pitch)); e.fnY = pchip(ts, pts.map((q) => q.yaw));
        }
        const pitch = e.fnP(t);
        return { p: [e.fn[0](t), Math.max(e.fn[1](t), minAnkle(pitch)), e.fn[2](t)], yaw: e.fnY(t), pitch, roll: 0, toe: toeOff * (1 - smooth((t - a.tb) / 0.08)), plant: 0 };
      }
      const uc = b ? clamp((e.t0 - a.tb) / (b.ta - a.tb), 0.3, 0.85) : 0.65;
      if (t <= e.t0) {
        const dt = e.t0 - a.tb, u = (t - a.tb) / dt;
        const dist = Math.hypot(e.ankleA[0] - A.p[0], e.ankleA[2] - A.p[2]);
        const q = Math.min(1, (2.4 * dist + 0.05) / (Math.hypot(e.va[0], e.va[2]) * dt + 1e-6));
        const w = smooth((u - 0.25) / 0.75), [y0, pitch0] = shape(u * uc, null);
        const kick = (e.back || 0) + (e.surf === "sole" ? 0.09 : 0);
        const pitch = lerp(pitch0, e.pitch, w);
        const vy = clamp(e.va[1] * dt * 0.5, -0.5, 0.3);
        const y = lerp(y0, e.ankleA[1], w) + kick * 16 * u * u * (1 - u) * (1 - u) - vy * u * u * (1 - u);
        return {
          p: [hermite(A.p[0], 0, e.ankleA[0], e.va[0] * dt * q, u), Math.max(y, minAnkle(pitch) * (1 - w)), hermite(A.p[2], 0, e.ankleA[2], e.va[2] * dt * q, u)],
          yaw: lerp(A.yaw, near(e.footYaw, A.yaw), smooth(u / 0.9)), pitch, roll: lerp(0, e.roll, w), toe: toeOff * (1 - smooth(u * 4)), plant: 0,
        };
      }
      const yc = near(e.footYaw, A.yaw);
      if (t <= e.t1 || !B) return { p: herm3(e.ankleA, e.va, e.ankleB, e.vb, e.c, clamp((t - e.t0) / e.c, 0, 1)), yaw: yc, pitch: e.pitch, roll: e.roll, toe: 0, plant: 0, on: 1 };
      const dt = b.ta - e.t1, u = (t - e.t1) / dt;
      const far = Math.hypot(B.p[0] - e.ankleB[0], B.p[2] - e.ankleB[2]);
      const q = Math.min(1, (1.6 * far + 0.2) / (Math.hypot(e.vb[0], e.vb[2]) * dt + 1e-6));
      const w = smooth((u - 0.08) / 0.8), pitch = lerp(e.pitch, B.pitch, w);
      const lift = e.follow ?? (e.surf === "sole" ? 0.05 : 0.018 + 0.012 * Math.hypot(...e.vb));
      const y = lerp(e.ankleB[1], B.p[1], smooth(e.surf === "sole" ? (u - 0.3) / 0.7 : u)) + lift * 16 * u * u * (1 - u) * (1 - u) + clamp(e.vb[1] * dt, 0, 0.25) * u * (1 - u) * (1 - u);
      return {
        p: [hermite(e.ankleB[0], e.vb[0] * dt * q, B.p[0], 0, u), Math.max(y, minAnkle(pitch)), hermite(e.ankleB[2], e.vb[2] * dt * q, B.p[2], 0, u)],
        yaw: lerp(yc, near(B.yaw, yc), w), pitch, roll: lerp(e.roll, 0, w), toe: 0, plant: 0,
      };
    });
    // unwrap yaw
    const tr = tracks[foot];
    for (let i = 1; i < N; i++) tr[i].yaw = near(tr[i].yaw, tr[i - 1].yaw);
  }

  // slide the swinging boot around the ball wherever the two would overlap
  for (const foot of ["R", "L"]) {
    const tr = tracks[foot], s = sideOf(foot);
    const hits = feet.filter((e) => e.foot === foot && !e.air);
    const free = time.map((t, i) => {
      if (tr[i].plant || tr[i].on) return 0;
      let w = 1;
      for (const e of hits) w = Math.min(w, Math.abs(t - e.t0) / 0.03, Math.abs(t - e.t1) / 0.03);
      for (let j = 1; j <= 4; j++) if ((tr[i - j] && tr[i - j].plant) || (tr[i + j] && tr[i + j].plant)) w = Math.min(w, j / 5);
      return w;
    });
    for (let it = 0; it < 6; it++) {
      const cx = new Array(N).fill(0), cz = new Array(N).fill(0);
      let any = false;
      for (let i = 0; i < N; i++) {
        if (!free[i]) continue;
        const q = tr[i], b3 = ball3(time[i]), b = [b3[0], b3[2]];
        if (Math.hypot(q.p[0] - b[0], q.p[2] - b[1]) > 0.4) continue;
        const F = dir(q.yaw), R = rightOf(q.yaw);
        let dx = q.p[0] + F[0] * 0.05 - b[0], dz = q.p[2] + F[1] * 0.05 - b[1];
        const dl = Math.hypot(dx, dz) || 1;
        dx /= dl; dz /= dl;
        let need = 0;
        for (const p of BOOT) {
          const [f, u, r] = orient(p, q.pitch, q.roll);
          const x = q.p[0] + F[0] * f + R[0] * s * r - b[0], y = q.p[1] + u - b3[1], z = q.p[2] + F[1] * f + R[1] * s * r - b[1];
          const l2 = x * x + y * y + z * z, rr = BALL_R + 0.006;
          if (l2 >= rr * rr) continue;
          const d = x * dx + z * dz;
          need = Math.max(need, -d + Math.sqrt(d * d - l2 + rr * rr));
        }
        if (need > 0) { cx[i] = dx * need; cz[i] = dz * need; any = true; }
      }
      if (!any) break;
      const gx = gauss(cx, 0.018), gz = gauss(cz, 0.018);
      for (let i = 0; i < N; i++) { tr[i].p[0] += gx[i] * free[i] * 1.3; tr[i].p[2] += gz[i] * free[i] * 1.3; }
    }
  }

  // ----- 7. pelvis, trunk, arms, head -----
  const stride = time.map((_, i) => {
    const F = dir(face[i]), r = tracks.R[i].p, l = tracks.L[i].p;
    return (r[0] - l[0]) * F[0] + (r[2] - l[2]) * F[1];
  });
  const pelvisYaw = gauss(time.map((_, i) => face[i] + clamp(0.4 * stride[i], -0.3, 0.3)), 0.03);
  const aF = [], aR = [];
  for (let i = 0; i < N; i++) {
    const F = dir(face[i]), R = rightOf(face[i]);
    aF[i] = clamp(ax[i] * F[0] + az[i] * F[1], -8, 8);
    aR[i] = clamp(ax[i] * R[0] + az[i] * R[1], -8, 8);
  }
  const low = (clip.low || []).slice();
  const reach = (BODY.thigh + BODY.shin) * 0.992;
  let hMax = [], over = 0;
  for (let i = 0; i < N; i++) {
    const R = rightOf(pelvisYaw[i]), F = dir(face[i]);
    const acc = Math.min(1, Math.hypot(ax[i], az[i]) / 7);
    let h = BODY.standH - 0.03 - 0.03 * Math.min(1, speed[i] / 1.5) - 0.06 * acc + bobAt(phase[i], style[i]) * ampl[i] * Math.min(1, speed[i]);
    for (const q of low) h -= q.d * Math.max(0, 1 - Math.abs(time[i] - q.t) / (q.w || 0.35)) ** 0.8;
    for (const foot of ["R", "L"]) {
      const s = sideOf(foot), a = tracks[foot][i].p;
      const hx = px[i] + R[0] * s * BODY.hipHalf, hz = pz[i] + R[1] * s * BODY.hipHalf;
      const d = Math.hypot(a[0] - hx, a[2] - hz);
      if (d > reach * 0.93) over = Math.max(over, d - reach * 0.93);
      h = Math.min(h, a[1] + Math.sqrt(Math.max(0.05, reach * reach - d * d)));
    }
    hMax[i] = h;
  }
  const w = Math.round(0.045 * FPS);
  const hMin = hMax.map((_, i) => {
    let q = 9;
    for (let j = Math.max(0, i - w); j <= Math.min(N - 1, i + w); j++) q = Math.min(q, hMax[j]);
    return q;
  });
  const py = gauss(hMin, 0.03);

  // lean added to the captured trunk: into acceleration, back when braking, and any drop of the shoulder in a feint
  const tilt = (t) => (clip.tilt || []).reduce((v, q) => v + q.r * smooth(1 - Math.abs(t - q.t) / (q.w || 0.3)), 0);
  const leanF = gauss(time.map((_, i) => clamp((clip.lean ?? 0.05) + 0.55 * Math.atan(aF[i] / G), -0.2, 0.5)), 0.05);
  const leanR = gauss(time.map((t, i) => 0.6 * Math.atan(aR[i] / G) + tilt(t)), 0.05);

  // gaze: ball around every touch, head up in between when there is time
  const gy = [], gp = [];
  const looks = clip.looks || [];
  for (let i = 0; i < N; i++) {
    const t = time[i];
    let up = 0;
    if (t < first.t - 0.55 || t > end.t + 0.25) up = 1;
    for (let j = 0; j < feet.length - 1; j++) {
      const q = feet[j], n = feet[j + 1], a = q.t1 + 0.1, b = n.t - 0.2;
      if (n.t - q.t > 0.42 && t > a && t < b) up = 0.85;
    }
    let target = null;
    for (const L of looks) if (t >= L.t0 && t <= L.t1) target = L.at;
    const F = dir(face[i]), eye = 1.62;
    const b = ball3(t);
    const see = (p) => {
      const dx = p[0] - px[i], dz = p[2] - pz[i], d = Math.max(0.45, Math.hypot(dx, dz));
      return [near(yawOf(dx, dz), face[i]) - face[i], Math.atan2(eye - p[1], d)];
    };
    const B = see(b);
    const U = target ? see(target) : see([px[i] + F[0] * 7, 1.1, pz[i] + F[1] * 7]);
    const q = target ? 1 : up;
    gy[i] = clamp(lerp(B[0], U[0], q), -1.75, 1.75);
    gp[i] = clamp(lerp(B[1], U[1], q), -0.2, 0.95);
  }
  const gazeYaw = gauss(gy, 0.05), gazePitch = gauss(gp, 0.05);

  // arms: opened from the captured swing for balance, most in cuts and passes
  const armKick = (i, side) => {
    let q = 0;
    for (const e of feet) {
      const g = e.surf === "insidePass" ? 1 : e.cut || e.surf === "lift" || e.air ? 0.6 : 0;
      if (g) q = Math.max(q, g * smooth(1 - Math.abs(time[i] - e.t) / 0.42) * (side === e.foot ? 0.35 : 0.65));
    }
    return q;
  };
  const outR = gauss(time.map((_, i) => 0.1 + 0.04 * Math.max(0, aR[i] < 0 ? -aR[i] : aR[i] * 0.4) + armKick(i, "R")), 0.07);
  const outL = gauss(time.map((_, i) => 0.1 + 0.04 * Math.max(0, aR[i] > 0 ? aR[i] : -aR[i] * 0.4) + armKick(i, "L")), 0.07);

  // ----- 8. ball samples, with rolling rotation -----
  const bx = [], by = [], bz = [], bq = [];
  let q = [0, 0, 0, 1], spin = [0, 0];
  for (let i = 0; i < N; i++) {
    const b = ball3(time[i]);
    bx[i] = b[0]; by[i] = b[1]; bz[i] = b[2];
    if (i) {
      // rolls on the grass, keeps a little of its spin in the air
      const air = b[1] > BALL_R + 0.02;
      spin = air ? spin.map((x) => x * 0.985) : [b[0] - bx[i - 1], b[2] - bz[i - 1]];
      const [dx, dz] = spin, d = Math.hypot(dx, dz);
      if (d > 1e-7) {
        const a = d / BALL_R / 2, sn = Math.sin(a) / d; // axis = up x direction = (dz, 0, -dx)
        const r = [dz * sn, 0, -dx * sn, Math.cos(a)];
        q = [
          r[3] * q[0] + r[0] * q[3] + r[1] * q[2] - r[2] * q[1],
          r[3] * q[1] - r[0] * q[2] + r[1] * q[3] + r[2] * q[0],
          r[3] * q[2] + r[0] * q[1] - r[1] * q[0] + r[2] * q[3],
          r[3] * q[3] - r[0] * q[0] - r[1] * q[1] - r[2] * q[2],
        ];
        const l = Math.hypot(...q);
        q = q.map((c) => c / l);
      }
    }
    bq[i] = q;
  }

  return {
    T, N, touches: feet, events: ev, gait, tracks, ballAt, over,
    px, py, pz, face, pelvisYaw, leanF, leanR, gazeYaw, gazePitch, outR, outL, stride, speed, style, ampl, ax, az, phase, bx, by, bz, bq,
  };
}

/** Mirror a clip left-right: every right-foot action becomes a left-foot one. */
export function mirrorClip(c) {
  const p2 = (p) => p && [-p[0], p[1]];
  const f = (y) => (y === undefined ? undefined : -y);
  return {
    ...c,
    start: { pos: p2(c.start.pos), face: f(c.start.face) },
    touches: c.touches.map((t) => ({ ...t, foot: t.foot && (t.foot === "R" ? "L" : "R"), ball: t.ball && p2(t.ball), ball2: p2(t.ball2), n: f(t.n), face: f(t.face), toe: f(t.toe) })),
    tilt: (c.tilt || []).map((q) => ({ ...q, r: -q.r })),
    keys: (c.keys || []).map((k) => ({ ...k, pos: p2(k.pos), face: f(k.face) })),
    looks: (c.looks || []).map((l) => ({ ...l, at: [-l.at[0], l.at[1], l.at[2]] })),
    obstacles: (c.obstacles || []).map((o) => ({ ...o, x: -o.x })),
    props: c.props.map((o) => ({ ...o, x: -o.x, yaw: f(o.yaw), side: o.side && (o.side === "L" ? "R" : "L") })),
  };
}
