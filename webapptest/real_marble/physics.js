// Marble physics, ported from the Quest version. Stage metres: x right, y up, z away from the player.
// Inside, lengths are 10 times larger and gravity is 65, exactly like the Unity simulation.
const S = 10, R = 0.02 * S, MU = 0.6, BOUNCE = 0.35, BOUNCE_MIN = 2;
const TORQUE = 12, MAX_PUSH = 9, HILL = 0.6, STEER = 3;
export const RADIUS = 0.02, STEP = 1 / 240;

const add = (a, b, k = 1) => { a[0] += b[0] * k; a[1] += b[1] * k; a[2] += b[2] * k; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/** Triangles of a solid column whose top follows height(x, z). Same layout as SurfaceMesh in Unity. */
export function surfaceMesh(xs, zs, height, smooth = false, depth = 0) {
  const v = [], t = [], nx = xs.length, nz = zs.length;
  const P = (i, j) => [xs[i], height(xs[i], zs[j]), zs[j]];
  if (smooth) for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) v.push(P(i, j));
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    if (!smooth) { a = v.length; b = a + 1; c = a + 2; d = a + 3; v.push(P(i, j), P(i + 1, j), P(i, j + 1), P(i + 1, j + 1)); }
    t.push(a, c, b, b, c, d);
  }
  const down = p => [p[0], p[1] - depth, p[2]];   // floating paths can be seen from below
  if (depth) for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { const k = v.length; v.push(down(P(i, j)), down(P(i + 1, j)), down(P(i, j + 1)), down(P(i + 1, j + 1))); t.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  const side = (p, q) => { const k = v.length; v.push(p, q, [p[0], depth ? p[1] - depth : 0, p[2]], [q[0], depth ? q[1] - depth : 0, q[2]]); t.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); };
  for (let i = 0; i < nx - 1; i++) { side(P(i, 0), P(i + 1, 0)); side(P(i + 1, nz - 1), P(i, nz - 1)); }
  for (let j = 0; j < nz - 1; j++) { side(P(nx - 1, j), P(nx - 1, j + 1)); side(P(0, j + 1), P(0, j)); }
  return { v, t };
}

