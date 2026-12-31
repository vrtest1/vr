// 画面の流れ、操作、対戦の進行
import D from './data.js';
import { Race, makeCar, STARTS, mod, SPMAX } from './sim.js';
import { View, loadArt, PAINTS, text } from './render.js';
import * as pad from './pad.js';
import { Sound } from './audio.js';
import { Net, makeCode, COLORS, MAXP } from './net.js';
const $ = (id) => document.getElementById(id), KEY = 'gbracing-web.v1', isTouch = matchMedia('(pointer: coarse)').matches;
const cfg = Object.assign({ model: 0, paint: 0, foes: 1, name: '', vol: .8, bgm: 0, auto: isTouch, map: true, pads: {} }, (() => { try { return JSON.parse(localStorage[KEY]) || {}; } catch { return {}; } })());
const save = () => { try { localStorage[KEY] = JSON.stringify(cfg); } catch { /* 保存できない設定 */ } };
const NOTE = ['200km/h から伸びる総合型。重いので曲がると少し失速する', '曲がっても速さが落ちない。直線では離されやすい', '最高速は一番。高速で切り続けると滑り出すじゃじゃ馬', 'スリップストリームで一番伸びる。ドリフトでも失速しにくい', '4WD で立ち上がりが速い。安定した総合型', '高速の伸びは随一。低い速さではターボが効かない'];
const view = new View($('cv')), snd = new Sound(), net = new Net(); snd.vol = cfg.vol; snd.bgm = cfg.bgm;
let screen = 'title', race = null, paused = false, acc = 0, clock = 0, last = 0, t0 = 0, mode = 'solo', raceId = '', keep = null, countdown = 0, ended = 0, demoZ = 5200, sendT = 0, lastFoe = -1, passed = new Map();

// ---------------------------------------------------------------- 画面の切り替え
const SCREENS = ['title', 'garage', 'multi', 'lobby', 'menu', 'help', 'credits'];
function show(s) {
  screen = s; for (const k of SCREENS) $(k).hidden = k !== s; const run = s === 'race'; $('tools').hidden = !run; $('touch').hidden = !run || !isTouch || padOn; document.body.classList.toggle('touch', run && isTouch && !padOn); view.resize();
  if (!run) { snd.quiet(); keys.clear(); resetTouch(); } if (s === 'title' || s === 'garage' || s === 'lobby') snd.play(cfg.bgm ? 0 : -1);
  if (s === 'garage') garage(); if (s === 'lobby') lobby(); if (s === 'help') padInfo(); asg = null;
  document.querySelector(`#${s} .main:not(:disabled)`)?.focus({ preventScroll: true });
}
let toastT; const toast = (m, ms = 2200) => { const e = $('toast'); e.textContent = m; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), ms); };
document.addEventListener('pointerdown', () => snd.start()); document.addEventListener('keydown', () => snd.start());
for (const b of document.querySelectorAll('[data-go]')) b.onclick = () => { const g = b.dataset.go; if (g === 'solo') { mode = 'solo'; show('garage'); } else show(g); };
for (const b of document.querySelectorAll('[data-back]')) b.onclick = back;
function back() { if (screen === 'garage' && mode === 'net') { net.update({ model: cfg.model, paint: cfg.paint }); show('lobby'); } else if (['garage', 'multi', 'help', 'credits'].includes(screen)) { race = null; show('title'); } }

