// グリーンモレイの水槽（使う人が撮った水族館の写真から再現）
// 長さはメートル。+Y が上、水槽の床の上の面が y = 0、前のガラスが +Z 側。
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadFish, createFish } from './kit/fish-kit.js';   // fish-kit の写し（このフォルダだけで動くように）

const msg = document.getElementById('msg');
window.addEventListener('error', (e) => { msg.textContent = 'エラー: ' + e.message; });
window.addEventListener('unhandledrejection', (e) => { msg.textContent = 'エラー: ' + (e.reason && e.reason.message || e.reason); });

// ---- 水槽の大きさ ----
const W = 2.2;      // 横幅（写真：体長 1.3m ほどのウツボが曲がって横幅の 6 割ほど）
const D = 0.72;     // 奥行き
const H = 0.74;     // 水の深さ
const X0 = -W / 2, X1 = W / 2, Z0 = -D / 2, Z1 = D / 2;

// ---- three.js の基本 ----
// 画質：'hi' 高画質 / 'lo' 軽量（水面の映り込みなし・影を軽く・岩を粗く・画面の細かさを 1 倍に）
// lite.html は軽量で固定から始まる。ふちのなめらか処理は途中で変えられないので、スマホと lite.html だけ切っておく
const LITE = !!window.TANK_LITE;
const COARSE = matchMedia('(pointer: coarse)').matches;
// 3D の画面が作れないとき（ブラウザが止めているときなど）は、わけを画面に出す
const NO_GL = 'この画面では 3D を表示できません。ブラウザを完全に終了して開き直してください（直らなければパソコン・スマホを再起動）。';
let renderer;
try { renderer = new THREE.WebGLRenderer({ antialias: !LITE && !COARSE }); }
catch (e) { document.getElementById('msg').textContent = NO_GL; throw e; }
// 表示の途中で 3D が止まったとき（グラフィックの不調など）も知らせる
renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); document.getElementById('msg').textContent = '3D の表示が止まりました。ページを読み直してください。'; });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = LITE ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b1230);
const WATER = new THREE.Color(0x0b1c8a);
scene.fog = new THREE.FogExp2(WATER, 0.18);

const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.02, 30);
const HOME_POS = new THREE.Vector3(0, 0.50, 2.45);
const HOME_TARGET = new THREE.Vector3(0, 0.40, 0);
camera.position.copy(HOME_POS);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(HOME_TARGET);
controls.enableDamping = true;
controls.minDistance = 0.9;
controls.maxDistance = 3.2;
controls.minPolarAngle = Math.PI * 0.30;
controls.maxPolarAngle = Math.PI * 0.56;
// スマホの縦画面など横に狭いときは、水槽の横幅（左右の板まで）がちょうど入るまで下がる
const HOME_DIST0 = HOME_POS.distanceTo(HOME_TARGET);
let viewIsHome = true;
controls.addEventListener('start', () => { viewIsHome = false; });
function fitView(moveCamera) {
  const halfW = W / 2 + 0.12 + 0.04;                          // 水槽の半分の幅 + 左右の板 + すこし余白
  const front = D / 2 + 0.05;                                 // 前の面（台の前）
  const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
  const need = halfW / tanH + front;                          // 横幅が入るカメラの奥行き
  const k = Math.max(1, need / HOME_POS.z);
  const pos = HOME_POS.clone().sub(HOME_TARGET).multiplyScalar(k).add(HOME_TARGET);
  controls.maxDistance = Math.max(3.2, pos.distanceTo(HOME_TARGET) * 1.15);
  if (moveCamera) { camera.position.copy(pos); controls.target.copy(HOME_TARGET); controls.update(); viewIsHome = true; }
}
fitView(true);
controls.minAzimuthAngle = -0.75;
controls.maxAzimuthAngle = 0.75;
controls.enablePan = false;
controls.update();

// ---- 光 ----
// 写真：水槽の上に透明な筒に入った白い蛍光灯、そのまわりに青い LED。水の中は全体に青く、上からの白い光で底と魚が明るい
scene.add(new THREE.HemisphereLight(0x9cbcff, 0x1a2a70, 1.3));
const hemi = scene.children[scene.children.length - 1];
const sun = new THREE.DirectionalLight(0xf2f7ff, 2.6);
sun.position.set(0.25, 3.0, 0.9);
sun.target.position.set(0, 0, 0);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -1.2, right: 1.2, top: 0.8, bottom: -0.8, near: 1, far: 5 });
sun.shadow.bias = -0.0004;
sun.shadow.radius = 4;
scene.add(sun, sun.target);
const blue = new THREE.PointLight(0x3348ff, 0.8, 3, 1.5);
blue.position.set(0, H + 0.12, 0);
scene.add(blue);
const front = new THREE.DirectionalLight(0xe4ecff, 1.5);
front.position.set(0, 0.6, 3);
scene.add(front);

// ---- 小さなノイズ（岩・床の模様に使う） ----
function hash3(x, y, z) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const s = (t) => t * t * (3 - 2 * t);
  const u = s(xf), v = s(yf), w = s(zf);
  let r = 0;
  for (let dz = 0; dz < 2; dz++) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
    const k = hash3(xi + dx, yi + dy, zi + dz);
    r += k * (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
  }
  return r * 2 - 1;
}
function fbm(x, y, z, oct = 4) {
  let a = 0.5, f = 1, r = 0;
  for (let i = 0; i < oct; i++) { r += a * vnoise(x * f, y * f, z * f); a *= 0.5; f *= 2.03; }
  return r;
}
function worley(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let best = 9;
  for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const cx = xi + dx, cy = yi + dy, cz = zi + dz;
    const px = cx + hash3(cx, cy, cz), py = cy + hash3(cy, cz, cx), pz = cz + hash3(cz, cx, cy);
    const d = (px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}
const sstep = (a, b, t) => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };

// ---- 穴だらけの赤茶色の岩（写真の 2 つの岩） ----
function makeRock({ size, seed, peak = 0, peakAt = 0 }, detail = 64) {
  let g = new THREE.IcosahedronGeometry(1, detail);   // 細かく分けて、小さな穴まで形にする（細かすぎると重いので 64）
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  g = mergeVertices(g);
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3();
  const base = new THREE.Color(), tmp = new THREE.Color();
  const C = {
    dark: new THREE.Color(0x080303), brown: new THREE.Color(0x2c140c), rust: new THREE.Color(0x4e2014),
    red: new THREE.Color(0x74220f), pale: new THREE.Color(0xb0a080), moss: new THREE.Color(0x34501e),
  };
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).normalize();
    const sx = p.x * 1.3 + seed, sy = p.y * 1.3 + seed * 0.7, sz = p.z * 1.3 - seed;
    // 大きなでこぼこと、ぎざぎざの輪郭（尾根のノイズ）
    let r = 1 + 0.34 * fbm(sx, sy, sz, 5) - 0.06;
    r += 0.20 * (1 - Math.abs(vnoise(p.x * 3.2 + seed, p.y * 3.2, p.z * 3.2))) - 0.1;
    // 深い大きな穴・中くらいの穴・小さな穴（縁を急にして、穴らしく）
    const f1 = worley(p.x * 3.0 + seed, p.y * 3.0, p.z * 3.0);
    const pit1 = 1 - sstep(0.14, 0.27, f1);
    const f2 = worley(p.x * 7 + seed * 2, p.y * 7, p.z * 7);
    const pit2 = 1 - sstep(0.10, 0.20, f2);
    const f3 = worley(p.x * 20 - seed, p.y * 20, p.z * 20);
    const pit3 = 1 - sstep(0.05, 0.12, f3);
    r -= 0.55 * pit1 + 0.22 * pit2 + 0.06 * pit3;
    r += 0.05 * fbm(p.x * 16 + seed, p.y * 16, p.z * 16, 3);
    let x = p.x * r * size[0] / 2, y = p.y * r * size[1], z = p.z * r * size[2] / 2;
    // 片方の端を高く（右の岩は左の端がとがって高い）
    if (peak) y *= 1 + peak * Math.exp(-((p.x - peakAt) ** 2) / 0.12) * Math.max(0, p.y);
    // 底は平らに（床に置いた岩）
    if (y < 0) y *= 0.08;
    pos.setXYZ(i, x, y, z);
    // 色：暗い茶色の地に、赤茶のまだら、ところどころ白っぽい粒、上の面に少し緑。穴の中は黒に近く
    const n = fbm(p.x * 3 + seed, p.y * 3, p.z * 3, 4) * 0.5 + 0.5;
    base.copy(C.brown).lerp(C.rust, sstep(0.35, 0.75, n));
    const redPatch = fbm(p.x * 7 - seed, p.y * 7, p.z * 7, 3);
    if (redPatch > 0.15) base.lerp(C.red, Math.min(0.55, (redPatch - 0.15) * 2.5));
    const spk = hash3(Math.floor(p.x * 120 + seed * 7), Math.floor(p.y * 120), Math.floor(p.z * 120));
    if (spk > 0.975) base.lerp(C.red, 0.6);
    else if (spk < 0.008) base.lerp(C.pale, 0.6);
    if (p.y > 0.3 && fbm(p.x * 4 - seed, p.y * 4, p.z * 4, 3) > 0.2) base.lerp(C.moss, 0.5);
    const cav = Math.min(1, pit1 * 1.4 + pit2 * 0.9 + pit3 * 0.5);
    base.lerp(C.dark, cav * 0.92);
    tmp.copy(base);
    col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }));
  m.castShadow = m.receiveShadow = true;
  return m;
}

// ---- キャンバスの絵 ----
function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}
function brushed(ctx, w, h, base, lines) {
  ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 2) { ctx.fillStyle = `rgba(255,255,255,${0.02 + Math.random() * lines})`; ctx.fillRect(0, y, w, 1); }
}

// ---- 水槽 ----
const tank = new THREE.Group();
scene.add(tank);

// 底：光る水色のアクリル板
const floorMat = new THREE.MeshStandardMaterial({ color: 0x0e9cd0, emissive: 0x0396d0, emissiveIntensity: 0.55, roughness: 0.35, fog: false, toneMapped: false });
const floor = new THREE.Mesh(new THREE.BoxGeometry(W, 0.03, D), floorMat);
floor.position.y = -0.015;
floor.receiveShadow = true;
tank.add(floor);
// 床のきず・汚れ（うすい白い点）と吸盤
const floorSpots = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshBasicMaterial({
  map: canvasTex(1024, 368, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) { c.fillStyle = `rgba(255,255,255,${Math.random() * 0.25})`; c.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1); }
  }), transparent: true, depthWrite: false }));
floorSpots.rotation.x = -Math.PI / 2; floorSpots.position.y = 0.001;
tank.add(floorSpots);
const sucker = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.012, 32), new THREE.MeshStandardMaterial({ color: 0xdde8ef, transparent: true, opacity: 0.85, roughness: 0.2 }));
sucker.position.set(0.48, 0.006, 0.2);
tank.add(sucker);

// 奥の壁：濃い青
const backMat = new THREE.MeshStandardMaterial({ color: 0x0d1c9c, emissive: 0x060f6e, emissiveIntensity: 0.6, roughness: 0.3 });
const back = new THREE.Mesh(new THREE.PlaneGeometry(W, H + 0.06), backMat);
back.position.set(0, (H + 0.06) / 2, Z0);
tank.add(back);
// 左右の壁（左は青、右は透明なしきり板の向こう）
const side = new THREE.Mesh(new THREE.PlaneGeometry(D, H + 0.06), backMat);
side.rotation.y = Math.PI / 2; side.position.set(X0, (H + 0.06) / 2, 0);
tank.add(side);
const sideR = side.clone(); sideR.rotation.y = -Math.PI / 2; sideR.position.x = X1;
tank.add(sideR);

// 右の透明な穴あきのしきり板（写真の右の格子）
const PEG_X = X1 - 0.24;
const pegTex = canvasTex(512, 512, (c, w, h) => {
  c.clearRect(0, 0, w, h);
  c.fillStyle = 'rgba(200,225,255,0.10)'; c.fillRect(0, 0, w, h);
  const n = 8, s = w / n;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = i * s + s * 0.2, y = j * s + s * 0.3;
    c.fillStyle = 'rgba(235,245,255,0.55)'; c.fillRect(x, y, s * 0.6, s * 0.14);
    c.fillStyle = 'rgba(255,255,255,0.85)'; c.fillRect(x, y, s * 0.6, s * 0.03);
    c.fillStyle = 'rgba(120,160,255,0.35)'; c.fillRect(x, y + s * 0.14, s * 0.6, s * 0.05);
  }
}, [D / 0.1, H / 0.1]);
const peg = new THREE.Mesh(new THREE.PlaneGeometry(D, H), new THREE.MeshStandardMaterial({ map: pegTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.1, emissive: 0x334488, emissiveIntensity: 0.2 }));
peg.rotation.y = Math.PI / 2; peg.position.set(PEG_X, H / 2, 0);
tank.add(peg);
// しきり板の向こうの小さな部屋に、パイプ
const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.12, 24), new THREE.MeshStandardMaterial({ color: 0x8a9098, roughness: 0.5 }));
pipe.position.set(X1 - 0.1, 0.06, Z0 + 0.12);
tank.add(pipe);

// 岩（写真：左は高く大きい、右は低く長くて左の端がとがる）
const ROCK_L = { size: [0.74, 0.36, 0.34], seed: 3.1 }, ROCK_R = { size: [0.78, 0.24, 0.32], seed: 7.7, peak: 1.0, peakAt: -0.55 };
const rockL = makeRock(ROCK_L), rockR = makeRock(ROCK_R);
const rockLlo = makeRock(ROCK_L, 36), rockRlo = makeRock(ROCK_R, 36);   // 軽量のときの粗い岩（同じ形）
for (const r of [rockL, rockLlo]) { r.position.set(-0.55, 0, -0.07); r.rotation.y = 0.08; tank.add(r); }   // 奥に隠れるすき間を空けるため、少し手前に
for (const r of [rockR, rockRlo]) { r.position.set(0.52, 0, -0.03); r.rotation.y = -0.12; tank.add(r); }
rockLlo.visible = rockRlo.visible = false;
// 岩は水面の映り込みに描かない（重さを減らす）：岩だけ層 1 に置き、画面のカメラと影のカメラだけ層 1 を見る
for (const r of [rockL, rockR, rockLlo, rockRlo]) r.layers.set(1);
camera.layers.enable(1);
sun.shadow.camera.layers.enable(1);

// 水面：下から見ると鏡のように映る
// ---- 水面の波：水面を細かいマス目に分けて波の伝わり方を計算する。えさが落ちた所や、うつぼが水面近くで動いた所から波紋が広がる ----
const WV = { nx: 192, nz: Math.round(192 * D / W), range: 0.012 };   // range：波の高さの最大（m）
WV.a = new Float32Array(WV.nx * WV.nz); WV.b = new Float32Array(WV.nx * WV.nz);
WV.bytes = new Uint8Array(WV.nx * WV.nz).fill(128);
const waveTex = new THREE.DataTexture(WV.bytes, WV.nx, WV.nz, THREE.RedFormat, THREE.UnsignedByteType);
waveTex.magFilter = waveTex.minFilter = THREE.LinearFilter; waveTex.needsUpdate = true;
const waveU = { uWaveTex: { value: waveTex }, uWaveAmp: { value: WV.range * 2 }, uWaveTexel: { value: new THREE.Vector2(1 / WV.nx, 1 / WV.nz) }, uWaveSize: { value: new THREE.Vector2(W, D) } };
// (x, z) を中心に、半径 r の所を amp だけ持ち上げる（マイナスならへこませる）
function waveDrop(x, z, r, amp) {
  const cx = (x / W + 0.5) * WV.nx, cz = (z / D + 0.5) * WV.nz, rc = r / W * WV.nx;
  for (let j = Math.max(1, Math.floor(cz - rc)); j <= Math.min(WV.nz - 2, Math.ceil(cz + rc)); j++)
    for (let i = Math.max(1, Math.floor(cx - rc)); i <= Math.min(WV.nx - 2, Math.ceil(cx + rc)); i++) {
      const d = Math.hypot(i - cx, j - cz);
      if (d < rc) WV.a[j * WV.nx + i] += amp * (0.5 + 0.5 * Math.cos(Math.PI * d / rc));
    }
}
let waveAcc = 0;
function updateWaves(dt) {
  waveAcc = Math.min(waveAcc + dt, 3 / 60);
  const nx = WV.nx, nz = WV.nz;
  while (waveAcc >= 1 / 60) {                       // 1/60 秒ずつ進める（画面の速さで波の速さが変わらないように）
    waveAcc -= 1 / 60;
    const A = WV.a, B = WV.b;
    for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const k = j * nx + i;
      B[k] = ((A[k - 1] + A[k + 1] + A[k - nx] + A[k + nx]) * 0.5 - B[k]) * 0.986;   // 波の式（少しずつ弱まる）
    }
    WV.a = B; WV.b = A;
  }
  const A = WV.a, by = WV.bytes, sc = 127 / WV.range;
  for (let k = 0; k < A.length; k++) { const v = 128 + A[k] * sc; by[k] = v < 0 ? 0 : v > 255 ? 255 : v; }
  waveTex.needsUpdate = true;
}
const WAVE_VERT_HEAD = 'uniform sampler2D uWaveTex;\nuniform float uWaveAmp;\nuniform vec2 uWaveSize;\nvarying vec2 vWUv;\n';
const WAVE_VERT = 'vWUv = position.xy / uWaveSize + 0.5;\nfloat wh = (texture2D(uWaveTex, vWUv).r - 0.5) * uWaveAmp;\n';
const WAVE_FRAG_HEAD = 'uniform sampler2D uWaveTex;\nuniform vec2 uWaveTexel;\nvarying vec2 vWUv;\nvec2 waveGrad() { return vec2(texture2D(uWaveTex, vWUv + vec2(uWaveTexel.x, 0.0)).r - texture2D(uWaveTex, vWUv - vec2(uWaveTexel.x, 0.0)).r, texture2D(uWaveTex, vWUv + vec2(0.0, uWaveTexel.y)).r - texture2D(uWaveTex, vWUv - vec2(0.0, uWaveTexel.y)).r); }\n';

const surface = new Reflector(new THREE.PlaneGeometry(W, D, WV.nx, WV.nz), {
  textureWidth: 1024, textureHeight: 512, color: 0x4a62c0, clipBias: 0.003,
});
surface.rotation.x = Math.PI / 2;
surface.position.y = H;
tank.add(surface);
{ // 映り込みの水面を波打たせる（面を上下に動かし、映ったものを波の傾きでゆがませ、傾きで明るさも変える）
  const m = surface.material;
  Object.assign(m.uniforms, waveU);
  m.vertexShader = m.vertexShader.replace('void main() {', WAVE_VERT_HEAD + 'void main() {\n' + WAVE_VERT + 'vec3 wpos = position + vec3(0.0, 0.0, -wh);')
    .split('vec4( position, 1.0 )').join('vec4( wpos, 1.0 )');
  m.fragmentShader = m.fragmentShader.replace('void main() {', WAVE_FRAG_HEAD + 'void main() {\nvec2 wg = waveGrad();')
    .replace('texture2DProj( tDiffuse, vUv )', 'texture2DProj( tDiffuse, vec4( vUv.xy + wg * 0.35 * vUv.w, vUv.zw ) )')
    .replace('gl_FragColor = vec4( blendOverlay( base.rgb, color ), 1.0 );', 'gl_FragColor = vec4( blendOverlay( base.rgb, color ), 1.0 );\ngl_FragColor.rgb *= 1.0 + 2.5 * (wg.x - wg.y);');
  if (!m.vertexShader.includes('wpos') || !m.fragmentShader.includes('wg')) console.warn('水面の波：映り込みの水面を書きかえられませんでした');
  m.needsUpdate = true;
}
// 軽量のときの水面（映り込みなしの、ただの半透明の板）
const surfaceLo = new THREE.Mesh(new THREE.PlaneGeometry(W, D, WV.nx, WV.nz), new THREE.MeshBasicMaterial({ color: 0x6f86d8, side: THREE.DoubleSide, transparent: true, opacity: 0.55, depthWrite: false }));
surfaceLo.rotation.x = Math.PI / 2;
surfaceLo.position.y = H;
surfaceLo.visible = false;
tank.add(surfaceLo);
surfaceLo.material.onBeforeCompile = (sh) => {
  Object.assign(sh.uniforms, waveU);
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + WAVE_VERT_HEAD)
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + WAVE_VERT + 'transformed.z -= wh;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + WAVE_FRAG_HEAD)
    .replace('#include <opaque_fragment>', 'vec2 wg = waveGrad();\noutgoingLight *= 1.0 + 2.5 * (wg.x - wg.y);\n#include <opaque_fragment>');
};

