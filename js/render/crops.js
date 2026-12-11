// Plantas dos canteiros hidropônicos: geometria por (cultura, estágio) compartilhada entre canteiros.
// Grupo 0 = corpo (cores por vértice), grupo 1 = partes brilhantes/translúcidas.
// batata-rubra: folhas vermelhas + tubérculos; alga-luz: fios ciano brilhantes; fruta-vidro: arbusto com frutas de vidro.
import * as THREE from 'three';
import { TAU, rng, prep, merge, xf, addSway, clamp } from './common.js';
import { leafGeo, tubeGeo } from './flora.js';

export const STAGES = [0, 0.18, 0.45, 0.8]; // início de cada estágio em crop.g
export function stageOf(g) { let s = 0; for (let i = 0; i < STAGES.length; i++) if (g >= STAGES[i]) s = i; return s; }
// escala dentro do estágio (cresce suave até o próximo)
export function stageScale(g) {
  const s = stageOf(g), a = STAGES[s], b = s < 3 ? STAGES[s + 1] : 1;
  return 0.72 + 0.28 * clamp((g - a) / Math.max(0.01, b - a), 0, 1);
}

// posições na bandeja (área útil ~1.5×1.5 centrada)
const SPOTS = {
  batata: [[-0.5, -0.5], [0, -0.5], [0.5, -0.5], [-0.5, 0], [0, 0], [0.5, 0], [-0.5, 0.5], [0, 0.5], [0.5, 0.5]],
  alga: (() => { const a = []; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) a.push([-0.54 + i * 0.36, -0.54 + j * 0.36]); return a; })(),
  fruta: [[-0.38, -0.38], [0.38, -0.38], [-0.38, 0.38], [0.38, 0.38]],
};

function batata(stage, R, x, z, body, glow) {
  const nLeaf = [2, 4, 7, 8][stage], len = [0.14, 0.26, 0.36, 0.38][stage];
  const yaw0 = R() * TAU;
  if (stage >= 1) body.push(tubeGeo([[x, 0, z], [x, len * 0.4, z]], 0.025, 0.018, 1, 4, '#5a1c16'));
  for (let k = 0; k < nLeaf; k++) {
    const a = yaw0 + k / nLeaf * TAU + R() * 0.3;
    const l = len * (0.75 + R() * 0.4);
    const tilt = stage === 0 ? 1.1 : 0.55 + R() * 0.45;
    const g = leafGeo(l, l * 0.38, tilt, a, stage >= 1 ? len * 0.25 * R() : 0, '#4a0f14', k % 3 === 0 ? '#ff4a3a' : '#d02a3a', 0.35);
    g.translate(x, 0, z);
    body.push(g);
  }
  if (stage >= 2) { // flores pálidas
    for (let k = 0; k < (stage === 3 ? 3 : 2); k++) {
      const a = R() * TAU, r = 0.06 + R() * 0.05;
      glow.push(prep(xf(new THREE.OctahedronGeometry(0.035, 0), { x: x + Math.cos(a) * r, y: len * 0.75 + R() * 0.08, z: z + Math.sin(a) * r }), '#ffd2c8'));
    }
  }
  if (stage === 3) { // tubérculos aparecendo
    for (let k = 0; k < 3; k++) {
      const a = R() * TAU, r = 0.09 + R() * 0.06, s = 0.055 + R() * 0.03;
      body.push(prep(xf(new THREE.IcosahedronGeometry(s, 0), { x: x + Math.cos(a) * r, y: 0.01, z: z + Math.sin(a) * r, sx: 1.3, sy: 0.85, ry: R() * 3 }), (px, py, pz, out) => out.set(py > 0.02 ? '#e0603f' : '#8a2a1e')));
    }
  }
}

function alga(stage, R, x, z, body, glow) {
  const n = [2, 3, 4, 5][stage], h = [0.12, 0.3, 0.5, 0.66][stage];
  body.push(prep(xf(new THREE.IcosahedronGeometry(0.05 + stage * 0.012, 0), { x, y: 0, z, sy: 0.5 }), '#0e4a3c'));
  for (let k = 0; k < n; k++) {
    const a = R() * TAU, hh = h * (0.6 + R() * 0.5), w = 0.08 + R() * 0.06;
    const pts = [];
    for (let s = 0; s <= 4; s++) {
      const t = s / 4;
      pts.push([x + Math.cos(a) * w * Math.sin(t * 3.0 + k) * t, t * hh, z + Math.sin(a) * w * Math.cos(t * 2.4 + k) * t]);
    }
    glow.push(tubeGeo(pts, 0.016, 0.006, 6, 3, '#ffffff'));
    if (stage >= 2 && R() < 0.6) { const p = pts[4]; glow.push(prep(xf(new THREE.IcosahedronGeometry(0.022 + stage * 0.006, 0), { x: p[0], y: p[1], z: p[2] }), '#ffffff')); }
  }
}

