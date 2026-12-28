// Building blocks for the courses, the counterpart of StageKit.cs. A Course is plain data; World and the picture read it.
import { surfaceMesh } from './physics.js';
export const Rail = [.95, .52, .32], Danger = [.85, .16, .28], Goal = [1.5, 1.2, .55];
export const Phase = (t, period) => ((t / period) % 1 + 1) % 1;
export const way = (x, z, speed) => ({ x, z, speed, mover: -1, go: null, on(i) { this.mover = i; return this; }, when(f) { this.go = f; return this; } });
const profile = (p, s) => {
  for (let i = 1; i < p.length; i++) if (s <= p[i][0]) return p[i - 1][1] + (p[i][1] - p[i - 1][1]) * (s - p[i - 1][0]) / (p[i][0] - p[i - 1][0]);
  return p[p.length - 1][1];
};

export class Course {
  constructor(info, expert) {
    Object.assign(this, { info, expert, floors: [], boxes: [], tiles: [], winds: [], rivals: [], bumpers: [], checkpoints: [], flags: [], movers: [] });
    info.build(this);
    if (expert) { info.expert(this); this.checkpoints = this.checkpoints.map(p => this.m(p)); }
  }
  // EXPERT: mirrored left to right and recoloured.
  m(p) { return this.expert ? [-p[0], p[1], p[2]] : p; }
  area(r) { return this.expert ? [-r[0] - r[2], r[1], r[2], r[3]] : r; }
  look(c) { return !this.expert || c === Danger || c === Goal ? c : [c[2] * .72, c[0] * .62, c[1] * .85]; }
  surface(xs, zs, height, color, smooth = false, depth = 0) {
    if (this.expert) { const flat = height; height = (x, z) => flat(-x, z); xs = xs.map(x => -x).reverse(); }
    this.floors.push({ mesh: surfaceMesh(xs, zs, height, smooth, depth), height, color: this.look(color), rect: [xs[0], zs[0], xs.at(-1), zs.at(-1)] });
  }
  box(at, size, color, more = {}) { const b = { at: this.m(at), size, color: more.grid || more.own ? this.look(color) : color, ...more }; this.boxes.push(b); return b; }
  moving(at, size, color, by, period, phase, more = {}) { this.movers.push(this.box(at, size, color, { swing: { by: this.m(by), period, phase }, ...more })); }
  Spinner(at, size, speed) { this.movers.push(this.box(at, size, Danger, { spin: this.expert ? -speed * 1.2 : speed, hub: Goal })); }
  Tile(top, size, color, period, phase, share) { this.tiles.push({ at: this.m([top[0], top[1] - .008, top[2]]), size: [size, .016, size], color: this.look(color), period, phase, share }); }
  Wind(area, push) { this.winds.push({ area: this.area(area), push: this.m(push) }); }
  Bumper(foot) { this.bumpers.push({ foot: this.m(foot) }); }
  AddRival(floor, area) { this.rivals.push({ home: this.m(floor), area: this.area(area) }); }
}

const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
export const Ground = (g, c) => g.box([0, -.01, 0], [1.08, .02, 1.08], c, { base: true, grid: true });
export const X = (g, z, w, c, depth, ...p) => g.surface(p.map(q => q[0]), [z - w / 2, z + w / 2], x => profile(p, x), c, false, depth);
export const Z = (g, x, w, c, depth, ...p) => g.surface([x - w / 2, x + w / 2], p.map(q => q[0]), (_, z) => profile(p, z), c, false, depth);
export const Deck = (g, x0, x1, z0, z1, y, c, depth = 0) => g.surface([x0, x1], [z0, z1], () => y, c, false, depth);
export const RailX = (g, x0, x1, z, y, c = Rail) => g.box([(x0 + x1) / 2, y + .01, z], [x1 - x0, .024, .015], c, { proud: true });
export const RailZ = (g, z0, z1, x, y, c = Rail) => g.box([x, y + .01, (z0 + z1) / 2], [.015, .024, z1 - z0], c, { proud: true });
export const Wall = (g, x, z, y, acrossZ, period, phase, reach = .05) =>
  g.moving([x, y + .03, z], acrossZ ? [.028, .056, .085] : [.085, .056, .028], Danger, acrossZ ? [0, 0, reach] : [reach, 0, 0], period, phase);
export const Platform = (g, top, size, c, swing, period, phase = 0) => g.moving([top[0], top[1] - .01, top[2]], [size, .02, size], c, swing, period, phase, { own: true, carries: true });
export const Flag = (g, x, z, y) => g.flags.push({ at: g.m([x, y, z]), dir: g.m([x < 0 ? 1 : -1, 0, 0])[0] });
export const Checkpoints = (g, ...v) => { for (let i = 0; i < v.length; i += 3) g.checkpoints.push(v.slice(i, i + 3)); };
export const Waves = (g, x0, x1, z0, z1, y, c) => g.surface(range(x0, x1, 48), range(z0, z1, 12), (x, z) => {
  const u = (x - x0) / (x1 - x0), w = (z - (z0 + z1) / 2) / ((z1 - z0) / 2);
  return y + .005 * (1 - Math.cos(u * 6 * Math.PI)) + .007 * w * Math.sin(u * 4 * Math.PI) * Math.sin(u * Math.PI);
}, c, true);