// 泡：奥の壁ぞいの細かい泡の柱
const BUB = 260;
const bubGeo = new THREE.BufferGeometry();
const bubPos = new Float32Array(BUB * 3), bubSeed = new Float32Array(BUB);
for (let i = 0; i < BUB; i++) { bubSeed[i] = Math.random(); bubPos[i * 3 + 1] = Math.random() * H; }
bubGeo.setAttribute('position', new THREE.BufferAttribute(bubPos, 3));
const bubSprite = canvasTex(64, 64, (c, w, h) => {
  const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.15)'); g.addColorStop(0.6, 'rgba(255,255,255,0.35)'); g.addColorStop(0.8, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.beginPath(); c.arc(w / 2, h / 2, w / 2, 0, Math.PI * 2); c.fill();
});
const bubbles = new THREE.Points(bubGeo, new THREE.PointsMaterial({ map: bubSprite, size: 0.012, transparent: true, depthWrite: false, color: 0xdfeaff }));
const BUB_X = 0.36, BUB_Z = Z0 + 0.05;
tank.add(bubbles);
function updateBubbles(dt, t) {
  for (let i = 0; i < BUB; i++) {
    const s = bubSeed[i];
    let y = bubPos[i * 3 + 1] + dt * (0.16 + s * 0.14);
    if (y > H - 0.005) y = 0.03;
    bubPos[i * 3 + 1] = y;
    const spread = 0.012 + y * 0.035;
    bubPos[i * 3] = BUB_X + Math.sin(t * (2 + s * 3) + s * 40) * spread * (0.4 + s);
    bubPos[i * 3 + 2] = BUB_Z + Math.cos(t * (1.7 + s * 2) + s * 20) * spread * 0.6;
  }
  bubGeo.attributes.position.needsUpdate = true;
}

// ---- 水中にただよう細かい粒：エアレーションが起こす対流に乗る ----
// 泡の柱で水が持ち上がり → 水面で四方へ広がり → 離れた所でゆっくり沈み → 床の近くを泡の柱へ戻る
const MOTE = 260;
const motePos = new Float32Array(MOTE * 3), moteK = new Float32Array(MOTE * 2), moteVel = new Float32Array(MOTE * 3), moteSeed = new Float32Array(MOTE), moteAge = new Float32Array(MOTE);
const FLOW = 0.0055;                         // 対流の強さ（大きくすると速く流れる）
const moteGeo = new THREE.BufferGeometry();
function spawnMote(i) {
  motePos[i * 3] = X0 + 0.02 + Math.random() * (W - 0.04);
  motePos[i * 3 + 1] = 0.02 + Math.random() * (H - 0.05);
  motePos[i * 3 + 2] = Z0 + 0.02 + Math.random() * (D - 0.04);
  moteAge[i] = 0;
}
for (let i = 0; i < MOTE; i++) { spawnMote(i); moteAge[i] = 3; moteSeed[i] = Math.random() * 100; moteK[i * 2] = 0.5 + 1.3 * Math.random() ** 3; }   // 小さい粒が多く、大きい粒は少し
moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
moteGeo.setAttribute('aMote', new THREE.BufferAttribute(moteK, 2));   // x：大きさ、y：濃さ
const moteMat = new THREE.PointsMaterial({ size: 0.0095, fog: false, transparent: true, opacity: 0.5, depthWrite: false, color: 0xe6f0ff, map: canvasTex(32, 32, (c, w) => {
  const g = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.fillRect(0, 0, w, w);
}) });
moteMat.onBeforeCompile = (sh) => {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aMote;\nvarying float vMote;')
    .replace('gl_PointSize = size;', 'gl_PointSize = size * aMote.x;\nvMote = aMote.y;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vMote;')
    .replace('#include <opaque_fragment>', 'diffuseColor.a *= vMote;\n#include <opaque_fragment>');
};
const motes = new THREE.Points(moteGeo, moteMat);
motes.frustumCulled = false;
motes.layers.set(1);                         // 岩と同じく、水面の映り込みには描かない
tank.add(motes);
const MOTE_DAY = new THREE.Color(0xf2f7ff).multiplyScalar(1.5), MOTE_NIGHT = new THREE.Color(0xa8d4ff).multiplyScalar(1.4);
function updateMotes(dt, t) {
  const nk = night.k;
  const n = Math.min(MOTE, moteGeo.drawRange.count), k = Math.min(1, dt * 1.5), PI_H = Math.PI / H;
  for (let i = 0; i < n; i++) {
    const a = i * 3, x = motePos[a], y = motePos[a + 1], z = motePos[a + 2], s = moteSeed[i];
    // 横と縦の流れ（泡の柱の左右に 1 つずつの渦）
    const dx = x - BUB_X, th = Math.tanh(dx / 0.06), len = dx < 0 ? BUB_X - X0 : X1 - BUB_X, edge = Math.max(0, 1 - Math.abs(dx) / len);
    const g = -th * edge, gx = -(1 - th * th) / 0.06 * edge + Math.abs(th) / len;
    // 奥と手前の流れ（泡は奥の壁ぎわなので、奥で上がって手前で沈む）。泡の柱に近いほど強い
    const near = 0.15 + Math.exp(-dx * dx / 0.12), dz = z - Z0, ex = Math.exp(-dz / 0.05), q = -(1 - ex) * (1 - dz / D), qz = -ex / 0.05 * (1 - dz / D) + (1 - ex) / D;
    const sy = Math.sin(PI_H * y), cy = Math.cos(PI_H * y) * PI_H, col = Math.exp(-(dz * dz) / 0.06) + 0.35;
    let vx = FLOW * cy * g, vz = FLOW * 0.6 * cy * q * near;
    let vy = -FLOW * sy * (gx * col + 0.6 * qz * near);
    // 小さな乱れ（粒ごとに少し違うゆらぎ）と、ごくゆっくりの沈み
    vx += 0.004 * Math.sin(t * 0.31 + y * 9 + s) + 0.003 * Math.sin(z * 14 - t * 0.23);
    vy += 0.003 * Math.sin(t * 0.27 + x * 7 + s * 1.7) - 0.0008 * moteK[i * 2];
    vz += 0.003 * Math.sin(t * 0.35 + x * 8 + s * 0.6);
    // うつぼが通ると、いっしょに引きずられてふわっと舞う
    for (let j = 0; j < 32; j += 2) {
      const p = P[j], ex2 = x - p.x, ey = y - p.y, ez = z - p.z, d2 = ex2 * ex2 + ey * ey + ez * ez;
      if (d2 < 0.0196) { const w = 0.6 * (1 - d2 / 0.0196), v = bodyVel[j]; vx += v.x * w; vy += v.y * w; vz += v.z * w; break; }
    }
    moteVel[a] += (vx - moteVel[a]) * k; moteVel[a + 1] += (vy - moteVel[a + 1]) * k; moteVel[a + 2] += (vz - moteVel[a + 2]) * k;
    motePos[a] = clamp(x + moteVel[a] * dt, X0 + 0.01, X1 - 0.01);
    motePos[a + 1] = clamp(y + moteVel[a + 1] * dt, 0.006, H - 0.012);
    motePos[a + 2] = clamp(z + moteVel[a + 2] * dt, Z0 + 0.01, Z1 - 0.01);
    // ときどき、すっと消えて別の所に現れる（同じ所に集まってしまわないように）
    moteAge[i] += dt;
    const life = 40 + (s % 10) * 5;
    moteK[i * 2 + 1] = Math.min(1, moteAge[i] / 3, Math.max(0, (life - moteAge[i]) / 3)) 
      * (0.7 + 0.3 * Math.sin(t * 0.9 + s)                                                 // 光を受けてちらちら
        + nk * (0.35 * y / H + 1.2 * Math.max(0, Math.sin(t * (0.5 + (s % 1) * 0.5) + s * 3)) ** 12));   // 夜：上の青い LED に近いほど明るく、向きが合うときらっと反射する
    if (moteAge[i] > life) spawnMote(i);
  }
  moteGeo.attributes.position.needsUpdate = moteGeo.attributes.aMote.needsUpdate = true;
  // 夜は青白く、少し大きく（まわりが暗いので、光を返す粒が浮かんで見える）
  moteMat.color.copy(MOTE_DAY).lerp(MOTE_NIGHT, nk);
  moteMat.size = 0.0095 * (1 + 0.1 * nk);
}
const bodyVel = Array.from({ length: 32 }, () => new THREE.Vector3());   // うつぼの体の各点の速さ（waveTick で入れる）

// ---- 水槽のまわり（水の色の霧をかけない） ----
const room = new THREE.Group();
scene.add(room);
const noFog = (m) => { m.fog = false; return m; };
const alu = (base) => noFog(new THREE.MeshStandardMaterial({ map: canvasTex(512, 256, (c, w, h) => brushed(c, w, h, base, 0.05), [3, 1]), roughness: 0.6, metalness: 0.15, emissive: 0x6a7c96, emissiveIntensity: 0.18 }));
// 下の台：灰色がかった青のアルミの板
const SIDE_W = 0.12;   // 左右の板の幅
const cab = new THREE.Mesh(new THREE.BoxGeometry(W + 2 * SIDE_W + 0.01, 0.78, D + 0.1), alu('#8fa3ba'));
cab.position.set(0, -0.03 - 0.39, 0);
room.add(cab);
// 台の板の継ぎ目
for (const x of [-0.6, 0.55]) {
  const seam = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.76, 0.002), noFog(new THREE.MeshBasicMaterial({ color: 0x3d4a5c })));
  seam.position.set(x, -0.42, Z1 + 0.052);
  room.add(seam);
}
// 床と台の間の銀の縁
const trim = new THREE.Mesh(new THREE.BoxGeometry(W + 2 * SIDE_W + 0.03, 0.018, 0.02), noFog(new THREE.MeshStandardMaterial({ color: 0xc9d4e0, metalness: 0.9, roughness: 0.25 })));
trim.position.set(0, -0.03, Z1 + 0.05);
room.add(trim);
// 上の灰色の板（名札が付いている）
const fascia = new THREE.Mesh(new THREE.BoxGeometry(W + 2 * SIDE_W + 0.01, 0.32, 0.04), alu('#a3afbe'));
fascia.position.set(0, H + 0.22, Z1 + 0.03);
room.add(fascia);
// ガラスの上の縁：水色に光る線
const rim = new THREE.Mesh(new THREE.BoxGeometry(W + 0.06, 0.012, 0.012), noFog(new THREE.MeshBasicMaterial({ color: 0x9fd8ff })));
rim.material.userData.keepLit = true;   // 夜も光ったまま
rim.position.set(0, H + 0.055, Z1 + 0.012);
room.add(rim);
// 左右の板：下の台と同じアルミの板で、ガラスの両脇と横の面をおおう（台の上から上の灰色の板まで）
const sideAlu = alu('#8fa3ba');
const SIDE_H = H + 0.09;
for (const sx of [-1, 1]) {
  const panel = new THREE.Mesh(new THREE.BoxGeometry(SIDE_W, SIDE_H, D + 0.1), sideAlu);
  panel.position.set(sx * (W / 2 + 0.004 + SIDE_W / 2), SIDE_H / 2 - 0.03, 0);   // 内側の面をガラスの外に（水槽の中へはみ出さない）
  room.add(panel);
  // 板の継ぎ目（台と同じ細い線）
  const seam = new THREE.Mesh(new THREE.BoxGeometry(0.002, SIDE_H, 0.003), noFog(new THREE.MeshBasicMaterial({ color: 0x3d4a5c })));
  seam.position.set(sx * (W / 2 + 0.004 + SIDE_W * 0.35), SIDE_H / 2 - 0.03, D / 2 + 0.052);
  room.add(seam);
}
// 板の汚れ（写真：継ぎ目と台の下のふちに白い塩の固まり、下のほうに黒っぽいこすれ、上の板の下のふちに黒いぶつぶつ）
const panelDirt = [];
function dirtPanel(wM, hM, opt) {
  const PX = 900, cw = Math.round(wM * PX), ch = Math.round(hM * PX);
  const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
  const c = cv.getContext('2d');
  const sd = opt.seed || 1;
  const salt = (x, y, r, a) => { c.fillStyle = `rgba(${225 + Math.random() * 30},${230 + Math.random() * 25},${228 + Math.random() * 27},${a})`; c.beginPath(); c.arc(x, y, r, 0, 6.283); c.fill(); };
  // うすいむら（水しぶきのあと・くもり）
  for (let k = 0; k < 40; k++) {
    const x = Math.random() * cw, y = ch * (0.3 + Math.random() * 0.7), r = PX * (0.03 + Math.random() * 0.06);
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    const dark = Math.random() < 0.35;
    g.addColorStop(0, dark ? 'rgba(40,50,60,0.03)' : 'rgba(235,240,245,0.045)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  // 上から垂れた水のすじ
  for (let k = 0; k < (opt.drips || 0); k++) {
    const x = Math.random() * cw, y0 = Math.random() * ch * 0.4, len = ch * (0.1 + Math.random() * 0.4);
    const g = c.createLinearGradient(0, y0, 0, y0 + len);
    g.addColorStop(0, 'rgba(230,236,240,0.1)'); g.addColorStop(1, 'rgba(230,236,240,0)');
    c.fillStyle = g; c.fillRect(x, y0, 1.5 + Math.random() * 3, len);
  }
  // 継ぎ目の白い塩の固まり（ノイズで場所ごとに太さを変える）
  for (const u of opt.seams || []) {
    for (let y = 0; y < ch; y += 1.5) {
      const n = fbm(u * 7 + sd, y / PX * 9, sd, 4) + 0.5;
      const amt = Math.max(0, n - 0.35) * (0.6 + 0.8 * (y / ch));   // 下ほど多い
      for (let k = 0; k < 3; k++) {
        if (Math.random() > amt * 2.4) continue;
        salt(u * cw + (Math.random() - 0.5) * (5 + amt * 34), y, 0.8 + Math.random() * (1.2 + amt * 4), 0.3 + Math.random() * 0.55);
      }
    }
  }
  // 下のふちの塩の帯
  if (opt.bottomSalt) for (let x = 0; x < cw; x += 1.2) {
    const n = fbm(x / PX * 6 + sd, sd * 2, 0.3, 4) + 0.5;
    const hgt = Math.max(0, n - 0.25) * PX * 0.05;
    for (let k = 0; k < 3; k++) if (Math.random() < 0.8) salt(x, ch - Math.random() * hgt, 0.6 + Math.random() * 1.8, 0.2 + Math.random() * 0.5);
  }
  // 上のふちの白い点々
  if (opt.topSalt) for (let k = 0; k < cw * 0.5; k++) {
    const x = Math.random() * cw, y = Math.pow(Math.random(), 2.5) * ch * 0.35;
    if (fbm(x / PX * 8 + sd, 1.1, sd, 3) + 0.5 < 0.45) continue;
    salt(x, y, 0.5 + Math.random() * 1.6, 0.15 + Math.random() * 0.45);
  }
  // 下のふちの黒いぶつぶつ（さび・こびりつき）
  if (opt.bottomBumps) for (let k = 0; k < cw * 0.04; k++) {
    const x = Math.random() * cw, y = ch + 1 - Math.pow(Math.random(), 2) * PX * 0.007, r = 1 + Math.random() * 3.5;   // ふちぎりぎりに（一部はふちで切れる）
    c.fillStyle = `rgba(${30 + Math.random() * 30},${30 + Math.random() * 20},${35 + Math.random() * 20},${0.35 + Math.random() * 0.4})`;
    c.beginPath(); c.arc(x, y, r, 0, 6.283); c.fill();
  }
  // 下のほうの黒いこすれ（靴やモップのあと）
  for (let k = 0; k < (opt.scuffs || 0); k++) {
    const x = Math.random() * cw, y = ch * (0.75 + Math.random() * 0.23);
    c.strokeStyle = `rgba(25,30,40,${0.05 + Math.random() * 0.1})`; c.lineWidth = 1 + Math.random() * 3; c.lineCap = 'round';
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + (Math.random() - 0.5) * 40, y + (Math.random() - 0.5) * 10, x + (Math.random() - 0.5) * 120, y + (Math.random() - 0.5) * 20); c.stroke();
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(wM, hM), noFog(new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 })));
  panelDirt.push(m);
  return m;
}
{
  const CW = W + 2 * SIDE_W + 0.01;
  // 下の台の前の面（継ぎ目は x = -0.6, 0.55）
  const d1 = dirtPanel(CW, 0.78, { seams: [(-0.6 + CW / 2) / CW, (0.55 + CW / 2) / CW], bottomSalt: true, scuffs: 30, drips: 25, seed: 2.3 });
  d1.position.set(0, -0.42, Z1 + 0.0505); room.add(d1);
  // 上の灰色の板の前の面
  const d2 = dirtPanel(CW, 0.32, { topSalt: true, bottomBumps: true, drips: 10, seed: 5.1 });
  d2.position.set(0, H + 0.22, Z1 + 0.0505); room.add(d2);
  // 左右の板の前の面と、外側の横の面
  for (const sx of [-1, 1]) {
    const f = dirtPanel(SIDE_W, SIDE_H, { seams: [sx < 0 ? 0.65 : 0.35], bottomSalt: true, drips: 4, seed: 7 + sx });
    f.position.set(sx * (W / 2 + 0.004 + SIDE_W / 2), SIDE_H / 2 - 0.03, D / 2 + 0.0505); room.add(f);
    const sd = dirtPanel(D + 0.1, SIDE_H, { bottomSalt: true, drips: 6, seed: 9 + sx });
    sd.rotation.y = sx * Math.PI / 2;
    sd.position.set(sx * (W / 2 + 0.004 + SIDE_W + 0.0005), SIDE_H / 2 - 0.03, 0); room.add(sd);
    const sc = dirtPanel(D + 0.1, 0.78, { bottomSalt: true, scuffs: 10, drips: 8, seed: 11 + sx });
    sc.rotation.y = sx * Math.PI / 2;
    sc.position.set(sx * (CW / 2 + 0.0005), -0.42, 0); room.add(sc);
  }
}
// 名札（使う人が水族館で撮った写真から切り出した sign.jpg）
const photoTex = (url) => { const t = new THREE.TextureLoader().load(url); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.30, 0.30 * 255 / 638), noFog(new THREE.MeshBasicMaterial({ map: photoTex('./sign.jpg') })));
sign.position.set(0, H + 0.22, Z1 + 0.051);
room.add(sign);
// 注意のシール（写真から切り出した sticker.png。ガラスの前の面に貼ってある）
const sticker = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.18 * 551 / 601), noFog(new THREE.MeshBasicMaterial({ map: photoTex('./sticker.png'), transparent: true, depthWrite: false })));
sticker.position.set(X1 - 0.14, 0.095, Z1 + 0.004);
room.add(sticker);
// 前のガラス（うすい映り込み）
const glass = new THREE.Mesh(new THREE.PlaneGeometry(W, H + 0.06), noFog(new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.06, roughness: 0.05, metalness: 0, depthWrite: false })));
glass.position.set(0, (H + 0.06) / 2, Z1 + 0.002);
room.add(glass);
// ガラスの汚れ（ノイズで作る）：内側の白っぽい水あかの膜は周り、とくに下と角ほど濃く、水面の線には白い水あか、外側には指のあと
function makeDirtTex() {
  const GW = 2048, GH = Math.round(GW * (H + 0.06) / W);
  const cv = document.createElement('canvas'); cv.width = GW; cv.height = GH;
  const c = cv.getContext('2d');
  // 1) 水あかの膜：粗い格子でノイズを計算して、なめらかに引きのばす
  const LW = 384, LH = Math.round(LW * GH / GW);
  const low = document.createElement('canvas'); low.width = LW; low.height = LH;
  const lc = low.getContext('2d'), img = lc.createImageData(LW, LH), d = img.data;
  const vals = new Float32Array(LW * LH);
  let mn = 1e9, mx = -1e9;
  for (let y = 0; y < LH; y++) for (let x = 0; x < LW; x++) {
    const v = fbm(x / LW * 9, y / LH * 9 * LH / LW, 1.7, 5) + 0.5 * fbm(x / LW * 30, y / LH * 30 * LH / LW, 5.3, 3);
    vals[y * LW + x] = v; mn = Math.min(mn, v); mx = Math.max(mx, v);
  }
  for (let y = 0; y < LH; y++) for (let x = 0; x < LW; x++) {
    const u = x / (LW - 1), v = y / (LH - 1);                       // v = 0 が上
    const n = (vals[y * LW + x] - mn) / (mx - mn);
    // ふちからの近さ：下と左右が濃く、上は水面の線の下だけ少し
    const edge = Math.max(
      Math.pow(1 - Math.min(u, 1 - u) * 2, 5) * 0.9,
      Math.pow(v, 6) * 1.0,
      Math.pow(Math.max(0, 1 - Math.hypot(Math.min(u, 1 - u) * 2.2, (1 - v) * 2.2)), 1.5) * 1.0,   // 下の角
      Math.max(0, 1 - Math.abs(v - 0.11) / 0.06) * 0.35);           // 水面の少し下
    let a = Math.max(0, edge * 1.25 - 0.15) * (0.35 + 0.9 * n) + Math.max(0, n - 0.62) * 0.25;   // 真ん中にもうすいむら
    a = Math.min(0.85, a * Math.pow(Math.max(0, n * 1.4 - 0.15), 1.2));
    const i = (y * LW + x) * 4, g = n;
    d[i] = 205 + 30 * g; d[i + 1] = 208 + 30 * g; d[i + 2] = 200 + 25 * g; d[i + 3] = a * 0.75 * 255;   // 白っぽい水あかの膜（屋内なので藻はほとんどつかない）
  }
  lc.putImageData(img, 0, 0);
  c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
  c.drawImage(low, 0, 0, GW, GH);
  // 2) 水あかの細かい点々（ふちほど多い）
  for (let k = 0; k < 9000; k++) {
    const u = Math.random(), v = Math.random();
    const e = Math.max(Math.pow(1 - Math.min(u, 1 - u) * 2, 4), Math.pow(v, 5));
    if (Math.random() > e * 0.9 + 0.004) continue;
    const w = 215 + Math.random() * 35;
    c.fillStyle = `rgba(${w},${w},${w - 8},${0.1 + Math.random() * 0.3 * e})`;
    c.beginPath(); c.arc(u * GW, v * GH, 0.5 + Math.random() * 1.6, 0, Math.PI * 2); c.fill();
  }
  // 3) 水面の線の白い水あかと、そこから下へ垂れたすじ
  const wl = GH * (0.06 / (H + 0.06)) + GH * 0.012;
  for (let k = 0; k < 2600; k++) {
    const x = Math.random() * GW, y = wl + (Math.random() - 0.5) * GH * 0.03 * (1 + Math.random());
    c.fillStyle = `rgba(235,240,230,${0.05 + Math.random() * 0.18})`;
    c.beginPath(); c.arc(x, y, 0.5 + Math.random() * 1.8, 0, Math.PI * 2); c.fill();
  }
  for (let k = 0; k < 70; k++) {
    const x = Math.random() * GW, len = GH * (0.03 + Math.random() * Math.random() * 0.25);
    const gr = c.createLinearGradient(0, wl, 0, wl + len);
    gr.addColorStop(0, 'rgba(225,232,220,0.14)'); gr.addColorStop(1, 'rgba(225,232,220,0)');
    c.fillStyle = gr; c.fillRect(x, wl, 1 + Math.random() * 2.5, len);
  }
  // 4) 外側の指のあと・こすったあと（タップされる真ん中から下に、うすく）
  for (let k = 0; k < 22; k++) {
    const x = GW * (0.15 + Math.random() * 0.7), y = GH * (0.35 + Math.random() * 0.5), r = GW * (0.008 + Math.random() * 0.01);
    c.save(); c.translate(x, y); c.rotate(Math.random() * 6.28); c.scale(1, 1.3);
    c.filter = 'blur(1.5px)';
    for (let ring = 0; ring < 9; ring++) {                         // 指紋の細い輪（ぼかして、とぎれとぎれに）
      c.strokeStyle = `rgba(230,235,245,${0.015 + Math.random() * 0.02})`; c.lineWidth = 1.5;
      const a0 = Math.random() * 6.28;
      c.beginPath(); c.ellipse(0, 0, r * (ring + 1) / 9, r * (ring + 1) / 9, 0, a0, a0 + 3 + Math.random() * 2.5); c.stroke();
    }
    c.filter = 'none';
    c.restore();
  }
  for (let k = 0; k < 6; k++) {
    const x = GW * (0.1 + Math.random() * 0.8), y = GH * (0.4 + Math.random() * 0.45), r = GW * (0.04 + Math.random() * 0.05);
    const gr = c.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(235,240,250,0.07)'); gr.addColorStop(1, 'rgba(235,240,250,0)');
    c.fillStyle = gr; c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
const dirt = new THREE.Mesh(new THREE.PlaneGeometry(W, H + 0.06), noFog(new THREE.MeshBasicMaterial({ map: makeDirtTex(), transparent: true, opacity: 0.7, depthWrite: false, color: 0xd8dde0 })));
dirt.position.set(0, (H + 0.06) / 2, Z1 - 0.002);   // ガラスの内側（シールより奥）
room.add(dirt);
let clean = localStorage.getItem('moray.clean') === '1';
const bClean = document.getElementById('bClean');
function updateClean() { dirt.visible = motes.visible = !clean; for (const m of panelDirt) m.visible = !clean; bClean.classList.toggle('on', clean); }
bClean.onclick = () => { clean = !clean; localStorage.setItem('moray.clean', clean ? '1' : '0'); updateClean(); };
updateClean();
// 部屋の床（青い粒の床）と壁
const roomFloor = new THREE.Mesh(new THREE.PlaneGeometry(12, 8), noFog(new THREE.MeshStandardMaterial({ roughness: 0.8, map: canvasTex(512, 512, (c, w, h) => {
  c.fillStyle = '#5d6f9a'; c.fillRect(0, 0, w, h);
  const cols = ['#8899c4', '#3e4d78', '#a9b6d8', '#2e3a60', '#cdd6ec'];
  for (let i = 0; i < 9000; i++) { c.fillStyle = cols[i % cols.length]; c.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
}, [12, 8]) })));
roomFloor.rotation.x = -Math.PI / 2; roomFloor.position.y = -0.81;
room.add(roomFloor);
const wall = new THREE.Mesh(new THREE.PlaneGeometry(12, 4), noFog(new THREE.MeshStandardMaterial({ color: 0x8fb4e8, roughness: 0.9 })));
wall.position.set(0, 1.2, Z0 - 0.4);
room.add(wall);
// 上の蛍光灯（透明な筒の中の白い光）
const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, W * 0.9, 24), noFog(new THREE.MeshBasicMaterial({ color: 0xffffff })));
tube.rotation.z = Math.PI / 2; tube.position.set(0, H + 0.16, 0.05);
room.add(tube);
const tubeCase = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, W * 0.95, 32, 1, true), noFog(new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.18, roughness: 0.05, side: THREE.DoubleSide, depthWrite: false })));
tubeCase.rotation.z = Math.PI / 2; tubeCase.position.copy(tube.position);
room.add(tubeCase);
const led = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, 0.01, 0.02), noFog(new THREE.MeshBasicMaterial({ color: 0x5a5cff })));
led.position.set(0, H + 0.08, -0.15);
room.add(led);

