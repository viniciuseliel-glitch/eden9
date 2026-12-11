// Sessões de jogo: RemoteSession (servidor no minipc via PeerJS) e LocalSession (offline, salva no navegador).
// Interface comum:
//   s.mode ('online'|'offline'), s.planeta, s.state, s.world, s.myId, s.ping
//   s.act(a) → Promise<{ok,msg,got,id}>   s.update(dt)   s.setMyPos(x,z,rot,mv)
//   s.remote: {id: {x,z,rot,mv,health,t}} (alvos de outros jogadores)   s.onLog(fn)   s.onStatus(fn)   s.close()
import { generateWorld } from './world.js';
import * as sim from './sim/index.js';

// ações animadas do jogador que vão junto com a posição (código 1..n na rede)
export const ACOES = ['coletar', 'construir', 'carregar'];

const q = new URLSearchParams(location.search);
export const SERVER_PEER_ID = q.get('srv') || 'eden9-srv-q8m2tz';
const PEERJS_URL = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js';
const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'turn:eu-0.turn.peerjs.com:3478', username: 'peerjs', credential: 'peerjsp' },
  { urls: 'turn:us-0.turn.peerjs.com:3478', username: 'peerjs', credential: 'peerjsp' },
];
const SAVE_KEY = 'eden9-save-v1';

export function myPlayerId() {
  if (q.get('pid')) return 'p' + q.get('pid').replace(/[^a-zA-Z0-9]/g, '').slice(0, 20); // testes com várias abas
  let id = localStorage.getItem('eden9-id');
  if (!id) { id = 'p' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); localStorage.setItem('eden9-id', id); }
  return id;
}

let peerjsPromise = null;
function loadPeerJS() {
  if (window.Peer) return Promise.resolve();
  if (!peerjsPromise) {
    peerjsPromise = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = PEERJS_URL;
      s.onload = () => res();
      s.onerror = () => { peerjsPromise = null; rej(new Error('Sem internet para carregar a rede.')); };
      document.head.append(s);
    });
  }
  return peerjsPromise;
}

class Base {
  constructor() {
    this.logFns = []; this.statusFns = [];
    this.remote = {}; this.ping = 0; this.acc = 0;
    this.lastLogSeq = 0;
  }
  onLog(fn) { this.logFns.push(fn); }
  onStatus(fn) { this.statusFns.push(fn); }
  status(st) { this.statusFns.forEach(f => f(st)); }
  emitLogs(first = false) {
    const s = this.state;
    if (!s) return;
    for (const e of s.log) {
      if (e.n > this.lastLogSeq) {
        this.lastLogSeq = e.n;
        if (!first) this.logFns.forEach(f => f(e));
      }
    }
  }
  me() { return this.state.players[this.myId]; }
  setMyPos(x, z, rot, mv, acao = null) {
    const p = this.me();
    if (!p) return;
    p.x = x; p.z = z; p.rot = rot; p.mv = mv;
    this.acao = ACOES.indexOf(acao) + 1; // 0 = nenhuma (só vai na rede, não no estado)
  }
  stepSim(dt) {
    this.acc += Math.min(0.25, dt);
    let n = 0;
    while (this.acc >= sim.SIM_DT && n < 5) { this.acc -= sim.SIM_DT; sim.step(this.state, this.world); n++; }
    if (this.acc > sim.SIM_DT) this.acc = 0;
    if (n) this.emitLogs();
  }
}

