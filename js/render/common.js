// Utilidades compartilhadas da renderização: uniforms globais, geometria, texturas em canvas, materiais.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Uniforms globais (o mesmo objeto é usado por todos os shaders → um só lugar para atualizar)
export const U = {
  uTime: { value: 0 },
  uWind: { value: 0.5 },
  uNight: { value: 0 },
  uWindDir: { value: new THREE.Vector2(0.86, 0.5).normalize() },
};

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

export function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hash(x, y = 0, s = 0) {
  let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const _c = new THREE.Color();
export const color = (hex) => new THREE.Color(hex); // linear (ColorManagement)

// ---------------------------------------------------------------- geometria
// Converte para não indexada e deixa só position + normal + color (para mesclar).
// paint: Color | [corBaixo, corAlto, y0, y1] | (x,y,z,out:Color) => void
export function prep(geo, paint) {
  let g = geo.index ? geo.toNonIndexed() : geo;
  if (g === geo) g = geo.clone();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  const p = g.attributes.position, n = p.count;
  const c = new Float32Array(n * 3);
  let fn;
  if (typeof paint === 'function') fn = paint;
  else if (Array.isArray(paint)) {
    const [a, b, y0, y1] = paint;
    const ca = new THREE.Color(a), cb = new THREE.Color(b);
    fn = (x, y, z, out) => out.copy(ca).lerp(cb, clamp((y - y0) / (y1 - y0), 0, 1));
  } else {
    const cc = new THREE.Color(paint ?? 0xffffff);
    fn = (x, y, z, out) => out.copy(cc);
  }
  for (let i = 0; i < n; i++) {
    fn(p.getX(i), p.getY(i), p.getZ(i), _c);
    c[i * 3] = _c.r; c[i * 3 + 1] = _c.g; c[i * 3 + 2] = _c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
export function merge(list, groups = false) {
  const g = mergeGeometries(list, groups);
  return g;
}
// geometria transformada (copia)
export function xf(geo, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  const g = geo.clone();
  if (sx !== 1 || sy !== 1 || sz !== 1) g.scale(sx, sy, sz);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  if (ry) g.rotateY(ry);
  if (x || y || z) g.translate(x, y, z);
  return g;
}

// Cache de geometrias simples compartilhadas
const GC = new Map();
export const G = {
  get(key, make) { let g = GC.get(key); if (!g) { g = make(); GC.set(key, g); } return g; },
  box: (w, h, d) => G.get(`b${w}:${h}:${d}`, () => new THREE.BoxGeometry(w, h, d)),
  cyl: (rt, rb, h, s = 8) => G.get(`c${rt}:${rb}:${h}:${s}`, () => new THREE.CylinderGeometry(rt, rb, h, s)),
  sph: (r, w = 8, h = 6) => G.get(`s${r}:${w}:${h}`, () => new THREE.SphereGeometry(r, w, h)),
  ico: (r, d = 0) => G.get(`i${r}:${d}`, () => new THREE.IcosahedronGeometry(r, d)),
  oct: (r) => G.get(`o${r}`, () => new THREE.OctahedronGeometry(r, 0)),
  cone: (r, h, s = 8) => G.get(`k${r}:${h}:${s}`, () => new THREE.ConeGeometry(r, h, s)),
  tor: (r, t, rs = 6, ts = 16) => G.get(`t${r}:${t}:${rs}:${ts}`, () => new THREE.TorusGeometry(r, t, rs, ts)),
  plane: (w, h) => G.get(`p${w}:${h}`, () => new THREE.PlaneGeometry(w, h)),
};

// ---------------------------------------------------------------- vento (vertex shader)
// Balança vértices acima de y=0 (espaço local) na direção do vento; funciona com e sem instância.
const SWAY_VS_HEAD = /* glsl */`
uniform float uTime; uniform float uWind; uniform vec2 uWindDir; uniform float uSway;
varying float vPh;
`;
const SWAY_PROJECT = /* glsl */`
vec4 mvPosition = vec4( transformed, 1.0 );
vec3 ip0 = vec3( modelMatrix[3] );
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
  ip0 += vec3( instanceMatrix[3] );
#endif
float hh = max( transformed.y, 0.0 );
float ph = ip0.x * 0.37 + ip0.z * 0.23;
vPh = ph;
float sw = uWind * ( 0.45 + 0.55 * sin( uTime * ( 1.1 + uWind * 1.8 ) + ph ) ) + 0.06 * sin( uTime * 2.3 + ph * 3.0 );
vec3 swv = vec3( uWindDir.x, 0.0, uWindDir.y ) * sw * hh * hh * uSway;
swv.y = -0.15 * length( swv );
#ifdef USE_INSTANCING
  mvPosition.xyz += swv;
#else
  mvPosition.xyz += ( vec4( swv, 0.0 ) * modelMatrix ).xyz;
#endif
mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;
`;
const PULSE_FS = /* glsl */`
#include <emissivemap_fragment>
totalEmissiveRadiance *= ( 1.0 - uPulse ) + uPulse * ( 0.62 + 0.38 * sin( uTime * 1.6 + vPh * 5.0 ) );
`;
// sway: amplitude; pulse: 0..1 (respiração do brilho por instância)
export function addSway(mat, sway = 0.15, pulse = 0) {
  mat.userData.sway = { value: sway };
  mat.userData.pulse = { value: pulse };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = U.uTime; sh.uniforms.uWind = U.uWind; sh.uniforms.uWindDir = U.uWindDir;
    sh.uniforms.uSway = mat.userData.sway; sh.uniforms.uPulse = mat.userData.pulse;
    sh.vertexShader = SWAY_VS_HEAD + sh.vertexShader.replace('#include <project_vertex>', SWAY_PROJECT);
    sh.fragmentShader = 'uniform float uTime; uniform float uPulse; varying float vPh;\n' +
      sh.fragmentShader.replace('#include <emissivemap_fragment>', PULSE_FS);
  };
  mat.customProgramCacheKey = () => 'sway1';
  return mat;
}

// ---------------------------------------------------------------- materiais
export function std(hex, o = {}) {
  return new THREE.MeshStandardMaterial({
    color: hex, roughness: o.r ?? 0.6, metalness: o.m ?? 0.1, flatShading: o.flat ?? true,
    vertexColors: !!o.vc, emissive: o.e ?? 0x000000, emissiveIntensity: o.ei ?? 1,
    transparent: !!o.t, opacity: o.o ?? 1, side: o.side ?? THREE.FrontSide, map: o.map || null,
    emissiveMap: o.emap || null, depthWrite: o.dw ?? true, envMapIntensity: o.env ?? 1,
  });
}
// material de brilho: cor escura + emissivo
export function glowMat(hex, ei = 1.5, base = 0x111111) {
  return new THREE.MeshStandardMaterial({ color: base, emissive: hex, emissiveIntensity: ei, roughness: 0.4, metalness: 0, flatShading: true });
}
export function addMat(hex, o = 1) {
  return new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: true });
}

