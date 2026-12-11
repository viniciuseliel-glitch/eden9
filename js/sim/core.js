// Estado do jogo, dados de tempo de execução (não salvos), inventário, construção e ações.
// Sem three.js e sem DOM: roda no navegador e no servidor (minipc).
import {
  WORLD_SIZE, DAY_SECONDS, BUILDINGS, ITEMS, RECIPES, TECHS, START_UNLOCKED, START_INV,
  CABLE_RANGE, POLE_RANGE, REACH, MISSIONS, DEPOSITS, ALWAYS_TECH, MELHORIA, MAX_NIVEL, melhoriaCusto, nivelDe, nivelMul, capJazida,
} from '../data.js';
import { FLORA } from '../world.js';

export const STATE_VERSION = 1;
// funções de outros módulos da simulação (evita import circular); preenchidas em sim/index.js
export const HOOKS = {};
export const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // L, S, O, N (rot 0..3)
const PLAYER_COLORS = ['#ffb347', '#4dd2ff', '#ff6fa8', '#8dff6a', '#c58bff', '#ffe14d', '#ff7a4d', '#6affd5'];

// ---------------------------------------------------------------- estado
export function createState(seed, world) {
  const s = {
    v: STATE_VERSION, seed, time: 0, tick: 0, nextId: 1, rs: (seed * 2654435761) >>> 0,
    players: {}, b: {}, cables: [],
    unlocked: [...START_UNLOCKED], techs: [], dados: 0,
    mission: 0, stats: { produced: {}, gathered: {}, harvests: 0, ruins: [], storms: 0, cables: 0, nights: 0 },
    floraCut: {}, capsuleO2: 600,
    weather: { wind: 0.5, dust: 0, phase: 'calmo', pt: 0, next: DAY_SECONDS * 2.4 },
    log: [], logSeq: 0, ach: [], bots: {}, pets: {}, colonos: 0, terra: 0, meta: null, metaN: 0,
  };
  const sp = world.spawn;
  const cap = { id: s.nextId++, type: 'capsula', x: Math.floor(sp.x) - 1, y: Math.floor(sp.z) - 1, rot: 0, buf: {}, out: {} };
  s.b[cap.id] = cap;
  s.capsule = cap.id;
  pushLog(s, 'vesta', MISSIONS[0].falaInicio);
  return s;
}

