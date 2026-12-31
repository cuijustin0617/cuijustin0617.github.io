// The drills: choreography (what the engine bakes) plus the coaching text shown beside it.
//
// Every build() returns a clip authored for a right-footed player; the "foot" option mirrors it.
// In the text, {K} is the working foot, {O} the other one, {l}/{r} are left/right and flip when mirrored.

import { mirrorClip } from "./engine.js";

const D = Math.PI / 180;
const rot = ([x, z], a) => [x * Math.cos(a) + z * Math.sin(a), -x * Math.sin(a) + z * Math.cos(a)];
const cone = (x, z, h = 0.09, r = 0.075) => ({ type: "cone", x, z, h, r });
const pole = (x, z) => ({ type: "pole", x, z, r: 0.1 });
const gate = (x, z, yaw, side) => ({ type: "gate", x, z, yaw, side, w: 1.6 });

// Push out of a drill at match speed: three touches, then stop the ball under the sole.
function sprintOut(from, t, yaw, foot, { first = 2.3, second = 2.7, note } = {}) {
  const u = [Math.sin(yaw), Math.cos(yaw)];
  const p = (d) => [from[0] + u[0] * d, from[1] + u[1] * d];
  const o = [];
  o.push({ t, foot, surf: "laces", ball: p(first), face: yaw, say: note || "大步追上球，正脚背再推一脚", dir: "向前，放大" });
  o.push({ t: t + 0.66, foot, surf: "laces", ball: p(first + second), face: yaw, say: "最后一脚收小，开始降重心减速", dir: "向前，收小" });
  o.push({ t: t + 1.36, foot, surf: "sole", ball: p(first + second + 1.75), face: yaw, say: "前脚掌踩住球顶，停稳", dir: "停住" });
  return { touches: o, T: t + 1.36 + 0.9 };
}

// ------------------------------------------------------------------ 1. cone weave
function weave(o) {
  const s = +o.gap, n = 6, touches = [], w = s < 1.2 ? 0.25 : 0.29;
  let t = 0.95;
  const at = (i) => i * s + 0.05 * s;
  const X = (i) => (i % 2 ? w : -w); // even cones on the right, odd on the left
  if (o.tech === "one") {
    const T = { 1: 0.6, 1.5: 0.72, 2: 0.96 }[s], steps = s === 2 ? 4 : 2;
    touches.push({ t, foot: "R", surf: "outside", ball: [0.02, -0.95 * s], face: 0, say: "第一脚用外脚背把球拨到第一个碟的{r}侧", dir: "{r}前方" });
    t += T;
    for (let i = 0; i < n; i++, t += T) {
      const even = i % 2 === 0;
      touches.push({
        t, foot: "R", surf: even ? "inside" : "outside", ball: [X(i), at(i)], face: even ? 0.05 : -0.05, steps,
        say: even ? "脚伸到球的外侧，用脚内侧前部把球拨回来" : "脚尖微微内扣，用外脚背把球推出去",
        dir: even ? "{l}前方，过下一个碟" : "{r}前方，过下一个碟",
      });
    }
  } else if (o.tech === "inside") {
    const T = { 1: 0.78, 1.5: 0.88, 2: 1.0 }[s];
    touches.push({ t, foot: "L", surf: "inside", ball: [0.04, -0.95 * s], face: 0, lat: 0.17, say: "{O}内侧把球送到第一个碟的{r}侧", dir: "{r}前方" });
    t += T;
    for (let i = 0; i < n; i++, t += T) {
      const even = i % 2 === 0;
      touches.push({ t, foot: even ? "R" : "L", surf: "inside", ball: [X(i), at(i)], face: 0, lat: 0.2, steps: 3, say: "球到外侧时用外侧那只脚的内侧拨回，中间垫两小步", dir: even ? "{l}前方" : "{r}前方" });
    }
  } else {
    // inside of one foot, straight onto the outside of the other
    const T = { 1: 0.8, 1.5: 0.92, 2: 1.05 }[s], q = 0.31;
    touches.push({ t, foot: "R", surf: "outside", ball: [0.02, -0.7 * s], face: 0, say: "外脚背把球拨到第一个碟的{r}侧", dir: "{r}前方" });
    t += T - 0.1;
    for (let i = 0; i < n; i++, t += T) {
      const even = i % 2 === 0, a = even ? "R" : "L", b = even ? "L" : "R", x = X(i);
      touches.push({ t, foot: a, surf: "inside", ball: [x, at(i)], face: 0, lat: 0.2, steps: i ? 2 : undefined, say: "内侧横向一拨，球只走半个身位", dir: even ? "{l}" : "{r}" });
      if (i < n - 1)
        touches.push({ t: t + q, foot: b, surf: "outside", ball: [x * 0.12, at(i) + 0.36 * s], face: 0, lat: 0.1, steps: 1, say: "另一只脚马上接外脚背，把球带走", dir: even ? "{l}前方，加速" : "{r}前方，加速" });
    }
  }
  // the exit: this is the part that wins the duel
  const zEnd = at(n - 1), end = [0, zEnd + 0.7 + 0.1 * s];
  t += 0.05;
  const props = Array.from({ length: n }, (_, i) => cone(0, i * s));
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
    notes.push({ t0: tc + 0.36, t1: t - 0.2, title: "抬头", say: "看哪边的门亮了，下一脚就往那边走" });
    looks.push({ t0: tc + 0.42, t1: t - 0.12, at: [0, 0.8, end[1] + 4.5] });
  } else props.push(gate(0, end[1] + 4.3, 0));
  const lastFoot = touches[touches.length - 1].foot;
  let ef = "R", surf = "laces", say = "第一脚推出两三米，立刻蹬地冲刺", d = "向前，突然变速";
  if (o.exit === "cue") {
    const left = o.side === "L";
    ef = left ? "L" : "R";
    surf = "outside";
    say = "看到亮灯再决定：用那一侧的外脚背趟出去";
    d = left ? "{l}前方，突然变速" : "{r}前方，突然变速";
  }
  touches.push({ t, foot: ef, surf, ball: end, face: yaw * 0.55, say, dir: d, big: 1, steps: ef === lastFoot ? 2 : 3 });
  const out = sprintOut(end, t + 0.62, yaw, ef);
  touches.push(...out.touches);
  return { start: { pos: [0.12, touches[0].ball[1] - 0.95], face: 0 }, touches, looks, notes, T: out.T, props, obstacles: props.filter((p) => p.type === "cone"), cue, lead: 2, leadTime: 0.66 };
}

