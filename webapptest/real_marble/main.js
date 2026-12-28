import * as THREE from 'three';
import { World, RADIUS, STEP } from './physics.js';
import { Course, Danger } from './kit.js';
import { stages } from './stages.js';
import { boardVert, boardFrag, glassVert, glassFrag } from './shaders.js';
import { LENGTHS } from './audio/lengths.js';

const TEST = new URLSearchParams(location.search).has('test');
const $ = id => document.getElementById(id);
const store = { get: (k, d) => { try { return localStorage.getItem('realmarble.' + k) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('realmarble.' + k, v); } catch { } } };
const lin = c => new THREE.Vector3(...c.map(x => x ** 2.2));

// ---- picture -------------------------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: true, alpha: true, powerPreference: 'high-performance' });
THREE.ColorManagement.enabled = false; renderer.setClearColor(0, 0); renderer.outputColorSpace = THREE.LinearSRGBColorSpace;   // the shaders encode by themselves
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(36, 1, 0.05, 10);
const shared = { uMarble: { value: new THREE.Vector4(0, 100, 0, RADIUS) }, uEye: { value: new THREE.Vector3() }, uSun: { value: new THREE.Vector3(-.38, .82, -.43).normalize() } };
// Stage space has z away from the player; the shaders mirror it, which turns every face round.
const newBoard = (color, grid, own) => new THREE.ShaderMaterial({ vertexShader: boardVert, fragmentShader: boardFrag, side: THREE.BackSide, uniforms: { ...shared, uTint: { value: lin(color) }, uGrid: { value: grid ? 1 : 0 }, uOwn: { value: own ? 1 : 0 } } });
const boards = new Map();
function board(color, grid = false, own = false) {
  const key = [color, grid, own].join(); let m = boards.get(key);
  if (!m) boards.set(key, m = newBoard(color, grid, own));
  return m;
}
const put = (geometry, material, parent = scene) => { const m = new THREE.Mesh(geometry, material); m.frustumCulled = false; parent.add(m); return m; };
const cube = new THREE.BoxGeometry(1, 1, 1), rod = new THREE.CylinderGeometry(.5, .5, 1, 24), sphere = new THREE.SphereGeometry(1, 48, 32);
const glassOf = (a, b, c, absorb) => {
  const u = { uMarble: { value: new THREE.Vector4(0, 100, 0, RADIUS) }, uEye: shared.uEye, uSun: shared.uSun, uRot: { value: new THREE.Matrix3() }, uCrack: { value: 0 }, uFloor: { value: new THREE.Vector4() }, uFloorTint: { value: new THREE.Vector3() }, uA: { value: a }, uB: { value: b }, uC: { value: c }, uAbsorb: { value: new THREE.Vector3(...absorb) } };
  return { u, material: new THREE.ShaderMaterial({ vertexShader: glassVert, fragmentShader: glassFrag, side: THREE.BackSide, uniforms: u }) };
};
const mine = glassOf(lin([.93, .94, .90]), lin([.98, .70, .06]), lin([.30, .72, .95]), [.89, .107, .003]), glass = mine.u, marble = put(sphere, mine.material);
function showMarble(u, ball, visible) {
  const p = ball.position; u.uMarble.value.set(p[0], visible ? p[1] : 100, p[2], RADIUS); u.uRot.value.setFromMatrix4(M.makeRotationFromQuaternion(Q.set(...ball.q)));
  const f = course.floors.find(f => p[0] >= f.rect[0] && p[2] >= f.rect[1] && p[0] <= f.rect[2] && p[2] <= f.rect[3]);
  if (f) { u.uFloor.value.set(...f.rect); u.uFloorTint.value.copy(f.lin); }
}

