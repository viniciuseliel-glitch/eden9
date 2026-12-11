// ÉDEN-9 — inicialização, laço principal, movimento, câmera e interação.
import { BUILDINGS, ITEMS, REACH, WORLD_SIZE, DEPOSITS } from './data.js';
import { FLORA } from './world.js';
import * as sim from './sim/index.js';
import { LocalSession, connectOnline, hasLocalSave } from './net.js';
import { createRenderer } from './render/index.js';
import { audio } from './audio.js';
import { UI } from './ui.js';
import { VERSION } from './version.js';
import { createMinimapa } from './minimapa.js';

const q = new URLSearchParams(location.search);
const DEBUG = q.has('debug');
const $ = (id) => document.getElementById(id);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (isTouch) document.body.classList.add('toque');

// ------------------------------------------------------------------ estado do cliente
const G = {
  sess: null, R: null, ui: null, t: 0,
  me: { x: 0, z: 0, rot: 0, moving: false, vx: 0, vz: 0 },
  others: {},                 // id → {x,z,rot,mv} interpolados
  cam: { yaw: Math.PI * 0.25, dist: isTouch ? 20 : 24, yawT: Math.PI * 0.25, distT: isTouch ? 20 : 24 },
  keys: {}, joy: { x: 0, z: 0 },
  mode: 'normal',             // normal | build | cable
  build: null,                // {type, x, y, rot, cells?, start?}
  cableFrom: null,
  pointer: null, hoverCell: null, selectedId: null,
  walkTo: null,               // {x,z, then: fn}
  gatherHold: false, gatherT: 0, lastGatherCell: null,
  dirty: true, t: 0, fps: 0,
};
window.__eden = G;

// ------------------------------------------------------------------ tela inicial
$('versao').textContent = 'v' + VERSION;
$('nome').value = q.get('nome') || localStorage.getItem('eden9-nome') || '';
if (q.get('planeta')) $('codigo').value = q.get('planeta').toUpperCase();
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; $('btn-instalar').classList.remove('oculto'); });
$('btn-instalar').onclick = async () => { if (!deferredInstall) return; deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; $('btn-instalar').classList.add('oculto'); };
if (!hasLocalSave()) $('btn-offline').textContent = '🔒 Jogar offline (sozinho)';
else $('btn-offline').textContent = '🔒 Continuar offline';
if ('serviceWorker' in navigator && location.protocol !== 'file:' && !DEBUG) navigator.serviceWorker.register('sw.js').catch(() => {});

function nome() { const n = ($('nome').value || '').trim() || 'Kai'; localStorage.setItem('eden9-nome', n); return n; }
function carregando(on, txt) { $('carregando').classList.toggle('oculto', !on); if (txt) $('carregando-txt').textContent = txt; }

async function iniciar(tipo) {
  audio.init();
  const n = nome();
  $('inicio-msg').textContent = '';
  carregando(true, tipo === 'offline' ? 'Gerando o planeta…' : 'Conectando ao servidor do planeta…');
  try {
    let sess;
    if (tipo === 'offline') sess = new LocalSession({ nome: n, novo: q.has('novo'), seed: q.get('seed') });
    else if (tipo === 'criar') sess = await connectOnline({ nome: n, criar: true, seed: q.get('seed') });
    else sess = await connectOnline({ nome: n, planeta: tipo === 'codigo' ? $('codigo').value.trim().toUpperCase() : 'EDEN' });
    comecar(sess);
  } catch (e) {
    carregando(false);
    $('inicio-msg').textContent = (e?.message || 'Falhou.') + (tipo !== 'offline' ? ' Você pode jogar offline enquanto isso.' : '');
  }
}
$('btn-online').onclick = () => iniciar('online');
$('btn-entrar').onclick = () => { if ($('codigo').value.trim()) iniciar('codigo'); };
$('btn-criar').onclick = () => iniciar('criar');
$('btn-offline').onclick = () => iniciar('offline');
if (DEBUG && q.has('auto')) setTimeout(() => iniciar(q.get('auto') === 'online' ? 'online' : 'offline'), 50);

// ------------------------------------------------------------------ começar o jogo
function qualidadeInicial() {
  const salva = localStorage.getItem('eden9-qualidade');
  if (salva) return salva;
  if (isTouch) return (navigator.hardwareConcurrency || 4) >= 8 ? 'media' : 'baixa';
  return 'alta';
}

// Se o jogador não escolheu a qualidade, baixa um nível quando passa 6 s seguidos abaixo de 28 fps
// (só com a aba visível e depois de 10 s de jogo, para não pegar o carregamento).
let lentoS = 0;
function ajusteAutomatico() {
  if (!G.R || !G.sess || document.hidden || G.t < 10) { lentoS = 0; return; }
  if (localStorage.getItem('eden9-qualidade')) return;
  lentoS = G.fps < 28 ? lentoS + 1 : 0;
  if (lentoS < 6) return;
  lentoS = 0;
  const prox = { alta: 'media', media: 'baixa' }[G.R.quality];
  if (!prox) return;
  G.R.setQuality(prox);
  G.ui.aviso(`Gráficos ajustados para "${prox === 'media' ? 'média' : 'baixa'}" para o jogo ficar mais fluido. Dá para mudar no menu.`);
}

