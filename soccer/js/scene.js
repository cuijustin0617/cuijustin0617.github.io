// The training pitch: light, grass, backdrop, ball, cones, poles, wall, gates and the floor markings.
import * as THREE from "three";
import { BALL_R } from "./engine.js";

export const FOOT_COLOR = { R: "#ff5c1c", L: "#2f95ff" };

const canvas = (w, h, draw) => {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

function grassTexture() {
  return canvas(1024, 1024, (g, w, h) => {
    g.fillStyle = "#52803f";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 26000; i++) {
      const x = rnd() * w, y = rnd() * h, l = 7 + rnd() * 15, a = -Math.PI / 2 + (rnd() - 0.5) * 1.5;
      g.strokeStyle = `hsla(${82 + rnd() * 26},${26 + rnd() * 20}%,${22 + rnd() * 25}%,.55)`;
      g.lineWidth = 1 + rnd() * 1.5;
      for (const ox of [0, w, -w]) for (const oy of [0, h, -h]) {
        if (x + ox < -20 || x + ox > w + 20 || y + oy < -20 || y + oy > h + 20) continue;
        g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l); g.stroke();
      }
    }
  });
}

/** Classic 32-panel ball: pentagons and hexagons around the faces of an icosahedron. */
function ballTexture() {
  const p = (1 + Math.sqrt(5)) / 2, pent = [], hex = [];
  for (const a of [-1, 1]) for (const b of [-p, p]) pent.push([0, a, b], [a, b, 0], [b, 0, a]);
  const n = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  const P = pent.map(n);
  for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) for (let k = j + 1; k < 12; k++) {
    const d = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    if (d(P[i], P[j]) > 0.4 && d(P[j], P[k]) > 0.4 && d(P[i], P[k]) > 0.4) hex.push(n([0, 1, 2].map((c) => P[i][c] + P[j][c] + P[k][c])));
  }
  return canvas(1024, 512, (g, w, h) => {
    const im = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const th = (y / h) * Math.PI, ph = (x / w) * 2 * Math.PI;
      const v = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
      let a = -9, b = -9, black = false;
      const see = (q, isP) => {
        const d = v[0] * q[0] + v[1] * q[1] + v[2] * q[2], s = isP ? d / 0.9393 : d / 0.9143; // plane distances of a truncated icosahedron
        if (s > a) { b = a; a = s; black = isP; } else if (s > b) b = s;
      };
      for (const q of P) see(q, true);
      for (const q of hex) see(q, false);
      const seam = a - b < 0.012, c = seam ? 70 : black ? 24 : 246, i = (y * w + x) * 4;
      im.data[i] = c; im.data[i + 1] = c; im.data[i + 2] = black && !seam ? 30 : c; im.data[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
  });
}

function backdrop() {
  return canvas(4096, 512, (g, w, h) => {
    const s = g.createLinearGradient(0, 0, 0, h);
    s.addColorStop(0, "#5fa9de"); s.addColorStop(0.62, "#cfe6f1"); s.addColorStop(1, "#e8efe6");
    g.fillStyle = s; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) {
      const x = rnd() * w, y = 60 + rnd() * 170, r = 18 + rnd() * 34;
      g.fillStyle = "rgba(255,255,255,.34)";
      for (let k = 0; k < 7; k++) { g.beginPath(); g.ellipse(x + (k - 3) * r * 0.8, y + Math.sin(k * 2) * r * 0.2, r * (1 - Math.abs(k - 3) * 0.17), r * 0.42, 0, 0, 7); g.fill(); }
    }
    for (const [base, amp, col, step] of [[392, 34, "#9dbca9", 13], [420, 44, "#6f9a76", 17], [452, 40, "#41754a", 21]]) {
      g.fillStyle = col;
      for (let x = -40; x < w + 40; x += step) {
        const r = amp * (0.5 + rnd() * 0.6), y = base - r * 0.4 + Math.sin((x / w) * 2 * Math.PI * 5) * 8;
        for (const o of [0, w, -w]) { g.beginPath(); g.ellipse(x + o, y, r * 0.75, r, 0, 0, 7); g.fill(); }
      }
      g.fillRect(0, base, w, h);
    }
    g.fillStyle = "#3b7a3c"; g.fillRect(0, 478, w, 40);
    g.strokeStyle = "rgba(235,242,238,.55)"; g.lineWidth = 1;
    for (let x = 0; x < w; x += 6) { g.beginPath(); g.moveTo(x, 440); g.lineTo(x, 480); g.stroke(); }
    g.lineWidth = 2;
    for (let x = 0; x < w; x += 64) { g.beginPath(); g.moveTo(x, 436); g.lineTo(x, 482); g.stroke(); }
    g.beginPath(); g.moveTo(0, 438); g.lineTo(w, 438); g.stroke();
  });
}

