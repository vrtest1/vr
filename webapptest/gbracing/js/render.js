// 描画。縦 288 ドットの小さい画面に描いて、ドットのまま拡大する。GBC 版の画面 (地平線から下 80 行) の 2 倍の細かさ。
// 遠近: s = 51.2 / (カメラからの距離)。s = 1 が自分の車の所。x = 真ん中 + 横 * 2 * s、y = 地平線 + 160 * s
import D from './data.js';
import { segAt, mod, kmh, SPMAX, LAP } from './sim.js';
import { COLORS } from './net.js';
const FAR = 1720, STEP = 32, EDGE = 97, CEIL = 150, CURVE = .00052;
export const PAINTS = [null, [214, 32, 49], [226, 228, 236], [34, 54, 140], [222, 189, 123], [115, 123, 139], [58, 64, 82], [236, 176, 30], [20, 120, 96]];
const STOCK = [1, 2, 3, 4, 5, 6];
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), css = (c) => `rgb(${c.map((v) => Math.round(v)).join()})`;
const cv = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); const g = c.getContext('2d', { willReadFrequently: false }); g.imageSmoothingEnabled = false; return [c, g]; };
const load = (n) => new Promise((ok, ng) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ng(new Error(n)); i.src = `assets/${n}.png?v=2`; });
const IMG = {};
export async function loadArt() {
  const names = ['logo', 'titlecar', 'tower', 'signs', 'traffic', ...D.zones.map((_, i) => 'sky' + i), ...D.cars.map((c) => 'car_' + c.key)];
  await Promise.all(names.map(async (n) => { IMG[n] = await load(n); }));
}
// ---------------------------------------------------------------- 車の色塗り。[ふつう, ブレーキ] × 大きさ 3 段階
const sheets = new Map();
export function carSheet(model, paint) {
  const key = model * 16 + paint; if (sheets.has(key)) return sheets.get(key);
  const im = IMG['car_' + D.cars[model].key], b = PAINTS[paint || STOCK[model]], W = [255, 255, 255], K = [12, 8, 26];
  const tone = [mix(b, K, .66), mix(b, K, .36), b, mix(b, W, .3), mix(b, W, .74)], out = [];
  for (const tail of [[[104, 14, 22], [186, 28, 34], [255, 92, 72]], [[255, 48, 36], [255, 110, 80], [255, 220, 196]]]) {
    const [c, g] = cv(im.width, im.height); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, c.width, c.height), p = d.data;
    for (let i = 0; i < p.length; i += 4) if (p[i] === 255 && p[i + 1] < 5 && p[i + 2] >= 254) { const t = p[i + 2] === 255 ? tone[p[i + 1]] : tail[Math.min(2, p[i + 1])]; p[i] = t[0]; p[i + 1] = t[1]; p[i + 2] = t[2]; }
    g.putImageData(d, 0, 0); const m = [c];
    for (const k of [2, 4]) { const [h, q] = cv(im.width / k, im.height / k); q.imageSmoothingEnabled = true; q.drawImage(m[m.length - 1], 0, 0, h.width, h.height); m.push(h); }
    out.push(m);
  }
  sheets.set(key, out); return out;
}
/** 車を描く。yaw = 度 (+ = 左向き)。x, y = 地面の真ん中 */
export function drawCar(g, car, x, y, s, yaw, brake) {
  const m = carSheet(car.model, car.paint)[brake ? 1 : 0], k = s > .6 ? 0 : s > .27 ? 1 : 2, f = 1 << k, n = Math.min(8, Math.round(Math.abs(yaw) / 6)), fr = n && yaw < 0 ? 8 + n : n, w = 160 * s, h = 96 * s, base = D.cars[car.model].base * s;
  g.save(); g.translate(Math.round(x), Math.round(y - base));
  g.drawImage(m[k], fr * 160 / f, 0, 160 / f, 96 / f, Math.round(-w / 2), 0, Math.max(3, Math.round(w)), Math.max(2, Math.round(h))); g.restore();
}
// ---------------------------------------------------------------- 文字 (GBC と同じ 5x7)
const glyph = new Map();
export function text(g, str, x, y, k = 2, col = '#fff', align = 0) {
  str = String(str); x = Math.round(x - align * str.length * 6 * k); y = Math.round(y);
  for (const ch of str) {
    const f = D.font[ch];
    if (f) {
      const id = ch + k + col; let c = glyph.get(id);
      if (!c) { let q; [c, q] = cv(7 * k, 9 * k); for (const [o, s] of [[1, 'rgba(6,4,18,.85)'], [0, col]]) { q.fillStyle = s; f.forEach((r, j) => { for (let i = 0; i < 5; i++) if (r >> (4 - i) & 1) q.fillRect((i + o) * k, (j + o) * k, k, k); }); } glyph.set(id, c); if (glyph.size > 900) glyph.clear(); }
      g.drawImage(c, x, y);
    }
    x += 6 * k;
  }
}
const nameTag = new Map();
function tag(n, col) { const id = n + col; let c = nameTag.get(id); if (!c) { let g; [c, g] = cv(96, 16); g.font = 'bold 11px system-ui, sans-serif'; g.textAlign = 'center'; g.lineWidth = 3; g.strokeStyle = 'rgba(6,4,18,.9)'; g.strokeText(n, 48, 12); g.fillStyle = col; g.fillText(n, 48, 12); nameTag.set(id, c); } return c; }
// ---------------------------------------------------------------- 色 (場所 × 遠さ)
const pal = new Map();
function colors(zone, tun, lv) {
  const k = zone * 1000 + tun * 100 + lv; let p = pal.get(k); if (p) return p;
  const Z = D.zones[zone], R = D.road, t = lv / 15, fog = tun ? [[0, 0, 0], [52, 30, 16], [92, 96, 98], [18, 14, 14]][tun] : mix(Z.haze, Z.out, .4);
  let a = R.a, b = R.b, lane = R.lane, ca = R.curbA, cb = R.curbB, w1 = Z.w1, w2 = Z.w2, out = Z.out, out2 = Z.out.map((v) => v * 1.25), ce = Z.haze, ce2 = ce, lamp = [255, 240, 200];
  if (tun === 1) { a = [66, 42, 28]; b = [74, 48, 32]; lane = [255, 208, 120]; w1 = [184, 128, 78]; w2 = [158, 106, 62]; ca = cb = [120, 80, 48]; ce = [70, 44, 28]; ce2 = [82, 52, 32]; lamp = [255, 196, 96]; }
  if (tun === 2) { a = [58, 57, 66]; b = [66, 65, 74]; w1 = [190, 200, 198]; w2 = [160, 170, 170]; ca = cb = [120, 124, 128]; ce = [62, 62, 74]; ce2 = [72, 72, 84]; lamp = [250, 255, 255]; }
  if (tun === 3) { a = [34, 31, 38]; b = [40, 36, 44]; lane = [206, 186, 140]; w1 = [86, 66, 56]; w2 = [72, 55, 48]; ca = cb = [70, 58, 52]; ce = [36, 32, 34]; ce2 = [43, 38, 40]; lamp = [206, 170, 110]; }
  const F = (c, q = .8) => css(mix(c, fog, t * q));
  p = { a: F(a), b: F(b), a2: F(mix(a, [255, 214, 150], .1)), b2: F(mix(b, [255, 214, 150], .1)), lane: F(lane, .55), ca: F(ca), cb: F(cb), red: F([206, 44, 40], .6), wht: F([226, 222, 214], .6), w1: F(w1), w2: F(w2), w1l: F(mix(w1, [255, 220, 160], .22)), w2l: F(mix(w2, [255, 220, 160], .22)), rail: F(mix(w1, [20, 18, 26], .55)), out: F(out, .5), out2: F(out2, .5), ce: F(ce), ce2: F(ce2), lamp: F(lamp, .3), base: F(mix(w2, [10, 8, 16], .5)) };
  pal.set(k, p); return p;
}
// ---------------------------------------------------------------- 道の両側のビル
const hash = (n) => { n = Math.imul(n ^ n >>> 16, 0x45d9f3b); n = Math.imul(n ^ n >>> 16, 0x45d9f3b); return ((n ^ n >>> 16) >>> 0) / 4294967296; };
const bldTex = new Map();
function building(zone, v) {
  const k = zone * 8 + v; let c = bldTex.get(k); if (c) return c;
  const Z = D.zones[zone]; let g; [c, g] = cv(48, 128); const alt = v & 1; g.fillStyle = css(mix(alt ? Z.bld2 : Z.bld, [0, 0, 0], .18)); g.fillRect(0, 0, 48, 128); g.fillStyle = css(Z.haze); g.fillRect(0, 0, 48, 2); g.fillRect(0, 0, 1, 128); g.fillRect(47, 0, 1, 128);
  g.fillStyle = css(mix(alt ? Z.lit2 : Z.lit, [0, 0, 0], .12)); const sx = v & 2 ? 6 : 5, sy = v & 4 ? 8 : 6;
  for (let y = 5; y < 124; y += sy) { const fl = hash(y * 31 + k) < .7; for (let x = 4; x < 43; x += sx) if (fl && hash(x * 977 + y * 131 + k * 7) < .42) g.fillRect(x, y, sx - 3, sy - 4); }
  bldTex.set(k, c); return c;
}
const DENSE = [.85, .6, .55, .55, .7, .4, 0, .85], TALL = [1, .6, 1.5, .8, 1.2, .9, 0, 1.5];