function comecar(sess) {
  G.sess = sess;
  const p = sess.me();
  G.me.x = p.x; G.me.z = p.z;
  if (!G.R) G.R = createRenderer($('cena'), sess.world, { quality: qualidadeInicial() });
  G.mini = createMinimapa($('minimapa'), sess.world); G.miniT = 0;
  G.ui = new UI(G, { sim, act, audio, setMode, startBuild, onQuality: (qq) => { G.R.setQuality(qq); localStorage.setItem('eden9-qualidade', qq); }, sair });
  sess.onLog((e) => G.ui.log(e));
  sess.onStatus((st) => G.ui.netStatus(st));
  G.ui.netStatus({ state: sess.mode === 'online' ? 'online' : 'offline' });
  // falas recentes ao entrar
  const recentes = sess.state.log.slice(-2);
  setTimeout(() => recentes.forEach(e => G.ui.log(e)), 600);
  $('inicio').classList.add('oculto');
  $('hud').classList.remove('oculto');
  carregando(false);
  if (DEBUG) $('debug').classList.remove('oculto');
  if (sess.mode === 'online') history.replaceState(null, '', '?planeta=' + sess.planeta + (DEBUG ? '&debug' : ''));
}

function sair() {
  try { G.sess?.close(); } catch {}
  location.href = location.pathname;
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (G.sess?.mode === 'offline') G.sess.save(); audio.suspend(); }
  else audio.resume();
});
window.addEventListener('pagehide', () => { if (G.sess?.mode === 'offline') G.sess.save(); });

// ------------------------------------------------------------------ ações
const ganhoTexto = (got) => Object.entries(got || {}).map(([k, n]) => `+${n} ${ITEMS[k]?.nome || k}`).join('  ');

async function act(a, { quiet = false } = {}) {
  if (!G.sess) return { ok: false };
  const r = await G.sess.act(a);
  if (!r.ok && !quiet && !r.quiet && r.msg) { G.ui.aviso(r.msg, 'erro'); audio.play('erro'); }
  // pegar/guardar itens: o astronauta anda um pouco com uma caixa nos braços
  if (r.ok && ((a.k === 'take' && Object.keys(r.got || {}).length) || a.k === 'put')) { G.acao = 'carregar'; G.acaoAte = performance.now() + 2200; }
  G.dirty = true;
  return r;
}

function setMode(m) {
  G.mode = m;
  if (m !== 'build') { G.build = null; $('colocar').classList.add('oculto'); }
  if (m !== 'cable') G.cableFrom = null;
  if (m !== 'cut') G.cutCable = null;
  const fio = m === 'cable' || m === 'cut';
  document.body.classList.toggle('modo-fio', fio);
  $('btn-cabo').classList.toggle('ativo', fio);
  $('barra-cabo').classList.toggle('oculto', !fio);
  $('cabo-ligar').classList.toggle('ativo', m === 'cable');
  $('cabo-cortar').classList.toggle('ativo', m === 'cut');
  $('cabo-dica').textContent = m === 'cut'
    ? (isTouch ? 'Toque num fio para marcar, toque de novo para cortar.' : 'Clique num fio para cortar.')
    : 'Toque numa construção, depois em outra.';
}

// fio mais perto de um ponto do chão (distância ao segmento entre os centros das construções)
function caboPerto(pt, maxD = 1.3) {
  if (!pt) return null;
  const s = G.sess.state;
  let best = null, bd = maxD;
  for (const c of s.cables || []) {
    const A = s.b[c.a], B = s.b[c.b];
    if (!A || !B) continue;
    const a = sim.bCenter(A), b = sim.bCenter(B);
    const vx = b.x - a.x, vz = b.z - a.z, L2 = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((pt.x - a.x) * vx + (pt.z - a.z) * vz) / L2));
    const d = Math.hypot(pt.x - (a.x + vx * t), pt.z - (a.z + vz * t));
    if (d < bd) { bd = d; best = { a: c.a, b: c.b }; }
  }
  return best;
}
async function cortarCabo(c) {
  const r = await act({ k: 'uncable', a: c.a, b: c.b });
  if (r.ok) {
    const s = G.sess.state, A = s.b[c.a], B = s.b[c.b];
    if (A && B) { const a = sim.bCenter(A), b = sim.bCenter(B); G.R.fx('faisca', (a.x + b.x) / 2, (a.z + b.z) / 2); }
    audio.play('remover');
    G.ui.aviso('Fio cortado. O cobre voltou para a mochila.');
  }
  G.cutCable = null;
  return r;
}
G.cortarCabo = cortarCabo;

function startBuild(type) {
  setMode('build');
  const d = BUILDINGS[type];
  // fantasma começa na frente do jogador
  const fx = Math.sin(G.me.rot) * 2.5, fz = Math.cos(G.me.rot) * 2.5;
  G.build = { type, x: Math.floor(G.me.x + fx - d.w / 2 + 0.5), y: Math.floor(G.me.z + fz - d.h / 2 + 0.5), rot: G.build?.rot ?? 0, start: null, cells: null };
  $('colocar').classList.remove('oculto');
  atualizaColocar();
  G.ui.fecharPainel();
}