// ------------------------------------------------------------------ offline
export class LocalSession extends Base {
  constructor({ nome, novo = false, seed }) {
    super();
    this.mode = 'offline';
    this.planeta = 'LOCAL';
    this.myId = myPlayerId();
    let saved = null;
    if (!novo) { try { saved = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch {} }
    const sd = saved?.seed ?? (Number(seed) || Math.floor(Math.random() * 1e9));
    this.world = generateWorld(sd);
    this.state = saved?.state || sim.createState(sd, this.world);
    sim.addPlayer(this.state, this.world, this.myId, nome);
    this.emitLogs(!!saved);
    if (!saved) this.lastLogSeq = 0;
    this.saveT = 0;
    setTimeout(() => this.status({ state: 'offline' }), 0);
  }
  act(a) {
    const r = sim.applyAction(this.state, this.world, this.myId, a);
    this.emitLogs();
    return Promise.resolve(r);
  }
  update(dt) {
    this.stepSim(dt);
    this.saveT += dt;
    if (this.saveT > 20) { this.saveT = 0; this.save(); }
  }
  save() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ seed: this.state.seed, state: this.state, salvo: Date.now() })); } catch {}
  }
  close() { this.save(); }
}
export function hasLocalSave() { return !!localStorage.getItem(SAVE_KEY); }
export function deleteLocalSave() { localStorage.removeItem(SAVE_KEY); }

// ------------------------------------------------------------------ online (minipc)
export class RemoteSession extends Base {
  constructor({ nome }) {
    super();
    this.mode = 'online';
    this.nome = nome;
    this.myId = myPlayerId();
    this.pend = new Map(); this.nAct = 0;
    this.chunks = null;
    this.posT = 0; this.closed = false;
    this.lastRespawn = 0;
  }

  // planeta: código, ou null p/ público; criar: true cria um novo
  async connect({ planeta, criar = false, seed } = {}, timeout = 12000) {
    await loadPeerJS();
    this.hello = criar ? { t: 'criar', seed } : { t: 'entrar', planeta: planeta || 'EDEN' };
    this.peer = await new Promise((res, rej) => {
      const peer = new window.Peer({ config: { iceServers: ICE_SERVERS }, debug: 0 });
      const t = setTimeout(() => { try { peer.destroy(); } catch {} rej(new Error('A rede não respondeu.')); }, 9000);
      peer.once('open', () => { clearTimeout(t); res(peer); });
      peer.once('error', (e) => { clearTimeout(t); try { peer.destroy(); } catch {} rej(e); });
    });
    this.peer.on('error', (e) => { if (e?.type === 'peer-unavailable' && this.joined) this.redial(); });
    this.peer.on('disconnected', () => { if (!this.closed) setTimeout(() => { try { this.peer.reconnect(); } catch {} }, 1500); });
    await new Promise((res, rej) => {
      this.pendingJoin = { res, rej };
      this.joinTimer = setTimeout(() => this.failJoin(new Error('O servidor do planeta não respondeu.')), timeout);
      this.dial();
    });
    this.pingTimer = setInterval(() => this.raw({ t: 'ping', c: performance.now() }), 4000);
    return this;
  }

  failJoin(e) {
    clearTimeout(this.joinTimer);
    const p = this.pendingJoin; this.pendingJoin = null;
    if (p) p.rej(e);
  }

  dial() {
    if (this.closed) return;
    try { this.conn?.close(); } catch {}
    const conn = this.conn = this.peer.connect(SERVER_PEER_ID, { reliable: true, serialization: 'raw' });
    conn.on('open', () => {
      const hello = this.joined ? { t: 'entrar', planeta: this.planeta } : this.hello;
      this.raw({ ...hello, id: this.myId, nome: this.nome });
    });
    conn.on('data', (d) => {
      let m;
      try { m = typeof d === 'string' ? JSON.parse(d) : d; } catch { return; }
      if (m) this.onData(m);
    });
    const down = () => {
      if (this.conn !== conn || this.closed) return;
      if (this.joined) this.redial();
    };
    conn.on('close', down);
    conn.on('error', down);
  }

  redial() {
    if (this.redialing || this.closed) return;
    this.redialing = true;
    this.status({ state: 'reconectando' });
    setTimeout(() => { this.redialing = false; this.dial(); }, 2000);
  }

