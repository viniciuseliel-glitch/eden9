// Ajudantes: drones (moram num hangar) e pets (seguem o dono). Tudo determinístico e serializável.
import { BUILDINGS, BOTS, ITEMS, DEPOSITS, WORLD_SIZE, MAX_NIVEL, botUpgradeCost, petUpgradeCost, nivelMul } from '../data.js';
import { FLORA } from '../world.js';
import { rt, bCenter, invAdd, accepts, insert, storeTotal, baseStores, countAvailable, canPay, pay, rand, pushLog, depositoEm, extrair } from './core.js';
import { outCount } from './power.js';

export const MAX_BOTS_HANGAR = 3;
const COLETA = new Set(['perfuratriz', 'fundicao', 'purificador', 'montadora']);
const ABASTECE = new Set(['fundicao', 'montadora', 'purificador', 'gerador_bio', 'laboratorio']);

const lvMul = (l) => 0.6 + 0.4 * l;
export const botSpeed = (b) => 2.4 + 0.9 * b.lv.vel;
export const botCap = (b) => 3 + 2 * b.lv.carga;
export const botRange = (b) => 5 + 3 * b.lv.alcance;

function cargaTotal(b) { let t = 0; for (const k in b.carga) t += b.carga[k]; return t; }

export function ensureHelpers(s) { s.bots ||= {}; s.pets ||= {}; }

// ------------------------------------------------------------------ ações
export function criarBot(s, world, p, hid, tipo) {
  const h = s.b[hid];
  if (!h || h.type !== 'hangar') return { ok: false, msg: 'Escolha um hangar.' };
  if (!BOTS[tipo]) return { ok: false, msg: 'Drone inválido.' };
  if (Object.values(s.bots).filter(b => b.h === hid).length >= MAX_BOTS_HANGAR) return { ok: false, msg: `Hangar cheio (máx. ${MAX_BOTS_HANGAR}).` };
  if (!canPay(s, p, BOTS[tipo].cost)) return { ok: false, msg: 'Faltam materiais.' };
  pay(s, p, BOTS[tipo].cost);
  const c = bCenter(h);
  const id = s.nextId++;
  s.bots[id] = { id, tipo, h: hid, x: c.x, z: c.z, lv: { vel: 1, carga: 1, alcance: 1, bateria: 1 }, carga: {}, est: 'casa', alvo: null, bat: 100, t: 0, filtro: null };
  return { ok: true, id };
}

export function upgradeBot(s, p, id, attr) {
  const b = s.bots[id];
  if (!b || !(attr in b.lv)) return { ok: false, msg: 'Inválido.' };
  const L = b.lv[attr];
  if (L >= MAX_NIVEL) return { ok: false, msg: 'Já está no máximo.' };
  const cost = botUpgradeCost(L);
  if (!canPay(s, p, cost)) return { ok: false, msg: 'Faltam materiais.' };
  pay(s, p, cost);
  b.lv[attr] = L + 1;
  return { ok: true };
}

export function adotarPet(s, world, p) {
  if (s.pets[p.id]) return { ok: false, msg: 'Você já tem um Lumi.' };
  if (!(p.inv.ovo_lumi > 0)) {
    // o ovo pode estar na cápsula/armazém da base
    if (countAvailable(s, p, 'ovo_lumi') < 1) return { ok: false, msg: 'Você precisa de um Ovo de Lumi.' };
  }
  pay(s, p, { ovo_lumi: 1 });
  s.pets[p.id] = { tipo: 'lumi', nome: 'Lumi', x: p.x + 0.8, z: p.z + 0.6, rot: 0, lv: { luz: 1, faro: 1, calor: 1 }, t: 0, feliz: 0, mv: false };
  pushLog(s, 'info', `Um Lumi saiu do ovo e escolheu ${p.nome}!`);
  return { ok: true };
}

export function upgradePet(s, p, attr) {
  const pet = s.pets[p.id];
  if (!pet || !(attr in pet.lv)) return { ok: false, msg: 'Inválido.' };
  const L = pet.lv[attr];
  if (L >= MAX_NIVEL) return { ok: false, msg: 'Já está no máximo.' };
  const cost = petUpgradeCost(L);
  if (!canPay(s, p, cost)) return { ok: false, msg: 'Faltam itens (o Lumi come plantas e cristais).' };
  pay(s, p, cost);
  pet.lv[attr] = L + 1;
  pet.feliz = 2.5;
  return { ok: true };
}