// ---- グリーンモレイ ----
// 体は「くさり」（鼻先から尾の先まで 65 点）の形どおりに曲げる。キットの体を道すじに沿わせるしくみ（uPathTex）を使うので、
// 床の上の S 字も、縦に大きく曲げて頭を上げる形も、泳いで向きを変える形も作れる。
// 泳ぐときは頭が通った所を体がたどる。くさりの点はガラス・底・水面・岩の上に押し戻すので、体が物にめり込まない。
const LEN = 1.3, NSEG = 64, SEG = LEN / NSEG;
// 泳げる右の端は、穴あきのしきり板の手前（板は通りぬけられない壁として扱う）。左の端はガラスの手前
const BX0 = X0 + 0.06, BX1 = PEG_X - 0.07;
const BZ = D / 2 - 0.06, YTOP = H - 0.075, YLOW = 0.085;
const fwd = (yaw, pitch) => new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const approach = (a, b, k) => a + (b - a) * k;
const UP = new THREE.Vector3(0, 1, 0);

// 岩の高さの地図（2cm ます。まわり 2 ますへ広げて余裕を取る）
const HM = { c: 0.02, nx: Math.ceil(W / 0.02) + 1, nz: Math.ceil(D / 0.02) + 1 };
HM.h = new Float32Array(HM.nx * HM.nz);
function buildHeightMap() {
  const raw = new Float32Array(HM.nx * HM.nz), v = new THREE.Vector3();
  for (const r of [rockL, rockR]) {
    r.updateMatrixWorld(true);
    const p = r.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(r.matrixWorld);
      const ix = Math.round((v.x + W / 2) / HM.c), iz = Math.round((v.z + D / 2) / HM.c);
      if (ix >= 0 && iz >= 0 && ix < HM.nx && iz < HM.nz) raw[iz * HM.nx + ix] = Math.max(raw[iz * HM.nx + ix], v.y);
    }
  }
  for (let iz = 0; iz < HM.nz; iz++) for (let ix = 0; ix < HM.nx; ix++) {
    let m = 0;
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      const x = ix + dx, z = iz + dz;
      if (x >= 0 && z >= 0 && x < HM.nx && z < HM.nz) m = Math.max(m, raw[z * HM.nx + x]);
    }
    HM.h[iz * HM.nx + ix] = m;
  }
}
// ますの間はなめらかにつなぐ（段々だと、岩の上で頭がかくかく押し上げられる）
const hmAt = (ix, iz) => HM.h[clamp(iz, 0, HM.nz - 1) * HM.nx + clamp(ix, 0, HM.nx - 1)];
const rockH = (x, z) => {
  const fx = (x + W / 2) / HM.c, fz = (z + D / 2) / HM.c, ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
  return (hmAt(ix, iz) * (1 - tx) + hmAt(ix + 1, iz) * tx) * (1 - tz) + (hmAt(ix, iz + 1) * (1 - tx) + hmAt(ix + 1, iz + 1) * tx) * tz;
};

// ---- 定位置の形（写真のポーズ）----
// 床の上で手前へふくらむゆるい弓なり。頭は奥・右へ向いて、鼻先だけ右の岩のすき間に入れる。
// 頭を上げるとき（rise 0→1）は、尾から 0.8m より前を縦に大きく曲げて、頭を水面の近くまで上げる。
const HOME_YAW0 = 2.09;                     // 鼻先の向き（右・奥）
const ARCH = 0.8;                           // 頭を上げるとき曲げる長さ（鼻先から）
const homeYaw = (s) => HOME_YAW0 - 0.62 * sstep(0.12, 1.15, s);
const HOME_SNOUT = new THREE.Vector3();
function findHome() {
  // 手前から鼻先の向きに進んで、岩に当たる所を鼻先にする
  const dir = fwd(HOME_YAW0, 0), p = new THREE.Vector3(-0.2, YLOW, 0.36);
  for (let i = 0; i < 300 && rockH(p.x, p.z) < 0.15; i++) p.addScaledVector(dir, 0.005);
  HOME_SNOUT.copy(p).addScaledVector(dir, 0.04 + HIDE);   // 岩の表面から HIDE だけ奥（頭がかくれる）
}
const HIDE = 0.27, OUT = 0.33;               // かくれる深さ・頭を出すときに下がる長さ
function carveHole(rock = rockR) {
  // 頭の入る筒の形に、岩の表面を奥へ押しこむ（穴の中は暗い色に）
  rock.updateMatrixWorld(true);
  const g = rock.geometry, p = g.attributes.position, col = g.attributes.color;
  const M = rock.matrixWorld, Mi = M.clone().invert(), F = fwd(HOME_YAW0, 0);
  const R = 0.075, tip = HOME_SNOUT.clone().addScaledVector(F, 0.03);
  const v = new THREE.Vector3(), d = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(M);
    d.copy(v).sub(tip);
    const a = d.dot(F);
    d.addScaledVector(F, -a);
    const r = d.length();
    if (r > R * 1.3 || a > 0 || a < -0.7) continue;
    const bottom = -(R - Math.sqrt(Math.max(0, R * R - Math.min(r, R) ** 2)));
    const w = 1 - sstep(R * 0.85, R * 1.3, r);
    if (a < bottom) { v.addScaledVector(F, (bottom - a) * w); v.applyMatrix4(Mi); p.setXYZ(i, v.x, v.y, v.z); }
    const k = 1 - 0.85 * w;
    col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k);
  }
  p.needsUpdate = col.needsUpdate = true;
  g.computeVertexNormals();
}
const EXT = Math.ceil(OUT / SEG) + 2;       // 下がる分だけ、尾の先の後ろへ線をのばしておく
const homeBase = Array.from({ length: NSEG + EXT + 1 }, () => new THREE.Vector3());
function buildHomeBase() {
  homeBase[0].copy(HOME_SNOUT);
  for (let i = 1; i <= NSEG + EXT; i++) homeBase[i].copy(homeBase[i - 1]).addScaledVector(fwd(homeYaw((Math.max(i, HEAD_N) - 0.5) * SEG), 0), -SEG);
}
const archPitch = (s, A = ARCH) => { const u = clamp((A - s) / (A - 0.17), 0, 1);   // 頭（まっすぐな所）は水平に
  return 1.45 * Math.pow(Math.sin(Math.PI * u), 0.8) * (u < 0.5 ? 1 : 1) - 0.12 * sstep(0.8, 1, u); };
function homeChain(rise, look, dst, out = rise > 0 ? OUT : 0) {
  // out：体の線に沿って後ろへ下がる（穴から頭を出す）
  const iA = Math.round(ARCH / SEG), o = out / SEG, oi = Math.floor(o), of = o - oi;
  for (let i = iA; i <= NSEG; i++) dst[i].lerpVectors(homeBase[i + oi], homeBase[i + oi + 1], of);
  for (let i = iA - 1; i >= 0; i--) {
    const s = (i + 0.5) * SEG;
    // 頭（HEAD_N 節）はまっすぐ：えらの所の向きのまま
    const sh = i < HEAD_N ? (HEAD_N - 0.5) * SEG : s;
    const yaw = homeYaw(sh + out) + look * rise * sstep(ARCH, 0.1, sh);   // 下がった分だけ、体の線のもっと後ろの向き
    dst[i].copy(dst[i + 1]).addScaledVector(fwd(yaw, archPitch(sh) * rise), SEG);
    dst[i].y = Math.min(dst[i].y, YTOP);
  }
  return dst;
}
// 定位置の体の線（穴の通り道）の近くは、岩の高さで押し上げない（穴から出入りできるように）
const onHomeLine = (pt) => {
  if (pt.y > 0.2) return false;
  for (let i = 0; i <= NSEG; i += 2) if ((homeBase[i].x - pt.x) ** 2 + (homeBase[i].z - pt.z) ** 2 < 0.0081) return true;
  return false;
};
// ---- 隠れ場所：岩の後ろ（奥の壁とのすき間）の床 ----
const HIDE_Z = -(D / 2 - 0.065), HIDE_X0 = 0.45;
function hideChain(y, dst) {
  for (let i = 0; i <= NSEG; i++) {
    const s = i * SEG;
    dst[i].set(HIDE_X0 - s, y, HIDE_Z + 0.012 * Math.sin(s * 5));
  }
  return dst;
}
// 岩の後ろから体の前のほうを縦に立ち上げ、水面の下で首を曲げて、頭を水平にして休む形（rise 0：隠れたまま〜1：伸び上がった形）
function hideRiseChain(rise, look, dst) {
  const A = 0.95, iA = Math.round(A / SEG);   // 立ち上げる長さ（長いほど水面の近くまで上がる）
  for (let i = iA; i <= NSEG; i++) dst[i].copy(hidePath[i]);
  for (let i = iA - 1; i >= 0; i--) {
    const sh = i < HEAD_N ? (HEAD_N - 0.5) * SEG : (i + 0.5) * SEG;
    tmpV.copy(hidePath[i]).sub(hidePath[i + 1]);
    const yaw = Math.atan2(tmpV.x, tmpV.z) + look * rise * sstep(A * 0.7, 0.1, sh);
    dst[i].copy(dst[i + 1]).addScaledVector(fwd(yaw, archPitch(sh, A) * rise), SEG);
    dst[i].y = Math.min(dst[i].y, YTOP);
  }
  return dst;
}
// 折れ線を SEG ごとの点に並べ直す
function resample(pts) {
  const out = [pts[0].clone()];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], L = a.distanceTo(b);
    let t = SEG - carry;
    while (t <= L) { out.push(new THREE.Vector3().lerpVectors(a, b, t / L)); t += SEG; }
    carry = L - (t - SEG);
  }
  return out;
}
// 隠れ場所へ入る道すじ（0 が隠れたときの鼻先）：床の上を左へ → 左の端で上へ回り → 奥の上を右へ
let hidePath = [];
function buildHidePath() {
  const pts = [], R = 0.15, xL = HIDE_X0 - LEN, yTop = 0.56;
  for (let s = 0; s <= LEN; s += 0.01) pts.push(new THREE.Vector3(HIDE_X0 - s, YLOW, HIDE_Z + 0.012 * Math.sin(s * 5)));
  for (let a = 0; a <= Math.PI / 2; a += 0.05) pts.push(new THREE.Vector3(xL - R * Math.sin(a), YLOW + R - R * Math.cos(a), HIDE_Z));
  for (let y = YLOW + R; y <= yTop - R; y += 0.01) pts.push(new THREE.Vector3(xL - R, y, HIDE_Z));
  for (let a = 0; a <= Math.PI / 2; a += 0.05) pts.push(new THREE.Vector3(xL - R * Math.cos(a), yTop - R + R * Math.sin(a), HIDE_Z));
  for (let x = xL; x <= xL + 0.5; x += 0.01) pts.push(new THREE.Vector3(x, yTop, HIDE_Z));
  hidePath = resample(pts);
}
// 手前の床に寝そべる道すじ（0 が寝そべったときの鼻先）：上から端へ行き → 下へ回り → 岩とガラスの間の床を反対の端へ
const loungePaths = {};
for (const d of [1, -1]) {                   // 1：右向きに寝る / -1：左向きに寝る
  const pts = [], R = 0.15, x0 = d > 0 ? 0.5 : -0.84, top = 0.46, zz = (s) => 0.222 + 0.014 * Math.sin(s * 6);
  const xe = x0 - d * LEN, ze = zz(LEN), n = (x, y) => pts.push(new THREE.Vector3(x, y, ze));
  for (let s = 0; s <= LEN; s += 0.01) pts.push(new THREE.Vector3(x0 - d * s, YLOW, zz(s)));
  for (let a = 0.05; a <= Math.PI / 2; a += 0.05) n(xe - d * R * Math.sin(a), YLOW + R - R * Math.cos(a));
  for (let y = YLOW + R; y <= top - R; y += 0.01) n(xe - d * R, y);
  for (let a = 0.05; a <= Math.PI / 2; a += 0.05) n(xe - d * R * Math.cos(a), top - R + R * Math.sin(a));
  for (let s = 0.01; s <= 0.45; s += 0.01) pts.push(new THREE.Vector3(xe + d * s, top, ze - 0.2 * sstep(0.05, 0.45, s)));   // 入り口は水槽の真ん中寄り
  loungePaths[d] = resample(pts);
}
const pathAt = (path, f, out) => { const i = clamp(Math.floor(f), 0, path.length - 2); return out.lerpVectors(path[i], path[i + 1], clamp(f - i, 0, 1)); };
// 道すじの上を頭が進み、体はそのあとを通る（形と形を補間しないので、体が折りたたまれない）
let crawl = null;
const waveP = Array.from({ length: 32 }, () => new THREE.Vector3());
const crawlTmp = Array.from({ length: NSEG + 1 }, () => new THREE.Vector3());
function startCrawl(path, u0, next) {
  crawl = { path, u: u0, next, off: chain[0].clone().sub(path[Math.round(u0)]) };
  setAct('crawl');
}
// 隠れに行くとき・出るときは、すき間の上から真下へ下りる（岩の高さで押し上げない）
// 岩の後ろのすき間（岩はここまで来ていない）は、岩の高さで押し上げない
const inHideGap = (pt) => pt.z < HIDE_Z + 0.045;
let yTop = YTOP;                            // いまの高さの上限（ふだんは水面の下。泡の所で顔を出すときだけ水面の上まで上げる）
const topAt = (i) => YTOP + (yTop - YTOP) * (1 - sstep(HEAD_N, HEAD_N + 10, i));   // 水面の上へ出てよいのは頭と首だけ
const keepIn = (pt, rocks = true, top = YTOP) => {
  pt.x = clamp(pt.x, BX0, BX1);
  pt.z = clamp(pt.z, -BZ, BZ);
  const lo = rocks && !onHomeLine(pt) && !inHideGap(pt) ? Math.max(YLOW, rockH(pt.x, pt.z) + 0.07) : YLOW;
  pt.y = clamp(pt.y, lo, top);
};