function atualizaColocar() {
  const b = G.build;
  if (!b) return;
  const d = BUILDINGS[b.type];
  const s = G.sess.state;
  let txt = `<b>${d.nome}</b>`;
  if (b.type === 'esteira') txt += b.start ? ' — toque no fim da linha' : ' — toque no início';
  const ok = b.cells ? true : sim.canPlace(s, G.sess.world, b.type, b.x, b.y, b.rot);
  const pago = sim.canPay(s, G.sess.me(), d.cost);
  if (!b.cells && !ok.ok) txt += `<br><small style="color:#ff8a8a">${ok.msg}</small>`;
  else if (!pago) txt += '<br><small style="color:#ff8a8a">Faltam materiais</small>';
  $('colocar-info').innerHTML = txt;
  b.ok = (b.cells ? true : ok.ok) && pago;
}

function linhaEsteira(a, b) {
  // caminho em L de a até b; rot segue a direção
  const cells = [];
  let [x, y] = a;
  const dx = Math.sign(b[0] - x), dy = Math.sign(b[1] - y);
  const horizFirst = Math.abs(b[0] - x) >= Math.abs(b[1] - y);
  const push = (cx, cy, rot) => cells.push([cx, cy, rot]);
  if (horizFirst) {
    while (x !== b[0]) { push(x, y, dx > 0 ? 0 : 2); x += dx; }
    while (y !== b[1]) { push(x, y, dy > 0 ? 1 : 3); y += dy; }
    push(x, y, dy ? (dy > 0 ? 1 : 3) : (dx > 0 ? 0 : dx < 0 ? 2 : G.build.rot));
  } else {
    while (y !== b[1]) { push(x, y, dy > 0 ? 1 : 3); y += dy; }
    while (x !== b[0]) { push(x, y, dx > 0 ? 0 : 2); x += dx; }
    push(x, y, dx ? (dx > 0 ? 0 : 2) : (dy > 0 ? 1 : dy < 0 ? 3 : G.build.rot));
  }
  return cells.slice(0, 64);
}

async function confirmarColocar() {
  const b = G.build;
  if (!b) return;
  if (b.type === 'esteira') {
    const cells = b.cells || [[b.x, b.y, b.rot]];
    const r = await act({ k: 'belts', cells });
    if (r.ok) { audio.play('construir'); G.R.fx('construir', cells[0][0] + 0.5, cells[0][1] + 0.5); G.acao = 'construir'; G.acaoAte = performance.now() + 1200; }
    b.start = null; b.cells = null;
    atualizaColocar();
    return;
  }
  const r = await act({ k: 'build', type: b.type, x: b.x, y: b.y, rot: b.rot });
  if (r.ok) {
    const d = BUILDINGS[b.type];
    audio.play('construir', { x: b.x, z: b.y });
    G.acao = 'construir'; G.acaoAte = performance.now() + 1400;
    if (!G.me.moving) G.me.rot = Math.atan2(b.x + d.w / 2 - G.me.x, b.y + d.h / 2 - G.me.z);
    G.R.fx('construir', b.x + d.w / 2, b.y + d.h / 2);
    if (!sim.canPay(G.sess.state, G.sess.me(), d.cost)) setMode('normal');
    else atualizaColocar();
  }
}
$('col-ok').onclick = confirmarColocar;
$('col-cancelar').onclick = () => setMode('normal');
$('cabo-ligar').onclick = () => { audio.play('clique'); setMode('cable'); };
$('cabo-cortar').onclick = () => { audio.play('clique'); setMode('cut'); };
$('cabo-fechar').onclick = () => setMode('normal');
$('col-girar').onclick = () => { if (G.build) { G.build.rot = (G.build.rot + 1) & 3; if (G.build.cells) G.build.cells = G.build.cells.map(c => [c[0], c[1], G.build.rot]); atualizaColocar(); } };

// ------------------------------------------------------------------ o que há numa célula
function alvoNaCelula(cx, cy) {
  const s = G.sess.state, w = G.sess.world;
  if (cx < 0 || cy < 0 || cx >= WORLD_SIZE || cy >= WORLD_SIZE) return null;
  const b = sim.buildingAt(s, w, cx, cy);
  if (b) return { kind: 'b', b };
  const i = cy * WORLD_SIZE + cx;
  const fi = w.floraAt[i];
  if (fi >= 0 && !(i in s.floraCut)) return { kind: 'f', cell: [cx, cy], nome: FLORA[w.flora[fi].t].nome };
  const dep = w.deposit[i];
  if (dep && DEPOSITS[dep].item && sim.depositoEm(s, w, i)) return { kind: 'd', cell: [cx, cy], nome: DEPOSITS[dep].nome, item: DEPOSITS[dep].item };
  return null;
}

function recursoProximo() {
  // procura recurso coletável mais perto do jogador dentro do alcance
  const s = G.sess.state, w = G.sess.world;
  let best = null, bd = REACH;
  const px = G.me.x, pz = G.me.z;
  for (let y = Math.floor(pz - REACH); y <= pz + REACH; y++) for (let x = Math.floor(px - REACH); x <= px + REACH; x++) {
    const t = alvoNaCelula(x, y);
    if (!t || t.kind === 'b') continue;
    const d = Math.hypot(x + 0.5 - px, y + 0.5 - pz);
    if (d < bd) { bd = d; best = t; }
  }
  return best;
}