const shadowed = (m) => ((m.castShadow = m.receiveShadow = true), m);

export function makeWorld() {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog("#cfe2dc", 26, 78);
  scene.add(new THREE.HemisphereLight("#e6f2ff", "#5e8a48", 1.55));
  const sun = new THREE.DirectionalLight("#fff3dc", 3.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 30 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.015;
  scene.add(sun, sun.target);

  const g = grassTexture();
  g.wrapS = g.wrapT = THREE.RepeatWrapping;
  g.repeat.set(70, 70);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), new THREE.MeshStandardMaterial({ map: g, roughness: 0.95 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  // mowing stripes and pitch lines
  const marks = new THREE.Group();
  const flat = (w, h, x, z, color, opacity, y) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -y, polygonOffsetUnits: -y }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.001 * y, z);
    marks.add(m);
  };
  for (let i = -8; i < 8; i++) if (i % 2) flat(90, 5, 0, i * 5 + 2.5, "#e4efb8", 0.09, 1);
  flat(0.1, 80, -9, 0, "#ffffff", 0.8, 2);
  flat(60, 0.1, 21, -12, "#ffffff", 0.8, 2);
  scene.add(marks);

  const sky = new THREE.Mesh(new THREE.CylinderGeometry(70, 70, 46, 64, 1, true), new THREE.MeshBasicMaterial({ map: backdrop(), side: THREE.BackSide, fog: false }));
  sky.position.y = 23 - 3.4;
  scene.add(sky);
  scene.background = new THREE.Color("#5fa9de");

  const ball = shadowed(new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 48, 32), new THREE.MeshStandardMaterial({ map: ballTexture(), roughness: 0.42 })));
  scene.add(ball);

  // contact flash
  const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvas(128, 128, (c) => {
    const r = c.createRadialGradient(64, 64, 4, 64, 64, 62);
    r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.25, "rgba(255,255,255,.75)"); r.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = r; c.fillRect(0, 0, 128, 128);
    c.strokeStyle = "#fff"; c.lineWidth = 6; c.beginPath(); c.arc(64, 64, 50, 0, 7); c.stroke();
  }), depthTest: false, transparent: true }));
  flash.renderOrder = 9;
  scene.add(flash);
  return { scene, sun, ball, flash };
}

export function makeProps(list) {
  const group = new THREE.Group(), lamps = [];
  const yellow = new THREE.MeshStandardMaterial({ color: "#f4e21c", roughness: 0.55 });
  const white = new THREE.MeshStandardMaterial({ color: "#f5f5f0", roughness: 0.5 });
  const dark = new THREE.MeshStandardMaterial({ color: "#23272b", roughness: 0.8 });
  const add = (geo, mat, x, y, z, parent = group) => { const m = shadowed(new THREE.Mesh(geo, mat)); m.position.set(x, y, z); parent.add(m); return m; };
  for (const p of list) {
    if (p.type === "cone") {
      const pts = [[p.r, 0], [p.r, 0.008], [p.r * 0.86, 0.02], [p.r * 0.38, p.h], [p.r * 0.3, p.h], [p.r * 0.3, p.h - 0.01]].map(([x, y]) => new THREE.Vector2(x, y));
      const m = add(new THREE.LatheGeometry(pts, 32), yellow, p.x, 0, p.z);
      m.material = yellow; m.material.side = THREE.DoubleSide;
    } else if (p.type === "pole") {
      add(new THREE.CylinderGeometry(0.1, 0.13, 0.05, 32), dark, p.x, 0.025, p.z);
      for (let i = 0; i < 6; i++) add(new THREE.CylinderGeometry(0.0145, 0.0145, 0.27, 16), i % 2 ? white : yellow, p.x, 0.18 + i * 0.27, p.z);
      add(new THREE.SphereGeometry(0.02, 16, 12), yellow, p.x, 1.665, p.z);
    } else if (p.type === "gate") {
      const g = new THREE.Group();
      g.position.set(p.x, 0, p.z); g.rotation.y = p.yaw; group.add(g);
      const mat = new THREE.MeshStandardMaterial({ color: "#d9dedb", emissive: "#000000", roughness: 0.4 });
      for (const s of [-1, 1]) {
        add(new THREE.CylinderGeometry(0.09, 0.12, 0.05, 24), dark, (s * p.w) / 2, 0.025, 0, g);
        add(new THREE.CylinderGeometry(0.018, 0.018, 1.1, 16), white, (s * p.w) / 2, 0.58, 0, g);
        add(new THREE.SphereGeometry(0.075, 24, 16), mat, (s * p.w) / 2, 1.17, 0, g);
      }
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(p.w, 1.1), new THREE.MeshBasicMaterial({ color: "#3dff7a", transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
      glow.position.y = 0.58; g.add(glow);
      lamps.push({ side: p.side, mat, glow });
    } else if (p.type === "wall") {
      const t = canvas(1024, 512, (g, w, h) => {
        g.fillStyle = "#c9c3b6"; g.fillRect(0, 0, w, h);
        for (let r = 0; r < 10; r++) for (let c = -1; c < 11; c++) {
          g.fillStyle = `hsl(${32 + rnd() * 8},${10 + rnd() * 8}%,${68 + rnd() * 9}%)`;
          g.fillRect(c * 102.4 + (r % 2) * 51 + 2, r * 51.2 + 2, 98, 47);
        }
        g.strokeStyle = "rgba(255,255,255,.9)"; g.lineWidth = 7; g.strokeRect(w / 2 - 130, h - 150, 260, 146);
      });
      add(new THREE.BoxGeometry(p.w, p.h, 0.22), [dark, dark, white, dark, dark, new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 })], p.x, p.h / 2, p.z + 0.11);
    }
  }
  return { group, lamps };
}