// ---- one course ---------------------------------------------------------------------------------------------
const world = new World(); let course, group, edges = [];
function heightAt(x, z) { let y = 0; for (const f of course.floors) if (x >= f.rect[0] && z >= f.rect[1] && x <= f.rect[2] && z <= f.rect[3]) y = Math.max(y, f.height(x, z)); return y; }
function loadCourse(info, expert) {
  if (group) { scene.remove(group); group.traverse(o => { if (o.userData.own) o.geometry.dispose(); }); for (const r of course.rivals) r.glass.material.dispose(); for (const t of course.tiles) t.view.material.dispose(); }
  course = new Course(info, expert); world.load(course); group = new THREE.Group(); scene.add(group); edges = [];
  const add = (geometry, material, at, size) => { const m = put(geometry, material, group); if (at) m.position.set(...at); if (size) m.scale.set(...size); return m; };
  for (const f of course.floors) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(f.mesh.v.flat(), 3)); g.setIndex(f.mesh.t); g.computeVertexNormals();
    add(g, board(f.color, true)).userData.own = true; f.lin = lin(f.color);
    const y = Math.max(...f.mesh.v.map(v => v[1])); for (const x of [f.rect[0], f.rect[2]]) for (const z of [f.rect[1], f.rect[3]]) edges.push(new THREE.Vector3(x, y + .03, -z));
  }
  for (const x of [-.54, .54]) edges.push(new THREE.Vector3(x, -.02, .54));
  for (const b of course.boxes) {
    const w = b.proud ? .001 : 0;   // see OverlapCheck in the Unity project
    b.view = add(cube, board(b.color, b.grid || b.own, b.own), b.at, [b.size[0] + w, b.size[1], b.size[2] + w]);
    if (b.hub) add(rod, board(b.hub), b.at, [.035, b.size[1] * 1.4, .035]);
  }
  for (const t of course.tiles) { t.view = add(cube, newBoard(t.color, true, true), t.at, t.size); t.on = lin(t.color); t.warn = lin(Danger); }
  for (const b of course.bumpers) { const [x, y, z] = b.foot; b.view = add(rod, board([1.3, .35, .75]), [x, y + .0225, z], [.042, .045, .042]); add(rod, board([1.3, 1.3, 1.3]), [x, y + .048, z], [.0315, .008, .0315]); }
  for (const w of course.winds) w.arrows = [0, 1, 2].map(() => { const a = add(cube, board([.2, 1.1, 1.3]), null, [.05, .0015, .008]); a.rotation.y = Math.atan2(-w.push[2], w.push[0]); return a; });
  for (const r of course.rivals) { r.glass = glassOf(lin([.9, .05, .05]), lin([.5, .02, .05]), lin([1, .25, .05]), [5.7, 8.2, 6.9]); r.view = add(sphere, r.glass.material); }
  const white = board([1.1, 1.1, 1.1]), black = board([.05, .05, .08]);
  for (const { at: [x, y, z], dir } of course.flags) {
    add(rod, white, [x, y / 2 + .075, z], [.006, y + .15, .006]); edges.push(new THREE.Vector3(x + dir * .08, y + .155, -z));
    for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) add(cube, (i + j) % 2 ? black : white, [x + dir * (.01 + i * .013), y + .1 + j * .013, z], [.013, .013, .002]);
  }
  resize();
}
function showCourse(dt) {
  for (const b of course.boxes) { if (b.swing) b.view.position.set(...b.body.c.map(x => x / 10)); if (b.spin) b.view.rotation.y = b.body.angle; }
  for (const t of course.tiles) {
    const b = t.body; if (!(t.view.visible = b.solid)) continue;
    // Before it goes the tile blushes once, softly; no flashing.
    const k = Math.max(0, Math.min(1, (b.part / t.share - .6) / .4)); t.view.material.uniforms.uTint.value.copy(t.on).lerp(t.warn, .75 * k * k * (3 - 2 * k));
    const grow = Math.max(.01, Math.min(1, b.part * t.period * 6)); t.view.scale.set(t.size[0] * grow, .016, t.size[2] * grow);
  }
  for (const b of course.bumpers) { b.body.squash *= Math.exp(-dt * 10); const w = .042 + .013 * b.body.squash; b.view.scale.set(w, .045, w); }
  for (const w of course.winds) {
    const l = Math.hypot(...w.push), dx = w.push[0] / l, dz = w.push[2] / l, span = Math.abs(dx) * w.area[2] + Math.abs(dz) * w.area[3];
    w.arrows.forEach((a, i) => { const t = (i / 3 + now * .6) % 1 - .5, x = w.area[0] + w.area[2] / 2 + dx * t * span * .9, z = w.area[1] + w.area[3] / 2 + dz * t * span * .9; a.position.set(x, heightAt(x, z) + .001, z); });
  }
  for (const r of course.rivals) { r.view.visible = r.body.down <= 0; showMarble(r.glass.u, r.body, r.view.visible); }
}