// くさり（0 が鼻先、NSEG が尾の先）
const chain = Array.from({ length: NSEG + 1 }, () => new THREE.Vector3());
const MAX_BEND = 0.13;                      // 1 節（2cm）で曲がれる角度。これより急には曲がらない（半径およそ 13cm）
const HEAD_N = 9;                           // 頭（曲がらない所）の節の数
// 形と形を補間したあとは、節の長さがばらつく（頭が縮んで顔がつぶれる）。鼻先から順に長さをそろえ直す
function renormChain() {
  const d = new THREE.Vector3();
  for (let i = 1; i <= NSEG; i++) {
    d.copy(chain[i]).sub(chain[i - 1]);
    const l = d.length() || 1e-6;
    chain[i].copy(chain[i - 1]).addScaledVector(d, SEG / l);
  }
}
const fcPrev = Array.from({ length: NSEG + 1 }, () => new THREE.Vector3());
function followChain(start = HEAD_N + 1) {
  const d = new THREE.Vector3(), prev = new THREE.Vector3();
  for (let i = Math.max(1, start); i <= NSEG; i++) fcPrev[i].copy(chain[i]);   // 前のフレームの位置（跳ね防止に使う）
  for (let i = Math.max(1, start); i <= NSEG; i++) {
    d.copy(chain[i]).sub(chain[i - 1]).normalize();
    // 先にガラス・水面に沿う向きへ（あとで押し戻すと、そこで折れる）
    {
      const c = chain[i - 1].clone().addScaledVector(d, SEG);
      c.x = clamp(c.x, BX0, BX1); c.z = clamp(c.z, -BZ, BZ); c.y = Math.min(c.y, topAt(i));
      d.copy(c).sub(chain[i - 1]);
      if (d.lengthSq() < 1e-10) d.copy(chain[i - 1]).sub(chain[i - 2] || chain[i - 1]);
      d.normalize();
    }
    if (i >= 2) {
      // 急な折れ曲がりを、前の節の向きへ寄せてなめらかにする（顔や首がぐしゃっとならないように）
      prev.copy(chain[i - 1]).sub(chain[i - 2]).normalize();
      const a = Math.acos(clamp(d.dot(prev), -1, 1));
      const mb = i < HEAD_N + 12 ? MAX_BEND * 0.55 : MAX_BEND;   // 首のすぐ後ろはもっとゆるく（太い体の内側がつぶれないように）
      if (a > mb) d.lerpVectors(prev, d, mb / a).normalize();
    }
    chain[i].copy(chain[i - 1]).addScaledVector(d, SEG);
    // 押し戻したあとも、前の点からの長さは変えない（伸び縮みすると体や顔がゆがむ）
    keepIn(chain[i], false, topAt(i));       // ガラス・底・水面（岩はあとで、なだらかに）
  }
  // 岩の上へは、まわりの点もいっしょになだらかに押し上げる（一点だけ上げると段ができて折れる）
  const n0 = Math.max(1, start), L = liftBuf;
  for (let i = 0; i <= NSEG; i++) {
    const p = chain[i];
    L[i] = i < n0 || onHomeLine(p) || inHideGap(p) ? 0 : Math.max(0, Math.max(YLOW, rockH(p.x, p.z) + 0.07) - p.y);
  }
  for (let i = 0; i <= NSEG; i++) { let m = 0; for (let k = -3; k <= 3; k++) m = Math.max(m, L[clamp(i + k, 0, NSEG)]); liftTmp[i] = m; }
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i <= NSEG; i++) L[i] = Math.max(L[i], 0.25 * liftTmp[clamp(i - 1, 0, NSEG)] + 0.5 * liftTmp[i] + 0.25 * liftTmp[clamp(i + 1, 0, NSEG)]), liftTmp[i] = L[i];
  for (let i = n0; i <= NSEG; i++) chain[i].y = Math.min(topAt(i), chain[i].y + L[i] * 0.3);
  // それでも急に折れている所は、となりの点の真ん中へ寄せてならす（岩の角を越えるときなど）
  const a = new THREE.Vector3(), b = new THREE.Vector3(), mid = new THREE.Vector3();
  for (let it = 0; it < 6; it++) {
    for (let i = Math.max(n0, 2); i < NSEG; i++) {
      a.copy(chain[i]).sub(chain[i - 1]).normalize(); b.copy(chain[i + 1]).sub(chain[i]).normalize();
      if (a.dot(b) < 0.93) { mid.addVectors(chain[i - 1], chain[i + 1]).multiplyScalar(0.5); chain[i].lerp(mid, 0.7); keepIn(chain[i], false, topAt(i)); }
    }
    for (let i = n0; i <= NSEG; i++) {
      d.copy(chain[i]).sub(chain[i - 1]);
      chain[i].copy(chain[i - 1]).addScaledVector(d, SEG / (d.length() || 1e-6));
    }
  }
  // 跳ね防止：どの点も 1 フレームで大きくは動かさない。前の点からの長さは保ったまま、前の位置の近くへ置き直す
  // （ガラスの角などで向きが急に変わると、尾がむちのように一瞬で振れて、瞬間移動したように見えるため）
  capMotion(n0);
}
function capMotion(n0, CAP = 0.012) {
  const d = tmpCap;
  for (let i = n0; i <= NSEG; i++) {
    d.copy(chain[i]).sub(fcPrev[i]);
    const m = d.length();
    if (m > CAP) chain[i].copy(fcPrev[i]).addScaledVector(d, CAP / m);
    d.copy(chain[i]).sub(chain[i - 1]);
    chain[i].copy(chain[i - 1]).addScaledVector(d, SEG / (d.length() || 1e-6));
  }
}
// くつろぐとき：頭を追うのをやめ、体の重みでゆっくり沈んで、床や岩に寄りかかる（とてもゆっくりなので、形が急に変わらない）
const rlLo = new Float32Array(NSEG + 1), rlTmp = new Float32Array(NSEG + 1);
function relaxChain(dt) {
  for (let i = 0; i <= NSEG; i++) {
    const p = chain[i]; fcPrev[i].copy(p);
    rlLo[i] = inHideGap(p) ? YLOW : Math.max(YLOW, rockH(p.x, p.z) + 0.07);
  }
  for (let i = 0; i <= NSEG; i++) { let m = 0; for (let k = -2; k <= 2; k++) m = Math.max(m, rlLo[clamp(i + k, 0, NSEG)]); rlTmp[i] = m; }
  for (let n = 0; n < 4; n++) for (let i = 0; i <= NSEG; i++) rlLo[i] = rlTmp[i], rlTmp[i] = (rlTmp[Math.max(0, i - 1)] + 2 * rlTmp[i] + rlTmp[Math.min(NSEG, i + 1)]) / 4;
  const k = mood.rest;
  // 頭も体といっしょに沈む（首の所から前はひとかたまり）
  const fall = (i) => clamp((rlTmp[i] - chain[i].y) * 0.8, -0.035 * k, 0.05) * dt;
  const h = fall(HEAD_N);
  for (let i = 0; i <= HEAD_N; i++) chain[i].y += h;
  for (let i = HEAD_N + 1; i <= NSEG; i++) chain[i].y += fall(i);
  // 急な曲がりを、少しずつほどく
  for (let i = HEAD_N + 1; i < NSEG; i++) { tmpCap.addVectors(chain[i - 1], chain[i + 1]).multiplyScalar(0.5); chain[i].lerp(tmpCap, Math.min(0.3, dt * 2 * k)); }
  for (let i = HEAD_N + 1; i <= NSEG; i++) keepIn(chain[i], false);
  renormChain();
  capMotion(HEAD_N + 1, 0.06 * dt);
}
const tmpCap = new THREE.Vector3();
const liftBuf = new Float32Array(NSEG + 1), liftTmp = new Float32Array(NSEG + 1);

// くさり → キットの道すじテクスチャ（32 点。1 行目が体の線、2 行目が体の横向き。どちらも魚の模型の座標で）
let fish = null, meshRef = null;
const NP = 32;
const pathData = new Float32Array(NP * 2 * 4);
const pathTex = new THREE.DataTexture(pathData, NP, 2, THREE.RGBAFormat, THREE.FloatType);
pathTex.minFilter = pathTex.magFilter = THREE.NearestFilter;
const P = Array.from({ length: NP }, () => new THREE.Vector3()), T = P.map(() => new THREE.Vector3()), Sd = P.map(() => new THREE.Vector3());
const Minv = new THREE.Matrix4(), tv = new THREE.Vector3(), upv = new THREE.Vector3(), prevUp = new THREE.Vector3(0, 1, 0);
let wiggle = { amp: 0.012, ph: 0, k: 8 };
const HEAD_RIGID = 0.14;                   // 頭の曲がらない長さ（体の長さに対する割合）
function samplePath() {
  for (let i = 0; i < NP; i++) {
    const f = i / (NP - 1) * NSEG, j = Math.min(NSEG - 1, Math.floor(f));
    P[i].lerpVectors(chain[j], chain[j + 1], f - j);
  }
  // 頭（口先からえらの黒いくぼみまで）は骨があって曲がらないので、まっすぐにする
  {
    const fh = HEAD_RIGID * NSEG, j = Math.floor(fh), q = new THREE.Vector3().lerpVectors(chain[j], chain[j + 1], fh - j);
    const dir = chain[0].clone().sub(q).normalize();   // えらの所から鼻先への向き
    for (let i = 0; i < NP; i++) {
      const sl = i / (NP - 1);
      if (sl < HEAD_RIGID) { P[i].copy(q).addScaledVector(dir, (HEAD_RIGID - sl) * LEN); P[i].y = Math.min(P[i].y, yTop + 0.02); }
    }
  }
  const tang = () => { for (let i = 0; i < NP; i++) T[i].subVectors(P[Math.max(0, i - 1)], P[Math.min(NP - 1, i + 1)]).normalize(); };
  tang();
  // くねくね：横（水平）へ、尾に向かって大きくなる波を足す
  if (wiggle.amp > 0) {
    // ガラスの外へ出るなら、波を体じゅう同じだけ弱める（点ごとに変えると間隔がばらつく）
    let g = 1;
    for (let i = 1; i < NP; i++) {
      const s = i / (NP - 1);
      tv.crossVectors(T[i], UP); if (tv.lengthSq() < 1e-6) continue; tv.normalize();
      const off = Math.abs(wiggle.amp * sstep(0.15, 0.6, s) * (0.6 + 0.4 * s));
      const room = Math.min(P[i].x - BX0 + 0.01, BX1 + 0.01 - P[i].x, BZ + 0.01 - Math.abs(P[i].z));
      if (off > 1e-6) g = Math.min(g, Math.max(0, room / off));
    }
    for (let i = 1; i < NP; i++) {
      const s = i / (NP - 1);
      tv.crossVectors(T[i], UP); if (tv.lengthSq() < 1e-6) continue; tv.normalize();
      // 波を足すとガラスの外へ出る所は、その点だけ波を足さない（点を押しつぶさない）
      const off = wiggle.amp * sstep(0.15, 0.6, s) * (0.6 + 0.4 * s) * Math.sin(wiggle.ph - s * wiggle.k);
      P[i].addScaledVector(tv, off * g);
    }
    tang();
  }
  // 体の上向きを頭から順に送る（縦に曲げても体がねじれない）
  // 前のフレームの上向きを引きつぎ、少しずつ真上へ戻す（頭が真上・真下を向いてもねじれない）
  tv.copy(UP).addScaledVector(T[0], -UP.dot(T[0]));
  upv.copy(prevUp).addScaledVector(T[0], -prevUp.dot(T[0]));
  if (upv.lengthSq() < 1e-4) upv.copy(tv);
  upv.normalize();
  if (tv.lengthSq() > 1e-4) upv.lerp(tv.normalize(), 0.08).normalize();
  prevUp.copy(upv);
  for (let i = 0; i < NP; i++) {
    upv.addScaledVector(T[i], -upv.dot(T[i])).normalize();
    Sd[i].crossVectors(T[i], upv).normalize();
  }
}
function applyPath() {
  fish.object.updateMatrixWorld(true);
  Minv.copy(meshRef.matrixWorld).invert();
  for (let i = 0; i < NP; i++) {
    tv.copy(P[i]).applyMatrix4(Minv);
    pathData.set([tv.x, tv.y, tv.z, 1], i * 4);
    tv.copy(Sd[i]).transformDirection(Minv);
    pathData.set([tv.x, tv.y, tv.z, 0], (NP + i) * 4);
  }
  pathTex.needsUpdate = true;
}

// ---- 動き ----
// mode：ボタンで選ぶ（'home' 定位置 / 'cruise' 回遊 / 'free' 自由）
// act：いまの動き（'rest' 休む / 'raise' 頭を上げる / 'feedHome' 定位置で食べる / 'leave' 泳ぎ出す / 'swim' 泳ぐ / 'gohome' 帰る / 'settle' 定位置に収まる）
let mode = 'free', act = 'rest', actT = 0, freeLeft = 50, restLeft = 4;   // はじめは自由（定位置で少し休んでから泳ぎ出す）
const pose = { rise: 0, look: 0, out: 0 }, poseT = { rise: 0, look: 0 };
let raiseLook = 0, raiseHold = 6;
const head = { yaw: 0, pitch: 0, v: 0, side: 0 };   // side：大きく向き直るときの回る向き（0 は決めていない）
let exitT = 0;
let swimTarget = new THREE.Vector3(), targetT = 0, homeStep = 0;
const hideRise = { on: false, k: 0, look: 0 };   // 岩の陰からの伸び上がり（look：手前へ顔を向ける角度）
let lookAt = null, hideTime = 15;            // hideTime：自由のとき、岩の奥に隠れている秒数
const settleFrom = Array.from({ length: NSEG + 1 }, () => new THREE.Vector3());
const tmpChain = Array.from({ length: NSEG + 1 }, () => new THREE.Vector3());
const tmpV = new THREE.Vector3();

function setAct(a) { act = a; actT = 0; }
function startSwim(fromHome = true) {
  setAct('swim');
  head.yaw = Math.atan2(chain[0].x - chain[3].x, chain[0].z - chain[3].z);
  { const d = chain[0].clone().sub(chain[HEAD_N]); head.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z)); head.yaw = Math.atan2(d.x, d.z); }
  head.v = 0.04;          // 岩の前で、手前・上へ向きを変えながらゆっくり出る
  pickTarget();
  swimTarget.set(chain[0].x + 0.08, 0.14, 0.2);   // まず手前の低い所へ（ガラスより少し奥）
  exitT = 4;                               // 出てすぐは、ほとんど進まずに頭を手前へ向ける
  mood.kind = 'normal'; mood.t = rnd(5, 14); mood.v = 1; mood.settled = mood.out = false;   // 泳ぎ出しはふつうの気分から
  if (!fromHome) { exitT = -2; pickTarget(); }
}
// 最後に押したボタンだけが効く：いまの動き（えさを追う・ガラスを見に来る・泳ぎ出す途中など）を取りやめて、すぐ新しい動きへ
function setMode(m) {
  mode = m;
  lookAt = null;
  if (food.active) food.ignored = true;
  if (act === 'swim') exitT = Math.min(exitT, -1.6);          // 泳ぎ出しの待ちを打ち切る
  if (act === 'leave' && m === 'home') { setAct('rest'); updateButtons(); return; }   // 穴から出る途中なら、そのまま戻る
  if (act === 'feedHome' && m === 'home') { updateButtons(); return; }                // 頭を下ろして休む
  if (act === 'hidden') { if (m !== 'hide') unhide(); }
  else if (m === 'home') { if (act === 'swim') { setAct('gohome'); homeStep = 0; } }
  else if (act === 'rest' || act === 'raise' || act === 'feedHome') setAct('leave');
  else if (act === 'swim') pickTarget();
  else if (act === 'crawl' && ((crawl.next === 'rest') !== (m === 'home') || (crawl.next === 'hidden') !== (m === 'hide'))) startSwim(false);
  else if ((act === 'gohome' && m !== 'home') || (act === 'gohide' && m !== 'hide')) { setAct('swim'); exitT = -2; pickTarget(); }   // 向かう途中で別のボタン
  updateButtons();
}
function unhide() {
  // すき間に沿って前（右）へ進みながら、ゆっくり上がって出てくる
  startSwim(false);
  if (hideRise.k > 0.15) { hideRise.k = 0; return; }   // 伸び上がっているときは、そのまま泳ぎ出す
  hideRise.k = 0;
  exitT = 3.5;
  swimTarget.set(0.62, 0.2, HIDE_Z + 0.04);   // 目標を低めに置き、前へ進むのが主で、上がるのは少しずつ
}
function startRaise(look = 0, hold = 6) {
  if (act !== 'rest' && act !== 'raise') return;
  raiseLook = look; raiseHold = hold;
  setAct('raise');
}