// quando o hangar é desmontado, os drones voltam como materiais
export function removerBotsDoHangar(s, p, hid) {
  for (const b of Object.values(s.bots)) {
    if (b.h !== hid) continue;
    for (const k in BOTS[b.tipo].cost) invAdd(p.inv, k, BOTS[b.tipo].cost[k]);
    for (const k in b.carga) invAdd(p.inv, k, b.carga[k]);
    delete s.bots[b.id];
  }
}

// ------------------------------------------------------------------ estoques
function guardar(s, h, item, n) {
  // no hangar primeiro, depois nos armazéns/cápsula
  let left = n;
  const cap = BUILDINGS.hangar.capacidade;
  if (h) { const t = Math.min(left, cap - storeTotal(h)); if (t > 0) { invAdd(h.buf, item, t); left -= t; } }
  for (const st of baseStores(s)) {
    if (left <= 0) break;
    const lim = st.type === 'capsula' ? 300 : (BUILDINGS[st.type].capacidade || 300) * nivelMul(st);
    const t = Math.min(left, lim - storeTotal(st));
    if (t > 0) { invAdd(st.buf, item, t); left -= t; }
  }
  return n - left;
}
function retirar(s, item, n) {
  let need = n, got = 0;
  for (const st of baseStores(s)) {
    if (need <= 0) break;
    const t = Math.min(need, st.buf[item] || 0);
    if (t > 0) { invAdd(st.buf, item, -t); need -= t; got += t; }
  }
  return got;
}
function estoque(s, item) { return countAvailable(s, null, item); }

// ------------------------------------------------------------------ decisões
function reservados(s, self) {
  const set = new Set();
  for (const b of Object.values(s.bots)) if (b !== self && b.alvo) set.add(b.alvo.cell ?? ('b' + b.alvo.b));
  return set;
}

function acharRecurso(s, world, bot, hc) {
  const R = botRange(bot), N = WORLD_SIZE, occ = rt(s, world).occ;
  const res = reservados(s, bot);
  let best = null, bd = Infinity;
  for (let y = Math.max(0, Math.floor(hc.z - R)); y <= Math.min(N - 1, hc.z + R); y++) {
    for (let x = Math.max(0, Math.floor(hc.x - R)); x <= Math.min(N - 1, hc.x + R); x++) {
      const i = y * N + x;
      if (occ[i] || res.has(i)) continue;
      const d = Math.hypot(x + 0.5 - hc.x, y + 0.5 - hc.z);
      if (d > R) continue;
      let item = null;
      const fi = world.floraAt[i];
      if (fi >= 0 && !(i in s.floraCut)) item = FLORA[world.flora[fi].t].item;
      else if (world.deposit[i] && DEPOSITS[world.deposit[i]].item && depositoEm(s, world, i)) item = DEPOSITS[world.deposit[i]].item;
      if (!item) continue;
      if (bot.filtro && item !== bot.filtro) continue;
      if (d < bd) { bd = d; best = { cell: i, x: x + 0.5, z: y + 0.5, item }; }
    }
  }
  return best;
}

// O entregador nunca deixa o estoque da base abaixo disto (sobra material para o jogador construir)
const RESERVA = 12, RESERVA_CANTEIRO = 2;
const reservaDe = (b) => (b.type === 'canteiro' ? RESERVA_CANTEIRO : RESERVA);

function acharTarefaLogistica(s, world, bot, hc, tipos, jardim) {
  const R = botRange(bot);
  const res = reservados(s, bot);
  const cand = [];
  for (const b of Object.values(s.b)) {
    if (!tipos.has(b.type) || res.has('b' + b.id)) continue;
    const c = bCenter(b);
    const d = Math.hypot(c.x - hc.x, c.z - hc.z);
    if (d > R) continue;
    // recolher produção
    const out = outCount(b);
    if (out >= (jardim ? 1 : 3)) cand.push({ pri: out + 2, b, c, modo: 'recolher' });
    // abastecer
    let item = null;
    if (b.type === 'canteiro') {
      if ((b.buf.agua || 0) < 3 && estoque(s, 'agua') > RESERVA_CANTEIRO) item = 'agua';
      else if (!b.crop && !Object.keys(b.buf).some(k => ITEMS[k]?.cultura)) {
        item = ['sem_batata', 'sem_fruta', 'sem_alga'].find(k => estoque(s, k) > RESERVA_CANTEIRO) || null;
      }
    } else if (!b.off) {
      let menor = Infinity;
      for (const k in ITEMS) {
        if (!accepts(s, b, k)) continue;
        if (estoque(s, k) <= RESERVA) continue;
        const tem = b.buf[k] || 0;
        if (tem < 4 && tem < menor) { menor = tem; item = k; }
      }
    }
    if (item) cand.push({ pri: 5 - Math.min(4, b.buf[item] || 0), b, c, modo: 'abastecer', item });
  }
  if (!cand.length) return null;
  bot.rr = (bot.rr || 0) + 1;
  cand.sort((a, b2) => b2.pri - a.pri);
  // alterna entre o mais urgente e o próximo para não ficar preso numa máquina só
  return cand[Math.min(cand.length - 1, bot.rr % 2)];
}