// Stars and splinters are ordinary three.js objects: z is mirrored by hand.
const starShape = new THREE.Shape(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5, r = i % 2 ? .45 : 1; starShape[i ? 'lineTo' : 'moveTo'](Math.sin(a) * r, Math.cos(a) * r); }
const stars = Array.from({ length: 5 }, () => { const m = put(new THREE.ShapeGeometry(starShape), new THREE.MeshBasicMaterial({ color: 0xffcf2e, side: THREE.DoubleSide })); m.visible = false; return m; });
let dizzyAge = 9;
const CHIPS = 90, chips = new THREE.InstancedMesh(cube, new THREE.MeshBasicMaterial(), CHIPS); chips.frustumCulled = false; chips.visible = false; scene.add(chips);
const chip = Array.from({ length: CHIPS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), s: 0 })); let chipAge = 9;
function burst(at, colors, speed) {
  chipAge = 0; chips.visible = true;
  chip.forEach((c, i) => {
    c.p.set(at[0], at[1], -at[2]); c.v.randomDirection().multiplyScalar(speed * (.3 + Math.random())); c.v.y = Math.abs(c.v.y) + speed * .5;
    c.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6); c.s = .003 + Math.random() * .006; chips.setColorAt(i, new THREE.Color(colors[i % colors.length]));
  }); chips.instanceColor.needsUpdate = true;
}
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3();
function effects(dt) {
  if ((chipAge += dt) < 1.6) {
    chip.forEach((c, i) => { c.v.y -= 2.2 * dt; c.p.addScaledVector(c.v, dt); c.r.x += 9 * dt; c.r.y += 7 * dt; chips.setMatrixAt(i, M.compose(c.p, Q.setFromEuler(c.r), V.setScalar(c.s * Math.min(1, (1.6 - chipAge) * 2)))); });
    chips.instanceMatrix.needsUpdate = true;
  } else chips.visible = false;
  dizzyAge += dt; const on = dizzyAge < 2.2, grow = Math.min(1, dizzyAge / .15, (2.2 - dizzyAge) / .4), p = world.position;
  stars.forEach((s, i) => {
    if (!(s.visible = on)) return;
    const a = dizzyAge * 5.5 + i * 2 * Math.PI / 5;
    s.position.set(p[0] + Math.cos(a) * .028 * grow, p[1] + .038 + .005 * Math.sin(a + dizzyAge * 3), -p[2] + Math.sin(a) * .028 * grow);
    s.quaternion.copy(camera.quaternion); s.rotateZ(dizzyAge * 3.5 + i); s.scale.setScalar(.009 * Math.max(grow, .001));
  });
}