// 回遊の道：岩の上の高さを回る長円
const LOOP = { x: -0.1, a: 0.5, r: 0.21, y: 0.57, yf: 0.3 };
const loopLen = 4 * LOOP.a + 2 * Math.PI * LOOP.r;
function loopPoint(u, out) {
  u = ((u % loopLen) + loopLen) % loopLen;
  const { x, a, r, y } = LOOP;
  if (u < 2 * a) return out.set(x - a + u, LOOP.yf, r);                  // 手前は岩の前を低く
  u -= 2 * a;
  if (u < Math.PI * r) { const t = u / r; return out.set(x + a + r * Math.sin(t), approach(LOOP.yf, y, sstep(0, Math.PI, t)), r * Math.cos(t)); }
  u -= Math.PI * r;
  if (u < 2 * a) return out.set(x + a - u, y + 0.02, -r);
  u -= 2 * a;
  const t = u / r; return out.set(x - a - r * Math.sin(t), approach(y, LOOP.yf, sstep(0, Math.PI, t)), -r * Math.cos(t));
}
function nearestLoopU(p) {
  let best = 0, bd = 9;
  for (let i = 0; i < 160; i++) { const u = i / 160 * loopLen; const d = loopPoint(u, tmpV).distanceToSquared(p); if (d < bd) { bd = d; best = u; } }
  return best;
}
// 自由のときの気分（w：昼・夜の出やすさ、t：続く秒数の幅、v：泳ぐ速さ）
//   normal ふつうに泳ぐ / slow ゆっくり泳ぐ / floor 床の近くを這う / pause 止まって見回す
//   dash 急に速く泳ぐ / wave 上下にうねりながら横切る / glass ガラスぎわを行き来する / peek ガラスごしにこちらを見に来る
//   lounge 床に体をあずけてくつろぐ / drape 岩の上にあごと体をのせて休む
//   bubble 泡の柱をくぐってたわむれる / spout 泡の出る所の水面から顔を出す
//   surface 水面近くへ上がって息つぎのように止まる / sniff 岩の上をかぎまわる / round 岩のまわりを大きく回る
const MOODS = {
  normal:  { w: [16, 18], t: [8, 18],  v: 0.13 },
  slow:    { w: [13, 8],  t: [10, 22], v: 0.06 },
  floor:   { w: [9, 14],  t: [12, 20], v: 0.06 },
  pause:   { w: [9, 4],   t: [3, 7],   v: 0.012 },
  dash:    { w: [6, 12],  t: [3, 6],   v: 0.27 },
  wave:    { w: [11, 11], t: [12, 22], v: 0.13 },
  glass:   { w: [10, 9],  t: [14, 24], v: 0.1 },
  peek:    { w: [8, 6],   t: [14, 18], v: 0.14 },
  surface: { w: [7, 7],   t: [10, 16], v: 0.1 },
  sniff:   { w: [11, 14], t: [12, 22], v: 0.05 },
  lounge:  { w: [14, 5],  t: [45, 55], v: 0.09 },
  drape:   { w: [14, 6],  t: [28, 45], v: 0.09 },
  bubble:  { w: [12, 12], t: [16, 26], v: 0.1 },
  spout:   { w: [10, 10], t: [26, 32], v: 0.11 },
  round:   { w: [9, 10],  t: [16, 30], v: 0.14 },
};
const rnd = (a, b) => a + Math.random() * (b - a);
const mood = { kind: 'normal', t: 12, yaw0: 0, v: 1, dir: 1, u: 0, ph: 0, recent: [], rest: 0, step: 0, settled: false, out: false };   // rest：くつろぎの深さ（0 泳いでいる〜1 体をすっかりあずけている）
const nearBub = (p) => Math.hypot(p.x - BUB_X, p.z - BUB_Z);   // 泡の柱からの水平の距離
function nextMood(force) {
  // 最近した動き 3 つは選ばない（同じ動きがくり返して見えないように）
  mood.recent.push(mood.kind); if (mood.recent.length > 3) mood.recent.shift();
  const c = Object.keys(MOODS).filter((k) => !mood.recent.includes(k)), wi = night.on ? 1 : 0;
  let r = Math.random() * c.reduce((a, k) => a + MOODS[k].w[wi], 0), kind = c[c.length - 1];
  for (const k of c) { r -= MOODS[k].w[wi]; if (r < 0) { kind = k; break; } }
  mood.kind = force || kind; mood.settled = mood.out = false;
  mood.t = rnd(...MOODS[mood.kind].t);
  mood.v = rnd(0.8, 1.25);                 // 速さは毎回少し違う
  mood.dir = Math.random() < 0.5 ? -1 : 1;
  mood.ph = Math.random() * 6.28;
  mood.u = nearestLoopU(chain[0]);
  mood.yaw0 = head.yaw;
  pickTarget();
  if (mood.kind === 'peek') {
    const x = rnd(-0.7, 0.5);
    lookAt = { p: new THREE.Vector3(x, clamp(Math.max(rnd(0.2, 0.55), rockH(x, BZ - 0.1) + 0.12), YLOW + 0.03, YTOP - 0.02), BZ - 0.1), t: 0, hold: rnd(2, 5) };
  }
}
function pickTarget() {
  targetT = 0;
  const k = mode === 'free' ? mood.kind : 'normal';
  const over = (x, z, y) => swimTarget.set(x, clamp(Math.max(rockH(x, z) + 0.12, y), YLOW + 0.02, YTOP - 0.02), z);   // 岩の上は岩の高さより上
  if (k === 'lounge') {
    // 手前の床の端へ行ってから、反対の端へ這っていって、体をのばして寝そべる
    mood.dir = chain[0].x > -0.12 ? 1 : -1; mood.step = 0;
    const e = loungePaths[mood.dir]; swimTarget.copy(e[e.length - 1]); swimTarget.x += mood.dir * 0.3;
  }
  else if (k === 'drape') { const x = chain[0].x > -0.12 ? rnd(-0.6, -0.4) : rnd(0.3, 0.5); swimTarget.set(x, rockH(x, 0) + 0.1, 0); }   // 反対側の岩の上
  else if (k === 'floor') {
    // 岩の手前の床（岩とガラスの間の帯）を、いま向いている側の端まで這っていく（せまいので折り返さない）
    swimTarget.set(Math.sin(head.yaw) >= 0 ? 0.6 : -0.8, 0.1, 0.205);
  } else if (k === 'slow') over(rnd(-0.7, 0.5), rnd(-0.15, 0.2), rnd(0.2, 0.62));   // 高さもいろいろに
  else if (k === 'bubble') {
    // 泡の柱の左右へ交互に（柱を横切る）。高さは毎回変える
    mood.dir = chain[0].x > BUB_X ? -1 : 1;
    over(BUB_X + mood.dir * rnd(0.12, 0.2), rnd(-0.27, -0.22), rnd(0.35, 0.62));
  } else if (k === 'spout') swimTarget.set(BUB_X, YTOP - 0.04, -0.24);
  else if (k === 'wave' || k === 'glass') {
    // いまいる側と反対の端へ。glass は手前のガラスぎわ
    const x = chain[0].x > -0.12 ? rnd(-0.75, -0.5) : rnd(0.35, 0.55);
    over(x, k === 'glass' ? rnd(0.17, 0.22) : rnd(-0.12, 0.18), k === 'glass' ? rnd(0.15, 0.5) : rnd(0.3, 0.5));
  } else if (k === 'surface') over(rnd(-0.6, 0.4), rnd(-0.12, 0.15), YTOP);
  else if (k === 'sniff') {
    // 近くの岩の上の、すこし離れた所
    const c = chain[0].x < 0 ? -0.5 : 0.35;
    over(c + rnd(-0.25, 0.2), rnd(-0.12, 0.12), 0);
  } else if (k === 'dash') {
    const x = chain[0].x > -0.12 ? rnd(-0.75, -0.4) : rnd(0.25, 0.55);
    over(x, rnd(-0.12, 0.18), rnd(0.3, 0.62));
  } else over(rnd(-0.7, 0.5), rnd(-0.18, 0.2), rnd(0.35, 0.64));
}

// えさ：冷凍のキビナゴ（キットの魚を動かさずに使う）と、イカの切り身を交互に
let kibi = null;
const squidGeo = new THREE.BoxGeometry(0.05, 0.004, 0.014, 10, 1, 2);
{ const p = squidGeo.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + 5 * p.getX(i) ** 2); squidGeo.computeVertexNormals(); }
const squid = new THREE.Mesh(squidGeo, new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.4, emissive: 0x2a241c }));
squid.visible = false; scene.add(squid);
const food = { obj: null, active: false, vy: 0, spin: 0, n: 0, stopY: 0 };
function dropFood() {
  if (food.active && !food.ignored) return;
  if (food.active) food.obj.visible = false;   // 追わなくなったえさは片づけて、新しく落とす
  food.ignored = false;
  food.n++;
  food.obj = (food.n % 2 === 1 && kibi) ? kibi.object : squid;
  let x, z;
  food.stopY = 0;
  if (mode === 'home' && (act === 'rest' || act === 'raise')) {
    // 頭を上げて届く所へ落とす
    const reach = homeChain(1, 0, tmpChain)[0];
    x = reach.x; z = reach.z; food.stopY = reach.y;
    setAct('feedHome');
  } else {
    // 岩のない手前の床（頭が届く所）を選んで落とす
    for (let k = 0; k < 40; k++) {
      x = -0.75 + Math.random() * 1.33; z = 0.12 + Math.random() * 0.14;
      if (rockH(x, z) < 0.01 && rockH(x, z - 0.06) < 0.03) break;
    }
  }
  food.t = 0;
  food.obj.position.set(x, H - 0.03, z);
  waveDrop(x, z, 0.04, WV.range * 0.9);   // ぽちゃん
  sndSplash(0.15);
  food.obj.rotation.set(Math.random() * 0.5, Math.random() * 6, 0.3);
  food.obj.visible = true;
  food.active = true; food.vy = 0; food.spin = (Math.random() - 0.5) * 2;
}
function updateFood(dt, now) {
  if (!food.active) return;
  const o = food.obj;
  // 届かないまま時間がたったら、えさは消えて、いつもの動きに戻る
  food.t = (food.t || 0) + dt;
  if (food.t > 40) { food.active = false; o.visible = false; return; }
  food.vy = approach(food.vy, 0.06, Math.min(1, dt * 2));
  const floorY = Math.max(0.025, food.stopY, rockH(o.position.x, o.position.z) - 0.03);
  if (o.position.y > floorY) {
    o.position.y = Math.max(floorY, o.position.y - food.vy * dt);
    o.rotation.y += food.spin * dt;
    o.rotation.z = 0.3 + Math.sin(now * 2.3) * 0.25;
    o.position.x += Math.sin(now * 1.7) * 0.0003;
  } else o.rotation.z = approach(o.rotation.z, 0, Math.min(1, dt * 3));
}
let biteT = 0;
const breath = { yawn: 0, next: 30 };   // あくびの残り秒数・次のあくびまで
const lungeDir = new THREE.Vector3();
// えさを取りに行くか（ボタンでほかの動きを選んだら、いまのえさは追わない）
const wantFood = () => food.active && !food.ignored;
function eat() {
  food.active = false; food.obj.visible = false; biteT = 0.5;
  // 水面の近くで食いついたら、水面がばしゃっと揺れる
  const h = chain[0], k = sstep(YTOP - 0.25, YTOP, h.y);
  if (k > 0) { waveDrop(h.x, h.z, 0.06, -WV.range * 1.2 * k); sndSplash(0.5 + 0.5 * k); }
}

// ガラスをタップ：その場所を見に来る（定位置では頭を上げてそちらを向く）
const ripple = new THREE.Mesh(new THREE.RingGeometry(0.02, 0.026, 48), noFog(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false })));
ripple.material.userData.keepLit = true;
scene.add(ripple);
let rippleT = 9;
function tapGlass(p) {
  ripple.position.set(p.x, p.y, Z1 + 0.006); rippleT = 0;
  if (act === 'swim') {
    lookAt = { p: new THREE.Vector3(clamp(p.x, -0.85, 0.6), clamp(Math.max(p.y, rockH(p.x, BZ - 0.1) + 0.12), YLOW + 0.03, YTOP - 0.02), BZ - 0.1), t: 0 };
  } else if (act === 'hidden') {
    lookAt = { p: new THREE.Vector3(clamp(p.x, -0.85, 0.6), clamp(Math.max(p.y, rockH(p.x, BZ - 0.1) + 0.12), YLOW + 0.03, YTOP - 0.02), BZ - 0.1), t: 0 };
    unhide();
  } else if (act === 'rest') {
    // 定位置からも泳いで見に来る（見終わったら、定位置のときは帰る）
    lookAt = { p: new THREE.Vector3(clamp(p.x, -0.85, 0.6), clamp(Math.max(p.y, rockH(p.x, BZ - 0.1) + 0.12), YLOW + 0.03, YTOP - 0.02), BZ - 0.1), t: 0 };
    setAct('leave');
  }
}
{
  let down = null;
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6 || performance.now() - down.t > 500) return;
    if (camera.position.z < Z1) return;
    ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const t = (Z1 - ray.ray.origin.z) / ray.ray.direction.z;
    if (!(t > 0)) return;
    const p = ray.ray.at(t, new THREE.Vector3());
    if (Math.abs(p.x) < W / 2 && p.y > 0 && p.y < H) tapGlass(p);
  });
}

// ボタン
const btn = { home: document.getElementById('bHome'), cruise: document.getElementById('bCruise'), free: document.getElementById('bFree'), hide: document.getElementById('bHide') };
btn.home.onclick = () => setMode('home');
btn.cruise.onclick = () => setMode('cruise');
btn.free.onclick = () => setMode('free');
btn.hide.onclick = () => setMode('hide');
document.getElementById('bFeed').onclick = () => dropFood();
document.getElementById('bView').onclick = () => { fitView(true); };
function updateButtons() { for (const k in btn) btn[k].classList.toggle('on', mode === k); }