  raw(o) { try { if (this.conn?.open) this.conn.send(JSON.stringify(o)); } catch {} }

  onData(m) {
    switch (m.t) {
      case 'ok':
        this.planeta = m.planeta; this.seed = m.seed;
        if (!this.world || this.world.seed !== m.seed) this.world = generateWorld(m.seed);
        break;
      case 'S': {
        if (!this.chunks || this.chunks.id !== m.id) this.chunks = { id: m.id, parts: new Array(m.n), got: 0 };
        if (!this.chunks.parts[m.i]) { this.chunks.parts[m.i] = m.d; this.chunks.got++; }
        if (this.chunks.got === m.n) {
          const json = this.chunks.parts.join('');
          this.chunks = null;
          try { this.applySnapshot(JSON.parse(json)); } catch (e) { console.warn('snapshot inválido', e); }
        }
        break;
      }
      case 'A':
        if (this.state) {
          try { sim.applyAction(this.state, this.world, m.pid, m.a, { trust: true }); } catch {}
          this.emitLogs();
        }
        break;
      case 'r': {
        const p = this.pend.get(m.n);
        if (p) { this.pend.delete(m.n); p(m); }
        break;
      }
      case 'P':
        for (const [id, x, z, rot, mv, hp, ac] of m.l) {
          if (id === this.myId) continue;
          this.remote[id] = { x, z, rot, mv: !!mv, health: hp, acao: ACOES[(ac | 0) - 1] || null, t: performance.now() };
          const p = this.state?.players[id];
          if (p) { p.x = x; p.z = z; p.rot = rot; p.health = hp; p.online = true; }
        }
        break;
      case 'pong': this.ping = Math.round(performance.now() - m.c); this.status({ state: 'online', ping: this.ping }); break;
      case 'erro':
        if (this.pendingJoin) this.failJoin(new Error(m.texto));
        else this.status({ state: 'erro', texto: m.texto });
        break;
    }
  }

  applySnapshot(st) {
    const old = this.state;
    const meOld = old?.players[this.myId];
    const meNew = st.players[this.myId];
    if (meOld && meNew && (meNew.respawned || 0) === (meOld.respawned || 0)) {
      // a posição do meu corpo é minha (previsão local)
      meNew.x = meOld.x; meNew.z = meOld.z; meNew.rot = meOld.rot; meNew.mv = meOld.mv;
    }
    this.state = st;
    const first = !old;
    this.emitLogs(first);
    if (first) {
      this.joined = true;
      clearTimeout(this.joinTimer);
      const p = this.pendingJoin; this.pendingJoin = null;
      p?.res();
      this.status({ state: 'online', ping: this.ping });
    } else if (this.redialing === false || this.statusOff) {
      this.status({ state: 'online', ping: this.ping });
    }
  }

  act(a) {
    const n = ++this.nAct;
    return new Promise((res) => {
      this.pend.set(n, res);
      this.raw({ t: 'a', n, a });
      setTimeout(() => { if (this.pend.has(n)) { this.pend.delete(n); res({ ok: false, msg: 'Sem resposta do servidor.' }); } }, 6000);
    });
  }

  update(dt) {
    if (!this.state) return;
    this.stepSim(dt);
    this.posT += dt;
    if (this.posT >= 0.1) {
      this.posT = 0;
      const p = this.me();
      if (p) this.raw({ t: 'pos', x: +p.x.toFixed(2), z: +p.z.toFixed(2), rot: +(p.rot || 0).toFixed(2), mv: p.mv ? 1 : 0, ac: this.acao || 0 });
    }
  }

  close() {
    this.closed = true;
    clearInterval(this.pingTimer);
    try { this.conn?.close(); } catch {}
    try { this.peer?.destroy(); } catch {}
  }
}

// Tenta online; se falhar, avisa (o menu decide se cai para offline)
export async function connectOnline(opts) {
  const s = new RemoteSession(opts);
  await s.connect(opts);
  return s;
}