// ---------------------------------------------------------------- 車選び
const sec100 = (c) => { let v = 0, f = 0; while (v < 427) { v += c.acc[v >> 6] / 64; f++; } return f / 60; }, sec280 = (c) => { let v = 0, f = 0; while (v < 1195) { v += c.acc[v >> 6] / 64; f++; } return f / 60; };
function garage() {
  const c = D.cars[cfg.model]; $('carName').textContent = c.name; $('carNote').textContent = NOTE[cfg.model]; $('soloOpt').hidden = mode === 'net'; $('go').textContent = mode === 'net' ? 'この車にする' : 'スタート';
  const rows = [['0-100', (4.9 - sec100(c)) / 2.2, sec100(c).toFixed(1) + '秒'], ['0-280', (21.5 - sec280(c)) / 5, sec280(c).toFixed(1) + '秒'], ['最高速', (c.vmax * 15 / 64 - 285) / 31, Math.round(c.vmax * 15 / 64) + 'km/h'], ['曲がり', 1.15 - c.scrub * .16, ['', '', 'とても良い', '良い', 'ふつう', 'ふつう', 'クセあり'][c.scrub]]];
  $('spec').replaceChildren(...rows.flatMap(([a, v, b]) => { const t = document.createElement('dt'), i = document.createElement('i'), q = document.createElement('b'), d = document.createElement('dd'); t.textContent = a; q.style.width = Math.max(6, Math.min(100, v * 100)) + '%'; i.append(q); d.textContent = b; return [t, i, d]; }));
  $('paints').replaceChildren(...PAINTS.map((p, i) => { const b = document.createElement('button'), q = p || PAINTS[cfg.model + 1]; b.type = 'button'; b.style.background = `rgb(${q})`; b.setAttribute('aria-pressed', cfg.paint === i); b.setAttribute('aria-label', i ? `色 ${i}` : '元の色'); if (i && i === cfg.model + 1) return null; b.onclick = () => { cfg.paint = i; save(); garage(); }; return b; }).filter(Boolean));
  for (const b of $('foes').children) { b.setAttribute('aria-pressed', +b.dataset.n === cfg.foes); b.onclick = () => { cfg.foes = +b.dataset.n; save(); garage(); }; }
}
const pick = (d) => { cfg.model = (cfg.model + d + 6) % 6; cfg.paint = 0; save(); garage(); snd.rev(cfg.model); };
$('prev').onclick = () => pick(-1); $('next').onclick = () => pick(1); $('go').onclick = () => mode === 'net' ? back() : startSolo();

// ---------------------------------------------------------------- レース
function startSolo() {
  const me = makeCar({ id: 'me', name: '', model: cfg.model, paint: cfg.paint, ctl: 'me', color: '#38c8f8' }), pool = [0, 1, 2, 3, 4, 5].filter((m) => m !== cfg.model), cars = [me];
  for (let i = 0; i < cfg.foes; i++) { const q = i % 5 ? pool : pool.sort(() => Math.random() - .5), m = q[i % 5]; cars.push(makeCar({ id: 'ai' + i, name: cfg.foes > 1 ? D.cars[m].name : '', model: m, paint: i >= 5 ? 7 + i % 2 : 0, ctl: 'ai', color: cfg.foes > 1 ? COLORS[(i + 1) % 8] : '#f8503c' })); }
  begin(new Race({ seed: Math.random() * 1e9 | 0, seg: STARTS[Math.random() * STARTS.length | 0], cars, me, solo: true, startZ: keep })); countdown = 0; clock = 0; keep = null;
}
function begin(r) { race = r; paused = false; acc = 0; ended = 0; passed.clear(); view.sky = Math.random() * 512; view.fx = []; snd.jz = undefined; snd.play(cfg.bgm || -1); show('race'); snd.play(cfg.bgm || -1); }
function menu(title, sub, again) { if (mode === 'solo') paused = true; $('mTitle').textContent = title; $('mSub').textContent = sub || ''; $('mAgain').textContent = again; $('mFree').hidden = !(ended === 2 && mode === 'solo'); $('mCar').textContent = mode === 'net' ? '部屋へもどる' : '車選びへ'; $('vol').value = cfg.vol; $('auto').checked = cfg.auto; show('menu'); }
const pause = () => screen === 'race' ? menu(mode === 'net' ? 'メニュー（レースは続いています）' : '一時停止', '', ended === 2 && mode === 'solo' ? '次のバトル' : '続ける') : screen === 'menu' ? resume() : back();
function resume() { paused = false; last = performance.now(); show('race'); }
$('mAgain').onclick = () => ended === 2 && mode === 'solo' ? startSolo() : resume();
$('mFree').onclick = resume;
$('mCar').onclick = () => { if (mode === 'solo') { keep = race ? mod(race.me.z) : null; race = null; show('garage'); } else { race = null; net.update({ busy: false }); show('lobby'); } };
$('mQuit').onclick = () => { race = null; keep = null; if (mode === 'net') net.leave(); show('title'); };
$('vol').oninput = (e) => { cfg.vol = +e.target.value; snd.setVol(cfg.vol); save(); }; $('auto').onchange = (e) => { cfg.auto = e.target.checked; save(); };
$('bMenu').onclick = pause; $('bMap').onclick = () => { cfg.map = !cfg.map; save(); }; $('bBgm').onclick = nextBgm;
function nextBgm() { cfg.bgm = snd.bgm = (cfg.bgm + 1) % 3; save(); snd.play(screen === 'race' ? cfg.bgm || -1 : cfg.bgm ? 0 : -1); toast(['BGM なし', 'BGM 1', 'BGM 2'][cfg.bgm], 1200); }
for (const b of ['bMenu', 'bMap', 'bBgm']) $(b).addEventListener('pointerup', (e) => e.currentTarget.blur());

