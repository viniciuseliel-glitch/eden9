// Construções: cria/remove modelos conforme state.b (só quando aparecem/somem), anima por quadro,
// LED de status, seta de saída, conector, fantasma de construção, realce de seleção e célula sob o cursor.
import * as THREE from 'three';
import { BUILDINGS, ITEMS, nivelDe, nivelMul } from '../data.js';
import * as sim from '../sim/index.js';
import { U, TAU, clamp, G, TEX, std, bake } from './common.js';
import { MODELS, mats } from './models.js';
import { updateCropMaterials } from './crops.js';

const OUT_TYPES = new Set(['perfuratriz', 'fundicao', 'purificador', 'montadora', 'canteiro', 'descarregador', 'divisor']);
const GEN_TYPES = new Set(['solar', 'turbina', 'gerador_bio', 'geotermico']);
const ROT_Y = (rot) => -rot * Math.PI / 2;

const arrowGeo = (() => {
  const s = new THREE.Shape();
  s.moveTo(-0.1, -0.16); s.lineTo(0.06, 0); s.lineTo(-0.1, 0.16); s.lineTo(-0.02, 0.16); s.lineTo(0.14, 0); s.lineTo(-0.02, -0.16); s.closePath();
  const g = new THREE.ShapeGeometry(s);
  g.rotateX(-Math.PI / 2);
  return g;
})();
// marcas de nível (losangos dourados na quina da base): uma por nível, a partir do 2
const pipGeo = new THREE.OctahedronGeometry(0.075, 0);
const pipMat = new THREE.MeshStandardMaterial({ color: 0xffd34d, emissive: 0xffb020, emissiveIntensity: 1.3, roughness: 0.35, metalness: 0.5 });
const foundGeo = (() => { const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, -0.5, 0); return g; })();
const FOUND_TOP = 0.12;

export function baseHeight(world, b) {
  const d = BUILDINGS[b.type];
  return world.areaHeight(b.x, b.y, d.w, d.h).avg + FOUND_TOP;
}

