// 走りの計算。GBC 版 (src/main.c の update / collide、src/ai.c) をそのまま移したもの。画面には触らない (node でもテストできる)。
// 1 秒 60 回の固定の刻み。単位は GBC と同じ: 位置 z は 8 = 1 m、速さは 1/256 単位/フレーム (1 km/h = 4.27)、横 x は 1/16、角度は 1/16 度 (+ が左)
import D from './data.js';
export const LAP = 65536, SPMAX = 14336, VSLIP = 1451, NSEG = D.segs.length;
export const kmh = (v) => (v * 15) >> 6;
const SIN = Array.from({ length: 91 }, (_, d) => Math.round(Math.sin(d * Math.PI / 180) * 127));
const LUT = new Uint8Array(LAP >> 4);                       // 位置 → 区間
for (let i = 0, k = 0; i < LUT.length; i++) { while (k + 1 < NSEG && D.segs[k + 1][0] <= i * 16) k++; LUT[i] = k; }
export const mod = (z) => ((z % LAP) + LAP) % LAP;
export function segAt(z) { z = mod(z); let k = LUT[z >> 4]; if (k + 1 < NSEG && D.segs[k + 1][0] <= z) k++; return D.segs[k]; }
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

// 始められる区間: 直線かゆるいカーブで、トンネルの外
export const STARTS = D.segs.map((s, i) => [s, i]).filter(([s, i]) => Math.abs(s[1]) <= 2 && !s[2] && ((D.segs[i + 1]?.[0] ?? LAP) - s[0]) > 420).map(([, i]) => i);

/** 一般車。種と時刻だけで場所が決まるので、対戦でも送らなくてよい。
 *  左の車線は遅く、真ん中と右は同じ速さ (3 車線が横にふさがることがない)。 */
export class Traffic {
  constructor(seed, clearZ) {
    const r = rng(seed); this.list = [];
    const add = (z, lane, v) => {
      const d = mod(z - clearZ + 500); if (d < 2200) return;            // スタートの近くには置かない
      const p = r(), kind = lane < 0 ? (p < .5 ? 0 : p < .8 ? 1 : 2) : lane === 0 ? (p < .25 ? 0 : p < .5 ? 1 : p < .8 ? 2 : 3) : (p < .3 ? 1 : p < .65 ? 2 : 3);
      this.list.push({ z0: z, z, x: lane * 58 * 16, speed: v, kind, tint: Math.floor(r() * 3), traffic: true });
    };
    for (let z = r() * 900; z < LAP - 500; z += 1050 + r() * 900) add(z, r() < .5 ? 0 : 1, 485);
    for (let z = r() * 900; z < LAP - 700; z += 1900 + r() * 1700) add(z, -1, 430);
  }
  /** near の近くの絶対位置にそろえる */
  at(frame, near) { for (const c of this.list) { const d = mod(c.z0 + c.speed * frame / 256 - near + LAP / 2) - LAP / 2; c.z = near + d; } }
}

export function makeCar(o) {
  return Object.assign({ id: '', name: '', model: 0, paint: 0, ctl: 'ai', z: 0, x: 0, tx: 0, speed: 0, sf: 0, psi: 0, theta: 0, drift: false, rc: 0, slip: 0, bump: 0,
    sp: SPMAX, out: false, outAt: 0, brake: false, throttle: false, hit: 0, wall: false, aiN: 0, odd: 0, pz: o.z ?? 0, px: o.x ?? 0 }, o);
}