export function rand(s) {
  let t = (s.rs = (s.rs + 0x6D2B79F5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function pushLog(s, kind, text, extra) {
  s.logSeq++;
  s.log.push({ n: s.logSeq, kind, text, t: s.time, ...(extra || {}) });
  if (s.log.length > 40) s.log.splice(0, s.log.length - 40);
}

// Hora do dia 0..1 (0 = meia-noite, 0.5 = meio-dia). Começa às 0.3 (manhã).
export function timeOfDay(s) { return (s.time / DAY_SECONDS + 0.3) % 1; }
export function dayNumber(s) { return Math.floor(s.time / DAY_SECONDS + 0.3) + 1; }
export function sunLevel(s) {
  const e = Math.sin((timeOfDay(s) - 0.25) * Math.PI * 2);
  return Math.max(0, Math.min(1, e * 1.4));
}
export function isDark(s) { return sunLevel(s) < 0.12 || s.weather.dust > 0.55; }
export function hasTech(s, t) { return ALWAYS_TECH.includes(t) || s.techs.includes(t); }

// ---------------------------------------------------------------- runtime (derivado, não salvo)
const RT = new WeakMap();
export function rt(s, world) {
  let r = RT.get(s);
  if (!r) {
    r = { occ: new Int32Array(WORLD_SIZE * WORLD_SIZE), netsDirty: true, nets: [], netOf: {}, sat: {}, meta: {} };
    for (const b of Object.values(s.b)) occupy(r, b, b.id);
    for (const b of Object.values(s.b)) r.meta[b.id] = computeMeta(s, world, b);
    RT.set(s, r);
  }
  return r;
}
export function resetRT(s) { RT.delete(s); }

function occupy(r, b, val) {
  const d = BUILDINGS[b.type];
  for (let y = b.y; y < b.y + d.h; y++) for (let x = b.x; x < b.x + d.w; x++) r.occ[y * WORLD_SIZE + x] = val;
}

// ---------------------------------------------------------------- jazidas que se esgotam
// s.jz[i] = quanto já foi tirado da célula i (só existe para células mexidas; save antigo = tudo cheio)
export function jazidaResto(s, world, i) {
  const d = world.deposit[i];
  if (!d || d === 7 || !DEPOSITS[d]?.item) return 0;
  return Math.max(0, capJazida(world.seed, i) - ((s.jz && s.jz[i]) || 0));
}
// tipo de jazida que ainda dá para coletar na célula (0 = nada ou esgotada; fenda 7 nunca acaba)
export function depositoEm(s, world, i) {
  const d = world.deposit[i];
  if (!d) return 0;
  if (d === 7) return 7;
  return jazidaResto(s, world, i) > 0 ? d : 0;
}
// tira n da célula; se esgotou, avisa as perfuratrizes em cima (recalcula o que elas veem)
export function extrair(s, world, i, n = 1) {
  if (!world.deposit[i] || world.deposit[i] === 7) return;
  const antes = jazidaResto(s, world, i);
  (s.jz ||= {})[i] = ((s.jz[i]) || 0) + n;
  if (antes > 0 && jazidaResto(s, world, i) <= 0) {
    const r = rt(s, world);
    r.jzVer = (r.jzVer || 0) + 1;
    const id = r.occ[i];
    if (id && s.b[id]) {
      r.meta[id] = computeMeta(s, world, s.b[id]);
      const b = s.b[id];
      if (b.type === 'perfuratriz' && r.meta[id].cells === 0) pushLog(s, 'alerta', `A jazida sob uma perfuratriz acabou. Ela só tira o resto, bem devagar: mude-a para outra jazida.`);
    }
  }
}

// meta: dados fixos calculados da posição (minério sob a perfuratriz etc.)
function computeMeta(s, world, b) {
  const d = BUILDINGS[b.type];
  const m = {};
  if (b.type === 'perfuratriz') {
    // cells = células com minério ainda; resid = células esgotadas do mesmo minério (rendem JAZIDA_RESIDUO)
    const cnt = {}, tot = {}, cel = {};
    for (let y = b.y; y < b.y + d.h; y++) for (let x = b.x; x < b.x + d.w; x++) {
      const i = y * WORLD_SIZE + x, dep = world.deposit[i];
      if (!dep || !DEPOSITS[dep].item) continue;
      tot[dep] = (tot[dep] || 0) + 1;
      if (jazidaResto(s, world, i) > 0) { cnt[dep] = (cnt[dep] || 0) + 1; (cel[dep] ||= []).push(i); }
    }
    let best = 0, n = -1;
    for (const k in tot) { const v = (cnt[k] || 0) * 10 + tot[k]; if (v > n) { n = v; best = +k; } }
    m.ore = best ? DEPOSITS[best].item : null;
    m.cells = best ? (cnt[best] || 0) : 0;
    m.resid = best ? tot[best] - m.cells : 0;
    m.lista = best ? (cel[best] || []) : [];
  }
  if (b.type === 'geotermico') {
    let n = 0;
    for (let y = b.y; y < b.y + d.h; y++) for (let x = b.x; x < b.x + d.w; x++) if (world.deposit[y * WORLD_SIZE + x] === 7) n++;
    m.cells = n;
  }
  return m;
}

export function bCenter(b) {
  const d = BUILDINGS[b.type];
  return { x: b.x + d.w / 2, z: b.y + d.h / 2 };
}

export function buildingAt(s, world, cx, cy) {
  if (cx < 0 || cy < 0 || cx >= WORLD_SIZE || cy >= WORLD_SIZE) return null;
  const id = rt(s, world).occ[cy * WORLD_SIZE + cx];
  return id ? s.b[id] : null;
}

// Jogador pode estar em (x,z)?
export function walkable(s, world, x, z) {
  const N = WORLD_SIZE;
  if (x < 3 || z < 3 || x > N - 3 || z > N - 3) return false;
  const cx = Math.floor(x), cy = Math.floor(z);
  if (world.blocked[cy * N + cx]) return false;
  const b = buildingAt(s, world, cx, cy);
  if (b && b.type !== 'esteira') return false;
  return true;
}

// Lugar livre mais perto de (x,z) para pôr um jogador: célula andável que não seja um buraco
// cercado por construções (precisa alcançar pelo menos 30 células andando). Base cresce em volta da cápsula.
export function lugarLivre(s, world, x, z) {
  const N = WORLD_SIZE, x0 = Math.floor(x), z0 = Math.floor(z);
  const livre = (cx, cy) => walkable(s, world, cx + 0.5, cy + 0.5) && buildingAt(s, world, cx, cy) == null;
  const aberto = (cx, cy) => {
    const visto = new Set([cy * N + cx]), fila = [[cx, cy]];
    while (fila.length && visto.size < 30) {
      const [ax, ay] = fila.shift();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const bx = ax + dx, by = ay + dy, k = by * N + bx;
        if (!visto.has(k) && livre(bx, by)) { visto.add(k); fila.push([bx, by]); }
      }
    }
    return visto.size >= 30;
  };
  if (walkable(s, world, x, z) && aberto(x0, z0)) return { x, z };
  for (let r = 1; r <= 40; r++) {
    let melhor = null, md = 1e9;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const cx = x0 + dx, cy = z0 + dy, d = dx * dx + dy * dy;
      if (d < md && livre(cx, cy) && aberto(cx, cy)) { md = d; melhor = { x: cx + 0.5, z: cy + 0.5 }; }
    }
    if (melhor) return melhor;
  }
  return { x, z };
}

// ---------------------------------------------------------------- jogadores
export function addPlayer(s, world, id, nome) {
  let p = s.players[id];
  if (!p) {
    const n = Object.keys(s.players).length;
    const sp = world.spawn;
    p = s.players[id] = {
      id, nome: String(nome || 'Kai').slice(0, 16), cor: PLAYER_COLORS[n % PLAYER_COLORS.length],
      x: sp.x + 2.2 + (n % 3) * 0.7, z: sp.z + 0.5 + Math.floor(n / 3) * 0.7, rot: 0,
      o2: 100, food: 85, water: 85, heat: 100, health: 100,
      inv: { ...START_INV }, craft: [], online: true, mortes: 0,
    };
    if (n > 0) pushLog(s, 'info', `${p.nome} pousou em Éden-9.`);
  } else {
    p.online = true;
    if (nome) p.nome = String(nome).slice(0, 16);
  }
  // nunca começar dentro de uma construção (alguém pode ter construído onde ele estava/nasce)
  const l = lugarLivre(s, world, p.x, p.z);
  if (l.x !== p.x || l.z !== p.z) { p.x = l.x; p.z = l.z; p.respawned = (p.respawned || 0) + 1; }
  return p;
}

// ---------------------------------------------------------------- inventário / base
export function invAdd(inv, item, n) { inv[item] = (inv[item] || 0) + n; if (inv[item] <= 0) delete inv[item]; }

// Armazéns + cápsula = estoque da base (compartilhado)
export function baseStores(s) {
  return Object.values(s.b).filter(b => b.type === 'armazem' || b.type === 'capsula' || b.type === 'hangar');
}
export function countAvailable(s, p, item) {
  let n = p ? (p.inv[item] || 0) : 0;
  for (const st of baseStores(s)) n += st.buf[item] || 0;
  return n;
}
export function canPay(s, p, cost) {
  for (const k in cost) if (countAvailable(s, p, k) < cost[k]) return false;
  return true;
}
export function pay(s, p, cost) {
  for (const k in cost) {
    let need = cost[k];
    const fromInv = Math.min(need, p.inv[k] || 0);
    invAdd(p.inv, k, -fromInv); need -= fromInv;
    for (const st of baseStores(s)) {
      if (need <= 0) break;
      const t = Math.min(need, st.buf[k] || 0);
      invAdd(st.buf, k, -t); need -= t;
    }
  }
}
export function storeTotal(b) { let t = 0; for (const k in b.buf) t += b.buf[k]; return t; }

// ---------------------------------------------------------------- construir
export function canPlace(s, world, type, x, y, rot = 0) {
  const d = BUILDINGS[type];
  if (!d || d.fixo) return { ok: false, msg: 'Construção inválida.' };
  if (!s.unlocked.includes(type)) return { ok: false, msg: 'Ainda não liberado.' };
  const N = WORLD_SIZE;
  if (x < 6 || y < 6 || x + d.w > N - 6 || y + d.h > N - 6) return { ok: false, msg: 'Fora da área construível.' };
  const r = rt(s, world);
  let depCells = 0, fendas = 0;
  for (let yy = y; yy < y + d.h; yy++) for (let xx = x; xx < x + d.w; xx++) {
    const i = yy * N + xx;
    if (r.occ[i]) return { ok: false, msg: 'Lugar ocupado.' };
    if (world.blocked[i]) return { ok: false, msg: 'Há ruínas aqui.' };
    const dep = world.deposit[i];
    if (dep === 7) fendas++; else if (dep) depCells++;
  }
  const ah = world.areaHeight(x, y, d.w, d.h);
  if (ah.max - ah.min > 1.0) return { ok: false, msg: 'Terreno muito inclinado.' };
  if (type === 'perfuratriz' && !depCells) return { ok: false, msg: 'Coloque sobre uma jazida.' };
  if (type === 'geotermico' && fendas < 2) return { ok: false, msg: 'Precisa ficar sobre uma fenda geotérmica.' };
  return { ok: true };
}

export function place(s, world, p, type, x, y, rot) {
  const c = canPlace(s, world, type, x, y, rot);
  if (!c.ok) return c;
  const d = BUILDINGS[type];
  if (!canPay(s, p, d.cost)) return { ok: false, msg: 'Faltam materiais.' };
  pay(s, p, d.cost);
  const b = { id: s.nextId++, type, x, y, rot: rot & 3, buf: {}, out: {} };
  if (type === 'esteira') b.items = [];
  if (type === 'bateria') b.charge = 0;
  if (type === 'montadora') b.recipe = 'm_placa';
  if (type === 'gerador_bio') b.fuel = 0;
  s.b[b.id] = b;
  const r = rt(s, world);
  occupy(r, b, b.id);
  r.meta[b.id] = computeMeta(s, world, b);
  r.netsDirty = true;
  // corta a flora embaixo
  for (let yy = y; yy < y + d.h; yy++) for (let xx = x; xx < x + d.w; xx++) {
    const i = yy * WORLD_SIZE + xx;
    if (world.floraAt[i] >= 0) s.floraCut[i] = -1; // -1 = não renasce (construção em cima)
  }
  return { ok: true, id: b.id };
}

export function removeBuilding(s, world, p, id) {
  const b = s.b[id];
  if (!b) return { ok: false, msg: 'Não existe.' };
  const d = BUILDINGS[b.type];
  if (d.fixo) return { ok: false, msg: 'A cápsula fica.' };
  for (const k in d.cost) invAdd(p.inv, k, d.cost[k]);
  if (b.type === 'hangar') HOOKS.removerHangar?.(s, p, id);
  for (const k in b.buf) invAdd(p.inv, k, b.buf[k]);
  for (const k in b.out) invAdd(p.inv, k, b.out[k]);
  if (b.items) for (const it of b.items) invAdd(p.inv, it.i, 1);
  for (let i = s.cables.length - 1; i >= 0; i--) {
    const c = s.cables[i];
    if (c.a === id || c.b === id) { invAdd(p.inv, 'fio', cableCost(s, c.a, c.b)); s.cables.splice(i, 1); }
  }
  const r = rt(s, world);
  occupy(r, b, 0);
  delete r.meta[id];
  delete s.b[id];
  r.netsDirty = true;
  // flora volta a poder nascer
  for (let yy = b.y; yy < b.y + d.h; yy++) for (let xx = b.x; xx < b.x + d.w; xx++) {
    const i = yy * WORLD_SIZE + xx;
    if (s.floraCut[i] === -1) s.floraCut[i] = s.time + 240;
  }
  return { ok: true };
}

// ---------------------------------------------------------------- cabos
export function cableRange(s, a, b) {
  return (s.b[a]?.type === 'poste' || s.b[b]?.type === 'poste') ? POLE_RANGE : CABLE_RANGE;
}
export function cableDist(s, a, b) {
  const ca = bCenter(s.b[a]), cb = bCenter(s.b[b]);
  return Math.hypot(ca.x - cb.x, ca.z - cb.z);
}
export function cableCost(s, a, b) { return Math.max(1, Math.ceil(cableDist(s, a, b) / 5)); }

export function canCable(s, a, b) {
  const A = s.b[a], B = s.b[b];
  if (!A || !B || a === b) return { ok: false, msg: 'Escolha duas construções.' };
  if (!BUILDINGS[A.type].conn || !BUILDINGS[B.type].conn) return { ok: false, msg: 'Essa construção não tem conector.' };
  if (s.cables.some(c => (c.a === a && c.b === b) || (c.a === b && c.b === a))) return { ok: false, msg: 'Já estão ligadas.' };
  const dist = cableDist(s, a, b), range = cableRange(s, a, b);
  if (dist > range) return { ok: false, msg: `Longe demais (${dist.toFixed(0)} de ${range}). Use um poste.` };
  const lim = (t) => (t === 'poste' ? 8 : 5);
  const count = (id) => s.cables.filter(c => c.a === id || c.b === id).length;
  if (count(a) >= lim(A.type) || count(b) >= lim(B.type)) return { ok: false, msg: 'Conector cheio.' };
  return { ok: true, cost: { fio: cableCost(s, a, b) } };
}

// ---------------------------------------------------------------- ações do jogador (multiplayer: servidor aplica)
const GATHER_COOLDOWN = 0.3;

// opt.trust = ação já confirmada pelo servidor (cliente replicando): pula checagens de alcance e tempo
export function applyAction(s, world, pid, a, opt = {}) {
  const p = s.players[pid];
  if (!p || !a || typeof a.k !== 'string') return { ok: false, msg: 'Ação inválida.' };
  const num = (v) => (Number.isFinite(+v) ? Math.floor(+v) : -1);
  const near = (b, extra = 0) => {
    if (opt.trust) return true;
    const d = BUILDINGS[b.type];
    const dx = Math.max(b.x - p.x, 0, p.x - (b.x + d.w)), dz = Math.max(b.y - p.z, 0, p.z - (b.y + d.h));
    return Math.hypot(dx, dz) <= REACH + 2.5 + extra;
  };
  if (p.health <= 0 && !opt.trust) return { ok: false, msg: 'Você está desacordada(o).' };
  switch (a.k) {
    case 'build': {
      const type = String(a.type), x = num(a.x), y = num(a.y);
      if (!BUILDINGS[type]) return { ok: false, msg: 'Construção inválida.' };
      return place(s, world, p, type, x, y, num(a.rot) & 3);
    }
    case 'belts': {
      if (!Array.isArray(a.cells) || a.cells.length > 64) return { ok: false, msg: 'Inválido.' };
      let n = 0, last = null;
      for (const c of a.cells) {
        if (!Array.isArray(c)) continue;
        const r = place(s, world, p, 'esteira', num(c[0]), num(c[1]), num(c[2]) & 3);
        if (r.ok) n++; else last = r.msg;
      }
      return n ? { ok: true, n } : { ok: false, msg: last || 'Nada construído.' };
    }
    case 'rm': return removeBuilding(s, world, p, num(a.id));
    case 'rot': {
      const b = s.b[num(a.id)];
      if (!b || BUILDINGS[b.type].fixo) return { ok: false, msg: 'Não dá para girar.' };
      b.rot = (b.rot + 1) & 3;
      return { ok: true };
    }
    case 'cable': {
      const ia = num(a.a), ib = num(a.b);
      const c = canCable(s, ia, ib);
      if (!c.ok) return c;
      if (!canPay(s, p, c.cost)) return { ok: false, msg: `Precisa de ${c.cost.fio} fio(s) de cobre.` };
      pay(s, p, c.cost);
      s.cables.push({ a: ia, b: ib });
      s.stats.cables++;
      rt(s, world).netsDirty = true;
      return { ok: true };
    }
    case 'uncable': {
      const ia = num(a.a), ib = num(a.b);
      const i = s.cables.findIndex(c => (c.a === ia && c.b === ib) || (c.a === ib && c.b === ia));
      if (i < 0) return { ok: false, msg: 'Cabo não encontrado.' };
      invAdd(p.inv, 'fio', cableCost(s, ia, ib));
      s.cables.splice(i, 1);
      rt(s, world).netsDirty = true;
      return { ok: true };
    }
    case 'gather': {
      const x = num(a.x), y = num(a.y);
      if (x < 0 || y < 0 || x >= WORLD_SIZE || y >= WORLD_SIZE) return { ok: false };
      if (!opt.trust && Math.hypot(x + 0.5 - p.x, y + 0.5 - p.z) > REACH + 1.2) return { ok: false, msg: 'Chegue mais perto.' };
      if (!opt.trust && p.lastGather && s.time - p.lastGather < GATHER_COOLDOWN) return { ok: false, quiet: true };
      p.lastGather = s.time;
      const i = y * WORLD_SIZE + x;
      const fi = world.floraAt[i];
      if (fi >= 0 && !(i in s.floraCut)) {
        const f = FLORA[world.flora[fi].t];
        const n = f.n;
        invAdd(p.inv, f.item, n);
        s.stats.gathered[f.item] = (s.stats.gathered[f.item] || 0) + n;
        if (f.semente && rand(s) < 0.35) invAdd(p.inv, f.semente, 1);
        if (rand(s) < 0.08) invAdd(p.inv, 'sem_fruta', 1);
        if (world.flora[fi].t === 0 && rand(s) < 0.04) { invAdd(p.inv, 'ovo_lumi', 1); pushLog(s, 'info', `${p.nome} achou um Ovo de Lumi brilhando no pântano!`); }
        s.floraCut[i] = s.time + 300 + rand(s) * 200;
        return { ok: true, got: { [f.item]: n }, flora: true };
      }
      const dep = world.deposit[i];
      if (dep && DEPOSITS[dep].item && !rt(s, world).occ[i]) {
        if (!depositoEm(s, world, i)) return { ok: false, msg: 'Esta jazida se esgotou. Procure outra.' };
        const it = DEPOSITS[dep].item;
        extrair(s, world, i, 1);
        invAdd(p.inv, it, 1);
        s.stats.gathered[it] = (s.stats.gathered[it] || 0) + 1;
        return { ok: true, got: { [it]: 1 } };
      }
      return { ok: false, msg: 'Nada para coletar aqui.' };
    }
    case 'craft': {
      const r = RECIPES[a.r];
      if (!r || !r.mao) return { ok: false, msg: 'Não dá para fazer à mão.' };
      if (r.tech && !hasTech(s, r.tech)) return { ok: false, msg: 'Precisa pesquisar.' };
      const n = Math.max(1, Math.min(10, num(a.n) || 1));
      if (p.craft.length >= 20) return { ok: false, msg: 'Fila cheia.' };
      let made = 0;
      for (let i = 0; i < n; i++) {
        if (!canPay(s, p, r.in)) break;
        pay(s, p, r.in);
        p.craft.push({ r: a.r, t: 0 });
        made++;
      }
      return made ? { ok: true, n: made } : { ok: false, msg: 'Faltam materiais.' };
    }
    case 'recipe': {
      const b = s.b[num(a.id)], r = RECIPES[a.r];
      if (!b || !r || r.maq !== b.type) return { ok: false, msg: 'Receita inválida.' };
      if (r.tech && !hasTech(s, r.tech)) return { ok: false, msg: 'Precisa pesquisar.' };
      if (b.recipe !== a.r) {
        for (const k in b.buf) invAdd(p.inv, k, b.buf[k]);
        b.buf = {}; b.cur = null; b.prog = 0; b.recipe = a.r;
      }
      return { ok: true };
    }
    case 'take': {
      const b = s.b[num(a.id)];
      if (!b) return { ok: false };
      if (!near(b)) return { ok: false, msg: 'Chegue mais perto.' };
      const got = {};
      const src = (b.type === 'armazem' || b.type === 'capsula' || b.type === 'hangar') ? b.buf : b.out;
      if (a.item) {
        const it = String(a.item);
        const n = Math.min(src[it] || 0, Math.max(1, num(a.n) || 9999));
        if (n > 0) { invAdd(src, it, -n); invAdd(p.inv, it, n); got[it] = n; }
      } else {
        for (const k in src) { invAdd(p.inv, k, src[k]); got[k] = src[k]; }
        for (const k in got) delete src[k];
      }
      return { ok: true, got };
    }
    case 'put': {
      const b = s.b[num(a.id)];
      const it = String(a.item || '');
      if (!b || !ITEMS[it]) return { ok: false };
      if (!near(b)) return { ok: false, msg: 'Chegue mais perto.' };
      let n = Math.min(p.inv[it] || 0, Math.max(1, num(a.n) || 1));
      let moved = 0;
      while (n-- > 0 && accepts(s, b, it, true)) { insert(s, b, it); invAdd(p.inv, it, -1); moved++; }
      return moved ? { ok: true, n: moved } : { ok: false, msg: 'Não aceita isso.' };
    }
    case 'research': {
      const t = TECHS[a.tech];
      if (!t || s.techs.includes(a.tech)) return { ok: false, msg: 'Inválido.' };
      if (!Object.values(s.b).some(b => b.type === 'laboratorio')) return { ok: false, msg: 'Construa um Laboratório.' };
      if ((t.req || []).some(r => !hasTech(s, r))) return { ok: false, msg: 'Pesquise os requisitos antes.' };
      if (s.dados < t.custo) return { ok: false, msg: `Faltam dados (${Math.floor(s.dados)}/${t.custo}).` };
      s.dados -= t.custo;
      s.techs.push(a.tech);
      for (const u of t.libera || []) if (!s.unlocked.includes(u)) s.unlocked.push(u);
      pushLog(s, 'info', `${p.nome} pesquisou: ${t.nome}.`);
      return { ok: true };
    }
    case 'eat': {
      const it = String(a.item || '');
      const d = ITEMS[it];
      if (!d || !(p.inv[it] > 0)) return { ok: false };
      if (it === 'medkit') { p.health = Math.min(100, p.health + 60); invAdd(p.inv, it, -1); return { ok: true }; }
      if (it === 'agua') { p.water = Math.min(100, p.water + 35); invAdd(p.inv, it, -1); return { ok: true }; }
      if (!d.comida) return { ok: false, msg: 'Isso não se come.' };
      p.food = Math.min(100, p.food + d.comida);
      if (d.agua) p.water = Math.min(100, p.water + d.agua);
      invAdd(p.inv, it, -1);
      return { ok: true };
    }
    case 'toggle': {
      const b = s.b[num(a.id)];
      if (!b) return { ok: false };
      b.off = !b.off;
      rt(s, world).netsDirty = true;
      return { ok: true };
    }
    case 'bot_criar': return HOOKS.criarBot(s, world, p, num(a.h), String(a.tipo));
    case 'bot_up': return HOOKS.upgradeBot(s, p, num(a.id), String(a.attr));
    case 'melhorar': {
      const b = s.b[num(a.id)];
      if (!b || !MELHORIA[b.type]) return { ok: false, msg: 'Esta construção não tem melhoria.' };
      const L = nivelDe(b);
      if (L >= MAX_NIVEL) return { ok: false, msg: 'Já está no nível máximo.' };
      const cost = melhoriaCusto(b.type, L);
      if (!canPay(s, p, cost)) return { ok: false, msg: 'Faltam materiais.' };
      pay(s, p, cost);
      b.nv = L + 1;
      s.stats.melhorias = (s.stats.melhorias || 0) + 1;
      if (b.nv === MAX_NIVEL) pushLog(s, 'info', `${p.nome} levou ${BUILDINGS[b.type].nome} ao nível máximo.`);
      return { ok: true, nv: b.nv };
    }
    case 'filtro': {
      const b = s.b[num(a.id)];
      if (!b || b.type !== 'descarregador') return { ok: false };
      b.filtro = a.item && ITEMS[a.item] ? String(a.item) : null;
      return { ok: true };
    }
    case 'bot_filtro': {
      const b = s.bots?.[num(a.id)];
      if (!b || b.tipo !== 'coletor') return { ok: false };
      b.filtro = a.item && ITEMS[a.item] ? String(a.item) : null;
      return { ok: true };
    }
    case 'pet_adotar': return HOOKS.adotarPet(s, world, p);
    case 'pet_up': return HOOKS.upgradePet(s, p, String(a.attr));
    case 'pet_nome': {
      const pet = s.pets?.[p.id];
      if (!pet) return { ok: false };
      pet.nome = String(a.nome || 'Lumi').replace(/[<>]/g, '').slice(0, 14) || 'Lumi';
      return { ok: true };
    }
    case 'drop': { // jogar fora (lixo)
      const it = String(a.item || '');
      const n = Math.min(p.inv[it] || 0, Math.max(1, num(a.n) || 1));
      invAdd(p.inv, it, -n);
      return { ok: true };
    }
  }
  return { ok: false, msg: 'Ação desconhecida.' };
}

// ---------------------------------------------------------------- aceitar itens (esteiras, jogador)
const FUELS = { biomassa: 20, carbono: 45 };
export { FUELS };

export function accepts(s, b, item, byHand = false) {
  switch (b.type) {
    case 'armazem': return storeTotal(b) < BUILDINGS.armazem.capacidade * nivelMul(b);
    case 'hangar': return storeTotal(b) < BUILDINGS.hangar.capacidade;
    case 'capsula': return storeTotal(b) < 300;
    case 'divisor': return storeTotal(b) < 2;
    case 'fundicao': {
      const ok = Object.values(RECIPES).some(r => r.maq === 'fundicao' && (!r.tech || hasTech(s, r.tech)) && r.in[item]);
      return ok && (b.buf[item] || 0) < 12;
    }
    case 'purificador': return item === 'gelo' && (b.buf.gelo || 0) < 12;
    case 'montadora': {
      const r = RECIPES[b.recipe];
      return !!(r && r.in[item]) && (b.buf[item] || 0) < r.in[item] * 3 + 2;
    }
    case 'gerador_bio': return !!FUELS[item] && (b.buf[item] || 0) < 12;
    case 'laboratorio': return item === 'circuito' && (b.buf.circuito || 0) < 12;
    case 'canteiro': {
      if (item === 'agua') return (b.buf.agua || 0) < 12;
      if (ITEMS[item]?.cultura) return (b.buf[item] || 0) < (byHand ? 10 : 4);
      return false;
    }
    case 'antena': return false;
  }
  return false;
}
export function insert(s, b, item) { invAdd(b.buf, item, 1); }
