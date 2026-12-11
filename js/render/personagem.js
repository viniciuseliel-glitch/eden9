// Personagem (astronauta jogador) do ÉDEN-9 — modelo procedural low-poly + esqueleto por Groups + animação por código.
//
//   const C = createCharacter({ cor: '#ffb347', isMe: false, quality: 'media' });
//   scene.add(C.group);                     // origem nos pés; olha para +Z quando rot = 0
//   // a cada quadro: posicione C.group.position (x, chão, z) e chame
//   C.update(dt, { speed, rot, moving, health, o2, heat, acao, dark, t });
//   C.setColor('#33ccff');  C.dispose();   C.lanterna (SpotLight do capacete, só isMe) | null
//
// Quem gira o boneco é o próprio update (suaviza st.rot e mede a velocidade angular para inclinar nas curvas):
// NÃO escreva em C.group.rotation.y por fora.  Não passe o grupo por bake() (as peças são animadas).
//
// Hierarquia: group → lean (inclinação curva/aceleração) → fall (queda) → hips → { pernas (coxa→joelho→tornozelo),
//   torso → { cabeça, ombro→cotovelo→mão (×2), mochila, caixa } }.  Pernas por IK de 2 ossos: o pé de apoio fica
//   parado no chão enquanto o corpo avança (passada = velocidade real, sem "patinar").
// Desempenho: geometrias e materiais em cache no módulo (só accent/glow são por jogador); 35 malhas; nada é alocado
//   no update (poses em Float32Array pré-alocados, partículas em buffers fixos no espaço do mundo).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const ALTURA_PERSONAGEM = 1.75;

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// ------------------------------------------------------------------ medidas (1 unidade ≈ 1 m)
const THIGH = 0.40, SHIN = 0.38, ANK = 0.095, HIP_W = 0.105;
const REACH = THIGH + SHIN - 0.006;      // alcance da perna (um pouco dobrada)
const UPPER = 0.27, FORE = 0.25;
const SH_X = 0.255, SH_Y = 0.41, NECK_Y = 0.5, TORSO_Y = 0.05;

// cores do traje (paleta)
const C_SUIT = 0xefede7, C_SUIT2 = 0xc4c9d1, C_DARK = 0x3a3f49, C_GLOVE = 0x5b616c, C_BOOT = 0x6c727d;
const C_SOLE = 0x24262b, C_METAL = 0xb3bec9, C_TOOL = 0xf0b43c;

