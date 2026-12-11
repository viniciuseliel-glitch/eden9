// Jazidas que se esgotam: quantidade por célula, coleta à mão, perfuratriz (resíduo), drone e saves antigos.
const base = new URL('../js/', import.meta.url).href;
const sim = await import(base + 'sim/index.js'); const { generateWorld } = await import(base + 'world.js');
const D = await import(base + 'data.js');
let falhas = 0;
const conf = (nome, c, ...x) => { console.log((c ? 'ok   ' : 'FALHA ') + nome, ...x); if (!c) falhas++; };
const w = generateWorld(1234); const s = sim.createState(1234, w); sim.addPlayer(s, w, 'p1', 'T');
const p = s.players.p1, T = { trust: true }, N = w.N;
// capacidade fixa pela semente, dentro da faixa
const caps = []; for (let i = 0; i < N * N; i++) if (w.deposit[i] && w.deposit[i] !== 7) caps.push(D.capJazida(w.seed, i));
conf('capacidade entre 300 e 800 e varia', Math.min(...caps) >= 300 && Math.max(...caps) <= 800 && new Set(caps).size > 50, Math.min(...caps), Math.max(...caps));
conf('capacidade não muda entre chamadas', D.capJazida(w.seed, 1000) === D.capJazida(w.seed, 1000));
// coleta à mão até esgotar
const iFerro = [...w.deposit.keys()].find(i => w.deposit[i] === 1);
const x = iFerro % N, y = Math.floor(iFerro / N), cap = D.capJazida(w.seed, iFerro);
p.x = x + 0.5; p.z = y + 1.2;
let ok = 0, r;
for (let k = 0; k < cap + 5; k++) { r = sim.applyAction(s, w, 'p1', { k: 'gather', x, y }, T); if (r.ok) ok++; }
conf('dá para coletar exatamente a capacidade', ok === cap, ok, cap);
conf('depois avisa que esgotou', !r.ok && /esgotou/.test(r.msg), r.msg);
conf('célula esgotada não é mais jazida coletável', sim.depositoEm(s, w, iFerro) === 0 && sim.jazidaResto(s, w, iFerro) === 0);
// perfuratriz: tira das células e, esgotada, continua devagar (resíduo)
for (const k of ['ferro', 'placa', 'fio', 'circuito', 'engrenagem', 'silicio', 'cobre']) p.inv[k] = 5000;
s.unlocked.push('perfuratriz', 'bateria');
let pf = null;
for (let i = 0; i < N * N && !pf; i++) {
  if (w.deposit[i] !== 1 && w.deposit[i] !== 2) continue;
  const bx = i % N, by = Math.floor(i / N);
  if ([0, 1, N, N + 1].every(o => w.deposit[i + o] === w.deposit[i]) && sim.applyAction(s, w, 'p1', { k: 'build', type: 'perfuratriz', x: bx, y: by, rot: 0 }, T).ok) pf = Object.values(s.b).at(-1);
}
const bat = (() => { for (let xx = pf.x + 3; xx < pf.x + 20; xx++) { if (sim.applyAction(s, w, 'p1', { k: 'build', type: 'bateria', x: xx, y: pf.y, rot: 0 }, T).ok) return Object.values(s.b).at(-1); } })();
sim.applyAction(s, w, 'p1', { k: 'cable', a: bat.id, b: pf.id }, T);
const m0 = sim.rt(s, w).meta[pf.id];
conf('perfuratriz vê 4 células com minério', m0.cells === 4 && m0.resid === 0, m0.cells, m0.resid);
const celulas = [pf.y * N + pf.x, pf.y * N + pf.x + 1, (pf.y + 1) * N + pf.x, (pf.y + 1) * N + pf.x + 1];
const total0 = celulas.reduce((t, i) => t + sim.jazidaResto(s, w, i), 0);
const tirar = () => { let n = 0; for (let t = 0; t < 600; t++) { bat.charge = 1e9; const o = pf.out[m0.ore] || 0; sim.step(s, w); n += Math.max(0, (pf.out[m0.ore] || 0) - o); pf.out = {}; } return n; };
const n1 = tirar();
const total1 = celulas.reduce((t, i) => t + sim.jazidaResto(s, w, i), 0);
conf('cada minério tirado sai da jazida', total0 - total1 === n1, n1, total0 - total1);
// esgota tudo de uma vez e mede a velocidade do resíduo
for (const i of celulas) s.jz[i] = D.capJazida(w.seed, i) - 1; // falta 1 em cada: a perfuratriz tira o resto
for (let t = 0; t < 200; t++) { bat.charge = 1e9; sim.step(s, w); pf.out = {}; }
const m1 = sim.rt(s, w).meta[pf.id];
conf('esgotada: 0 células com minério, 4 com resíduo', m1.cells === 0 && m1.resid === 4, m1.cells, m1.resid);
conf('diagnóstico avisa jazida esgotada', /esgotada/.test(sim.estadoConstrucao(s, w, pf).txt), sim.estadoConstrucao(s, w, pf).txt);
conf('VESTA avisou', s.log.some(l => /jazida sob uma perfuratriz acabou/.test(l.text)));
const n2 = tirar();
conf('resíduo: continua tirando a ~20% da velocidade', n2 >= n1 * 0.12 && n2 <= n1 * 0.3, n1, n2);
// save antigo sem s.jz: tudo cheio, nada quebra
const s2 = sim.createState(1234, w); sim.addPlayer(s2, w, 'p1', 'T'); delete s2.jz;
conf('save antigo: jazidas cheias', sim.jazidaResto(s2, w, iFerro) === cap && sim.depositoEm(s2, w, iFerro) === 1);
conf('estado continua serializável', JSON.parse(JSON.stringify(s)).jz[iFerro] === cap);
if (falhas) process.exit(1);
console.log('jazida ok');
