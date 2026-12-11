// Ajudantes do ÉDEN-9: drones (bots) e o pet "Lumi". Modelos procedurais low-poly + animação por código.
//
//   const B = createBot('coletor' | 'entregador' | 'jardineiro', { quality });
//   scene.add(B.group);  // origem no chão; posicione B.group.position (x, chão, z) e chame:
//   B.update(dt, { voando, carregando: null | '#rrggbb', nivel: 1..5, bat: 0..100, trabalhando, t, dark });
//   B.dispose();
//   O drone se vira e se inclina sozinho na direção em que o grupo anda (mede a posição entre updates).
//
//   const P = createPet('lumi', { quality, luz: true });
//   P.update(dt, { moving, speed, rot, nivelLuz: 1..5, nivelFaro: 1..5, nivelCalor: 1..5, feliz, t, dark });
//   P.dispose();  P.luz (PointLight ciano, intensidade 0 de dia; null se luz:false — aí use o pool de luzes do jogo)
//   Quem gira o pet é o update (suaviza st.rot): não escreva em P.group.rotation.y.
//
// Desempenho: geometrias em cache no módulo, materiais por tipo compartilhados; por instância só os materiais que
// mudam sozinhos (LED de bateria, item carregado, feixe, sombra, aura). Nada é alocado no update.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// ------------------------------------------------------------------ geometria (peças pintadas e mescladas)
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const _c = new THREE.Color();
function pc(geo, hex, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  g.deleteAttribute('uv');
  _e.set(rx, ry, rz); _q.setFromEuler(_e); _s.set(sx, sy, sz); _p.set(x, y, z);
  g.applyMatrix4(_m.compose(_p, _q, _s));
  const n = g.attributes.position.count, c = new Float32Array(n * 3);
  _c.set(hex);
  for (let i = 0; i < n; i++) { c[i * 3] = _c.r; c[i * 3 + 1] = _c.g; c[i * 3 + 2] = _c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
function mg(list) { const g = mergeGeometries(list, false); for (const p of list) p.dispose(); g.computeBoundingSphere(); return g; }
const cyl = (rt, rb, h, s = 8) => new THREE.CylinderGeometry(rt, rb, h, s);
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const sph = (r, w = 8, h = 6) => new THREE.SphereGeometry(r, w, h);
const GC = new Map();
const geo = (k, f) => { let g = GC.get(k); if (!g) { g = f(); GC.set(k, g); } return g; };

let TEXC = null;
function texs() {
  if (TEXC) return TEXC;
  const mk = (stops) => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    for (const [o, col] of stops) grd.addColorStop(o, col);
    g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  };
  TEXC = {
    shadow: mk([[0, 'rgba(0,0,0,0.85)'], [0.45, 'rgba(0,0,0,0.5)'], [1, 'rgba(0,0,0,0)']]),
    soft: mk([[0, 'rgba(255,255,255,1)'], [0.35, 'rgba(255,255,255,0.55)'], [1, 'rgba(255,255,255,0)']]),
  };
  return TEXC;
}
function shadowMesh() {
  const m = new THREE.Mesh(geo('shplane', () => { const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); return g; }),
    new THREE.MeshBasicMaterial({ map: texs().shadow, transparent: true, depthWrite: false, opacity: 0.5, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.position.y = 0.015; m.renderOrder = 1;
  return m;
}

// partículas no espaço do mundo (buffer fixo)
function makeParticles(n, mat) {
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 4), vel = new Float32Array(n * 3);
  const life = new Float32Array(n), age = new Float32Array(n), base = new Float32Array(n);
  const g = new THREE.BufferGeometry();
  const aP = new THREE.BufferAttribute(pos, 3), aC = new THREE.BufferAttribute(col, 4);
  aP.setUsage(THREE.DynamicDrawUsage); aC.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', aP); g.setAttribute('color', aC);
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false; pts.matrixAutoUpdate = false; pts.matrixWorldAutoUpdate = false; pts.visible = false;
  let next = 0, alive = 0;
  return {
    pts,
    spawn(x, y, z, vx, vy, vz, lf, r, gg, b, a = 1) {
      const i = next; next = (next + 1) % n;
      if (life[i] <= 0) alive++;
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz;
      col[i * 4] = r; col[i * 4 + 1] = gg; col[i * 4 + 2] = b; col[i * 4 + 3] = a; base[i] = a; life[i] = lf; age[i] = 0;
      pts.visible = true;
    },
    update(dt, grav, floor) {
      if (!alive) return;
      for (let i = 0; i < n; i++) {
        if (life[i] <= 0) continue;
        age[i] += dt;
        if (age[i] >= life[i]) { life[i] = 0; col[i * 4 + 3] = 0; alive--; continue; }
        const j = i * 3;
        vel[j + 1] += grav * dt;
        pos[j] += vel[j] * dt; pos[j + 1] += vel[j + 1] * dt; pos[j + 2] += vel[j + 2] * dt;
        if (pos[j + 1] < floor) { pos[j + 1] = floor; vel[j + 1] *= -0.3; vel[j] *= 0.5; vel[j + 2] *= 0.5; }
        const u = age[i] / life[i];
        col[i * 4 + 3] = base[i] * (1 - u);
      }
      aP.needsUpdate = true; aC.needsUpdate = true;
      if (!alive) pts.visible = false;
    },
    dispose() { g.dispose(); },
  };
}

// ================================================================== DRONES
const BOT = {
  coletor: { cor: 0xf0a030, olho: 0xffd27a },
  entregador: { cor: 0x3c8cf0, olho: 0x9fe0ff },
  jardineiro: { cor: 0x4cc870, olho: 0xc8ffb0 },
};
const W = 0xeef0f2, DK = 0x2e333b, GR = 0x8a939e;
const ROTORS = [[0.25, 0.22], [-0.25, 0.22], [0.25, -0.22], [-0.25, -0.22], [0.36, 0], [-0.36, 0]]; // 4 básicos + 2 extras (nível 4+)

let BM = null;
function botMats() {
  if (BM) return BM;
  BM = {
    vc: new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.45, metalness: 0.15 }),
    trim: new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.4, metalness: 0.55 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xffc94a, flatShading: true, roughness: 0.22, metalness: 1, envMapIntensity: 1.6, emissive: 0x2a1800 }),
    blade: new THREE.MeshStandardMaterial({ color: 0x24272d, roughness: 0.5, flatShading: true }),
    disc: new THREE.MeshBasicMaterial({ color: 0xdfe6ee, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide }),
    navR: new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff3020, emissiveIntensity: 3 }),
    navG: new THREE.MeshStandardMaterial({ color: 0x002200, emissive: 0x30ff60, emissiveIntensity: 3 }),
    water: new THREE.PointsMaterial({ size: 0.07, map: texs().soft, vertexColors: true, transparent: true, depthWrite: false }),
    spark: new THREE.PointsMaterial({ size: 0.06, map: texs().soft, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    type: {},
  };
  for (const k in BOT) {
    BM.type[k] = {
      glow: new THREE.MeshStandardMaterial({ color: 0x111111, emissive: BOT[k].cor, emissiveIntensity: 1.6, flatShading: true }),
      eye: new THREE.MeshStandardMaterial({ color: 0x111111, emissive: BOT[k].olho, emissiveIntensity: 2.4 }),
    };
  }
  return BM;
}
function botGeos(tipo) {
  const cor = BOT[tipo].cor;
  return geo('bot:' + tipo, () => {
    const hull = [
      pc(new THREE.SphereGeometry(0.17, 10, 4, 0, TAU, 0, Math.PI / 2), cor, { sy: 0.62, sz: 1.12 }),          // casco de cima na cor do tipo
      pc(new THREE.SphereGeometry(0.17, 10, 4, 0, TAU, Math.PI / 2, Math.PI / 2), W, { sy: 0.5, sz: 1.12 }),  // barriga clara
      pc(cyl(0.172, 0.172, 0.03, 10), DK, { sz: 1.12 }),                                                       // faixa
      pc(box(0.17, 0.075, 0.05), 0x14171c, { y: 0.0, z: 0.175, rx: -0.15 }),                                   // painel do olho
      pc(cyl(0.05, 0.06, 0.03, 8), W, { y: 0.1 }),                                                             // tampa de cima
    ];
    if (tipo === 'entregador') {
      hull.push(pc(box(0.2, 0.11, 0.2), W, { y: -0.12 }), pc(box(0.21, 0.02, 0.21), DK, { y: -0.07 }));
    } else if (tipo === 'jardineiro') {
      hull.push(pc(cyl(0.065, 0.075, 0.12, 8), 0x5aa0d8, { x: -0.09, y: -0.1, z: -0.02 }), pc(cyl(0.07, 0.07, 0.02, 8), DK, { x: -0.09, y: -0.04, z: -0.02 }));
    } else {
      hull.push(pc(cyl(0.05, 0.06, 0.06, 8), DK, { y: -0.1 }));
    }
    const trim = [];
    for (let i = 0; i < 6; i++) {
      const [x, z] = ROTORS[i];
      const len = Math.hypot(x, z), a = Math.atan2(x, z);
      trim.push(pc(box(0.035, 0.025, len), GR, { x: x / 2, y: 0.02, z: z / 2, ry: a }));
      trim.push(pc(cyl(0.045, 0.04, 0.07, 8), GR, { x, y: 0.03, z }));
    }
    const base4 = trim.slice(0, 8), ext = trim.slice(8);
    const skid = [
      pc(box(0.025, 0.02, 0.32), GR, { x: 0.11, y: -0.155 }), pc(box(0.025, 0.02, 0.32), GR, { x: -0.11, y: -0.155 }),
      pc(box(0.02, 0.09, 0.02), GR, { x: 0.1, y: -0.11, z: 0.08, rz: 0.25 }), pc(box(0.02, 0.09, 0.02), GR, { x: -0.1, y: -0.11, z: 0.08, rz: -0.25 }),
      pc(box(0.02, 0.09, 0.02), GR, { x: 0.1, y: -0.11, z: -0.08, rz: 0.25 }), pc(box(0.02, 0.09, 0.02), GR, { x: -0.1, y: -0.11, z: -0.08, rz: -0.25 }),
    ];
    const ring = (x, z) => pc(new THREE.TorusGeometry(0.115, 0.01, 4, 18), GR, { x, y: 0.045, z, rx: Math.PI / 2 });
    return {
      hull: mg(hull),
      trim: mg([...base4, ...skid]),
      trimExt: mg(ext),
      guards: mg([0, 1, 2, 3].map(i => ring(ROTORS[i][0], ROTORS[i][1]))),
      guardsExt: mg([4, 5].map(i => ring(ROTORS[i][0], ROTORS[i][1]))),
    };
  });
}
function botShared() {
  return geo('bot:shared', () => ({
    blade: mg([pc(box(0.21, 0.006, 0.03), 0xffffff, {}), pc(box(0.03, 0.006, 0.21), 0xffffff, {})]),
    disc: (() => { const g = new THREE.CircleGeometry(0.11, 16); g.rotateX(-Math.PI / 2); return g; })(),
    eye: (() => { const g = cyl(0.026, 0.026, 0.01, 10); g.rotateX(Math.PI / 2); return g; })(),
    led: sph(0.018, 6, 4),
    nav: sph(0.015, 6, 4),
    rod: mg([pc(cyl(0.006, 0.008, 0.16, 4), DK, { y: 0.08 })]),
    rodTip: sph(0.02, 6, 4),
    under: (() => { const g = new THREE.TorusGeometry(0.12, 0.012, 4, 20); g.rotateX(Math.PI / 2); return g; })(),
    finger: mg([pc(box(0.02, 0.075, 0.02), GR, { y: -0.035 }), pc(box(0.02, 0.035, 0.02), DK, { y: -0.08, z: 0.012, rx: 0.5 })]),
    clawArm: mg([pc(cyl(0.02, 0.02, 0.07, 6), DK, { y: -0.035 }), pc(cyl(0.035, 0.035, 0.025, 8), GR, { y: -0.075 })]),
    drill: (() => { const g = new THREE.ConeGeometry(0.022, 0.08, 6); g.rotateX(Math.PI); g.translate(0, -0.12, 0); return g; })(),
    beam: (() => { const g = new THREE.CylinderGeometry(0.03, 0.17, 1, 10, 1, true); g.translate(0, -0.5, 0); return g; })(),
    hatch: mg([pc(box(0.19, 0.012, 0.19), 0xd9dde2, { z: 0.095 })]),
    bayLight: box(0.12, 0.012, 0.02),
    spout: mg([pc(cyl(0.012, 0.016, 0.16, 6), 0x5aa0d8, { y: -0.07 }), pc(cyl(0.025, 0.012, 0.03, 6), 0x3a78b0, { y: -0.16 })]),
    leaf: mg([pc(sph(0.05, 6, 4), 0x5fdc6a, { y: 0.06, sx: 0.45, sz: 0.12 }), pc(cyl(0.005, 0.005, 0.05, 4), 0x2e8a3a, { y: 0.02 })]),
    item: box(0.15, 0.15, 0.15),
    tether: mg([pc(cyl(0.004, 0.004, 0.1, 4), DK, { y: -0.05 })]),
  }));
}