async function coletar(cell) {
  const [x, y] = cell;
  G.me.rot = Math.atan2(x + 0.5 - G.me.x, y + 0.5 - G.me.z);
  const r = await act({ k: 'gather', x, y }, { quiet: true });
  if (r.ok) {
    G.acaoAte = performance.now() + 650; G.acao = 'coletar';
    const it = Object.keys(r.got || {})[0];
    audio.play('coleta', { item: it });
    G.R.fx('coleta', x + 0.5, y + 0.5, { cor: ITEMS[it]?.cor || '#fff' });
    G.ui.flutua(ganhoTexto(r.got), x + 0.5, y + 0.5);
  } else if (r.msg && !r.quiet) G.ui.aviso(r.msg, 'erro');
  return r;
}

// ------------------------------------------------------------------ seta-guia da missão
// Aponta para o alvo mais próximo do objetivo atual (jazida do item, ruína não visitada, construção sem energia).
let alvoT = 0, alvoAtual = null;
function calcAlvoMissao() {
  const s = G.sess.state, w = G.sess.world, m = sim.currentMission(s);
  if (!m || !m.obj) return null;
  const o = m.obj, px = G.me.x, pz = G.me.z, N = w.N;
  if (o.tipo === 'coletar') {
    const dep = Object.keys(DEPOSITS).find(k => DEPOSITS[k].item === o.item);
    if (!dep) return null;
    const want = +dep, cx = Math.floor(px), cz = Math.floor(pz);
    for (let r = 0; r < 45; r++) {
      let best = null, bd = 1e9;
      for (let y = cz - r; y <= cz + r; y++) for (let x = cx - r; x <= cx + r; x++) {
        if (Math.max(Math.abs(x - cx), Math.abs(y - cz)) !== r || x < 0 || y < 0 || x >= N || y >= N) continue;
        if (w.deposit[y * N + x] === want && sim.depositoEm(s, w, y * N + x)) { const d = Math.hypot(x + 0.5 - px, y + 0.5 - pz); if (d < bd) { bd = d; best = { x: x + 0.5, z: y + 0.5 }; } }
      }
      if (best) return { ...best, txt: DEPOSITS[dep].nome };
    }
    return null;
  }
  if (o.tipo === 'ruinas') {
    let best = null, bd = 1e9;
    for (const ru of w.ruins) {
      if (s.stats.ruins.includes(ru.i)) continue;
      const d = Math.hypot(ru.x - px, ru.z - pz);
      if (d < bd) { bd = d; best = { x: ru.x, z: ru.z, txt: 'Ruína' }; }
    }
    return best;
  }
  if (o.tipo === 'energizado') {
    const b = Object.values(s.b).find(b => b.type === o.id);
    if (b) { const c = sim.bCenter(b); return { x: c.x, z: c.z, txt: 'Ligue com cabo' }; }
  }
  return null;
}
function atualizaSeta(dt) {
  const el = $('seta');
  alvoT -= dt;
  if (alvoT <= 0) { alvoT = 0.5; alvoAtual = calcAlvoMissao(); }
  const a = alvoAtual;
  const longe = a && Math.hypot(a.x - G.me.x, a.z - G.me.z) > 5;
  if (!a || !longe || G.mode === 'build' || !$('painel').classList.contains('oculto')) { el.classList.add('oculto'); return; }
  const w = G.sess.world;
  const p = G.R.toScreen(a.x, w.heightAt(a.x, a.z) + 1.6, a.z);
  const W = innerWidth, H = innerHeight, mx = Math.min(90, W * 0.2), top = 120, bot = 150;
  const dentro = p.visible && p.x > mx && p.x < W - mx && p.y > top && p.y < H - bot;
  const dist = Math.round(Math.hypot(a.x - G.me.x, a.z - G.me.z));
  el.classList.remove('oculto');
  el.classList.toggle('borda', !dentro);
  $('seta-txt').textContent = `${a.txt} · ${dist} m`;
  if (dentro) { el.style.left = p.x + 'px'; el.style.top = p.y + 'px'; $('seta-ic').style.transform = 'rotate(180deg)'; return; }
  // fora da tela: seta na borda, apontando para o alvo
  // direção no chão relativa à câmera: "para frente" na tela = (-sin yaw, -cos yaw); direita = (cos yaw, -sin yaw)
  const cx = W / 2, cy = H / 2, yaw = G.cam.yaw;
  const gx = a.x - G.me.x, gz = a.z - G.me.z;
  const dx = gx * Math.cos(yaw) - gz * Math.sin(yaw);
  const dy = gx * Math.sin(yaw) + gz * Math.cos(yaw); // tela: y para baixo = para trás
  const ang = Math.atan2(dy, dx);
  const k = Math.min((W / 2 - mx) / Math.max(1e-3, Math.abs(Math.cos(ang))), (H / 2 - Math.max(top, bot)) / Math.max(1e-3, Math.abs(Math.sin(ang))));
  el.style.left = (cx + Math.cos(ang) * k) + 'px'; el.style.top = (cy + Math.sin(ang) * k) + 'px';
  $('seta-ic').style.transform = `rotate(${ang * 180 / Math.PI + 90}deg)`;
}

