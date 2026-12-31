// コントローラーの読み取り (USB も Bluetooth も同じ)。つながっている全部をまとめる。
// 並びが標準でない機種: PlayStation 系と十字キー (axes[9]) は自動で直し、ほかは「遊び方」の画面でボタンを決められる
const on = (p, i) => !!(p.buttons[i]?.pressed || p.buttons[i]?.value > .3);
const SONY = /054c|sony|dualshock|dualsense|wireless controller/i;
export const list = () => [...(navigator.getGamepads?.() ?? [])].filter((p) => p?.connected);
/** st: ハンドル、gas/brake、b: ボタンのビット (1 決定 2 戻る 8 地図 256 曲 512 一時停止、1<<12〜15 十字の上下左右) */
export function read(map) {
  const o = { st: 0, gas: false, brake: false, b: 0 };
  for (const p of list()) {
    const std = p.mapping === 'standard', sony = !std && SONY.test(p.id), ax = (i) => p.axes[i] || 0, m = map[p.id];
    const X = sony ? 1 : 0, O = sony ? 2 : 1, S = sony ? 0 : 2; let u = false, d = false, l = false, r = false;
    if (!sony) { u = on(p, 12); d = on(p, 13); l = on(p, 14); r = on(p, 15); }
    if (!std && p.axes.length > 9) { const h = (ax(9) + 1) * 3.5, k = Math.round(h); if (ax(9) !== 0 && Math.abs(h - k) < .2 && k >= 0 && k <= 7) { u ||= [7, 0, 1].includes(k); r ||= [1, 2, 3].includes(k); d ||= [3, 4, 5].includes(k); l ||= [5, 6, 7].includes(k); } }
    if (Math.abs(ax(0)) > .14 && Math.abs(ax(0)) > Math.abs(o.st)) o.st = ax(0); if (l) o.st = -1; if (r) o.st = 1;
    o.gas ||= m?.gas != null ? on(p, m.gas) : on(p, X) || on(p, 7); o.brake ||= m?.brake != null ? on(p, m.brake) : on(p, S) || on(p, O) || on(p, 6);
    const bit = (v, i) => { if (v) o.b |= 1 << i; }; bit(m?.gas != null ? on(p, m.gas) : on(p, X), 0); bit(m?.brake != null ? on(p, m.brake) : on(p, O), 1); for (const i of [3, 8, 9]) if (i !== m?.gas && i !== m?.brake) bit(on(p, i), i);
    bit(u || ax(1) < -.6, 12); bit(d || ax(1) > .6, 13); bit(l || ax(0) < -.6, 14); bit(r || ax(0) > .6, 15);
  }
  return o;
}
/** いま押されているボタン ("id 番号" の集合) */
export const pressed = () => new Set(list().flatMap((p) => p.buttons.map((_, i) => on(p, i) ? JSON.stringify([p.id, i]) : null).filter(Boolean)));