function updateFish(dt) {
  if (!fish) return;
  actT += dt;
  const now = performance.now() / 1000;
  updateFood(dt, now);
  let speed = 0, turnRate = 0, swimming = false;
  if (act === 'rest' || act === 'raise' || act === 'feedHome' || act === 'leave') {
    if (act === 'rest') {
      poseT.rise = 0; poseT.look = 0;
      restLeft -= dt;
      if (wantFood() && mode === 'home') {
        // 頭を上げて届く所なら上げて食べる。届かない所なら泳いで取りに行く
        const r = homeChain(1, 0, tmpChain)[0], o = food.obj.position;
        if (Math.hypot(o.x - r.x, o.z - r.z) < 0.05) { food.stopY = r.y; food.miss = 0; setAct('feedHome'); }
        else { food.stopY = 0; setAct('leave'); }
      }
      // 休んでいる間に、ときどき頭を上げてあたりを見回す
      if (act === 'rest' && mode === 'free' && restLeft > 12 && Math.random() < dt / 22) startRaise(rnd(-0.5, 0.5), Math.random() < 0.5 ? rnd(3, 7) : rnd(14, 30));
      if (act === 'rest' && mode === 'free' && restLeft <= 0) setAct('leave');
      if ((mode === 'cruise' || mode === 'hide') && actT > 0.5) setAct('leave');   // 定位置へ戻る途中で押されていたとき
    } else if (act === 'raise') {
      // 3 秒で上げて、しばらく見て、3 秒で戻す
      const up = actT < raiseHold + 1.5;
      poseT.rise = up ? 1 : 0;
      poseT.look = raiseLook + (up ? Math.sin(actT * 0.7) * 0.12 : 0);
      if (!up && pose.rise < 0.02) setAct('rest');
    } else if (act === 'feedHome') {
      const reach = homeChain(1, 0, tmpChain)[0];
      poseT.rise = wantFood() ? (food.obj.position.y < reach.y + 0.35 ? 1 : 0.25) : (actT < 2 ? 1 : 0);
      poseT.look = 0;
      if (wantFood() && chain[0].distanceTo(food.obj.position) < 0.07) { eat(); actT = 0; }
      // 頭を上げきっても届かない（取りそこねた）ときは、えさを床まで落として泳いで取りに行く
      else if (wantFood() && pose.rise > 0.9 && (food.obj.position.y <= food.stopY + 0.002 || food.t > 8)) {
        food.miss = (food.miss || 0) + dt;
        if (food.miss > 1.2) { food.stopY = 0; food.miss = 0; setAct('leave'); }
      }
      if (!wantFood() && actT > 2 && pose.rise < 0.02) setAct('rest');
    } else if (act === 'leave') {
      // 頭は上げずに、穴から後ろへ下がって頭を出したら泳ぎ出す
      poseT.rise = 0; poseT.look = 0;
      // 下がる量は下の共通の所で（ここでも足すと 2 倍の速さになっていた）
      if (pose.out >= OUT - 0.002 && pose.rise < 0.05) startSwim();   // 頭を上げていたら、下ろしてから泳ぎ出す
    }
    if (act !== 'swim') {
      // 穴の中では頭を上げない：先に下がって頭を出してから上げ、下ろしてから穴へ戻る
      const k = Math.min(1, dt * 0.9);
      const wantOut = act === 'leave' || poseT.rise > 0 || pose.rise > 0.01;
      // 穴から出るときは、じわっとゆっくり下がる（はじめは特にゆっくり）。戻るときは今までどおり
      const outRate = act === 'leave' ? 0.055 * (0.45 + 0.55 * sstep(0, 0.06, pose.out)) : 0.16;
      pose.out = clamp(pose.out + (wantOut ? 1 : -1) * dt * outRate, 0, OUT);
      const ready = pose.out > OUT - 0.005;
      pose.rise = approach(pose.rise, ready ? poseT.rise : 0, k);
      pose.look = approach(pose.look, ready ? poseT.look : 0, k);
      homeChain(sstep(0, 1, pose.rise), pose.look, chain, sstep(0, OUT, pose.out) * OUT);
    }
  } else if (act === 'hidden') {
    // 自由のとき：少し隠れてから、岩の陰から伸び上がって、しばらくくつろぐ（隠れたままのこともある）
    const up = mode === 'free' && hideRise.on && actT > 4 && actT < hideTime - 6;
    hideRise.k = clamp(hideRise.k + (up ? dt / 7 : -dt / 6), 0, 1);      // 7 秒かけてゆっくり上げ、6 秒で下ろす
    if (hideRise.k > 0) hideRiseChain(sstep(0, 1, hideRise.k), hideRise.look + 0.16 * Math.sin(now * 0.23) + 0.06 * Math.sin(now * 0.61), chain);
    else for (let i = 0; i <= NSEG; i++) chain[i].copy(hidePath[i]);
    if (wantFood() || (mode !== 'hide' && (mode !== 'free' || lookAt || actT > hideTime))) unhide();               // えさが来たら出てくる
  } else if (act === 'unhide') {
    // 隠れた形のまま、真上へ出る
    const t = sstep(0, 1, actT / 2.6);
    for (let i = 0; i <= NSEG; i++) chain[i].copy(settleFrom[i]).setY(approach(settleFrom[i].y, 0.56, t));
    if (t >= 1) startSwim(false);
  } else if (act === 'crawl') {
    const v = (crawl.next === 'hidden' ? 0.2 : 0.12) * Math.min(1, 0.25 + crawl.u / 12);
    crawl.u = Math.max(0, crawl.u - v * dt / SEG);
    // 頭は道すじに乗せる（入り始めのずれは 1 秒ほどで消す）。体はまず頭のあとをたどり、3 秒かけて道すじへ寄せる
    // （いきなり体ごと道すじへ乗せると、体が別の所にあったときに瞬間移動して見える）
    const k = Math.exp(-actT / 1.0), w = sstep(0, 1, actT / 3);
    const keep = chain.map((v) => v.clone());
    let n = 0;
    for (; n <= NSEG && crawl.u + n <= crawl.path.length - 1; n++) pathAt(crawl.path, crawl.u + n, crawlTmp[n]).addScaledVector(crawl.off, k);
    chain[0].copy(crawlTmp[0]);
    for (let i = 1; i < HEAD_N; i++) chain[i].copy(chain[i - 1]).addScaledVector(tmpV.copy(chain[HEAD_N]).sub(chain[0]).normalize(), SEG);   // 頭はまっすぐ
    followChain(HEAD_N);
    if (w > 0) {
      for (let i = 1; i < n; i++) chain[i].lerp(crawlTmp[i], w);
      renormChain();
    }
    for (let i = 1; i <= NSEG; i++) fcPrev[i].copy(keep[i]);
    capMotion(HEAD_N + 1);   // 体の点も 1 フレームで大きく動かさない（頭は道すじどおり）
    swimming = true; speed = v;
    if (crawl.u <= 0 && actT > 0.5) {
      if (crawl.next === 'hidden') { setAct('hidden'); hideRise.on = Math.random() < 0.8; hideRise.k = 0; hideRise.look = rnd(-0.75, -0.2); hideTime = hideRise.on ? rnd(32, 60) : rnd(8, 20); }
      else if (crawl.next === 'lounge') {
        // 着いたら、そのまま力をぬいて寝そべる
        startSwim(false); head.v = 0;
        if (mode === 'free') { mood.kind = 'lounge'; mood.settled = true; mood.yaw0 = head.yaw; mood.t = rnd(20, 40); }
      }
      else { pose.rise = 0; pose.look = 0; pose.out = 0; restLeft = restTime(); setAct('rest'); }
    }
  } else if (act === 'settle') {
    const t = sstep(0, 1, actT / 2.6);
    homeChain(0, 0, tmpChain, 0);
    for (let i = 0; i <= NSEG; i++) chain[i].lerpVectors(settleFrom[i], tmpChain[i], t);
    renormChain();
    if (t >= 1) { pose.rise = 0; pose.look = 0; pose.out = 0; restLeft = restTime(); setAct('rest'); }
  }
  if (act === 'swim' && mode === 'home' && !lookAt && !wantFood() && exitT < -1.5) { setAct('gohome'); homeStep = 0; }
  if (act === 'swim' && mode === 'hide' && !lookAt && !wantFood() && exitT < -1.5) { setAct('gohide'); homeStep = 0; }   // 泳ぎ出す途中で定位置を押されたとき
  if (act === 'swim' || act === 'gohome' || act === 'gohide') {
    swimming = true;
    let target = swimTarget, want = 0.15;
    targetT += dt;
    if (act === 'swim' && exitT > -1.5) {
      // 穴から出てすぐ：手前の低い所へ頭を向けて出る
      target = swimTarget; want = 0.1;
      if (exitT <= -1.5) pickTarget();
    } else if (act === 'gohide') {
      // 岩の上を通って奥へ回り、すき間の上を右へ進んでから、真下へ下りる
      // 奥の上を右から左へ進み、道すじの端から隠れ場所へ入っていく
      const last = hidePath.length - 1;
      const WP = [new THREE.Vector3(0.35, 0.56, HIDE_Z + 0.02), hidePath[last]];
      target = WP[homeStep]; want = 0.24;   // 隠れるときは急いで
      if (chain[0].distanceTo(target) < 0.12) homeStep++;
      if (homeStep > 1) startCrawl(hidePath, last, 'hidden');
      else if (actT > 45) { homeStep = 0; actT = 0; }   // やり直す
    } else if (act === 'gohome') {
      // 左の手前へ回り、底へ下りて、定位置の体の線に乗る
      const P3 = homeChain(0, 0, tmpChain, 0);
      // 左の上 → 左の手前の床 → 定位置の体の線。体の線には、穴のある右へ向かう向きで乗る（逆向きで着くと、そこで急に向きを変えてしまう）
      const WP = [new THREE.Vector3(-0.78, 0.38, 0.04), new THREE.Vector3(-0.68, 0.15, 0.2), homeBase[44].clone()];
      target = WP[homeStep]; want = homeStep === 2 ? 0.12 : 0.15;
      if (chain[0].distanceTo(target) < (homeStep === 2 ? 0.15 : 0.14)) homeStep++;
      if (homeStep > 2) startCrawl(homeBase.slice(0, NSEG + 1), 44, 'rest');
      else if (actT > 40) { homeStep = 0; actT = 0; }   // うまく近づけなかったら、最初の場所からやり直す（瞬間移動はしない）   // 尾の先より後ろ（ガラスの外）は使わない   // 定位置の体の線の上を進んで、穴へ頭を入れる
    } else if (wantFood() && food.obj.position.y < H - 0.08) {
      target = food.obj.position; want = chain[0].distanceTo(target) < 0.25 ? 0.08 : 0.2;
      const d = chain[0].clone().sub(target);
      if (Math.hypot(d.x, d.z) < 0.08 && Math.abs(d.y) < 0.12) eat();
    } else if (lookAt) {
      target = lookAt.p;
      // 近くまで来たら止まって、ガラスのこちら側（見ている人）をじっと見る
      if (lookAt.t > 0 || chain[0].distanceTo(target) < 0.14) { lookAt.t += dt; want = 0.015; target = tmpV.set(lookAt.p.x, lookAt.p.y, Z1 + 2); }
      else want = 0.18;
      if (lookAt.t > (lookAt.hold || 4.5) || targetT > 25) { lookAt = null; pickTarget(); }
    } else if (mode === 'cruise') {
      target = loopPoint(nearestLoopU(chain[0]) + 0.3, tmpV).clone(); want = 0.16;
    } else {
      want = 0.12 + 0.04 * Math.sin(now * 0.3);
      if (mode === 'free') {
        mood.t -= dt;
        if (mood.t <= 0) nextMood();
        // 速さは気分ごとに違い、泳ぎながらも不規則にゆらぐ（周期の違う波を重ねて、くり返しに見えないように）
        want = MOODS[mood.kind].v * mood.v * (1 + 0.16 * Math.sin(now * 0.37 + mood.ph) + 0.12 * Math.sin(now * 0.83 + mood.ph * 2));
        if (mood.kind === 'wave') target = tmpV.copy(swimTarget).setY(clamp(swimTarget.y + 0.2 * Math.sin(now * 0.75 + mood.ph), 0.15, YTOP - 0.02));
        else if (mood.kind === 'surface' && chain[0].y > YTOP - 0.05) want = 0.03;   // 水面の近くでは、ほとんど止まる
        else if (mood.kind === 'lounge' || mood.kind === 'drape') {
          // 着いたら（なかなか着かないときは、その場で）力をぬいて止まる。頭だけ、ときどきゆっくり向きを変える
          if (mood.kind === 'lounge' && mood.step === 0) {
            if (chain[0].distanceTo(swimTarget) < 0.16 || targetT > 14) { mood.step = 1; targetT = 0; const e = loungePaths[mood.dir]; swimTarget.copy(e[e.length - 1]); }
          } else if (mood.kind === 'lounge' && !mood.settled) {
            if (chain[0].distanceTo(swimTarget) < 0.17) startCrawl(loungePaths[mood.dir], loungePaths[mood.dir].length - 1, 'lounge');
            else if (targetT > 14) nextMood();          // うまく入れなかったら、ほかの気分へ
          } else if (!mood.settled && (chain[0].distanceTo(swimTarget) < 0.16 || targetT > 14)) { mood.settled = true; mood.yaw0 = head.yaw; mood.t = rnd(16, 32); }
          if (mood.settled) {
            want = 0;
            const y = mood.yaw0 + 0.22 * Math.sin(now * 0.21 + mood.ph) * Math.sin(now * 0.09);
            target = tmpV.set(chain[0].x + Math.sin(y) * 0.5, chain[0].y, chain[0].z + Math.cos(y) * 0.5);
          }
        }
        else if (mood.kind === 'spout') {
          if (!mood.settled && nearBub(chain[0]) < 0.12 && chain[0].y > YTOP - 0.16) { mood.settled = true; mood.yaw0 = head.yaw; mood.t = rnd(7, 12); }
          if (mood.settled) {
            // 顔を上へ向けて、泡にゆられながら水面から出す
            want = chain[0].y < H + 0.02 ? 0.035 : 0;
            const y = mood.yaw0 + 0.25 * Math.sin(now * 0.5 + mood.ph);
            target = tmpV.set(chain[0].x + Math.sin(y) * 0.1, chain[0].y + 0.3 + 0.05 * Math.sin(now * 0.9), chain[0].z + Math.cos(y) * 0.1);
          }
        }
        else if (mood.kind === 'round') target = loopPoint(nearestLoopU(chain[0]) + 0.3, tmpV);
        else if (mood.kind === 'sniff') {
          // 鼻先を左右に振りながら、止まったり進んだり
          const y = Math.atan2(swimTarget.x - chain[0].x, swimTarget.z - chain[0].z) + 0.5 * Math.sin(now * 1.1 + mood.ph);
          target = tmpV.set(chain[0].x + Math.sin(y) * 0.3, swimTarget.y, chain[0].z + Math.cos(y) * 0.3);
          want *= 0.5 + 0.7 * Math.max(0, Math.sin(now * 0.6 + mood.ph));
        }
        else if (mood.kind === 'pause') {
          // ほとんど止まって、ゆっくり左右を見回す
          want = 0.012;
          const y = mood.yaw0 + 0.7 * Math.sin(now * 0.45);
          target = tmpV.set(chain[0].x + Math.sin(y) * 0.5, chain[0].y + 0.02 * Math.sin(now * 0.3), chain[0].z + Math.cos(y) * 0.5);
        }
      }
      if (mode === 'free' && mood.kind === 'floor' && chain[0].distanceTo(swimTarget) < 0.15) nextMood();   // 端まで来たら、ほかの気分へ
      if (!(mode === 'free' && (mood.kind === 'pause' || mood.settled)) && (chain[0].distanceTo(swimTarget) < 0.14 || targetT > (mode === 'free' && !['normal', 'dash'].includes(mood.kind) ? 20 : 9))) pickTarget();
      if (mode === 'free') { freeLeft -= dt; if (freeLeft <= 0 && !mood.settled) { freeLeft = night.on ? rnd(80, 170) : rnd(45, 120); setAct(Math.random() < 0.25 ? 'gohide' : 'gohome'); homeStep = 0; } }
    }
    exitT -= dt;
    const inBub = act === 'swim' && mode === 'free' && (mood.kind === 'bubble' || mood.kind === 'spout') && !lookAt && !wantFood();
    const lazy = act === 'swim' && mode === 'free' && mood.settled && mood.kind !== 'spout' && !lookAt && !wantFood();
    // 顔を出すあいだだけ、高さの上限をゆっくり上げ下げする
    const up = inBub && mood.kind === 'spout' && mood.settled;
    yTop = clamp(yTop + (up ? 0.05 : -0.04) * dt, YTOP, H + 0.035);   // 鼻先だけ出す（もっと上げると、正面からは上の灰色の板に顔がかくれる）
    if (up && !mood.out && chain[0].y > H - 0.01) { mood.out = true; waveDrop(chain[0].x, chain[0].z, 0.05, WV.range * 0.6); sndSplash(0.3); }   // 顔が出た
    mood.rest = approach(mood.rest, lazy ? 1 : 0, Math.min(1, dt * (lazy ? 0.35 : 1.2)));
    if (act === 'swim' || act === 'gohome' || act === 'gohide') {
      const to = target.clone().sub(chain[0]);
      let wantYaw = Math.atan2(to.x, to.z), nearWall = false;
      // ガラスが近ければ、早めに真ん中へ向きを変える（ガラスを見つめているときは別）
      if (!(lookAt && lookAt.t > 0) && !lazy && !up) {
        const ah = chain[0].clone().addScaledVector(fwd(head.yaw, 0), 0.22);
        if (ah.x < BX0 + 0.02 || ah.x > BX1 - 0.02 || ah.z > BZ - 0.02 || (ah.z < -BZ + 0.02 && !inBub)) nearWall = true, wantYaw = Math.atan2(((BX0 + BX1) / 2 - chain[0].x) * 0.4, -chain[0].z * 2.5);
      }
      let wantPitch = clamp(Math.atan2(to.y, Math.hypot(to.x, to.z)), -0.7, up ? 1.2 : 0.7);
      // 先を見て、岩があれば早めに頭を上げて乗り越える（いきなり押し上げられないように）
      for (const L of [0.1, 0.2, 0.3]) {
        const ah = chain[0].clone().addScaledVector(fwd(head.yaw, 0), L);
        if ((onHomeLine(ah) && (act === 'gohome' || exitT > -1.5)) || inHideGap(ah)) continue;
        const need = rockH(ah.x, ah.z) + 0.09;
        if (need > chain[0].y - 0.03) wantPitch = Math.max(wantPitch, clamp(Math.atan2(need - chain[0].y, L), 0, 0.9));
      }
      head.v = approach(head.v, exitT > 0 ? 0.05 : want, Math.min(1, dt * 1.2));
      const maxTurn = lazy ? 0.12 : exitT > 0 ? 0.35 : Math.max(0.3, head.v / 0.16);   // その場で急に向きを変えない
      // 壁の前でほぼ真後ろへ向き直るときは、回り始めた向き（左・右）のまま回りきる
      // （壁に正面から向くと、左回りと右回りが毎フレーム入れかわって、その場で動けなくなるため）
      let dYaw = wrapA(wantYaw - head.yaw);
      if (!nearWall || Math.abs(dYaw) < 1.8) head.side = 0;
      else {
        if (!head.side) head.side = Math.sign(dYaw);
        if (Math.sign(dYaw) !== head.side) dYaw += head.side * Math.PI * 2;
      }
      const dy = clamp(dYaw, -maxTurn * dt, maxTurn * dt);
      head.yaw = wrapA(head.yaw + dy);
      head.pitch = approach(head.pitch, wantPitch, Math.min(1, dt * 2.2));
      // 頭はひとかたまり。えらの所（頭の後ろ）を支点に向きを変え、泳ぐ向きへ進む。首から尾はなめらかにたどる
      const hd = fwd(head.yaw, head.pitch);
      chain[HEAD_N].addScaledVector(hd, head.v * dt);
      if (up) { chain[HEAD_N].x += clamp(BUB_X - chain[0].x, -0.1, 0.1) * 0.35 * dt; chain[HEAD_N].z += clamp(BUB_Z + 0.04 - chain[0].z, -0.1, 0.1) * 0.35 * dt; }   // 泡の真上へ寄っていく
      { const y0 = chain[HEAD_N].y; keepIn(chain[HEAD_N], true, yTop);
        if (chain[HEAD_N].y > y0) chain[HEAD_N].y = y0 + (chain[HEAD_N].y - y0) * 0.2; }   // 岩へはゆっくり押し上げる
      chain[0].copy(chain[HEAD_N]).addScaledVector(hd, SEG * HEAD_N);
      { const y0 = chain[0].y; keepIn(chain[0], true, yTop);
        if (chain[0].y > y0) chain[0].y = y0 + (chain[0].y - y0) * 0.2; }
      // 頭の後ろだけ押し上げられて鼻先が下を向かないよう、鼻先も合わせて上げる
      chain[0].y = Math.min(yTop, Math.max(chain[0].y, chain[HEAD_N].y + Math.sin(head.pitch) * SEG * HEAD_N));
      { const d = chain[0].clone().sub(chain[HEAD_N]); d.setLength(SEG * HEAD_N); chain[0].copy(chain[HEAD_N]).add(d); }
      // 鼻先がガラスや水面の外へ出るなら、頭ごと内側へ戻す（頭を縮めない）
      { const c = chain[0], o = new THREE.Vector3(c.x - clamp(c.x, BX0, BX1), Math.max(0, c.y - yTop), c.z - clamp(c.z, -BZ, BZ));
        if (o.lengthSq() > 0) { chain[0].sub(o); chain[HEAD_N].sub(o); } }
      for (let i = 1; i < HEAD_N; i++) chain[i].lerpVectors(chain[0], chain[HEAD_N], i / HEAD_N);
      if (lazy && head.v < 0.02) relaxChain(dt); else followChain();
      speed = head.v; turnRate = dt > 0 ? dy / dt : 0;
    }
  }
  // くねくね：休むときはゆっくり小さく、泳ぐときは速く
  // ゆっくり泳ぐときは、くねくねもゆっくり小さく（速さ 0.15 で今までと同じ）
  wiggle.ph += dt * (swimming ? 1.2 + 13 * clamp(speed, 0, 0.2) : 0.9);
  wiggle.amp = approach(wiggle.amp, swimming ? clamp(0.012 + 0.12 * speed, 0.014, 0.03) : 0.012, Math.min(1, dt));
  wiggle.k = 8;   // 波の間隔は変えない（急に変えると体がびくっと動く）
  wiggle.clampRocks = swimming;
  // 魚の原点は体の真ん中に置く（見え方の切り替えや影のため）。形は道すじで決まる
  const mid = chain[NSEG >> 1];
  fish.object.position.copy(mid);
  fish.object.rotation.set(0, Math.atan2(chain[0].x - mid.x, chain[0].z - mid.z), 0);
  fish.setMotion('hover');   // キットの泳ぎの波は大きくてガラスを突き抜けるので使わず、くねくねは道すじに足す
  fish.drive = { speed, turnRate: 0 };
  fish.update(dt);
  // キットが自分で足す曲げ（向きを変えたときの曲がり・首振り・見ている人の方を向く・床に寝る形・泳ぎの波）は消す。
  // 形は道すじだけで決める（重なると顔がゆがむ）
  { const u = fish.mesh.uniforms;
    u.uNeck.value.set(0, 0.23, 0.43, 0); u.uSwim.value.y = 0; u.uSwim.value.z = 0;
    u.uLookAt.value = 0; u.uFloor.value = 0; u.uBend2.value.x = 0; u.uBend3.value.set(0, 0, 0, 0);
    // ひれを根元から丸ごと左右に傾ける動き・ばらばらにはためく動きはやめ、頭から尾へ流れる波にする
    u.uFinMove.value.y = 0; u.uFinMove.value.w = 0; u.uFlut.value.z = 0;
    // ひれを周期的にたたむ・広げる動き（パタパタ）と気まぐれな動き、キットの細かいはためきも止める（ひれは下の波だけで動かす）
    u.uFinMove2.value.x = 0; u.uFinMove2.value.z = 0; u.uFlut.value.y = 0;
    // 普段（じっとしているとき）はごくゆっくり小さく、泳ぐときだけ大きく速く。切り替わりは少しずつ
    ribFast += (Math.min(1, speed / 0.25) - ribFast) * Math.min(1, dt * 2);
    ribPhase = (ribPhase + dt * (0.12 + 2.0 * ribFast)) % 1000;   // 1 秒あたりの波の数
    ribU.value.set(0.1 + 0.5 * ribFast, ribPhase, 3.5, ribH); }
  // 休んでいるとき、ときどき大きなあくび（ふだんの呼吸の口の動きはキットが付けている）。泡とたわむれるときは、ぱくぱく
  const calm = swimming ? 1 - clamp(speed / 0.12, 0, 1) : 1;
  const nip = act === 'swim' && mode === 'free' && mood.kind === 'bubble' && nearBub(chain[0]) < 0.12 ? 0.45 * Math.max(0, Math.sin(now * 2.1) * Math.sin(now * 0.8)) : 0;
  breath.next -= dt;
  if (breath.next <= 0 && calm > 0.8) { breath.yawn = 3.2; breath.next = rnd(45, 110); }
  if (breath.yawn > 0) breath.yawn -= dt;
  const yawn = breath.yawn > 0 ? Math.sin(Math.PI * clamp(1 - breath.yawn / 3.2, 0, 1)) ** 2 : 0;
  if (biteT > 0) { biteT -= dt; fish.mesh.mouth(0.9); }
  else fish.mesh.mouth(Math.max(nip, 0.7 * yawn));
  samplePath();
  // 食べるとき：口を開けると同時に、頭ごとぐっと前へ突き出して、ゆっくり戻す
  if (biteT > 0) {
    const t = 0.5 - biteT;
    const L = 0.045 * (t < 0.09 ? sstep(0, 0.09, t) : 1 - sstep(0.09, 0.5, t));
    lungeDir.copy(P[0]).sub(P[4]).normalize();                 // 頭の向き
    // ガラス・床・水面に当たらない分だけ出す
    let k = 1;
    for (let i = 0; i <= 4; i++) {
      const q = tmpV.copy(P[i]).addScaledVector(lungeDir, L);
      if (q.x < BX0 - 0.02 || q.x > BX1 + 0.02 || Math.abs(q.z) > BZ + 0.02 || q.y < YLOW - 0.02 || q.y > YTOP + 0.02) k = 0;
    }
    if (k > 0) for (let i = 0; i < 12; i++) {
      const w = i <= 4 ? 1 : 1 - sstep(4, 11, i);              // 頭はそのまま（形を変えない）、首で伸びを受ける
      P[i].addScaledVector(lungeDir, L * w);
    }
  }
  applyPath();
  rippleT += dt;
  ripple.scale.setScalar(1 + rippleT * 5);
  ripple.material.opacity = Math.max(0, 0.7 - rippleT * 0.9);
}

