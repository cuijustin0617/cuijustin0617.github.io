import * as THREE from "three";
import { OrbitControls } from "../lib/OrbitControls.js";
import { bake, FPS } from "./engine.js";
import { DRILLS, SURFACE_NAMES, buildClip, fill, kindOf } from "./drills.js";
import { loadPlayer } from "./player.js";
import { makeProps, makeRoute, makeWorld } from "./scene.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const FOOT = { R: "右脚", L: "左脚" };
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------- state ----------
const S = { drill: DRILLS[0], opts: {}, foot: "R", side: "L", t: 0, play: !calm, speed: "1", cam: "follow", route: true };
for (const d of DRILLS) S.opts[d.id] = Object.fromEntries(d.options.map((o) => [o.key, o.values[o.key === d.metric && d.id !== "air" && d.id !== "taps" ? 1 : 0][0]]));
try {
  const m = JSON.parse(localStorage.getItem("soccer-drills") || "{}");
  if (m.foot === "L" || m.foot === "R") S.foot = m.foot;
  for (const d of DRILLS) for (const o of d.options) if (o.values.some(([v]) => v === m.opts?.[d.id]?.[o.key])) S.opts[d.id][o.key] = m.opts[d.id][o.key];
} catch { /* first visit, or storage blocked */ }
const save = () => {
  try { localStorage.setItem("soccer-drills", JSON.stringify({ foot: S.foot, opts: S.opts })); } catch { /* ignore */ }
};
const fromHash = () => DRILLS.find((d) => "#" + d.id === location.hash);
S.drill = fromHash() || S.drill;