let BSEQ = 0;
export function createBot(tipo = 'coletor', { quality = 'media' } = {}) {
  if (!BOT[tipo]) tipo = 'coletor';
  const M = botMats(), TM = M.type[tipo], Gt = botGeos(tipo), Gs = botShared();
  const low = quality === 'baixa';
  const seed = (BSEQ++ * 0.7548776) % 1;
  const own = [];                                   // materiais por instância (descartados no dispose)
  const mk = (g, mat, parent, x = 0, y = 0, z = 0, shadow = false) => {
    const m = new THREE.Mesh(g, mat); m.position.set(x, y, z); m.castShadow = shadow && !low; parent.add(m); return m;
  };
  const grp = (parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };

  const group = new THREE.Group(); group.name = 'bot-' + tipo;
  const shadow = shadowMesh(); own.push(shadow.material); group.add(shadow);
  const yaw = grp(group);
  const body = grp(yaw, 0, 1.5, 0);
  mk(Gt.hull, M.vc, body, 0, 0, 0, true);
  const trim = mk(Gt.trim, M.trim, body, 0, 0, 0, true);
  const trimExt = mk(Gt.trimExt, M.trim, body, 0, 0, 0, true);
  const guards = mk(Gt.guards, M.trim, body);
  const guardsExt = mk(Gt.guardsExt, M.trim, body);
  const eye = mk(Gs.eye, TM.eye, body, 0, 0.002, 0.205); eye.rotation.x = -0.15;
  const ledMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x38ff6a, emissiveIntensity: 2.5 }); own.push(ledMat);
  const led = mk(Gs.led, ledMat, body, 0, 0.12, -0.03);
  const navL = mk(Gs.nav, M.navG, body, 0.175, 0.0, 0.02), navR = mk(Gs.nav, M.navR, body, -0.175, 0.0, 0.02);
  const rod = mk(Gs.rod, M.trim, body, 0.04, 0.1, -0.06); rod.rotation.z = -0.25;
  const rodTip = mk(Gs.rodTip, TM.glow, rod, 0, 0.17, 0);
  const rod2 = mk(Gs.rod, M.gold, body, -0.04, 0.1, -0.06); rod2.rotation.z = 0.25;
  const under = mk(Gs.under, TM.glow, body, 0, -0.085, 0);
  const rotors = ROTORS.map(([x, z], i) => {
    const r = grp(body, x, 0.07, z);
    const b = mk(Gs.blade, M.blade, r); b.rotation.y = i * 0.7;
    const d = mk(Gs.disc, M.disc, r, 0, 0.004, 0);
    return { r, b, d, dir: i % 2 ? 1 : -1 };
  });
  // ferramenta do tipo
  const tool = grp(body, 0, -0.1, 0.04);
  let fingers = null, drill = null, beam = null, beamMat = null, hatch = null, bayLight = null, spout = null, leaves = null;
  if (tipo === 'coletor') {
    mk(Gs.clawArm, M.vc, tool);
    fingers = [0, 1, 2].map(i => { const f = grp(tool, 0, -0.08, 0); f.rotation.y = i * TAU / 3; const fm = mk(Gs.finger, M.vc, f, 0, 0, 0.03); return { f, fm }; });
    drill = mk(Gs.drill, M.trim, tool, 0, 0.02, 0);
    beamMat = new THREE.MeshBasicMaterial({ color: BOT[tipo].cor, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }); own.push(beamMat);
    beam = mk(Gs.beam, beamMat, tool, 0, -0.12, 0); beam.visible = false;
  } else if (tipo === 'entregador') {
    hatch = grp(body, 0, -0.178, -0.095);
    mk(Gs.hatch, M.vc, hatch);
    bayLight = mk(Gs.bayLight, TM.glow, body, 0, -0.12, 0.101);
  } else {
    spout = grp(body, -0.09, -0.12, 0.03); spout.rotation.x = -0.5;
    mk(Gs.spout, M.vc, spout);
    leaves = [0, 1].map(i => { const l = mk(Gs.leaf, M.vc, body, 0, 0.11, 0); l.rotation.set(0, i * 1.6, (i ? -1 : 1) * 0.5); return l; });
  }
  // item carregado (pendurado)
  const itemPivot = grp(body, 0, tipo === 'entregador' ? -0.19 : -0.15, 0);
  mk(Gs.tether, M.vc, itemPivot);
  const itemMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, flatShading: true }); own.push(itemMat);
  const item = mk(Gs.item, itemMat, itemPivot, 0, -0.17, 0, true);
  itemPivot.visible = false;
  let itemCor = '';
  const fx = low ? null : makeParticles(36, tipo === 'jardineiro' ? M.water : M.spark);
  if (fx) group.add(fx.pts);

  const S = { t: seed * 40, h: NaN, fly: 1, spin: 0, nivel: 0, px: NaN, pz: NaN, vx: 0, vz: 0, yaw: 0, blinkT: 2 + seed * 3, blink: 0, work: 0, emit: 0, swing: 0, swingV: 0 };
  const tmp = new THREE.Vector3();

  function applyLevel(n) {
    S.nivel = n;
    navL.visible = navR.visible = n >= 2;
    guards.visible = n >= 3;
    rod.visible = n >= 3;
    trimExt.visible = guardsExt.visible = n >= 4;
    rotors[4].r.visible = rotors[5].r.visible = n >= 4;
    under.visible = n >= 4;
    rod2.visible = n >= 5;
    const tm = n >= 5 ? M.gold : M.trim;
    trim.material = trimExt.material = guards.material = guardsExt.material = rod.material = tm;
  }
  applyLevel(1);

  function update(dt, st = {}) {
    dt = clamp(Number.isFinite(dt) ? dt : 1 / 60, 0, 0.1);
    S.t = st.t ?? (S.t + dt);
    const t = S.t, dark = !!st.dark;
    const nivel = clamp(Math.round(st.nivel ?? 1), 1, 5);
    if (nivel !== S.nivel) applyLevel(nivel);
    const voando = st.voando ?? true;
    S.fly = damp(S.fly, voando ? 1 : 0, 2.5, dt);
    const fly = S.fly;
    // altura: voa a ~1.5 com balanço; pousado apoia os esquis no chão
    const hT = lerp(0.168, 1.5 + 0.06 * Math.sin(t * 2.2 + seed * 7) + 0.02 * Math.sin(t * 5.1), fly);
    S.h = Number.isNaN(S.h) ? hT : damp(S.h, hT, 6, dt);
    body.position.y = S.h;
    // velocidade medida pela posição do grupo → vira e inclina para onde vai
    const gp = group.position;
    if (!Number.isNaN(S.px) && dt > 0) {
      S.vx = damp(S.vx, (gp.x - S.px) / dt, 6, dt); S.vz = damp(S.vz, (gp.z - S.pz) / dt, 6, dt);
    }
    S.px = gp.x; S.pz = gp.z;
    const sp = Math.hypot(S.vx, S.vz);
    if (sp > 0.25) S.yaw += wrap(Math.atan2(S.vx, S.vz) - group.rotation.y - S.yaw) * (1 - Math.exp(-5 * dt));
    yaw.rotation.y = S.yaw;
    body.rotation.x = fly * (Math.min(0.32, sp * 0.09) + 0.04 * Math.sin(t * 1.7 + seed * 3));
    body.rotation.z = fly * 0.05 * Math.sin(t * 1.3 + seed * 5);
    // hélices
    S.spin = damp(S.spin, voando ? 1 : 0, voando ? 4 : 1.2, dt);
    const spinV = S.spin * 48;
    for (let i = 0; i < rotors.length; i++) {
      const r = rotors[i];
      if (!r.r.visible) continue;
      r.b.rotation.y += r.dir * spinV * dt * (1 + i * 0.03);
      r.d.visible = S.spin > 0.4;
    }
    // olho pisca de vez em quando
    S.blinkT -= dt;
    if (S.blinkT <= 0) { S.blink = 0.14; S.blinkT = 2.5 + Math.random() * 3.5; }
    if (S.blink > 0) S.blink -= dt;
    eye.scale.set(1, S.blink > 0 ? 0.15 : 1, 1);
    TM.eye.emissiveIntensity = dark ? 3.2 : 2.2;
    TM.glow.emissiveIntensity = dark ? 2.6 : 1.4;
    // bateria: verde → amarelo → vermelho; pisca abaixo de 15
    const bat = clamp(st.bat ?? 100, 0, 100) / 100;
    if (bat > 0.5) ledMat.emissive.setRGB(lerp(1, 0.22, (bat - 0.5) * 2), 1, lerp(0.1, 0.42, (bat - 0.5) * 2));
    else ledMat.emissive.setRGB(1, lerp(0.12, 1, bat * 2), 0.08);
    ledMat.emissiveIntensity = bat < 0.15 && (t * 3) % 1 < 0.5 ? 0.1 : 2.6;
    // luzes de navegação piscam alternadas
    if (navL.visible) { const ph = (t * 1.2 + seed) % 1; navL.scale.setScalar(ph < 0.15 ? 1.6 : 0.8); navR.scale.setScalar(ph > 0.5 && ph < 0.65 ? 1.6 : 0.8); }
    if (under.visible) under.scale.setScalar(1 + 0.06 * Math.sin(t * 3));
    // trabalho
    const work = !!st.trabalhando;
    S.work = damp(S.work, work ? 1 : 0, 8, dt);
    const wk = S.work;
    const gy = group.matrixWorld.elements[13];
    if (fingers) {
      const open = lerp(0.15, 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(t * 9)), wk);
      for (const f of fingers) f.fm.rotation.x = -open;
      drill.rotation.y += dt * wk * 30;
      beam.visible = wk > 0.05 && fly > 0.5;
      if (beam.visible) {
        beam.scale.set(1, Math.max(0.1, S.h - 0.22), 1);
        beamMat.opacity = wk * (0.18 + 0.08 * Math.sin(t * 17) + 0.05 * Math.random());
      }
      if (fx && wk > 0.6) {
        S.emit += dt * 26;
        while (S.emit >= 1) {
          S.emit -= 1;
          tool.getWorldPosition(tmp);
          const a = Math.random() * TAU, r = Math.random() * 0.18;
          // lascas sobem do chão até a garra
          fx.spawn(tmp.x + Math.cos(a) * r, gy + 0.05, tmp.z + Math.sin(a) * r, -Math.cos(a) * r * 0.6, 0.8 + Math.random() * 1.6, -Math.sin(a) * r * 0.6, 0.6 + Math.random() * 0.4, 1, 0.7, 0.3, 0.9);
        }
      }
    }
    if (hatch) {
      hatch.rotation.x = damp(hatch.rotation.x, work ? 1.25 : 0, 7, dt);
      bayLight.scale.x = work ? ((t * 4) % 1 < 0.5 ? 1 : 0.3) : 1;
    }
    if (spout) {
      spout.rotation.x = lerp(-0.5, -1.25 + 0.08 * Math.sin(t * 4), wk);
      for (let i = 0; i < 2; i++) leaves[i].rotation.x = 0.15 * Math.sin(t * 2.5 + i * 2);
      if (fx && wk > 0.5) {
        S.emit += dt * 34;
        while (S.emit >= 1) {
          S.emit -= 1;
          spout.localToWorld(tmp.set(0, -0.17, 0));
          fx.spawn(tmp.x, tmp.y, tmp.z, (Math.random() - 0.5) * 0.3, -0.5 - Math.random() * 0.6, (Math.random() - 0.5) * 0.3, 0.9, 0.45, 0.75, 1, 0.85);
        }
      }
    }
    if (fx) fx.update(dt, tipo === 'jardineiro' ? -6 : -1.2, gy + 0.02);
    // item carregado: balança como pêndulo quando o drone acelera
    const car = st.carregando || null;
    itemPivot.visible = !!car;
    if (car) {
      if (car !== itemCor) { itemMat.color.set(car); itemMat.emissive.set(car).multiplyScalar(0.15); itemCor = car; }
      const acc = -body.rotation.x * 3;
      S.swingV += (acc - S.swing * 18) * dt; S.swingV *= Math.exp(-2.5 * dt); S.swing += S.swingV * dt;
      itemPivot.rotation.x = S.swing + 0.05 * Math.sin(t * 2.1);
      item.rotation.y = t * 0.6;
    }
    // sombra de contato
    const hk = clamp((S.h - 0.15) / 1.5, 0, 1);
    shadow.scale.setScalar(lerp(0.75, 0.55, hk));
    shadow.material.opacity = lerp(0.6, 0.3, hk);
  }

  function dispose() {
    group.removeFromParent();
    for (const m of own) m.dispose();
    fx?.dispose();
  }
  return { group, update, dispose, tipo };
}