function finish() {
  const won = race.state === 'won', n = race.n; ended = 1; snd.jingle(won);
  setTimeout(() => { if (!race || ended !== 1) return; ended = 2; if (screen === 'race' && mode === 'solo') { /* そのまま走れる: フリーラン */ race.state = 'free'; } }, 3200);
  if (mode === 'solo') race.cars.forEach((c) => { if (c !== race.me) c.fade = 1; });
}
function events() {
  for (const e of race.events.splice(0)) {
    if (e.type === 'out' && race.n > 2 && e.car !== race.me) toast(`${e.car.name || 'RIVAL'} 脱落　残り ${race.alive().length} 台`);
    if (e.type === 'out' && e.car === race.me && mode === 'net') net.send('out', [raceId, race.frame]);
    if (e.type === 'won' || e.type === 'lost') finish();
  }
}

// ---------------------------------------------------------------- 対戦の部屋
$('name').value = cfg.name; $('name').onchange = () => { cfg.name = $('name').value.trim().slice(0, 10); save(); };
const meInfo = () => ({ name: cfg.name || 'PLAYER', model: cfg.model, paint: cfg.paint, busy: false });
async function enter(code, host) {
  cfg.name = $('name').value.trim().slice(0, 10); save(); mode = 'net'; $('mMsg').textContent = 'つないでいます…'; $('mkRoom').disabled = $('joinRoom').disabled = true;
  try { await net.join(code, meInfo(), host); if (net.active) { show('lobby'); history.replaceState(null, '', url(code)); } } catch (e) { console.warn(e); mode = 'solo'; net.leave(); $('mMsg').textContent = 'つなげませんでした。ネットの接続を確かめて、もう一度試してください。'; }
  $('mkRoom').disabled = $('joinRoom').disabled = false;
}
const url = (c) => { const u = new URL(location.href); if (c) u.searchParams.set('room', c); else u.searchParams.delete('room'); return u.href; };
$('mkRoom').onclick = () => enter(makeCode(), true); $('joinRoom').onclick = () => { const c = $('code').value.trim().toUpperCase(); if (/^[A-Z0-9]{5}$/.test(c)) enter(c, false); else $('mMsg').textContent = '部屋のコードは 5 文字です。'; };
$('leave').onclick = () => { net.leave(); mode = 'solo'; history.replaceState(null, '', url('')); $('mMsg').textContent = '部屋を作ると、友だちに送れるリンクが出ます。'; show('multi'); };
$('share').onclick = async () => { const u = url(net.code); try { if (navigator.share && isTouch) await navigator.share({ title: 'GBRacing', text: `GBRacing で対戦しよう（部屋 ${net.code}）`, url: u }); else { await navigator.clipboard.writeText(u); toast('リンクをコピーしました'); } } catch (e) { if (e.name !== 'AbortError') toast(u, 6000); } };
$('lCar').onclick = () => show('garage');
function lobby() {
  if (!net.active) return; const P = net.players; $('lCode').textContent = net.code; $('lGo').hidden = !net.host; $('lGo').disabled = P.length < 2;
  $('who').replaceChildren(...P.map((p, i) => { const li = document.createElement('li'), a = document.createElement('i'), n = document.createElement('span'), s = document.createElement('small'); a.style.background = COLORS[i % 8]; n.textContent = p.name + (p.self ? '（あなた）' : ''); s.textContent = D.cars[p.model].name + (p.host ? '・ホスト' : '') + (p.busy ? '・走行中' : ''); li.append(a, n, s); return li; }));
  $('lMsg').textContent = P.length > MAXP ? `${MAXP} 人までです。はじめの ${MAXP} 人が走ります。` : net.host ? (P.length < 2 ? '友だちが入ると始められます。' : `${P.length} 人そろっています。`) : net.hostId ? 'ホストが始めるのを待っています。' : '部屋を探しています…（十数秒かかることがあります）';
}
net.onChange = () => { if (screen === 'lobby') lobby(); };
$('lGo').onclick = () => { const s = net.players.slice(0, MAXP).map((p) => p.id), d = { id: Math.random().toString(36).slice(2, 10), seed: Math.random() * 1e9 | 0, seg: STARTS[Math.random() * STARTS.length | 0], t0: net.now() + 5000, slots: s }; net.send('race', d); startNet(d); };
net.onRace = (d) => startNet(d);
function startNet(d) {
  if (!d.slots.includes(net.id) || !D.segs[d.seg]) { toast('レースが始まりました。次のレースから参加できます'); return; }
  const P = new Map(net.players.map((p) => [p.id, p])), cars = [];
  d.slots.forEach((id, i) => { const p = P.get(id); if (p) cars.push(makeCar({ id, name: p.self ? '' : p.name, model: p.model, paint: p.paint, ctl: p.self ? 'me' : 'net', color: COLORS[i], slot: i })); });
  const me = cars.find((c) => c.ctl === 'me'), r = new Race({ seed: d.seed, seg: d.seg, cars, me, solo: false });
  for (const c of cars) { c.z = c.pz = r.z0 - (c.slot >> 2) * 34; c.x = c.px = c.tx = [-1008, 1008, -336, 336][c.slot & 3]; }
  raceId = d.id; t0 = d.t0; mode = 'net'; lastBeep = 9; net.update({ busy: true }); begin(r);
}
net.onState = (id, s) => { if (!race || s[0] !== raceId) return; const c = race.cars.find((q) => q.id === id && q.ctl === 'net'); if (!c || (c.net && s[1] < c.net.f)) return; c.net = { f: s[1], z: s[2], x: s[3], v: s[4], psi: s[5] }; c.seen = performance.now(); c.sp = Math.max(1, Math.min(SPMAX, s[6])); c.brake = !!(s[7] & 1); c.throttle = !!(s[7] & 2); c.drift = !!(s[7] & 4); };
net.onOut = (id, d) => { if (!race || !Array.isArray(d) || d[0] !== raceId) return; const c = race.cars.find((q) => q.id === id); if (c) { race.knock(c, d[1]); race.judge(); events(); } };
net.onLeave = (id, p) => { if (race && mode === 'net') { const c = race.cars.find((q) => q.id === id); if (c && !c.out) { race.knock(c); race.judge(); events(); } } if (p) toast(`${p.name} が抜けました`); };
let lastBeep = 9;

