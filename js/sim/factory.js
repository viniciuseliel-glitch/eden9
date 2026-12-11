// Fábrica: esteiras, máquinas, perfuratrizes, canteiros, laboratório.
import { BUILDINGS, RECIPES, CROPS, BELT_SPEED, BELT_GAP, ITEMS, WORLD_SIZE, nivelMul, JAZIDA_RESIDUO } from '../data.js';
import { rt, DIRS, hasTech, accepts, insert, invAdd, sunLevel, buildingAt, bCenter, pushLog, extrair } from './core.js';
import { outCount } from './power.js';

const OPP = [2, 3, 0, 1];

// células logo à frente da construção (lado apontado por rot)
export function frontCells(b) {
  const d = BUILDINGS[b.type];
  const [dx, dy] = DIRS[b.rot];
  const cells = [];
  if (dx === 1) for (let y = b.y; y < b.y + d.h; y++) cells.push([b.x + d.w, y]);
  else if (dx === -1) for (let y = b.y; y < b.y + d.h; y++) cells.push([b.x - 1, y]);
  else if (dy === 1) for (let x = b.x; x < b.x + d.w; x++) cells.push([x, b.y + d.h]);
  else for (let x = b.x; x < b.x + d.w; x++) cells.push([x, b.y - 1]);
  return cells;
}

function beltHasRoom(belt) {
  const it = belt.items;
  return it.length === 0 || it[it.length - 1].p >= BELT_GAP;
}

// tenta mandar 1 item para (cx,cy) vindo na direção dir
function pushTo(s, world, cx, cy, dir, item) {
  const t = buildingAt(s, world, cx, cy);
  if (!t) return false;
  if (t.type === 'esteira') {
    if (t.rot === OPP[dir]) return false; // esteira de frente para nós
    if (!beltHasRoom(t)) return false;
    t.items.push({ i: item, p: 0 });
    return true;
  }
  if (accepts(s, t, item)) { insert(s, t, item); return true; }
  return false;
}

function emit(s, world, b) {
  if (!outCount(b)) return;
  const cells = frontCells(b);
  b.rr = ((b.rr || 0) + 1) % cells.length;
  for (const k in b.out) {
    for (let j = 0; j < cells.length; j++) {
      const [cx, cy] = cells[(b.rr + j) % cells.length];
      if (pushTo(s, world, cx, cy, b.rot, k)) { invAdd(b.out, k, -1); return; }
    }
  }
}

function produced(s, out, mult = 1) {
  for (const k in out) s.stats.produced[k] = (s.stats.produced[k] || 0) + out[k] * mult;
}

function lampNear(s, world, b) {
  const c = bCenter(b);
  const r = rt(s, world);
  for (const o of Object.values(s.b)) {
    if (o.type !== 'lampada' || o.off || !(r.sat[o.id] > 0.5)) continue;
    const oc = bCenter(o);
    if (Math.hypot(oc.x - c.x, oc.z - c.z) <= 4.5) return true;
  }
  return false;
}