/** 自分で運転する車を 1 刻み進める。inp = {st: -1 (左)..1 (右), gas, brake} */
export function drive(c, inp, others) {
  const p = D.cars[c.model], seg = segAt(c.z - 51), curve = seg[1];
  c.brake = false; c.throttle = !!inp.gas; c.wall = false;
  if (inp.gas) {
    const a = ((p.acc[Math.min(23, c.speed >> 6)] + (c.slip ? p.slip : 0)) << 2) + c.sf;
    c.sf = a & 255; c.speed += a >> 8;
  } else if (c.speed > 2) c.speed -= c.speed > 900 ? 2 : 1;
  if (inp.brake) { c.brake = true; c.speed = Math.max(0, c.speed - 10); }
  for (const o of others) {
    if (o === c || o.out) continue;
    const rel = o.z - c.z; if (rel > 16 && rel < 420 && Math.abs(o.x - c.x) < 416) { c.slip = 24; break; }
  }
  if (c.slip) c.slip--;
  if (c.slip) c.speed = Math.min(c.speed, VSLIP); else if (c.speed > p.vmax) c.speed -= Math.min(2, c.speed - p.vmax);
  // 向き
  const st = -clamp(inp.st, -1, 1), rate = c.drift ? 26 : c.speed > 320 ? p.steer : c.speed >> 4;
  if (Math.abs(st) > .08) c.psi += Math.round(st * rate);
  else {
    if (!curve) c.theta -= (c.theta + (c.theta > 0 ? 7 : -7)) >> 3; else c.theta -= (c.theta + (c.theta > 0 ? 15 : -15)) >> 4;
    c.psi += (c.theta - c.psi) >> 2;
    if (!curve) { if (Math.abs(c.theta) < 8) c.theta = 0; if (Math.abs(c.psi) < 8 && !c.theta) c.psi = 0; }
  }
  const v4 = Math.min(255, c.speed >> 4), sq = (((v4 * v4) >> 5) * 3) >> 2;
  c.rc += curve * sq; const rc = Math.trunc(c.rc / 256); c.rc -= rc * 256; c.psi += rc; c.theta += rc;
  let slip = c.psi - c.theta, as = Math.abs(slip);
  if (!c.drift && c.speed > 760 && Math.abs(st) > .3 && inp.brake) c.drift = true;
  if (!c.drift && c.speed > 1000 && as > p.loose) c.drift = true;
  if (c.drift && (as < 48 || c.speed < 420)) c.drift = false;
  c.theta += c.drift ? slip >> 4 : slip >> 2;
  const lim = c.drift ? 720 : 128; c.psi = clamp(c.psi, c.theta - lim, c.theta + lim);
  c.psi = clamp(c.psi, -1120, 1120); c.theta = clamp(c.theta, -800, 800);
  as = Math.abs(c.psi - c.theta);
  let m = as < 16 ? 0 : (as >> 4) * (c.speed >> 6);
  if (m > 24) { m = (m - 24) * (c.drift ? p.drift : p.scrub); const f = c.sf - m; c.speed = Math.max(0, c.speed + (f >> 8)); c.sf = f & 255; }
  const deg = Math.min(90, Math.abs(c.theta) >> 4); m = ((c.speed >> 3) * SIN[deg]) >> 7;
  c.x += c.theta > 0 ? -m : m;
  if (c.x > 1120 || c.x < -1120) {
    if ((c.x > 0 && c.theta < 0) || (c.x < 0 && c.theta > 0)) { c.theta = -(c.theta >> 1); c.psi = c.theta + ((c.psi - c.theta) >> 1); }
    c.x = c.x > 0 ? 1120 : -1120; c.wall = true;
    if (c.speed > 400) c.speed -= 8;
    if (!c.bump) { c.bump = 10; c.hit = 1; }
    c.spLoss = (c.spLoss || 0) + 60;
  }
  if (c.bump) c.bump--;
  c.z += (((c.speed >> 2) * SIN[90 - deg]) >> 5) / 256;
}

/** 自分の車と、ほかの車・一般車のぶつかり。SP が減るのは後ろから突っ込んだ方だけ */
export function collide(c, others) {
  for (const o of others) {
    if (o === c || o.out) continue;
    const rel = o.z - c.z; if (rel < -13 || rel >= 14) continue;
    const dx = o.x - c.x; if (Math.abs(dx) >= 448) continue;
    const local = o.ctl === 'ai';
    let ram = 0;
    if (rel >= 0) {
      const d = c.speed - o.speed; if (d > 0) { ram = 1; c.speed = Math.max(0, o.speed - 120); if (local && !c.bump) o.speed += 96 + (d >> 2); }
      c.z -= 4;
    } else {
      const d = o.speed - c.speed; if (d > 0) ram = 2;
      if (local) o.speed = Math.max(0, c.speed - 100);
      if (ram && !c.bump) c.speed = Math.min(VSLIP, c.speed + 96 + (d >> 2));
    }
    c.x += dx > 0 ? -128 : 128;
    if (!c.bump) {
      c.hit = 1; c.bump = 12;
      if (ram === 1) c.spLoss = (c.spLoss || 0) + 900; else if (ram === 2 && local) o.spLoss = (o.spLoss || 0) + 900;
    }
  }
}

/** 敵車。t = 追いかける相手 (一番近い人間) */
export function ai(r, t, cars, traffic) {
  const p = D.cars[r.model], gap = r.z - t.z, cv = Math.abs(segAt(r.z + 200)[1]), top = (p.vmax >> 1) + 606 + r.aiN;
  let target = top - cv * (10 + p.scrub * 2);
  if (gap < -300 && !r.slip) target += 120;
  if (gap > 1200) target -= 300; else if (gap > 240) target -= (gap - 240) >> 2;
  if (gap < -16 && gap > -420 && !t.out) {
    const dx = r.x - t.x; if (Math.abs(dx) < 416) r.slip = 60;
    r.tx = t.x; if (gap > -70 || t.speed < 1000) r.tx += t.x > 0 ? -960 : 960;
    if (Math.abs(dx) < 512) { const lim = t.speed + (gap < -30 ? (-gap - 30) << 3 : 0); if (r.speed > lim) r.speed = lim; }
  }
  if (r.slip) { r.slip--; target += VSLIP - top; }
  if (r.speed < target) {
    if (r.odd ^= 1) { let a = p.acc[Math.min(23, r.speed >> 6)]; if (gap < -300) a += 40; else if (r.slip) a += p.slip; a = (a << 3) + r.sf; r.sf = a & 255; r.speed += a >> 8; }
  } else r.speed -= 2;
  const dodge = (o, far) => {
    const d = o.z - r.z; if (d < 1 || d > far) return;
    if (Math.abs(o.x - r.tx) < 640) r.tx = clamp(o.x > 0 ? o.x - 960 : o.x + 960, -1120, 1120);
  };
  for (const o of cars) if (o !== r && o !== t && !o.out) {
    dodge(o, 90);
    const d = o.z - r.z; if (d > 0 && d < 30 && Math.abs(o.x - r.x) < 460 && r.speed > o.speed) r.speed = Math.max(0, o.speed - 8);   // 敵どうしは押さない
  }
  for (const o of traffic) dodge(o, 320);
  const x0 = r.x; r.x += clamp(r.tx - r.x, -12, 12);
  r.psi += ((x0 - r.x) * 9 - r.psi) >> 3; r.brake = r.speed > target + 60; r.throttle = true;
  if (r.bump) r.bump--;
  r.z += r.speed / 256;
}