// ------------------------------------------------------------------ geometria compartilhada
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const _col = new THREE.Color();
// peça: geometria não indexada, transformada e pintada (atributo color) para mesclar
function pc(geo, hex, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  g.deleteAttribute('uv');
  _e.set(rx, ry, rz); _q.setFromEuler(_e); _s.set(sx, sy, sz); _p.set(x, y, z);
  g.applyMatrix4(_m.compose(_p, _q, _s));
  const n = g.attributes.position.count, c = new Float32Array(n * 3);
  _col.set(hex);
  for (let i = 0; i < n; i++) { c[i * 3] = _col.r; c[i * 3 + 1] = _col.g; c[i * 3 + 2] = _col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
function mg(list) {
  const g = mergeGeometries(list, false);
  for (const p of list) p.dispose();
  g.computeBoundingSphere();
  return g;
}
const cyl = (rt, rb, h, s = 8) => new THREE.CylinderGeometry(rt, rb, h, s);
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const sph = (r, w = 8, h = 6) => new THREE.SphereGeometry(r, w, h);

let GEO = null;
function geos() {
  if (GEO) return GEO;
  GEO = {
    // ---- quadril
    pelvis: mg([
      pc(cyl(0.165, 0.145, 0.17, 8), C_SUIT, { y: -0.035, sz: 0.82 }),
      pc(sph(0.12, 8, 5), C_SUIT, { y: -0.1, sz: 0.8 }),
      pc(cyl(0.176, 0.176, 0.055, 8), C_DARK, { y: 0.05, sz: 0.84 }),
    ]),
    pelvisAcc: mg([pc(box(0.1, 0.065, 0.035), 0xffffff, { y: 0.05, z: 0.145 })]),
    // ---- tronco (origem na cintura)
    torso: mg([
      pc(cyl(0.19, 0.165, 0.2, 8), C_SUIT, { y: 0.1, sz: 0.82 }),
      pc(cyl(0.238, 0.2, 0.25, 8), C_SUIT, { y: 0.305, sz: 0.8 }),
      pc(cyl(0.165, 0.238, 0.07, 8), C_SUIT, { y: 0.465, sz: 0.8 }),
      pc(cyl(0.135, 0.15, 0.05, 10), C_DARK, { y: 0.5 }),
      pc(box(0.17, 0.11, 0.06), C_SUIT2, { y: 0.29, z: 0.19 }),
      pc(box(0.03, 0.025, 0.02), 0xe0483c, { x: -0.045, y: 0.305, z: 0.225 }),
      pc(box(0.03, 0.025, 0.02), 0xf0c040, { x: 0.0, y: 0.305, z: 0.225 }),
      pc(box(0.03, 0.025, 0.02), 0x40c070, { x: 0.045, y: 0.305, z: 0.225 }),
      pc(box(0.1, 0.02, 0.02), C_DARK, { y: 0.262, z: 0.222 }),
      // alças da mochila sobre os ombros
      pc(box(0.05, 0.035, 0.34), C_DARK, { x: 0.12, y: 0.47, z: -0.05 }),
      pc(box(0.05, 0.035, 0.34), C_DARK, { x: -0.12, y: 0.47, z: -0.05 }),
      // mochila
      pc(box(0.37, 0.46, 0.15), C_SUIT2, { y: 0.29, z: -0.235 }),
      pc(box(0.39, 0.05, 0.17), C_DARK, { y: 0.535, z: -0.235 }),
      pc(box(0.39, 0.05, 0.17), C_DARK, { y: 0.045, z: -0.235 }),
      pc(cyl(0.008, 0.011, 0.3, 4), C_DARK, { x: -0.15, y: 0.71, z: -0.25 }),
      pc(cyl(0.02, 0.02, 0.03, 6), C_DARK, { x: -0.15, y: 0.57, z: -0.25 }),
    ]),
    torsoAcc: mg([
      pc(cyl(0.212, 0.205, 0.05, 8), 0xffffff, { y: 0.2, sz: 0.82 }),
      pc(box(0.02, 0.36, 0.13), 0xffffff, { x: 0.19, y: 0.29, z: -0.235 }),
      pc(box(0.02, 0.36, 0.13), 0xffffff, { x: -0.19, y: 0.29, z: -0.235 }),
    ]),
    tanks: mg([
      pc(cyl(0.07, 0.07, 0.4, 8), C_METAL, { x: 0.1, y: 0.28, z: -0.335 }),
      pc(cyl(0.07, 0.07, 0.4, 8), C_METAL, { x: -0.1, y: 0.28, z: -0.335 }),
      pc(new THREE.SphereGeometry(0.07, 8, 3, 0, TAU, 0, Math.PI / 2), C_METAL, { x: 0.1, y: 0.48, z: -0.335 }),
      pc(new THREE.SphereGeometry(0.07, 8, 3, 0, TAU, 0, Math.PI / 2), C_METAL, { x: -0.1, y: 0.48, z: -0.335 }),
      pc(cyl(0.022, 0.022, 0.06, 6), 0x2c3038, { x: 0.1, y: 0.56, z: -0.335 }),
      pc(cyl(0.022, 0.022, 0.06, 6), 0x2c3038, { x: -0.1, y: 0.56, z: -0.335 }),
    ]),
    torsoGlow: mg([
      pc(box(0.045, 0.3, 0.03), 0xffffff, { y: 0.29, z: -0.39 }),
      pc(box(0.05, 0.022, 0.012), 0xffffff, { x: 0.0, y: 0.262, z: 0.232 }),
      pc(sph(0.024, 6, 4), 0xffffff, { x: -0.15, y: 0.87, z: -0.25 }),
    ]),
    led: box(0.04, 0.025, 0.04),
    // ---- cabeça (origem no pescoço)
    helmet: mg([
      pc(cyl(0.12, 0.14, 0.07, 10), C_DARK, { y: 0.02 }),
      pc(sph(0.19, 14, 10), C_SUIT, { y: 0.16 }),
      pc(cyl(0.066, 0.066, 0.05, 8), C_SUIT2, { x: 0.185, y: 0.15, z: -0.01, rz: Math.PI / 2 }),
      pc(cyl(0.066, 0.066, 0.05, 8), C_SUIT2, { x: -0.185, y: 0.15, z: -0.01, rz: Math.PI / 2 }),
      pc(box(0.055, 0.055, 0.1), C_DARK, { x: 0.15, y: 0.27, z: 0.035, rz: -0.6 }),
    ]),
    helmetAcc: mg([
      pc(new THREE.TorusGeometry(0.192, 0.024, 4, 14, Math.PI * 0.74), 0xffffff, { y: 0.16, ry: Math.PI / 2 }),
      pc(cyl(0.045, 0.045, 0.054, 8), 0xffffff, { x: 0.19, y: 0.15, z: -0.01, rz: Math.PI / 2 }),
      pc(cyl(0.045, 0.045, 0.054, 8), 0xffffff, { x: -0.19, y: 0.15, z: -0.01, rz: Math.PI / 2 }),
    ]),
    visor: (() => {
      const g = new THREE.SphereGeometry(0.198, 18, 8, Math.PI / 2 - 0.98, 1.96, Math.PI * 0.27, Math.PI * 0.36);
      g.translate(0, 0.16, 0);
      return g;
    })(),
    bulb: (() => { const g = cyl(0.022, 0.022, 0.014, 8); g.rotateX(Math.PI / 2); return g; })(),
    // ---- braço (origem no ombro; pendurado em -y)
    pad: mg([pc(new THREE.SphereGeometry(0.108, 8, 4, 0, TAU, 0, Math.PI / 2), 0xffffff, { y: -0.01, sy: 0.85 })]),
    upper: mg([
      pc(sph(0.082, 8, 6), C_SUIT, {}),
      pc(cyl(0.074, 0.064, 0.26, 8), C_SUIT, { y: -0.13 }),
      pc(sph(0.066, 8, 6), C_SUIT2, { y: -UPPER }),
    ]),
    fore: mg([
      pc(cyl(0.064, 0.056, 0.2, 8), C_SUIT, { y: -0.1 }),
      pc(cyl(0.07, 0.074, 0.06, 8), C_DARK, { y: -0.21 }),
    ]),
    foreAcc: mg([pc(cyl(0.067, 0.066, 0.035, 8), 0xffffff, { y: -0.08 })]),
    glove: mg([
      pc(box(0.085, 0.1, 0.075), C_GLOVE, { y: -0.055 }),
      pc(box(0.088, 0.03, 0.078), C_DARK, { y: -0.012 }),
      pc(box(0.03, 0.06, 0.032), C_GLOVE, { y: -0.045, z: 0.05, rx: 0.3 }),
    ]),
    // ---- perna (origem no quadril)
    thigh: mg([
      pc(sph(0.095, 8, 6), C_SUIT, {}),
      pc(cyl(0.095, 0.08, 0.4, 8), C_SUIT, { y: -0.2 }),
    ]),
    shin: mg([
      pc(sph(0.08, 8, 6), C_SUIT2, {}),
      pc(cyl(0.08, 0.07, 0.3, 8), C_SUIT, { y: -0.15 }),
      pc(cyl(0.095, 0.09, 0.08, 8), C_DARK, { y: -0.31 }),
    ]),
    knee: mg([pc(box(0.1, 0.1, 0.05), 0xffffff, { y: -0.01, z: 0.075, rx: -0.15 })]),
    boot: mg([
      pc(box(0.15, 0.1, 0.22), C_BOOT, { y: -0.035, z: 0.035 }),
      pc(box(0.152, 0.065, 0.065), C_DARK, { y: -0.05, z: 0.13 }),
      pc(box(0.166, 0.032, 0.27), C_SOLE, { y: -0.079, z: 0.035 }),
      pc(box(0.155, 0.03, 0.03), C_DARK, { y: 0.01, z: -0.07 }),
    ]),
    // ---- ferramentas
    pick: mg([
      pc(cyl(0.019, 0.019, 0.62, 6), 0x4a4f58, { y: -0.06, z: 0.2, rx: Math.PI / 2 }),
      pc(cyl(0.024, 0.024, 0.12, 6), C_TOOL, { y: -0.06, z: 0.0, rx: Math.PI / 2 }),
      pc(box(0.06, 0.075, 0.085), 0x5d646f, { y: -0.06, z: 0.5 }),
      pc(new THREE.ConeGeometry(0.036, 0.24, 4), 0xd7dde4, { y: -0.21, z: 0.5, rx: Math.PI }),
      pc(new THREE.ConeGeometry(0.03, 0.14, 4), 0xd7dde4, { y: 0.06, z: 0.5 }),
    ]),
    welder: mg([
      pc(box(0.05, 0.09, 0.06), 0x30343c, { y: -0.04, z: 0.0 }),
      pc(box(0.07, 0.17, 0.08), C_TOOL, { y: -0.14, z: 0.03 }),
      pc(cyl(0.03, 0.03, 0.1, 6), 0x8a939e, { y: -0.12, z: -0.04 }),
      pc(cyl(0.017, 0.01, 0.13, 6), 0x2c3038, { y: -0.285, z: 0.03 }),
    ]),
    tip: sph(0.035, 6, 4),
    crate: mg([
      pc(box(0.36, 0.28, 0.28), 0xb9bfc8, {}),
      pc(box(0.372, 0.06, 0.292), C_TOOL, { y: 0.0 }),
      pc(box(0.03, 0.29, 0.29), 0x4a505a, { x: 0.17 }),
      pc(box(0.03, 0.29, 0.29), 0x4a505a, { x: -0.17 }),
      pc(box(0.12, 0.012, 0.12), 0x3dd6ff, { y: 0.142 }),
    ]),
  };
  return GEO;
}

// ------------------------------------------------------------------ materiais compartilhados
let MAT = null;
function softTex() {
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.4, 'rgba(255,255,255,0.6)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}
function mats() {
  if (MAT) return MAT;
  const soft = softTex();
  MAT = {
    suit: new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.55, metalness: 0.05 }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.3, metalness: 0.75 }),
    visor: new THREE.MeshPhysicalMaterial({
      color: 0xffbf5a, metalness: 0.85, roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.06,
      emissive: 0x3a2408, emissiveIntensity: 1, envMapIntensity: 1.8,
    }),
    lampOn: new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xfff1d6, emissiveIntensity: 6 }),
    lampOff: new THREE.MeshStandardMaterial({ color: 0x8a8f96, emissive: 0x403a30, emissiveIntensity: 0.5, roughness: 0.3 }),
    ledG: new THREE.MeshStandardMaterial({ color: 0x0a1a0a, emissive: 0x38ff6a, emissiveIntensity: 2.2 }),
    ledR: new THREE.MeshStandardMaterial({ color: 0x1a0505, emissive: 0xff2a1a, emissiveIntensity: 4 }),
    ledOff: new THREE.MeshStandardMaterial({ color: 0x2a1010, roughness: 0.4 }),
    tip: new THREE.MeshBasicMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }),
    dust: new THREE.PointsMaterial({ size: 0.2, map: soft, vertexColors: true, transparent: true, depthWrite: false, sizeAttenuation: true }),
    spark: new THREE.PointsMaterial({ size: 0.06, map: soft, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }),
  };
  return MAT;
}