// ---------------------------------------------------------------- texturas em canvas
function canvasTex(w, h, draw, { repeat = false, srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
const TC = new Map();
const tex = (k, f) => { let t = TC.get(k); if (!t) { t = f(); TC.set(k, t); } return t; };

export const TEX = {
  solar: () => tex('solar', () => canvasTex(256, 128, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, w, h);
    grd.addColorStop(0, '#1b3f9e'); grd.addColorStop(0.5, '#122a72'); grd.addColorStop(1, '#0b1d55');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    const cx = 8, cy = 4;
    for (let i = 0; i < cx; i++) for (let j = 0; j < cy; j++) {
      const x = i * w / cx, y = j * h / cy;
      g.fillStyle = `rgba(90,140,255,${0.08 + ((i * 7 + j * 3) % 5) * 0.025})`;
      g.fillRect(x + 3, y + 3, w / cx - 6, h / cy - 6);
      g.strokeStyle = 'rgba(180,200,255,0.25)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x + w / cx / 2, y + 3); g.lineTo(x + w / cx / 2, y + h / cy - 3); g.stroke();
    }
    g.strokeStyle = '#c9d3e6'; g.lineWidth = 3;
    for (let i = 0; i <= cx; i++) { g.beginPath(); g.moveTo(i * w / cx, 0); g.lineTo(i * w / cx, h); g.stroke(); }
    for (let j = 0; j <= cy; j++) { g.beginPath(); g.moveTo(0, j * h / cy); g.lineTo(w, j * h / cy); g.stroke(); }
  })),
  belt: () => tex('belt', () => canvasTex(64, 64, (g, w, h) => {
    g.fillStyle = '#26282e'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#2f3239';
    for (let i = 0; i < 8; i++) g.fillRect(i * 8, 0, 3, h);
    g.strokeStyle = '#f0b43c'; g.lineWidth = 7; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(18, 14); g.lineTo(40, 32); g.lineTo(18, 50); g.stroke();
  }, { repeat: true })),
  runes: () => tex('runes', () => canvasTex(128, 256, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    const r = rng(77);
    g.strokeStyle = '#fff'; g.lineWidth = 4; g.lineCap = 'round';
    g.shadowColor = '#fff'; g.shadowBlur = 6;
    for (let row = 0; row < 9; row++) for (let col = 0; col < 3; col++) {
      if (r() < 0.25) continue;
      const x = 18 + col * 36, y = 22 + row * 26;
      g.beginPath();
      const n = 2 + Math.floor(r() * 3);
      g.moveTo(x + r() * 20 - 10, y + r() * 16 - 8);
      for (let k = 0; k < n; k++) g.lineTo(x + r() * 22 - 11, y + r() * 18 - 9);
      if (r() < 0.4) { g.moveTo(x + 6, y - 2); g.arc(x, y, 6, 0, TAU); }
      g.stroke();
    }
    g.lineWidth = 3; g.strokeRect(6, 6, w - 12, h - 12);
  })),
  hazard: () => tex('hazard', () => canvasTex(128, 16, (g, w, h) => {
    g.fillStyle = '#ffb21e'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1d1d22';
    for (let i = -2; i < 12; i++) { g.beginPath(); g.moveTo(i * 16, h); g.lineTo(i * 16 + 8, h); g.lineTo(i * 16 + 16, 0); g.lineTo(i * 16 + 8, 0); g.fill(); }
  }, { repeat: true })),
  crate: () => tex('crate', () => canvasTex(64, 64, (g, w, h) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 5; g.strokeRect(3, 3, w - 6, h - 6);
    g.lineWidth = 3; g.beginPath(); g.moveTo(6, 6); g.lineTo(w - 6, h - 6); g.moveTo(w - 6, 6); g.lineTo(6, h - 6); g.stroke();
  })),
  screen: () => tex('screen', () => canvasTex(128, 64, (g, w, h) => {
    g.fillStyle = '#021410'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#3dffb0'; g.lineWidth = 2;
    g.beginPath(); for (let x = 0; x < w; x += 4) g.lineTo(x, 34 + Math.sin(x / 9) * 12 * Math.cos(x / 31)); g.stroke();
    g.fillStyle = '#3dffb0';
    for (let i = 0; i < 6; i++) g.fillRect(8 + i * 19, 6, 12, 4 + (i * 5) % 9);
    g.fillRect(8, 54, 70, 3);
  })),
  panel: () => tex('panel', () => canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#e9e5da'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(60,60,70,0.35)'; g.lineWidth = 2;
    for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(0, i * 32); g.lineTo(w, i * 32); g.stroke(); }
    g.fillStyle = 'rgba(60,60,70,0.4)';
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { g.beginPath(); g.arc(6 + i * 32, 6 + j * 32, 2, 0, TAU); g.fill(); }
  }, { repeat: true })),
  glowDot: () => tex('glow', () => canvasTex(64, 64, (g, w, h) => {
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    grd.addColorStop(0.6, 'rgba(255,255,255,0.12)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
  }, { srgb: false })),
  ring: () => tex('ring', () => canvasTex(128, 128, (g, w, h) => {
    const grd = g.createRadialGradient(64, 64, 30, 64, 64, 64);
    grd.addColorStop(0, 'rgba(255,255,255,0)'); grd.addColorStop(0.7, 'rgba(255,255,255,0.9)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
  }, { srgb: false })),
  scorch: () => tex('scorch', () => canvasTex(128, 128, (g, w, h) => {
    const grd = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    grd.addColorStop(0, 'rgba(10,6,4,0.85)'); grd.addColorStop(0.6, 'rgba(20,10,6,0.45)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
  })),
  cell: () => tex('cell', () => canvasTex(64, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,1)'; g.lineWidth = 5; g.strokeRect(3, 3, w - 6, h - 6);
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(3, 3, w - 6, h - 6);
  }, { srgb: false })),
};