export function createBuildings(world, scene, fx) {
  const m = mats();
  const group = new THREE.Group();
  scene.add(group);
  const recs = new Map();
  let firstSync = true;
  const v3 = new THREE.Vector3(), v4 = new THREE.Vector3();

  function build(b) {
    const d = BUILDINGS[b.type];
    if (!d || !MODELS[b.type]) return null;
    const g = new THREE.Group();
    const owned = [];
    const own = (mt) => { owned.push(mt); return mt; };
    const ah = world.areaHeight(b.x, b.y, d.w, d.h);
    const top = ah.avg + FOUND_TOP;
    g.position.set(b.x + d.w / 2, top, b.y + d.h / 2);
    g.rotation.y = ROT_Y(b.rot);
    const inner = new THREE.Group(); g.add(inner);
    const model = MODELS[b.type](inner, own);
    if (model.noBase) g.position.y = ah.avg - 0.05;
    else {
      const f = new THREE.Mesh(foundGeo, m.concrete);
      f.scale.set(d.w - 0.05, top - ah.min + 0.4, d.h - 0.05);
      f.castShadow = true; f.receiveShadow = true;
      inner.add(f);
    }
    let led = null;
    if (d.conn && !model.noLed && model.led) {
      led = new THREE.Mesh(G.sph(0.045, 6, 4), m.ledOff);
      led.position.set(...model.led);
      led.userData.dyn = true;
      inner.add(led);
    }
    let arrow = null;
    if (OUT_TYPES.has(b.type) || model.out) {
      arrow = new THREE.Mesh(arrowGeo, m.arrow);
      arrow.position.set(d.w / 2 + 0.16, 0.03, 0);
      arrow.renderOrder = 2;
      inner.add(arrow);
    }
    if (d.conn && model.conn) {
      const k = new THREE.Mesh(G.sph(0.07, 8, 6), m.knob);
      k.position.set(...model.conn);
      inner.add(k);
      const r = new THREE.Mesh(G.tor(0.08, 0.02, 4, 10), m.copper);
      r.position.set(model.conn[0], model.conn[1] - 0.04, model.conn[2]); r.rotation.x = Math.PI / 2;
      inner.add(r);
    }
    const nv = nivelDe(b);
    if (nv > 1 && !model.noBase) {
      for (let k = 0; k < nv; k++) {
        const pip = new THREE.Mesh(pipGeo, pipMat);
        pip.position.set(-d.w / 2 + 0.16 + k * 0.19, 0.07, d.h / 2 - 0.14);
        pip.scale.set(1, 1.3, 1); pip.castShadow = false;
        inner.add(pip);
      }
    }
    const geos = [];
    bake(inner, geos);
    group.add(g);
    g.updateMatrixWorld(true);
    const conn = new THREE.Vector3();
    if (model.conn) conn.set(...model.conn); else conn.set(0, 0.5, 0);
    const rec = {
      id: b.id, type: b.type, nv, rot: b.rot, g, inner, model, owned, geos, led, arrow, connLocal: conn,
      connWorld: g.localToWorld(conn.clone()), born: firstSync ? -1 : 0, center: new THREE.Vector3(g.position.x, top, g.position.z), w: d.w, h: d.h, top,
    };
    return rec;
  }
  function dispose(rec) {
    group.remove(rec.g);
    for (const mt of rec.owned) mt.dispose();
    for (const g of rec.geos) g.dispose();
  }

  // ---- informações por quadro para os modelos
  const I = {
    b: null, sat: 0, work: false, t: 0, dt: 0, env: null, glow: 0, near: false, rotY: 0, batCap: 600, charging: false,
    oreCol: null, showBubble: true, rec: null, lights: null,
    L(key, x, y, z, col, inten, dist, prio) {
      v3.set(x, y, z); I.rec.inner.localToWorld(v3);
      I.lights.add('b' + I.rec.id + key, v3.x, v3.y, v3.z, col, inten, dist, prio);
    },
    emit(kind, x, y, z, arg) { v3.set(x, y, z); I.rec.inner.localToWorld(v3); I.emitW(kind, v3.x, v3.y, v3.z, arg); },
    emitW(kind, x, y, z, arg) {
      if (!fx) return;
      if (kind === 'colheita') fx.burst('colheita', x, y, z, { cor: arg });
      else if (fx[kind]) fx[kind](x, y, z, arg);
    },
  };

  function ledFor(b, d, sat, blink) {
    if (b.off) return blink ? m.ledR : m.ledOff;
    if (GEN_TYPES.has(b.type)) return (b.gen || 0) > 0.01 ? m.ledG : m.ledA;
    if (b.type === 'bateria') return (b.charge || 0) > 1 ? m.ledG : m.ledA;
    if (d.power < 0) return sat > 0.95 ? m.ledG : sat > 0.05 ? (blink || sat > 0.5 ? m.ledA : m.ledOff) : m.ledR;
    return sat > 0.5 ? m.ledG : m.ledOff;
  }

  function sync(state) {
    const seen = new Set();
    for (const id in state.b) {
      const b = state.b[id];
      if (b.type === 'esteira') continue;
      seen.add(b.id);
      let rec = recs.get(b.id);
      if (rec && rec.type !== b.type) { dispose(rec); recs.delete(b.id); rec = null; }
      if (rec && rec.nv !== nivelDe(b)) { dispose(rec); recs.delete(b.id); rec = build(b); if (rec) { rec.born = 0; recs.set(b.id, rec); } continue; } // melhorou: refaz com as marcas e "pula" de novo
      if (!rec) { rec = build(b); if (rec) recs.set(b.id, rec); continue; }
      if (rec.rot !== b.rot) {
        rec.rot = b.rot; rec.g.rotation.y = ROT_Y(b.rot);
        rec.g.updateMatrixWorld(true);
        rec.connWorld.copy(rec.connLocal); rec.g.localToWorld(rec.connWorld);
      }
    }
    for (const [id, rec] of recs) if (!seen.has(id)) { dispose(rec); recs.delete(id); }
    firstSync = false;
  }

  function update(state, ctx, env, lights, target, dt) {
    sync(state);
    const r = sim.rt(state, world);
    const t = U.uTime.value;
    I.t = t; I.dt = dt; I.env = env; I.glow = env.glow; I.lights = lights;
    I.batCap0 = sim.batteryCap(state);
    const blink = Math.sin(t * 6) > 0;
    m.knob.emissiveIntensity = 0.25 + env.glow * 0.5;
    m.arrow.opacity = 0.55 + 0.35 * Math.sin(t * 4);
    m.ledG.emissiveIntensity = m.ledA.emissiveIntensity = m.ledR.emissiveIntensity = 1.6 + env.glow * 2;
    updateCropMaterials(env.glow);
    for (const [id, rec] of recs) {
      const b = state.b[id];
      const d = BUILDINGS[b.type];
      const sat = r.sat[id] || 0;
      I.b = b; I.rec = rec; I.sat = sat;
      I.rotY = rec.g.rotation.y;
      I.work = !b.off && sat > 0.05 && (d.power < 0 ? sim.wantsPower(state, b, r) : true);
      I.near = Math.abs(rec.center.x - target.x) < 40 && Math.abs(rec.center.z - target.z) < 40;
      I.showBubble = true;
      I.batCap = I.batCap0 * nivelMul(b);
      if (b.type === 'bateria') { const ns = sim.netStats(state, world, id); I.charging = !!ns && ns.gen > ns.dem + 0.01 && (b.charge || 0) < I.batCap; }
      if (b.type === 'perfuratriz') { const ore = r.meta[id]?.ore; I.oreCol = ore ? ITEMS[ore].cor : null; }
      if (rec.led) rec.led.material = ledFor(b, d, sat, blink);
      if (rec.arrow) rec.arrow.position.x = rec.w / 2 + 0.14 + ((t * 0.8) % 1) * 0.12;
      if (rec.born >= 0 && rec.born < 1) {
        rec.born = Math.min(1, rec.born + dt / 0.5);
        const k = rec.born, e = 1 + Math.sin(k * Math.PI) * 0.12 * (1 - k);
        rec.inner.scale.set(e, Math.max(0.02, 1 - Math.pow(1 - k, 3)) * e, e);
      }
      if (rec.model.tick) rec.model.tick(I);
    }
    updateGhost(ctx, dt);
    updateSelect(state, ctx, dt);
  }

  // ---------------------------------------------------------------- fantasma
  const ghostMat = new THREE.MeshStandardMaterial({ color: 0x40ff90, emissive: 0x20c060, emissiveIntensity: 0.6, transparent: true, opacity: 0.42, depthWrite: false, roughness: 0.5, flatShading: true });
  const ghostCells = new THREE.MeshBasicMaterial({ map: TEX.cell(), color: 0x40ff90, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
  const ghostRangeMat = new THREE.MeshBasicMaterial({ color: 0x5fe8ff, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  const ghosts = new Map();
  const ghostRoot = new THREE.Group(); scene.add(ghostRoot);
  const ghostRange = new THREE.Mesh(new THREE.RingGeometry(0.97, 1, 64), ghostRangeMat);
  ghostRange.rotation.x = -Math.PI / 2; ghostRange.visible = false; ghostRange.renderOrder = 3;
  ghostRoot.add(ghostRange);
  function ghostOf(type) {
    let g = ghosts.get(type);
    if (g) return g;
    const d = BUILDINGS[type];
    g = new THREE.Group();
    const inner = new THREE.Group(); g.add(inner);
    if (type === 'esteira') {
      const bm = new THREE.Mesh(G.box(0.92, 0.16, 0.92), ghostMat); bm.position.y = 0.0; inner.add(bm);
    } else if (MODELS[type]) {
      const model = MODELS[type](inner, (x) => x);
      if (model.bubble) model.bubble.visible = false;
      inner.traverse(o => {
        if (o.isSprite) o.visible = false;
        else if (o.isMesh && o !== model.bubble) {
          const ad = (Array.isArray(o.material) ? o.material[0] : o.material);
          if (ad && ad.blending === THREE.AdditiveBlending) { o.visible = false; return; }
          o.material = ghostMat; o.castShadow = false; o.receiveShadow = false;
        }
      });
    }
    if (OUT_TYPES.has(type) || type === 'esteira') {
      const a = new THREE.Mesh(arrowGeo, m.arrow); a.position.set(d.w / 2 + 0.16, 0.1, 0); a.scale.setScalar(1.4); inner.add(a);
    }
    const cells = new THREE.Mesh(G.plane(d.w, d.h), ghostCells);
    cells.rotation.x = -Math.PI / 2; cells.position.y = -0.08;
    cells.material = ghostCells;
    const tex = ghostCells.map;
    g.add(cells);
    g.userData.cells = cells;
    ghostRoot.add(g);
    ghosts.set(type, g);
    return g;
  }
  const beltPool = [];
  function updateGhost(ctx, dt) {
    for (const g of ghosts.values()) g.visible = false;
    for (const p of beltPool) p.visible = false;
    ghostRange.visible = false;
    const gh = ctx.ghost;
    if (!gh || !BUILDINGS[gh.type]) return;
    const ok = gh.ok !== false;
    ghostMat.color.set(ok ? 0x40ff90 : 0xff4a4a); ghostMat.emissive.set(ok ? 0x20c060 : 0xc02020);
    ghostCells.color.set(ok ? 0x40ff90 : 0xff4a4a);
    ghostMat.opacity = 0.36 + Math.sin(U.uTime.value * 5) * 0.08;
    const d = BUILDINGS[gh.type];
    const list = gh.cells && gh.cells.length ? gh.cells : [[gh.x, gh.y, gh.rot || 0]];
    if (gh.type === 'esteira') {
      list.forEach((c, i) => {
        let g = beltPool[i];
        if (!g) {
          g = new THREE.Group();
          const bm = new THREE.Mesh(G.box(0.92, 0.14, 0.92), ghostMat); g.add(bm);
          const a = new THREE.Mesh(arrowGeo, m.arrow); a.position.set(0.05, 0.09, 0); a.scale.setScalar(1.6); g.add(a);
          ghostRoot.add(g); beltPool.push(g);
        }
        g.visible = true;
        g.position.set(c[0] + 0.5, world.areaHeight(c[0], c[1], 1, 1).avg + 0.12, c[1] + 0.5);
        g.rotation.y = ROT_Y(c[2] || 0);
      });
      return;
    }
    const g = ghostOf(gh.type);
    g.visible = true;
    const ah = world.areaHeight(gh.x, gh.y, d.w, d.h);
    g.position.set(gh.x + d.w / 2, ah.avg + FOUND_TOP, gh.y + d.h / 2);
    g.children[0].rotation.y = ROT_Y(gh.rot || 0);
    const rr = d.raioO2 || d.raioCalor;
    if (rr) {
      ghostRange.visible = true;
      ghostRange.position.set(g.position.x, ah.avg + 0.25, g.position.z);
      ghostRange.scale.setScalar(rr);
      ghostRangeMat.color.set(d.raioO2 ? 0x5fe8ff : 0xff8a3a);
    }
  }

  // ---------------------------------------------------------------- seleção e célula sob o cursor
  const selMat = new THREE.MeshBasicMaterial({ color: 0x7ff6ff, transparent: true, opacity: 0.95, depthWrite: false });
  const sel = new THREE.Group(); sel.visible = false; scene.add(sel);
  const corners = [];
  for (let k = 0; k < 4; k++) {
    const c = new THREE.Group();
    const a = new THREE.Mesh(G.box(0.4, 0.07, 0.07), selMat); a.position.x = 0.2;
    const b = new THREE.Mesh(G.box(0.07, 0.07, 0.4), selMat); b.position.z = 0.2;
    c.add(a, b); c.rotation.y = -k * Math.PI / 2;
    sel.add(c); corners.push(c);
  }
  const selRange = new THREE.Mesh(new THREE.RingGeometry(0.98, 1, 64), ghostRangeMat);
  selRange.rotation.x = -Math.PI / 2; selRange.visible = false; scene.add(selRange);

  const hoverGeo = new THREE.PlaneGeometry(1, 1, 1, 1);
  hoverGeo.rotateX(-Math.PI / 2);
  const hover = new THREE.Mesh(hoverGeo, new THREE.MeshBasicMaterial({ map: TEX.cell(), color: 0xffffff, transparent: true, opacity: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
  hover.visible = false; hover.renderOrder = 3; scene.add(hover);

  function updateSelect(state, ctx, dt) {
    const id = ctx.selectedId;
    const rec = id != null ? recs.get(+id) : null;
    const b = id != null ? state.b[id] : null;
    if (b) {
      const d = BUILDINGS[b.type];
      const top = rec ? rec.top : world.areaHeight(b.x, b.y, 1, 1).avg + 0.2;
      const p = 0.08 + Math.sin(U.uTime.value * 5) * 0.05;
      sel.visible = true;
      sel.position.set(b.x + d.w / 2, top + 0.06, b.y + d.h / 2);
      const hw = d.w / 2 + p, hh = d.h / 2 + p;
      corners[0].position.set(-hw, 0, -hh); corners[0].rotation.y = 0;
      corners[1].position.set(hw, 0, -hh); corners[1].rotation.y = -Math.PI / 2;
      corners[2].position.set(hw, 0, hh); corners[2].rotation.y = Math.PI;
      corners[3].position.set(-hw, 0, hh); corners[3].rotation.y = Math.PI / 2;
      const rr = (d.raioO2 || d.raioCalor) * nivelMul(b);
      selRange.visible = !!rr;
      if (rr) { selRange.position.set(sel.position.x, top + 0.15, sel.position.z); selRange.scale.setScalar(rr); }
    } else { sel.visible = false; selRange.visible = false; }

    const hc = ctx.hoverCell;
    if (hc && hc[0] >= 0 && hc[1] >= 0 && hc[0] < world.N && hc[1] < world.N) {
      hover.visible = true;
      const [x, y] = hc;
      const p = hoverGeo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const px = x + 0.5 + p.getX(i), pz = y + 0.5 + p.getZ(i);
        p.setY(i, world.cornerH(Math.round(px), Math.round(pz)) + 0.03);
      }
      p.needsUpdate = true;
      hover.position.set(x + 0.5, 0, y + 0.5);
      hoverGeo.computeBoundingSphere();
      hover.material.opacity = 0.45 + Math.sin(U.uTime.value * 6) * 0.2;
    } else hover.visible = false;
  }

  function connectorPos(id) {
    const rec = recs.get(+id);
    return rec ? rec.connWorld : null;
  }

  return { group, update, connectorPos, recs };
}