// ================================================================== PET "LUMI"
let PG = null;
function petGeos() {
  if (PG) return PG;
  const eyeG = mg([
    pc(sph(0.066, 10, 8), 0x0b0e1a, { sz: 0.5 }),
    pc(sph(0.021, 6, 4), 0xffffff, { x: 0.022, y: 0.024, z: 0.03 }),
    pc(sph(0.008, 5, 3), 0xffffff, { x: -0.015, y: -0.015, z: 0.03 }),
  ]);
  PG = {
    bell: mg([
      pc(new THREE.SphereGeometry(0.2, 14, 8, 0, TAU, 0, Math.PI * 0.62), 0xffffff, { sy: 0.95 }),
      pc(new THREE.TorusGeometry(0.17, 0.035, 5, 14), 0xffffff, { y: -0.07, rx: Math.PI / 2 }),
    ]),
    core: sph(0.085, 10, 8),
    ear: (() => { const g = new THREE.ConeGeometry(0.085, 0.3, 4); g.rotateY(Math.PI / 4); g.translate(0, 0.15, 0); g.scale(1, 1, 0.45); return g; })(),
    earTip: sph(0.026, 6, 4),
    eye: eyeG,
    cheeks: mg([pc(sph(0.026, 6, 4), 0xff8fb8, { x: 0.105, y: 0.0, z: 0.16, sz: 0.4 }), pc(sph(0.026, 6, 4), 0xff8fb8, { x: -0.105, y: 0.0, z: 0.16, sz: 0.4 })]),
    mouth: mg([pc(new THREE.TorusGeometry(0.018, 0.005, 3, 8, Math.PI), 0x0b0e1a, { y: -0.03, z: 0.195, rz: Math.PI })]),
    tent: (() => { const g = new THREE.CylinderGeometry(0.032, 0.024, 0.1, 6); g.translate(0, -0.05, 0); return g; })(),
    tentEnd: (() => { const g = new THREE.CylinderGeometry(0.024, 0.014, 0.09, 6); g.translate(0, -0.045, 0); return g; })(),
    bulb: sph(0.028, 6, 4),
    tail: (() => { const g = new THREE.SphereGeometry(0.075, 8, 6); g.scale(1, 1.25, 1); g.translate(0, 0.06, 0); return g; })(),
    tailTip: sph(0.07, 8, 6),
    ring: (() => { const g = new THREE.RingGeometry(0.9, 1, 40); g.rotateX(-Math.PI / 2); return g; })(),
  };
  return PG;
}
let PSHARED = null;
function petShared() {
  if (PSHARED) return PSHARED;
  PSHARED = { eye: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.1 }) };
  return PSHARED;
}

