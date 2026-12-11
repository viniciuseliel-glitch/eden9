// Simulação da economia do ÉDEN-9 (sem navegador): um "jogador razoável" joga sozinho usando
// applyAction/step e medimos o tempo de jogo até cada missão (m1..m14) e as primeiras metas infinitas.
//   node eden9/tests/economia.mjs                 → sementes 1234, 77 e 4242, 10 metas
//   node eden9/tests/economia.mjs 5 --metas=15 -v → semente 5, 15 metas, com registro detalhado
//   -vv mostra cada ação; --vvde=90 liga o -vv só a partir do minuto 90; --horas=12 muda o limite de tempo de jogo
// Não é um teste de passa/falha rígido: imprime a tabela de ritmo e sai com 1 só se algum jogo travar.
import { generateWorld, FLORA } from '../js/world.js';
import * as sim from '../js/sim/index.js';
import { BUILDINGS, RECIPES, MISSIONS, TECHS, DEPOSITS, WORLD_SIZE, REACH, SIM_DT, BOTS } from '../js/data.js';

const args = process.argv.slice(2);
const SEEDS = args.filter(a => /^\d+$/.test(a)).map(Number);
if (!SEEDS.length) SEEDS.push(1234, 77, 4242);
const opt = (k, d) => { const a = args.find(x => x.startsWith('--' + k + '=')); return a ? +a.split('=')[1] : d; };
const METAS = opt('metas', 10), HORAS = opt('horas', 9);
const VV_DE = opt('vvde', 0) * 60;
const VV0 = args.includes('-vv');
let VV = VV0 && !VV_DE;
const VERBOSE = VV0 || args.includes('-v');

const N = WORLD_SIZE, PID = 'kai';
// ritmo humano no celular
const WALK = 4.6;          // células/s (o jogo anda 5.2; desconta curvas e desvios)
const GATHER_T = 0.45;     // s por coleta (segurar o botão dá 0.38)
const UI = { build: 6, cable: 3.5, put: 1.5, take: 1.5, craft: 1.5, recipe: 2.5, research: 4, bot: 4, toggle: 1.5 };
const LEARN = 10;          // s extras na primeira vez que constrói cada tipo (abrir menu, ler a dica)
const BRUTO = new Set(['ferro_min', 'cobre_min', 'quartzo', 'gelo', 'carbono', 'biomassa', 'cristal']);
const FUNDE = { ferro: 'f_ferro', cobre: 'f_cobre', silicio: 'f_silicio', aco: 'f_aco' };
const MAO = {};
for (const id in RECIPES) { const r = RECIPES[id]; if (r.mao) for (const k in r.out) MAO[k] ||= id; }
const MONTA = {};
for (const id in RECIPES) { const r = RECIPES[id]; if (r.maq === 'montadora') for (const k in r.out) MONTA[k] ||= id; }
const mult = (c, k) => { const o = {}; for (const i in c) o[i] = c[i] * k; return o; };