export class View {
  constructor(canvas) { this.c = canvas; this.g = canvas.getContext('2d', { alpha: false }); this.sky = 0; this.fx = []; this.X = new Float32Array(FAR / 16 + 3); this.shake = 0; this.resize(); }
  resize() {
    const r = this.c.getBoundingClientRect(), a = Math.max(.4, (r.width || 16) / (r.height || 9)); let H = 288, W = Math.round(H * a); if (W < 304) { W = 304; H = Math.min(720, Math.round(W / a)); }
    W = Math.min(760, W) & ~1; if (this.W === W && this.H === H) return; this.W = this.c.width = W; this.H = this.c.height = H; this.hz = H - 160; this.g.imageSmoothingEnabled = false; this.skyCache = null;
    this.map = new Path2D(); D.map.forEach((p, i) => this.map[i ? 'lineTo' : 'moveTo'](p[0] * 80, p[1] * 80)); this.map.closePath();
  }
  curveX(z) { const k = Math.max(0, Math.min(FAR, z)) / 16, i = k | 0; return this.X[i] + (this.X[i + 1] - this.X[i]) * (k - i); }
  /** 1 コマ描く。cam = {z, x} (自分の車の位置)、cars = 描く車 (自分は me)、traffic */
  world({ z, x, cars = [], traffic = [], me = null, t = 0, dz = 0 }) {
    const { g, W, H, hz } = this, cx = W >> 1, zc = z - 51, X = this.X, here = segAt(zc), zone = here[3], Z = D.zones[zone], lat = x / 16;
    // カーブを奥へ積み上げる
    let a = 0, b = 0; for (let i = 0; i < X.length; i++) { X[i] = b; const c = i * 16 < 40 ? 0 : segAt(zc + i * 16)[1]; a += c * CURVE * 16; b += a * 16; }
    this.sky += here[1] * dz * .017; const at = (r) => 51.2 / r;
    const sx = (r, l) => cx + (this.curveX(r) + (l - lat)) * 2 * at(r);
    // 空
    if (!this.skyCache || this.skyZone !== zone) { const [c, q] = cv(W, hz + 2), gr = q.createLinearGradient(0, 0, 0, hz); gr.addColorStop(0, css(Z.sky.map((v) => v * .55))); gr.addColorStop(.6, css(Z.sky)); gr.addColorStop(1, css(mix(Z.sky, Z.haze, .9))); q.fillStyle = gr; q.fillRect(0, 0, W, hz + 2); for (let i = 0; i < 46; i++) { q.fillStyle = `rgba(210,220,255,${.12 + hash(i + 5) * .4})`; q.fillRect(hash(i * 3) * W | 0, hash(i * 7 + 1) * hz * .55 | 0, 1, 1); } this.skyCache = c; this.skyZone = zone; }
    g.drawImage(this.skyCache, 0, 0);
    const tw = D.tower[mod(zc) >> 6], sk = IMG['sky' + zone], off = ((Math.round(this.sky) % 512) + 512) % 512;
    if (tw[1] < 3000 && Math.abs(tw[0]) < 55) {                      // 東京タワー: 実際の方角と距離から
      const n = D.tower[(mod(zc) >> 6) + 1 & 1023], f = (mod(zc) & 63) / 64, dg = Math.abs(n[0] - tw[0]) < 60 ? tw[0] + (n[0] - tw[0]) * f : tw[0], h = Math.min(hz + 20, 333 / Math.max(300, tw[1]) * 290), w = h * IMG.tower.width / IMG.tower.height, tx = cx + Math.tan(dg * Math.PI / 180) * 290;
      const gl = g.createRadialGradient(tx, hz - h * .4, 2, tx, hz - h * .4, h * .7); gl.addColorStop(0, 'rgba(255,140,50,.28)'); gl.addColorStop(1, 'rgba(255,140,50,0)'); g.fillStyle = gl; g.fillRect(tx - h, 0, h * 2, hz); g.drawImage(IMG.tower, Math.round(tx - w / 2), Math.round(hz - h), Math.round(w), Math.round(h));
      this.towerSeen = true;
    }
    for (let q = -off; q < W; q += 512) g.drawImage(sk, q, hz - 94);
    g.fillStyle = css(mix(Z.haze, Z.out, .6)); g.fillRect(0, hz, W, 6);
    // 地面と天井 (行ごと)
    const camLamp = 512, lv = (r) => Math.min(15, r / FAR * 15 | 0);
    for (let d = 1; d <= 160; d++) {
      const r = 8192 / d; if (r > FAR) continue;
      const wz = zc + r, sg = segAt(wz), s = d / 160, p = colors(sg[3], sg[2], lv(r)), y = hz + d - 1, c0 = cx + (this.curveX(r) - lat) * 2 * s, band = (Math.floor(wz) >> 6) & 1, k = 2 * s;
      const fill = (l0, l1, col) => { const u = Math.round(c0 + l0 * k), v = Math.round(c0 + l1 * k); if (v > 0 && u < W && v > u) { g.fillStyle = col; g.fillRect(u, y, v - u, 1); } };
      const near = !sg[2] && Math.abs(mod(wz + 256) % camLamp - 256) < 90;
      g.fillStyle = band ? p.out : p.out2; g.fillRect(0, y, W, 1);
      const cv5 = Math.abs(sg[1]) >= 5 && !sg[2], st = (Math.floor(wz) >> 5) & 1;
      fill(-EDGE, EDGE, cv5 ? (st ? p.red : p.wht) : band ? p.ca : p.cb);
      fill(-88, 88, near ? (band ? p.a2 : p.b2) : band ? p.a : p.b);
      if ((Math.floor(wz) & 127) < 64) { const w = Math.max(1.6, .6 / k); fill(-29.3 - w, -29.3 + w, p.lane); fill(29.3 - w, 29.3 + w, p.lane); }
      fill(-85, -83, p.lane); fill(83, 85, p.lane);
      if (sg[2]) {
        const y2 = Math.round(hz - d * CEIL / 160); if (y2 >= 0) { const u = Math.round(c0 - EDGE * k), v = Math.round(c0 + EDGE * k), col = band ? p.ce : p.ce2; g.fillStyle = col; g.fillRect(u, y2 - 1, v - u, 2); if ((Math.floor(wz) & 63) < (sg[2] === 3 ? 12 : 36)) { g.fillStyle = p.lamp; for (const l of [-34, 34]) g.fillRect(Math.round(c0 + (l - 2.5) * k), y2 - 1, Math.max(1, Math.round(5 * k)), 2); } }
      }
    }
    // 奥から手前へ: ビル、壁、街灯、標識、車
    const obj = [], front = []; for (const c of cars) if (c !== me) obj.push(c); for (const c of traffic) obj.push(c);
    const bins = new Map(); for (const o of obj) { const r = (o.rz ?? o.z) - zc; if (r > 26 && r < 47) front.push(o); else if (r >= 47 && r < FAR) { const k = Math.floor((o.rz ?? o.z) / STEP); if (!bins.has(k)) bins.set(k, []); bins.get(k).push(o); } }
    const k0 = Math.floor((zc + 22) / STEP);
    for (let k = Math.floor((zc + FAR) / STEP) - 1; k >= k0; k--) {
      const w1 = Math.max(k * STEP, zc + 20), w2 = (k + 1) * STEP, r1 = w1 - zc, r2 = w2 - zc, wz = mod(k * STEP), sg = segAt(wz), tun = sg[2], p = colors(sg[3], tun, lv(r1)), s1 = at(r1), s2 = at(r2);
      const prev = segAt(wz - STEP);
      if (!tun && !(k & 1)) for (const sd of [-1, 1]) {               // ビル
        const q = Math.floor(wz / STEP) * 2 + (sd > 0 ? 1 : 0), h0 = hash(q * 5 + 3); if (hash(q) > DENSE[sg[3]] * .42) continue;
        if (segAt(wz + 300)[2] || segAt(wz - 60)[2]) continue;
        const l = sd * (210 + h0 * 260), wd = (90 + hash(q + 9) * 90) * 2 * s1, ht = (150 + hash(q + 77) * 420) * TALL[sg[3]] * s1, xx = sx(r1, l) + (sd < 0 ? -wd : 0), y0 = hz + 160 * s1 * .5; if (xx > W || xx + wd < 0) continue;
        g.drawImage(building(sg[3], Math.floor(h0 * 8)), 0, 0, 48, 128, Math.round(xx), Math.round(y0 - ht), Math.round(wd), Math.round(ht));
      }
      const top = (s) => tun ? hz - CEIL * s : hz + 72.7 * s, lit = !tun && Math.abs(mod(wz + 256) % camLamp - 256) < 70, pan = (k >> 1) & 1, col = pan ? (lit ? p.w1l : p.w1) : (lit ? p.w2l : p.w2);
      for (const l of [-EDGE, EDGE]) {                                // 壁 (縦の列ごと)
        const x1 = sx(r1, l), x2 = sx(r2, l), a0 = Math.max(0, Math.floor(Math.min(x1, x2))), a1 = Math.min(W - 1, Math.ceil(Math.max(x1, x2))); const dx = x1 - x2;
        for (let q = a0; q <= a1; q++) {
          const u = Math.abs(dx) < .01 ? 1 : Math.min(1, Math.max(0, (q - x2) / dx)), s = s2 + (s1 - s2) * u, y1 = Math.round(hz + 160 * s), y0 = Math.round(top(s)); g.fillStyle = col; g.fillRect(q, y0, 1, y1 - y0);
          const e = Math.max(1, Math.round(6 * s));
          if (!tun) { g.fillStyle = p.rail; g.fillRect(q, y0, 1, Math.max(1, Math.round(3 * s))); } else if (tun < 3) { g.fillStyle = p.lamp; g.fillRect(q, Math.round(hz - 20 * s), 1, Math.max(1, Math.round(2 * s))); }
          g.fillStyle = p.base; g.fillRect(q, y1 - e, 1, e);
        }
      }
      if (tun && !prev[2]) {                                          // トンネルの入口
        const f = colors(prev[3], 0, lv(r1)), xl = Math.round(sx(r1, -EDGE)), xr = Math.round(sx(r1, EDGE)), yt = Math.round(hz - CEIL * s1), y2 = Math.round(hz - CEIL * 1.45 * s1), yb = Math.round(hz + 160 * s1), xo = Math.round(sx(r1, -330)), xp = Math.round(sx(r1, 330));
        g.fillStyle = tun === 3 ? p.w1 : f.w2; g.fillRect(xo, y2, xp - xo, yt - y2); g.fillRect(xo, yt, xl - xo, yb - yt); g.fillRect(xr, yt, xp - xr, yb - yt); g.fillStyle = f.rail; g.fillRect(xo, y2, xp - xo, Math.max(1, Math.round(5 * s1))); g.fillStyle = tun === 3 ? p.base : '#ffb83d'; g.fillRect(xl, yt - Math.max(1, Math.round(3 * s1)), xr - xl, Math.max(1, Math.round(3 * s1)));
      }
      if (!tun && wz % camLamp === 0) for (const sd of [-1, 1]) this.lamp(sx(r1, sd * 106), hz + 160 * s1 * .55, s1, -sd);
      const sn = D.signs.indexOf(wz);
      if (sn >= 0) { const w = 100 * s1 * 1.5, h = w * .625, xx = sx(r1, -106), y0 = hz + 160 * s1 * .5, yt = hz - 78 * s1; g.fillStyle = '#5b6070'; g.fillRect(Math.round(xx - 3 * s1), Math.round(yt - h), Math.max(1, Math.round(6 * s1)), Math.round(y0 - yt + h)); g.imageSmoothingEnabled = s1 < .55; g.drawImage(IMG.signs, sn * 96, 0, 96, 60, Math.round(xx - w * .25), Math.round(yt - h), Math.round(w), Math.round(h)); g.imageSmoothingEnabled = false; }
      const list = bins.get(k); if (list) for (const o of list.sort((q, w) => (w.rz ?? w.z) - (q.rz ?? q.z))) this.thing(o, zc, sx, me);
    }
    this.particles();
    if (me) this.player(me, t);
    for (const o of front.sort((q, w) => (w.rz ?? w.z) - (q.rz ?? q.z))) this.thing(o, zc, sx, me);      // 自分より手前
  }
  lamp(x, y, s, dir) {
    const { g } = this; if (x < -60 || x > this.W + 60) return; const h = 150 * s, w = Math.max(1, Math.round(5 * s)), arm = 40 * s * dir; g.fillStyle = s > .25 ? '#565b6c' : '#3a3d4b'; g.fillRect(Math.round(x), Math.round(y - h), w, Math.round(h)); g.fillRect(Math.round(Math.min(x, x + arm)), Math.round(y - h), Math.round(Math.abs(arm)) + 1, Math.max(1, Math.round(3 * s)));
    const lx = x + arm, ly = y - h + 2 * s, q = Math.max(3, 34 * s); g.fillStyle = '#ffd68a'; g.fillRect(Math.round(lx - 9 * s), Math.round(ly), Math.max(1, Math.round(18 * s)), Math.max(1, Math.round(5 * s)));
    if (q > 4) { const gr = g.createRadialGradient(lx, ly, 0, lx, ly, q); gr.addColorStop(0, 'rgba(255,196,110,.42)'); gr.addColorStop(1, 'rgba(255,196,110,0)'); g.fillStyle = gr; g.fillRect(lx - q, ly - q, q * 2, q * 2); }
  }
  shadow(x, y, w) { const { g } = this; g.fillStyle = 'rgba(4,3,12,.5)'; g.fillRect(Math.round(x - w * .5), Math.round(y - w * .035), Math.round(w), Math.max(1, Math.round(w * .06))); g.fillRect(Math.round(x - w * .44), Math.round(y + w * .025), Math.round(w * .88), Math.max(1, Math.round(w * .025))); }
  thing(o, zc, sx, me) {
    const { g, hz } = this, r = (o.rz ?? o.z) - zc, s = 51.2 / r, l = (o.rx ?? o.x) / 16, x = sx(r, l), y = hz + 160 * s; if (x < -120 * s || x > this.W + 120 * s || s > 2.4) return;
    this.shadow(x, y, 80 * s);
    if (o.traffic) {
      let k = 0; while (k < D.trafficScale.length - 1 && D.trafficScale[k + 1] >= s * 2) k++; const q = s * 2 / D.trafficScale[k], w = 88 * q, h = 100 * q; g.drawImage(IMG.traffic, k * 88, (o.kind * 3 + o.tint) * 100, 88, 100, Math.round(x - w / 2), Math.round(y - h * .98), Math.max(3, Math.round(w)), Math.max(3, Math.round(h))); return;
    }
    const dx = (l - (me ? (me.rx ?? me.x) / 16 : 0)), view = Math.atan2(dx / 16, r / 5) * 57.3 * .55 - (this.curveX(r + 24) - this.curveX(r)) / 24 * 9;
    if (o.out) g.globalAlpha = .35; drawCar(g, o, x, y, s, o.psi / 16 + view, o.brake); g.globalAlpha = 1;
    if (o.brake && !o.out) this.glow(x, y - 34 * s, 46 * s, .3);
    if (o.name && s > .05) { const c = tag(o.name, o.color || '#fff'); g.drawImage(c, Math.round(x - 48), Math.round(y - 92 * s - 17)); }
  }
  glow(x, y, r, a) { const { g } = this; if (r < 3) return; const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, `rgba(255,50,30,${a})`); q.addColorStop(1, 'rgba(255,50,30,0)'); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2); }
  player(c, t) {
    const { g, W, H } = this, x = W >> 1, v = c.speed, sh = this.shake > 0 ? (this.shake-- & 2 ? 2 : -2) : 0, y = H - 5 + sh + (v > 700 && (t * 30 | 0) % 5 === 0 ? 1 : 0), yaw = c.psi / 16;
    g.fillStyle = 'rgba(255,240,200,.05)'; for (let i = 0; i < 5; i++) { g.beginPath(); const m = Math.tan(-yaw * .0174) * 60; g.moveTo(x - 30, H - 50); g.lineTo(x + 30, H - 50); g.lineTo(x + m + 44 - i * 6, H - 108 - i * 6); g.lineTo(x + m - 44 + i * 6, H - 108 - i * 6); g.fill(); }
    if (c.drift && v > 420) for (const q of [-1, 1]) if (Math.random() < .8) this.fx.push({ x: x + q * 30 + Math.random() * 8, y: H - 8, vx: (Math.random() - .5) * 1.6 + yaw * .05, vy: -.5 - Math.random(), r: 4 + Math.random() * 4, a: .34, c: '200,200,215' });
    if (c.wall) for (let i = 0; i < 4; i++) this.fx.push({ x: x + (c.x > 0 ? 42 : -42), y: H - 28 + Math.random() * 14, vx: (c.x > 0 ? -1 : 1) * Math.random() * 3, vy: -Math.random() * 2, r: 1, a: 1, c: '255,210,110', g: .15 });
    if (c.out) g.globalAlpha = .55; this.shadow(x, y, 86); drawCar(g, c, x, y, 1, yaw, c.brake); g.globalAlpha = 1; if (c.brake) this.glow(x, y - 36, 54, .34);
  }
  hitFx() { this.shake = 12; for (let i = 0; i < 18; i++) this.fx.push({ x: (this.W >> 1) + (Math.random() - .5) * 60, y: this.H - 60, vx: (Math.random() - .5) * 5, vy: -Math.random() * 3, r: 1, a: 1, c: '255,220,130', g: .2 }); }
  particles() { const { g } = this; this.fx = this.fx.filter((p) => { p.x += p.vx; p.y += p.vy; p.vy += p.g || 0; if (p.r > 1) p.r += .5; p.a -= p.r > 1 ? .014 : .04; if (p.a <= 0) return false; g.fillStyle = `rgba(${p.c},${p.a})`; const r = Math.round(p.r); g.fillRect(Math.round(p.x - r), Math.round(p.y - r), r * 2, r * 2); return true; }).slice(-120); }
  // ---------------------------------------------------------------- 計器
  bar(x, y, w, v, col, low) { const { g } = this; g.fillStyle = 'rgba(6,4,18,.7)'; g.fillRect(x, y, w, 12); g.strokeStyle = '#aeb6cc'; g.lineWidth = 1; g.strokeRect(x + .5, y + .5, w - 1, 11); g.fillStyle = low ? '#ff5a4a' : col; g.fillRect(x + 2, y + 2, Math.round((w - 4) * v), 8); g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(x + 2, y + 2, Math.round((w - 4) * v), 2); }
  hud(race, { showMap, t }) {
    const { g, W } = this, me = race.me, two = race.n === 2, bw = Math.min(130, W * .25 | 0), blink = (t * 6 | 0) & 1; const low = (c) => c.sp < SPMAX * .25 && blink;
    if (race.state !== 'free') {
      text(g, 'YOU', 8, 7); this.bar(48, 8, bw, me.sp / SPMAX, '#38c8f8', low(me));
      if (two) { const o = race.cars.find((c) => c !== me); text(g, 'RIV', 8, 25); this.bar(48, 26, bw, o.sp / SPMAX, '#f8503c', low(o)); }
      else race.cars.filter((c) => c !== me).sort((a, b) => b.z - a.z).forEach((c, i) => { const y = 26 + i * 11; g.globalAlpha = c.out ? .35 : 1; g.fillStyle = 'rgba(6,4,18,.6)'; g.fillRect(8, y, 110, 9); g.fillStyle = c.color || '#f8503c'; g.fillRect(9, y + 1, Math.round(50 * c.sp / SPMAX), 7); text(g, c.out ? 'OUT' : (c.z > me.z ? '+' : '-') + String(Math.min(999, Math.abs(c.z - me.z) >> 3)), 64, y + 1, 1, c.color || '#fff'); g.globalAlpha = 1; });
      const gap = race.gapOf(me), m = Math.min(999, Math.abs(gap) >> 3); if (race.state === 'run' && race.n > 1) { text(g, (gap < 0 ? '-' : '+') + String(m).padStart(3, '0') + 'm', W - 8, 27, 2, gap > 24 ? '#ff8a7a' : '#9fe8b0', 1); if (!two) text(g, 'P' + race.rank(me) + '/' + race.n, W - 8, 45, 2, '#ffd27a', 1); }
    } else text(g, 'FREE RUN', 8, 7);
    text(g, String(kmh(me.speed)).padStart(3, ' ') + 'km/h', W - 8, 6, 2, '#fff', 1);
    if (me.slip && me.speed > 600) text(g, 'SLIPSTREAM', W / 2, this.hz + 4, 1, blink ? '#8ff' : '#fff', .5);
    if (showMap) { const mx = W - 100, my = 62; g.save(); g.translate(mx + 46, my + 46); g.lineJoin = 'round'; for (const [w, col] of [[4, 'rgba(6,4,18,.75)'], [1.6, '#cfd6ea']]) { g.strokeStyle = col; g.lineWidth = w; g.stroke(this.map); } g.fillStyle = '#ff9a3d'; g.fillRect(Math.round(D.mapTower[0] * 80) - 1, Math.round(D.mapTower[1] * 80) - 3, 3, 5); g.restore(); for (const c of [...race.cars.filter((c) => c !== me && !c.out), me]) { const p = D.map[mod(c.z) >> 8]; g.fillStyle = '#0a0814'; g.fillRect(Math.round(mx + 46 + p[0] * 80) - 3, Math.round(my + 46 + p[1] * 80) - 3, 6, 6); g.fillStyle = c === me ? '#38c8f8' : c.color || '#f8503c'; g.fillRect(Math.round(mx + 46 + p[0] * 80) - 2, Math.round(my + 46 + p[1] * 80) - 2, 4, 4); } }
  }
  big(s, sub, col = '#ffd27a') { const { g, W, hz } = this, k = Math.min(5, Math.floor(W / (s.length * 6 + 4))); text(g, s, W / 2, hz - 60, k, col, .5); if (sub) text(g, sub, W / 2, hz - 60 + k * 9 + 4, 1, '#fff', .5); }
  title() { const { g, W, H, hz } = this, L = IMG.logo, c = IMG.titlecar; g.drawImage(c, (W - c.width) >> 1, H - c.height - 12); g.drawImage(L, (W - L.width) >> 1, H > W ? Math.round(H * .13) : Math.max(6, hz - 112)); }
  /** 車選びの台。canvas に車だけを描く */
  static turn(canvas, model, paint, t) { const g = canvas.getContext('2d'); g.imageSmoothingEnabled = false; g.clearRect(0, 0, canvas.width, canvas.height); const y = canvas.height - 8; g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(canvas.width / 2 - 46, y - 3, 92, 6); drawCar(g, { model, paint }, canvas.width / 2, y, 1, Math.sin(t * .9) * 46, false); }
}