// ------------------------------------------------------------------ partículas no espaço do mundo (buffer fixo)
function makeParticles(n, mat) {
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 4), vel = new Float32Array(n * 3);
  const life = new Float32Array(n), age = new Float32Array(n), base = new Float32Array(n);
  const geo = new THREE.BufferGeometry();
  const aPos = new THREE.BufferAttribute(pos, 3), aCol = new THREE.BufferAttribute(col, 4);
  aPos.setUsage(THREE.DynamicDrawUsage); aCol.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', aPos); geo.setAttribute('color', aCol);
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false; pts.matrixAutoUpdate = false; pts.matrixWorldAutoUpdate = false; // matrixWorld = identidade
  pts.visible = false;
  let next = 0, alive = 0;
  return {
    pts, geo,
    spawn(x, y, z, vx, vy, vz, lf, r, g, b, a = 1) {
      const i = next; next = (next + 1) % n;
      if (life[i] <= 0) alive++;
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz;
      col[i * 4] = r; col[i * 4 + 1] = g; col[i * 4 + 2] = b; col[i * 4 + 3] = a; base[i] = a;
      life[i] = lf; age[i] = 0;
      pts.visible = true;
    },
    // grav: aceleração em y; drag: amortecimento; floor: y do chão (quica) ou null
    update(dt, grav, drag, floor) {
      if (!alive) return;
      const k = Math.exp(-drag * dt);
      for (let i = 0; i < n; i++) {
        if (life[i] <= 0) continue;
        age[i] += dt;
        if (age[i] >= life[i]) { life[i] = 0; col[i * 4 + 3] = 0; alive--; continue; }
        const j = i * 3;
        vel[j] *= k; vel[j + 2] *= k; vel[j + 1] = vel[j + 1] * k + grav * dt;
        pos[j] += vel[j] * dt; pos[j + 1] += vel[j + 1] * dt; pos[j + 2] += vel[j + 2] * dt;
        if (floor !== null && pos[j + 1] < floor) { pos[j + 1] = floor; vel[j + 1] *= -0.35; vel[j] *= 0.6; vel[j + 2] *= 0.6; }
        const u = age[i] / life[i];
        col[i * 4 + 3] = base[i] * (1 - u) * (1 - u);
      }
      aPos.needsUpdate = true; aCol.needsUpdate = true;
      if (!alive) pts.visible = false;
    },
    dispose() { geo.dispose(); },
  };
}