function fruta(stage, R, x, z, body, glow) {
  const h = [0.14, 0.36, 0.6, 0.66][stage];
  // tronco/galhos
  body.push(tubeGeo([[x, 0, z], [x + 0.02, h * 0.5, z], [x - 0.01, h * 0.8, z + 0.01]], 0.03 + stage * 0.008, 0.014, 3, 4, ['#2a3a3a', '#4a6a62', 0, h]));
  const tips = [];
  const nb = [0, 3, 5, 5][stage];
  for (let k = 0; k < nb; k++) {
    const a = k / nb * TAU + R() * 0.5, y0 = h * (0.35 + R() * 0.35), l = h * (0.35 + R() * 0.25);
    const p1 = [x + Math.cos(a) * l * 0.6, y0 + l * 0.6, z + Math.sin(a) * l * 0.6];
    body.push(tubeGeo([[x, y0, z], p1], 0.014, 0.008, 1, 3, '#3e5a54'));
    tips.push([p1, a]);
  }
  const nl = [2, 7, 14, 14][stage];
  for (let k = 0; k < nl; k++) {
    const tp = tips.length ? tips[k % tips.length] : [[x, h * 0.8, z], R() * TAU];
    const a = tp[1] + (R() - 0.5) * 2.2, l = 0.09 + stage * 0.03 + R() * 0.04;
    const g = leafGeo(l, l * 0.45, 0.5 + R() * 0.6, a, 0, '#0f3d3a', '#3fbfa8', 0.3);
    g.translate(tp[0][0], tp[0][1], tp[0][2]);
    body.push(g);
  }
  if (stage === 2) for (let k = 0; k < 4; k++) { const tp = tips[k % tips.length]; glow.push(prep(xf(new THREE.OctahedronGeometry(0.03, 0), { x: tp[0][0], y: tp[0][1] + 0.04, z: tp[0][2] }), '#e8fbff')); }
  if (stage === 3) {
    for (let k = 0; k < 7; k++) {
      const tp = tips[k % tips.length], d = 0.04 + R() * 0.05, a = R() * TAU;
      const s = 0.05 + R() * 0.025;
      glow.push(prep(xf(new THREE.IcosahedronGeometry(s, 1), { x: tp[0][0] + Math.cos(a) * d, y: tp[0][1] - 0.05 - R() * 0.06, z: tp[0][2] + Math.sin(a) * d, sy: 1.2 }), '#ffffff'));
    }
  }
}

const BUILD = { batata, alga, fruta };
const cache = new Map();
export function cropGeometry(crop, stage) {
  const key = crop + ':' + stage;
  let g = cache.get(key);
  if (g) return g;
  const R = rng(crop.length * 131 + stage * 17 + 3);
  const body = [], glow = [];
  for (const [x, z] of SPOTS[crop] || SPOTS.batata) (BUILD[crop] || batata)(stage, R, x + (R() - 0.5) * 0.05, z + (R() - 0.5) * 0.05, body, glow);
  const b = merge(body);
  if (glow.length) g = merge([b, merge(glow)], true);
  else { g = b; g.addGroup(0, g.attributes.position.count, 0); }
  g.computeBoundingSphere();
  cache.set(key, g);
  return g;
}

// Materiais por cultura (compartilhados): [corpo, brilho]
const mats = {};
export function cropMaterials(crop) {
  if (mats[crop]) return mats[crop];
  const body = addSway(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.6, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.6 }), crop === 'alga' ? 0.5 : 0.35, 0);
  let glow;
  if (crop === 'alga') glow = new THREE.MeshStandardMaterial({ color: 0x9effe6, emissive: 0x4dffc3, emissiveIntensity: 0.8, roughness: 0.3, flatShading: true });
  else if (crop === 'fruta') glow = new THREE.MeshStandardMaterial({ color: 0xc8fbff, emissive: 0x8ff5ff, emissiveIntensity: 0.4, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.78, flatShading: true, envMapIntensity: 2 });
  else glow = new THREE.MeshStandardMaterial({ color: 0xffe2d8, emissive: 0xff8a7a, emissiveIntensity: 0.2, roughness: 0.5, flatShading: true });
  addSway(glow, crop === 'alga' ? 0.5 : 0.35, crop === 'alga' ? 1 : 0.6);
  mats[crop] = [body, glow];
  return mats[crop];
}
export function updateCropMaterials(glowF) {
  if (mats.alga) mats.alga[1].emissiveIntensity = 0.7 + glowF * 2.6;
  if (mats.fruta) mats.fruta[1].emissiveIntensity = 0.25 + glowF * 2.2;
  if (mats.batata) mats.batata[1].emissiveIntensity = 0.1 + glowF * 0.9;
}