/** 1 レース分。cars: 走る人みんな (自分・敵・通信の相手) */
export class Race {
  constructor({ seed, seg, cars, me, solo, startZ }) {
    this.frame = 0; this.cars = cars; this.me = me; this.solo = solo; this.state = 'run'; this.events = [];
    this.z0 = startZ ?? D.segs[seg][0] + 60; this.traffic = new Traffic(seed, this.z0 % LAP); this.place = 0; this.n = cars.length;
    cars.forEach((c, i) => {
      if (solo && cars.length === 2) { c.z = this.z0 + (c === me ? 0 : 4); c.x = c === me ? -640 : 800; }
      else { c.z = this.z0 - (i >> 2) * 34; c.x = [-1008, 1008, -336, 336][i & 3]; }
      c.tx = c.x; c.pz = c.z; c.px = c.x; c.speed = solo ? 500 : 0; if (c.ctl === 'ai') c.aiN = cars.length > 2 ? ((i * 17) % 5 - 2) * 9 - 16 : 0;
    });
    this.traffic.at(0, this.me.z);
  }
  alive() { return this.cars.filter((c) => !c.out); }
  /** すぐ前の人との差 (前がいなければ、すぐ後ろの人との差をマイナスで) */
  gapOf(c) {
    let a = Infinity, b = Infinity;
    for (const o of this.cars) if (o !== c && !o.out) { const d = o.z - c.z; if (d >= 0) a = Math.min(a, d); else b = Math.min(b, -d); }
    return a < Infinity ? a : b < Infinity ? -b : 0;
  }
  rank(c) { return 1 + this.cars.filter((o) => o !== c && !o.out && o.z > c.z).length; }
  step(inp) {
    this.frame++;
    const { me, cars } = this, T = this.traffic.list; this.traffic.at(this.frame, me.z);
    for (const c of cars) { c.pz = c.z; c.px = c.x; }
    const near = T.filter((o) => Math.abs(o.z - me.z) < 450);
    const solid = me.out ? near : [...cars, ...near];
    drive(me, inp, solid);
    const human = cars.filter((c) => c.ctl !== 'ai' && !c.out); const goal = human.length ? human : [me];
    for (const c of cars) {
      if (c.ctl === 'ai') {
        if (c.out) { c.speed = Math.max(0, c.speed - 6); c.z += c.speed / 256; continue; }
        const t = goal.reduce((a, b) => Math.abs(b.z - c.z) < Math.abs(a.z - c.z) ? b : a); ai(c, t, cars, T);
      } else if (c.ctl === 'net') this.follow(c);
    }
    collide(me, solid);
    if (this.state === 'run') this.battle();
  }
  battle() {
    const order = this.alive().sort((a, b) => b.z - a.z), k = this.n > 2 ? .5 : 1;
    order.forEach((c, i) => {
      let loss = c.spLoss || 0; c.spLoss = 0;
      const gap = i ? order[i - 1].z - c.z : 0; c.pull = gap;
      if (gap > 24 && (this.solo || this.frame > 300)) loss += (6 + (gap >> 4)) * k;
      if (c.ctl === 'net') return;                                   // 相手の SP は相手が数える
      c.sp = Math.max(0, c.sp - loss);
      if (!c.sp) this.knock(c);
    });
    this.judge();
  }
  knock(c, at = this.frame) {
    if (c.out) return;
    c.place = this.alive().length; c.out = true; c.sp = 0; c.outAt = at; this.events.push({ type: 'out', car: c });
  }
  judge() {
    if (this.state !== 'run') return;
    const live = this.alive();
    if (this.me.out) { this.state = 'lost'; this.place = this.me.place; this.events.push({ type: 'lost' }); }
    else if (live.length <= 1) { this.state = 'won'; this.place = 1; this.me.place = 1; this.events.push({ type: 'won' }); }
  }
  /** 通信の相手: 最後に届いた状態から、今の位置を見積もってなめらかに寄せる */
  follow(c) {
    const s = c.net; if (!s) return;
    const age = this.frame - s.f, z = s.z + s.v / 256 * clamp(age, -30, 60), e = z - c.z;
    c.speed = age > 90 ? 0 : s.v; c.z += c.speed / 256;
    const e2 = z - c.z; c.z += Math.abs(e) > 240 ? e2 : e2 * .15; c.x += (s.x - c.x) * .3; c.psi += (s.psi - c.psi) * .3;
  }
}