// ------------------------------------------------------------------ poses (Float32Array indexado por nome)
const NAMES = ['torX', 'torY', 'torZ', 'shUp', 'headX', 'headY', 'headZ',
  'lShX', 'lShY', 'lShZ', 'lEl', 'lHx', 'lHz',
  'rShX', 'rShY', 'rShZ', 'rEl', 'rHx', 'rHz',
  'hipY', 'lFz', 'lFy', 'lFx', 'lToe', 'rFz', 'rFy', 'rFx', 'rToe'];
const NP = NAMES.length;
const K = {}; NAMES.forEach((n, i) => { K[n] = i; });
const UP_END = K.hipY;                     // [0, UP_END) = parte de cima; [UP_END, NP) = pernas
const LARM = [K.lShX, K.rShX];             // (início dos blocos de braço, 6 campos cada)
// ombro Z = abdução (positivo = braço para fora, nos dois lados). Pé x = para fora.
const NEUTRAL = new Float32Array(NP);
(() => {
  const p = NEUTRAL;
  p[K.torX] = 0.02; p[K.lShX] = 0.04; p[K.lShZ] = 0.13; p[K.lEl] = -0.18;
  p[K.rShX] = 0.04; p[K.rShZ] = 0.13; p[K.rEl] = -0.18;
  p[K.hipY] = 0.85; p[K.lFz] = 0.03; p[K.lFx] = 0.025; p[K.rFz] = -0.03; p[K.rFx] = 0.025;
})();
function mix(dst, src, w, a = 0, b = NP) {
  if (w <= 0.0001) return;
  if (w > 1) w = 1;
  for (let i = a; i < b; i++) dst[i] += (src[i] - dst[i]) * w;
}
function setArm(p, side, shX, shY, abd, el, hx = 0, hz = 0) { // side 0 = esquerda, 1 = direita
  const o = LARM[side];
  p[o] = shX; p[o + 1] = shY; p[o + 2] = abd; p[o + 3] = el; p[o + 4] = hx; p[o + 5] = hz;
}
function mixArm(dst, src, side, w) { const o = LARM[side]; mix(dst, src, w, o, o + 6); }

// pé no ciclo da passada: phi 0..1 (0 = toca o chão), s = fração de apoio, stride = deslocamento no apoio
function footAt(phi, s, stride, lift, zc, out, o) {
  if (phi < s) {
    const u = phi / s;
    out[o] = zc + stride * (0.5 - u); out[o + 1] = 0;
    out[o + 3] = u > 0.7 ? (u - 0.7) / 0.3 * 0.55 : 0;               // calcanhar sobe no fim do apoio
  } else {
    const u = (phi - s) / (1 - s);
    const e = 0.5 - 0.5 * Math.cos(Math.PI * u);
    out[o] = zc + stride * (-0.5 + e);
    out[o + 1] = lift * Math.sin(Math.PI * Math.pow(u, lift > 0.16 ? 0.6 : 0.8));
    out[o + 3] = 0.55 * (1 - u) * (1 - u) * (1 - u) - 0.3 * Math.sin(Math.PI * u); // ponta sobe antes de pisar
  }
}