// ---------------------------------------------------------------- 操作
const keys = new Set(), GAS = ['ArrowUp', 'KeyZ', 'KeyW', 'Space'], BRK = ['ArrowDown', 'KeyX', 'KeyS'], LEFT = ['ArrowLeft', 'KeyA'], RIGHT = ['ArrowRight', 'KeyD'];
addEventListener('keydown', (e) => {
  const typing = e.target.matches?.('input:not([type=range]):not([type=checkbox])'); if (e.code === 'Escape') { pause(); e.preventDefault(); return; } if (typing || e.metaKey || e.ctrlKey) return;
  if (screen === 'race') { keys.add(e.code); if (/^(Arrow|Space)/.test(e.code)) e.preventDefault(); if (!e.repeat) { if (e.code === 'KeyM') { cfg.map = !cfg.map; save(); } if (e.code === 'KeyB') nextBgm(); if (e.code === 'Enter' && race?.state === 'free') startAgain(); } }
  else if (screen === 'garage' && !e.repeat) { if (e.code === 'ArrowLeft') pick(-1); if (e.code === 'ArrowRight') pick(1); if (e.code === 'KeyB') nextBgm(); }
});
addEventListener('keyup', (e) => keys.delete(e.code)); addEventListener('blur', () => keys.clear());
const startAgain = () => { if (mode === 'solo') { keep = mod(race.me.z); startSolo(); } };
const touch = { st: 0, gas: false, brake: false }; function resetTouch() { touch.st = 0; touch.gas = touch.brake = false; knob(0); $('tb').classList.remove('on'); $('tg').classList.remove('on'); }
const knob = (v) => { $('steer').querySelector('b').style.transform = `translateX(${v * 62}px)`; };
{ const s = $('steer'); let id = null; const mv = (e) => { const r = s.getBoundingClientRect(); touch.st = Math.max(-1, Math.min(1, (e.clientX - r.left - r.width / 2) / (r.width * .3))); knob(touch.st); };
  s.onpointerdown = (e) => { id = e.pointerId; try { s.setPointerCapture(id); } catch { /* 古い端末 */ } mv(e); e.preventDefault(); }; s.onpointermove = (e) => { if (e.pointerId === id) mv(e); }; s.onpointerup = s.onpointercancel = (e) => { if (e.pointerId === id) { id = null; touch.st = 0; knob(0); } };
  for (const [b, k] of [['tb', 'brake'], ['tg', 'gas']]) { const el = $(b); el.onpointerdown = (e) => { touch[k] = true; el.classList.add('on'); try { el.setPointerCapture(e.pointerId); } catch { /* 古い端末 */ } e.preventDefault(); }; el.onpointerup = el.onpointercancel = () => { touch[k] = false; el.classList.remove('on'); }; } }