// ---- 読み込み ----
buildHeightMap();
findHome();
carveHole();
carveHole(rockRlo);
buildHomeBase();
buildHidePath();
await loadFish('./kit/fish/', ['greenmoray', 'kibinago']);
fish = createFish('greenmoray', 130);
fish.object.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; if (!meshRef) meshRef = o; } });
fish.object.traverse((o) => { if (o.isLOD) o.levels.forEach((l, i) => { l.distance = i === 0 ? 0 : 1e9; }); });   // いつも細かいほうの模型（切り替わりでびくっとしないように）
fish.mesh.uniforms.uPathTex.value = pathTex;
fish.mesh.uniforms.uPathOn.value = 1;
// 体が曲がった内側にだけ、しわを寄せる（頭は骨があるので寄せない）
const wrinkleU = { value: 1 };
const WRK_V = `
  float wSp = length(0.5 * (ca + pt * (2.0 * cb + 3.0 * pt * cc)));
  vec3 wK = cb + 3.0 * pt * cc; wK -= T * dot(wK, T);
  float wKap = length(wK) / max(wSp * wSp, 1e-8) * uLen;           // 曲がりの強さ（体の長さ × 曲がり）
  vec3 wR = fishP.y * U + fishP.z * Sd;
  float wRl = max(length(wR), 1e-6);
  float wIn = max(0.0, dot(wR / wRl, wK / max(length(wK), 1e-8)));  // 曲がりの内側ほど 1
  float wAng = atan(fishP.z, fishP.y);
  float wAmt = smoothstep(1.2, 6.0, wKap) * smoothstep(5.0, 6.2, ps) * (1.0 - smoothstep(26.0, 30.0, ps)) * pow(wIn, 1.4) * uWrinkle;
  float wPh = ps * 15.0 + 1.6 * sin(wAng * 2.3 + ps * 1.7) + 0.8 * sin(ps * 5.3);
  float wS = sin(wPh);
  float wA = 0.0026 * uLen * wAmt;
  vWrk = wAmt * (0.5 - 0.5 * wS);
  fishP = C + wR + (wR / wRl) * (wA * (wS * 0.5 + 0.5) - wA * 0.6);
  objectNormal = objectNormal.x * T + objectNormal.y * U + objectNormal.z * Sd;
  objectNormal = normalize(normalize(objectNormal) + T * clamp(wA * 15.0 * cos(wPh) * 31.0 / uLen, -1.2, 1.2));
`;
fish.object.traverse((o) => {
  if (!o.isMesh || !o.material.isMeshStandardMaterial || o.material.userData.wrinkle) return;   // 同じ材質を何度も直さない
  o.material.userData.wrinkle = true;
  const m = o.material, prevC = m.onBeforeCompile, prevK = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => {
    prevC.call(m, sh, r);
    sh.uniforms.uWrinkle = wrinkleU;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWrinkle;\nvarying float vWrk;')
      .replace('void main() {', 'void main() {\n  vWrk = 0.0;')
      .replace('  fishP = C + fishP.y * U + fishP.z * Sd;\n  objectNormal = objectNormal.x * T + objectNormal.y * U + objectNormal.z * Sd;', WRK_V);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vWrk;')
      .replace('#include <emissivemap_fragment>', 'diffuseColor.rgb *= 1.0 - 0.4 * vWrk;\n#include <emissivemap_fragment>');
  };
  m.customProgramCacheKey = () => (prevK ? prevK.call(m) : '') + '|wrinkle';
  m.needsUpdate = true;
});
// ---- ひれの波：背びれ〜尾びれ〜しりびれ（1 枚つながり）に、頭から尾へ流れる波を立てる ----
// ひれの縁ほど大きく横へ動き、根元は体についたまま。ひれは格子の板を写真の透明さで切り抜いたものなので、
// 「体の面からどれだけ離れているか」で動きの大きさを決める。体の面の高さは前後の位置ごとに調べて表（uRibP）にしておく
const RIB_N = 48;
const ribU = { value: new THREE.Vector4(0, 0, 0, 0) };              // x：強さ（ひれの高さに対する割合）、y：波の進み、z：体の長さあたりの波の数、w：ひれの高さ
const ribP = { value: Array.from({ length: RIB_N }, () => new THREE.Vector2()) };   // 体の上の面・下の面の高さ
let ribH = 0;
const ribX = { value: new THREE.Vector2() };                         // 表の頭側の端・尾側の端（模型の x）
{
  let g = null, most = 0;           // 体もひれも入っている模型（細かいほう）で調べる
  fish.object.traverse((o) => {
    if (!o.isMesh || !o.geometry.getAttribute('_fin')) return;
    const n = o.geometry.getAttribute('position').count;
    if (n > most) { most = n; g = o.geometry; }
  });
  const pos = g.getAttribute('position'), fin = g.getAttribute('_fin');
  let x0 = Infinity, x1 = -Infinity;
  for (let i = 0; i < pos.count; i++) { x0 = Math.min(x0, pos.getX(i)); x1 = Math.max(x1, pos.getX(i)); }
  const bt = new Float32Array(RIB_N).fill(-Infinity), bb = new Float32Array(RIB_N).fill(Infinity);
  const ft = new Float32Array(RIB_N).fill(-Infinity), fb = new Float32Array(RIB_N).fill(Infinity);
  for (let i = 0; i < pos.count; i++) {
    const part = Math.round(fin.getX(i)), y = pos.getY(i);
    const k = Math.min(RIB_N - 1, Math.max(0, Math.round((x1 - pos.getX(i)) / (x1 - x0) * (RIB_N - 1))));
    if (part === 0) { bt[k] = Math.max(bt[k], y); bb[k] = Math.min(bb[k], y); }
    else if (part === 1) { ft[k] = Math.max(ft[k], y); fb[k] = Math.min(fb[k], y); }
  }
  // 体の無い所（尾の先の外）は、いちばん近い体の値を使う
  for (let k = 0; k < RIB_N; k++) if (!isFinite(bt[k])) {
    for (let d = 1; d < RIB_N; d++) {
      const j = [k - d, k + d].find((j) => j >= 0 && j < RIB_N && isFinite(bt[j]));
      if (j !== undefined) { bt[k] = bt[j]; bb[k] = bb[j]; break; }
    }
  }
  // ひれの高さ：ひれのある所の「ひれの最高点 − 体の上の面」のまん中の値
  const hs = [];
  for (let k = 0; k < RIB_N; k++) { if (isFinite(ft[k]) && ft[k] > bt[k]) hs.push(ft[k] - bt[k]); ribP.value[k].set(bt[k], bb[k]); }
  hs.sort((a, b) => a - b);
  ribH = hs.length ? hs[hs.length >> 1] : 0;
  ribX.value.set(x1, x0);
}
const RIB_V = `
if (part == 1.0 && uRib.x > 0.0) {
  float rx = clamp((uRibX.x - position.x) / (uRibX.x - uRibX.y), 0.0, 1.0) * float(RIB_N - 1);
  int ri = int(floor(rx)), rj = min(ri + 1, RIB_N - 1);
  vec2 rP = mix(uRibP[ri], uRibP[rj], fract(rx));                    // そこでの体の上の面・下の面
  float rH = uRib.w;
  float rW = clamp((position.y >= 0.5 * (rP.x + rP.y) ? position.y - rP.x : rP.y - position.y) / max(rH, 1e-5), 0.0, 1.0);   // 根元 0 → 縁 1
  float rS = (uSnout - position.x) / uLen;                          // 頭から尾へ 0 → 1
  float rTh = 6.2831853 * (uRib.y - uRib.z * rS);
  float rA = uRib.x * rH * pow(rW, 1.3);
  fishP.z += rA * sin(rTh);
  objectNormal = normalize(vec3(objectNormal.x - rA * cos(rTh) * 6.2831853 * uRib.z / uLen * objectNormal.z, objectNormal.y, objectNormal.z));
}
float jw = part == 8.0`;
fish.object.traverse((o) => {
  // 半透明に重ねて描くひれ（キットが作る写し）にも同じ動きを入れる
  if (!o.isMesh || !o.material.isMeshStandardMaterial || o.material.userData.ribbon) return;
  o.material.userData.ribbon = true;
  const m = o.material, prevC = m.onBeforeCompile, prevK = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => {
    prevC.call(m, sh, r);
    Object.assign(sh.uniforms, { uRib: ribU, uRibP: ribP, uRibX: ribX });
    if (!sh.vertexShader.includes('float jw = part == 8.0')) { console.warn('ひれの波：シェーダーを書きかえられませんでした'); return; }
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n#define RIB_N ${RIB_N}\nuniform vec4 uRib;\nuniform vec2 uRibP[RIB_N];\nuniform vec2 uRibX;`)
      .replace('float jw = part == 8.0', RIB_V);
  };
  m.customProgramCacheKey = () => (prevK ? prevK.call(m) : '') + '|ribbon';
  m.needsUpdate = true;
});
let ribPhase = 0, ribFast = 0;
scene.add(fish.object);
fish.setMotion('hover');
kibi = createFish('kibinago', 8);          // 冷凍のキビナゴ（動かさない）
scene.add(kibi.object);
// えさは、はじめて画面に出たときに描き方の準備（シェーダーの用意）が走って一瞬止まるので、
// 読み込みのときに台の中（見えない所）へ出して、最初の数フレームで準備を済ませておく
kibi.object.traverse((o) => { if (o.isLOD) o.levels.forEach((l, i) => { l.distance = i === 0 ? 0 : 1e9; }); });   // いつも同じ模型（見る距離で切り替わると、そのときにまた準備が走る）
// 影の準備も要るので、影の届く範囲の中＝床のすぐ下（床に隠れて見えない所）に置く
kibi.object.visible = true; kibi.object.position.set(0, -0.03, 0);
squid.visible = true; squid.position.set(0.2, -0.03, 0);
let warmFrames = 3;
homeChain(0, 0, chain);
updateButtons();
msg.textContent = '';
window.__tank = { goHide: () => { setAct('gohide'); homeStep = 0; }, motes, motePos, updateMotes, nextMood, hideRise, WV, waveDrop, waveTick, homeBase, get night() { return night; }, get caustU() { return caustU; }, mood, food, get snd() { return snd; }, dirt, get quality() { return quality; }, get perf() { return perf; }, wrinkleU, Sd, head, get exitT() { return exitT; }, swimTarget, step: (dt) => updateFish(dt), P, isLOD: (() => { let n = 0; fish.object.traverse((o) => { if (o.isLOD) n++; }); return n; })(), fish, scene, camera, controls, setMode, dropFood, tapGlass, startRaise, chain, get act() { return act; }, HOME_SNOUT, rockH };