// ---------- three ----------
const view = $("view");
const renderer = new THREE.WebGLRenderer({ canvas: view, antialias: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;
const world = makeWorld();
const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 200);
const pipCam = new THREE.PerspectiveCamera(30, 4 / 3, 0.05, 200);
const ctl = new OrbitControls(camera, view);
ctl.enablePan = false;
ctl.minDistance = 1.2;
ctl.maxDistance = 22;
ctl.maxPolarAngle = Math.PI * 0.495;
ctl.enableDamping = false;

let W = 1, H = 1, pip = { x: 0, y: 0, w: 1, h: 1 };
function resize() {
  const r = $("stage").getBoundingClientRect(), p = $("pip").getBoundingClientRect();
  if (!r.width) return;
  W = r.width; H = r.height;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.setSize(W, H, false);
  camera.aspect = W / H;
  camera.fov = W < H * 1.05 ? 46 : 36;
  // leave room for the caption: subject sits right of centre on wide stages, higher up on phones
  if (W > 700) camera.setViewOffset(W, H, -W * 0.03, H * 0.04, W, H);
  else camera.setViewOffset(W, H, 0, H * 0.1, W, H);
  pip = { x: p.left - r.left + 3, y: H - (p.bottom - r.top) + 3, w: p.width - 6, h: p.height - 6 };
  pipCam.aspect = pip.w / pip.h;
  pipCam.updateProjectionMatrix();
}
new ResizeObserver(resize).observe($("stage"));

// ---------- clip ----------
let clip, B, player, props, route, focus = [], cur = -1;
const at = (a, t) => {
  const f = Math.min(Math.max(t * FPS, 0), a.length - 1.001), i = Math.floor(f);
  return a[i] + (a[i + 1] - a[i]) * (f - i);
};
const blur = (a, sec) => {
  const n = Math.round(sec * FPS), o = [];
  let run = 0;
  const g = (i) => a[Math.min(Math.max(i, 0), a.length - 1)];
  for (let i = -n; i <= n; i++) run += g(i);
  for (let i = 0; i < a.length; i++) { o[i] = run / (2 * n + 1); run += g(i + n + 1) - g(i - n); }
  return o;
};

function rebuild(keepTime) {
  if (route) world.scene.remove(route.group);
  if (props) world.scene.remove(props.group);
  clip = buildClip(S.drill, { ...S.opts[S.drill.id], foot: S.foot, side: S.side });
  B = bake(clip);
  props = makeProps(clip.props);
  route = makeRoute(B);
  world.scene.add(props.group, route.group);
  // look at the player, leaning toward the ball but never chasing a pass
  const lean = (cap) => B.px.map((x, i) => {
    const dx = B.bx[i] - x, dz = B.bz[i] - B.pz[i], d = Math.hypot(dx, dz) || 1, k = Math.min(d, cap) / d;
    return [x + dx * k, B.pz[i] + dz * k];
  });
  const wide = lean(0.35), tight = lean(0.42);
  const soft = (a, j, s) => blur(blur(a.map((q) => q[j]), s), s);
  focus = [soft(wide, 0, 0.3), soft(wide, 1, 0.3), blur(blur(B.face, 0.35), 0.35), soft(tight, 0, 0.09), soft(tight, 1, 0.09), blur(B.by.map((y) => Math.min(0.35, y - 0.11)), 0.12)];
  if (!keepTime) S.t = 0;
  cur = -1;
  $("ticks").replaceChildren(...B.touches.map((e) => { const i = el("i", { className: e.foot }); i.style.left = (e.t / B.T) * 100 + "%"; return i; }));
}

// ---------- cameras ----------
const CAMS = {
  follow: ["跟拍", [3.3, 1.75, 3.5], 0.85],
  side: ["侧面", [5.2, 1.15, 0.3], 0.85],
  behind: ["身后", [0.5, 1.9, -4.4], 0.9],
  feet: ["看脚", [1.35, 0.55, 1.5], 0.22],
  top: ["俯视", [0.01, 9.5, -0.6], 0],
};
const last = new THREE.Vector3();
function aim() {
  const [, , h] = CAMS[S.cam];
  return new THREE.Vector3(at(focus[0], S.t), h, at(focus[1], S.t));
}
function setCam(k) {
  S.cam = k;
  const o = (k === "follow" && S.drill.cam) || CAMS[k][1], c = aim(), z = camera.aspect < 0.85 ? 1.16 : 1;
  camera.position.set(c.x + o[0] * z * (S.foot === "L" && k !== "top" ? -1 : 1), k === "feet" || k === "side" ? o[1] : o[1] * z, c.z + o[2] * z);
  ctl.target.copy(c);
  last.copy(c);
  ctl.update();
  for (const b of $("cams").children) b.setAttribute("aria-pressed", b.dataset.k === k);
}
$("cams").append(...Object.entries(CAMS).map(([k, [n]]) => { const b = el("button", { textContent: n, onclick: () => setCam(k) }); b.dataset.k = k; return b; }));

// ---------- playback ----------
const SPEEDS = [["1", "全速"], ["0.5", "半速"], ["0.2", "慢动作"], ["auto", "触球慢放"]];
$("speeds").append(...SPEEDS.map(([k, n]) => { const b = el("button", { textContent: n, onclick: () => { S.speed = k; marks(); } }); b.dataset.k = k; return b; }));
function marks() {
  for (const b of $("speeds").children) b.setAttribute("aria-pressed", b.dataset.k === S.speed);
  $("playIcon").setAttribute("d", S.play ? "M8 5v14M16 5v14" : "M7 4l13 8-13 8z");
}
function rate() {
  if (S.speed !== "auto") return +S.speed;
  let d = 9;
  for (const e of B.touches) d = Math.min(d, S.t < e.t ? e.t - S.t : Math.max(0, S.t - (e.t1 ?? e.t)));
  const u = Math.min(1, Math.max(0, (d - 0.05) / 0.14));
  return 0.16 + 0.64 * u * u * (3 - 2 * u);
}
const setPlay = (p) => { S.play = p; marks(); };
$("play").onclick = () => { if (S.t >= B.T - 0.02) S.t = 0; setPlay(!S.play); };
const jump = (i) => { setPlay(false); S.t = B.touches[Math.min(Math.max(i, 0), B.touches.length - 1)].t; };
$("next").onclick = () => { const i = B.touches.findIndex((e) => e.t > S.t + 0.01); if (i >= 0) jump(i); };
$("prev").onclick = () => { let i = -1; B.touches.forEach((e, k) => { if (e.t < S.t - 0.01) i = k; }); jump(i); };
$("scrub").oninput = (e) => { setPlay(false); S.t = (e.target.value / 1000) * B.T; };
$("routeBtn").onclick = () => { S.route = !S.route; $("routeBtn").setAttribute("aria-pressed", S.route); };
addEventListener("keydown", (e) => {
  if (/INPUT|SELECT/.test(e.target.tagName) && e.target.id !== "scrub") return;
  if (e.code === "Space" && e.target.tagName !== "BUTTON") { e.preventDefault(); $("play").click(); }
  if (e.code === "ArrowRight") { e.preventDefault(); $("next").click(); }
  if (e.code === "ArrowLeft") { e.preventDefault(); $("prev").click(); }
});

// ---------- panel ----------
const T = (s) => fill(s, S.foot);
const open = new Set();
function panel() {
  const d = S.drill, o = S.opts[d.id];
  $("tabs").replaceChildren(...DRILLS.map((q) => {
    const b = el("button", { textContent: q.cat, onclick: () => pick(q) });
    b.setAttribute("aria-current", q === d);
    return b;
  }));
  const group = (label, values, now, set) => el("div", { className: "opt" }, el("span", { textContent: label }), el("div", {}, ...values.map(([v, n]) => {
    const b = el("button", { textContent: n, onclick: () => { set(v); save(); rebuild(); setCam(S.cam); panel(); setPlay(true); } });
    b.setAttribute("aria-pressed", v === now);
    return b;
  })));
  $("opts").replaceChildren(
    el("h2", { textContent: d.name }),
    el("p", { className: "goal", textContent: d.goal }),
    el("dl", { id: "dose" }, ...[["一次练", T(d.amount[0])], ["休息", d.amount[1]], ["用时", `约 ${d.amount[2]} 分钟`]].map(([a, b]) => el("div", {}, el("dt", { textContent: a }), el("dd", { textContent: b })))),
    ...d.options.map((q) => group(q.label, q.values, o[q.key], (v) => (o[q.key] = v))),
    group(d.turn ? "方向" : "主练脚", d.turn ? [["R", "左转"], ["L", "右转"]] : [["R", "右脚"], ["L", "左脚"]], S.foot, (v) => (S.foot = v)),
  );
  const line = (a, b) => el("div", {}, el("dt", { textContent: a }), el("dd", { textContent: T(b) }));
  const fold = (id, title, ...kids) => { const n = el("details", { open: open.has(id) }, el("summary", { textContent: title }), ...kids); n.ontoggle = () => (n.open ? open.add(id) : open.delete(id)); return n; };
  $("info").replaceChildren(
    el("ol", { className: "points" }, ...d.points.map((x) => el("li", { textContent: T(x) }))),
    el("dl", { className: "lines" }, line("常见错误", d.fault), line("比赛里", d.match), line("怎么摆", d.setup)),
    fold("call", "随机口令，练反应", el("p", { textContent: d.call.how }), caller(d)),
    fold("touch", `每一次触球（${B.touches.length}）`, el("ol", { id: "touches" }, ...B.touches.map((e, i) => el("li", {}, el("button", { onclick: () => jump(i) },
      el("em", { className: e.foot, textContent: i + 1 }), el("span", {}, el("strong", { textContent: `${kindOf(e)}：${FOOT[e.foot]}${e.air ? "" : SURFACE_NAMES[e.surf]}` }), el("small", { textContent: T(e.dir) }))))))),
    el("p", { className: "credit", textContent: "一次选 3 个训练，20 到 25 分钟。跑动姿态来自 Microsoft Rocketbox 的真人动作捕捉，触球由程序计算。" }),
  );
}
function pick(d) {
  S.drill = d;
  try { history.replaceState(null, "", "#" + d.id); } catch { /* sandboxed */ }
  stopCalls();
  rebuild(); setCam(S.cam); panel(); setPlay(!calm);
  $("panel").scrollTop = 0;
}
addEventListener("hashchange", () => { const d = fromHash(); if (d && d !== S.drill) pick(d); });

// ---------- random calls: the phone becomes the unpredictable partner ----------
let callTimer = 0, callOn = false, callGap = "5";
function stopCalls() { callOn = false; clearTimeout(callTimer); $("shout").hidden = true; }
function caller(d) {
  const b = el("button", { id: "callBtn", textContent: callOn ? "停止口令" : "开始口令" });
  const sel = el("select", { id: "callGap" }, ...[["3", "每 2–4 秒"], ["5", "每 4–6 秒"], ["8", "每 7–9 秒"]].map(([v, n]) => el("option", { value: v, textContent: n, selected: v === callGap })));
  sel.onchange = () => (callGap = sel.value);
  sel.setAttribute("aria-label", "口令间隔");
  const shout = () => {
    if (!callOn) return;
    const w = d.call.words[Math.floor(Math.random() * d.call.words.length)];
    $("shout").textContent = w; $("shout").hidden = false;
    setTimeout(() => ($("shout").hidden = true), 1100);
    try {
      const u = new SpeechSynthesisUtterance(w);
      u.lang = "zh-CN"; u.rate = 1.25;
      speechSynthesis.cancel(); speechSynthesis.speak(u);
    } catch { /* no voice here: the word still shows */ }
    callTimer = setTimeout(shout, (+callGap - 1 + Math.random() * 2) * 1000);
  };
  b.onclick = () => {
    if (callOn) stopCalls();
    else { callOn = true; callTimer = setTimeout(shout, 1500); }
    b.textContent = callOn ? "停止口令" : "开始口令";
  };
  return el("div", { className: "call" }, b, sel);
}

// ---------- frame ----------
function caption(i) {
  const n = (clip.notes || []).find((q) => S.t >= q.t0 && S.t <= q.t1), id = n || i;
  if (id === cur) return;
  cur = id;
  if (n) {
    $("capCount").textContent = "两脚之间";
    $("capFoot").textContent = n.title;
    $("capSay").textContent = T(n.say);
    return;
  }
  const e = B.touches[i];
  $("capCount").textContent = `第 ${i + 1} 下，共 ${B.touches.length} 下`;
  $("capFoot").replaceChildren(el("b", { className: e.foot, textContent: FOOT[e.foot] }), ` ${e.air ? "不碰球" : SURFACE_NAMES[e.surf]}`, el("i", { className: "kind", textContent: kindOf(e) }));
  $("capSay").replaceChildren(T(e.say));
  document.querySelectorAll("#touches li").forEach((l, k) => l.setAttribute("aria-current", k === i));
}
function draw() {
  const t = S.t;
  player.pose(B, t);
  const f = Math.min(Math.round(t * FPS), B.N - 1);
  world.ball.position.set(at(B.bx, t), at(B.by, t), at(B.bz, t));
  world.ball.quaternion.set(...B.bq[f]);
  world.sun.target.position.set(at(B.px, t), 0, at(B.pz, t));
  world.sun.position.set(at(B.px, t) + 5, 11, at(B.pz, t) - 3.5);

  // caption shows the touch being prepared, from halfway after the previous one
  let i = 0;
  B.touches.forEach((e, k) => { if (k && t > e.t - Math.min(0.4, (e.t - B.touches[k - 1].t) * 0.6)) i = k; });
  caption(i);
  const e = B.touches[i], dt = t - e.t;
  const len = e.t1 - e.t, on = !e.air && dt > -0.02 && dt < 0.12 + len;
  world.flash.visible = on;
  if (on) {
    const u = Math.max(0, (dt - len) / 0.12);
    const k = Math.min(t, e.t1), b2 = [at(B.bx, k) - e.p[0], at(B.by, k) - e.p[1], at(B.bz, k) - e.p[2]]; // the mark rides along with the ball
    world.flash.position.set(e.contact[0] + b2[0], e.contact[1] + b2[1], e.contact[2] + b2[2]);
    world.flash.scale.setScalar(0.075 + 0.1 * u);
    world.flash.material.opacity = 0.95 * (1 - u);
  }
  // cue lights
  for (const l of props.lamps) {
    let c = null;
    for (const q of clip.cues) if (q.side === l.side && t >= q.t) c = q.color;
    const red = c === "red";
    l.mat.emissive.set(c ? (red ? "#ff2414" : "#19ff5a") : "#000000");
    l.mat.emissiveIntensity = 0.75;
    l.mat.color.set(c ? "#101510" : "#d9dedb");
    l.glow.material.color.set(red ? "#ff3a24" : "#3dff7a");
    l.glow.material.opacity = c ? 0.2 : 0;
  }
  route.group.visible = S.route;
  route.now.value = t;
  for (const p of route.prints) p.m.visible = t >= p.t;

  const cy = Math.atan2(camera.position.x - ctl.target.x, camera.position.z - ctl.target.z);
  for (const m of route.nums) m.rotation.z = cy; // keep the touch numbers upright for the viewer

  const c = aim(), dv = c.clone().sub(last);
  camera.position.add(dv); ctl.target.add(dv); last.copy(c);
  ctl.update();

  // boot close-up: low, in front and to the outside of the boot that is about to touch
  const fy = at(focus[2], t);
  let sd = 0, wt = 0;
  for (const q of B.touches) { const g = Math.exp(-((q.t - t) ** 2) / 0.18); sd += g * (q.foot === "R" ? 1 : -1); wt += g; }
  const a = fy - 0.72 * (wt > 1e-6 ? sd / wt : 1);
  const fx = at(focus[3], t), fz = at(focus[4], t);
  pipCam.position.set(fx + Math.sin(a) * 1.75, 0.55, fz + Math.cos(a) * 1.75);
  const up = at(focus[5], t);
  pipCam.position.y += up;
  pipCam.lookAt(fx, 0.17 + up, fz);

  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, W, H);
  renderer.render(world.scene, camera);
  renderer.setScissorTest(true);
  renderer.setScissor(pip.x, pip.y, pip.w, pip.h);
  renderer.setViewport(pip.x, pip.y, pip.w, pip.h);
  renderer.shadowMap.autoUpdate = false;
  renderer.render(world.scene, pipCam);
  renderer.shadowMap.autoUpdate = true;
  if (document.activeElement !== $("scrub") || S.play) $("scrub").value = (t / B.T) * 1000;
}
let prev = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - prev) / 1000 || 0);
  prev = now;
  if (S.play && !document.hidden) {
    S.t += dt * rate();
    if (S.t >= B.T) {
      if (S.drill.id === "weave" && S.opts.weave.exit === "cue") { S.side = Math.random() < 0.5 ? "L" : "R"; rebuild(); panel2(); }
      S.t = 0;
    }
  }
  draw();
}
// the exit side changed: refresh only the touch list, keep the reader's scroll position
function panel2() { const y = $("panel").scrollTop, p = scrollY; panel(); $("panel").scrollTop = y; scrollTo(0, p); }

async function start() {
  try {
    player = await loadPlayer(new URL("../assets/", import.meta.url).href);
  } catch (err) {
    $("load").textContent = "球员模型没有加载出来，请刷新页面重试。";
    throw err;
  }
  world.scene.add(player.root);
  rebuild(); panel(); resize(); setCam("follow"); marks();
  $("load").remove();
  requestAnimationFrame(frame);
}
start();
// used by the visual checks
window.drills = { S, seek: (t) => { setPlay(false); S.t = t; draw(); }, cam: setCam, get B() { return B; }, set(id, o, foot, side) { S.drill = DRILLS.find((d) => d.id === id); Object.assign(S.opts[id], o); S.foot = foot || "R"; S.side = side || "L"; rebuild(); setCam(S.cam); panel(); } };
