// Planetas persistentes do ÉDEN-9 (lógica do servidor, sem rede): carrega/salva em disco,
// roda a simulação autoritativa, aplica ações e monta as mensagens para os clientes.
import fs from 'node:fs';
import path from 'node:path';
import { generateWorld } from '../js/world.js';
import * as sim from '../js/sim/index.js';

export const PUBLICO = 'EDEN';
const PUBLICO_SEED = 90210;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PAUSA_MS = 10 * 60 * 1000;   // planeta sem ninguém pausa depois de 10 min
const SNAP_MS = 3000;
const SAVE_MS = 30000;
const MAX_JOGADORES = 16;

export function normCode(c) { return String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8); }
export function cleanId(id) { return String(id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32); }

export class Planetas {
  constructor(dir, { log = () => {} } = {}) {
    this.dir = dir; this.log = log;
    this.mapa = new Map();
    fs.mkdirSync(dir, { recursive: true });
  }

  arquivo(code) { return path.join(this.dir, code + '.json'); }

  obter(code) {
    code = normCode(code);
    if (!code) return null;
    let pl = this.mapa.get(code);
    if (pl) return pl;
    const f = this.arquivo(code);
    let state = null, seed;
    if (fs.existsSync(f)) {
      try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); state = j.state; seed = j.seed; }
      catch (e) { this.log(`planeta ${code}: save ilegível (${e.message})`); }
    }
    if (!state && code !== PUBLICO) return null;
    if (!state) seed = PUBLICO_SEED;
    pl = this.montar(code, seed, state);
    this.log(`planeta ${code} carregado (semente ${seed})`);
    return pl;
  }

  criar(seed) {
    for (let i = 0; i < 40; i++) {
      let code = '';
      for (let k = 0; k < 5; k++) code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
      if (this.mapa.has(code) || fs.existsSync(this.arquivo(code))) continue;
      const s = Number.isFinite(+seed) && +seed > 0 ? Math.floor(+seed) % 1e9 : Math.floor(Math.random() * 1e9);
      const pl = this.montar(code, s, null);
      pl.dirty = true;
      this.salvar(pl);
      this.log(`planeta ${code} criado (semente ${s})`);
      return pl;
    }
    return null;
  }

  montar(code, seed, state) {
    const world = generateWorld(seed);
    if (!state) state = sim.createState(seed, world);
    for (const p of Object.values(state.players)) p.online = false;
    const pl = { code, seed, world, state, clientes: new Map(), dirty: false, ultimoSave: Date.now(), vazioDesde: Date.now(), ultimoSnap: 0, acc: 0 };
    this.mapa.set(code, pl);
    return pl;
  }

  salvar(pl) {
    if (!pl.dirty) return;
    const f = this.arquivo(pl.code);
    const tmp = f + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ code: pl.code, seed: pl.seed, salvo: new Date().toISOString(), state: pl.state }));
    fs.renameSync(tmp, f);
    pl.dirty = false; pl.ultimoSave = Date.now();
  }

  salvarTodos() { for (const pl of this.mapa.values()) { try { this.salvar(pl); } catch (e) { this.log('erro ao salvar', pl.code, e.message); } } }

  // ------------------------------------------------------------ clientes
  entrar(pl, pid, nome, send) {
    pid = cleanId(pid);
    if (!pid) return { ok: false, texto: 'Identificação inválida.' };
    if (!pl.clientes.has(pid) && pl.clientes.size >= MAX_JOGADORES) return { ok: false, texto: 'Planeta lotado.' };
    const antigo = pl.clientes.get(pid);
    if (antigo) try { antigo.send({ t: 'erro', texto: 'Você entrou em outra aba.' }); } catch {}
    const p = sim.addPlayer(pl.state, pl.world, pid, nome);
    pl.clientes.set(pid, { send, nAcoes: 0, janela: Date.now(), ultimaPos: Date.now() });
    pl.vazioDesde = 0;
    pl.dirty = true;
    send({ t: 'ok', planeta: pl.code, seed: pl.seed, id: pid });
    this.snapshot(pl, send);
    return { ok: true, pid, p };
  }

  sair(pl, pid, send) {
    const c = pl.clientes.get(pid);
    if (!c || c.send !== send) return;
    pl.clientes.delete(pid);
    const p = pl.state.players[pid];
    if (p) { p.online = false; sim.pushLog(pl.state, 'info', `${p.nome} saiu.`); }
    if (!pl.clientes.size) pl.vazioDesde = Date.now();
    pl.dirty = true;
  }

  mensagem(pl, pid, m) {
    const c = pl.clientes.get(pid);
    const p = pl.state.players[pid];
    if (!c || !p) return;
    if (m.t === 'pos') {
      const x = +m.x, z = +m.z;
      if (!Number.isFinite(x) || !Number.isFinite(z)) return;
      const agora = Date.now();
      const dtp = Math.max(0.05, (agora - c.ultimaPos) / 1000);
      c.ultimaPos = agora;
      const dist = Math.hypot(x - p.x, z - p.z);
      // preso dentro de uma construção (construíram em cima dele): aceita a saída mesmo que dê um salto curto
      const preso = !sim.walkable(pl.state, pl.world, p.x, p.z);
      if (p.health > 0 && (dist <= 9 * dtp + 1.5 || (preso && dist <= 6)) && sim.walkable(pl.state, pl.world, x, z)) { p.x = x; p.z = z; }
      p.rot = +m.rot || 0; p.mv = !!m.mv; c.ac = Math.max(0, Math.min(3, m.ac | 0));
      return;
    }
    if (m.t === 'a') {
      const agora = Date.now();
      if (agora - c.janela > 1000) { c.janela = agora; c.nAcoes = 0; }
      if (++c.nAcoes > 40) return c.send({ t: 'r', n: m.n, ok: false, msg: 'Devagar!' });
      let r;
      try { r = sim.applyAction(pl.state, pl.world, pid, m.a); } catch (e) { r = { ok: false, msg: 'Erro no servidor.' }; this.log('erro na ação', e); }
      c.send({ t: 'r', n: m.n, ok: !!r.ok, msg: r.msg, got: r.got, id: r.id, quiet: r.quiet });
      if (r.ok) {
        pl.dirty = true;
        const ev = { t: 'A', pid, a: m.a, tk: pl.state.tick };
        for (const o of pl.clientes.values()) o.send(ev);
      }
    }
  }

  snapMsgs(pl) {
    const json = JSON.stringify(pl.state);
    const CH = 48000;
    const n = Math.ceil(json.length / CH);
    const id = (pl.snapId = (pl.snapId || 0) + 1);
    const out = [];
    for (let i = 0; i < n; i++) out.push({ t: 'S', id, i, n, d: json.slice(i * CH, (i + 1) * CH) });
    return out;
  }
  snapshot(pl, send) { for (const m of this.snapMsgs(pl)) send(m); }

  // ------------------------------------------------------------ laço
  tick(dtReal) {
    const agora = Date.now();
    for (const [code, pl] of this.mapa) {
      const ativo = pl.clientes.size > 0 || (pl.vazioDesde && agora - pl.vazioDesde < PAUSA_MS);
      if (!ativo) {
        this.salvar(pl);
        if (code !== PUBLICO || pl.clientes.size === 0) { this.mapa.delete(code); this.log(`planeta ${code} pausado`); }
        continue;
      }
      pl.acc += Math.min(0.5, dtReal);
      let passos = 0;
      while (pl.acc >= sim.SIM_DT && passos < 5) { pl.acc -= sim.SIM_DT; passos++; sim.step(pl.state, pl.world); }
      if (pl.acc > sim.SIM_DT) pl.acc = 0;
      if (passos) pl.dirty = true;
      if (pl.clientes.size) {
        const l = [];
        for (const p of Object.values(pl.state.players)) if (p.online) l.push([p.id, +p.x.toFixed(2), +p.z.toFixed(2), +(+p.rot || 0).toFixed(2), p.mv ? 1 : 0, Math.round(p.health), pl.clientes.get(p.id)?.ac || 0]);
        const P = { t: 'P', l, tk: pl.state.tick };
        for (const c of pl.clientes.values()) c.send(P);
        if (agora - pl.ultimoSnap > SNAP_MS) {
          pl.ultimoSnap = agora;
          const msgs = this.snapMsgs(pl);
          for (const c of pl.clientes.values()) for (const m of msgs) c.send(m);
        }
      }
      if (agora - pl.ultimoSave > SAVE_MS) { try { this.salvar(pl); } catch (e) { this.log('erro ao salvar', e.message); } }
    }
  }

  lista() {
    const out = [];
    for (const pl of this.mapa.values()) out.push({ code: pl.code, online: pl.clientes.size, dia: sim.dayNumber(pl.state) });
    return out;
  }
}