// ------------------------------------------------------------------ 2. four-pole square
function square(o) {
  const L = +o.size, h = L / 2, m = 0.6, e = h + m, touches = [];
  const tech = o.tech;
  const K = tech === "outside" ? "L" : "R";
  let t = 1.0;
  const local = (z, side) => rot([-e, z], side * 90 * D);
  const push = (side, z, x) => touches.push({ ball: local(z, side), ...x });
  push(0, -e + 0.2, { t, foot: K, surf: "laces", face: 0, say: "正脚背轻推，球不离脚一步半", dir: "向前" });
  for (let k = 0; k < 4; k++) {
    const yaw = k * 90 * D;
    // straight: accelerate, then two shorter touches to set up the cut
    const a = k === 0 ? 0.2 : tech === "sole" ? 0 : 0;
    const from = -e + a, lead = 1.25, prep = 1.2, last = 0.95;
    const mid = 2 * e - a - lead - prep - last, n = Math.max(1, Math.round(mid / 1.9)), d = mid / n;
    let z = from + lead;
    t += k === 0 ? 0.6 : tech === "sole" ? 0.66 : 0.52;
    for (let i = 0; i < n; i++) {
      push(k, z, { t, foot: K, surf: "laces", face: yaw, steps: i ? 2 : tech === "sole" && k ? 3 : 2, say: i ? "继续推大，抬头看下一根杆" : "转出来第一件事是加速，把球推大", dir: "向前，放大", big: 1 });
      z += d;
      t += 0.24 + d * 0.16;
    }
    push(k, z, { t, foot: K, surf: "laces", face: yaw, steps: 2, say: "进杆前收小一脚，重心开始下沉", dir: "向前，收小" });
    t += 0.48;
    push(k, z + prep, { t, foot: K, surf: "laces", face: yaw, steps: 2, say: "再收一脚，小碎步，球贴在脚边", dir: "向前，更小" });
    t += 0.56;
    const ny = yaw + 90 * D;
    if (k === 3) {
      push(k, e - last + 0.75, { t: t + 0.05, foot: K, surf: "sole", face: yaw, steps: 2, say: "前脚掌踩停", dir: "停住" });
      break;
    }
    if (tech === "inside") {
      push(k, e, { t, foot: "R", surf: "inside", k: 0.95, face: yaw + 38 * D, fwd: 0.3, lat: 0.24, steps: 2, cut: 1, say: "脚绕到球的前外侧，用脚内侧把球扣向新方向，身体压在球和杆之间", dir: "向{l}转 90°" });
    } else if (tech === "outside") {
      push(k, e, { t, foot: "L", surf: "outsideWide", k: 0.8, face: yaw + 34 * D, fwd: 0.27, lat: 0.02, steps: 2, cut: 1, say: "脚尖内扣伸到球前，用外脚背整个小脚趾一侧把球勾走", dir: "向{l}转 90°" });
    } else {
      const c = local(e, k), b = [c[0] - Math.sin(yaw) * 0.3 + Math.sin(ny) * 0.16, c[1] - Math.cos(yaw) * 0.3 + Math.cos(ny) * 0.16];
      touches.push({ t, foot: "R", surf: "sole", ball: c, ball2: b, hold: 0.26, face: yaw + 14 * D, fwd: 0.38, steps: 2, cut: 1, say: "前脚掌踩住球顶，往身体方向拉回来", dir: "向后拉 30 厘米" });
      // next straight starts where the drag left the ball
      touches.push({ t: t + 0.6, foot: "L", surf: "outside", ball: b, face: yaw + 62 * D, fwd: 0.2, lat: 0.06, steps: 1, cut: 1, say: "同一拍换脚，{O}外脚背把球推向新方向", dir: "向{l}转 90°" });
      t += 0.6;
    }
  }
  const lastT = touches[touches.length - 1].t;
  const props = [[-h, h], [h, h], [h, -h], [-h, -h]].map(([x, z]) => pole(x, z));
  const s0 = touches[0].ball;
  return { start: { pos: [s0[0] + (K === "R" ? 0.1 : -0.1), s0[1] - 1.05], face: 0 }, touches, T: lastT + 0.95, props, obstacles: props, lead: 2, leadTime: 0.68, low: touches.filter((q) => q.cut).map((q) => ({ t: q.t, d: 0.05, w: 0.4 })) };
}