// ---- camera: the whole course while waiting, closer behind the marble while rolling -----------------------
const LOOK = new THREE.Vector3(0, .73, 1.02).normalize();
let whole = 2, near = 0, target = new THREE.Vector3(0, .22, 0), follow = store.get('view', 'near') === 'near';
function aim(at, distance) { camera.position.copy(at).addScaledVector(LOOK, distance); camera.lookAt(at); camera.updateMatrixWorld(); }
function resize() {
  const w = innerWidth, h = innerHeight; renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.clearViewOffset(); camera.updateProjectionMatrix();
  let lo = .5, hi = 8;   // nearest distance at which every corner is on the screen
  for (let i = 0; i < 20; i++) { const d = (lo + hi) / 2; aim(new THREE.Vector3(0, .22, 0), d); edges.every(c => { V.copy(c).project(camera); return Math.abs(V.x) < .97 && V.y < (w > h ? .95 : .72) && V.y > -.98; }) ? hi = d : lo = d; }
  whole = hi;
  if (h > w) camera.setViewOffset(w, h, 0, h * .08, w, h);   // upright: leave room for the thumb below
}
addEventListener('resize', resize);
function moveCamera(dt) {
  near += ((follow && (state === 'run' || state === 'broken') ? 1 : 0) - near) * (1 - Math.exp(-dt * 2.5));
  const p = world.position, v = world.velocity;
  V.set(p[0] + v[0] * .25, p[1], -(p[2] + v[2] * .25)).lerp(new THREE.Vector3(0, .22, 0), 1 - near);
  target.lerp(V, 1 - Math.exp(-dt * 5)); aim(target, whole * (1 - .5 * near)); shared.uEye.value.copy(camera.position); shared.uEye.value.z *= -1;
}

// ---- sound -----------------------------------------------------------------------------------------------
let ac, music, musicGain, rollGain, roll, wanted = -1; const clips = {}, raw = {}, songs = new Map();
const names = ['bump', 'checkpoint', 'clear', 'clink0', 'clink1', 'clink2', 'crack', 'dizzy', 'roll', 'shatter', 'start', 'tick', 'timeup'];
const fetchRaw = async url => { const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status); return r.arrayBuffer(); };
const loading = Promise.all(names.map(async n => { raw[n] = await fetchRaw(`audio/${n}.wav`); }));
let quiet = store.get('mute', '0') === '1';
const songFile = i => { if (!songs.has(i)) songs.set(i, fetchRaw(`audio/bgm_${i < 6 ? 'stage' + (i + 1) : 'ending'}.m4a`).catch(e => { songs.delete(i); throw e; })); return songs.get(i); };
async function openSound() {
  if (ac) { ac.resume(); return; }
  ac = new (window.AudioContext || window.webkitAudioContext)(); ac.resume();   // inside the tap, or iOS stays silent
  musicGain = ac.createGain(); musicGain.gain.value = quiet ? 0 : .38; musicGain.connect(ac.destination);
  await Promise.all(names.map(async n => { clips[n] = await ac.decodeAudioData(raw[n]); }));
  rollGain = ac.createGain(); rollGain.gain.value = 0; rollGain.connect(ac.destination);
  roll = ac.createBufferSource(); roll.buffer = clips.roll; roll.loop = true; roll.connect(rollGain); roll.start();
}
function play(n, volume = 1) { if (!clips[n]) return; const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = clips[n]; g.gain.value = volume; s.connect(g).connect(ac.destination); s.start(); }
// Only the song that is playing is kept decoded; the next one is fetched ahead.
async function playMusic(i) {
  if (!ac || (wanted === i && music)) return; stopMusic(); wanted = i;
  try {
    const buffer = await ac.decodeAudioData((await songFile(i)).slice(0)); if (wanted !== i || music) return;
    music = ac.createBufferSource(); music.buffer = buffer; music.loop = true; music.loopStart = .25; music.loopEnd = .25 + LENGTHS[i]; music.connect(musicGain); music.start(0, .5);
    if (i < 6) songFile(i + 1).catch(() => { });
  } catch (e) { console.warn('music', e); }
}
function stopMusic() { wanted = -1; music?.stop(); music = null; }

