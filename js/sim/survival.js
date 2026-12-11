// Sobrevivência dos jogadores, clima (vento, tempestades de poeira) e fabricação à mão.
import { BUILDINGS, ITEMS, RECIPES, DAY_SECONDS, nivelMul } from '../data.js';
import { rt, bCenter, isDark, rand, pushLog, invAdd, dayNumber, lugarLivre } from './core.js';
import { petCalor } from './bots.js';

const RATE = {
  o2Down: 100 / 170, o2Up: 14,
  food: 100 / 720, water: 100 / 540,
  cold: 100 / 140, warm: 3,
};

export function weatherTick(s, dt) {
  const w = s.weather;
  const t = s.time;
  w.wind = Math.max(0.05, Math.min(1, 0.5 + 0.3 * Math.sin(t / 47) + 0.18 * Math.sin(t / 13.3 + 1.7) + (w.phase === 'ativa' ? 0.35 : 0)));
  w.pt += dt;
  if (w.phase === 'calmo') {
    w.dust = Math.max(0, w.dust - dt * 0.02);
    if (t >= w.next) { w.phase = 'aviso'; w.pt = 0; pushLog(s, 'alerta', 'VESTA: Tempestade de poeira chegando em 1 minuto. Carregue as baterias!'); }
  } else if (w.phase === 'aviso') {
    w.dust = Math.min(0.25, w.dust + dt * 0.004);
    if (w.pt >= 60) { w.phase = 'ativa'; w.pt = 0; }
  } else if (w.phase === 'ativa') {
    w.dust = Math.min(0.9, w.dust + dt * 0.03);
    if (w.pt >= 100) {
      w.phase = 'calmo'; w.pt = 0;
      w.next = t + DAY_SECONDS * (1.1 + rand(s) * 1.2);
      s.stats.storms++;
      pushLog(s, 'info', 'A tempestade passou.');
    }
  }
}

function zones(s, world) {
  const r = rt(s, world);
  const o2 = [], heat = [], heal = [];
  for (const b of Object.values(s.b)) {
    const d = BUILDINGS[b.type];
    const on = (r.sat[b.id] || 0) > 0.5 && !b.off;
    const c = bCenter(b);
    if (d.raioO2 && on) o2.push([c.x, c.z, d.raioO2 * nivelMul(b) * Math.min(1, 0.4 + 0.6 * r.sat[b.id])]);
    if (d.raioCalor && on) heat.push([c.x, c.z, d.raioCalor * nivelMul(b)]);
    if (b.type === 'habitat' && on) heal.push([c.x, c.z, 4]);
    if (b.type === 'capsula') heat.push([c.x, c.z, 3.2]);
  }
  return { o2, heat, heal };
}
const inside = (list, x, z) => list.some(([cx, cz, r]) => (cx - x) ** 2 + (cz - z) ** 2 <= r * r);

export function survivalTick(s, world, dt) {
  const z = zones(s, world);
  const cold = isDark(s) || s.weather.phase === 'ativa';
  const cap = s.b[s.capsule];
  const cc = cap ? bCenter(cap) : world.spawn;
  let capsuleUsed = false;
  for (const p of Object.values(s.players)) {
    if (!p.online) continue;
    // fabricação à mão
    if (p.craft.length) {
      const job = p.craft[0];
      const rc = RECIPES[job.r];
      job.t += dt;
      if (!rc) p.craft.shift();
      else if (job.t >= rc.t * 1.5) {
        for (const k in rc.out) invAdd(p.inv, k, rc.out[k]);
        p.craft.shift();
      }
    }
    if (p.health <= 0) {
      p.downT = (p.downT || 0) + dt;
      if (p.downT > 4) respawn(s, world, p);
      continue;
    }
    // ar
    let breath = inside(z.o2, p.x, p.z);
    if (!breath && s.capsuleO2 > 0 && (p.x - cc.x) ** 2 + (p.z - cc.z) ** 2 <= 16) { breath = true; capsuleUsed = true; }
    p.inAir = breath;
    p.o2 = breath ? Math.min(100, p.o2 + RATE.o2Up * dt) : Math.max(0, p.o2 - RATE.o2Down * dt);
    // fome e sede
    p.food = Math.max(0, p.food - RATE.food * dt);
    p.water = Math.max(0, p.water - RATE.water * dt);
    if (p.food < 35) autoEat(p);
    if (p.water < 35) autoDrink(p);
    // calor
    const warm = inside(z.heat, p.x, p.z);
    p.warm = warm;
    if (cold && !warm) p.heat = Math.max(0, p.heat - RATE.cold * dt * (s.weather.phase === 'ativa' ? 1.6 : 1) * petCalor(s, p));
    else p.heat = Math.min(100, p.heat + RATE.warm * dt);
    // saúde
    const bad = [p.o2, p.food, p.water, p.heat].some(v => v <= 0);
    if (bad) p.health = Math.max(0, p.health - 3 * dt);
    else if (Math.min(p.o2, p.food, p.water, p.heat) > 40) p.health = Math.min(100, p.health + (inside(z.heal, p.x, p.z) ? 4 : 0.35) * dt);
    if (p.health <= 0) {
      p.downT = 0; p.mortes = (p.mortes || 0) + 1;
      pushLog(s, 'alerta', `${p.nome} desmaiou! VESTA está trazendo de volta para a cápsula.`);
    }
  }
  // reserva da cápsula só gasta enquanto não existe oxigenador funcionando
  if (capsuleUsed) s.capsuleO2 = Math.max(0, s.capsuleO2 - dt);
  if (z.o2.length) s.capsuleO2 = Math.min(600, s.capsuleO2 + dt * 2);
}

function autoEat(p) {
  const order = ['racao', 'batata', 'frutavidro'];
  for (const k of order) if ((p.inv[k] || 0) > 0) { invAdd(p.inv, k, -1); p.food = Math.min(100, p.food + ITEMS[k].comida); if (ITEMS[k].agua) p.water = Math.min(100, p.water + ITEMS[k].agua); return; }
}
function autoDrink(p) {
  if ((p.inv.agua || 0) > 0) { invAdd(p.inv, 'agua', -1); p.water = Math.min(100, p.water + 35); return; }
  if ((p.inv.frutavidro || 0) > 0) { invAdd(p.inv, 'frutavidro', -1); p.water = Math.min(100, p.water + 25); p.food = Math.min(100, p.food + 15); }
}

function respawn(s, world, p) {
  const sp = world.spawn;
  const l = lugarLivre(s, world, sp.x + 2.2, sp.z + 0.5);
  p.x = l.x; p.z = l.z;
  p.health = 60; p.o2 = 100; p.heat = 80; p.food = Math.max(p.food, 40); p.water = Math.max(p.water, 40);
  p.downT = 0; p.respawned = (p.respawned || 0) + 1;
  // perde metade dos materiais brutos carregados
  for (const k in p.inv) if (ITEMS[k]?.cat === 'bruto') invAdd(p.inv, k, -Math.ceil(p.inv[k] / 2));
}

export function nightCounter(s) {
  const d = dayNumber(s);
  if (s._lastDay === undefined) s._lastDay = d;
  if (d > s._lastDay) { s.stats.nights++; s._lastDay = d; }
}