// ------------------------------------------------------------------ 3. wall pass, scan, half-turn
function wall(o) {
  const dist = +o.dist, touches = [], looks = [], cues = [], keys = [], notes = [];
  const b0 = [-0.12, 0.32], zw = dist + b0[1];
  const gR = [-3.0, -2.9], gL = [3.0, -2.9];
  const out = dist / 10.5, back = dist / 6.6;
  let t = 1.25;
  const passBall = (first, from) => {
    touches.push({ t, foot: "R", surf: "insidePass", ball: from, face: -0.16, k: first ? 0 : 0.55, swing: 0.6, back: 0.05, steps: first ? undefined : 4, big: 1,
      say: first ? "支撑脚踩在球旁一脚宽、脚尖对墙；脚踝锁死，用脚弓推球中部" : "身后有人：不停球，脚弓直接做回去", dir: "对墙，地面球" });
  };
  const rebound = (from, to) => {
    const tw = t + out, u = out / (out + back);
    touches.push({ t: tw, ball: [from[0] + (to[0] - from[0]) * u, zw - 0.11] });
    // over the shoulder while the ball travels to the wall, again just before it arrives
    looks.push({ t0: t + 0.14, t1: t + 0.14 + 0.36, at: [gR[0], 0.9, gR[1]] });
    const red = o.tech === "set" && touches.length < 3;
    notes.push({ t0: t + 0.12, t1: t + 0.62, title: "回头看", say: red ? "越过{r}肩看身后：红灯，有人贴着，准备一脚做回" : "越过{r}肩看身后：绿灯，这边是空的，准备转过去" });
    t = tw + back;
    notes.push({ t0: t - 0.64, t1: t - 0.34, title: "再看一眼", say: red ? "人还在，脚下调整好，别停球" : "确认空当还在，同时侧身打开" });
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
    touches.push({ t, foot: "R", surf: "outsideWide", ball: r, k: 0.6, face: -0.42, fwd: 0.22, lat: 0.12, cut: 1, big: 1, say: "近侧脚迎球，脚尖内扣，外脚背顺着来球一领，身体跟着转", dir: "向{r}后方，第一脚就过人" });
    keys.push({ t: t - 0.4, face: -0.12 });
  } else {
    r = [-0.42, -0.22];
    rebound(from, r);
    keys.push({ t: t - 0.42, face: -62 * D });
    touches.push({ t, foot: "R", surf: "inside", ball: r, k: 0.7, face: -86 * D, fwd: 0.26, lat: 0.16, cut: 1, big: 1, say: "侧身打开，让球滚过身前，用离球远的那只脚的内侧领出去", dir: "向{r}后方，直接朝空当" });
  }
  const yaw = Math.atan2(gR[0] - r[0], gR[1] - r[1]);
  const y = yaw > 0 ? yaw - 2 * Math.PI : yaw;
  const e = sprintOut(r, t + 0.66, y, "R", { first: 1.95, second: 2.35, note: "一步内追上球，正脚背推着加速过门" });
  touches.push(...e.touches);
  const props = [{ type: "wall", x: 0, z: zw, w: 4.2, h: 2 }, gate(gR[0], gR[1], y + Math.PI, "R"), gate(gL[0], gL[1], -y + Math.PI, "L"), cone(0.75, 0.1), cone(-0.95, 0.1)];
  return { start: { pos: [0.12, -0.75], face: 0 }, touches, keys, looks, notes, T: e.T, props, cues, lead: 2, leadTime: 0.72, friction: 1.4 };
}

