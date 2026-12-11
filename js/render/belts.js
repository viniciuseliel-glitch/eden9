// Esteiras (InstancedMesh: estrutura + lona com textura rolando na direção do rot) e itens sobre elas
// (InstancedMesh por forma, cor de ITEMS). Posição dos itens extrapolada entre ticks da simulação.
import * as THREE from 'three';
import { ITEMS, BELT_SPEED, BELT_GAP, SIM_DT } from '../data.js';
import * as sim from '../sim/index.js';
import { TEX, prep, merge, xf } from './common.js';

const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const TOP = 0.13;

export function createBelts(world, scene) {
  const group = new THREE.Group();
  scene.add(group);
  const frameGeo = merge([
    prep(xf(new THREE.BoxGeometry(1, 0.34, 0.8), { y: -0.07 }), ['#2a2d33', '#4a5059', -0.24, 0.1]),
    prep(xf(new THREE.BoxGeometry(1, 0.07, 0.08), { y: 0.15, z: 0.43 }), '#e0a53a'),
    prep(xf(new THREE.BoxGeometry(1, 0.07, 0.08), { y: 0.15, z: -0.43 }), '#e0a53a'),
    prep(xf(new THREE.CylinderGeometry(0.06, 0.06, 0.82, 6), { rx: Math.PI / 2, x: 0.45, y: 0.07 }), '#6a7078'),
  ]);
  const frameMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.5, metalness: 0.5 });
  const beltTex = TEX.belt();
  const surfMat = new THREE.MeshStandardMaterial({ map: beltTex, roughness: 0.85, metalness: 0.0 });
  const surfGeo = new THREE.PlaneGeometry(1, 0.78); surfGeo.rotateX(-Math.PI / 2); surfGeo.translate(0, TOP, 0);

  let cap = 0, frame = null, surf = null, sig = -1;
  const belts = [];
  function ensure(n) {
    if (n <= cap) return;
    cap = Math.max(64, cap * 2, n);
    if (frame) { group.remove(frame, surf); frame.dispose(); surf.dispose(); }
    frame = new THREE.InstancedMesh(frameGeo, frameMat, cap);
    surf = new THREE.InstancedMesh(surfGeo, surfMat, cap);
    frame.castShadow = true; frame.receiveShadow = true; surf.receiveShadow = true;
    frame.frustumCulled = false; surf.frustumCulled = false;
    group.add(frame, surf);
    sig = -1;
  }
  ensure(64);

  // itens: pedaços (brutos/comida/sementes) e caixinhas (refinados/peças)
  const chunkGeo = new THREE.IcosahedronGeometry(0.11, 0);
  const boxGeo = new THREE.BoxGeometry(0.2, 0.13, 0.2);
  const itemMat = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.25, flatShading: true });
  const shapes = {};
  function itemMesh(kind, n) {
    let s = shapes[kind];
    if (s && s.cap >= n) return s;
    const c = Math.max(128, (s?.cap || 0) * 2, n);
    if (s) { group.remove(s.im); s.im.dispose(); }
    const im = new THREE.InstancedMesh(kind === 'box' ? boxGeo : chunkGeo, itemMat, c);
    im.castShadow = true; im.frustumCulled = false;
    im.setColorAt(0, new THREE.Color());
    group.add(im);
    s = shapes[kind] = { im, cap: c };
    return s;
  }
  itemMesh('box', 128); itemMesh('chunk', 128);
  const itemCol = {};
  for (const k in ITEMS) itemCol[k] = new THREE.Color(ITEMS[k].cor);
  const isChunk = (id) => { const c = ITEMS[id]?.cat; return c === 'bruto' || c === 'comida' || c === 'semente'; };


  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p3 = new THREE.Vector3(), s3 = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  const baseY = new Map();
  let lastTime = -1, changeAt = 0;
  const disp = [];

  function update(state, dt) {
    // lista e assinatura
    belts.length = 0;
    let h = 0;
    for (const id in state.b) {
      const b = state.b[id];
      if (b.type !== 'esteira') continue;
      belts.push(b);
      h = (h * 31 + b.id * 7 + b.rot + b.x * 131 + b.y * 977) | 0;
    }
    h = (h + belts.length * 1000003) | 0;
    ensure(belts.length);
    if (h !== sig) {
      sig = h;
      belts.forEach((b, i) => {
        let y = baseY.get(b.id);
        if (y === undefined) { y = world.areaHeight(b.x, b.y, 1, 1).avg; baseY.set(b.id, y); }
        q.setFromAxisAngle(up, -b.rot * Math.PI / 2);
        p3.set(b.x + 0.5, y, b.y + 0.5);
        m4.compose(p3, q, s3);
        frame.setMatrixAt(i, m4); surf.setMatrixAt(i, m4);
      });
      frame.count = surf.count = belts.length;
      frame.instanceMatrix.needsUpdate = true; surf.instanceMatrix.needsUpdate = true;
    }
    const speed = BELT_SPEED * (sim.hasTech(state, 'esteira2') ? 1.6 : 1);
    beltTex.offset.x -= speed * dt;
    // extrapolação entre ticks
    const now = performance.now();
    if (state.time !== lastTime) { lastTime = state.time; changeAt = now; }
    const a = Math.min(1, (now - changeAt) / (SIM_DT * 1000));
    const adv = speed * SIM_DT * a;
    let nb = 0, nc = 0;
    let total = 0;
    for (const b of belts) total += b.items?.length || 0;
    const B = itemMesh('box', total), Ck = itemMesh('chunk', total);
    for (const b of belts) {
      const it = b.items;
      if (!it || !it.length) continue;
      const y = (baseY.get(b.id) ?? 0) + TOP;
      const [dx, dz] = DIRS[b.rot & 3];
      for (let i = 0; i < it.length; i++) {
        const p = it[i].p;
        let d;
        if (i === 0) d = p >= 1 ? 1 : Math.min(1, p + adv);
        else d = Math.min(p + adv, Math.max(p, disp[i - 1] - BELT_GAP));
        disp[i] = d;
        const id = it[i].i;
        const ch = isChunk(id);
        const x = b.x + 0.5 + dx * (d - 0.5), z = b.y + 0.5 + dz * (d - 0.5);
        const spin = (b.id * 1.7 + i * 2.3) % 6.28;
        q.setFromAxisAngle(up, spin);
        p3.set(x, y + (ch ? 0.09 : 0.065), z);
        m4.compose(p3, q, s3);
        const tgt = ch ? Ck.im : B.im, j = ch ? nc++ : nb++;
        tgt.setMatrixAt(j, m4);
        tgt.setColorAt(j, itemCol[id] || itemCol.ferro);
      }
    }
    for (const [s, n] of [[B, nb], [Ck, nc]]) {
      s.im.count = n;
      s.im.instanceMatrix.needsUpdate = true;
      if (s.im.instanceColor) s.im.instanceColor.needsUpdate = true;
    }
    // limpa alturas de esteiras removidas de vez em quando
    if (baseY.size > belts.length + 64) { const ids = new Set(belts.map(b => b.id)); for (const k of baseY.keys()) if (!ids.has(k)) baseY.delete(k); }
  }

  return { group, update };
}
