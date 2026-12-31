// Drives the rigged player from a baked clip: two-bone leg IK onto the exact boot poses, plus trunk, arms and gaze.
import * as THREE from "three";
import { GLTFLoader } from "../lib/GLTFLoader.js";
import { BODY, FPS, dir, gaitMix, orient, rightOf } from "./engine.js";
import { GAIT } from "./gait-data.js";

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = THREE.MathUtils.clamp;
const mix = (a, b, u) => a + (b - a) * u;
const near = (a, ref) => a + Math.round((ref - a) / (2 * Math.PI)) * 2 * Math.PI;

function tex(url, srgb) {
  const t = new THREE.TextureLoader().load(url);
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export async function loadPlayer(base) {
  const gltf = await new GLTFLoader().loadAsync(base + "player.glb");
  const root = gltf.scene;
  root.scale.setScalar(0.01); // model is in centimetres
  const bones = {}, order = [];
  root.traverse((o) => {
    if (o.isBone || o.name.startsWith("Bip01")) {
      bones[o.name.replace("Bip01_", "").replace(/^Bip01$/, "Root")] = o;
      order.push(o);
    }
    if (o.isMesh) {
      const body = o.material.name === "body";
      o.material.map = tex(base + (body ? "kit.jpg" : "head.jpg"), true);
      o.material.normalMap = tex(base + (body ? "kit-normal.jpg" : "head-normal.jpg"));
      o.material.normalScale.set(0.8, 0.8);
      o.castShadow = o.receiveShadow = true;
      o.frustumCulled = false;
    }
  });
  root.updateMatrixWorld(true);
  const rest = new Map();
  for (const b of order) {
    rest.set(b, b.getWorldQuaternion(new THREE.Quaternion()));
  }
  // hands as they were captured
  for (const [n, b] of Object.entries(bones)) if (GAIT.fingers[n]) b.quaternion.fromArray(GAIT.fingers[n]);

  // captured trunk as small turns away from the rest pose, captured arms as joint rotations, each with its cycle mean
  const NP = GAIT.clips[0].world[0].length;
  const trunk = GAIT.clips.map((c) => GAIT.bones.world.map((n, k) => {
    const inv = rest.get(bones[n]).clone().invert();
    const e = c.world[k].map((q) => { const r = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().fromArray(q).multiply(inv), "YXZ"); return [r.y, r.x, r.z]; });
    return { e, m: [0, 1, 2].map((i) => e.reduce((a, x) => a + x[i], 0) / NP) };
  }));
  const arms = GAIT.clips.map((c) => GAIT.bones.local.map((_, k) => {
    const q = c.local[k].map((x) => new THREE.Quaternion().fromArray(x)), m = new THREE.Quaternion(0, 0, 0, 0);
    for (const x of q) { const g = x.dot(q[0]) < 0 ? -1 : 1; m.x += g * x.x; m.y += g * x.y; m.z += g * x.z; m.w += g * x.w; }
    return { q, m: m.normalize() };
  }));
  const tk = (n) => GAIT.bones.world.indexOf(n);

  const world = new Map();
  const parentQ = (b) => world.get(b.parent) || b.parent.getWorldQuaternion(new THREE.Quaternion());
  const setWorld = (b, q) => {
    b.quaternion.copy(parentQ(b).clone().invert().multiply(q));
    world.set(b, q.clone());
  };
  const follow = (b) => world.set(b, parentQ(b).clone().multiply(b.quaternion));
  const posOf = (b) => {
    b.updateWorldMatrix(true, false);
    return V().setFromMatrixPosition(b.matrixWorld);
  };
  const mtx = new THREE.Matrix4();
  /** Quaternion whose local X runs along `x` and whose local Y leans toward `y`. */
  const frame = (x, y) => {
    const X = x.clone().normalize(), Y = y.clone().addScaledVector(X, -y.dot(X)).normalize();
    return new THREE.Quaternion().setFromRotationMatrix(mtx.makeBasis(X, Y, V().crossVectors(X, Y)));
  };
  const turn = (yaw, pitch, roll) => new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, "YXZ"));

  function pose(b, t) {
    const f = clamp(t * FPS, 0, b.N - 1.001), i = Math.floor(f), u = f - i;
    const S = (a) => mix(a[i], a[i + 1], u);
    world.clear();
    const face = S(b.face), py = S(b.pelvisYaw), lf = S(b.leanF), lr = S(b.leanR);
    const gy = S(b.gazeYaw), gp = S(b.gazePitch), am = S(b.ampl);

    // captured stride at this speed and step phase
    const [c0, cw] = gaitMix(S(b.style)), ph = ((S(b.phase) % 2) + 2) % 2 * (NP / 2), p0 = Math.floor(ph) % NP, p1 = (p0 + 1) % NP, pu = ph - Math.floor(ph);
    const cap = (n) => {
      const k = tk(n), A = trunk[c0][k], B = trunk[c0 + 1][k];
      return [0, 1, 2].map((i) => {
        const g = (q) => q.m[i] + (mix(q.e[p0][i], q.e[p1][i], pu) - q.m[i]) * am;
        return mix(g(A), g(B), cw);
      });
    };
    const capArm = (n) => {
      const k = GAIT.bones.local.indexOf(n);
      const g = (q) => q.m.clone().slerp(q.q[p0].clone().slerp(q.q[p1], pu), Math.min(1, 0.15 + am));
      return g(arms[c0][k]).slerp(g(arms[c0 + 1][k]), cw);
    };

    const P = cap("Pelvis");
    const hipQ = turn(py, P[1] + lf * 0.35, P[2] + lr * 0.35);
    const R0 = bones.Root;
    R0.position.set(0, 0, 0);
    R0.parent.updateWorldMatrix(true, false);
    R0.position.copy(R0.parent.worldToLocal(V(S(b.px), S(b.py), S(b.pz))));
    for (const n of ["Root", "Pelvis"]) setWorld(bones[n], hipQ.clone().multiply(rest.get(bones[n])));
    const look = gy * 0.22;
    for (const [n, a, c] of [["Spine", 0.55, 0.3], ["Spine1", 0.8, 0.65], ["Spine2", 1.05, 1]]) {
      const e = cap(n);
      setWorld(bones[n], turn(mix(py, face + e[0] + look, c), e[1] + lf * a, e[2] + lr * a * 0.85).multiply(rest.get(bones[n])));
    }
    const chest = cap("Spine2"), chestYaw = face + chest[0] + look, hd = cap("Head");
    const hy = face + clamp(gy, look - 1.3, look + 1.3);
    setWorld(bones.Neck, turn(mix(chestYaw, hy, 0.45), mix(chest[1] + lf, gp, 0.4), lr * 0.3).multiply(rest.get(bones.Neck)));
    setWorld(bones.Head, turn(hy + hd[0] * 0.5, gp * 0.86, hd[2] * 0.6).multiply(rest.get(bones.Head)));

    for (const side of ["R", "L"]) {
      const s = side === "R" ? 1 : -1;
      // ---- leg ----
      const A = b.tracks[side][i], B = b.tracks[side][i + 1];
      const yaw = mix(A.yaw, near(B.yaw, A.yaw), u), pitch = mix(A.pitch, B.pitch, u), roll = mix(A.roll, B.roll, u), toe = mix(A.toe, B.toe, u);
      const F = dir(yaw), R = rightOf(yaw);
      const w = ([a, h, r]) => V(F[0] * a + R[0] * s * r, h, F[1] * a + R[1] * s * r);
      const ankle = V(mix(A.p[0], B.p[0], u), mix(A.p[1], B.p[1], u) + 0.002, mix(A.p[2], B.p[2], u));
      const hip = posOf(bones[side + "_Thigh"]);
      const L1 = BODY.thigh, L2 = BODY.shin;
      const d = ankle.clone().sub(hip);
      const len = clamp(d.length(), 0.3, (L1 + L2) * 0.998);
      d.normalize();
      const ky = mix(py, near(yaw, py), 0.5) - s * 0.05;
      const kd = dir(ky);
      const pole = V(kd[0], 0.12, kd[1]);
      pole.addScaledVector(d, -pole.dot(d)).normalize();
      const ca = (L1 * L1 + len * len - L2 * L2) / (2 * L1 * len), sa = Math.sqrt(Math.max(0, 1 - ca * ca));
      const thigh = d.clone().multiplyScalar(ca).addScaledVector(pole, sa);
      const knee = hip.clone().addScaledVector(thigh, L1);
      const shin = hip.clone().addScaledVector(d, len).sub(knee).normalize();
      setWorld(bones[side + "_Thigh"], frame(thigh, pole));
      const ff = w(orient([1, 0, 0], pitch, roll)), fu = w(orient([0, 1, 0], pitch, roll));
      // the shin twists part of the way toward the boot
      const sy = pole.clone().multiplyScalar(0.6).addScaledVector(V(F[0], 0, F[1]), 0.4);
      setWorld(bones[side + "_Calf"], frame(shin, sy));
      setWorld(bones[side + "_Foot"], frame(fu.clone().negate(), ff));
      const tf = w(orient([1, 0, 0], pitch - toe, roll)), tu = w(orient([0, 1, 0], pitch - toe, roll));
      setWorld(bones[side + "_Toe0"], frame(tf, tu));

      // ---- arm: captured joints, lifted away from the body for balance ----
      const out = S(side === "R" ? b.outR : b.outL);
      for (const n of ["_Clavicle", "_UpperArm", "_Forearm", "_Hand"]) {
        const bone = bones[side + n];
        bone.quaternion.copy(capArm(side + n));
        follow(bone);
        if (n !== "_UpperArm") continue;
        const ax = V(Math.sin(chestYaw), 0, Math.cos(chestYaw));
        setWorld(bone, new THREE.Quaternion().setFromAxisAngle(ax, -s * out).multiply(world.get(bone)));
      }
    }
  }
  return { root, bones, pose };
}
