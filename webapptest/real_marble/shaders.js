// The Quest version's shaders in GLSL. All positions are in stage space (z away from the player);
// only the last step mirrors z for three.js.
const common = /* glsl */`
uniform vec4 uMarble; uniform vec3 uEye, uSun;
const vec3 SUN = vec3(1.0, 0.91, 0.79);
vec3 gridColor(vec2 p, vec2 fw) {
  vec2 cell = p / 0.05, w = max(fw / 0.05, vec2(1e-4)), d = abs(fract(cell - 0.5) - 0.5);
  vec2 l = 1.0 - smoothstep(vec2(0.022), 0.022 + w * 1.5, d);
  float m = max(l.x, l.y) * clamp(1.2 - max(w.x, w.y), 0.0, 1.0);
  vec2 c = floor(cell);
  return mix(mix(vec3(0.50, 0.60, 0.68), vec3(0.60, 0.69, 0.76), mod(c.x + c.y, 2.0)), vec3(0.07, 0.13, 0.24), m);
}
vec3 room(vec3 d) {
  vec3 c = mix(vec3(0.20, 0.17, 0.15), vec3(0.46, 0.45, 0.43), smoothstep(-0.5, 0.25, d.y));
  c = mix(c, vec3(0.75, 0.76, 0.78), smoothstep(0.2, 0.9, d.y));
  vec2 a = abs(d.xz / max(d.y, 0.05) - vec2(-0.55, 0.5));
  float win = step(0.05, d.y) * (1.0 - smoothstep(0.33, 0.36, a.x)) * (1.0 - smoothstep(0.43, 0.46, a.y));
  win *= smoothstep(0.012, 0.03, a.x) * smoothstep(0.012, 0.03, a.y);
  return c + win * vec3(5.0, 5.3, 5.8);
}
vec4 done(vec3 c) { c = clamp(c, 0.0, 1.0); return vec4(mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)), 1.0); }
`;
export const boardVert = /* glsl */`
uniform float uOwn; varying vec3 vP, vN, vG;
void main() {
  vec4 p = modelMatrix * vec4(position, 1.0); vP = p.xyz;
  vec3 s2 = vec3(dot(modelMatrix[0], modelMatrix[0]), dot(modelMatrix[1], modelMatrix[1]), dot(modelMatrix[2], modelMatrix[2]));
  vN = normalize(mat3(modelMatrix) * (normal / s2));
  vG = uOwn > 0.5 ? position * vec3(0.1, 0.02, 0.1) + vec3(0.0, 0.025, 0.0) : vP;   // platforms carry their own pattern
  gl_Position = projectionMatrix * viewMatrix * vec4(p.xy, -p.z, 1.0);
}`;
export const boardFrag = common + /* glsl */`
uniform vec3 uTint; uniform float uGrid; varying vec3 vP, vN, vG;
void main() {
  vec3 n = normalize(vN), a = abs(n);
  vec2 uv = a.y > 0.5 ? vG.xz : (a.x > a.z ? vG.zy : vG.xy);
  vec3 alb = mix(vec3(0.8), gridColor(uv, fwidth(uv)), uGrid) * uTint;
  vec3 m = uMarble.xyz - vP; float R = uMarble.w, along = dot(m, uSun), off = length(m - uSun * along) / R;
  float front = smoothstep(0.0, R * 0.3, along), fade = clamp(1.0 - along / (R * 12.0), 0.0, 1.0), soft = 0.06 + 0.12 * clamp(along / (R * 6.0), 0.0, 1.0);
  float shadow = (1.0 - smoothstep(1.0 - soft, 1.0 + soft, off)) * front * fade;
  float focus = exp(-off * off * 16.0) * 1.9 + exp(-pow((off - 0.42) * 7.0, 2.0)) * 0.25;
  vec3 direct = mix(vec3(1.0), 0.22 + focus * vec3(0.45, 0.85, 1.25), shadow);
  float ao = 1.0 - 0.55 * clamp(1.0 - (length(m) / R - 1.0) * 1.6, 0.0, 1.0) * clamp(dot(n, normalize(m)), 0.0, 1.0);
  vec3 col = alb * (SUN * max(dot(n, uSun), 0.0) * direct * 0.85 + mix(0.26, 0.46, n.y * 0.5 + 0.5) * ao);
  col *= mix(0.62, 1.0, clamp(vP.y / 0.12 + a.y, 0.0, 1.0));
  // On a flat screen height is hard to read: a dark spot right below the marble shows where it will land.
  float h = m.y / R - 1.0, r = length(m.xz) / R;
  float air = smoothstep(0.35, 0.9, h) * step(h, 60.0) * step(0.5, n.y);   // not for a broken marble, parked far above
  col *= 1.0 - air * (0.55 * (1.0 - smoothstep(0.75, 1.0, r)));
  col = mix(col, vec3(0.02, 0.05, 0.12), air * 0.8 * (1.0 - smoothstep(0.10, 0.20, abs(r - 1.15))));
  gl_FragColor = done(col);
}`;
export const glassVert = /* glsl */`
uniform vec4 uMarble; uniform mat3 uRot; varying vec3 vO, vP;
void main() { vO = position; vP = uMarble.xyz + uRot * position * uMarble.w; gl_Position = projectionMatrix * viewMatrix * vec4(vP.xy, -vP.z, 1.0); }`;
export const glassFrag = common + /* glsl */`
uniform mat3 uRot; uniform float uCrack; uniform vec4 uFloor; uniform vec3 uFloorTint, uA, uB, uC, uAbsorb; varying vec3 vO, vP;
vec4 vanes(vec3 p) {
  float r = length(p.xy), leaf = clamp(1.0 - p.z * p.z / 0.68, 0.0, 1.0), outer = 0.47 * sqrt(leaf);
  float k = (atan(p.y, p.x) + p.z * 2.1 + sin(r * 5.2) * 0.45) * 3.0 / 6.2831853, id = floor(k + 0.5);
  float d = r * abs(sin((k - id) * 6.2831853 / 3.0));
  float th = 0.040 * sqrt(leaf) * (1.0 - 0.45 * r / max(outer, 0.01)) + 0.004;
  float m = (1.0 - smoothstep(th * 0.6, th * 1.3, d)) * (1.0 - smoothstep(outer - 0.05, outer, r)) * smoothstep(0.05, 0.10, r);
  float c = mod(id + 6.0, 3.0);
  vec3 col = c < 0.5 ? uA : c < 1.5 ? uB : uC;
  return vec4(col * (0.9 + 0.1 * sin(r * 45.0 + p.z * 5.0)), m);
}
float zig(float x) { return abs(fract(x) - 0.5) * 4.0 - 1.0; }
vec2 cracks(vec3 ro, vec3 rd, float len, vec3 light) {
  vec3 hit = vec3(0.27, 0.53, 0.80); vec2 sum = vec2(0.0);
  for (int i = 0; i < 3; i++) {
    float k = float(i); vec3 nk = i == 0 ? vec3(0.93, -0.36, -0.08) : i == 1 ? vec3(0.30, 0.76, -0.60) : vec3(-0.62, 0.72, -0.27);
    vec3 pn = normalize(nk - hit * dot(nk, hit) * 0.9); float reach = uCrack * (1.25 - 0.22 * k), dn = dot(pn, rd);
    float t = -dot(pn, ro - hit) / (abs(dn) < 0.02 ? 0.02 : dn);
    vec3 q = ro + rd * clamp(t, 0.0, len) - hit, u = normalize(cross(pn, hit));
    float ang = atan(dot(q, u), -dot(q, hit)), r = length(q), edge = reach * (0.80 + 0.10 * zig(ang * 0.55 + k * 0.37) + 0.07 * zig(ang * 1.7 + k * 0.21));
    float inside = step(0.0, t) * step(t, len) * (1.0 - smoothstep(edge - 0.03, edge, r)), ribs = 0.5 + 0.5 * sin(r * 34.0 + 3.0 * sin(ang * 7.0 + k));
    sum.x += inside * (0.16 + 0.22 * ribs * ribs + 0.8 * pow(abs(dot(pn, normalize(light - rd))), 12.0) + 0.6 * smoothstep(edge - 0.07, edge - 0.02, r));
    vec3 s = ro - hit; float sr = length(s), wob = 0.030 * zig(sr * 1.9 + k * 0.31) + 0.012 * zig(sr * 5.3 + k * 0.17);
    float ln = 1.0 - smoothstep(0.35, 1.0, abs(dot(pn, s) + wob * min(sr * 3.0, 1.0)) / mix(0.020, 0.006, clamp(sr / max(reach, 0.01), 0.0, 1.0)));
    sum.y += ln * (1.0 - smoothstep(reach - 0.15, reach, sr));
  }
  return clamp(sum, 0.0, 1.0);
}
vec3 behind(vec3 p, vec3 d) {
  vec3 env = room(d); if (d.y > -0.02) return env;
  float t = max((uMarble.y - uMarble.w - p.y) / d.y, 0.0); vec2 h = p.xz + d.xz * t;
  if (h.x < uFloor.x || h.y < uFloor.y || h.x > uFloor.z || h.y > uFloor.w) return env;
  float near = length(h - uMarble.xz) / uMarble.w;
  return mix(gridColor(h, vec2(0.002 + t * 0.01)) * uFloorTint * (0.95 - 0.45 * exp(-near * near)), env, smoothstep(0.7, 1.6, t));
}
void main() {
  vec3 absorb = uAbsorb;
  vec3 vd = normalize(vP - uEye), nO = normalize(vO), n = normalize(uRot * nO);
  float F = 0.043 + 0.957 * pow(1.0 - clamp(-dot(n, vd), 0.0, 1.0), 5.0);
  vec3 rw = refract(vd, n, 1.0 / 1.52), ro = nO, rd = normalize(rw * uRot), Lo = normalize(uSun * uRot);
  float len = -2.0 * dot(ro, rd), dt = len / 24.0, T = 1.0, t = dt * (0.25 + 0.5 * fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(0.067, 0.0058))))); vec3 acc = vec3(0.0);
  for (int s = 0; s < 24; s++, t += dt) {
    vec3 p = ro + rd * t; vec4 v = vanes(p); float a = 1.0 - exp(-v.a * dt * 26.0);
    acc += T * a * v.rgb * (0.55 + 0.75 * clamp(dot(p, Lo) * 0.5 + 0.5, 0.0, 1.0)) * exp(-t * absorb * 0.45); T *= 1.0 - a;
  }
  vec3 ex = ro + rd * len, eN = normalize(uRot * ex), o = refract(rw, -eN, 1.52);
  if (dot(o, o) < 0.01) o = reflect(rw, -eN);
  vec3 col = acc + T * behind(uMarble.xyz + uRot * ex * uMarble.w, normalize(o)) * exp(-len * absorb);
  col += pow(clamp(dot(eN, -uSun), 0.0, 1.0), 10.0) * vec3(0.10, 0.34, 0.60) * T * exp(-absorb.g);
  if (uCrack > 0.01) { vec2 c = cracks(ro, rd, len, Lo); col = mix(col, vec3(0.80, 0.93, 1.05), c.x * 0.75); col = mix(col, vec3(1.0, 1.05, 1.1), c.y * 0.9); }
  vec3 rf = reflect(vd, n);
  gl_FragColor = done(mix(col, room(rf) + pow(max(dot(rf, uSun), 0.0), 900.0) * 30.0, F));
}`;