export function createPet(tipo = 'lumi', { quality = 'media', luz = true } = {}) {
  const G = petGeos(), SH = petShared();
  const low = quality === 'baixa';
  const own = [];
  const jelly = new THREE.MeshStandardMaterial({ color: 0x2cc6ff, emissive: 0x12b8ff, emissiveIntensity: 0.6, roughness: 0.25, transparent: true, opacity: 0.86, flatShading: true });
  const core = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x8ffcff, emissiveIntensity: 2.5 });
  const tipM = new THREE.MeshStandardMaterial({ color: 0x113333, emissive: 0x9ffff0, emissiveIntensity: 2.2 });
  const auraM = new THREE.SpriteMaterial({ map: texs().soft, color: 0xff8a3a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const ringM = new THREE.MeshBasicMaterial({ color: 0x7dffd8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  own.push(jelly, core, tipM, auraM, ringM);
  const mk = (g, mat, parent, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(g, mat); m.position.set(x, y, z); m.castShadow = !low && mat !== jelly; parent.add(m); return m; };
  const grp = (parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };

  const group = new THREE.Group(); group.name = 'pet-' + tipo;
  const shadow = shadowMesh(); own.push(shadow.material); group.add(shadow);
  const ring = mk(G.ring, ringM, group, 0, 0.03, 0); ring.visible = false; ring.castShadow = false;
  const body = grp(group, 0, 0.75, 0);
  const spin = grp(body);                       // giro de alegria
  const bellG = grp(spin);
  const coreM = mk(G.core, core, bellG, 0, 0.02, 0); coreM.castShadow = false;
  const bell = mk(G.bell, jelly, bellG); bell.renderOrder = 2;
  mk(G.cheeks, SH.eye, bellG);
  mk(G.mouth, SH.eye, bellG);
  const eyes = [1, -1].map(s => { const e = grp(bellG, s * 0.07, 0.05, 0.165); e.rotation.y = s * 0.3; mk(G.eye, SH.eye, e); return e; });
  const ears = [1, -1].map(s => {
    const e = grp(bellG, s * 0.1, 0.13, -0.02);
    const m = mk(G.ear, jelly, e); m.renderOrder = 2;
    mk(G.earTip, tipM, e, 0, 0.3, 0);
    return { e, s };
  });
  // tentáculos (3 cadeias de 3 segmentos)
  const tents = [0, 1, 2].map(i => {
    const a = (i / 3) * TAU + 0.5;
    const root = grp(bellG, Math.sin(a) * 0.08, -0.08, Math.cos(a) * 0.08);
    const segs = [];
    let parent = root;
    for (let k = 0; k < 3; k++) {
      const sg = grp(parent, 0, k === 0 ? 0 : -0.095, 0);
      const m = mk(k === 2 ? G.tentEnd : G.tent, jelly, sg); m.renderOrder = 2;
      segs.push(sg); parent = sg;
    }
    mk(G.bulb, tipM, parent, 0, -0.095, 0);
    return { segs, a };
  });
  // cauda de raposa (4 segmentos curvando para cima + ponta brilhante)
  const tail = [];
  {
    let parent = grp(bellG, 0, -0.06, -0.16);
    parent.rotation.x = -1.75;
    for (let k = 0; k < 4; k++) {
      const sg = grp(parent, 0, k === 0 ? 0 : 0.11, 0);
      const m = mk(G.tail, jelly, sg); m.renderOrder = 2; m.scale.setScalar(1 - k * 0.1);
      tail.push(sg); parent = sg;
    }
    mk(G.tailTip, tipM, parent, 0, 0.13, 0);
  }
  const aura = new THREE.Sprite(auraM); aura.scale.setScalar(1); body.add(aura);
  let luzL = null;
  if (luz) { luzL = new THREE.PointLight(0x6ff6ff, 0, 5, 1.5); luzL.castShadow = false; body.add(luzL); }

  const S = { t: Math.random() * 40, rot: NaN, mv: 0, happy: 0, happyOn: false, blinkT: 2, blink: 0, ringT: 0, pause: 0 };

  function update(dt, st = {}) {
    dt = clamp(Number.isFinite(dt) ? dt : 1 / 60, 0, 0.1);
    S.t = st.t ?? (S.t + dt);
    const t = S.t, dark = !!st.dark;
    const nL = clamp(st.nivelLuz ?? 1, 1, 5), nF = clamp(st.nivelFaro ?? 1, 1, 5), nC = clamp(st.nivelCalor ?? 1, 1, 5);
    // direção
    const rotIn = Number.isFinite(st.rot) ? st.rot : 0;
    if (Number.isNaN(S.rot)) S.rot = rotIn;
    S.rot = wrap(S.rot + wrap(rotIn - S.rot) * (1 - Math.exp(-8 * dt)));
    group.rotation.y = S.rot;
    const mvT = st.moving ? clamp((st.speed ?? 3) / 4, 0.3, 1.2) : 0;
    S.mv = damp(S.mv, mvT, 5, dt);
    const mv = S.mv;
    // alegria: pulinho + giro (repete enquanto feliz)
    if (S.happy > 0) { S.happy += dt / 0.9; if (S.happy >= 1) { S.happy = 0; S.pause = 0.35; } }
    else { S.pause -= dt; if (st.feliz && S.pause <= 0) S.happy = 0.0001; }
    const hu = S.happy;
    const hop = hu > 0 ? Math.sin(Math.PI * hu) : 0;
    spin.rotation.y = hu > 0 ? TAU * smooth(0.1, 0.85, hu) : 0;
    // flutuar + pulsação de água-viva
    const pulse = Math.sin(t * 3.2);
    body.position.y = 0.72 + 0.07 * Math.sin(t * 2.1) - 0.08 * Math.min(1, mv) + 0.38 * hop;
    body.rotation.x = 0.28 * Math.min(1, mv) + 0.04 * Math.sin(t * 1.3);
    body.rotation.z = 0.06 * Math.sin(t * 1.1);
    bellG.scale.set(1 - 0.045 * pulse, 1 + 0.06 * pulse - 0.15 * hop * (1 - hop), 1 - 0.045 * pulse);
    for (const tn of tents) {
      for (let k = 0; k < 3; k++) {
        const w = Math.sin(t * 3.2 - k * 0.9 + tn.a * 2);
        tn.segs[k].rotation.x = (k === 0 ? 0.15 : 0.3) * w + 0.5 * Math.min(1, mv) * (k === 0 ? 1 : 0.5) + 0.2 * hop;
        tn.segs[k].rotation.z = 0.15 * Math.sin(t * 2.3 - k + tn.a) * (k === 0 ? 1 : 0.6) + (k === 0 ? Math.sin(tn.a) * 0.15 : 0);
      }
    }
    for (let k = 0; k < tail.length; k++) {
      tail[k].rotation.x = (k === 0 ? 0 : 0.42) + 0.15 * Math.sin(t * 2.4 - k * 0.7) - 0.2 * Math.min(1, mv);
      tail[k].rotation.z = 0.28 * Math.sin(t * 1.9 - k * 0.6 + mv * 2 * Math.sin(t * 6)) * (1 + mv);
    }
    for (const er of ears) {
      const perk = hop;
      er.e.rotation.x = lerp(-0.25 - 0.45 * Math.min(1, mv), 0.1, perk) + 0.1 * Math.sin(t * 2.1 + er.s);
      er.e.rotation.z = er.s * (-0.5 - 0.06 * Math.sin(t * 2.8 + er.s * 2)) * (1 - 0.5 * perk);
    }
    // olhos: piscam; felizes viram "^ ^"
    S.blinkT -= dt;
    if (S.blinkT <= 0) { S.blink = 0.13; S.blinkT = 2 + Math.random() * 3.5; }
    if (S.blink > 0) S.blink -= dt;
    const eyY = hu > 0 ? 0.35 : S.blink > 0 ? 0.12 : 1;
    eyes[0].scale.y = eyes[1].scale.y = eyY;
    // brilho (luz) e calor
    const nightK = dark ? 1 : 0.35;
    jelly.emissiveIntensity = (0.35 + 0.14 * nL) * nightK * (0.9 + 0.1 * pulse) + 0.2;
    const warm = (nC - 1) / 4;
    core.emissive.setRGB(lerp(0.56, 1, warm), lerp(0.99, 0.62, warm), lerp(1, 0.3, warm));
    core.emissiveIntensity = (1.6 + 0.5 * nL) * (dark ? 1.3 : 0.9) * (0.85 + 0.15 * pulse);
    tipM.emissiveIntensity = (1.4 + 0.45 * nF) * (dark ? 1.4 : 1) * (0.8 + 0.2 * Math.sin(t * 5));
    auraM.opacity = 0.05 + 0.055 * (nC - 1) + 0.02 * Math.sin(t * 2.7);
    aura.scale.setScalar(0.7 + 0.22 * nC);
    if (luzL) {
      luzL.intensity = damp(luzL.intensity, dark ? 1.2 + 1.3 * nL : 0, 4, dt);
      luzL.distance = 3 + 1.4 * nL;
      luzL.color.setRGB(lerp(0.44, 1, warm * 0.5), lerp(0.96, 0.85, warm * 0.5), lerp(1, 0.7, warm * 0.5));
    }
    // faro: anel de "sonar" que se espalha pelo chão
    S.ringT += dt;
    const per = 3.4 - 0.45 * nF;
    if (S.ringT > per) S.ringT = 0;
    const ru = S.ringT / 1.3;
    ring.visible = ru < 1;
    if (ring.visible) { ring.scale.setScalar(0.2 + ru * (0.6 + 0.45 * nF)); ringM.opacity = (1 - ru) * (0.08 + 0.05 * nF); }
    // sombra
    const hk = clamp((body.position.y - 0.4) / 1, 0, 1);
    shadow.scale.setScalar(lerp(0.6, 0.42, hk));
    shadow.material.opacity = lerp(0.5, 0.28, hk);
  }

  function dispose() {
    group.removeFromParent();
    for (const m of own) m.dispose();
    if (luzL) { luzL.removeFromParent(); luzL.dispose(); }
  }
  return { group, update, dispose, luz: luzL, tipo };
}