// Ponto brilhante (sprite aditivo) — halo de luzes
export function haloSprite(hex, size = 1, o = 1) {
  const m = new THREE.SpriteMaterial({ map: TEX.glowDot(), color: hex, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const s = new THREE.Sprite(m);
  s.scale.setScalar(size);
  return s;
}

// Materiais "de paleta": opacos, sem textura e sem emissivo. No bake viram cor por vértice e são todos
// desenhados com um de dois materiais compartilhados (fosco / metálico) → poucos draw calls.
export const PAL = {
  matte: new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.62, metalness: 0.12 }),
  metal: new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.42, metalness: 0.6 }),
};
export function pal(mt) { mt.userData.pal = mt.metalness >= 0.4 ? 'metal' : 'matte'; return mt; }

// Mescla as peças estáticas (filhas diretas; entra recursivamente em grupos) → poucos draw calls.
// Ignora malhas com userData.dyn, transparentes/aditivas e com vários materiais.
export function bake(inner, geos = []) {
  const groups = new Map();
  for (const c of [...inner.children]) {
    if (c.isGroup) { bake(c, geos); continue; }
    if (!c.isMesh || c.userData.dyn || Array.isArray(c.material)) continue;
    const mt = c.material;
    if (mt.transparent || mt.blending !== THREE.NormalBlending || mt.side !== THREE.FrontSide) continue;
    const key = mt.userData.pal ? 'pal:' + mt.userData.pal : mt;
    let arr = groups.get(key); if (!arr) groups.set(key, arr = []);
    arr.push(c);
  }
  for (const [key, arr] of groups) {
    const isPal = typeof key === 'string';
    if (arr.length < 2 && !isPal) continue;
    const mt = isPal ? PAL[key.slice(4)] : key;
    const needUv = !isPal && !!(mt.map || mt.emissiveMap);
    const list = [];
    let ok = true;
    for (const c of arr) {
      c.updateMatrix();
      const g = c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone();
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && !(needUv && k === 'uv')) g.deleteAttribute(k);
      if (needUv && !g.attributes.uv) ok = false;
      if (isPal) {
        const n = g.attributes.position.count, col = new Float32Array(n * 3), cc = c.material.color;
        for (let i = 0; i < n; i++) { col[i * 3] = cc.r; col[i * 3 + 1] = cc.g; col[i * 3 + 2] = cc.b; }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      }
      g.applyMatrix4(c.matrix);
      list.push(g);
    }
    if (!ok) continue;
    const merged = merge(list);
    for (const g of list) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mt);
    mesh.castShadow = arr.some(c => c.castShadow); mesh.receiveShadow = true;
    for (const c of arr) inner.remove(c);
    inner.add(mesh);
    geos.push(merged);
  }
}
