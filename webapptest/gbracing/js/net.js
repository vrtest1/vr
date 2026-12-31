// 対戦の通信。Trystero (WebRTC、相手探しだけ公開の Nostr リレー)。部屋のコードが合言葉も兼ねる。
// ?net=local を付けると、同じブラウザの別タブどうしで試せる (BroadcastChannel、テスト用)。
const TRYSTERO = 'https://cdn.jsdelivr.net/npm/trystero@0.26.0/+esm', APP = 'gbracing-web.v1';
export const MAXP = 8, COLORS = ['#ffb83d', '#4fc3f7', '#ff6b5e', '#7ddb6f', '#d58cff', '#fff07a', '#5ff0d0', '#ff9ccb'];
const CH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const makeCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (v) => CH[v % CH.length]).join('');
const TYPES = ['hi', 'st', 'race', 'out', 'ping', 'pong'];
const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f<>&]/g, '').slice(0, n), num = (v, a, b) => Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : a;

async function trystero(code, h) {
  const { joinRoom, selfId } = await import(TRYSTERO);
  const room = joinRoom({ appId: APP, password: code }, 'gb-' + code), act = {};
  for (const t of TYPES) { act[t] = room.makeAction(t); act[t].onMessage = (d, { peerId }) => h.msg(t, d, peerId); }
  room.onPeerJoin = h.join; room.onPeerLeave = h.leave;
  return { id: selfId, send: (t, d, to) => act[t].send(d, to ? { target: to } : undefined), close: () => room.leave() };
}
function local(code, h) {
  const id = Math.random().toString(36).slice(2, 10), bc = new BroadcastChannel('gb-' + code), seen = new Set();
  const meet = (p) => { if (!seen.has(p)) { seen.add(p); h.join(p); } };
  bc.onmessage = ({ data: [t, d, from, to] }) => { if (to && to !== id) return; if (t === '+') { bc.postMessage(['=', 0, id, from]); meet(from); } else if (t === '=') meet(from); else if (t === '-') { seen.delete(from); h.leave(from); } else h.msg(t, d, from); };
  setTimeout(() => bc.postMessage(['+', 0, id, null]), 50); addEventListener('pagehide', () => bc.postMessage(['-', 0, id, null]));
  return { id, send: (t, d, to) => bc.postMessage([t, d, id, to || null]), close: () => { bc.postMessage(['-', 0, id, null]); bc.close(); } };
}

export class Net {
  peers = new Map(); link = null; code = ''; host = false; hostId = null; me = null; offset = 0; rtt = Infinity; #timer = 0;
  onChange = () => {}; onRace = () => {}; onState = () => {}; onOut = () => {}; onLeave = () => {};
  get active() { return !!this.link; }
  get id() { return this.link?.id; }
  /** 部屋のみんな。id の順なので、どの画面でも同じ並び */
  get players() { return [{ id: this.id, ...this.me, self: true, host: this.host }, ...[...this.peers].map(([id, p]) => ({ id, ...p, host: id === this.hostId }))].sort((a, b) => a.id < b.id ? -1 : 1); }
  now() { return performance.now() + (this.host ? 0 : this.offset); }        // ホストの時計
  async join(code, me, host) {
    this.leave(); this.code = code; this.me = me; this.host = host; this.offset = 0; this.rtt = Infinity;
    const token = this.token = {}, ok = (f) => (...a) => { if (this.token === token) f(...a); }, early = [];
    const run = (t, a) => t === 'j' ? this.link.send('hi', this.#hi(), a[0]) : t === 'l' ? this.#left(a[0]) : this.#msg(...a);
    const h = Object.fromEntries([['join', 'j'], ['leave', 'l'], ['msg', 'm']].map(([k, t]) => [k, ok((...a) => this.link ? run(t, a) : early.push([t, a]))]));
    const link = await (new URLSearchParams(location.search).get('net') === 'local' ? local : trystero)(code, h);
    if (this.token !== token) { link.close(); return; }
    this.link = link; if (host) this.hostId = link.id;
    for (const [t, a] of early) run(t, a);
    this.#timer = setInterval(() => { if (!this.host && this.hostId) this.link.send('ping', performance.now(), this.hostId); }, 1000);
    this.onChange();
  }
  leave() { this.token = null; clearInterval(this.#timer); try { this.link?.close(); } catch { /* もう無い */ } this.link = null; this.peers.clear(); this.hostId = null; this.host = false; }
  #hi() { return { ...this.me, host: this.host }; }
  update(me) { this.me = { ...this.me, ...me }; if (this.link) { this.link.send('hi', this.#hi()); this.onChange(); } }
  send(t, d) { this.link?.send(t, d); }
  #left(id) {
    const p = this.peers.get(id); this.peers.delete(id);
    if (id === this.hostId) {                                            // ホストが抜けた: 残りで一番小さい id が引き継ぐ (時計はそのまま続ける)
      this.hostId = [this.id, ...this.peers.keys()].sort()[0];
      if (this.hostId === this.id) { const o = this.offset; this.now = () => performance.now() + o; this.host = true; this.link.send('hi', this.#hi()); }
      this.rtt = Infinity;
    }
    this.onLeave(id, p); this.onChange();
  }
  #msg(t, d, id) {
    if (t === 'ping') { this.link.send('pong', [num(d, 0, 1e12), this.now()], id); return; }
    if (t === 'pong') {
      if (id !== this.hostId || !Array.isArray(d)) return;
      const n = performance.now(), rtt = n - d[0]; this.rtt = Math.min(this.rtt * 1.05, 1e9);
      if (rtt >= 0 && rtt <= this.rtt && Number.isFinite(d[1])) { this.rtt = rtt; this.offset = d[1] + rtt / 2 - n; }
      return;
    }
    if (t === 'hi') {
      this.peers.set(id, { name: str(d?.name, 10) || 'PLAYER', model: num(d?.model, 0, 5) | 0, paint: num(d?.paint, 0, 8) | 0, busy: !!d?.busy });
      if (d?.host) {
        if (this.host && this.id < id) this.link.send('hi', this.#hi(), id);        // ホストが 2 人: id の小さい方
        else { const was = this.hostId; this.host = false; this.hostId = id; if (was !== id) { this.rtt = Infinity; for (let i = 0; i < 4; i++) setTimeout(() => this.link?.send('ping', performance.now(), id), i * 120); } }
      }
      this.onChange(); return;
    }
    if (!this.peers.has(id)) return;
    if (t === 'race' && id === this.hostId && Array.isArray(d?.slots)) this.onRace({ id: str(d.id, 12), seed: num(d.seed, 0, 2 ** 31) | 0, seg: num(d.seg, 0, 200) | 0, t0: num(d.t0, 0, 1e12), slots: d.slots.slice(0, MAXP).map((s) => str(s, 40)) });
    else if (t === 'st' && Array.isArray(d) && d.slice(1, 8).every(Number.isFinite)) this.onState(id, d);
    else if (t === 'out') this.onOut(id, d);
  }
}