addEventListener('contextmenu', (e) => { if (screen === 'race') e.preventDefault(); }); document.addEventListener('gesturestart', (e) => e.preventDefault());
let padPrev = 0, padOn = false, asg = null;                              // padOn: 最後に触ったのがパッド
const setPad = (v) => { if (padOn === v) return; padOn = v; if (screen === 'race') { $('touch').hidden = !isTouch || v; document.body.classList.toggle('touch', isTouch && !v); view.resize(); } };
document.addEventListener('pointerdown', () => setPad(false), true);
const move = (d) => { const l = [...document.querySelectorAll(`#${screen} button, #${screen} input`)].filter((e) => !e.disabled && e.offsetParent), i = l.indexOf(document.activeElement); if (l.length) l[i < 0 ? 0 : (i + d + l.length) % l.length].focus(); };
function pads() {
  if (asg) { assign(); return { st: 0, gas: false, brake: false, b: 0 }; }
  const o = pad.read(cfg.pads), e = o.b & ~padPrev; padPrev = o.b; if (o.st || o.gas || o.brake || o.b) setPad(true);
  if (e) {
    const s0 = screen, race0 = s0 === 'race'; if (e & 512) { s0 === 'title' ? document.querySelector('[data-go=solo]').click() : pause(); return o; }
    if (e & 256) nextBgm();
    if (race0) { if (e & 8) { cfg.map = !cfg.map; save(); } return o; }
    if (e & 1) { const a = document.activeElement; (a?.tagName === 'BUTTON' || a?.type === 'checkbox' ? a : document.querySelector(`#${s0} .main:not(:disabled)`) ?? document.querySelector(`#${s0} .back`))?.click(); return o; }
    if (e & 2 && s0 === 'lobby') return o; if (e & 2 && s0 !== 'title') { pause(); return o; }
    if (e & 1 << 12) move(-1); if (e & 1 << 13) move(1); const h = e & 1 << 14 ? -1 : e & 1 << 15 ? 1 : 0;
    if (h) { const a = document.activeElement; if (a?.type === 'range') { a.value = +a.value + h * .05; a.dispatchEvent(new Event('input')); } else if (s0 === 'garage') a?.closest('#paints, #foes') ? move(h) : pick(h); }
  }
  return o;
}
// ボタンの割り当て: アクセル、ブレーキの順に押してもらう
function assign() {
  const now = pad.pressed(), hit = [...now].find((k) => !asg.held.has(k)); asg.held = now; if (performance.now() > asg.until) { asg = null; padInfo('時間切れです。もう一度押してください。'); return; } if (!hit) return;
  const [id, i] = JSON.parse(hit); if (asg.gas == null) { asg.id = id; asg.gas = i; asg.until = performance.now() + 10000; padInfo('次に、ブレーキにするボタンを押してください。'); }
  else if (id === asg.id && i !== asg.gas) { cfg.pads[id] = { gas: asg.gas, brake: i }; save(); asg = null; padPrev = ~0; padInfo('決まりました。'); }
}
const padInfo = (m) => { const n = pad.list().length; $('padMsg').textContent = m || (n ? `${n} 台つながっています。` : 'つながっていません。つないだら、どれかボタンを押してください。'); $('padSet').disabled = !n; $('padReset').hidden = !Object.keys(cfg.pads).length; };
$('padSet').onclick = () => { asg = { held: new Set([...pad.pressed()]), until: performance.now() + 10000 }; padInfo('アクセルにするボタンを押してください。'); }; $('padReset').onclick = () => { cfg.pads = {}; save(); padInfo('最初の設定に戻しました。'); };
addEventListener('gamepadconnected', () => { padInfo(); toast('コントローラーがつながりました', 1500); }); addEventListener('gamepaddisconnected', () => { padInfo(); if (screen === 'race' && mode === 'solo' && padOn && !pad.list().length) pause(); });
const any = (l) => l.some((k) => keys.has(k));
function input(p) { let st = p.st; if (any(LEFT)) st = -1; if (any(RIGHT)) st = any(LEFT) ? 0 : 1; if (touch.st) st = touch.st; const brake = any(BRK) || p.brake || touch.brake; return { st, brake, gas: any(GAS) || p.gas || touch.gas || cfg.auto && !(isTouch && padOn) && !brake }; }