export function factoryTick(s, world, dt) {
  const r = rt(s, world);
  const beltV = BELT_SPEED * (hasTech(s, 'esteira2') ? 1.6 : 1) * dt;
  const sun = sunLevel(s);
  for (const b of Object.values(s.b)) {
    const sat = r.sat[b.id] || 0;
    switch (b.type) {
      case 'esteira': {
        const it = b.items;
        for (let i = 0; i < it.length; i++) {
          const max = i === 0 ? 1 : it[i - 1].p - BELT_GAP;
          it[i].p = Math.min(it[i].p + beltV, Math.max(it[i].p, max));
        }
        if (it.length && it[0].p >= 1) {
          const [dx, dy] = DIRS[b.rot];
          if (pushTo(s, world, b.x + dx, b.y + dy, b.rot, it[0].i)) it.shift();
        }
        break;
      }
      case 'descarregador': {
        // 1 item a cada 0,3 s: da construção atrás (estoque → buf; máquina → out) para a frente
        b.t = (b.t || 0) + dt;
        if (b.t < 0.3) break;
        b.t = 0.3;
        const [dx, dy] = DIRS[b.rot];
        const src = buildingAt(s, world, b.x - dx, b.y - dy);
        if (!src || src === b || src.type === 'esteira' || src.type === 'descarregador' || src.type === 'divisor') break;
        const estoque = src.type === 'armazem' || src.type === 'capsula' || src.type === 'hangar';
        const de = estoque ? src.buf : src.out;
        if (!de) break;
        const k = b.filtro ? ((de[b.filtro] || 0) > 0 ? b.filtro : null) : Object.keys(de).find(i => de[i] > 0);
        if (!k) break;
        if (pushTo(s, world, b.x + dx, b.y + dy, b.rot, k)) { invAdd(de, k, -1); b.t = 0; b.ult = k; }
        break;
      }
      case 'divisor': {
        // 1 item a cada 0,2 s, alternando frente → direita → esquerda (pula saídas cheias ou sem destino)
        b.t = (b.t || 0) + dt;
        if (b.t < 0.2) break;
        const k = Object.keys(b.buf).find(i => b.buf[i] > 0);
        if (!k) { b.t = 0.2; break; }
        const saidas = [b.rot, (b.rot + 1) % 4, (b.rot + 3) % 4];
        for (let j = 0; j < 3; j++) {
          const dir = saidas[((b.rr || 0) + j) % 3];
          const [dx, dy] = DIRS[dir];
          if (pushTo(s, world, b.x + dx, b.y + dy, dir, k)) { invAdd(b.buf, k, -1); b.rr = ((b.rr || 0) + j + 1) % 3; b.ult = dir; b.t = 0; break; }
        }
        break;
      }
      case 'perfuratriz': {
        const m = r.meta[b.id];
        if (m?.ore && outCount(b) < 10 && !b.off) {
          // células com minério contam inteiras; esgotadas só rendem o resíduo
          const ef = m.cells + (m.resid || 0) * JAZIDA_RESIDUO;
          const rate = (m.cells ? 0.5 + 0.5 * Math.min(4, ef) / 4 : (0.5 + 0.5 * Math.min(4, m.resid || 0) / 4) * JAZIDA_RESIDUO) / 2.4 * (hasTech(s, 'perfura2') ? 1.6 : 1);
          b.prog = (b.prog || 0) + dt * sat * rate * nivelMul(b);
          if (b.prog >= 1) {
            b.prog -= 1; invAdd(b.out, m.ore, 1); produced(s, { [m.ore]: 1 });
            if (m.lista?.length) { b.jc = ((b.jc || 0) + 1) % m.lista.length; extrair(s, world, m.lista[b.jc], 1); }
          }
        }
        emit(s, world, b);
        break;
      }
      case 'fundicao': case 'purificador': case 'montadora': {
        if (!b.cur && !b.off && outCount(b) < 20) {
          for (const id in RECIPES) {
            const rc = RECIPES[id];
            if (rc.maq !== b.type) continue;
            if (b.type === 'montadora' && id !== b.recipe) continue;
            if (rc.tech && !hasTech(s, rc.tech)) continue;
            let ok = true;
            for (const k in rc.in) if ((b.buf[k] || 0) < rc.in[k]) { ok = false; break; }
            if (!ok) continue;
            for (const k in rc.in) invAdd(b.buf, k, -rc.in[k]);
            b.cur = id; b.prog = 0;
            break;
          }
        }
        if (b.cur) {
          const rc = RECIPES[b.cur];
          b.prog += dt * sat / rc.t * nivelMul(b);
          if (b.prog >= 1) {
            for (const k in rc.out) invAdd(b.out, k, rc.out[k]);
            produced(s, rc.out);
            b.cur = null; b.prog = 0;
          }
        }
        emit(s, world, b);
        break;
      }
      case 'laboratorio': {
        if (!b.cur && (b.buf.circuito || 0) > 0 && !b.off) { invAdd(b.buf, 'circuito', -1); b.cur = 'lab'; b.prog = 0; }
        if (b.cur) {
          b.prog += dt * sat / 6 * nivelMul(b);
          if (b.prog >= 1) { s.dados += 5; b.cur = null; b.prog = 0; }
        }
        break;
      }
      case 'canteiro': {
        if (!b.crop) {
          // planta sozinho se tiver semente
          for (const k in b.buf) {
            const c = ITEMS[k]?.cultura;
            if (c && b.buf[k] > 0) { invAdd(b.buf, k, -1); b.crop = { c, g: 0, w: 0 }; break; }
          }
        }
        if (b.crop) {
          const cd = CROPS[b.crop.c];
          const light = sun > 0.12 || lampNear(s, world, b);
          const water = (b.buf.agua || 0) > 0 || b.crop.w > 0;
          b.light = light; b.wet = water;
          if (light && water && sat > 0.2 && b.crop.g < 1) {
            const dg = dt * sat / cd.tempo * nivelMul(b);
            b.crop.g = Math.min(1, b.crop.g + dg);
            b.crop.w -= dg * 4; // 4 águas por ciclo
            if (b.crop.w <= 0 && (b.buf.agua || 0) > 0) { invAdd(b.buf, 'agua', -1); b.crop.w += 1; }
          }
          if (b.crop.g >= 1 && outCount(b) < 16) {
            const out = { ...cd.colheita };
            for (const k in out) invAdd(b.out, k, out[k]);
            produced(s, out);
            s.stats.harvests++;
            // replanta com uma das sementes colhidas
            const seed = Object.keys(out).find(k => ITEMS[k]?.cultura === b.crop.c);
            if (seed && (b.out[seed] || 0) > 0) { invAdd(b.out, seed, -1); b.crop = { c: b.crop.c, g: 0, w: Math.max(0, b.crop.w) }; }
            else b.crop = null;
          }
        }
        emit(s, world, b);
        break;
      }
      case 'gerador_bio': break;
    }
  }
}
