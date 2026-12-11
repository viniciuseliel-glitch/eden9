// Redes elétricas: componentes ligados por cabo. Geração × consumo, baterias, apagão proporcional.
import { BUILDINGS, RECIPES, nivelMul, nivelConsumo } from '../data.js';
import { rt, sunLevel, isDark, hasTech, FUELS, invAdd } from './core.js';

function rebuildNets(s, r) {
  const parent = {};
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  for (const b of Object.values(s.b)) if (BUILDINGS[b.type].conn) parent[b.id] = b.id;
  for (const c of s.cables) {
    if (parent[c.a] === undefined || parent[c.b] === undefined) continue;
    const ra = find(c.a), rb = find(c.b);
    if (ra !== rb) parent[ra] = rb;
  }
  const groups = {};
  for (const id in parent) { const g = find(+id); (groups[g] ||= []).push(+id); }
  r.nets = Object.values(groups).map((ids, i) => ({ i, ids, gen: 0, dem: 0, sat: 0, stored: 0, cap: 0, pot: 0 }));
  r.netOf = {};
  for (const n of r.nets) for (const id of n.ids) r.netOf[id] = n.i;
  r.netsDirty = false;
}

// O consumidor quer energia agora?
export function wantsPower(s, b, r) {
  if (b.off) return false;
  switch (b.type) {
    case 'oxigenador': case 'habitat': case 'antena': return true;
    case 'aquecedor': return isDark(s) || s.weather.phase === 'ativa';
    case 'lampada': return isDark(s);
    case 'canteiro': return !!b.crop;
    case 'perfuratriz': return !!r.meta[b.id]?.ore && outCount(b) < 10;
    case 'fundicao': case 'purificador': case 'montadora': case 'laboratorio':
      return !!b.cur || canStartAny(s, b);
  }
  return false;
}
export function outCount(b) { let t = 0; for (const k in b.out) t += b.out[k]; return t; }
function canStartAny(s, b) {
  if (outCount(b) >= 20) return false;
  if (b.type === 'laboratorio') return (b.buf.circuito || 0) > 0;
  for (const id in RECIPES) {
    const rc = RECIPES[id];
    if (rc.maq !== b.type) continue;
    if (b.type === 'montadora' && id !== b.recipe) continue;
    if (rc.tech && !hasTech(s, rc.tech)) continue;
    let ok = true;
    for (const k in rc.in) if ((b.buf[k] || 0) < rc.in[k]) { ok = false; break; }
    if (ok) return true;
  }
  return false;
}

export function batteryCap(s) { return BUILDINGS.bateria.cap * (hasTech(s, 'bateria2') ? 2 : 1); }

export function powerTick(s, world, dt) {
  const r = rt(s, world);
  if (r.netsDirty) rebuildNets(s, r);
  const sun = sunLevel(s), dust = s.weather.dust, wind = s.weather.wind;
  const solarMul = hasTech(s, 'solar2') ? 1.5 : 1;
  const dustLoss = hasTech(s, 'solar2') ? 0.45 : 0.75;
  const bcap = batteryCap(s);
  r.sat = {};
  for (const net of r.nets) {
    let base = 0, dem = 0, bioPot = 0, stored = 0, cap = 0;
    const bios = [], bats = [], cons = [];
    for (const id of net.ids) {
      const b = s.b[id];
      if (!b) continue;
      const d = BUILDINGS[b.type];
      if (b.off) continue;
      const nm = nivelMul(b);
      if (b.type === 'solar') { b.gen = d.power * nm * sun * (1 - dust * dustLoss) * solarMul; base += b.gen; }
      else if (b.type === 'turbina') { b.gen = d.power * nm * wind; base += b.gen; }
      else if (b.type === 'geotermico') { b.gen = (r.meta[id]?.cells || 0) >= 2 ? d.power * nm : 0; base += b.gen; }
      else if (b.type === 'gerador_bio') {
        const has = (b.fuel || 0) > 0 || Object.keys(FUELS).some(f => (b.buf[f] || 0) > 0);
        if (has) { bioPot += d.power * nm; bios.push(b); }
        b.gen = 0;
      } else if (b.type === 'bateria') {
        b.charge = Math.min(b.charge || 0, bcap * nm);
        stored += b.charge; cap += bcap * nm; bats.push(b);
      } else if (d.power < 0 && wantsPower(s, b, r)) { dem += -d.power * nivelConsumo(b); cons.push(b); }
    }
    // bio liga para cobrir o déficit ou recarregar baterias abaixo de 35%
    let need = Math.max(0, dem - base);
    if (cap > 0 && stored < cap * 0.35) need += Math.min(bioPot, (cap * 0.35 - stored) / dt);
    const bioUse = Math.min(bioPot, need);
    if (bioUse > 0) {
      const frac = bioUse / bioPot;
      for (const b of bios) {
        if ((b.fuel || 0) <= 0) {
          for (const f in FUELS) if ((b.buf[f] || 0) > 0) { invAdd(b.buf, f, -1); b.fuel = FUELS[f]; break; }
        }
        if ((b.fuel || 0) > 0) { b.fuel -= dt * frac; b.gen = BUILDINGS.gerador_bio.power * nivelMul(b) * frac; }
      }
    }
    const gen = base + bioUse;
    let sat = 1;
    if (gen >= dem) {
      // sobra carrega baterias (até 20 kW por bateria)
      let surplus = (gen - dem) * dt;
      for (const b of bats) {
        if (surplus <= 0) break;
        const room = bcap * nivelMul(b) - b.charge;
        const t = Math.min(room, surplus, 20 * dt);
        b.charge += t; surplus -= t;
      }
    } else {
      let deficit = (dem - gen) * dt;
      for (const b of bats) {
        if (deficit <= 0) break;
        const t = Math.min(b.charge, deficit);
        b.charge -= t; deficit -= t;
      }
      sat = dem > 0 ? Math.max(0, 1 - deficit / (dem * dt)) : 1;
    }
    stored = 0; for (const b of bats) stored += b.charge;
    net.gen = gen; net.dem = dem; net.sat = sat; net.stored = stored; net.cap = cap;
    net.pot = base + bioPot;
    for (const b of cons) r.sat[b.id] = sat;
    for (const id of net.ids) if (r.sat[id] === undefined) r.sat[id] = dem > 0 ? sat : (gen > 0 || stored > 0 ? 1 : 0);
  }
}

// energia que uma construção recebe agora (0..1)
export function satOf(s, world, id) { return rt(s, world).sat[id] || 0; }
export function netStats(s, world, id) {
  const r = rt(s, world);
  const n = r.netOf[id];
  return n === undefined ? null : r.nets[n];
}