// ---------------------------------------------------------------- 毎コマ
function step(inp) {
  const me = race.me; race.step(inp); if (me.hit) { me.hit = 0; snd.bump(); view.hitFx(); navigator.vibrate?.(30); }
  for (const o of [...race.cars, ...race.traffic.list]) if (o !== me && Math.abs(o.z - me.z) < 60) { const f = o.z > me.z; if (passed.get(o) === true && !f && !o.out) snd.pass(o.kind === 0); passed.set(o, f); }
  events();
}
function sendState() { const c = race.me; net.send('st', [raceId, race.frame, Math.round(c.z * 10) / 10, c.x, c.speed, c.psi, Math.round(c.sp), (c.brake ? 1 : 0) | (c.throttle ? 2 : 0) | (c.drift ? 4 : 0)]); }
function frame(now) {
  requestAnimationFrame(frame); const dt = Math.min(.25, (now - last) / 1000 || 0); last = now; clock += dt; const p = pads(), live = race && !(paused && mode === 'solo');
  if (race) {
    const inp = screen === 'race' ? input(p) : { st: 0, gas: mode === 'net' && cfg.auto, brake: false }, z0 = race.me.z; let al = 1;
    if (mode === 'net') {
      const ms = net.now() - t0; countdown = ms < 0 ? Math.ceil(-ms / 1000) : 0; if (countdown < lastBeep && countdown <= 3) { snd.beep(countdown === 0); } lastBeep = countdown;
      const want = Math.max(0, ms / (1000 / 60)); if (want - race.frame > 30) race.frame = Math.floor(want) - 1; let n = 0; while (race.frame + 1 <= want && n++ < 8) step(inp); al = Math.min(1, Math.max(0, want - race.frame));
      if (now - sendT > 66) { sendT = now; sendState(); }
      for (const c of race.cars) if (c.ctl === 'net' && !c.out && ms > 8000 && now - (c.seen ?? 0) > 8000) { race.knock(c); race.judge(); events(); }
    } else if (live) { acc += dt * 60; let n = 0; while (acc >= 1 && n++ < 8) { step(inp); acc--; } if (acc > 1) acc = 0; al = acc; } else al = 1;
    const cars = race.cars.filter((c) => !(race.state === 'free' && c !== race.me && c.ctl === 'ai')); for (const c of cars) { c.rz = c.pz + (c.z - c.pz) * al; c.rx = c.px + (c.x - c.px) * al; }
    const me = race.me, back = 1 - al; for (const o of race.traffic.list) o.rz = o.z - o.speed / 256 * back;
    view.world({ z: me.rz, x: me.rx, cars, traffic: race.traffic.list, me, t: clock, dz: live ? me.z - z0 : 0 }); view.hud(race, { showMap: cfg.map, t: clock });
    if (countdown) view.big(countdown > 3 ? 'READY' : String(countdown)); else if (mode === 'net' && race.frame < 50) view.big('GO!');
    else if (ended === 1 || (ended === 2 && mode === 'net')) { const w = race.state === 'won'; view.big(w ? 'YOU WIN!' : race.n > 2 ? 'P' + race.place + '/' + race.n : 'YOU LOSE', mode === 'net' && ended === 2 ? 'II : MENU' : '', w ? '#ffd27a' : '#ff8a7a'); }
    if (race.state === 'free' && screen === 'race') { if (!isTouch) { const { W, hz } = view; text(view.g, 'ENTER : NEXT BATTLE', W / 2, hz - 20, 1, '#fff', .5); } }
    if (live && screen === 'race') snd.update(race, dt); else if (screen !== 'race') snd.quiet();
  } else {
    demoZ += dt * 210; view.world({ z: demoZ, x: 0, t: clock, dz: dt * 210 }); if (screen === 'title') view.title(); else { view.g.fillStyle = 'rgba(8,6,18,.45)'; view.g.fillRect(0, 0, view.W, view.H); }
    if (screen === 'garage') { View.turn($('turn'), cfg.model, cfg.paint, clock); snd.garage(cfg.model, dt); }
  }
}
addEventListener('resize', () => view.resize()); new ResizeObserver(() => view.resize()).observe($('game'));
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (screen === 'race' && mode === 'solo') pause(); snd.ctx?.suspend(); } else { last = performance.now(); snd.ctx?.resume(); } });
await loadArt(); const q = new URLSearchParams(location.search).get('room'); show(q ? 'multi' : 'title'); if (q) { $('code').value = q.toUpperCase().slice(0, 5); $('mMsg').textContent = '名前を入れて「入る」を押すと、部屋に入ります。'; }
requestAnimationFrame(frame);
window.__gb = { get race() { return race; }, net, view, cfg, get screen() { return screen; } };          // テスト用