// ------------------------------------------------------------------ fábrica
let SEQ = 0;
export function createCharacter({ cor = '#ffb347', isMe = false, quality = 'media' } = {}) {
  const Gm = geos(), M = mats();
  const low = quality === 'baixa';
  const accent = new THREE.MeshStandardMaterial({ color: cor, roughness: 0.45, metalness: 0.15, flatShading: true });
  const glow = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: cor, emissiveIntensity: 1.2, roughness: 0.4, flatShading: true });
  const shadows = !low;
  const meshes = [];
  const mk = (geo, mat, parent, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.castShadow = shadows; m.receiveShadow = shadows;
    parent.add(m); meshes.push(m); return m;
  };
  const grp = (parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };

  const group = new THREE.Group(); group.name = 'personagem';
  const lean = grp(group);
  const fall = grp(lean);
  const hips = grp(fall, 0, 0.85, 0);
  mk(Gm.pelvis, M.suit, hips); mk(Gm.pelvisAcc, accent, hips);
  const torso = grp(hips, 0, TORSO_Y, 0);
  mk(Gm.torso, M.suit, torso); mk(Gm.torsoAcc, accent, torso); mk(Gm.tanks, M.metal, torso); mk(Gm.torsoGlow, glow, torso);
  const led = mk(Gm.led, M.ledG, torso, 0.13, 0.57, -0.235); led.castShadow = false;
  const head = grp(torso, 0, NECK_Y, 0); head.rotation.order = 'YXZ';
  mk(Gm.helmet, M.suit, head); mk(Gm.helmetAcc, accent, head);
  const visor = mk(Gm.visor, M.visor, head); visor.castShadow = false;
  const bulb = mk(Gm.bulb, M.lampOff, head, 0.165, 0.285, 0.09); bulb.castShadow = false; bulb.rotation.z = -0.6;
  const top = grp(head, 0, 0.36, 0);   // âncora para nome/indicador acima do capacete

  // braços: [esquerda (+x), direita (-x)]
  const arms = [1, -1].map(s => {
    const sh = grp(torso, s * SH_X, SH_Y, 0);
    mk(Gm.upper, M.suit, sh); mk(Gm.pad, accent, sh, s * 0.012, 0, 0);
    const el = grp(sh, 0, -UPPER, 0);
    mk(Gm.fore, M.suit, el); mk(Gm.foreAcc, accent, el);
    const hand = grp(el, 0, -FORE, 0);
    mk(Gm.glove, M.suit, hand);
    return { s, sh, el, hand };
  });
  // pernas
  const legs = [1, -1].map(s => {
    const th = grp(hips, s * HIP_W, 0, 0);
    mk(Gm.thigh, M.suit, th);
    const kn = grp(th, 0, -THIGH, 0);
    mk(Gm.shin, M.suit, kn); mk(Gm.knee, accent, kn);
    const an = grp(kn, 0, -SHIN, 0);
    mk(Gm.boot, M.suit, an);
    return { s, th, kn, an, prev: 0 };
  });
  // ferramentas
  const rHand = arms[1].hand;
  const pick = mk(Gm.pick, M.metal, rHand); pick.visible = false;
  const pickTip = grp(pick, 0, -0.32, 0.5);
  const welder = mk(Gm.welder, M.metal, rHand); welder.visible = false;
  const tip = mk(Gm.tip, M.tip, welder, 0, -0.355, 0.03); tip.castShadow = false; tip.receiveShadow = false;
  const crate = mk(Gm.crate, M.metal, torso, 0, 0.16, 0.34); crate.visible = false;
  // partículas
  const dust = low ? null : makeParticles(28, M.dust);
  const sparks = makeParticles(low ? 16 : 44, M.spark);
  if (dust) group.add(dust.pts);
  group.add(sparks.pts);

  // lanterna do capacete (só o meu jogador): sempre presente (intensidade 0 de dia) para não recompilar shaders
  let lanterna = null;
  if (isMe) {
    lanterna = new THREE.SpotLight(0xfff1dc, 0, 14, 0.5, 0.55, 1.15);
    lanterna.castShadow = false;
    lanterna.position.set(0.165, 0.29, 0.12);
    const tgt = new THREE.Object3D(); tgt.position.set(0, -1.65, 3.6);
    head.add(lanterna, tgt); lanterna.target = tgt;
  }

  // ---------------------------------------------------------------- estado da animação
  const seed = (SEQ++ * 0.6180339) % 1;
  const P = new Float32Array(NP), T = new Float32Array(NP), T2 = new Float32Array(NP);
  const A = {
    t: seed * 50, sp: 0, mv: 0, ph: seed, rot: NaN, om: 0, acc: 0, prevSp: 0,
    wCol: 0, wCon: 0, wCar: 0, wO2: 0, wCold: 0, dn: 0, dead: false, actT: 0, lastU: 0,
    look: 0, lookX: 0, lookTgt: 0, lookTgtX: 0, lookT: 2 + seed * 3, breath: seed * TAU,
    led: 0, weld: 0, landed: false,
  };
  const tmpV = new THREE.Vector3();

  function emitDust(obj, n, spread, up) {
    if (!dust) return;
    const e = obj.matrixWorld.elements, gy = group.matrixWorld.elements[13];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, v = spread * (0.4 + Math.random() * 0.6);
      dust.spawn(e[12] + Math.cos(a) * 0.06, gy + 0.03, e[14] + Math.sin(a) * 0.06,
        Math.cos(a) * v, up * (0.5 + Math.random() * 0.5), Math.sin(a) * v,
        0.5 + Math.random() * 0.45, 0.62, 0.52, 0.42, 0.55);
    }
  }

  // ---------------------------------------------------------------- update
  function update(dt, st = {}) {
    dt = clamp(Number.isFinite(dt) ? dt : 1 / 60, 0, 0.1);
    A.t = st.t ?? (A.t + dt);
    const t = A.t;
    const health = st.health ?? 100, o2 = st.o2 ?? 100, heat = st.heat ?? 100;
    const dead = health <= 0;
    const acao = dead ? null : st.acao || null;
    const dark = !!st.dark;

    // ---- rotação suave + velocidade angular
    const rotIn = Number.isFinite(st.rot) ? st.rot : 0;
    if (Number.isNaN(A.rot)) A.rot = rotIn;
    const dr = wrap(rotIn - A.rot);
    const step = dr * (1 - Math.exp(-14 * dt));
    A.rot = wrap(A.rot + step);
    group.rotation.y = A.rot;
    if (dt > 0) A.om = damp(A.om, step / dt, 8, dt);

    // ---- velocidade linear (suavizada) e aceleração
    const moving = !!st.moving && !dead;
    const spIn = moving ? clamp(st.speed ?? 3, 0, 9) : 0;
    A.sp = damp(A.sp, spIn, 8, dt);
    if (dt > 0) A.acc = damp(A.acc, (A.sp - A.prevSp) / dt, 6, dt);
    A.prevSp = A.sp;
    const sp = A.sp;
    A.mv = damp(A.mv, moving && spIn > 0.15 ? 1 : 0, 10, dt);
    const mv = A.mv;
    const runW = smooth(2.4, 4.4, sp);

    // ---- pesos dos estados (transição ~0.2 s)
    A.wCol = damp(A.wCol, acao === 'coletar' ? 1 : 0, 12, dt);
    A.wCon = damp(A.wCon, acao === 'construir' ? 1 : 0, 12, dt);
    A.wCar = damp(A.wCar, acao === 'carregar' ? 1 : 0, 12, dt);
    const o2Sev = clamp((25 - o2) / 25, 0, 1), coldSev = clamp((25 - heat) / 25, 0, 1);
    A.wO2 = damp(A.wO2, !dead && o2 < 25 ? 0.45 + 0.55 * o2Sev : 0, 5, dt);
    A.wCold = damp(A.wCold, !dead && heat < 25 ? 0.45 + 0.55 * coldSev : 0, 5, dt);
    if (acao === 'coletar' || acao === 'construir') A.actT += dt; else if (A.wCol + A.wCon < 0.02) A.actT = 0;
    const wTool = Math.max(A.wCol, A.wCon);
    const wAct = Math.max(wTool, A.wCar);

    // ---- desmaio: 0 = de pé, 1 = caído (cai em ~1.5 s, levanta em ~1.8 s)
    const dnPrev = A.dn;
    A.dn = clamp(A.dn + (dead ? dt / 1.5 : -dt / 1.8), 0, 1);
    const buckle = smooth(0, 0.4, A.dn);
    const fRaw = smooth(0.3, 0.9, A.dn);
    const fallK = dead ? fRaw * fRaw : fRaw;           // caindo acelera; levantando é suave

    // ================= pose base: parado
    P.set(NEUTRAL);
    const gasp = A.wO2;
    A.breath += dt * TAU / lerp(3.6, 1.1, gasp);
    const br = Math.sin(A.breath);
    P[K.hipY] += 0.004 * br;
    P[K.torX] += -0.015 * br * (1 + gasp * 2) + gasp * 0.12;
    P[K.shUp] = 0.006 * br * (1 + gasp * 2);
    P[K.lShZ] += 0.012 * br; P[K.rShZ] += 0.012 * br;
    P[K.torZ] = 0.022 * Math.sin(t * 0.37 + seed * 9);  // troca o peso de perna
    // olhar em volta de vez em quando
    A.lookT -= dt;
    if (A.lookT <= 0) {
      const r = Math.random();
      A.lookTgt = r < 0.45 ? 0 : (Math.random() * 2 - 1) * 0.95;
      A.lookTgtX = r < 0.45 ? 0 : -0.15 + Math.random() * 0.3;
      A.lookT = 2.2 + Math.random() * 4;
    }
    A.look = damp(A.look, A.lookTgt * (1 - mv) * (1 - wAct), 3.5, dt);
    A.lookX = damp(A.lookX, A.lookTgtX * (1 - mv) * (1 - wAct), 3, dt);
    P[K.headY] = A.look; P[K.headX] = A.lookX; P[K.torY] = A.look * 0.18;

    // ================= andar / correr (IK nos pés, passada pela distância percorrida)
    if (mv > 0.002) {
      const L = 0.9 + 0.25 * sp;                       // comprimento do ciclo (2 passos)
      const s = lerp(0.6, 0.38, runW);                 // fração de apoio
      A.ph = (A.ph + sp * dt / L) % 1;
      const ph = A.ph;
      T.set(NEUTRAL);
      const stride = s * L;
      const lift = lerp(0.12, 0.25, runW), zc = 0.05 * runW;
      footAt(ph, s, stride, lift, zc, T, K.lFz);
      footAt((ph + 0.5) % 1, s, stride, lift, zc, T, K.rFz);
      T[K.lFx] = 0.01; T[K.rFx] = 0.01;
      const bobA = lerp(0.028, -0.025, runW);
      T[K.hipY] = lerp(0.85, 0.845, runW) + bobA * Math.cos(TAU * 2 * (ph - s / 2));
      const c = Math.cos(TAU * ph - 0.35);
      const amp = lerp(0.38, 0.65, runW);
      const shB = lerp(-0.02, -0.2, runW), elB = -lerp(0.28, 1.5, runW), abd = lerp(0.13, 0.2, runW);
      setArm(T, 0, shB + amp * c, 0, abd, elB - 0.25 * amp * Math.max(0, -c));
      setArm(T, 1, shB - amp * c, 0, abd, elB - 0.25 * amp * Math.max(0, c));
      T[K.torX] = lerp(0.05, 0.32, runW);
      T[K.torY] = 0.13 * amp * Math.cos(TAU * ph);
      T[K.torZ] = 0.025 * Math.sin(TAU * ph);
      T[K.headX] = -T[K.torX] * 0.7; T[K.headY] = -T[K.torY] * 0.8;
      T[K.shUp] = 0.01 * Math.cos(TAU * 2 * ph);
      mix(P, T, mv);
      // poeira ao pisar
      for (let i = 0; i < 2; i++) {
        const lg = legs[i], phi = i === 0 ? ph : (ph + 0.5) % 1;
        if (phi < lg.prev && mv > 0.5 && sp > 0.7) emitDust(lg.an, 2 + Math.round(runW * 3), 0.35 + runW * 0.5, 0.4 + runW * 0.5);
        lg.prev = phi;
      }
    } else { legs[0].prev = A.ph; legs[1].prev = (A.ph + 0.5) % 1; }

    const still = 1 - mv;
    // ================= coletar: golpe de picareta, ciclo de 0.4 s
    if (A.wCol > 0.002) {
      T.set(P);
      const u = (A.actT / 0.4) % 1;
      let shX, el, hx, tx, ty;
      if (u < 0.5) { const k = smooth(0, 0.5, u); shX = lerp(-0.7, -2.75, k); el = lerp(-0.45, -1.0, k); hx = lerp(0.6, -0.5, k); tx = lerp(0.32, -0.1, k); ty = lerp(0.05, -0.28, k); }
      else if (u < 0.7) { const k = Math.pow((u - 0.5) / 0.2, 1.6); shX = lerp(-2.75, -0.62, k); el = lerp(-1.0, -0.2, k); hx = lerp(-0.5, 0.9, k); tx = lerp(-0.1, 0.4, k); ty = lerp(-0.28, 0.08, k); }
      else { const k = smooth(0.7, 1, u); shX = lerp(-0.62, -0.7, k) + 0.06 * Math.sin(k * Math.PI); el = lerp(-0.2, -0.45, k); hx = lerp(0.9, 0.6, k); tx = lerp(0.4, 0.32, k); ty = lerp(0.08, 0.05, k); }
      setArm(T, 1, shX, 0, -0.08, el, hx, 0);
      setArm(T, 0, shX * 0.8 + 0.12, 0, -0.32, el - 0.35, 0.2, 0);
      T[K.torX] = tx; T[K.torY] = ty; T[K.torZ] = 0;
      T[K.headX] = 0.25 - tx * 0.4; T[K.headY] = -ty * 0.5;
      mix(P, T, A.wCol, 0, UP_END);
      // pernas abertas e dobradas (só se parado)
      T[K.hipY] = 0.79 - (u > 0.68 && u < 0.8 ? 0.025 : 0);
      T[K.lFz] = 0.2; T[K.lFy] = 0; T[K.lFx] = 0.06; T[K.lToe] = 0;
      T[K.rFz] = -0.16; T[K.rFy] = 0; T[K.rFx] = 0.07; T[K.rToe] = 0.15;
      mix(P, T, A.wCol * still, UP_END, NP);
      if (A.lastU < 0.7 && u >= 0.7 && A.wCol > 0.6) {          // impacto: lascas
        pickTip.getWorldPosition(tmpV);
        for (let i = 0; i < 5; i++) {
          const a = Math.random() * TAU, v = 0.6 + Math.random() * 1.2;
          sparks.spawn(tmpV.x, tmpV.y, tmpV.z, Math.cos(a) * v, 1 + Math.random() * 1.6, Math.sin(a) * v, 0.35 + Math.random() * 0.2, 1, 0.75, 0.4, 1);
        }
        if (dust) for (let i = 0; i < 3; i++) {
          const a = Math.random() * TAU;
          dust.spawn(tmpV.x, tmpV.y, tmpV.z, Math.cos(a) * 0.4, 0.4 + Math.random() * 0.4, Math.sin(a) * 0.4, 0.6, 0.6, 0.5, 0.42, 0.5);
        }
      }
      A.lastU = u;
    }
    // ================= construir: maçarico de solda, com faíscas
    let weldOn = false;
    if (A.wCon > 0.002) {
      T.set(P);
      const cyc = A.actT % 1.35;
      weldOn = cyc < 1.0 && A.wCon > 0.6;
      const jit = weldOn ? 1 : 0.3;
      setArm(T, 1, -1.05 + 0.035 * Math.sin(t * 23) * jit + 0.05 * Math.sin(t * 2.6), 0.15, -0.12 + 0.07 * Math.sin(t * 3.1), -0.55, 0.15, 0);
      setArm(T, 0, -0.55, 0, 0.12, -1.0, 0.3, 0);
      T[K.torX] = 0.32; T[K.torY] = -0.12; T[K.torZ] = 0.04;
      T[K.headX] = 0.3; T[K.headY] = -0.1;
      mix(P, T, A.wCon, 0, UP_END);
      T[K.hipY] = 0.66;
      T[K.lFz] = 0.2; T[K.lFy] = 0; T[K.lFx] = 0.06; T[K.lToe] = 0;
      T[K.rFz] = -0.2; T[K.rFy] = 0; T[K.rFx] = 0.07; T[K.rToe] = 0.45;
      mix(P, T, A.wCon * still, UP_END, NP);
    }
    // ================= carregar: caixa nos braços
    if (A.wCar > 0.002) {
      T.set(P);
      const bob = 0.05 * Math.sin(TAU * 2 * A.ph) * mv;
      setArm(T, 0, -0.62 + bob, 0, -0.08, -1.12, 0.15, -0.35);
      setArm(T, 1, -0.62 - bob, 0, -0.08, -1.12, 0.15, -0.35);
      T[K.torX] = -0.06 + 0.08 * runW * mv; T[K.headX] = 0.08;
      mix(P, T, A.wCar, 0, UP_END);
    }
    // ================= sem ar: cambaleia, mão no capacete
    if (A.wO2 > 0.002) {
      const w = A.wO2;
      T.set(P);
      setArm(T, 0, -1.75, 0, -0.12, -1.95, 0.4, 0);
      mixArm(P, T, 0, w * (1 - wAct));
      P[K.headZ] += w * (-0.2 + 0.06 * Math.sin(t * 1.3));
      P[K.headX] += w * (0.16 + 0.07 * Math.sin(t * 1.9));
      P[K.torX] += w * 0.1;
      P[K.torZ] += w * 0.08 * Math.sin(t * 1.7 + 0.5);
      P[K.hipY] -= w * (0.03 + 0.03 * Math.sin(t * 1.3)) * still;
      // arrasta os pés (pequenos passos de equilíbrio) quando parado
      const sh = Math.sin(t * 1.7);
      P[K.lFy] += w * still * Math.max(0, sh) * 0.05;  P[K.lFz] += w * still * sh * 0.06;
      P[K.rFy] += w * still * Math.max(0, -sh) * 0.05; P[K.rFz] -= w * still * sh * 0.04;
      P[K.lFx] += w * 0.05; P[K.rFx] += w * 0.05;
    }
    // ================= frio: abraça o corpo, encolhe e treme
    if (A.wCold > 0.002) {
      const w = A.wCold;
      T.set(P);
      setArm(T, 0, -0.86, -1.3, 0.05, -2.1, 0.0, 0.2);   // antebraços cruzados na frente do peito
      setArm(T, 1, -0.7, -1.3, 0.05, -1.9, 0.0, 0.2);
      const wh = w * (1 - wAct) * (1 - 0.7 * mv) * (1 - 0.7 * A.wO2);
      mixArm(P, T, 0, wh); mixArm(P, T, 1, wh);
      P[K.torX] += w * 0.14; P[K.headX] += w * 0.12; P[K.shUp] += w * 0.03;
      P[K.lFx] -= w * still * 0.02; P[K.rFx] -= w * still * 0.02; P[K.hipY] -= w * still * 0.02;
      const a = w * (0.018 + 0.03 * coldSev);
      const n1 = Math.sin(t * 47) * 0.6 + Math.sin(t * 31.7 + 1.3) * 0.4;
      const n2 = Math.sin(t * 41.3 + 2) * 0.6 + Math.sin(t * 27.1) * 0.4;
      P[K.torZ] += a * n1; P[K.torY] += a * n2 * 0.7; P[K.headZ] += a * n2; P[K.headX] += a * n1 * 0.5;
      P[K.lEl] += a * n2 * 1.5; P[K.rEl] += a * n1 * 1.5; P[K.shUp] += a * 0.25 * n1;
    }
    // ================= desmaio: joelhos cedem → tomba de lado → deitado
    if (A.dn > 0.0001) {
      T.set(P);
      setArm(T, 0, 0.12, 0, 0.18, -0.35, 0.2, 0);
      setArm(T, 1, -0.25, 0, 0.35, -0.3, 0.2, 0);
      T[K.torX] = 0.5; T[K.torY] = 0; T[K.torZ] = -0.1; T[K.shUp] = 0;
      T[K.headX] = 0.45; T[K.headY] = 0; T[K.headZ] = 0.15;
      T[K.hipY] = 0.44; T[K.lFz] = 0.1; T[K.lFy] = 0; T[K.lFx] = 0.07; T[K.lToe] = 0; T[K.rFz] = -0.02; T[K.rFy] = 0; T[K.rFx] = 0.06; T[K.rToe] = 0;
      // deitado de lado (posição de recuperação)
      T2.set(T);
      setArm(T2, 1, -2.55, 0, 0.25, -0.35, 0.3, 0);  // braço de baixo esticado acima da cabeça
      setArm(T2, 0, -0.55, 0, -0.05, -0.75, 0.3, 0); // braço de cima apoiado à frente
      T2[K.torX] = 0.25 + 0.012 * br; T2[K.torZ] = 0; T2[K.headX] = 0.15; T2[K.headZ] = -0.25;
      T2[K.hipY] = 0.62; T2[K.lFz] = 0.32; T2[K.lFx] = 0.0; T2[K.rFz] = 0.05; T2[K.rFx] = 0.02;
      mix(T, T2, fallK);
      mix(P, T, buckle);
    }
    fall.rotation.z = fallK * 1.38;
    fall.position.x = fallK * 0.62;
    fall.position.y = fallK * 0.2;
    fall.rotation.x = fallK * 0.08;
    if (dead && dnPrev < 0.9 && A.dn >= 0.9) {            // poeira ao bater no chão
      for (let i = 0; i < 3; i++) emitDust(i === 0 ? torso : i === 1 ? head : hips, 3, 0.6, 0.5);
    }

    // ---- inclinação: curva (centrípeta) e aceleração/freada; cambalear sem ar
    const alive = 1 - buckle;
    const leanZ = clamp(-0.02 * sp * A.om, -0.32, 0.32) * alive;
    const leanX = clamp(0.035 * A.acc, -0.16, 0.2) * alive;
    const stg = A.wO2 * alive;
    lean.rotation.z = damp(lean.rotation.z, leanZ + stg * (0.07 * Math.sin(t * 2.1) + 0.04 * Math.sin(t * 3.7 + 1)), 10, dt);
    lean.rotation.x = damp(lean.rotation.x, leanX + stg * 0.04 * Math.sin(t * 1.1), 10, dt);

    // ================= aplica a pose
    torso.rotation.set(P[K.torX], P[K.torY], P[K.torZ]);
    head.rotation.set(P[K.headX], P[K.headY], P[K.headZ]);
    for (let i = 0; i < 2; i++) {
      const a = arms[i], o = LARM[i], s = a.s;
      a.sh.position.y = SH_Y + P[K.shUp];
      a.sh.rotation.set(P[o], s * P[o + 1], s * P[o + 2]);
      a.el.rotation.x = P[o + 3];
      a.hand.rotation.set(P[o + 4], 0, s * P[o + 5]);
    }
    // quadril: não deixa o pé de apoio sair do chão
    let hipY = P[K.hipY];
    for (let i = 0; i < 2; i++) {
      const o = i === 0 ? K.lFz : K.rFz;
      if (P[o + 1] < 0.03) {
        const fz = P[o], fx = P[o + 2];
        const max = ANK + P[o + 1] + Math.sqrt(Math.max(0, REACH * REACH - fz * fz - fx * fx));
        if (hipY > max) hipY = max;
      }
    }
    hips.position.y = hipY;
    for (let i = 0; i < 2; i++) {
      const lg = legs[i], o = i === 0 ? K.lFz : K.rFz, s = lg.s;
      const fz = P[o], fy = P[o + 1], fx = P[o + 2], toe = P[o + 3];
      const dy = hipY - ANK - fy;
      const abd = Math.atan2(fx, Math.max(0.05, dy));
      const dyE = dy / Math.cos(abd);
      const d = clamp(Math.hypot(fz, dyE), 0.12, REACH + 0.004);
      const al = Math.atan2(fz, dyE);
      const be = Math.acos(clamp((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d), -1, 1));
      const ga = Math.acos(clamp((THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN), -1, 1));
      lg.th.rotation.set(-(al + be), 0, s * abd);
      lg.kn.rotation.x = Math.PI - ga;
      lg.an.rotation.set(-(lg.th.rotation.x + lg.kn.rotation.x) + toe, 0, -s * abd);
    }

    // ---- ferramentas aparecem/somem na mão
    const sPick = smooth(0.25, 0.75, A.wCol), sWeld = smooth(0.25, 0.75, A.wCon), sBox = smooth(0.2, 0.7, A.wCar);
    pick.visible = sPick > 0.01; if (pick.visible) pick.scale.setScalar(sPick);
    welder.visible = sWeld > 0.01; if (welder.visible) welder.scale.setScalar(sWeld);
    crate.visible = sBox > 0.01; if (crate.visible) crate.scale.setScalar(sBox);
    tip.visible = weldOn;
    if (weldOn) {
      tip.scale.setScalar(0.7 + Math.random() * 0.9);
      tip.getWorldPosition(tmpV);
      A.weld += dt * (low ? 22 : 70);
      while (A.weld >= 1) {
        A.weld -= 1;
        const a = Math.random() * TAU, v = 0.8 + Math.random() * 2.2;
        const hot = Math.random();
        sparks.spawn(tmpV.x, tmpV.y, tmpV.z, Math.cos(a) * v, 0.6 + Math.random() * 2.4, Math.sin(a) * v,
          0.25 + Math.random() * 0.45, 1, 0.55 + hot * 0.4, 0.15 + hot * 0.5, 1);
      }
    }

    // ---- luzes: mochila na cor do jogador, LED de O2, lanterna
    glow.emissiveIntensity = dead ? 0.15 : (dark ? 2.6 : 1.1) * (0.85 + 0.15 * Math.sin(t * 2.5 + seed * 6));
    let ledM = M.ledG;
    if (dead) ledM = M.ledOff;
    else if (o2 < 25) ledM = ((t * (o2 < 10 ? 4 : 2)) % 1) < 0.5 ? M.ledR : M.ledOff;
    if (led.material !== ledM) led.material = ledM;
    const lampOn = dark && !dead;
    const bm = lampOn ? M.lampOn : M.lampOff;
    if (bulb.material !== bm) bulb.material = bm;
    if (lanterna) lanterna.intensity = damp(lanterna.intensity, lampOn ? 28 : 0, 5, dt);

    // ---- partículas
    const gy = group.matrixWorld.elements[13];
    if (dust) dust.update(dt, -0.6, 2.2, null);
    sparks.update(dt, -9, 0.8, gy + 0.02);
  }

  function setColor(c) { accent.color.set(c); glow.emissive.set(c); }

  function dispose() {
    group.removeFromParent();
    accent.dispose(); glow.dispose();
    dust?.dispose(); sparks.dispose();
    if (lanterna) { lanterna.removeFromParent(); lanterna.dispose(); }
  }

  return { group, update, setColor, dispose, lanterna, cabeca: head, topo: top, meshes: meshes.length };
}
