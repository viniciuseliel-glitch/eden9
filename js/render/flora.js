// Flora alienígena instanciada: 5 tipos (world.js FLORA), em blocos de 40×40 células (culling por bloco),
// balanço ao vento no vertex shader, partes bioluminescentes que acendem à noite e "respiram".
import * as THREE from 'three';
import { FLORA } from '../world.js';
import { U, TAU, clamp, rng, prep, merge, xf, addSway, color } from './common.js';

const C = (h) => new THREE.Color(h);

// Folha low-poly com vinco central (4 triângulos). Base em (0,0,0), aponta para +y e depois inclina para +x.
export function leafGeo(len, wid, tilt, yaw, y0 = 0, c0 = '#333', c1 = '#888', curl = 0.25) {
  const p = [];
  const crease = wid * 0.35;
  const v = {
    b: [0, 0, 0], l: [-wid, len * 0.42, 0], r: [wid, len * 0.42, 0], t: [0, len, curl * len * 0.0], m: [0, len * 0.45, crease],
  };
  // curvatura: a ponta cai para fora
  const tris = [[v.b, v.m, v.l], [v.b, v.r, v.m], [v.l, v.m, v.t], [v.m, v.r, v.t]];
  for (const tr of tris) for (const q of tr) p.push(...q);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  // inclina para fora (em torno de z), dobra a ponta
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i), k = y / len;
    pos.setZ(i, pos.getZ(i) - k * k * curl * len);
  }
  g.rotateX(-Math.PI / 2 + tilt); // deita para +z e levanta pelo tilt
  g.rotateY(yaw);
  g.translate(0, y0, 0);
  g.computeVertexNormals();
  const ca = C(c0), cb = C(c1), tc = new THREE.Color();
  return prep(g, (x, y, z, out) => { const d = Math.hypot(x, z) / len; out.copy(ca).lerp(cb, clamp(d * 1.1, 0, 1)); });
}

export function tubeGeo(points, r0, r1, seg = 6, rad = 4, paint) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  const g = new THREE.TubeGeometry(curve, seg, 1, rad, false);
  // afina ao longo do tubo
  const pos = g.attributes.position;
  const ctr = new THREE.Vector3(), tmp = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, r = r0 + (r1 - r0) * t;
    curve.getPointAt(t, ctr);
    for (let j = 0; j <= rad; j++) {
      const k = i * (rad + 1) + j;
      tmp.fromBufferAttribute(pos, k).sub(ctr).multiplyScalar(r).add(ctr);
      pos.setXYZ(k, tmp.x, tmp.y, tmp.z);
    }
  }
  g.computeVertexNormals();
  return prep(g, paint);
}