// ------------------------------------------------------------------ library
export const DRILLS = [
  {
    id: "weave", cat: "带球", name: "标志碟绕行接变速", people: "1 人", build: weave,
    kit: "6 个标志碟、1 个球、2 根杆或 2 件衣服做出口门",
    goal: "狭小空间里把球留在脚下，然后突然变速甩开人",
    options: [
      { key: "tech", label: "触球方式", values: [["one", "单脚 内外侧"], ["both", "双脚 内拨接外推"], ["inside", "双脚 只用内侧"]] },
      { key: "gap", label: "间距", values: [["1", "1 米"], ["1.5", "1.5 米"], ["2", "2 米"]] },
      { key: "exit", label: "出口", values: [["cue", "看信号选门"], ["straight", "直线冲刺"]] },
    ],
    gapNote: { 1: "1 米：练脚频和小触球，像禁区前被两个人夹住", 1.5: "1.5 米：最接近边路一对一的步幅，建议主练这个", 2: "2 米：速度更快，练带球跑动中变向" },
    setup: "6 个碟排成直线。最后一个碟后面 4 到 5 米摆一个门；练信号版就左右各摆一个。",
    points: ["每一步都能碰到球：球离脚不超过一步", "膝盖弯，重心压在前脚掌，肩膀跟着球左右晃", "拨完球的瞬间抬头，下一脚之前再看球", "过最后一个碟的第一脚要大，三步之内到最高速"],
    faults: [["一直盯着球", "两脚触球之间必须抬一次眼，能报出口亮的是哪边"], ["绕得匀速", "碟阵里慢可以，出口必须快。没有变速就没有过人"], ["球拨得太横", "每一脚都要带一点向前，横着走比赛里会被直接断"]],
    match: "边锋内切或下底前的最后两三米：防守人贴住你，你用小触球让他重心动，再一脚趟开。",
    dose: "每种触球 6 趟，{K}{O}各一半。每趟全速，走回来当休息，大约 25 秒。",
    why: "固定路线的绕桩练的是脚下，练不到判断。所以出口默认用信号：过最后一个碟时才知道往哪边走。",
    call: { words: ["左", "右"], how: "手机放在碟阵尽头。带球穿碟时听到“左”或“右”，马上从那一侧冲出去，不用等到最后一个碟。" },
  },
  {
    id: "square", cat: "变向", name: "四杆正方形变向", people: "1 人", build: square, cam: [-4.2, 2.1, 4.4],
    kit: "4 根杆（没有杆用书包也行）、1 个球",
    goal: "高速带球中减速、扣球、再加速，把防守人甩在身后",
    options: [
      { key: "tech", label: "变向动作", values: [["inside", "脚内侧扣"], ["outside", "外脚背勾"], ["sole", "脚底拉加外推"]] },
      { key: "size", label: "边长", values: [["4", "4 米"], ["6", "6 米"], ["8", "8 米"]] },
    ],
    gapNote: { 4: "4 米：几乎一直在减速和变向，练脚下最累", 6: "6 米：能跑起来再刹车，建议主练这个", 8: "8 米：接近比赛冲刺速度，变向前的减速最难" },
    setup: "4 根杆摆成正方形，球从杆的外侧走。每根杆当成一个防守人：你要切到他身后。",
    points: ["进杆前那一脚收小，同时连续小碎步降重心", "支撑脚踩在球旁边，变向那一下膝盖要弯够", "扣球之后第一脚立刻推大，两步内离开这根杆", "顺时针、逆时针都要练：换方向等于换脚"],
    faults: [["绕着杆画弧线", "要切直角。弧线等于给防守人时间追回来"], ["变向前不减速", "球会跑出去。先收小一脚，再扣"], ["扣完站住看球", "变向只值一半，另一半是出来的两步加速"]],
    match: "带球推进时防守人从侧面或正面封过来，你扣向他身后，用身体把他挡在外面。",
    dose: "每个动作每个方向 3 圈为一组，做 2 组。圈与圈之间休息 30 秒，保证每次变向都是全速。",
    why: "三个动作对应三种压迫：防守人在正面用内侧扣，在侧面贴身用外脚背勾，已经被堵死就用脚底拉开。",
    call: { words: ["内侧", "外脚背", "脚底"], how: "带球走向下一根杆时听口令，到杆前用喊到的那个动作变向。" },
  },
  {
    id: "wall", cat: "接球转身", name: "对墙传球、回头看、转身", people: "1 人", build: wall, cam: [-2.4, 2.0, 6.0],
    kit: "一面墙或回弹板、1 个球、4 个标志碟摆两个门",
    goal: "接球之前就知道身后有没有人，用第一脚摆脱",
    options: [
      { key: "tech", label: "接球方式", values: [["half", "后脚内侧 半转身"], ["outside", "外脚背 领球转身"], ["set", "先一脚做回，再转身"]] },
      { key: "dist", label: "离墙", values: [["5", "5 米"], ["7", "7 米"], ["9", "9 米"]] },
    ],
    gapNote: { 5: "5 米：来球快，回头看的时间只有一眼", 7: "7 米：够你看两次，建议先从这个开始", 9: "9 米：传球力量要更大，适合练长一点的中场接球" },
    setup: "离墙 5 到 9 米站位。身后左右斜后方各 4 米摆一个门。",
    points: ["球刚离脚就回头看，球弹回来之前再看一眼", "看完就侧身，别等球到了才打开身体", "接球脚是离球远的那只，让球先滚过身前", "第一脚直接领进空当，不要停死在脚下"],
    faults: [["先停球再转身", "停下的那半秒就是被断的那半秒。接球和转身是同一个动作"], ["回头只是做样子", "找人在身后举手指，或用下面的口令，看完要报得出来"], ["正对着来球接", "正面接球只能往回传。侧身才看得到前场"]],
    match: "中场背身接后卫的球，或前锋回撤接球：身后没人就转过去打，有人就一脚做回再跑位。",
    dose: "每种接球方式{K}{O}各 8 次，做 2 组。宁可慢一点，也不要少看一眼。",
    why: "练的是顺序：看、决定、再接球。",
    call: { words: ["左转", "右转", "做回"], how: "传球出脚后听口令再决定怎么接。声音代替你回头看到的防守人，但头还是要回。" },
  },
];

export function fill(text, foot) {
  const r = foot === "R";
  return text.replace(/\{K\}/g, r ? "右脚" : "左脚").replace(/\{O\}/g, r ? "左脚" : "右脚").replace(/\{l\}/g, r ? "左" : "右").replace(/\{r\}/g, r ? "右" : "左");
}
export const SURFACE_NAMES = {
  insidePass: "脚弓", inside: "脚内侧前部", outside: "外脚背", outsideWide: "外脚背（小脚趾侧）", laces: "正脚背", sole: "前脚掌",
};

/** Build the clip for the chosen options; foot "L" mirrors the whole drill. */
export function buildClip(drill, opt) {
  const clip = drill.build(opt);
  clip.cues = clip.cues || (clip.cue ? [{ ...clip.cue, color: "green" }] : []);
  if (opt.foot !== "L") return clip;
  const m = mirrorClip(clip);
  m.cues = clip.cues.map((c) => ({ ...c, side: c.side === "L" ? "R" : "L" }));
  return m;
}
