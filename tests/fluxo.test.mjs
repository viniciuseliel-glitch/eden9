// Sentido da energia nos cabos: sempre de quem gera para quem consome (e ramos sem consumidor ficam parados).
const base = new URL('../js/', import.meta.url).href;
const sim = await import(base + 'sim/index.js'); const { generateWorld } = await import(base + 'world.js');
const D = await import(base + 'data.js');
let falhas = 0;
const conf = (nome, c, ...x) => { console.log((c ? 'ok   ' : 'FALHA ') + nome, ...x); if (!c) falhas++; };
const w = generateWorld(1234); const s = sim.createState(1234, w); sim.addPlayer(s, w, 'p1', 'T');
const p = s.players.p1, T = { trust: true };
for (const k of ['ferro', 'placa', 'fio', 'circuito', 'engrenagem', 'silicio', 'cobre']) p.inv[k] = 5000;
s.unlocked.push('bateria', 'poste', 'oxigenador', 'solar');
let X = 40;
const mk = (tipo) => { for (; X < 220; X++) { const r = sim.applyAction(s, w, 'p1', { k: 'build', type: tipo, x: X, y: 50, rot: 0 }, T); if (r.ok) { X += D.BUILDINGS[tipo].w + 1; return Object.values(s.b).at(-1); } } throw new Error(tipo); };
const solar = mk('solar'), poste = mk('poste'), oxi = mk('oxigenador'), poste2 = mk('poste'), bat = mk('bateria');
// cabos ligados "ao contrário" de propósito: o sentido não pode depender da ordem em que o jogador ligou
const cabo = (a, b) => { const r = sim.applyAction(s, w, 'p1', { k: 'cable', a: a.id, b: b.id }, T); if (!r.ok) throw new Error('cabo ' + r.msg); };
cabo(poste, solar);   // 0: solar → poste  (esperado -1)
cabo(poste, oxi);     // 1: poste → oxi    (esperado +1)
cabo(poste2, poste);  // 2: ramo do poste2 até a bateria
cabo(poste2, bat);    // 3
const idx = (a, b) => s.cables.findIndex(c => (c.a === a.id && c.b === b.id) || (c.a === b.id && c.b === a.id));
const sentido = (de, para) => { const i = idx(de, para), f = sim.fluxoCabos(s, w)[i]; const c = s.cables[i]; return f === 0 ? 0 : (f > 0 ? c.a : c.b) === de.id ? 1 : -1; };
// dia: sol gerando
s.time = D.DAY_SECONDS * 0.2; bat.charge = 0;
for (let i = 0; i < 5; i++) sim.step(s, w);
const n = sim.netStats(s, w, solar.id);
console.log('  dia: gera', n.gen.toFixed(2), 'usa', n.dem.toFixed(2));
conf('dia: solar → poste', sentido(solar, poste) === 1);
conf('dia: poste → oxigenador', sentido(poste, oxi) === 1);
conf('dia com sobra: energia vai para a bateria carregar', n.gen > n.dem ? sentido(poste2, bat) === 1 && sentido(poste, poste2) === 1 : true);
// bateria cheia: ramo dela fica parado
bat.charge = 1e9; sim.step(s, w);
conf('bateria cheia: ramo da bateria sem fluxo', sentido(poste2, bat) === 0 && sentido(poste, poste2) === 0);
// noite: sem sol, bateria alimenta o oxigenador (sentido invertido no ramo da bateria)
s.time = D.DAY_SECONDS * 0.62; bat.charge = 400;
for (let i = 0; i < 3; i++) sim.step(s, w);
const n2 = sim.netStats(s, w, solar.id);
console.log('  noite: gera', n2.gen.toFixed(2), 'usa', n2.dem.toFixed(2), 'bateria', Math.round(bat.charge));
conf('noite: bateria → poste2 → poste → oxigenador', sentido(bat, poste2) === 1 && sentido(poste2, poste) === 1 && sentido(poste, oxi) === 1);
conf('noite: painel apagado não recebe energia', sentido(poste, solar) === 0 && sentido(solar, poste) === 0);
// oxigenador desligado: nada consome, nenhum pulso
oxi.off = true; sim.step(s, w);
conf('nada consumindo: todos os fios parados', sim.fluxoCabos(s, w).every(f => f === 0));
if (falhas) process.exit(1);
console.log('fluxo ok');