// ---------------------------------------------------------------- modelos dos 5 tipos
function buildType(t) {
  const R = rng(1000 + t * 77);
  const body = [], glow = [];
  if (t === 0) { // lanterna-do-brejo
    for (let k = 0; k < 2; k++) {
      const a = k / 2 * TAU + R() * 0.8, h = 0.7 + R() * 0.5 + k * 0.15, bend = 0.25 + R() * 0.15;
      const ca = Math.cos(a), sa = Math.sin(a);
      const pts = [[0, 0, 0], [ca * 0.04, h * 0.45, sa * 0.04], [ca * bend * 0.7, h * 0.92, sa * bend * 0.7], [ca * bend, h * 0.95, sa * bend]];
      body.push(tubeGeo(pts, 0.045, 0.02, 4, 4, ['#163f3f', '#3b8d80', 0, h]));
      const bx = ca * bend * 1.05, bz = sa * bend * 1.05, byy = h * 0.95 - 0.16;
      glow.push(prep(xf(new THREE.IcosahedronGeometry(0.115, 0), { x: bx, y: byy, z: bz, sy: 1.35 }), '#ffffff'));
      body.push(prep(xf(new THREE.ConeGeometry(0.09, 0.1, 5), { x: bx, y: byy + 0.17, z: bz }), '#2e6f68'));
    }
    for (let k = 0; k < 3; k++) body.push(leafGeo(0.38 + R() * 0.15, 0.09, 1.0, k / 3 * TAU + R(), 0, '#123c34', '#3fa88f', 0.3));
  } else if (t === 1) { // coral-terrestre
    const paint = ['#4a1840', '#e0559f', 0, 1.1];
    body.push(tubeGeo([[0, 0, 0], [0.02, 0.3, 0], [-0.02, 0.55, 0.02]], 0.09, 0.05, 3, 5, paint));
    const tips = [];
    for (let k = 0; k < 4; k++) {
      const a = k / 4 * TAU + R() * 0.5, h0 = 0.25 + R() * 0.3, l = 0.35 + R() * 0.35;
      const ca = Math.cos(a), sa = Math.sin(a);
      const p0 = [0, h0, 0], p1 = [ca * l * 0.4, h0 + l * 0.6, sa * l * 0.4], p2 = [ca * l * 0.55, h0 + l * 1.05, sa * l * 0.55];
      body.push(tubeGeo([p0, p1, p2], 0.05, 0.025, 3, 4, paint));
      tips.push(p2);
      if (R() < 0.45) {
        const q2 = [p1[0] - sa * 0.2, p1[1] + 0.25, p1[2] + ca * 0.2];
        body.push(tubeGeo([p1, q2], 0.03, 0.018, 2, 4, paint));
        tips.push(q2);
      }
    }
    for (const p of tips) glow.push(prep(xf(new THREE.IcosahedronGeometry(0.055, 0), { x: p[0], y: p[1] + 0.02, z: p[2] }), '#ffffff'));
  } else if (t === 2) { // espinho de cristal
    body.push(prep(xf(new THREE.IcosahedronGeometry(0.22, 0), { y: 0.02, sy: 0.5 }), '#3a3344'));
    const cg = new THREE.LatheGeometry([new THREE.Vector2(0.5, 0.0), new THREE.Vector2(0.5, 0.7), new THREE.Vector2(0, 1)], 5);
    for (let k = 0; k < 4; k++) {
      const a = k / 4 * TAU + R(), tilt = k === 0 ? 0.05 : 0.35 + R() * 0.35;
      const h = k === 0 ? 1.25 : 0.45 + R() * 0.5, w = k === 0 ? 0.22 : 0.12 + R() * 0.07;
      const g = xf(cg, { sx: w, sy: h, sz: w });
      g.rotateZ(tilt); g.rotateY(a);
      g.translate(Math.cos(a) * 0.06, 0, -Math.sin(a) * 0.06);
      glow.push(prep(g, '#ffffff'));
    }
  } else if (t === 3) { // samambaia-ferrugem
    const n = 7;
    for (let k = 0; k < n; k++) {
      const a = k / n * TAU + R() * 0.4, len = 0.65 + R() * 0.35;
      const g = new THREE.PlaneGeometry(0.26, 1, 1, 5);
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const tt = pos.getY(i) + 0.5;
        const xw = pos.getX(i) * (1 - tt * 0.85) * (1 + 0.35 * Math.sin(tt * 18));
        pos.setXYZ(i, xw, tt * len * 0.85, tt * tt * len * 0.55);
      }
      g.rotateX(-0.25 - R() * 0.25);
      g.rotateY(a);
      g.computeVertexNormals();
      body.push(prep(g, (x, y, z, out) => out.set('#5a1e12').lerp(C('#ef7d3c'), clamp(y / 0.8, 0, 1))));
    }
  } else { // cogumelo-âmbar
    for (let k = 0; k < 3; k++) {
      const a = k / 3 * TAU + R(), d = k === 0 ? 0 : 0.18 + R() * 0.12;
      const h = k === 0 ? 0.7 : 0.25 + R() * 0.35, r = k === 0 ? 0.3 : 0.12 + R() * 0.1;
      const x = Math.cos(a) * d, z = Math.sin(a) * d, lean = (k === 0 ? 0 : 0.25);
      body.push(tubeGeo([[x, 0, z], [x + Math.cos(a) * lean * 0.3, h * 0.5, z + Math.sin(a) * lean * 0.3], [x + Math.cos(a) * lean * h, h, z + Math.sin(a) * lean * h]], r * 0.25, r * 0.18, 3, 4, ['#b9a58e', '#efe2cc', 0, h]));
      const cx = x + Math.cos(a) * lean * h, cz = z + Math.sin(a) * lean * h;
      const cap = new THREE.SphereGeometry(r, 7, 2, 0, TAU, 0, Math.PI / 2);
      body.push(prep(xf(cap, { x: cx, y: h - 0.02, z: cz, sy: 0.55 }), ['#7a3414', '#d8742c', h, h + r * 0.55]));
      const gill = new THREE.ConeGeometry(r * 0.96, r * 0.22, 7, 1, true);
      glow.push(prep(xf(gill, { x: cx, y: h - 0.02 - r * 0.11, z: cz, rx: Math.PI }), '#ffffff'));
      for (let s = 0; s < 2; s++) {
        const sa = R() * TAU, sr = r * (0.3 + R() * 0.5);
        const sy = h - 0.02 + Math.sqrt(Math.max(0, r * r - sr * sr)) * 0.55;
        glow.push(prep(xf(new THREE.OctahedronGeometry(r * 0.14, 0), { x: cx + Math.cos(sa) * sr, y: sy, z: cz + Math.sin(sa) * sr, sy: 0.5 }), '#ffffff'));
      }
    }
  }
  const b = merge(body);
  if (!glow.length) { b.addGroup(0, b.attributes.position.count, 0); return { geo: b, glow: false }; }
  const g = merge(glow);
  const out = merge([b, g], true);
  return { geo: out, glow: true };
}