// ---- finger, mouse, trackball ------------------------------------------------------------------------------
const fingers = new Map(); let pending = [0, 0], rate = [0, 0], sens = Number(store.get('sens', 1)) || 1;
const TOUCH = .75 / 1000, MOUSE = .45 / 1000;   // m/s asked for, per pixel/s
const cv = $('c'), feed = (dx, dy, gain) => { pending[0] += dx * gain * sens; pending[1] -= dy * gain * sens; };
cv.addEventListener('pointerdown', e => {
  ac?.resume(); e.preventDefault();
  if (e.pointerType === 'mouse') { if (!menuOpen()) cv.requestPointerLock?.(); return; }
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
});
addEventListener('pointermove', e => {
  if (e.pointerType === 'mouse') { if (document.pointerLockElement === cv) feed(e.movementX, e.movementY, MOUSE); return; }
  const f = fingers.get(e.pointerId); if (!f) return;
  feed(e.clientX - f[0], e.clientY - f[1], TOUCH); f[0] = e.clientX; f[1] = e.clientY;
});
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => fingers.delete(e.pointerId));
for (const n of ['touchstart', 'touchmove']) cv.addEventListener(n, e => e.preventDefault(), { passive: false });
addEventListener('gesturestart', e => e.preventDefault()); addEventListener('contextmenu', e => e.preventDefault());
function readInput(dt) {
  // A lifted finger leaves the "ball" spinning for a moment, as a real trackball does.
  const spinning = !fingers.size && document.pointerLockElement !== cv && !pending[0] && !pending[1];
  const k = Math.exp(-dt / (spinning ? .28 : .05));
  rate = rate.map((r, i) => spinning ? r * k : pending[i] / dt * (1 - k) + r * k); pending = [0, 0];
}