// ------------------------------------------------------------------ tick
export function botsTick(s, world, dt) {
  ensureHelpers(s);
  const r = rt(s, world);
  for (const bot of Object.values(s.bots)) {
    const h = s.b[bot.h];
    if (!h) { delete s.bots[bot.id]; continue; }
    const hc = bCenter(h);
    const sat = r.sat[h.id] || 0;
    const sp = botSpeed(bot) * dt;
    const moveTo = (tx, tz) => {
      const dx = tx - bot.x, dz = tz - bot.z, d = Math.hypot(dx, dz);
      if (d <= sp) { bot.x = tx; bot.z = tz; return true; }
      bot.x += dx / d * sp; bot.z += dz / d * sp; bot.rot = Math.atan2(dx, dz);
      return false;
    };
    if (bot.est !== 'casa') bot.bat = Math.max(0, bot.bat - dt * 1.1 / lvMul(bot.lv.bateria));
    if (bot.est !== 'casa' && bot.est !== 'volta' && bot.bat < 12) { bot.est = 'volta'; bot.alvo = null; }

    switch (bot.est) {
      case 'casa': {
        if (sat > 0.3) bot.bat = Math.min(100, bot.bat + dt * 12 * sat);
        moveTo(hc.x, hc.z);
        // descarrega
        if (cargaTotal(bot)) {
          for (const k in bot.carga) { const g = guardar(s, h, k, bot.carga[k]); invAdd(bot.carga, k, -g); }
        }
        bot.t += dt;
        if (bot.bat < 45 || cargaTotal(bot) || h.off || bot.t < 0.6) break;
        bot.t = 0;
        if (bot.tipo === 'coletor') {
          const alvo = acharRecurso(s, world, bot, hc);
          if (alvo) { bot.alvo = alvo; bot.est = 'ir'; }
        } else {
          const tipos = bot.tipo === 'jardineiro' ? new Set(['canteiro']) : new Set([...COLETA, ...ABASTECE]);
          const tarefa = acharTarefaLogistica(s, world, bot, hc, tipos, bot.tipo === 'jardineiro');
          if (tarefa) {
            if (tarefa.modo === 'abastecer') {
              const want = Math.min(botCap(bot), tarefa.b.type === 'canteiro' && tarefa.item !== 'agua' ? 1 : 8,
                Math.max(0, estoque(s, tarefa.item) - reservaDe(tarefa.b)));
              const got = retirar(s, tarefa.item, want);
              if (got) invAdd(bot.carga, tarefa.item, got);
            }
            bot.alvo = { b: tarefa.b.id, x: tarefa.c.x, z: tarefa.c.z, modo: tarefa.modo };
            bot.est = 'ir';
          }
        }
        break;
      }
      case 'ir': {
        const a = bot.alvo;
        if (!a || (a.b && !s.b[a.b])) { bot.est = 'volta'; bot.alvo = null; break; }
        if (moveTo(a.x, a.z)) { bot.est = 'trab'; bot.t = 0; }
        break;
      }
      case 'trab': {
        const a = bot.alvo;
        bot.t += dt * lvMul(bot.lv.vel);
        if (bot.tipo === 'coletor') {
          const fi = world.floraAt[a.cell];
          const flora = fi >= 0;
          if (flora && (a.cell in s.floraCut)) { bot.est = 'volta'; bot.alvo = null; break; }
          if (bot.t >= 1.5) {
            bot.t = 0;
            if (flora) {
              const f = FLORA[world.flora[fi].t];
              invAdd(bot.carga, f.item, f.n);
              s.stats.gathered[f.item] = (s.stats.gathered[f.item] || 0) + f.n;
              s.floraCut[a.cell] = s.time + 300 + rand(s) * 200;
              bot.est = cargaTotal(bot) >= botCap(bot) - 1 ? 'volta' : 'casa_busca';
            } else if (!depositoEm(s, world, a.cell)) {
              bot.est = 'casa_busca'; // esgotou enquanto ele trabalhava: procura outra
            } else {
              extrair(s, world, a.cell, 1);
              invAdd(bot.carga, a.item, 1);
              s.stats.gathered[a.item] = (s.stats.gathered[a.item] || 0) + 1;
              if (cargaTotal(bot) >= botCap(bot)) bot.est = 'volta';
            }
            if (bot.est !== 'trab') bot.alvo = null;
          }
        } else {
          if (bot.t < 1) break;
          const b = s.b[a.b];
          if (b) {
            if (a.modo === 'recolher') {
              let espaco = botCap(bot) - cargaTotal(bot);
              for (const k of Object.keys(b.out)) {
                if (espaco <= 0) break;
                const t = Math.min(espaco, b.out[k]);
                invAdd(b.out, k, -t); invAdd(bot.carga, k, t); espaco -= t;
              }
            } else {
              for (const k of Object.keys(bot.carga)) {
                while ((bot.carga[k] || 0) > 0 && accepts(s, b, k, true)) { insert(s, b, k); invAdd(bot.carga, k, -1); }
              }
            }
          }
          bot.est = 'volta'; bot.alvo = null;
        }
        break;
      }
      case 'casa_busca': { // coletor: depois de cortar uma planta, procura outra perto antes de voltar
        const alvo = bot.bat > 30 ? acharRecurso(s, world, bot, hc) : null;
        if (alvo) { bot.alvo = alvo; bot.est = 'ir'; } else bot.est = 'volta';
        break;
      }
      case 'volta': {
        if (moveTo(hc.x, hc.z)) { bot.est = 'casa'; bot.t = 0; }
        break;
      }
    }
  }
  // pets
  for (const [pid, pet] of Object.entries(s.pets)) {
    const p = s.players[pid];
    if (!p || !p.online) continue;
    pet.feliz = Math.max(0, (pet.feliz || 0) - dt);
    // segue um pouco atrás e ao lado do dono
    const ang = (p.rot || 0) + Math.PI * 0.75;
    const tx = p.x + Math.sin(ang) * 1.1, tz = p.z + Math.cos(ang) * 1.1;
    const dx = tx - pet.x, dz = tz - pet.z, d = Math.hypot(dx, dz);
    if (d > 12) { pet.x = tx; pet.z = tz; }
    else if (d > 0.15) {
      const v = Math.min(d, Math.min(8, 1 + d * 2.2) * dt);
      pet.x += dx / d * v; pet.z += dz / d * v; pet.rot = Math.atan2(dx, dz);
    }
    pet.mv = d > 0.3;
    // faro: de tempos em tempos acha algo para o dono
    pet.t = (pet.t || 0) + dt;
    if (p.health > 0 && pet.t >= 110 / lvMul(pet.lv.faro)) {
      pet.t = 0;
      const x = rand(s);
      let item, n;
      if (pet.lv.faro >= 3 && x < 0.12) { item = 'cristal'; n = 1; }
      else if (x < 0.45) { item = 'biomassa'; n = 3; }
      else if (x < 0.65) { item = 'quartzo'; n = 2; }
      else if (x < 0.85) { item = ['sem_batata', 'sem_alga', 'sem_fruta'][Math.floor(rand(s) * 3)]; n = 1; }
      else { item = 'ferro_min'; n = 3; }
      invAdd(p.inv, item, n);
      pet.feliz = 2.5;
      pushLog(s, 'pet', `${pet.nome} farejou ${n} ${ITEMS[item].nome} para ${p.nome}!`, { por: p.id });
    }
  }
}

// multiplicador do frio para o dono do pet (calor do Lumi)
export function petCalor(s, p) {
  const pet = s.pets?.[p.id];
  if (!pet) return 1;
  if ((pet.x - p.x) ** 2 + (pet.z - p.z) ** 2 > 9) return 1;
  return Math.max(0.2, 1 - 0.16 * pet.lv.calor);
}