const GLOW_BASE = ['#bffff8', '#ffc0ec', '#e2d2ff', null, '#ffe2b0'];
const SWAY = [0.22, 0.12, 0.03, 0.3, 0.08];
const GLOW_K = [2.6, 2.4, 1.4, 0, 2.2];

export function createFlora(world, scene, fx) {
  const N = world.N, CH = 54, NC = Math.ceil(N / CH);
  const types = FLORA.map((f, t) => {
    const { geo, glow } = buildType(t);
    const bodyMat = addSway(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.75, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.5 }), SWAY[t], 0);
    let glowMat = null;
    if (glow) {
      glowMat = addSway(new THREE.MeshStandardMaterial({
        color: GLOW_BASE[t], emissive: f.g, emissiveIntensity: 0.2, flatShading: true,
        roughness: t === 2 ? 0.1 : 0.45, metalness: 0, transparent: t === 2, opacity: t === 2 ? 0.85 : 1,
      }), SWAY[t], 1);
    }
    return { f, geo, glow, bodyMat, glowMat, col: f.g ? C(f.g) : null };
  });

  // agrupar por tipo e bloco
  const lists = new Map();
  world.flora.forEach((fl, idx) => {
    const cx = Math.min(NC - 1, Math.floor(fl.x / CH)), cz = Math.min(NC - 1, Math.floor(fl.z / CH));
    const key = fl.t * 100 + cz * NC + cx;
    let a = lists.get(key); if (!a) lists.set(key, a = []);
    a.push(idx);
  });
  const group = new THREE.Group();
  scene.add(group);
  const cellRef = new Map(); // cell → {im, j, m}
  const meshes = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p3 = new THREE.Vector3(), s3 = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const tint = new THREE.Color();
  for (const [key, arr] of lists) {
    const t = Math.floor(key / 100), T = types[t];
    const im = new THREE.InstancedMesh(T.geo, T.glow ? [T.bodyMat, T.glowMat] : [T.bodyMat], arr.length);
    const R = rng(key + 9);
    arr.forEach((idx, j) => {
      const fl = world.flora[idx];
      q.setFromAxisAngle(up, fl.r);
      const sc = fl.s * (t === 2 ? 0.9 : t === 4 ? 0.95 : 1);
      p3.set(fl.x, world.heightAt(fl.x, fl.z) - 0.03, fl.z); s3.set(sc, sc * (0.9 + R() * 0.25), sc);
      const m = new THREE.Matrix4().compose(p3, q, s3);
      im.setMatrixAt(j, m);
      tint.setHSL(0, 0, 1).offsetHSL((R() - 0.5) * 0.04, 0, (R() - 0.5) * 0.12);
      im.setColorAt(j, tint);
      cellRef.set(fl.cell, { im, j, m, idx });
    });
    im.castShadow = true; im.receiveShadow = true;
    im.computeBoundingSphere();
    im.boundingSphere.radius += 2;
    group.add(im);
    meshes.push(im);
  }

  // ---- cortadas (state.floraCut)
  const hidden = new Set();
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  let cutT = 0;
  function syncCut(state) {
    const cut = state.floraCut || {};
    const dirty = new Set();
    for (const k in cut) {
      const c = +k;
      if (hidden.has(c)) continue;
      const r = cellRef.get(c); if (!r) continue;
      hidden.add(c); r.im.setMatrixAt(r.j, zero); dirty.add(r.im);
    }
    for (const c of hidden) {
      if (c in cut) continue;
      hidden.delete(c);
      const r = cellRef.get(c);
      if (r) { r.im.setMatrixAt(r.j, r.m); dirty.add(r.im); if (fx) fx.burst('cresce', world.flora[r.idx].x, world.heightAt(world.flora[r.idx].x, world.flora[r.idx].z), world.flora[r.idx].z); }
    }
    for (const im of dirty) im.instanceMatrix.needsUpdate = true;
  }

  // ---- luzes das plantas mais próximas
  let nearGlow = [], nearT = 0;
  function scanNear(target) {
    nearGlow.length = 0;
    const R = 15, x0 = Math.floor(target.x), z0 = Math.floor(target.z);
    for (let y = Math.max(0, z0 - R); y < Math.min(N, z0 + R); y++) for (let x = Math.max(0, x0 - R); x < Math.min(N, x0 + R); x++) {
      const i = y * N + x, fi = world.floraAt[i];
      if (fi < 0 || hidden.has(i)) continue;
      const fl = world.flora[fi];
      if (!types[fl.t].col) continue;
      const d = (fl.x - target.x) ** 2 + (fl.z - target.z) ** 2;
      nearGlow.push([d, fi]);
    }
    nearGlow.sort((a, b) => a[0] - b[0]);
    nearGlow.length = Math.min(nearGlow.length, 14);
  }

  let first = true;
  function update(state, env, lights, target, dt) {
    const g = env.glow;
    cutT -= dt;
    if (cutT <= 0 || first) { cutT = 0.2; syncCut(state); first = false; }
    for (let t = 0; t < types.length; t++) {
      const T = types[t];
      if (T.glowMat) T.glowMat.emissiveIntensity = 0.12 + g * GLOW_K[t];
    }
    if (g > 0.08) {
      nearT -= dt;
      if (nearT <= 0) { nearT = 0.3; scanNear(target); }
      for (let k = 0; k < nearGlow.length; k++) {
        const fi = nearGlow[k][1], fl = world.flora[fi], T = types[fl.t];
        const y = world.heightAt(fl.x, fl.z) + 0.8 * fl.s;
        lights.add('fl' + fi, fl.x, y + 0.5, fl.z, T.col, (fl.t === 2 ? 1.0 : 1.8) * g * fl.s, 4.5, 0.55);
        // esporos flutuando (vaga-lumes)
        if (fx && k < 8 && Math.random() < dt * 0.5 * g) fx.spore(fl.x, y, fl.z, T.f.g);
      }
    }
  }

  return { group, update, meshes };
}
