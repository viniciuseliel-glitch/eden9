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

  // ---- quinas: esteira que recebe de um lado (e nada atrás) vira curva de 90°.
  // Local: saída em +x; sz=+1 recebe do lado +z, sz=-1 do lado -z. Centro do arco no canto (0.5, sz*0.5).
  const R1 = 0.11, R2 = 0.89, Q = Math.PI / 2, NSEG = 10;
  const arcPt = (sz, r, th) => [0.5 - r * Math.cos(th), sz * 0.5 - sz * r * Math.sin(th)];
  function annulus(sz, ra, rb, y0, depth) {
    // fatia de anel extrudada (de y0-depth até y0)
    const sh = new THREE.Shape();
    for (let i = 0; i <= NSEG; i++) { const [x, z] = arcPt(sz, rb, Q * i / NSEG); i ? sh.lineTo(x, z) : sh.moveTo(x, z); }
    for (let i = NSEG; i >= 0; i--) { const [x, z] = arcPt(sz, ra, Q * i / NSEG); sh.lineTo(x, z); }
    const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false, curveSegments: 1 });
    g.rotateX(Math.PI / 2); g.translate(0, y0, 0);
    return g;
  }
  function curveFrame(sz) {
    return merge([
      prep(annulus(sz, R1 - 0.07, R2 + 0.07, 0.1, 0.34), ['#2a2d33', '#4a5059', -0.24, 0.1]),
      prep(annulus(sz, 0.03, 0.11, 0.185, 0.07), '#e0a53a'),
      prep(annulus(sz, 0.89, 0.97, 0.185, 0.07), '#e0a53a'),
    ]);
  }
  function curveSurf(sz) {
    const pos = [], uv = [], idx = [];
    const L = 0.5 * Q; // comprimento no meio da lona
    for (let i = 0; i <= NSEG; i++) {
      const th = Q * i / NSEG;
      for (const [r, v] of [[R1, 0], [R2, 1]]) { const [x, z] = arcPt(sz, r, th); pos.push(x, TOP, z); uv.push(L * i / NSEG, v); }
    }
    for (let i = 0; i < NSEG; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    if (g.attributes.normal.getY(0) < 0) { // vira a face para cima
      for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
      g.setIndex(idx); g.computeVertexNormals();
    }
    return g;
  }
  const curvas = { 1: { frameGeo: curveFrame(1), surfGeo: curveSurf(1) }, '-1': { frameGeo: curveFrame(-1), surfGeo: curveSurf(-1) } };
  for (const k in curvas) { curvas[k].cap = 0; curvas[k].n = 0; }
  function ensureCurva(c, n) {
    if (n <= c.cap) return;
    c.cap = Math.max(32, c.cap * 2, n);
    if (c.frame) { group.remove(c.frame, c.surf); c.frame.dispose(); c.surf.dispose(); }
    c.frame = new THREE.InstancedMesh(c.frameGeo, frameMat, c.cap);
    c.surf = new THREE.InstancedMesh(c.surfGeo, surfMat, c.cap);
    c.frame.castShadow = true; c.frame.receiveShadow = true; c.surf.receiveShadow = true;
    c.frame.frustumCulled = false; c.surf.frustumCulled = false;
    c.frame.count = c.surf.count = 0;
    group.add(c.frame, c.surf);
  }
  const quina = new Map(); // id → sz (só esteiras curvas)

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
    h = (h + belts.length * 1000003 + Object.keys(state.b).length * 7919) | 0;
    ensure(belts.length);
    if (h !== sig) {
      sig = h;
      // quinas: nada alimentando por trás e exatamente um vizinho lateral apontando para esta esteira
      quina.clear();
      const alimenta = (x, y, dir) => { // a construção em (x,y) empurra itens na direção dir?
        const o = sim.buildingAt(state, world, x, y);
        return !!o && o.type === 'esteira' && o.rot === dir;
      };
      for (const b of belts) {
        const [dx, dy] = DIRS[b.rot];
        if (sim.buildingAt(state, world, b.x - dx, b.y - dy)) continue;
        const r1 = (b.rot + 1) & 3, r3 = (b.rot + 3) & 3;
        const [ax, ay] = DIRS[r1], [bx, by] = DIRS[r3];
        const deMais = alimenta(b.x + ax, b.y + ay, r3), deMenos = alimenta(b.x + bx, b.y + by, r1);
        if (deMais !== deMenos) quina.set(b.id, deMais ? 1 : -1);
      }
      let n = 0;
      const cn = { 1: 0, '-1': 0 };
      for (const k in curvas) ensureCurva(curvas[k], Math.max(1, belts.length));
      for (const b of belts) {
        let y = baseY.get(b.id);
        if (y === undefined) { y = world.areaHeight(b.x, b.y, 1, 1).avg; baseY.set(b.id, y); }
        q.setFromAxisAngle(up, -b.rot * Math.PI / 2);
        p3.set(b.x + 0.5, y, b.y + 0.5);
        m4.compose(p3, q, s3);
        const sz = quina.get(b.id);
        if (sz) { const c = curvas[sz], j = cn[sz]++; c.frame.setMatrixAt(j, m4); c.surf.setMatrixAt(j, m4); }
        else { frame.setMatrixAt(n, m4); surf.setMatrixAt(n, m4); n++; }
      }
      frame.count = surf.count = n;
      frame.instanceMatrix.needsUpdate = true; surf.instanceMatrix.needsUpdate = true;
      for (const k in curvas) {
        const c = curvas[k];
        c.frame.count = c.surf.count = cn[k];
        c.frame.instanceMatrix.needsUpdate = true; c.surf.instanceMatrix.needsUpdate = true;
      }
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
      const sz = quina.get(b.id);
      const [ex, ez] = DIRS[(b.rot + 1) & 3]; // eixo z local no mundo
      for (let i = 0; i < it.length; i++) {
        const p = it[i].p;
        let d;
        if (i === 0) d = p >= 1 ? 1 : Math.min(1, p + adv);
        else d = Math.min(p + adv, Math.max(p, disp[i - 1] - BELT_GAP));
        disp[i] = d;
        const id = it[i].i;
        const ch = isChunk(id);
        let x, z;
        if (sz) { // segue o arco: entra pelo lado e sai pela frente
          const [lx, lz] = arcPt(sz, 0.5, Q * d);
          x = b.x + 0.5 + dx * lx + ex * lz; z = b.y + 0.5 + dz * lx + ez * lz;
        } else { x = b.x + 0.5 + dx * (d - 0.5); z = b.y + 0.5 + dz * (d - 0.5); }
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
