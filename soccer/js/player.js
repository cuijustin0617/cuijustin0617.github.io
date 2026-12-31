// Drives the rigged player from a baked clip: two-bone leg IK onto the exact boot poses, plus trunk, arms and gaze.
import * as THREE from "three";
import { GLTFLoader } from "../vendor/GLTFLoader.js";
import { BODY, FPS, dir, orient, rightOf } from "./engine.js";

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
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
  const rest = new Map(), restLocal = new Map();
  for (const b of order) {
    rest.set(b, b.getWorldQuaternion(new THREE.Quaternion()));
    restLocal.set(b, b.quaternion.clone());
  }
  // relaxed hands
  for (const [n, b] of Object.entries(bones)) if (/Finger[1-4]/.test(n)) b.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), 0.42));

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
    const gy = S(b.gazeYaw), gp = S(b.gazePitch);

    const hipQ = turn(py, lf * 0.3, lr * 0.35);
    const R0 = bones.Root;
    R0.position.set(0, 0, 0);
    R0.parent.updateWorldMatrix(true, false);
    R0.position.copy(R0.parent.worldToLocal(V(S(b.px), S(b.py), S(b.pz))));
    for (const n of ["Root", "Pelvis", "Spine"]) setWorld(bones[n], hipQ.clone().multiply(rest.get(bones[n])));

    const twist = clamp(-(py - face) * 1.3, -0.35, 0.35) + gy * 0.22;
    const chestYaw = face + twist;
    setWorld(bones.Spine1, turn(mix(py, chestYaw, 0.5), lf * 0.75, lr * 0.7).multiply(rest.get(bones.Spine1)));
    const chestQ = turn(chestYaw, lf * 1.1, lr * 0.85);
    setWorld(bones.Spine2, chestQ.clone().multiply(rest.get(bones.Spine2)));
    const hy = face + clamp(gy, twist - 1.3, twist + 1.3);
    setWorld(bones.Neck, turn(mix(chestYaw, hy, 0.45), mix(lf, gp, 0.4), lr * 0.3).multiply(rest.get(bones.Neck)));
    setWorld(bones.Head, turn(hy, gp * 0.86, 0).multiply(rest.get(bones.Head)));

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

      // ---- arm ----
      follow(bones[side + "_Clavicle"]);
      const sw = S(side === "R" ? b.armR : b.armL), ab = S(side === "R" ? b.outR : b.outL);
      const el = S(b.elbow) + 0.2 * Math.max(0, sw) + 0.12;
      const up = V(-s * Math.sin(ab), -Math.cos(ab) * Math.cos(sw), Math.cos(ab) * Math.sin(sw));
      const flex = V(s * 0.3, 0.1, 1);
      flex.addScaledVector(up, -flex.dot(up)).normalize();
      const fore = up.clone().multiplyScalar(Math.cos(el)).addScaledVector(flex, Math.sin(el));
      const fy = up.clone().multiplyScalar(-Math.sin(el)).addScaledVector(flex, Math.cos(el)).negate();
      const armQ = turn(chestYaw, lf * 0.8, lr * 0.6);
      setWorld(bones[side + "_UpperArm"], frame(up.clone().applyQuaternion(armQ), flex.clone().negate().applyQuaternion(armQ)));
      setWorld(bones[side + "_Forearm"], frame(fore.clone().applyQuaternion(armQ), fy.applyQuaternion(armQ)));
    }
  }
  void UP; void restLocal;
  return { root, bones, pose };
}