// animação de ação do meu jogador (vai para a cena e para a rede)
function acaoAtual() { return G.acao && performance.now() < G.acaoAte ? G.acao : (G.gatherHold ? 'coletar' : null); }

// ------------------------------------------------------------------ toque/clique no mundo
async function tocarMundo(pt) {
  if (!pt || !G.sess) return;
  const cx = Math.floor(pt.x), cy = Math.floor(pt.z);
  const s = G.sess.state, w = G.sess.world;
  if (G.mode === 'build' && G.build) {
    const d = BUILDINGS[G.build.type];
    if (G.build.type === 'esteira') {
      if (!G.build.start) { G.build.start = [cx, cy]; G.build.x = cx; G.build.y = cy; G.build.cells = [[cx, cy, G.build.rot]]; }
      else { G.build.cells = linhaEsteira(G.build.start, [cx, cy]); if (!isTouch) await confirmarColocar(); }
      atualizaColocar();
      return;
    }
    const nx = Math.floor(pt.x - d.w / 2 + 0.5), ny = Math.floor(pt.z - d.h / 2 + 0.5);
    if (!isTouch || (nx === G.build.x && ny === G.build.y)) { G.build.x = nx; G.build.y = ny; atualizaColocar(); await confirmarColocar(); }
    else { G.build.x = nx; G.build.y = ny; atualizaColocar(); }
    return;
  }
  if (G.mode === 'cut') {
    const c = caboPerto(pt);
    if (!c) { if (G.cutCable) G.cutCable = null; else G.ui.aviso('Nenhum fio aqui. Toque em cima de um fio.'); return; }
    const mesmo = G.cutCable && ((G.cutCable.a === c.a && G.cutCable.b === c.b) || (G.cutCable.a === c.b && G.cutCable.b === c.a));
    if (isTouch && !mesmo) { G.cutCable = c; audio.play('clique'); return; }
    await cortarCabo(c);
    return;
  }
  const t = alvoNaCelula(cx, cy);
  if (G.mode === 'cable') {
    if (!t || t.kind !== 'b' || !BUILDINGS[t.b.type].conn) { if (G.cableFrom) { G.cableFrom = null; G.ui.aviso('Cabo cancelado.'); } else if (!t) setMode('normal'); return; }
    if (!G.cableFrom) { G.cableFrom = t.b.id; G.selectedId = t.b.id; audio.play('clique'); return; }
    if (G.cableFrom === t.b.id) { G.cableFrom = null; return; }
    const r = await act({ k: 'cable', a: G.cableFrom, b: t.b.id });
    if (r.ok) {
      audio.play('cabo');
      const c = sim.bCenter(t.b); G.R.fx('faisca', c.x, c.z);
      G.cableFrom = t.b.id; // continua a partir deste (corrente de cabos)
    }
    return;
  }
  // modo normal
  if (t?.kind === 'b') { G.selectedId = t.b.id; G.ui.abrirConstrucao(t.b.id); audio.play('clique'); return; }
  if (t && (t.kind === 'd' || t.kind === 'f')) {
    const d = Math.hypot(cx + 0.5 - G.me.x, cy + 0.5 - G.me.z);
    if (d <= REACH) { coletar([cx, cy]); G.lastGatherCell = [cx, cy]; }
    else G.walkTo = { x: cx + 0.5, z: cy + 0.5, stop: REACH - 0.6, then: () => { coletar([cx, cy]); G.lastGatherCell = [cx, cy]; } };
    return;
  }
  G.selectedId = null;
  G.ui.fecharPainel(true);
  if (sim.walkable(s, w, pt.x, pt.z)) G.walkTo = { x: pt.x, z: pt.z, stop: 0.15 };
}

// ------------------------------------------------------------------ entrada: teclado
const KEYMAP = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r' };
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (!G.sess) return;
  if (KEYMAP[e.code]) { G.keys[KEYMAP[e.code]] = true; G.walkTo = null; e.preventDefault(); }
  if (e.code === 'KeyQ') G.cam.yawT += Math.PI / 4;
  if (e.code === 'KeyE') G.cam.yawT -= Math.PI / 4;
  if (e.code === 'KeyR' && G.build) $('col-girar').onclick();
  if (e.code === 'Escape') { setMode('normal'); G.ui.fecharPainel(true); }
  if (e.code === 'KeyB') G.ui.abrir('construir');
  if (e.code === 'KeyC') setMode(G.mode === 'cable' ? 'normal' : 'cable');
  if (e.code === 'KeyX') setMode(G.mode === 'cut' ? 'normal' : 'cut');
  if (e.code === 'KeyI' || e.code === 'Tab') { e.preventDefault(); G.ui.abrir('inventario'); }
  if (e.code === 'KeyF' || e.code === 'Space') { G.gatherHold = true; e.preventDefault(); }
});
addEventListener('keyup', (e) => {
  if (KEYMAP[e.code]) G.keys[KEYMAP[e.code]] = false;
  if (e.code === 'KeyF' || e.code === 'Space') G.gatherHold = false;
});