// ---- rules ---------------------------------------------------------------------------------------------------
// ARCADE: the clock is the only life and carries over. EXPERT: the same on mirrored, slippery courses. FAMILY: more time, any stage, no cracks.
const KINDS = { arcade: { name: 'ARCADE', pace: .36 }, expert: { name: 'EXPERT', pace: .4 }, family: { name: 'FAMILY', pace: .24 } };
let kind = store.get('mode', 'arcade'), first = 0; if (!KINDS[kind]) kind = 'arcade';
const expertOpen = () => store.get('arcade.run', null) !== null || TEST; if (kind === 'expert' && !expertOpen()) kind = 'arcade';
let state = 'title', stage = 0, left = 0, used = 0, stateTime = 0, reached = 0, breaks = 0, cracked = false, crackedAt = 0, breakNow = false, msgUntil = 0, now = 0, paused = false;
const run = { time: 0, score: 0, breaks: 0, full: true };
const say = (t, s) => { $('msg').textContent = t; msgUntil = now + s; };
const enter = s => { state = s; stateTime = 0; breakNow = false; };
const mend = () => { cracked = false; glass.uCrack.value = 0; dizzyAge = 9; };
const show = id => { for (const p of ['title', 'result', 'pause']) $(p).hidden = p !== id; if (id) document.exitPointerLock?.(); };
const menuOpen = () => ['title', 'result', 'pause'].some(p => !$(p).hidden);
const parOf = s => kind === 'expert' ? s.par * 1.15 : s.par, timeOf = s => kind === 'expert' ? s.expertTime : Math.round(s.time * (kind === 'family' ? 1.5 : .8));
const rank = over => over <= 1 ? ['S', '#ffd040'] : over <= 1.4 ? ['A', '#ff8a7c'] : over <= 2 ? ['B', '#7fd0ff'] : ['C', '#9cf39c'];
const best = (key, value, lower) => { const old = store.get(key, null), better = old === null || (lower ? value < old : value > old); if (better) store.set(key, value); return [better ? value : Number(old), better]; };
function newRun(from = 0) { Object.assign(run, { time: 0, score: 0, breaks: 0, full: from === 0 }); open(from, 0); }
function open(i, bonus) {
  stage = i; const s = stages[i]; world.pace = KINDS[kind].pace; loadCourse(s, kind === 'expert'); world.hold(false);
  left = timeOf(s) + bonus; used = reached = breaks = 0; mend(); rate = [0, 0]; pending = [0, 0]; paused = false;
  show(null); enter('ready'); playMusic(s.track); say(`STAGE ${i + 1}  ${s.name}\n${KINDS[kind].name}\n指でなぞってスタート`, 1e9);
}
world.onBump = () => play('bump');
world.onCrushed = () => { if (state === 'run') { breakNow = true; say('CRUNCH!', .9); } };
world.onRivalFell = () => { if (state === 'run') { left += 3; play('checkpoint'); say('+3 SEC', 1.2); } };
world.onHit = (speed, n, base) => {
  if (state !== 'run') return;
  if (speed > .06) play('clink' + Math.floor(Math.random() * 3), Math.min(1, speed / 1.1));
  if (base || (n[1] > .5 && speed > 1.6)) { breakNow = true; return; }
  if (n[1] <= .5 || speed <= 1.25) return;
  if (kind === 'family') { if (dizzyAge > 2.2) { dizzyAge = 0; play('dizzy', .45); } return; }
  if (!cracked) { cracked = true; crackedAt = used; play('crack'); play('dizzy', .45); dizzyAge = 0; world.stun = .5; say('CRACKED!', .9); }
  else if (used - crackedAt > .35) breakNow = true;
};
function results(title, [r, color], rows, next) {
  $('rt').textContent = title; $('rank').textContent = r; $('rank').style.color = color; $('again').textContent = next; $('menu').hidden = state === 'ending';
  $('rows').replaceChildren(...rows.flatMap(([k, v]) => { const a = document.createElement('dt'), b = document.createElement('dd'); a.textContent = k; b.textContent = v; return [a, b]; })); show('result');
}
const number = x => Math.round(x).toLocaleString('en');
function finish(p) {
  enter('clear'); $('msg').textContent = ''; stopMusic(); play('clear'); world.hold(false); confetti([p[0], p[1] + .05, p[2]]);
  const [time, record] = best(`${kind}.stage${stage + 1}`, used, true), score = 1000 * (stage + 1) + Math.round(left) * 100 + (breaks ? 0 : 2000);
  run.time += used; run.score += score; run.breaks += breaks;
  const r = rank(Math.max(used / parOf(stages[stage]) + breaks * .2, breaks ? 1.01 : 0));
  after(900, () => results(`STAGE ${stage + 1} CLEAR!`, r, [['TIME', used.toFixed(1) + ' s' + (record ? ' NEW!' : '')], ['BEST', time.toFixed(1) + ' s'], ['BROKEN', breaks || '0 PERFECT'], ['TIME LEFT', '+' + Math.round(left) + ' s'], ['SCORE', number(run.score)]], stage < 5 ? '次の面へ' : 'つづける'));
}
function ending() {
  enter('ending'); playMusic(6); const opened = kind === 'arcade' && run.full && store.get('arcade.run', null) === null; let line = '-';
  if (run.full) line = best(kind + '.run', run.time, true)[0].toFixed(1) + ' s';
  const high = kind === 'family' ? run.score : best(kind + '.high', run.score, false)[0];
  results(kind === 'expert' ? 'MARBLE MASTER!' : 'ALL STAGES CLEAR!', run.full ? rank(run.time / stages.reduce((a, s) => a + parOf(s), 0) + run.breaks * .05) : ['', ''],
    [['TOTAL TIME', run.time.toFixed(1) + ' s'], ['BEST RUN', line], ['BROKEN', run.breaks], ['SCORE', number(run.score)], ...(kind === 'family' ? [] : [['HIGH SCORE', number(high)]])], opened ? 'EXPERT が開きました！' : 'タイトルへ');
}
function timeUp() {
  $('msg').textContent = ''; world.hold(state === 'broken'); stopMusic(); play('timeup'); enter('over');
  if (kind === 'family') { results('TIME UP', ['', ''], [['CHECKPOINT', `${reached} / ${course.checkpoints.length - 1}`]], 'もう一度'); return; }
  const score = run.score + reached * 100, [high, record] = best(kind + '.high', score, false);
  results('GAME OVER', ['', ''], [['STAGE', `${stage + 1}  ${stages[stage].name}`], ['TOTAL TIME', (run.time + used).toFixed(1) + ' s'], ['BROKEN', run.breaks + breaks], ['SCORE', number(score)], ['HIGH SCORE', number(high) + (record ? ' NEW!' : '')]], 'もう一度');
}
const goOn = () => { if (state === 'clear') { if (stage < 5) open(stage + 1, kind === 'family' ? 0 : left); else ending(); } else if (state === 'ending') toTitle(); else if (kind === 'family') { run.full = false; open(stage, 0); } else newRun(); };
function toTitle() { stopMusic(); $('msg').textContent = ''; paused = false; enter('title'); loadCourse(stages[kind === 'family' ? first : 0], kind === 'expert'); world.hold(false); label(); show('title'); }
let waiting = null; const after = (ms, f) => { waiting = [ms / 1000, f]; };
const confetti = at => burst(at, [0xffd040, 0xff5a6e, 0x59d8ff, 0x8cff8c], .5);
let nextConfetti = 0;
function rules(dt) {
  stateTime += dt; if (waiting && (waiting[0] -= dt) <= 0) { const f = waiting[1]; waiting = null; f(); }
  if (state === 'ready' && stateTime > .4 && Math.hypot(...rate) > .03) { world.held = false; enter('run'); play('start'); say('GO!', 1); }
  if (state === 'ending' && now > nextConfetti) { nextConfetti = now + 1.8; confetti([Math.random() * .8 - .4, .6, Math.random() * .6 - .2]); }
  if (state === 'run' || state === 'broken') {
    const before = left; used += dt; left = Math.max(0, left - dt);
    if (left < 10 && Math.ceil(before) !== Math.ceil(left)) play('tick');
    if (!left) { timeUp(); return; }
  }
  if (cracked) glass.uCrack.value = Math.min(1, glass.uCrack.value + dt * 7);
  const p = world.position, goals = course.checkpoints;
  if (state === 'run') {
    if (breakNow || p[1] < -.1) { breaks++; mend(); world.hold(true); enter('broken'); play('shatter'); burst(p, [0x7fc8ff, 0xd2f2ff, 0xffffff, 0x4c9cff], .35); return; }
    for (let i = goals.length - 1; i > reached; i--) {
      const c = goals[i];
      if (!world.grounded || Math.abs(p[0] - c[0]) > .075 || Math.abs(p[2] - c[2]) > .075 || Math.abs(p[1] - c[1] - RADIUS) > .015) continue;
      reached = i; const last = i === goals.length - 1;
      if (cracked && used - crackedAt > .35 && !last) mend();
      if (last) finish(p); else play('checkpoint', .5);
      break;
    }
  } else if (state === 'broken' && stateTime > 1.1) respawn();
}
function respawn() { world.put(course.checkpoints[reached]); rate = [0, 0]; enter('run'); }

