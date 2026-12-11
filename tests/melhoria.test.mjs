// Melhoria das construções: custo, níveis 1→5, efeitos (velocidade, geração, capacidade, alcance) e limites.
const base = new URL('../js/', import.meta.url).href;
const sim = await import(base + 'sim/index.js'); const { generateWorld } = await import(base + 'world.js');
const D = await import(base + 'data.js');
let falhas = 0;
const conf = (nome, c, ...x) => { console.log((c ? 'ok   ' : 'FALHA ') + nome, ...x); if (!c) falhas++; };
const w = generateWorld(1234); const s = sim.createState(1234, w); sim.addPlayer(s, w, 'p1', 'T');
const p = s.players.p1, T = { trust: true };
s.unlocked.push('armazem', 'fundicao', 'bateria', 'solar', 'oxigenador', 'esteira');
const dar = (n) => { for (const k of ['ferro', 'placa', 'fio', 'circuito', 'engrenagem', 'silicio', 'aco', 'motor', 'cobre']) p.inv[k] = n; };
dar(5000);
let X = 40;
const construir = (tipo) => { for (; X < 200; X += 3) { const r = sim.applyAction(s, w, 'p1', { k: 'build', type: tipo, x: X, y: 40, rot: 0 }, T); if (r.ok) { X += 3; return Object.values(s.b).at(-1); } } throw new Error('sem lugar ' + tipo); };
const arm = construir('armazem');
// custo
conf('custo nível 1→2 = custo da construção + circuitos', JSON.stringify(D.melhoriaCusto('armazem', 1)) === JSON.stringify({ ferro: 6, placa: 2, circuito: 2 }), D.melhoriaCusto('armazem', 1));
conf('nível 3→4 pede aço e motor', D.melhoriaCusto('armazem', 3).aco === 8 && D.melhoriaCusto('armazem', 3).motor === 1);
conf('esteira não tem melhoria', !sim.applyAction(s, w, 'p1', { k: 'melhorar', id: construir('esteira').id }, T).ok);
// sem materiais
const inv0 = { ...p.inv }; dar(0);
conf('sem materiais não melhora', !sim.applyAction(s, w, 'p1', { k: 'melhorar', id: arm.id }, T).ok && D.nivelDe(arm) === 1);
dar(5000);
const antes = p.inv.ferro;
for (let i = 0; i < 6; i++) sim.applyAction(s, w, 'p1', { k: 'melhorar', id: arm.id }, T);
conf('sobe até o nível 5 e para', arm.nv === 5);
conf('cobrou o material', p.inv.ferro === antes - 6 * (1 + 2 + 3 + 4));
conf('armazém nível 5 guarda 3× (1800)', sim.accepts(s, arm, 'ferro') && (arm.buf.ferro = 1799, sim.accepts(s, arm, 'ferro')) && (arm.buf.ferro = 1800, !sim.accepts(s, arm, 'ferro')));
// velocidade: fundição nível 1 × nível 3 com energia infinita de verdade (painéis + bateria cheia)
const tempoFund = (nv) => {
  const s2 = sim.createState(1234, w); sim.addPlayer(s2, w, 'p1', 'T'); const q = s2.players.p1;
  for (const k of ['ferro', 'placa', 'fio', 'circuito', 'engrenagem', 'silicio', 'aco', 'motor', 'cobre']) q.inv[k] = 5000;
  s2.unlocked.push('fundicao', 'bateria');
  const mk = (tipo, x) => { const r = sim.applyAction(s2, w, 'p1', { k: 'build', type: tipo, x, y: 60, rot: 0 }, T); if (!r.ok) throw new Error(tipo + r.msg); return Object.values(s2.b).at(-1); };
  let x = 40; let f, bat;
  for (;; x++) { try { f = mk('fundicao', x); break; } catch { } }
  for (x += 3;; x++) { try { bat = mk('bateria', x); break; } catch { } }
  sim.applyAction(s2, w, 'p1', { k: 'cable', a: f.id, b: bat.id }, T);
  f.nv = nv;
  let n = 0;
  for (let t = 0; t < 600; t++) { bat.charge = 1e9; f.buf.ferro_min = 10; sim.step(s2, w); n = (f.out.ferro || 0); f.out = {}; f.feitos = (f.feitos || 0) + n; }
  return f.feitos;
};
const f1 = tempoFund(1), f3 = tempoFund(3);
conf('fundição nível 3 produz ~1,8× o nível 1', f1 > 5 && f3 >= f1 * 1.6 && f3 <= f1 * 2.0, f1, f3);
// geração e alcance
conf('painel nível 5 gera 2,4×', Math.abs(D.nivelMul({ type: 'solar', nv: 5 }) - 2.4) < 1e-9);
conf('oxigenador nível 5 alcance 1,6×', Math.abs(D.nivelMul({ type: 'oxigenador', nv: 5 }) - 1.6) < 1e-9);
conf('máquina nível 5 gasta 1,8× energia', Math.abs(D.nivelConsumo({ type: 'fundicao', nv: 5 }) - 1.8) < 1e-9);
// conquistas e estado salvo
for (let i = 0; i < 20; i++) sim.step(s, w);
conf('conquistas de melhoria', s.ach.includes('a_melhoria1') && s.ach.includes('a_nivel5'));
const s3 = JSON.parse(JSON.stringify(s));
conf('nível sobrevive a salvar/carregar', s3.b[arm.id].nv === 5);
if (falhas) process.exit(1);
console.log('melhoria ok');