// Closest point of a triangle to p (Ericson, Real-Time Collision Detection).
function closestOnTriangle(p, a, b, c) {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const on = (o, e, k) => [o[0] + e[0] * k, o[1] + e[1] * k, o[2] + e[2] * k];
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return on(a, ab, d1 / (d1 - d3));
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return on(a, ac, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return on(b, sub(c, b), (d4 - d3) / (d4 - d3 + d5 - d6));
  const k = 1 / (va + vb + vc), q = on(a, ab, vb * k);
  return [q[0] + ac[0] * vc * k, q[1] + ac[1] * vc * k, q[2] + ac[2] * vc * k];
}

const RAD = Math.PI / 180, inArea = (p, [x, z, w, d]) => p[0] >= x && p[0] <= x + w && p[2] >= z && p[2] <= z + d;

class Ball {
  constructor(mass, drag, spinDrag) { Object.assign(this, { mass, drag, spinDrag }); this.reset([0, 1, 0]); }
  /** position in metres */
  reset(at) { this.p = at.map(x => x * S); this.v = [0, 0, 0]; this.w = [0, 0, 0]; this.q = [0, 0, 0, 1]; this.normal = [0, 1, 0]; this.ground = 0; this.on = null; this.touching = new Map(); }
  get position() { return this.p.map(x => x / S); }
  get grounded() { return this.ground > 0; }
}

export class World {
  constructor() {
    this.ball = new Ball(1, 0.03, 0.25); this.time = 0; this.tick = 0; this.stun = 0; this.truce = 0; this.held = false; this.hidden = false;
    this.onHit = this.onBump = this.onRivalFell = this.onCrushed = () => {}; this.squeeze = this.deep = 0; this.pace = 0.36; this.clear();
  }
  clear() { this.tris = []; this.boxes = []; this.tiles = []; this.winds = []; this.posts = []; this.rivals = []; this.gravity = 65; this.grip = 1; this.ride = null; }
  load(course) {
    this.clear(); this.gravity = course.info.gravity ?? 65; this.grip = course.expert ? 0.65 : 1;
    for (const f of course.floors) this.addMesh(f.mesh);
    for (const b of course.boxes) b.body = this.addBox(b.at, b.size, b);
    for (const t of course.tiles) this.tiles.push(t.body = Object.assign(this.addBox(t.at, t.size), { period: t.period, phase: t.phase, share: t.share, solid: false, part: 0 }));
    this.winds = course.winds;
    this.posts = course.bumpers.map(b => b.body = { x: b.foot[0] * S, z: b.foot[2] * S, lo: (b.foot[1] + .0225 - .024) * S, hi: (b.foot[1] + .0225 + .024) * S, r: .021 * S, post: true, squash: 0 });
    this.rivals = course.rivals.map(r => { const b = new Ball(0.8, 0.3, 0.8); b.home = [r.home[0], r.home[1] + RADIUS, r.home[2]]; b.area = r.area; b.down = 0; b.reset(b.home); return r.body = b; });
    this.put(course.checkpoints[0], 0);
  }
  addMesh(mesh) {
    const id = {};
    for (let i = 0; i < mesh.t.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map(k => mesh.v[mesh.t[i + k]].map(x => x * S));
      this.tris.push({ a, b, c, id, lo: [0, 1, 2].map(k => Math.min(a[k], b[k], c[k]) - R), hi: [0, 1, 2].map(k => Math.max(a[k], b[k], c[k]) + R) });
    }
  }
  /** centre and full size in metres; swing: {by, period, phase}; spin: degrees per second */
  addBox(centre, size, { base = false, swing = null, spin = 0, carries = false } = {}) {
    const b = { c: centre.map(x => x * S), h: size.map(x => x * S / 2), base, swing, spin, carries, angle: 0, home: centre.map(x => x * S), vel: [0, 0, 0], solid: true };
    this.boxes.push(b); return b;
  }
  put(at, drop = 0.015) {
    const p = [at[0], at[1] + RADIUS, at[2]];
    // Black marbles leave the place where the player is about to appear.
    this.truce = 1;
    for (const e of this.rivals) if (e.down <= 0 && Math.hypot(...sub(e.position, p)) <= 0.13) { e.down = 1.5; e.v = [0, 0, 0]; e.w = [0, 0, 0]; }
    this.ball.reset([p[0], p[1] + drop, p[2]]); this.held = this.hidden = false; this.stun = this.squeeze = this.deep = 0; this.ride = null;
  }
  hold(hidden) { this.held = true; this.hidden = hidden; this.ball.v = [0, 0, 0]; this.ball.w = [0, 0, 0]; }
  get p() { return this.ball.p; } get q() { return this.ball.q; }
  get position() { return this.ball.position; }
  get velocity() { return this.ball.v.map(x => x / S); }
  get speed() { return Math.hypot(...this.ball.v) / S; }
  get grounded() { return this.ball.grounded; }

  /** Pushes towards the asked velocity [x, z] in m/s; never brakes a faster marble. */
  drive(ask, dt) {
    const speed = Math.hypot(ask[0], ask[1]) * S, o = this.ball;
    if (this.held || this.stun > 0 || speed < 0.15) return;
    const n = o.grounded ? o.normal : [0, 1, 0];
    let d = [ask[0], 0, ask[1]]; add(d, n, -dot(d, n)); const l = Math.hypot(...d); d = d.map(x => x / l);
    const v = this.ride ? sub(o.v, this.ride.vel) : [...o.v]; add(v, n, -dot(v, n));
    const along = dot(v, d), push = d.map(x => x * clamp((speed - along) * TORQUE * this.grip, 0, MAX_PUSH * S));
    add(v, d, -along); add(push, v, -STEER * this.grip * this.grip);
    const pull = this.gravity * d[1];
    if (pull > 0) add(push, d, pull * HILL * clamp(speed / 2, 0, 1));
    add(o.w, cross(n, push), dt / R);
    if (o.grounded) add(o.v, push, dt);
  }

  step(dt = STEP) {
    this.time += dt; this.tick++; this.stun -= dt; this.truce -= dt;
    for (const b of this.boxes) {
      if (b.swing) {
        const a = (this.time / b.swing.period + b.swing.phase) * 2 * Math.PI;
        for (let k = 0; k < 3; k++) { b.c[k] = b.home[k] + b.swing.by[k] * S * Math.sin(a); b.vel[k] = b.swing.by[k] * S * Math.cos(a) * 2 * Math.PI / b.swing.period; }
      }
      if (b.spin) b.angle = this.time * b.spin % 360 * RAD;
    }
    for (const t of this.tiles) { const x = this.time / t.period - t.phase; t.part = x - Math.floor(x); t.solid = t.part < t.share; }
    const me = this.ball;
    // A platform takes the marble along; without this it would roll out from under it.
    const under = !this.held && me.grounded && me.on?.carries ? me.on : null;
    if (under) { add(me.v, under.vel); if (this.ride === under) add(me.v, this.rideVelocity, -1); this.rideVelocity = [...under.vel]; }
    this.ride = under;
    if (!this.held && me.grounded) for (const w of this.winds) if (inArea(me.position, w.area)) add(me.v, w.push, S * dt);
    for (const e of this.rivals) this.think(e, dt);
    if (!this.held) { this.move(me, dt); this.pinch(dt); }
    for (const e of this.rivals) if (e.down <= 0) this.move(e, dt);
    this.marbles();
  }

  // Contacts that cannot all be solved: something moving presses the marble into a floor. A light squeeze may
  // still pop out; the glass gives way when it is half buried, or cannot get free for 0.3 s.
  pinch(dt) {
    const c = this.deepest(this.ball.p), d = c && !c.id.period ? c.depth / R : 0;
    this.squeeze = d > 0.2 ? this.squeeze + dt : 0; this.deep = d > 0.5 ? this.deep + dt : 0;
    if (this.squeeze > 0.3 || this.deep > 0.02) { this.squeeze = this.deep = 0; this.onCrushed(); }
  }

  move(o, dt) {
    if (o.ground > 0) o.ground--;
    o.v[1] -= this.gravity * dt;
    for (let k = 0; k < 3; k++) { o.v[k] *= 1 - o.drag * dt; o.w[k] *= 1 - o.spinDrag * dt; }
    add(o.p, o.v, dt);
    // Deepest contact first: next to a seam the neighbouring edge is then no longer in the way.
    for (let i = 0; i < 6; i++) { const c = this.deepest(o.p); if (!c) break; this.resolve(o, c); }
    const h = dt / 2, [x, y, z, s] = o.q, [a, b, c] = o.w;
    const q = [x + h * (a * s + b * z - c * y), y + h * (b * s + c * x - a * z), z + h * (c * s + a * y - b * x), s - h * (a * x + b * y + c * z)];
    const l = Math.hypot(...q); o.q = q.map(k => k / l);
  }

  deepest(p) {
    let best = null, depth = 1e-5;
    const look = (q, id, vel, r = R) => {
      const d = sub(p, q), l = Math.hypot(...d);
      if (l < 1e-6 || r - l <= depth) return;
      depth = r - l; best = { n: d.map(k => k / l), depth, id, vel };
    };
    for (const t of this.tris) {
      if (p[0] < t.lo[0] || p[0] > t.hi[0] || p[1] < t.lo[1] || p[1] > t.hi[1] || p[2] < t.lo[2] || p[2] > t.hi[2]) continue;
      look(closestOnTriangle(p, t.a, t.b, t.c), t.id, null);
    }
    for (const b of this.boxes) {
      if (!b.solid) continue;
      if (!b.spin) { look([0, 1, 2].map(k => clamp(p[k], b.c[k] - b.h[k], b.c[k] + b.h[k])), b, b.swing ? b.vel : null); continue; }
      const c = Math.cos(b.angle), s = Math.sin(b.angle), d = sub(p, b.c);
      const x = clamp(d[0] * c - d[2] * s, -b.h[0], b.h[0]), y = clamp(d[1], -b.h[1], b.h[1]), z = clamp(d[0] * s + d[2] * c, -b.h[2], b.h[2]);
      const rx = x * c + z * s, rz = -x * s + z * c, w = b.spin * RAD;
      look([b.c[0] + rx, b.c[1] + y, b.c[2] + rz], b, [w * rz, 0, -w * rx]);
    }
    for (const o of this.posts) look([o.x, clamp(p[1], o.lo, o.hi), o.z], o, null, R + o.r);
    return best;
  }

  resolve(o, { n, depth, id, vel }) {
    add(o.p, n, depth);
    const rel = vel ? sub(o.v, vel) : [...o.v], vn = dot(rel, n);
    const last = o.touching.get(id), fresh = last === undefined || this.tick - last > 4; o.touching.set(id, this.tick);
    const rolling = o.ground > 0 && n[1] > 0.35;   // reaching the foot of a ramp is no landing: it must not hop
    if (n[1] > 0.35) { o.normal = n; o.ground = 5; o.on = id; }
    if (vn >= 0) return;
    const mine = o === this.ball;
    if (mine && fresh && id.post) {
      const side = [n[0], 0, n[2]], l = Math.hypot(...side) || 1; for (let k = 0; k < 3; k++) side[k] /= l;
      add(o.v, side, -dot(o.v, side)); o.v = o.v.map(x => x * 0.6); add(o.v, side, 0.55 * S); id.squash = 1; this.onBump(); this.onHit(-vn / S, side, false); return;
    }
    if (mine && fresh) this.onHit(-vn / S, n, !!id.base);
    const jn = -vn * (-vn > BOUNCE_MIN && !rolling ? 1 + BOUNCE : 1);
    add(o.v, n, jn);
    // Friction acts on the slip of the contact point; a solid ball takes 2/7 of it.
    const slip = vel ? sub(o.v, vel) : [...o.v]; add(slip, cross(o.w, n), -R); add(slip, n, -dot(slip, n));
    const l = Math.hypot(...slip); if (l < 1e-9) return;
    const j = Math.min(l * 2 / 7, MU * jn) / l;
    add(o.v, slip, -j); add(o.w, cross(n, slip), j * 2.5 / R);
  }

  marbles() {
    const all = [...(this.hidden ? [] : [this.ball]), ...this.rivals.filter(e => e.down <= 0)];
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j], d = sub(a.p, b.p), l = Math.hypot(...d); if (l >= 2 * R || l < 1e-6) continue;
      const n = d.map(x => x / l), ia = a === this.ball && this.held ? 0 : 1 / a.mass, ib = 1 / b.mass, gap = 2 * R - l, vn = dot(sub(a.v, b.v), n);
      add(a.p, n, gap * ia / (ia + ib)); add(b.p, n, -gap * ib / (ia + ib));
      if (vn >= 0) continue;
      const last = a.touching.get(b); a.touching.set(b, this.tick);
      if (a === this.ball && !this.held && (last === undefined || this.tick - last > 4)) this.onHit(-vn / S, n, false);
      const k = -vn * (-vn > BOUNCE_MIN ? 1 + BOUNCE : 1) / (ia + ib); add(a.v, n, k * ia); add(b.v, n, -k * ib);
    }
  }

  /** Black marble: guards its area and chases the player inside it. */
  think(e, dt) {
    const p = e.position, me = this.position;
    if (e.down > 0) {
      if ((e.down -= dt) > 0) return;
      if (Math.hypot(...sub(me, e.home)) < 0.11) { e.down = 0.1; return; }   // never on top of the player
      e.reset(e.home); return;
    }
    if (p[1] < e.home[1] - 0.05) { e.down = 5; e.v = [0, 0, 0]; e.w = [0, 0, 0]; this.onRivalFell(); return; }
    if (!e.grounded) return;
    const chase = !this.held && this.truce <= 0 && Math.abs(me[1] - p[1]) < 0.05 && Math.hypot(...sub(me, p)) < 0.3, t = chase ? me : e.home, [x, z, w, d] = e.area;
    let want = [(clamp(t[0], x, x + w) - p[0]) * 4, 0, (clamp(t[2], z, z + d) - p[2]) * 4];
    const cap = (a, m) => { const l = Math.hypot(...a); return l > m ? a.map(k => k * m / l) : a; };
    want = cap(want, chase ? this.pace : 0.12);
    const push = cap([(want[0] * S - e.v[0]) * 6, 0, (want[2] * S - e.v[2]) * 6], 24);
    add(e.v, push, dt); add(e.w, cross([0, 1, 0], push), dt / R);
  }
}