const JOGADOR = {};
function criarJogador(s, w, p, log) {
  const D = SIM_DT;
  const cap = s.b[s.capsule];
  const HUB = sim.bCenter(cap);
  const grid = new Set();
  const pilha = [];
  const learned = new Set();
  const linhas = [];
  const hub = {};
  const feito = {};
  let guarding = false, emManut = false, proxManut = 0, proxEnergia = 0;
  const avail = (it) => sim.countAvailable(s, p, it);
  const has = (cost) => sim.canPay(s, p, cost);
  const doTipo = (t) => Object.values(s.b).filter(b => b.type === t);
  const vivo = (id) => id != null && !!s.b[id];
  const dist = (b) => { const c = sim.bCenter(b); return Math.hypot(c.x - p.x, c.z - p.z); };

  // ------------------------------------------------------------ sobrevivência reflexa
  function zonas(kind) {
    const r = sim.rt(s, w), out = [];
    for (const b of Object.values(s.b)) {
      const d = BUILDINGS[b.type], on = (r.sat[b.id] || 0) > 0.5 && !b.off, c = sim.bCenter(b);
      if (kind === 'o2' && d.raioO2 && on) out.push([c.x, c.z, d.raioO2 * Math.min(1, 0.4 + 0.6 * r.sat[b.id])]);
      if (kind === 'heat' && d.raioCalor && on) out.push([c.x, c.z, d.raioCalor]);
    }
    if (kind === 'o2' && s.capsuleO2 > 0) out.push([HUB.x, HUB.z, 4]);
    if (kind === 'heat') out.push([HUB.x, HUB.z, 3.2]);
    return out;
  }
  function maisPerto(list) {
    let best = null, bd = 1e9;
    for (const z of list) { const d = Math.max(0, Math.hypot(z[0] - p.x, z[1] - p.z) - z[2]); if (d < bd) { bd = d; best = z; } }
    return best;
  }
  const frio = () => sim.isDark(s) || s.weather.phase === 'ativa';
  function passo(tx, tz) {
    const d = Math.hypot(tx - p.x, tz - p.z);
    const st = Math.min(d, WALK * D * (p.o2 <= 0 ? 0.55 : 1));
    if (d > 1e-6) { p.x += (tx - p.x) / d * st; p.z += (tz - p.z) / d * st; }
  }
  function* guard() {
    if (guarding) return;
    if (p.health <= 0) { guarding = true; while (p.health <= 0) yield; guarding = false; return; }
    if (p.health < 40 && (p.inv.medkit || 0) > 0) sim.applyAction(s, w, PID, { k: 'eat', item: 'medkit' });
    const ar = !p.inAir && p.o2 < 35;
    const calor = frio() && !p.warm && p.heat < 35;
    if (!ar && !calor) return;
    guarding = true;
    const kind = ar ? 'o2' : 'heat';
    const t0 = s.time;
    while (s.time - t0 < 600) {
      if (p.health <= 0) { while (p.health <= 0) yield; break; }
      const z = maisPerto(zonas(kind));
      if (!z) { yield; if (s.time - t0 > 30) break; continue; }
      if (Math.hypot(z[0] - p.x, z[1] - p.z) > Math.max(0.5, z[2] * 0.6)) { passo(z[0], z[1]); yield; continue; }
      if (kind === 'o2' ? p.o2 >= 97 : (p.heat >= 97 || !frio())) break;
      yield;
    }
    guarding = false;
  }

  // ------------------------------------------------------------ primitivas
  function* tk() { yield* guard(); yield; }
  function* wait(sec) { const end = s.time + sec - 1e-6; while (s.time < end) yield* tk(); }
  function* walkTo(x, z, r = 0.5) {
    while (Math.hypot(x - p.x, z - p.z) > r) {
      const d = Math.hypot(x - p.x, z - p.z);
      const st = Math.min(d - r + 0.01, WALK * D * (p.o2 <= 0 ? 0.55 : 1));
      p.x += (x - p.x) / d * st; p.z += (z - p.z) / d * st;
      yield* tk();
    }
  }
  function* perto(b) { const c = sim.bCenter(b); yield* walkTo(c.x, c.z, 4.5); }
  function* act(a, ui = 1.5) {
    yield* wait(ui);
    const r = sim.applyAction(s, w, PID, a);
    if (VV) log(`  ${a.k} ${a.type || a.item || a.r || a.tech || ''} ${a.n || ''} ${r.ok ? '' : 'X ' + r.msg} | o2 ${p.o2.toFixed(0)} calor ${p.heat.toFixed(0)} sat ${(sim.rt(s, w).nets[0]?.sat ?? 0).toFixed(2)} sol ${sim.sunLevel(s).toFixed(2)}`);
    if (!r.ok && !r.quiet && VERBOSE) log(`ação ${a.k} falhou: ${r.msg}`);
    return r;
  }
  function* ocioso(sec) {
    yield* manutencao();
    if (yield* investir()) return;
    const end = s.time + sec;
    while (s.time < end) yield* tk();
  }

  // ------------------------------------------------------------ coleta à mão
  const celulas = {};
  for (let i = 0; i < N * N; i++) {
    const d = w.deposit[i];
    if (d && DEPOSITS[d].item) (celulas[DEPOSITS[d].item] ||= []).push({ i, f: false });
    const fi = w.floraAt[i];
    if (fi >= 0) (celulas[FLORA[w.flora[fi].t].item] ||= []).push({ i, f: true });
  }
  function celulaColeta(item) {
    const occ = sim.rt(s, w).occ;
    let best = null, bd = 1e9;
    for (const c of celulas[item] || []) {
      const x = c.i % N, y = (c.i / N) | 0;
      const d = Math.hypot(x + 0.5 - p.x, y + 0.5 - p.z) + 0.5 * Math.hypot(x + 0.5 - HUB.x, y + 0.5 - HUB.z) + (c.f ? 1.5 : 0);
      if (d >= bd) continue;
      if (c.f ? (c.i in s.floraCut) : occ[c.i]) continue;
      best = { x, y }; bd = d;
    }
    return best;
  }
  function* coletar(item, n) {
    let got = 0, falhas = 0;
    while (got < n && falhas < 6) {
      const c = celulaColeta(item);
      if (!c) return got;
      if (VV) log(`  coletar ${item} (${got}/${n})`);
      yield* walkTo(c.x + 0.5, c.y + 0.5, REACH - 0.4);
      while (got < n) {
        yield* wait(GATHER_T);
        if (Math.hypot(c.x + 0.5 - p.x, c.y + 0.5 - p.z) > REACH + 1.1) break; // o reflexo nos levou embora
        const r = sim.applyAction(s, w, PID, { k: 'gather', x: c.x, y: c.y });
        if (!r.ok) { falhas++; break; }
        got += r.got?.[item] || 0;
        if (r.flora) break;
      }
    }
    return got;
  }

  // ------------------------------------------------------------ construção
  function livreMargem(type, x, y, m) {
    const d = BUILDINGS[type];
    for (let yy = y - m; yy < y + d.h + m; yy++) for (let xx = x - m; xx < x + d.w + m; xx++) if (sim.buildingAt(s, w, xx, yy)) return false;
    return true;
  }
  function semJazida(type) {
    const d = BUILDINGS[type];
    return (x, y) => { for (let yy = y; yy < y + d.h; yy++) for (let xx = x; xx < x + d.w; xx++) if (w.deposit[yy * N + xx]) return false; return true; };
  }
  function acharLugar(type, cx, cz, { rmin = 0, rmax = 30, margem = 1, filtro } = {}) {
    for (let r = rmin; r <= rmax; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const x = Math.floor(cx) + dx, y = Math.floor(cz) + dy;
      if (!sim.canPlace(s, w, type, x, y).ok) continue;
      if (margem && !livreMargem(type, x, y, margem)) continue;
      if (filtro && !filtro(x, y)) continue;
      return [x, y];
    }
    return null;
  }
  function* construir(type, x, y, rot = 0) {
    const d = BUILDINGS[type];
    if (!s.unlocked.includes(type)) return null;
    for (let tent = 0; tent < 4; tent++) {
      if (!(yield* obter(d.cost))) return null;
      yield* walkTo(x + d.w / 2, y + d.h / 2, 7);
      const ui = UI.build + (learned.has(type) ? 0 : LEARN);
      learned.add(type);
      const r = yield* act({ k: 'build', type, x, y, rot }, ui);
      if (r.ok) return r.id;
      // os drones podem ter levado o material para as máquinas enquanto andávamos
      if (r.msg !== 'Faltam materiais.') { log(`não construiu ${type}: ${r.msg}`); return null; }
    }
    log(`não construiu ${type}: faltam materiais`);
    return null;
  }
  const precisaRede = (t) => BUILDINGS[t].conn && t !== 'capsula';
  function* construirHub(type, o = {}) {
    const d = BUILDINGS[type];
    if (!s.unlocked.includes(type)) return null;
    if (!(yield* obter(d.cost))) return null;
    const c = o.perto || HUB;
    const sp = acharLugar(type, c.x - d.w / 2, c.z - d.h / 2, { rmin: o.rmin ?? 2, rmax: 45, margem: o.margem ?? 1, filtro: o.filtro || semJazida(type) });
    if (!sp) { log('sem lugar para ' + type); return null; }
    const id = yield* construir(type, sp[0], sp[1], o.rot || 0);
    if (id && precisaRede(type)) yield* ligar(id);
    return id;
  }
  const limCabos = (id) => (s.b[id].type === 'poste' ? 8 : 5) - s.cables.filter(c => c.a === id || c.b === id).length;
  const ligando = new Set();
  function* ligar(id) {
    if (grid.has(id) || ligando.has(id)) return grid.has(id);
    ligando.add(id);
    try { return yield* ligar0(id); } finally { ligando.delete(id); }
  }
  function* ligar0(id) {
    if (!grid.size) { grid.add(id); return true; }
    const cadeia = [id];
    let cur = id;
    for (let tent = 0; tent < 10; tent++) {
      let best = null, bd = 1e9;
      for (const g of grid) {
        if (!s.b[g]) continue;
        const cc = sim.canCable(s, g, cur);
        if (!cc.ok) continue;
        const dd = sim.cableDist(s, g, cur) + (s.b[g].type === 'poste' ? 0 : 4);
        if (dd < bd) { bd = dd; best = g; }
      }
      if (best != null) {
        if (!(yield* obter(sim.canCable(s, best, cur).cost || { fio: 1 }))) return false;
        if (grid.has(cur)) { for (const k of cadeia) grid.add(k); return true; }
        const r = yield* act({ k: 'cable', a: best, b: cur }, UI.cable);
        if (!r.ok && r.msg !== 'Já estão ligadas.') { log('cabo falhou: ' + r.msg); continue; }
        for (const k of cadeia) grid.add(k);
        return true;
      }
      // poste no caminho até a rede
      const c = sim.bCenter(s.b[cur]);
      let alvo = null, ad = 1e9;
      for (const g of grid) {
        const gb = s.b[g]; if (!gb) continue;
        if (gb.type !== 'poste' && limCabos(g) <= 0) continue;
        const gc = sim.bCenter(gb), dd = Math.hypot(gc.x - c.x, gc.z - c.z);
        if (dd < ad) { ad = dd; alvo = gc; }
      }
      if (!alvo) return false;
      const step = Math.max(1, Math.min(ad - 2, 11));
      const tx = c.x + (alvo.x - c.x) / ad * step, tz = c.z + (alvo.z - c.z) / ad * step;
      const sp = acharLugar('poste', tx - 0.5, tz - 0.5, { rmin: 0, rmax: 5, margem: 0, filtro: (x, y) => Math.hypot(x + 0.5 - c.x, y + 0.5 - c.z) <= 13 });
      if (!sp) return false;
      const pid = yield* construir('poste', sp[0], sp[1]);
      if (!pid) return false;
      if (limCabos(cur) <= 0) return false;
      if (!(yield* obter(sim.canCable(s, pid, cur).cost || { fio: 3 }))) return false;
      const r = yield* act({ k: 'cable', a: pid, b: cur }, UI.cable);
      if (!r.ok) return false;
      cadeia.push(pid); cur = pid;
    }
    return false;
  }

  // ------------------------------------------------------------ linhas automáticas (perfuratriz → esteiras → máquina → armazém)
  function layout(x, y, rot, cadeia) {
    const els = [{ type: 'perfuratriz', x, y }];
    let px = x, py = y, pw = 2, ph = 2;
    for (const t of cadeia) {
      const d = BUILDINGS[t];
      let nx, ny;
      if (rot === 0) { nx = px + pw; ny = py; } else if (rot === 2) { nx = px - d.w; ny = py; }
      else if (rot === 1) { nx = px; ny = py + ph; } else { nx = px; ny = py - d.h; }
      els.push({ type: t, x: nx, y: ny });
      px = nx; py = ny; pw = d.w; ph = d.h;
    }
    return els;
  }
  function* construirLinha(ore, cadeia, produto, porMinerio) {
    if (!['perfuratriz', ...cadeia].every(t => s.unlocked.includes(t))) return false;
    const total = {};
    for (const ty of ['perfuratriz', ...cadeia]) for (const k in BUILDINGS[ty].cost) total[k] = (total[k] || 0) + BUILDINGS[ty].cost[k];
    if (!(yield* obter(total))) return false;
    const dep = +Object.keys(DEPOSITS).find(k => DEPOSITS[k].item === ore);
    const cand = new Map();
    for (let i = 0; i < N * N; i++) {
      if (w.deposit[i] !== dep) continue;
      const x0 = i % N, y0 = (i / N) | 0;
      for (const [x, y] of [[x0, y0], [x0 - 1, y0], [x0, y0 - 1], [x0 - 1, y0 - 1]]) {
        const key = y * N + x; if (cand.has(key)) continue;
        let n = 0, outros = 0;
        for (let yy = y; yy < y + 2; yy++) for (let xx = x; xx < x + 2; xx++) { const v = w.deposit[yy * N + xx]; if (v === dep) n++; else if (v && v !== 7) outros++; }
        if (n < 3 || outros >= n) continue;
        cand.set(key, { x, y, n, d: Math.hypot(x + 1 - HUB.x, y + 1 - HUB.z) - n * 1.5 });
      }
    }
    const lista = [...cand.values()].sort((a, b) => a.d - b.d).slice(0, 500);
    let plano = null, rotP = 0, cells = 0;
    for (const c of lista) {
      for (const rot of [0, 1, 2, 3]) {
        const els = layout(c.x, c.y, rot, cadeia);
        if (els.every(e => sim.canPlace(s, w, e.type, e.x, e.y).ok && livreMargem(e.type, e.x, e.y, 1))) { plano = els; rotP = rot; cells = c.n; break; }
      }
      if (plano) break;
    }
    if (!plano) { log('sem lugar para linha de ' + ore); return false; }
    const ids = [];
    for (const e of plano) {
      const id = yield* construir(e.type, e.x, e.y, rotP);
      if (!id) return false;
      ids.push(id);
    }
    for (const id of ids) if (precisaRede(s.b[id].type)) yield* ligar(id);
    const rate = (0.5 + 0.5 * Math.min(4, cells) / 4) / 2.4 * porMinerio;
    linhas.push({ ore, produto, rate, ids, drill: ids[0], arm: ids[ids.length - 1] });
    log(`linha de ${ore} pronta (${cells} células, ~${(rate * 60).toFixed(0)} ${produto}/min)`);
    return true;
  }
  function redePrincipal() { return sim.rt(s, w).nets.reduce((a, b) => (b.ids.length > (a?.ids.length || 0) ? b : a), null); }
  function semEnergia() { const n = redePrincipal(); return !n || (n.pot < 0.5 && n.stored < 30) || (n.sat < 0.3 && n.dem > 0.5); }
  function taxaLinha(item) {
    let t = 0;
    for (const l of linhas) if (l.produto === item && vivo(l.drill) && l.ids.every(id => !precisaRede(s.b[id]?.type || 'esteira') || grid.has(id))) t += l.rate;
    return t;
  }

  // ------------------------------------------------------------ obter recursos (recursivo)
  function* obter(cost, prof = 0) {
    const t0 = s.time;
    for (let it = 0; it < 40; it++) {
      if (has(cost)) return true;
      if (s.time - t0 > 3600) break;
      for (const k in cost) {
        if (avail(k) >= cost[k]) continue;
        if (!(yield* obterItem(k, cost[k], prof))) { log(`não consegui ${cost[k]} ${k} (tenho ${avail(k)})`); return false; }
      }
    }
    return has(cost);
  }
  function* obterItem(item, n, prof) {
    pilha.push(item + ':' + n);
    try { return yield* obterItem0(item, n, prof); } finally { pilha.pop(); }
  }
  function* obterItem0(item, n, prof) {
    const t0 = s.time;
    let paradas = 0, ultimo = avail(item);
    while (avail(item) < n) {
      if (s.time - t0 > 3600 || prof > 7) return false;
      yield* manutencao();
      const falta = n - avail(item);
      if (falta <= 0) break;
      const rate = taxaLinha(item);
      if (avail(item) > ultimo) paradas = 0;
      ultimo = avail(item);
      if (rate > 0 && falta / rate < 60 && paradas < 4) {
        paradas++;
        // esperando a linha há muito tempo (o consumo come tudo)? mais uma linha desse produto
        if (s.time - t0 > 150 && !investindo && LINHA_DE[item] && linhas.filter(l => l.produto === item).length < 4) {
          investindo = true;
          try { yield* construirLinha(...LINHA_DE[item]); } finally { investindo = false; }
        }
        yield* ocioso(Math.min(20, falta / rate + 2)); continue;
      }
      if (falta >= 20 && s.mission >= 6 && (yield* investir(item))) continue; // muita coisa para fazer à mão: automatiza antes
      let ok = false;
      if (BRUTO.has(item)) ok = (yield* coletar(item, Math.min(falta, 24))) > 0;
      else if (FUNDE[item] && semEnergia()) {
        // noite sem bateria: a fundição não anda. Junta minério para fundir de dia (ou espera um pouco)
        const raw = Object.keys(RECIPES[FUNDE[item]].in).find(k => BRUTO.has(k));
        if (raw && (p.inv[raw] || 0) < 30) ok = (yield* coletar(raw, 12)) > 0;
        else { yield* ocioso(15); ok = true; }
      }
      else if (FUNDE[item]) ok = yield* fundirMao(item, Math.max(falta, item === 'aco' ? 1 : 6), prof);
      else if (item === 'agua') ok = yield* purificarMao(falta, prof);
      else if (item === 'motor') ok = yield* montarMaquina('m_motor', falta, prof);
      else if (MAO[item]) ok = yield* fabricarMao(MAO[item], item, falta, prof);
      if (!ok) { if (rate > 0) { yield* ocioso(20); continue; } return false; }
    }
    return true;
  }
  function* pegar(cost) {
    for (const k in cost) {
      let falta = cost[k] - (p.inv[k] || 0);
      for (let g = 0; falta > 0 && g < 12; g++) {
        const fontes = Object.values(s.b).filter(b => ((b.type === 'armazem' || b.type === 'capsula' || b.type === 'hangar') ? b.buf[k] : b.out[k]) > 0 && b.type !== 'canteiro');
        if (!fontes.length) return false;
        fontes.sort((a, b) => dist(a) - dist(b));
        yield* perto(fontes[0]);
        yield* act({ k: 'take', id: fontes[0].id, item: k, n: falta }, UI.take);
        falta = cost[k] - (p.inv[k] || 0);
      }
      if (falta > 0) return false;
    }
    return true;
  }
  function* fabricarMao(rid, item, falta, prof) {
    const rc = RECIPES[rid];
    if (rc.tech && !sim.hasTech(s, rc.tech)) return false;
    const k = Math.min(Math.max(Math.ceil(falta / rc.out[item]), ['placa', 'fio', 'engrenagem'].includes(item) ? 3 : 1), 20);
    if (!(yield* obter(mult(rc.in, k), prof + 1))) return false;
    let left = k;
    while (left > 0) {
      const q = Math.min(10, left, 20 - p.craft.length);
      if (q <= 0) { yield* wait(1); continue; }
      const r = yield* act({ k: 'craft', r: rid, n: q }, UI.craft);
      if (!r.ok) return false;
      left -= r.n;
    }
    while (p.craft.length) yield* tk();
    return true;
  }
  function* maquinaHub(nome, type, o) {
    if (!vivo(hub[nome])) {
      if (feito['fazendo_' + nome]) return null;
      feito['fazendo_' + nome] = true;
      hub[nome] = yield* construirHub(type, o);
      feito['fazendo_' + nome] = false;
    }
    return vivo(hub[nome]) ? s.b[hub[nome]] : null;
  }
  // espera a máquina terminar o que tem no buffer e recolhe a saída
  function* esperarMaquina(M, rid, maxT = 400) {
    const rc = RECIPES[rid];
    const t0 = s.time;
    while (s.time - t0 < maxT) {
      const pode = Object.keys(rc.in).every(k => (M.buf[k] || 0) >= rc.in[k]);
      if (!M.cur && !pode) break;
      yield* wait(1);
    }
    if (sim.outCount(M)) { yield* perto(M); yield* act({ k: 'take', id: M.id }, UI.take); }
  }
  function* fundirMao(item, falta, prof) {
    const rid = FUNDE[item], R = RECIPES[rid];
    if (R.tech && !sim.hasTech(s, R.tech)) return false;
    const F = yield* maquinaHub('F0', 'fundicao');
    if (!F) return false;
    feito.metaFundicao = F.id; // a logística não desliga enquanto usamos
    try { return yield* fundirMao0(F, rid, R, falta, prof); } finally { feito.metaFundicao = null; }
  }
  function* fundirMao0(F, rid, R, falta, prof) {
    if (F.off) yield* act({ k: 'toggle', id: F.id }, UI.toggle);
    const espaco = Math.min(...Object.keys(R.in).map(k => Math.floor((12 - (F.buf[k] || 0)) / R.in[k])));
    if (espaco < 1) { yield* esperarMaquina(F, rid, 60); return true; }
    const lote = Math.max(1, Math.min(falta, espaco));
    const ins = mult(R.in, lote);
    if (!(yield* obter(ins, prof + 1))) return false;
    if (!(yield* pegar(ins))) return false;
    yield* perto(F);
    for (const i in ins) yield* act({ k: 'put', id: F.id, item: i, n: ins[i] }, UI.put);
    yield* esperarMaquina(F, rid);
    return true;
  }
  function* purificarMao(falta, prof) {
    const P = yield* maquinaHub('P0', 'purificador');
    if (!P) return false;
    const lote = Math.max(1, Math.min(Math.ceil(falta / 2), 12));
    if (!(yield* obter({ gelo: lote }, prof + 1))) return false;
    if (!(yield* pegar({ gelo: lote }))) return false;
    yield* perto(P);
    yield* act({ k: 'put', id: P.id, item: 'gelo', n: lote }, UI.put);
    yield* esperarMaquina(P, 'p_agua');
    return true;
  }
  // montadora dedicada a uma receita: produz `falta` unidades (ou até `alvoProd` em stats.produced)
  function* montadoraDe(rid) {
    const nome = 'M_' + rid;
    const M = yield* maquinaHub(nome, 'montadora', { perto: vivo(hub.hangar) ? sim.bCenter(s.b[hub.hangar]) : HUB });
    if (!M) return null;
    if (M.recipe !== rid) yield* act({ k: 'recipe', id: M.id, r: rid }, UI.recipe);
    if (M.off) yield* act({ k: 'toggle', id: M.id }, UI.toggle);
    return M;
  }
  function* montarMaquina(rid, falta, prof, alvoProd) {
    const rc = RECIPES[rid];
    if (rc.tech && !sim.hasTech(s, rc.tech)) return false;
    const M = yield* montadoraDe(rid);
    if (!M) return false;
    const item = Object.keys(rc.out)[0];
    const capLote = Math.min(...Object.keys(rc.in).map(k => Math.floor((rc.in[k] * 3 + 2) / rc.in[k])));
    const lote = Math.max(1, Math.min(Math.ceil(falta / rc.out[item]), capLote));
    const ins = {};
    for (const k in rc.in) ins[k] = Math.max(0, rc.in[k] * lote - (M.buf[k] || 0));
    if (!(yield* obter(ins, prof + 1))) return false;
    if (!(yield* pegar(ins))) return false;
    yield* perto(M);
    for (const i in ins) if (ins[i] > 0) yield* act({ k: 'put', id: M.id, item: i, n: ins[i] }, UI.put);
    yield* esperarMaquina(M, rid);
    return true;
  }

  // ------------------------------------------------------------ manutenção: comida, jardim, logística, energia, pesquisa
  function* manutencao() {
    if (emManut || s.time < proxManut) return;
    emManut = true; proxManut = s.time + 25;
    try {
      // algo ficou sem cabo (faltou material na hora)? liga agora
      for (const b of Object.values(s.b)) if (precisaRede(b.type) && !grid.has(b.id) && !ligando.has(b.id) && BUILDINGS[b.type].power !== 0 && grid.size) yield* ligar(b.id);
      yield* comida();
      yield* jardim();
      yield* logistica();
      if (s.time >= proxEnergia && s.mission >= 5) { proxEnergia = s.time + 40; yield* energia(0); }
    } finally { emManut = false; }
  }
  const valorComida = () => (p.inv.racao || 0) * 35 + (p.inv.batata || 0) * 25 + (p.inv.frutavidro || 0) * 15;
  function* comida() {
    if (valorComida() < 90) {
      for (const k of ['racao', 'batata', 'frutavidro']) {
        const tem = avail(k) - (p.inv[k] || 0);
        if (tem > 0 && valorComida() < 140) yield* pegar({ [k]: (p.inv[k] || 0) + Math.min(tem, 4) });
      }
    }
    if (valorComida() + p.food < 110 && s.unlocked.includes('canteiro')) {
      // ração à mão: 3 biomassa + 1 água → 2 rações
      if (avail('biomassa') < 6) yield* coletar('biomassa', 6);
      if (avail('agua') < 4 && vivo(hub.P0)) yield* purificarMao(4, 3);
      if (avail('biomassa') >= 6 && avail('agua') >= 2) {
        yield* act({ k: 'craft', r: 'm_racao', n: 2 }, UI.craft);
      }
    }
    if ((p.inv.agua || 0) < 3) {
      const tem = avail('agua') - (p.inv.agua || 0);
      if (tem > 0) yield* pegar({ agua: (p.inv.agua || 0) + Math.min(tem, 6) });
      else if (p.water < 60 && vivo(hub.P0)) yield* purificarMao(6, 3);
    }
  }
  const temBot = (tipo) => Object.values(s.bots || {}).some(b => b.tipo === tipo);
  function* jardim() {
    if (temBot('jardineiro')) return;
    for (const c of doTipo('canteiro')) {
      if (sim.outCount(c) > 0) { yield* perto(c); yield* act({ k: 'take', id: c.id }, UI.take); }
      const temSem = () => Object.keys(c.buf).some(k => k.startsWith('sem_'));
      if (!c.crop && !temSem()) {
        const sem = ['sem_batata', 'sem_fruta', 'sem_alga'].find(k => avail(k) > 0);
        if (sem && (yield* pegar({ [sem]: 1 }))) { yield* perto(c); yield* act({ k: 'put', id: c.id, item: sem, n: 1 }, UI.put); }
      }
      if ((c.buf.agua || 0) < 3 && (c.crop || temSem())) {
        const q = 8 - (c.buf.agua || 0);
        if (avail('agua') < q + 2 && vivo(hub.P0)) yield* purificarMao(q + 2, 3);
        if (avail('agua') >= q && (yield* pegar({ agua: q }))) { yield* perto(c); yield* act({ k: 'put', id: c.id, item: 'agua', n: q }, UI.put); }
      }
    }
  }
  const ALVO_ESTOQUE = { placa: 40, engrenagem: 30, circuito: 25, fio: 50 };
  const LINHA_DE = {
    ferro: ['ferro_min', ['esteira', 'esteira', 'fundicao', 'armazem'], 'ferro', 1],
    cobre: ['cobre_min', ['esteira', 'esteira', 'fundicao', 'armazem'], 'cobre', 1],
    silicio: ['quartzo', ['esteira', 'esteira', 'fundicao', 'armazem'], 'silicio', 1 / (RECIPES.f_silicio.in.quartzo || 2)],
    agua: ['gelo', ['esteira', 'esteira', 'purificador', 'armazem'], 'agua', 2],
    carbono: ['carbono', ['esteira', 'esteira', 'armazem'], 'carbono', 1],
  };
  function* logistica() {
    // linhas cheias: esvazia o armazém da linha para a mochila (mochila não tem limite)
    for (const l of linhas) {
      const a = s.b[l.arm];
      if (a && a.type === 'armazem' && sim.storeTotal(a) > 450) { yield* perto(a); yield* act({ k: 'take', id: a.id }, UI.take); }
    }
    // montadoras de estoque: liga/desliga conforme o estoque (com drones elas se abastecem sozinhas)
    // fundição da base faz aço sozinha com os drones: só enquanto falta aço
    const F = s.b[hub.F0];
    if (F && feito.metaFundicao !== F.id) {
      const alvoAco = s.mission === 12 ? 50 : s.mission === 13 ? 160 : 30;
      const v = avail('aco');
      if (!F.off && v > alvoAco && sim.hasTech(s, 'aco')) yield* act({ k: 'toggle', id: F.id }, UI.toggle);
      else if (F.off && v < alvoAco * 0.7) yield* act({ k: 'toggle', id: F.id }, UI.toggle);
    }
    for (const k in ALVO_ESTOQUE) {
      const M = s.b[hub['M_' + MONTA[k]]];
      if (!M || feito.metaMontadora === M.id) continue;
      const v = avail(k);
      if (!M.off && v > ALVO_ESTOQUE[k] * 1.5) yield* act({ k: 'toggle', id: M.id }, UI.toggle);
      else if (M.off && v < ALVO_ESTOQUE[k] * 0.6) yield* act({ k: 'toggle', id: M.id }, UI.toggle);
    }
  }
  function consumoRede(extra = 0) {
    let d = extra;
    for (const b of Object.values(s.b)) {
      const def = BUILDINGS[b.type];
      if (b.off || def.power >= 0) continue;
      const duty = { oxigenador: 1, habitat: 1, antena: 1, aquecedor: 0.5, lampada: 0.5, canteiro: 1, hangar: 0.5, laboratorio: 0.3, perfuratriz: 0.9, fundicao: 0.6, purificador: 0.3, montadora: 0.5 }[b.type] ?? 0.6;
      d += -def.power * duty;
    }
    return d;
  }
  const potDia = () => doTipo('solar').length * 4 * 0.85 + doTipo('turbina').length * 3.5 * 0.55 + doTipo('geotermico').length * 25;
  const potNoite = () => doTipo('turbina').length * 3.5 * 0.55 + doTipo('geotermico').length * 25;
  function* energia(extra, maxObras = 2) {
    let obras = 0;
    while (obras < maxObras) {
      const dem = consumoRede(extra);
      const noite = Math.max(0, consumoRede(0) - potNoite());
      const armaz = doTipo('bateria').length * sim.batteryCap(s);
      let tipo = null;
      if (potDia() < dem * (noite > 0.5 ? 1.7 : 1.1)) {
        tipo = 'solar';
        if (s.unlocked.includes('turbina') && doTipo('turbina').length < doTipo('solar').length / 2) tipo = 'turbina';
      } else if (extra === 0 && s.unlocked.includes('bateria') && armaz < noite * 230 && doTipo('bateria').length < 16) tipo = 'bateria';
      if (!tipo) break;
      const perto = tipo === 'bateria' ? HUB : { x: HUB.x + 9, z: HUB.z - 6 };
      const id = yield* construirHub(tipo, { perto, rmin: tipo === 'bateria' ? 3 : 0 });
      if (!id) break;
      obras++;
    }
  }
  const PRIORIDADE = ['turbina', 'aco', 'motor', 'antena', 'perfura2', 'bateria2', 'esteira2', 'gerador_bio', 'solar2', 'geotermico'];
  function proximaTech() {
    return PRIORIDADE.find(t => !s.techs.includes(t) && (TECHS[t].req || []).every(r => sim.hasTech(s, r)));
  }
  function* pesquisarTech(t) {
    if (s.techs.includes(t)) return true;
    const lab = yield* maquinaHub('lab', 'laboratorio', { rmin: 10, filtro: (x, y) => !vivo(hub.hangar) || Math.hypot(x + 1 - sim.bCenter(s.b[hub.hangar]).x, y + 1 - sim.bCenter(s.b[hub.hangar]).z) > 10 });
    if (!lab) return false;
    for (const r of TECHS[t].req || []) if (!sim.hasTech(s, r) && !(yield* pesquisarTech(r))) return false;
    const t0 = s.time;
    while (s.dados < TECHS[t].custo && s.time - t0 < 3600) {
      const falta = Math.ceil((TECHS[t].custo - s.dados) / 5) - (lab.buf.circuito || 0) - (lab.cur ? 1 : 0);
      const lote = Math.min(falta, 12 - (lab.buf.circuito || 0));
      if (lote > 0) {
        if (!(yield* obter({ circuito: lote }))) return false;
        if (!(yield* pegar({ circuito: lote }))) return false;
        yield* perto(lab);
        yield* act({ k: 'put', id: lab.id, item: 'circuito', n: lote }, UI.put);
      }
      yield* ocioso(Math.max(3, Math.min(30, ((lab.buf.circuito || 0) + 1) * 6)));
    }
    const r = yield* act({ k: 'research', tech: t }, UI.research);
    if (r.ok) log('pesquisou ' + t);
    return r.ok;
  }

  // ------------------------------------------------------------ investimentos (o que um jogador faz entre missões)
  const INVEST = [
    { id: 'bateria1', quando: () => s.mission >= 4 && s.unlocked.includes('bateria'), run: function* () { return yield* construirHub('bateria', { rmin: 3 }); } },
    { id: 'linhaFerro', prod: ['ferro', 'ferro_min', 'placa', 'engrenagem'], quando: () => s.mission >= 4, run: function* () { return yield* construirLinha('ferro_min', ['esteira', 'esteira', 'fundicao', 'armazem'], 'ferro', 1); } },
    { id: 'linhaQuartzo', prod: ['silicio', 'quartzo', 'circuito'], quando: () => s.mission >= 6, run: function* () { return yield* construirLinha('quartzo', ['esteira', 'esteira', 'fundicao', 'armazem'], 'silicio', LINHA_DE.silicio[3]); } },
    { id: 'aquecedor', quando: () => s.unlocked.includes('aquecedor'), run: function* () { return yield* construirHub('aquecedor', { rmin: 2, margem: 0 }); } },
    { id: 'linhaCobre', prod: ['cobre', 'cobre_min', 'fio'], quando: () => s.mission >= 5, run: function* () { return yield* construirLinha('cobre_min', ['esteira', 'esteira', 'fundicao', 'armazem'], 'cobre', 1); } },
    { id: 'lampada', quando: () => s.mission >= 5 && doTipo('canteiro').length > 0, run: function* () { return yield* construirHub('lampada', { perto: sim.bCenter(doTipo('canteiro')[0]), rmin: 1, margem: 0 }); } },
    { id: 'hangar', quando: () => s.unlocked.includes('hangar'), run: function* () {
      hub.hangar = yield* construirHub('hangar', { rmin: 4 });
      if (!hub.hangar) return false;
      for (const tipo of ['entregador', 'jardineiro', 'entregador']) {
        if (!(yield* obter(BOTS[tipo].cost))) break;
        yield* perto(s.b[hub.hangar]);
        yield* act({ k: 'bot_criar', h: hub.hangar, tipo }, UI.bot);
      }
      return true;
    } },
    { id: 'linhaGelo', prod: ['agua', 'gelo'], quando: () => s.mission >= 6, run: function* () { return yield* construirLinha('gelo', ['esteira', 'esteira', 'purificador', 'armazem'], 'agua', 2); } },
    { id: 'canteiros4', quando: () => s.mission >= 6, run: function* () { while (doTipo('canteiro').length < 4) { if (!(yield* construirHub('canteiro', { perto: vivo(hub.hangar) ? sim.bCenter(s.b[hub.hangar]) : HUB, rmin: 2 }))) return false; } return true; } },
    { id: 'linhaCarbono', prod: ['carbono', 'aco'], quando: () => sim.hasTech(s, 'aco'), run: function* () { return yield* construirLinha('carbono', ['esteira', 'esteira', 'armazem'], 'carbono', 1); } },
    { id: 'linhaFerro2', prod: ['ferro', 'ferro_min', 'aco', 'placa', 'engrenagem', 'motor'], quando: () => s.mission >= 12, run: function* () { return yield* construirLinha('ferro_min', ['esteira', 'esteira', 'fundicao', 'armazem'], 'ferro', 1); } },
    { id: 'linhaCobre2', prod: ['cobre', 'cobre_min', 'fio', 'motor'], quando: () => s.mission >= 13, run: function* () { return yield* construirLinha('cobre_min', ['esteira', 'esteira', 'fundicao', 'armazem'], 'cobre', 1); } },
    { id: 'linhaQuartzo2', prod: ['silicio', 'quartzo', 'circuito'], quando: () => s.mission >= 13, run: function* () { return yield* construirLinha('quartzo', ['esteira', 'esteira', 'fundicao', 'armazem'], 'silicio', LINHA_DE.silicio[3]); } },
  ];
  let investindo = false;
  // item: só investimentos que ajudam a produzir esse item
  function* investir(item) {
    if (investindo) return false;
    for (const inv of INVEST) {
      if (feito[inv.id] || !inv.quando()) continue;
      if (item && !(inv.prod || []).includes(item)) continue;
      feito[inv.id] = true; // uma tentativa só (se falhar, segue o jogo)
      investindo = true;
      if (VERBOSE) log(`investimento ${inv.id}${item ? ' (para ' + item + ')' : ''}...`);
      let ok;
      try { ok = yield* inv.run(); } finally { investindo = false; }
      if (VERBOSE) log(`investimento ${inv.id}: ${ok ? 'ok' : 'falhou'}`);
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------ missões
  function ruinaMaisPerto() {
    let best = null, bd = 1e9;
    for (const r of w.ruins) { if (s.stats.ruins.includes(r.i)) continue; const d = Math.hypot(r.x - p.x, r.z - p.z); if (d < bd) { bd = d; best = r; } }
    return best;
  }
  function* visitarRuina() {
    const r = ruinaMaisPerto();
    if (!r) return;
    yield* walkTo(r.x, r.z, 2.6);
    yield* wait(2);
    yield* walkTo(HUB.x, HUB.z, 3);
  }
  const produzido = (k) => s.stats.produced[k] || 0;
  function* produzirAte(item, alvo) {
    // produção que conta em stats.produced (máquinas, não as mãos)
    if (MONTA[item] && !FUNDE[item]) {
      const M = yield* montadoraDe(MONTA[item]);
      if (M) feito.metaMontadora = M.id;
      while (produzido(item) < alvo) {
        const ok = yield* montarMaquina(MONTA[item], alvo - produzido(item), 0);
        if (!ok) { yield* ocioso(20); if (!s.unlocked.includes('montadora')) return; }
      }
      feito.metaMontadora = null;
      return;
    }
    while (produzido(item) < alvo) {
      if (taxaLinha(item) > 0) { yield* ocioso(Math.min(30, (alvo - produzido(item)) / taxaLinha(item) + 2)); continue; }
      const ok = item === 'agua' ? yield* purificarMao(alvo - produzido(item), 0) : yield* fundirMao(item, alvo - produzido(item), 0);
      if (!ok) yield* ocioso(20);
    }
  }
  function* construirMeta(id, n) {
    while (doTipo(id).length < n) {
      let ok;
      if (id === 'perfuratriz') ok = yield* construirLinha(['ferro_min', 'cobre_min', 'quartzo', 'carbono'][doTipo(id).length % 4], ['esteira', 'esteira', 'armazem'], 'x', 0);
      else if (id === 'esteira') {
        const falta = n - doTipo(id).length;
        if (!(yield* obter({ ferro: falta }))) return;
        const sp = acharLugar('armazem', HUB.x + 6, HUB.z + 10, { rmin: 0, rmax: 40, margem: 1, filtro: (x, y) => { for (let k = 0; k < Math.min(falta, 20); k++) if (!sim.canPlace(s, w, 'esteira', x + k, y).ok) return false; return true; } });
        if (!sp) return;
        const cells = []; for (let k = 0; k < Math.min(falta, 20); k++) cells.push([sp[0] + k, sp[1], 0]);
        yield* walkTo(sp[0], sp[1], 6);
        ok = (yield* act({ k: 'belts', cells }, UI.build + cells.length * 0.3)).ok;
      } else if (id === 'geotermico') {
        const sp = acharLugar('geotermico', HUB.x, HUB.z, { rmin: 0, rmax: 80, margem: 1, filtro: () => true });
        ok = sp && (yield* construir('geotermico', sp[0], sp[1]));
        if (ok) yield* ligar(ok);
      } else ok = yield* construirHub(id, { perto: ['solar', 'turbina'].includes(id) ? { x: HUB.x + 9, z: HUB.z - 6 } : HUB });
      if (!ok) { yield* ocioso(30); return; }
    }
  }
  function* geracaoMeta(n) {
    const r = sim.rt(s, w);
    const maxGen = () => Math.max(0, ...r.nets.map(x => x.gen));
    let t0 = s.time;
    while (maxGen() < n) {
      if (potDia() < n * 1.12) { yield* energia(n * 1.12 - consumoRede(0), 3); if (potDia() < n * 1.12) { const id = yield* construirHub(s.unlocked.includes('turbina') && doTipo('turbina').length < doTipo('solar').length / 2 ? 'turbina' : 'solar', { perto: { x: HUB.x + 9, z: HUB.z - 6 } }); if (!id) yield* ocioso(20); } t0 = s.time; continue; }
      yield* ocioso(10);
      if (s.time - t0 > 600) { const id = yield* construirHub('solar', { perto: { x: HUB.x + 9, z: HUB.z - 6 } }); if (!id) yield* ocioso(30); t0 = s.time; }
    }
  }
  function* missao(m) {
    const o = m.obj;
    switch (m.id) {
      case 'm1': yield* construirHub('solar', { rmin: 3 }); return;
      case 'm2': if (!doTipo('oxigenador').length) yield* construirHub('oxigenador', { rmin: 2 }); yield* ocioso(5); return;
      case 'm3': yield* coletar('ferro_min', Math.max(1, o.n - (s.stats.gathered.ferro_min || 0))); return;
      case 'm4': yield* fundirMao('ferro', o.n - produzido('ferro'), 0); return;
      case 'm5':
        while (doTipo('canteiro').length < 2) if (!(yield* construirHub('canteiro', { rmin: 3 }))) break;
        if (!vivo(hub.P0)) yield* maquinaHub('P0', 'purificador');
        proxManut = 0; yield* ocioso(8); return;
      case 'm6': if (!doTipo('bateria').length) yield* construirHub('bateria', { rmin: 3 }); yield* ocioso(5); return;
      case 'm7': yield* produzirAte('placa', o.n); return;
      case 'm8': case 'm11': yield* visitarRuina(); return;
      case 'm9': yield* pesquisarTech(proximaTech()); return;
      case 'm10': yield* geracaoMeta(o.n); return;
      case 'm13': if (!(yield* pesquisarTech('aco'))) { yield* ocioso(20); return; } yield* investir('carbono'); yield* produzirAte('aco', o.n); return;
      case 'm14': {
        if (!(yield* pesquisarTech('antena'))) { yield* ocioso(20); return; }
        const ant = doTipo('antena')[0];
        if (!ant) {
          yield* energia(60, 30);
          yield* construirHub('antena', { rmin: 6 });
        } else { yield* energia(60, 3); yield* ocioso(20); }
        return;
      }
    }
    if (m.meta) {
      switch (o.tipo) {
        case 'produzir': yield* produzirAte(o.item, o.n); return;
        case 'construir': yield* construirMeta(o.id, o.n); return;
        case 'geracao': yield* geracaoMeta(o.n); return;
        case 'colher':
          if (doTipo('canteiro').length < Math.min(10, 4 + Math.floor((o.n - s.stats.harvests) / 4))) yield* construirHub('canteiro', { perto: vivo(hub.hangar) ? sim.bCenter(s.b[hub.hangar]) : HUB, rmin: 2 });
          yield* ocioso(15); return;
        case 'pesquisas': { const t = Object.keys(TECHS).find(k => !s.techs.includes(k) && (TECHS[k].req || []).every(r => sim.hasTech(s, r))); if (t) yield* pesquisarTech(t); else yield* ocioso(20); return; }
      }
    }
    yield* ocioso(10);
  }

  JOGADOR.pilha = pilha; JOGADOR.taxa = (k) => taxaLinha(k);
  return (function* main() {
    for (;;) {
      yield* manutencao();
      const m = sim.currentMission(s);
      const antes = s.mission + ':' + s.metaN;
      // depois da antena: desliga ela (gasta 60 kW parada)
      if (s.mission >= MISSIONS.length && !feito.antenaOff) {
        const a = doTipo('antena')[0];
        if (a && !a.off) yield* act({ k: 'toggle', id: a.id }, UI.toggle);
        feito.antenaOff = true;
      }
      if (m) yield* missao(m);
      if (antes === s.mission + ':' + s.metaN) yield* tk();
    }
  })();
}

// ------------------------------------------------------------ uma partida
function jogar(seed) {
  const w = generateWorld(seed);
  const s = sim.createState(seed, w);
  const p = sim.addPlayer(s, w, PID, 'Kai');
  const fmt = (t) => (t / 60).toFixed(1);
  const log = (msg) => { if (VERBOSE) console.log(`  [${seed} ${fmt(s.time)} min] ${msg}`); };
  const gen = criarJogador(s, w, p, log);
  const R = { seed, m: {}, metas: [], zero: {}, zeroT: { food: 0, water: 0, heat: 0, o2: 0 }, minNoite1: { heat: 100, o2: 100 }, travou: null };
  let lastMission = 0, lastMeta = 0, lastProg = 0, metaAtual = null;
  const limite = HORAS * 3600;
  while (s.time < limite) {
    const cm = sim.currentMission(s);
    if (cm && cm.meta) metaAtual = cm;
    if (VV0 && VV_DE && s.time >= VV_DE) VV = true;
    if (gen.next().done) break;
    sim.step(s, w);
    if (s.mission !== lastMission) {
      for (let k = lastMission; k < s.mission; k++) { R.m[MISSIONS[k].id] = s.time; log(`>>> ${MISSIONS[k].id} ${MISSIONS[k].titulo}`); }
      lastMission = s.mission; lastProg = s.time;
    }
    if (s.metaN !== lastMeta) {
      const o = metaAtual?.obj || {};
      const desc = o.tipo === 'produzir' ? `produzir ${o.n - (o.base || 0)} ${o.item}` : o.tipo === 'construir' ? `ter ${o.n} ${o.id}` : o.tipo === 'colher' ? `colher ${o.n - (o.base || 0)}` : o.tipo === 'geracao' ? `gerar ${o.n} kW` : o.tipo;
      R.metas.push({ t: s.time, desc });
      log(`>>> meta ${s.metaN}: ${desc}`);
      lastMeta = s.metaN; lastProg = s.time;
      if (s.metaN >= METAS) break;
    }
    if (VERBOSE && s.tick % (VV ? 600 : 3000) === 0) { const m = sim.currentMission(s); log(`status: ${m?.id} ${JSON.stringify(m ? sim.missionProgress(s, w, m) : [])} dados ${s.dados.toFixed(0)} rede ${(() => { const n = sim.rt(s, w).nets.reduce((a, b) => (b.ids.length > (a?.ids.length || 0) ? b : a), null); return n ? `${n.gen.toFixed(1)}/${n.dem.toFixed(1)}kW sat${n.sat.toFixed(2)} bat${(n.stored / 1000).toFixed(1)}/${(n.cap / 1000).toFixed(1)}MJ` : '-'; })()} solar ${Object.values(s.b).filter(b => b.type === 'solar').length} fazendo [${JOGADOR.pilha.join(' > ')}] inv ${JSON.stringify(Object.fromEntries(Object.entries(p.inv).filter(([k, v]) => v >= 5)))}`); }
    if (VV && s.tick % 300 === 0) log('canteiros: ' + Object.values(s.b).filter(b => b.type === 'canteiro').map(c => `${c.crop ? c.crop.c + ' ' + c.crop.g.toFixed(2) + ' w' + c.crop.w.toFixed(2) : '-'} buf${JSON.stringify(c.buf)} out${JSON.stringify(c.out)} luz${c.light ? 1 : 0} sat${(sim.rt(s, w).sat[c.id] || 0).toFixed(2)}`).join(' | ') + ` colheitas ${s.stats.harvests}`);
    if ((p.mortes || 0) > (R.mortesVistas || 0)) { R.mortesVistas = p.mortes; log(`DESMAIO (o2 ${p.o2.toFixed(0)} comida ${p.food.toFixed(0)} água ${p.water.toFixed(0)} calor ${p.heat.toFixed(0)})`); }
    if (s.tick % 10 === 0) {
      for (const k of ['food', 'water', 'heat', 'o2']) {
        if (p[k] <= 0) { R.zeroT[k] += 1; if (R.zero[k] == null) R.zero[k] = s.time; }
      }
      if (s.time > 200 && s.time < 470) { R.minNoite1.heat = Math.min(R.minNoite1.heat, p.heat); R.minNoite1.o2 = Math.min(R.minNoite1.o2, p.o2); }
    }
    if (s.time - lastProg > 9000) { R.travou = sim.currentMission(s)?.id; log('TRAVOU em ' + R.travou); break; }
  }
  R.fim = s.time; R.mortes = p.mortes || 0; R.dia = sim.dayNumber(s);
  R.construcoes = Object.keys(s.b).length; R.drones = Object.keys(s.bots || {}).length; R.techs = s.techs.length;
  R.kb = (JSON.stringify(s).length / 1024).toFixed(1);
  // jazidas: quanto foi tirado e quantas células acabaram
  const jz = s.jz || {}; R.jzTirado = Object.values(jz).reduce((a, b) => a + b, 0);
  R.jzEsgotadas = Object.keys(jz).filter(i => sim.jazidaResto(s, w, +i) <= 0).length;
  R.jzMexidas = Object.keys(jz).length;
  return R;
}

// ------------------------------------------------------------ relatório
const t0 = Date.now();
const res = SEEDS.map(seed => jogar(seed));
const f1 = (t) => (t == null ? '  —  ' : (t / 60).toFixed(1).padStart(5));
console.log(`\nÉDEN-9 · economia simulada (minutos de jogo; Δ = desde o marco anterior) · ${((Date.now() - t0) / 1000).toFixed(0)} s reais\n`);
console.log('marco'.padEnd(26) + res.map(r => `  semente ${String(r.seed).padEnd(6)}  Δ   `).join(''));
let prev = res.map(() => 0);
for (const m of MISSIONS) {
  let line = `${m.id} ${m.titulo}`.slice(0, 25).padEnd(26);
  res.forEach((r, i) => { const t = r.m[m.id]; line += `  ${f1(t)} ${t == null ? '     ' : f1(t - prev[i])}   `; if (t != null) prev[i] = t; });
  console.log(line);
}
for (let k = 0; k < METAS; k++) {
  let line = `meta ${k + 1}`.padEnd(26);
  res.forEach((r, i) => { const mt = r.metas[k]; line += `  ${f1(mt?.t)} ${mt ? f1(mt.t - prev[i]) : '     '}   `; if (mt) prev[i] = mt.t; });
  console.log(line);
}
for (const r of res) console.log(`  ${r.seed}: jazidas — tirado ${r.jzTirado}, células mexidas ${r.jzMexidas}, esgotadas ${r.jzEsgotadas}, travou: ${r.travou || 'não'}, estado ${r.kb} KB`);
console.log('\nmetas sorteadas:');
for (const r of res) console.log(`  ${r.seed}: ${r.metas.map(m => m.desc).join(' · ')}`);
console.log('\nsobrevivência (1ª vez que a barra zerou, min · tempo total zerada, s):');
for (const r of res) {
  const z = (k) => `${r.zero[k] == null ? 'nunca' : f1(r.zero[k]).trim()}${r.zeroT[k] ? ` (${r.zeroT[k]} s)` : ''}`;
  console.log(`  ${r.seed}: fome ${z('food')} · sede ${z('water')} · frio ${z('heat')} · sem ar ${z('o2')} · desmaios ${r.mortes} · 1ª noite: calor mín ${r.minNoite1.heat.toFixed(0)}, O₂ mín ${r.minNoite1.o2.toFixed(0)}`);
  console.log(`         fim em ${f1(r.fim).trim()} min (dia ${r.dia}), ${r.construcoes} construções, ${r.drones} drones, ${r.techs} techs, estado ${r.kb} KB${r.travou ? ' · TRAVOU em ' + r.travou : ''}`);
}
process.exit(res.some(r => r.travou) ? 1 : 0);