// ---- frame ---------------------------------------------------------------------------------------------------
let last = 0, rest = 0;
function frame(dt) {
  if (paused) { renderer.render(scene, camera); return; }
  now += dt; readInput(dt);
  for (rest += dt; rest >= STEP; rest -= STEP) { if (state === 'run') world.drive(rate, STEP); world.step(); }
  rules(dt); moveCamera(dt); effects(dt);
  const shown = !world.hidden; marble.visible = shown; showMarble(glass, world.ball, shown); shared.uMarble.value.copy(glass.uMarble.value); showCourse(dt);
  if (roll) { const s = world.grounded && state === 'run' ? world.speed : 0; rollGain.gain.setTargetAtTime(Math.min(1, s / .9) * .6, ac.currentTime, .05); roll.playbackRate.setTargetAtTime(.65 + Math.min(s, 2) * .6, ac.currentTime, .05); }
  $('clock').textContent = ['title', 'clear', 'over', 'ending'].includes(state) ? '' : left.toFixed(1); $('clock').style.color = left < 10 ? '#ff6a5a' : '#fff';
  if (now > msgUntil) $('msg').textContent = '';
  if (!window.rmBlind) renderer.render(scene, camera);
}
function loop(t) { const dt = Math.min(.1, (t - last) / 1000); last = t; if (dt > 0 && !window.rmTest) frame(dt); requestAnimationFrame(loop); }
document.addEventListener('visibilitychange', () => { if (document.hidden) { ac?.suspend(); if (state === 'run' || state === 'broken') pause(); } else { ac?.resume(); last = performance.now(); } });