// ------------------------------------------------------------------ entrada: mouse / toque no canvas
const cv = $('cena');
const toques = new Map();
let gesto = null; // {tipo:'tap'|'girar'|'pinça', ...}
cv.addEventListener('contextmenu', (e) => e.preventDefault());
cv.addEventListener('pointerdown', (e) => {
  cv.setPointerCapture(e.pointerId);
  toques.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now(), btn: e.button });
  if (toques.size === 2) {
    const [a, b] = [...toques.values()];
    gesto = { tipo: 'pinca', d0: Math.hypot(a.x - b.x, a.y - b.y), a0: Math.atan2(b.y - a.y, b.x - a.x), dist0: G.cam.distT, yaw0: G.cam.yawT };
  } else if (toques.size === 1) gesto = { tipo: e.button === 2 ? 'girar' : 'tap' };
});
cv.addEventListener('pointermove', (e) => {
  if (G.R && G.sess) {
    G.pointer = G.R.pick(e.clientX, e.clientY);
    if (G.pointer) G.hoverCell = [Math.floor(G.pointer.x), Math.floor(G.pointer.z)];
    if (!isTouch && G.mode === 'cut') G.cutCable = caboPerto(G.pointer);
    // fantasma segue o mouse no PC
    if (!isTouch && G.build && G.pointer) {
      const d = BUILDINGS[G.build.type];
      if (G.build.type === 'esteira') {
        if (G.build.start) G.build.cells = linhaEsteira(G.build.start, G.hoverCell);
        else { G.build.x = G.hoverCell[0]; G.build.y = G.hoverCell[1]; }
      } else { G.build.x = Math.floor(G.pointer.x - d.w / 2 + 0.5); G.build.y = Math.floor(G.pointer.z - d.h / 2 + 0.5); }
      atualizaColocar();
    }
  }
  const t = toques.get(e.pointerId);
  if (!t) return;
  const dx = e.clientX - t.x, dy = e.clientY - t.y;
  t.x = e.clientX; t.y = e.clientY;
  if (gesto?.tipo === 'pinca' && toques.size >= 2) {
    const [a, b] = [...toques.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    G.cam.distT = Math.max(8, Math.min(60, gesto.dist0 * gesto.d0 / Math.max(20, d)));
    G.cam.yawT = gesto.yaw0 - (ang - gesto.a0);
    return;
  }
  const moved = Math.hypot(t.x - t.x0, t.y - t.y0);
  if (gesto?.tipo === 'tap' && moved > 12) {
    // arrastar com 1 dedo: no modo construir move o fantasma; senão gira a câmera
    gesto.tipo = G.mode === 'build' && isTouch ? 'arrastaFantasma' : 'girar';
  }
  if (gesto?.tipo === 'girar') G.cam.yawT -= dx * 0.008;
  if (gesto?.tipo === 'arrastaFantasma' && G.build) {
    const pt = G.R.pick(e.clientX, e.clientY);
    if (pt) {
      const d = BUILDINGS[G.build.type];
      if (G.build.type === 'esteira') {
        const c = [Math.floor(pt.x), Math.floor(pt.z)];
        if (!G.build.start) G.build.start = [Math.floor(G.R.pick(t.x0, t.y0)?.x ?? c[0]), Math.floor(G.R.pick(t.x0, t.y0)?.z ?? c[1])];
        G.build.cells = linhaEsteira(G.build.start, c);
      } else { G.build.x = Math.floor(pt.x - d.w / 2 + 0.5); G.build.y = Math.floor(pt.z - d.h / 2 + 0.5); }
      atualizaColocar();
    }
  }
});
const fimToque = (e) => {
  const t = toques.get(e.pointerId);
  toques.delete(e.pointerId);
  if (!t) return;
  if (gesto?.tipo === 'tap' && toques.size === 0 && performance.now() - t.t0 < 600) {
    tocarMundo(G.R?.pick(e.clientX, e.clientY));
  }
  if (toques.size === 0) gesto = null;
};
cv.addEventListener('pointerup', fimToque);
cv.addEventListener('pointercancel', fimToque);
cv.addEventListener('wheel', (e) => { e.preventDefault(); G.cam.distT = Math.max(8, Math.min(60, G.cam.distT * (1 + Math.sign(e.deltaY) * 0.12))); }, { passive: false });

// joystick virtual flutuante: encostou na zona (metade de baixo à esquerda), a base aparece sob o dedo.
// Toque curto sem arrastar vale como toque no mundo (coletar, andar até, abrir máquina).
const joy = $('joystick'), joyBase = $('joy-base'), manche = $('manche');
let joyId = null, joyC = null, joy0 = null;
const JOY_R = () => joyBase.offsetWidth / 2 - 8;
joy.addEventListener('pointerdown', (e) => {
  if (joyId !== null) return;
  joyId = e.pointerId; joy.setPointerCapture(e.pointerId);
  joy0 = { x: e.clientX, y: e.clientY, t: performance.now(), longe: false };
  const z = joy.getBoundingClientRect(), r = JOY_R() + 8;
  // centro da base onde o dedo encostou (sem deixar a base sair da zona)
  joyC = { x: Math.max(z.left + r, Math.min(z.right - r, e.clientX)), y: Math.max(z.top + r, Math.min(z.bottom - r, e.clientY)) };
  joyBase.style.left = (joyC.x - z.left - r) + 'px'; joyBase.style.top = (joyC.y - z.top - r) + 'px'; joyBase.style.bottom = 'auto';
  joy.classList.add('ativo');
  moverJoy(e);
});
joy.addEventListener('pointermove', (e) => { if (e.pointerId === joyId) moverJoy(e); });
const soltaJoy = (e) => {
  if (e.pointerId !== joyId) return;
  joyId = null; G.joy.x = G.joy.z = 0; manche.style.transform = '';
  joy.classList.remove('ativo'); joyBase.style.left = joyBase.style.top = joyBase.style.bottom = '';
  if (e.type === 'pointerup' && joy0 && !joy0.longe && performance.now() - joy0.t < 350 && G.R && G.sess) tocarMundo(G.R.pick(e.clientX, e.clientY));
  joy0 = null;
};
joy.addEventListener('pointerup', soltaJoy);
joy.addEventListener('pointercancel', soltaJoy);
function moverJoy(e) {
  let dx = e.clientX - joyC.x, dy = e.clientY - joyC.y;
  const max = JOY_R(), m = Math.hypot(dx, dy);
  if (joy0 && Math.hypot(e.clientX - joy0.x, e.clientY - joy0.y) > 10) { if (!joy0.longe) G.walkTo = null; joy0.longe = true; }
  if (!joy0?.longe) { G.joy.x = G.joy.z = 0; manche.style.transform = ''; return; }
  if (m > max) {
    // dedo passou da borda: a base acompanha (não precisa voltar o dedo para o centro)
    const z = joy.getBoundingClientRect(), r = max + 8, ex = m - max;
    joyC.x = Math.max(z.left + r, Math.min(z.right - r, joyC.x + dx / m * ex));
    joyC.y = Math.max(z.top + r, Math.min(z.bottom - r, joyC.y + dy / m * ex));
    joyBase.style.left = (joyC.x - z.left - r) + 'px'; joyBase.style.top = (joyC.y - z.top - r) + 'px';
    dx = e.clientX - joyC.x; dy = e.clientY - joyC.y;
    const m2 = Math.hypot(dx, dy); if (m2 > max) { dx *= max / m2; dy *= max / m2; }
  }
  manche.style.transform = `translate(${dx}px, ${dy}px)`;
  // curva suave: pouco desvio = andar devagar e preciso; borda = velocidade total
  const n = Math.min(1, Math.hypot(dx, dy) / max), k = n < 0.12 ? 0 : Math.min(1, (n - 0.12) / 0.78);
  G.joy.x = n ? dx / (n * max) * k : 0; G.joy.z = n ? dy / (n * max) * k : 0;
}

// ------------------------------------------------------------------ movimento do jogador
const SPEED = 5.2;
function moverJogador(dt) {
  const s = G.sess.state, w = G.sess.world;
  const p = G.sess.me();
  if (!p) return;
  if (p.health <= 0) { G.me.moving = false; return; }
  // se o servidor/simulação me teleportou (renascer), aceito
  if (G.lastRespawn !== (p.respawned || 0)) { G.lastRespawn = p.respawned || 0; G.me.x = p.x; G.me.z = p.z; G.walkTo = null; }
  let ix = 0, iz = 0;
  if (G.keys.f) iz -= 1; if (G.keys.b) iz += 1; if (G.keys.l) ix -= 1; if (G.keys.r) ix += 1;
  ix += G.joy.x; iz += G.joy.z;
  let mx = 0, mz = 0;
  const yaw = G.cam.yaw;
  if (Math.hypot(ix, iz) > 0.08) {
    // relativo à câmera: "frente" = direção para onde a câmera olha
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    mx = rx * ix + fx * -iz; mz = rz * ix + fz * -iz;
    const m = Math.hypot(mx, mz); if (m > 1) { mx /= m; mz /= m; }
  } else if (G.walkTo) {
    const dx = G.walkTo.x - G.me.x, dz = G.walkTo.z - G.me.z, d = Math.hypot(dx, dz);
    if (d <= (G.walkTo.stop ?? 0.2)) { const fn = G.walkTo.then; G.walkTo = null; fn?.(); }
    else { mx = dx / d; mz = dz / d; }
  }
  const sp = SPEED * (p.o2 <= 0 ? 0.55 : 1) * dt;
  let moved = false;
  if (mx || mz) {
    const nx = G.me.x + mx * sp, nz = G.me.z + mz * sp;
    // preso dentro de uma construção (ex.: construíram em cima): deixa andar até sair
    const preso = !sim.walkable(s, w, G.me.x, G.me.z) && !w.blocked[Math.floor(nz) * WORLD_SIZE + Math.floor(nx)] && nx > 3 && nz > 3 && nx < WORLD_SIZE - 3 && nz < WORLD_SIZE - 3;
    if (preso || sim.walkable(s, w, nx, nz)) { G.me.x = nx; G.me.z = nz; moved = true; }
    else if (sim.walkable(s, w, nx, G.me.z)) { G.me.x = nx; moved = true; }
    else if (sim.walkable(s, w, G.me.x, nz)) { G.me.z = nz; moved = true; }
    else if (G.walkTo) G.walkTo = null;
    const alvo = Math.atan2(mx, mz);
    let dr = alvo - G.me.rot; while (dr > Math.PI) dr -= 2 * Math.PI; while (dr < -Math.PI) dr += 2 * Math.PI;
    G.me.rot += dr * Math.min(1, dt * 12);
  }
  G.me.moving = moved;
  G.sess.setMyPos(G.me.x, G.me.z, G.me.rot, moved, acaoAtual());
  if (moved) { G.passoT = (G.passoT || 0) + dt; if (G.passoT > 0.36) { G.passoT = 0; audio.play('passo'); } }
}

function interpolarOutros(dt) {
  const s = G.sess.state;
  const vivos = {};
  for (const p of Object.values(s.players)) {
    if (p.id === G.sess.myId || !p.online) continue;
    const tgt = G.sess.remote[p.id] || p;
    const o = G.others[p.id] || (G.others[p.id] = { x: tgt.x, z: tgt.z, rot: tgt.rot || 0, moving: false });
    const k = Math.min(1, dt * 10);
    const dx = tgt.x - o.x, dz = tgt.z - o.z;
    if (Math.hypot(dx, dz) > 8) { o.x = tgt.x; o.z = tgt.z; } else { o.x += dx * k; o.z += dz * k; }
    o.rot = tgt.rot || 0; o.moving = !!(tgt.mv) || Math.hypot(dx, dz) > 0.05; o.acao = tgt.acao || null;
    vivos[p.id] = o;
  }
  G.others = vivos;
}

// ------------------------------------------------------------------ laço
let ultimo = performance.now(), fpsAcc = 0, fpsN = 0;
function laco(t) {
  requestAnimationFrame(laco);
  const dt = Math.min(0.1, (t - ultimo) / 1000);
  ultimo = t;
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 1) { G.fps = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; ajusteAutomatico(); }
  if (!G.sess || !G.sess.state || !G.R) return;
  G.t += dt;
  moverJogador(dt);
  G.sess.update(dt);
  interpolarOutros(dt);
  // coletar segurando (tecla F/espaço ou botão de contexto)
  G.gatherT -= dt;
  if (G.gatherHold && G.gatherT <= 0) {
    G.gatherT = 0.38;
    const r = recursoProximo();
    if (r) coletar(r.cell);
  }
  // câmera suave
  G.cam.yaw += (G.cam.yawT - G.cam.yaw) * Math.min(1, dt * 8);
  G.cam.dist += (G.cam.distT - G.cam.dist) * Math.min(1, dt * 8);
  const s = G.sess.state;
  const acao = acaoAtual();
  const players = { ...G.others, [G.sess.myId]: { x: G.me.x, z: G.me.z, rot: G.me.rot, moving: G.me.moving, acao } };
  const ghost = G.build ? { type: G.build.type, x: G.build.x, y: G.build.y, rot: G.build.rot, ok: !!G.build.ok, cells: G.build.cells } : null;
  G.R.update(s, {
    myId: G.sess.myId, players, ghost, cableFrom: G.cableFrom, cutCable: G.cutCable, pointer: G.pointer,
    selectedId: G.selectedId, hoverCell: G.hoverCell, camYaw: G.cam.yaw, camDist: G.cam.dist,
  }, dt);
  G.ui.quadro(dt, recursoProximo());
  atualizaSeta(dt);
  G.miniT -= dt;
  if (G.mini && G.miniT <= 0) { G.miniT = 0.15; G.mini.draw(s, G.me, G.cam.yaw, G.others, alvoAtual, G.sess.myId); }
  // áudio
  const p = G.sess.me();
  if (p) {
    let maq = 0;
    for (const b of Object.values(s.b)) if (b.cur || b.type === 'perfuratriz') { const c = sim.bCenter(b); if (Math.hypot(c.x - G.me.x, c.z - G.me.z) < 14) maq++; }
    audio.update({ x: G.me.x, z: G.me.z, sun: sim.sunLevel(s), dark: sim.isDark(s), wind: s.weather.wind, dust: s.weather.dust, storm: s.weather.phase,
      danger: 1 - Math.min(p.o2, p.food, p.water, p.heat, p.health) / 100, machines: maq, inAir: !!p.inAir });
  }
  if (DEBUG) {
    const inf = G.R.info?.() || {};
    $('debug').textContent = `fps ${G.fps}  calls ${inf.calls ?? '-'}  tris ${inf.tris ?? '-'}\nx ${G.me.x.toFixed(1)} z ${G.me.z.toFixed(1)}  tick ${s.tick}  ${G.sess.mode} ${G.sess.ping || 0}ms`;
  }
}
requestAnimationFrame(laco);
addEventListener('resize', () => G.R?.resize());

// usado pela UI
G.coletarSegurando = (on) => { G.gatherHold = on; if (on) G.gatherT = 0; };
G.irPara = (x, z, then) => { G.walkTo = { x, z, stop: REACH - 0.8, then }; };