/** Ball route, numbered touch marks and boot prints. */
export function makeRoute(b) {
  const group = new THREE.Group();
  const pts = [];
  for (let i = 0; i < b.N; i += 3) pts.push([b.bx[i], b.bz[i]]);
  const w = 0.022, pos = [], tm = [], idx = [];
  let nx = 1, nz = 0;
  pts.forEach((p, i) => {
    const a = pts[Math.max(0, i - 1)], c = pts[Math.min(pts.length - 1, i + 1)];
    const dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz);
    if (l > 1e-4) { nx = -dz / l; nz = dx / l; }
    pos.push(p[0] + nx * w, 0.012, p[1] + nz * w, p[0] - nx * w, 0.012, p[1] - nz * w);
    tm.push((i * 3) / 120, (i * 3) / 120);
    if (i) idx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("t", new THREE.Float32BufferAttribute(tm, 1));
  geo.setIndex(idx);
  const now = { value: 0 };
  const line = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: { now }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: "attribute float t;varying float v;void main(){v=t;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: "varying float v;uniform float now;void main(){float past=step(v,now);float a=past>.5?.95*exp(-(now-v)*.35)+.12:.3;if(past<.5&&fract(v*9.)>.5)discard;gl_FragColor=vec4(1.,1.,1.,a);}",
  }));
  line.renderOrder = 2;
  group.add(line);
  const nums = [];
  b.touches.forEach((e, i) => {
    const t = canvas(128, 128, (g) => {
      g.fillStyle = FOOT_COLOR[e.foot]; g.beginPath(); g.arc(64, 64, 56, 0, 7); g.fill();
      g.lineWidth = 7; g.strokeStyle = "#fff"; g.stroke();
      g.fillStyle = "#fff"; g.font = "800 66px system-ui,sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(i + 1, 64, 68);
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
    m.rotation.set(-Math.PI / 2, 0, Math.PI);
    m.position.set(e.ball[0], 0.016, e.ball[1]);
    m.renderOrder = 3;
    group.add(m);
    nums.push(m);
  });
  // boot prints, revealed as each step lands
  const shape = (s) => canvas(64, 160, (g) => {
    g.fillStyle = FOOT_COLOR[s]; const k = s === "R" ? 1 : -1;
    g.translate(32, 0); g.scale(k, 1);
    g.beginPath(); g.ellipse(2, 48, 24, 44, -0.08, 0, 7); g.fill(); g.beginPath(); g.ellipse(-1, 128, 18, 27, 0, 0, 7); g.fill(); g.fillRect(-9, 70, 19, 50);
  });
  const tx = { R: shape("R"), L: shape("L") }, prints = [];
  for (const f of ["R", "L"]) for (const s of b.gait[f]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.105, 0.29), new THREE.MeshBasicMaterial({ map: tx[f], transparent: true, opacity: 0.5, depthWrite: false }));
    m.rotation.set(-Math.PI / 2, 0, s.yaw + Math.PI, "XYZ");
    m.position.set(s.P[0] - Math.sin(s.yaw) * 0.065, 0.009, s.P[1] - Math.cos(s.yaw) * 0.065);
    m.renderOrder = 1;
    prints.push({ m, t: s.ta });
    group.add(m);
  }
  return { group, now, prints, nums };
}
