// 音。GBC 版 (src/sound.c, tools/music.py) の波形・ギア・曲を WebAudio で鳴らす
import D from './data.js';
import { segAt, mod } from './sim.js';
const UP = [240, 440, 660, 890, 1120, 65535], MUL = [128, 70, 47, 35, 28, 22];
const CHORD = [[0], [3, 7, 10, 14], [4, 7, 11, 14], [4, 10, 14, 21], [4, 10, 15, 10]], INST = [[1, 15, 2, 0], [2, 15, 5, 0], [2, 15, 4, 0], [1, 9, 5, 0], [2, 6, 3, 1], [2, 6, 3, 2], [2, 6, 3, 3], [2, 6, 3, 4]];
const hz = (n) => 440 * 2 ** ((n - 33) / 12);                          // 0 = C2 (GBC の note_freq と同じ)
export class Sound {
  ctx = null; vol = .8; song = -1; bgm = 0;
  start() {
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); return; }
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
    const c = this.ctx = new A({ latencyHint: 'interactive' }); this.out = c.createGain(); this.out.gain.value = this.vol; const cp = c.createDynamicsCompressor(); cp.threshold.value = -14; this.out.connect(cp).connect(c.destination);
    this.wave = D.engWave.map((w) => { const N = 512, b = c.createBuffer(1, N, c.sampleRate), d = b.getChannelData(0), m = w.reduce((a, v) => a + v, 0) / 32; for (let i = 0; i < N; i++) d[i] = (w[i >> 4] - m) / 8; return b; });
    const nb = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), nd = nb.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1; this.nb = nb;
    this.pulse = [.125, .25, .5].map((q) => { const n = 24, re = new Float32Array(n), im = new Float32Array(n); for (let i = 1; i < n; i++) { re[i] = Math.sin(2 * Math.PI * i * q) / (i * Math.PI); im[i] = (1 - Math.cos(2 * Math.PI * i * q)) / (i * Math.PI); } return c.createPeriodicWave(re, im); });
    this.me = this.engine(.3); this.foe = [this.engine(0), this.engine(0)];
    this.wind = this.noise('bandpass', 700, .5); this.sq = this.noise('bandpass', 1900, 9); this.sq2 = c.createOscillator(); this.sq2.type = 'triangle'; this.sq2.frequency.value = 940; this.sqg = c.createGain(); this.sqg.gain.value = 0; this.sq2.connect(this.sqg).connect(this.out); this.sq2.start();
    this.echo = c.createDelay(.5); this.echo.delayTime.value = .11; this.eg = c.createGain(); this.eg.gain.value = 0; this.echo.connect(this.eg).connect(this.out); this.me.g.connect(this.echo); this.eg.connect(this.echo);
    this.music = c.createGain(); this.music.gain.value = .5; this.music.connect(this.out); if (this.song >= 0) this.play(this.song, true); setInterval(() => this.sched(), 40); if (c.state !== 'running') c.resume().catch(() => {});
  }
  setVol(v) { this.vol = v; if (this.ctx) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, .02); }
  engine(v) { const c = this.ctx, g = c.createGain(), f = c.createBiquadFilter(); g.gain.value = v ? 0 : 0; f.type = 'lowpass'; f.frequency.value = 1500; f.connect(g).connect(this.out); return { g, f, src: null, key: -1, gear: 0, rpm: 14, shift: 0, vtec: false }; }
  setWave(e, k) { if (e.key === k) return; e.key = k; const s = this.ctx.createBufferSource(); s.buffer = this.wave[k]; s.loop = true; s.connect(e.f); s.start(); if (e.src) { s.playbackRate.value = e.src.playbackRate.value; e.src.stop(); } e.src = s; }
  noise(type, f, q) { const c = this.ctx, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.nb; s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = 0; s.connect(b).connect(g).connect(this.out); s.start(0, Math.random()); return { b, g }; }
  hit(freq, dur, vol, type = 'lowpass', to = null, when = 0, dst = this.out) { if (!this.ctx) return; const c = this.ctx, t = Math.max(c.currentTime, when), s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.nb; b.type = type; b.frequency.setValueAtTime(freq, t); if (to) b.frequency.exponentialRampToValueAtTime(to, t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0008, t + dur); s.connect(b).connect(g).connect(dst); s.start(t, Math.random() * 1.5, dur + .05); }
  bump() { this.hit(420, .28, .8, 'lowpass', 90); this.hit(2400, .08, .3, 'bandpass'); }
  pass(big) { this.hit(big ? 520 : 1100, big ? .42 : .28, big ? .42 : .26, 'bandpass', big ? 200 : 420); }
  beep(hi) { this.tone(hi ? 880 : 440, hi ? .5 : .14, .2, 2); }
  tone(f, d, v, duty = 1, when = 0) { if (!this.ctx) return; const c = this.ctx, t = Math.max(c.currentTime, when), o = c.createOscillator(), g = c.createGain(); o.setPeriodicWave(this.pulse[duty]); o.frequency.value = f; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + d); o.connect(g).connect(this.out); o.start(t); o.stop(t + d + .02); }
  rev(model) { this.blip = 14; this.idle = model; }
  drive(e, car, dt, vol, pan = 0) {
    const c = this.ctx, m = car.model; if (car.speed > UP[e.gear]) { e.gear++; e.shift = .09; if (e === this.me && D.turbo[m] && car.throttle && car.speed > 400) this.hit(3600, .24, .13, 'highpass', 1500); } else if (e.gear && car.speed + 50 < UP[e.gear - 1]) e.gear--;
    let want = Math.max(14, (car.speed * MUL[e.gear]) >> 8); e.rpm += (want - e.rpm) * Math.min(1, dt * 28); let k = Math.min(127, e.rpm); if (e.shift > 0) e.shift -= dt;
    if (m === 1) { e.vtec = e.vtec ? k > 78 : k > 88; k *= 1.25; } else e.vtec = false;
    this.setWave(e, e.vtec ? 6 : m); const f = (34 + k * .72) * (1 + (pan || 0)); e.src.playbackRate.setTargetAtTime(f * 512 / c.sampleRate, c.currentTime, .015); e.f.frequency.setTargetAtTime(500 + k * 22 + (car.throttle ? 700 : 0), c.currentTime, .03); e.g.gain.setTargetAtTime(vol * (car.throttle && e.shift <= 0 ? 1 : .5), c.currentTime, .025);
  }
  /** 走っている間、毎コマ */
  update(race, dt) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime, me = race.me, set = (p, v, k = .05) => p.setTargetAtTime(v, t, k), tun = segAt(me.z)[2];
    this.drive(this.me, me, dt, this.song >= 0 ? .2 : .3); set(this.eg.gain, tun ? .38 : 0);
    const near = race.cars.filter((o) => o !== me && !o.out && Math.abs(o.z - me.z) < 700).sort((a, b) => Math.abs(a.z - me.z) - Math.abs(b.z - me.z));
    this.foe.forEach((e, i) => { const o = near[i]; if (!o) { set(e.g.gain, 0); return; } const d = Math.abs(o.z - me.z); this.drive(e, o, dt, .15 / (1 + d / 90), (o.z > me.z ? 1 : -1) * (me.speed - o.speed) / 9000); });
    const sl = Math.abs(me.psi - me.theta) >> 4; let q = 0; if (me.speed > 420) q = me.drift && sl >= 3 ? Math.min(1, .5 + sl / 40) : sl >= 6 ? .4 : me.brake && me.speed > 640 ? .3 : 0;
    set(this.sq.g.gain, q * .55, .03); set(this.sqg.gain, q * .035, .03); set(this.sq.b.frequency, 1700 + Math.sin(t * 23) * 160, .02); set(this.sq2.frequency, 900 + Math.sin(t * 31) * 60, .02);
    let w = me.speed > 1200 ? 2 : me.speed > 760 ? 1 : 0; if (w && (me.slip || tun)) w++; set(this.wind.g.gain, w * .05, .12); set(this.wind.b.frequency, me.slip ? 1300 : 650, .1);
    if (me.wall) this.hit(1500, .06, .16, 'bandpass');
    this.joints(me);
  }
  joints(me) {                                                          // 高架の継ぎ目: 前輪と後輪で「タタン」
    const a = mod(me.z + 4), p = this.jz ?? a, J = D.joints; this.jz = a; let d = a - p; if (d < 0) d += 65536; if (d > 200) return;
    for (const [off, v] of [[0, 1], [12, .75]]) { const x = mod(p - off), y = x + d; let lo = 0, hi = J.length; while (lo < hi) { const m = (lo + hi) >> 1; if (J[m] <= x) lo = m + 1; else hi = m; } if (lo < J.length && J[lo] <= y) this.hit(230, .07, .5 * v, 'lowpass', 90); }
  }
  quiet() { if (!this.ctx) return; const t = this.ctx.currentTime; for (const g of [this.me.g, ...this.foe.map((f) => f.g), this.wind.g, this.sq.g, this.sqg, this.eg]) g.gain.setTargetAtTime(0, t, .04); }
  /** 車選び: アイドリングと空ぶかし */
  garage(model, dt) { if (!this.ctx) return; this.quiet(); if (this.blip > 0) { this.blip -= dt * 60; const e = this.me; this.setWave(e, model); const k = this.blip > 4 ? 96 : 30; e.src.playbackRate.setTargetAtTime((34 + k * .72) * 512 / this.ctx.sampleRate, this.ctx.currentTime, .05); e.f.frequency.value = 1900; e.g.gain.setTargetAtTime(.22, this.ctx.currentTime, .02); } }
  // ---------------------------------------------------------------- 曲
  play(n, force) { if (n === this.song && !force) return; this.song = n; this.m = n < 0 ? null : { s: D.music.songs[n], pos: 0, row: 0, t: (this.ctx?.currentTime ?? 0) + .08, echo: 99, note: 0 }; if (this.live) for (const g of this.live) try { g.gain.cancelScheduledValues(0); g.gain.setTargetAtTime(0, this.ctx.currentTime, .02); } catch { /* 済んだ音 */ } this.live = new Set(); }
  jingle(win) { if (this.bgm) { this.after = this.bgm; this.play(win ? 4 : 3); } }
  sched() { const c = this.ctx; if (!this.m || c.state !== 'running') return; if (this.m.t < c.currentTime - .5) this.m.t = c.currentTime + .05; while (this.m && this.m.t < c.currentTime + .16) this.row(); }
  voice(f, t, d, v, duty, arp) { const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.setPeriodicWave(this.pulse[duty]); o.frequency.setValueAtTime(f, t); if (arp) for (let i = 1; i / 60 < d; i++) o.frequency.setValueAtTime(arp[i & 3], t + i / 60); g.gain.setValueAtTime(v, t); g.gain.linearRampToValueAtTime(.0001, t + d); o.connect(g).connect(this.music); o.start(t); o.stop(t + d + .02); this.live.add(g); o.onended = () => this.live.delete(g); return o; }
  row() {
    const m = this.m, s = m.s, o = s.order.slice(m.pos * 4, m.pos * 4 + 4), [duty, vol, dec, ch] = INST[o[3]], t = m.t; let n = D.music.lead[o[0]][m.row];
    const cut = () => { if (m.v) try { m.vg?.(); m.v.stop(t); } catch { /* 済んだ音 */ } m.v = null; }, chord = (v, q) => { const a = CHORD[ch].map((k) => hz(m.note + k)); cut(); m.v = this.voice(a[0], t, v * dec / 64, v / 15 * .2, q, ch ? a : null); };
    if (n > 1) { m.note = n - 2; m.echo = 0; chord(vol, duty); } else if (n === 1) { cut(); m.echo = 99; } else if (ch && m.echo < 6 && (++m.echo === 3 || m.echo === 6)) chord(m.echo === 3 ? 3 : 1.4, 0);
    n = D.music.bass[o[1]][m.row]; if (n) { if (m.b) try { m.b.stop(t); } catch { /* 済んだ音 */ } m.b = n > 1 ? this.voice(hz(n - 2), t, s.bassVol * s.bassDec / 64, s.bassVol / 15 * .3, Math.max(0, s.bassDuty), null) : null; }
    const h = (...a) => this.hit(...a, t, this.music); switch (D.music.drum[o[2]][m.row]) { case 1: { const c = this.ctx, k = c.createOscillator(), g = c.createGain(); k.frequency.setValueAtTime(120, t); k.frequency.exponentialRampToValueAtTime(44, t + .09); g.gain.setValueAtTime(.75, t); g.gain.exponentialRampToValueAtTime(.001, t + .16); k.connect(g).connect(this.music); k.start(t); k.stop(t + .18); break; } case 2: h(1800, .12, .3, 'bandpass', 900); break; case 3: h(8000, .04, .14, 'highpass', null); break; case 4: h(7000, .1, .14, 'highpass', null); break; case 5: h(2600, .035, .4, 'bandpass', null); break; case 6: h(6500, .035, .08, 'highpass', null); }
    m.t += (m.row & 1 ? s.speed - s.swing : s.speed + s.swing) / 60;
    if (++m.row === 32) { m.row = 0; if (++m.pos * 4 >= s.order.length) { if (s.loop === 255) { const a = this.after ?? -1; this.play(a, true); } else m.pos = s.loop; } }
  }
}