// ---- buttons -------------------------------------------------------------------------------------------------
function pause() { paused = true; pending = [0, 0]; $('restart').hidden = kind !== 'family'; $('point').hidden = state !== 'run'; show('pause'); }
function label() {
  $('view').textContent = follow ? '全体' : '近く'; $('mute').style.opacity = quiet ? .45 : 1; $('sens').value = sens; $('sensv').textContent = sens.toFixed(2);
  for (const b of $('kinds').children) { const k = b.dataset.kind; b.classList.toggle('on', k === kind); b.disabled = k === 'expert' && !expertOpen(); b.textContent = KINDS[k].name + (b.disabled ? ' 🔒' : ''); }
  $('about').textContent = { arcade: '残り時間が命。余った時間は次の面へ。', expert: '左右反転、滑る床、増えた黒いビー玉。', family: '時間は長め。何度でも、好きな面から。' }[kind] + (kind === 'arcade' && !expertOpen() ? '（全面クリアで EXPERT が開きます）' : '');
  $('stages').hidden = kind !== 'family'; [...$('stages').children].forEach((b, i) => b.classList.toggle('on', i === first));
}
stages.forEach((s, i) => { const b = document.createElement('button'); b.textContent = i + 1; b.title = s.name; b.onclick = () => { first = i; toTitle(); }; $('stages').append(b); });
for (const b of $('kinds').children) b.onclick = () => { kind = b.dataset.kind; store.set('mode', kind); toTitle(); };
$('view').onclick = () => { follow = !follow; store.set('view', follow ? 'near' : 'whole'); label(); };
$('mute').onclick = () => { quiet = !quiet; store.set('mute', quiet ? 1 : 0); if (musicGain) musicGain.gain.value = quiet ? 0 : .38; label(); };
$('back').onclick = () => { if (['ready', 'run', 'broken'].includes(state)) pause(); };
$('sens').oninput = e => { sens = Number(e.target.value); store.set('sens', sens); label(); };
$('again').onclick = () => { ac?.resume(); goOn(); }; $('quit').onclick = $('menu').onclick = () => { waiting = null; toTitle(); };
$('resume').onclick = () => { ac?.resume(); paused = false; rate = [0, 0]; show(null); };
$('point').onclick = () => { paused = false; show(null); respawn(); }; $('restart').onclick = () => { run.full = false; open(stage, 0); };
$('pc').hidden = !matchMedia('(pointer: fine)').matches;
$('start').disabled = true;
loading.then(() => { $('start').textContent = 'スタート'; $('start').disabled = false; songFile(0).catch(() => { }); }, e => { $('start').textContent = '読み込みに失敗しました'; console.error(e); });
$('start').onclick = async () => { $('start').disabled = true; try { await openSound(); } catch (e) { console.error('sound', e); } $('start').disabled = false; newRun(kind === 'family' ? first : 0); };
toTitle();
if (TEST) window.rm = { world, stages, frame, open, setKind: k => { kind = k; }, rate: r => { rate = r; }, get course() { return course; }, get state() { return state; }, get used() { return used; }, get left() { return left; }, set left(x) { left = x; }, get stage() { return stage; }, get rateNow() { return rate; }, get draws() { return renderer.info.render; } };
requestAnimationFrame(t => { last = t; loop(t); });