// ---- 床と岩にゆらめく光の網目（水面の波で光が集まってできる模様） ----
const caustU = { uCaustT: { value: 0 }, uCaustK: { value: 1 }, uCaustFish: { value: 1 } };   // uCaustFish：魚にも当てるか（高画質のときだけ）
const CAUST_HEAD = `
uniform float uCaustT, uCaustK, uCaustFish;
varying vec3 vCWPos;
varying vec3 vCWNorm;
vec2 cHash(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
// 動く点のいちばん近い所と 2 番目に近い所の差：小さい所（境目）が光の線になる
float cCell(vec2 p, float t) {
  vec2 i = floor(p), f = fract(p);
  float d1 = 8.0, d2 = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 o = 0.5 + 0.42 * sin(t + 6.2831 * cHash(i + g));
    float d = length(g + o - f);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return d2 - d1;
}
float caustic(vec2 p, float t) {
  p += 0.04 * vec2(sin(p.y * 9.0 + t * 1.3), sin(p.x * 8.0 - t * 1.1));   // ゆらゆら
  float a = 1.0 - smoothstep(0.0, 0.14, cCell(p * 9.0, t * 0.9));
  float b = 1.0 - smoothstep(0.0, 0.18, cCell(p * 6.1 + 3.7, t * 0.7));
  return a * 0.55 + b * 0.45 + a * b * 0.9;
}`;
function addCaustics(m, k, fishOnly = false) {
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(m, sh, r);
    Object.assign(sh.uniforms, caustU);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCWPos;\nvarying vec3 vCWNorm;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvCWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvCWNorm = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>' + CAUST_HEAD)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
${fishOnly ? 'if (uCaustFish > 0.5)' : ''} { float up = smoothstep(0.1, 0.8, normalize(vCWNorm).y);           // 上を向いた面だけ
  float c = caustic(vCWPos.xz, uCaustT);
  reflectedLight.directDiffuse += material.diffuseColor * vec3(0.75, 0.9, 1.0) * c * up * uCaustK * ${k.toFixed(2)}; }`);
  };
  const prevK = m.customProgramCacheKey;
  m.customProgramCacheKey = () => (prevK ? prevK.call(m) : '') + '|caust';
  m.needsUpdate = true;
}
addCaustics(floorMat, 2.2);
for (const r of [rockL, rockR, rockLlo, rockRlo]) addCaustics(r.material, 3.0);
// グリーンモレイ自身にも、うっすら
fish.object.traverse((o) => { if (o.isMesh && o.material.userData.wrinkle && !o.material.userData.caust) { o.material.userData.caust = true; addCaustics(o.material, 0.7, true); } });

// ---- 夜モード：水槽の照明を消して、青い光だけに。うつぼは夜行性なので、自由のときはよく泳ぐ ----
const night = { on: localStorage.getItem('moray.night') === '1', k: 0 };
night.k = night.on ? 1 : 0;
const restTime = () => night.on ? 6 + Math.random() * 6 : 18 + Math.random() * 20;
const NIGHT_BASE = {
  hemi: hemi.intensity, sun: sun.intensity, blue: blue.intensity, front: front.intensity,
  floor: floorMat.emissiveIntensity, exposure: renderer.toneMappingExposure, bg: scene.background.clone(), fog: scene.fog.color.clone(),
};
const nightMats = [];   // 光を受けない材質（写真・汚れ・泡など）は、色を暗くする
scene.traverse((o) => {
  for (const m of [].concat(o.material || [])) {
    if ((m.isMeshBasicMaterial || m.isPointsMaterial) && !m.userData.keepLit && !nightMats.some((e) => e.m === m)) nightMats.push({ m, c: m.color.clone() });
  }
});
const nightGlow = [];   // 自分で少し光っている板（アルミの板など）は、夜は光を弱める
room.traverse((o) => { for (const m of [].concat(o.material || [])) if (m.isMeshStandardMaterial && m.emissiveIntensity > 0 && !nightGlow.some((e) => e.m === m)) nightGlow.push({ m, i: m.emissiveIntensity }); });
const tubeOff = new THREE.Color(0x3a4560);
function applyNight(k) {
  hemi.intensity = NIGHT_BASE.hemi * (1 - 0.75 * k);
  hemi.color.setHex(0x9cbcff).lerp(new THREE.Color(0x4a63d8), k);
  sun.intensity = NIGHT_BASE.sun * (1 - 0.92 * k);
  front.intensity = NIGHT_BASE.front * (1 - 0.7 * k);
  blue.intensity = NIGHT_BASE.blue * (1 + 1.2 * k);
  floorMat.emissiveIntensity = NIGHT_BASE.floor * (1 - 0.75 * k);
  renderer.toneMappingExposure = NIGHT_BASE.exposure * (1 - 0.15 * k);
  scene.background.copy(NIGHT_BASE.bg).multiplyScalar(1 - 0.55 * k);
  caustU.uCaustK.value = 1 - 0.85 * k;                    // 上の照明が消えると、光の網目もほとんど消える
  for (const e of nightMats) e.m.color.copy(e.c).multiplyScalar(1 - 0.62 * k);
  tube.material.color.setHex(0xffffff).lerp(tubeOff, k);
  for (const e of nightGlow) e.m.emissiveIntensity = e.i * (1 - 0.7 * k);
}
const bNight = document.getElementById('bNight');
function updateNightButton() { bNight.classList.toggle('on', night.on); }
bNight.onclick = () => {
  night.on = !night.on;
  localStorage.setItem('moray.night', night.on ? '1' : '0');
  if (night.on && mode === 'free' && act === 'rest') restLeft = Math.min(restLeft, 3);   // 夜になったら、すぐ泳ぎ出す
  updateNightButton();
};
applyNight(night.k);
updateNightButton();

// ---- 音：ポンプのモーターのうなりと、泡の音（音のファイルは使わず、その場で作る） ----
// ブラウザは画面に触るまで音を出せないので、ボタンで始める。オンにしたことは覚えておき、次は最初に触ったときに鳴らす
// 泡の音は「泡の共鳴」（水中の泡は、大きさで決まる高さで一瞬鳴り、浮くにつれて少し高くなりながら消える）で作る。
// 聞く人は水槽の外にいるので、水とガラスごしの音（高い音が少し弱い）にし、部屋の響きを少し足す
const snd = { ctx: null, master: null, bus: null, verb: null, on: localStorage.getItem('moray.sound') === '1', timer: 0 };
const bSound = document.getElementById('bSound');
function noiseBuf(ctx, sec) {
  const b = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}
// 泡ひとつの音の性質：半径 r（mm）から、高さ f0（Hz）と消える速さ dmp（1/秒）
const bubbleF = (r) => 3260 / r;
const bubbleD = (f) => 0.043 * f + 0.0014 * Math.pow(f, 1.5);
// 泡ひとつの音を d に足す（i0 から。はみ出した分は先頭へ回すので、くり返し再生してもつなぎ目が出ない）
function addBubble(d, sr, i0, r, amp) {
  const f0 = bubbleF(r), dmp = bubbleD(f0), n = Math.min(d.length, Math.ceil(sr * 5 / dmp));
  const atk = sr * 0.0004;
  let ph = Math.random() * 0.3;
  for (let k = 0; k < n; k++) {
    const t = k / sr;
    ph += 2 * Math.PI * f0 * (1 + 0.1 * dmp * t) / sr;
    d[(i0 + k) % d.length] += amp * Math.exp(-dmp * t) * Math.min(1, k / atk) * Math.sin(ph);
  }
}
const normRms = (d, target) => {
  let s = 0; for (let i = 0; i < d.length; i++) s += d[i] * d[i];
  const g = target / Math.sqrt(s / d.length || 1); for (let i = 0; i < d.length; i++) d[i] *= g;
  return g;
};
// エアストーンの泡の柱：水槽の外で聞こえるのは、おもに水面で泡がはじけて水が跳ねる音（しゃー・ちゃぷちゃぷ）。
// 泡そのものの「ぽこ」は、その下に小さく混ぜるだけにする（強いと電子音のように聞こえる）。左右で別の音にして広がりを出す
function fizzBuf(ctx, sec) {
  const sr = ctx.sampleRate, len = sr * sec, b = ctx.createBuffer(2, len, sr);
  const exp = (rate) => -Math.log(1 - Math.random()) / rate;
  const kOf = (hz) => 1 - Math.exp(-2 * Math.PI * hz / sr);   // 係数は音の細かさ（sampleRate）によらないように、高さから決める
  // 3 つの音は別々に作り、それぞれの大きさ（RMS）をこの値にして混ぜる。
  // 水面のざわざわは強いと風の音のように聞こえるので控えめに。ちゃぷ・ぽこは、ユーザーが「かなりリアル」と言った版の比のまま
  // （ちゃぷを 0.5 に下げても「雨音」は変わらなかったので戻した）
  const MIX = { surf: 0.32, chap: 0.65, poko: 0.4 };
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    // 1) 水面のざわざわ：こもった雑音の強さが、ゆっくりなめらかに揺れる（細かく速く変えると「ザザー」というノイズに聞こえる）
    const s1 = new Float32Array(len);
    {
      let lp1 = 0, lp2 = 0, env = 0, tgt = 0.5, nextT = 0;
      const kEnv = 1 - Math.exp(-1 / (sr * 0.06));          // 強さは約 0.06 秒かけて変わる
      const k1 = kOf(1600), k2 = kOf(230);                   // 約 230〜1600Hz の雑音
      for (let i = 0; i < len; i++) {
        if (i >= nextT) { tgt = 0.3 + 0.7 * Math.pow(Math.random(), 1.5); nextT = i + sr * (0.08 + Math.random() * 0.17); }
        env += kEnv * (tgt - env);
        const w = Math.random() * 2 - 1;
        lp1 += k1 * (w - lp1); lp2 += k2 * (w - lp2);
        s1[i] = (lp1 - lp2) * env;
      }
    }
    // 2) ちゃぷ：水滴が跳ねて落ちる、色（高さ）のばらばらな短い雑音
    //    （低くやわらかくすると、かえって傘に打ちつける雨のように聞こえた。高さはこのまま）
    //    粒がまばらで、ときどき大きな粒が立つと雨粒のように聞こえるので、細かい粒をたくさん、大きさをそろえて鳴らす
    //    （前は 110 個/秒・大きさ 0.3〜2.5）
    const s2 = new Float32Array(len);
    {
      let t = 0;
      while (t < sec) {
        t += exp(320);
        const i0 = Math.floor(t * sr), n = Math.floor(sr * (0.006 + Math.random() * 0.035)), a = 0.6 + Math.random() * 0.6;
        const c = 0.08 + Math.random() * 0.45;             // 大きいほど明るい音
        let lp = 0, prev = 0;
        for (let k = 0; k < n; k++) {
          lp += c * ((Math.random() * 2 - 1) - lp);
          const bp = lp - prev; prev = lp;
          s2[(i0 + k) % len] += a * bp * Math.exp(-5 * k / n) * Math.min(1, k / (sr * 0.001));
        }
      }
    }
    // 3) 泡の「ぽこ」：小さく、たくさん（ひとつひとつは聞き分けられないくらい）
    const s3 = new Float32Array(len);
    {
      let t = 0, surge = 1, surgeT = 0;
      while (t < sec) {
        if (t > surgeT) { surge = 0.6 + Math.random() * 0.8; surgeT = t + 0.2 + Math.random() * 0.8; }
        t += exp(220 * surge);
        const r = 0.5 + 2.2 * Math.pow(Math.random(), 2.2);
        addBubble(s3, sr, Math.floor(t * sr) % len, r, Math.pow(r, 1.2) * (0.2 + 0.8 * Math.random()));
      }
    }
    normRms(s1, MIX.surf); normRms(s2, MIX.chap); normRms(s3, MIX.poko);
    for (let i = 0; i < len; i++) d[i] = s1[i] + s2[i] + s3[i];
  }
  return b;
}
// ポンプのモーター：振動板が電気の 50Hz で動く。なめらかなうなり＋1 往復ごとの弁のかたかた＋空気の吹き出し
// 50Hz のちょうど何周期分かで作るので、くり返してもつなぎ目が出ない。弁の音は毎回少しずつ違える
function pumpBuf(ctx, sec) {
  const sr = ctx.sampleRate, len = sr * sec, b = ctx.createBuffer(1, len, sr), d = b.getChannelData(0);
  const F = 50, w = 2 * Math.PI * F / sr;
  for (let i = 0; i < len; i++) {
    const th = w * i;
    d[i] = 0.55 * Math.sin(th) + 0.4 * Math.sin(2 * th + 0.6) + 0.14 * Math.sin(3 * th + 1.1) + 0.1 * Math.sin(4 * th + 2.0) + 0.05 * Math.sin(6 * th + 0.3);
  }
  // 弁と筐体のかたかた：半周期ごとに、筐体の響き（いくつかの高さ）が短く鳴る
  const modes = [[330, 0.007, 1], [760, 0.004, 0.6], [1520, 0.0022, 0.35], [2650, 0.0012, 0.15]];
  const half = sr / (2 * F);
  for (let c = 0; c < sec * F * 2; c++) {
    const i0 = Math.round(c * half + (Math.random() - 0.5) * sr * 0.0006), a = 0.07 * (0.6 + Math.random() * 0.8) * (c % 2 ? 0.7 : 1);
    for (const [f, tau, g] of modes) {
      const n = Math.ceil(tau * sr * 5), fj = f * (0.97 + Math.random() * 0.06);
      for (let k = 0; k < n; k++) d[(i0 + k) % len] += a * g * Math.exp(-k / (tau * sr)) * Math.sin(2 * Math.PI * fj * k / sr);
    }
  }
  // 空気の吹き出し：振動に合わせて強くなる、こもった雑音
  let lp = 0;
  for (let i = 0; i < len; i++) {
    lp += 0.08 * ((Math.random() * 2 - 1) - lp);
    d[i] += lp * 0.25 * (0.3 + Math.abs(Math.sin(w * i)));
  }
  normRms(d, 1);
  return b;
}
// 部屋の響き：短く消える雑音（後ろほど高い音が早く消える）
function roomIR(ctx, sec) {
  const sr = ctx.sampleRate, len = Math.floor(sr * sec), b = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch); let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr, a = 0.6 - 0.55 * Math.min(1, t / sec);
      lp += a * ((Math.random() * 2 - 1) - lp);
      d[i] = lp * Math.exp(-t / 0.16);
    }
    for (const [ms, g] of [[6, 0.5], [11, 0.35], [17, 0.3], [23, 0.2]]) d[Math.floor(sr * (ms + ch * 1.7) / 1000)] += g * (Math.random() < 0.5 ? -1 : 1);
  }
  return b;
}
// 大きめの泡ひとつ（水面の近くの、ぽこっという音）。その場で鳴らす
function sndBubble(t, r, amp, out) {
  const ctx = snd.ctx, f0 = bubbleF(r), dmp = bubbleD(f0), len = 5 / dmp;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.setValueAtTime(f0, t); o.frequency.linearRampToValueAtTime(f0 * (1 + 0.1 * dmp * len), t + len);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp, t + 0.0006); g.gain.setTargetAtTime(0, t + 0.0006, 1 / dmp);
  o.connect(g).connect(out || snd.bus); o.start(t); o.stop(t + len + 0.02);
}
// 水面に物が落ちた・水面でばしゃっとした音（big 0〜1）
function sndSplash(big) {
  if (!snd.ctx || !snd.on || snd.ctx.state !== 'running') return;
  const ctx = snd.ctx, t = ctx.currentTime + 0.01;
  const n = ctx.createBufferSource(); n.buffer = snd.noise;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800 - big * 700; f.Q.value = 0.6;
  const g = ctx.createGain(), dur = 0.08 + big * 0.18, amp = 0.16 + big * 0.2;   // 泡の音に埋もれないように（前は 0.05 + big * 0.12 で、ほぼ聞こえなかった）
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp, t + 0.003); g.gain.setTargetAtTime(0, t + 0.003, dur / 3);
  n.connect(f).connect(g).connect(snd.bus); n.start(t, Math.random() * 2); n.stop(t + dur * 2);
  // 物が水に入ったときの「ぽ」：水面にできたくぼみが閉じて、大きめの泡がひとつ鳴る（ぽちゃんの「ぽ」）
  sndBubble(t + 0.012 + Math.random() * 0.01, 4 + Math.random() * 1.5 + big * 3, 0.07 + big * 0.05);
  // 巻きこまれた空気の泡
  const cnt = 1 + Math.floor(Math.random() * 2 + big * 5);
  for (let i = 0; i < cnt; i++) sndBubble(t + 0.005 + Math.random() * (0.04 + big * 0.15), 1.2 + Math.random() * (1.5 + big * 3), 0.03 + Math.random() * 0.05);
}
function startSound() {
  if (snd.ctx) { snd.ctx.resume().then(updateSound); return; }
  // 'playback'：音の処理に余裕を持たせる（描画が重いときに音が途切れて「ザザッ」となるのを防ぐ。遅れは気にならない程度）
  const ctx = snd.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'playback' });
  ctx.onstatechange = () => updateSound();
  const master = snd.master = ctx.createGain();
  master.gain.value = 1.1;                     // 全体の音量
  // 大きくしても音が割れないように、最後に軽くおさえる
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -10; comp.ratio.value = 4;
  master.connect(comp).connect(ctx.destination);
  snd.noise = noiseBuf(ctx, 3);
  const loop = (buf) => { const n = ctx.createBufferSource(); n.buffer = buf; n.loop = true; n.start(); return n; };
  // 部屋の響き
  const verb = snd.verb = ctx.createConvolver(); verb.buffer = roomIR(ctx, 0.7);
  const verbG = ctx.createGain(); verbG.gain.value = 0.35; verb.connect(verbG).connect(master);
  // 水とガラスごし：高い音を少し弱め、ガラスの響き（1〜2kHz あたり）を少し強める
  const glassLP = ctx.createBiquadFilter(); glassLP.type = 'lowpass'; glassLP.frequency.value = 4200; glassLP.Q.value = 0.5;
  const glassPk = ctx.createBiquadFilter(); glassPk.type = 'peaking'; glassPk.frequency.value = 1400; glassPk.Q.value = 1.2; glassPk.gain.value = 3;
  const pan = ctx.createStereoPanner(); pan.pan.value = 0.25;          // 泡の柱のある所（右寄り）
  const bus = snd.bus = ctx.createGain();
  bus.connect(glassLP).connect(glassPk).connect(pan);
  pan.connect(master); pan.connect(verb);
  // モーター（台の中にあるので、こもった音）
  const motor = ctx.createGain(); motor.gain.value = 0.022;
  const mlp = ctx.createBiquadFilter(); mlp.type = 'lowpass'; mlp.frequency.value = 1100; mlp.Q.value = 0.4;
  const mpk = ctx.createBiquadFilter(); mpk.type = 'peaking'; mpk.frequency.value = 120; mpk.Q.value = 1; mpk.gain.value = 4;   // 台の板の響き
  loop(pumpBuf(ctx, 6)).connect(mlp).connect(mpk).connect(motor);
  motor.connect(master); motor.connect(verb);
  const wob = ctx.createOscillator(); wob.frequency.value = 0.23;                    // ゆっくりした回転のむら
  const wobG = ctx.createGain(); wobG.gain.value = 0.003; wob.connect(wobG).connect(motor.gain); wob.start();
  // エアストーンの泡の柱（しゃわしゃわ）。強さがゆっくり変わる
  const fizz = ctx.createGain(); fizz.gain.value = 0.03;
  loop(fizzBuf(ctx, 7)).connect(fizz).connect(bus);
  for (const [fr, a] of [[0.17, 0.006], [0.41, 0.004]]) {
    const l = ctx.createOscillator(); l.frequency.value = fr;
    const lg = ctx.createGain(); lg.gain.value = a; l.connect(lg).connect(fizz.gain); l.start();
  }
  // 水の動く低いざわめき
  const water = ctx.createGain(); water.gain.value = 0.02;
  const wlp = ctx.createBiquadFilter(); wlp.type = 'lowpass'; wlp.frequency.value = 380; wlp.Q.value = 0.3;
  loop(noiseBuf(ctx, 5)).connect(wlp).connect(water).connect(bus);
  const wl = ctx.createOscillator(); wl.frequency.value = 0.09;
  const wlg = ctx.createGain(); wlg.gain.value = 0.008; wl.connect(wlg).connect(water.gain); wl.start();
  // 水面の近くの大きめの泡：ときどき小さく、ぽこっ（多い・大きいと電子音のように聞こえるので控えめに）
  const tick = () => {
    if (snd.on && ctx.state === 'running') {
      const now = ctx.currentTime;
      const burst = Math.random() < 0.2 ? 2 + Math.floor(Math.random() * 3) : 1;
      for (let i = 0; i < burst; i++) sndBubble(now + 0.02 + i * (0.02 + Math.random() * 0.06), 2 + Math.random() * Math.random() * 3, 0.004 + Math.random() * 0.01);
    }
    snd.timer = setTimeout(tick, 600 + Math.random() * 2500);
  };
  tick();
}
function updateSound() {
  const waiting = snd.on && (!snd.ctx || snd.ctx.state !== 'running');
  bSound.textContent = !snd.on ? '音：オフ' : waiting ? '音：オン（タップで再生）' : '音：オン';
  bSound.classList.toggle('on', snd.on);
  if (snd.ctx) { if (snd.on && snd.ctx.state === 'suspended' && !document.hidden) snd.ctx.resume(); else if (!snd.on && snd.ctx.state === 'running') snd.ctx.suspend(); }
}
bSound.onclick = () => {
  // 前にオンにしていて、まだ鳴っていないとき（読み直した直後）は、押したら鳴らす（オフにしない）
  if (snd.on && (!snd.ctx || snd.ctx.state !== 'running')) { startSound(); updateSound(); return; }
  snd.on = !snd.on;
  localStorage.setItem('moray.sound', snd.on ? '1' : '0');
  if (snd.on) startSound();
  updateSound();
};
// 前にオンにしていたら、最初に画面に触ったときに鳴らし始める
const autoStart = (e) => {
  if (e.target === bSound) return;            // ボタンは自分で始める
  if (snd.on && !snd.ctx) { startSound(); updateSound(); }
  if (snd.ctx) { removeEventListener('pointerup', autoStart); removeEventListener('keydown', autoStart); }
};
addEventListener('pointerup', autoStart);       // pointerup・keydown は、ブラウザが音を出してよいと認める操作
addEventListener('keydown', autoStart);
// 別のタブを見ている間は止める
document.addEventListener('visibilitychange', () => { if (snd.ctx && snd.on) document.hidden ? snd.ctx.suspend() : snd.ctx.resume(); });
updateSound();

// ---- 画質：負荷を見て自動で切り替え／手動で固定 ----
let quality = 'hi', qPref = LITE ? 'lo' : (localStorage.getItem('moray.quality') || 'auto');   // qPref：'auto' 自動 / 'hi' 高で固定 / 'lo' 軽量で固定
const bQ = document.getElementById('bQuality');
function applyQuality(q) {
  moteGeo.setDrawRange(0, q === 'lo' ? 130 : MOTE);   // 水中の粒：軽量のときは半分
  quality = q;
  const hi = q === 'hi';
  renderer.setPixelRatio(hi ? Math.min(devicePixelRatio, 1.5) : 1);   // 高解像度の画面でも重くなりすぎないように
  renderer.setSize(innerWidth, innerHeight);
  surface.visible = hi; surfaceLo.visible = !hi;
  caustU.uCaustFish.value = hi ? 1 : 0;   // 魚の光の網目は高画質のときだけ
  rockL.visible = rockR.visible = hi; rockLlo.visible = rockRlo.visible = !hi;
  const ms = hi ? 2048 : 1024;
  if (sun.shadow.mapSize.x !== ms) { sun.shadow.mapSize.set(ms, ms); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  perf.quiet = 3;            // 切り替えた直後はかくつくので、しばらく測らない
  perf.good = perf.bad = 0;
  updateQButton();
}
function updateQButton() {
  bQ.textContent = qPref === 'auto' ? `画質：自動（${quality === 'hi' ? '高' : '軽'}）` : qPref === 'hi' ? '画質：高で固定' : '画質：軽量で固定';
}
bQ.onclick = () => {
  qPref = { auto: 'hi', hi: 'lo', lo: 'auto' }[qPref];   // 自動 → 高で固定 → 軽量で固定 → 自動
  if (!LITE) localStorage.setItem('moray.quality', qPref);
  perf.downs = 0;
  applyQuality(qPref === 'auto' ? quality : qPref);
};
// 2 秒ごとに 1 秒あたりのコマ数を数える。重ければ軽量へ、軽量で余裕が続けば高へ戻す
const perf = { t: 0, n: 0, quiet: 3, good: 0, bad: 0, downs: 0 };
function watchPerf(dt) {
  if (qPref !== 'auto') return;
  if (dt > 0.25) { perf.t = perf.n = 0; return; }            // 別のタブを見ていた間などは数えない
  if (perf.quiet > 0) { perf.quiet -= dt; return; }
  perf.t += dt; perf.n++;
  if (perf.t < 2) return;
  const fps = perf.n / perf.t;
  perf.t = perf.n = 0;
  if (quality === 'hi') {
    perf.bad = fps < 42 ? perf.bad + 1 : 0;
    if (perf.bad >= 2) { perf.downs++; applyQuality('lo'); }
  } else {
    perf.good = fps > 56 ? perf.good + 1 : 0;
    if (perf.good >= 8 && perf.downs < 2) applyQuality('hi');   // 行ったり来たりしないよう、戻すのは 2 回まで
  }
}
applyQuality(qPref === 'auto' ? (COARSE ? 'lo' : 'hi') : qPref);

function waveTick(dt) {
  // 波を起こす：うつぼが水面近くで動くと、その速さに応じて。泡の柱が水面に当たる所はいつも少し。たまに小さなしずく
  for (let i = 0; i < NP; i++) {
    if (dt > 0) bodyVel[i].copy(P[i]).sub(waveP[i]).divideScalar(dt).clampLength(0, 0.4);
    const p = P[i], near = sstep(YTOP - 0.24, YTOP, p.y);
    if (near > 0 && dt > 0) {
      const v = p.distanceTo(waveP[i]) / dt;
      if (v > 0.03) waveDrop(p.x, p.z, 0.035, -WV.range * 0.35 * near * near * Math.min(v, 0.5));   // 水面に近く、速いほど大きく
    }
    waveP[i].copy(p);
  }
  if (Math.random() < 0.5) waveDrop(BUB_X + (Math.random() - 0.5) * 0.04, BUB_Z + (Math.random() - 0.5) * 0.03, 0.012, WV.range * (Math.random() - 0.5) * 0.18);
  if (Math.random() < dt * 0.6) waveDrop((Math.random() - 0.5) * W * 0.9, (Math.random() - 0.5) * D * 0.9, 0.015, WV.range * 0.08);
  updateWaves(dt);
}

// ---- 描く ----
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const raw = clock.getDelta();
  const dt = Math.min(raw, (window.__tank && window.__tank.dtMax) || 0.05);   // dtMax：確かめるとき（遅い画面）に大きく
  const t = clock.elapsedTime;
  watchPerf(raw);   // 実際にかかった時間で数える
  caustU.uCaustT.value += dt * 0.8;
  waveTick(dt);
  if (warmFrames > 0 && --warmFrames === 0) {
    // 隠れている部品（えさの模型の細かさ違い、画質ごとの岩など）も、一度だけ全部見える状態にして描き方を準備しておく
    const hidden = [];
    scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    try {
      renderer.compile(scene, camera);
      // 水面の映り込み用にも別の描き方が要る（えさが水面近くに出た瞬間に止まっていた原因）
      const prevRT = renderer.getRenderTarget();
      renderer.setRenderTarget(surface.getRenderTarget());
      renderer.compile(scene, camera);
      renderer.render(scene, camera);      // 用意するだけでなく一度実際に描く（描くまで準備を後回しにする環境がある）。次の映り込みで上書きされる
      renderer.setRenderTarget(prevRT);
    } catch (e) { console.warn('準備に失敗', e); }
    hidden.forEach((o) => { o.visible = false; });
    if (!food.active) { kibi.object.visible = false; squid.visible = false; }   // えさの準備が済んだら隠す
  }
  { const g = night.on ? 1 : 0; let k = approach(night.k, g, Math.min(1, dt * 1.5)); if (Math.abs(k - g) < 0.003) k = g; if (k !== night.k) { night.k = k; applyNight(k); } }   // 夜と昼は 2 秒ほどかけて切り替える
  if (!window.__tank || !window.__tank.paused) updateFish(dt);   // paused：確かめるときに外から動かす
  updateBubbles(dt, t);
  if (motes.visible) updateMotes(dt, t);   // クリーンのときは粒を出さない
  blue.intensity = (0.8 + Math.sin(t * 0.7) * 0.06) * (1 + 1.2 * night.k);   // 青い LED のゆらぎ（夜は強く）
  controls.update();
  // 水のかすみは、カメラが遠いほどうすく（下がって見ても、水槽の中の見え方を変えない）
  scene.fog.density = 0.18 * Math.min(1, HOME_DIST0 / camera.position.distanceTo(controls.target));
  renderer.render(scene, camera);
  if (window.__tank) window.__tank.renderer = renderer;
});
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  fitView(viewIsHome);   // 画面の向きを変えたら、はじめの視点も合わせ直す（自分で動かしていたら、そのまま）
});
