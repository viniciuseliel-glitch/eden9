// Testes da simulação (sem navegador): node eden9/tests/sim.test.mjs
import { generateWorld } from '../js/world.js';
import * as sim from '../js/sim/index.js';
import { WORLD_SIZE, BUILDINGS } from '../js/data.js';

let fails = 0, passes = 0;
const ok = (c, msg) => { if (c) passes++; else { fails++; console.log('FALHOU:', msg); } };

// --- mundo determinístico e rápido
let t0 = performance.now();
const w = generateWorld(1234);
const genMs = performance.now() - t0;
ok(genMs < 1500, `geração lenta: ${genMs.toFixed(0)} ms`);
const w2 = generateWorld(1234);
ok(w.heights.every((v, i) => v === w2.heights[i]) && w.deposit.every((v, i) => v === w2.deposit[i]), 'mesma semente gera o mesmo mundo');
ok(w.ruins.length >= 5, 'ruínas suficientes: ' + w.ruins.length);

// recursos perto do início em várias sementes
for (const seed of [1, 2, 3, 77, 999, 4242]) {
  const ww = generateWorld(seed);
  const found = {};
  for (let y = 0; y < WORLD_SIZE; y++) for (let x = 0; x < WORLD_SIZE; x++) {
    const d = ww.deposit[y * WORLD_SIZE + x];
    if (d && Math.hypot(x - ww.spawn.x, y - ww.spawn.z) < 24) found[d] = true;
  }
  ok(found[1] && found[2] && found[3] && found[4], `semente ${seed}: ferro/cobre/quartzo/gelo perto do início ${JSON.stringify(found)}`);
}

// --- estado e jogador
const s = sim.createState(1234, w);
const p = sim.addPlayer(s, w, 'p1', 'Teste');
ok(!!s.b[s.capsule], 'cápsula existe');

// achar lugar livre perto
function findSpot(type, near = w.spawn, test) {
  const d = BUILDINGS[type];
  for (let r = 2; r < 40; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const x = Math.floor(near.x) + dx, y = Math.floor(near.z) + dy;
    if (sim.canPlace(s, w, type, x, y).ok && (!test || test(x, y))) return [x, y];
  }
  return null;
}
const sp = findSpot('solar');
ok(!!sp, 'achou lugar para o painel');
let r = sim.applyAction(s, w, 'p1', { k: 'build', type: 'solar', x: sp[0], y: sp[1], rot: 0 });
ok(r.ok, 'construiu painel: ' + r.msg);
const solarId = r.id;
const op = findSpot('oxigenador');
r = sim.applyAction(s, w, 'p1', { k: 'build', type: 'oxigenador', x: op[0], y: op[1], rot: 0 });
ok(r.ok, 'construiu oxigenador: ' + r.msg);
const oxId = r.id;
r = sim.applyAction(s, w, 'p1', { k: 'cable', a: solarId, b: oxId });
ok(r.ok, 'cabo: ' + r.msg);
for (let i = 0; i < 30; i++) sim.step(s, w);
ok(sim.satOf(s, w, oxId) > 0.9, 'oxigenador energizado de dia: ' + sim.satOf(s, w, oxId));
ok(s.mission >= 2, 'missões 1 e 2 completas: ' + s.mission);
ok(s.unlocked.includes('fundicao'), 'fundição liberada');

// coletar à mão
const ferroCell = (() => { for (let y = 0; y < WORLD_SIZE; y++) for (let x = 0; x < WORLD_SIZE; x++) if (w.deposit[y * WORLD_SIZE + x] === 1 && Math.hypot(x - w.spawn.x, y - w.spawn.z) < 20) return [x, y]; })();
p.x = ferroCell[0] + 0.5; p.z = ferroCell[1] + 1.5;
let got = 0;
for (let i = 0; i < 20; i++) { s.time += 0.31; if (sim.applyAction(s, w, 'p1', { k: 'gather', x: ferroCell[0], y: ferroCell[1] }).ok) got++; }
ok(got === 20 && p.inv.ferro_min >= 20, 'coletou ferro: ' + got);

// fábrica: perfuratriz sobre ferro → esteira → fundição
s.unlocked.push('esteira', 'armazem', 'montadora', 'bateria');
p.inv.placa = 200; p.inv.engrenagem = 50; p.inv.circuito = 50; p.inv.ferro = 200; p.inv.fio = 100; p.inv.silicio = 50; p.inv.cobre = 50;
const dr = findSpot('perfuratriz', { x: ferroCell[0], z: ferroCell[1] }, (x, y) => {
  // espaço livre a leste para esteira + fundição
  for (let k = 2; k < 6; k++) for (let j = 0; j < 2; j++) if (!sim.canPlace(s, w, 'esteira', x + k, y + j).ok) return false;
  return true;
});
ok(!!dr, 'lugar para perfuratriz');
r = sim.applyAction(s, w, 'p1', { k: 'build', type: 'perfuratriz', x: dr[0], y: dr[1], rot: 0 });
ok(r.ok, 'perfuratriz: ' + r.msg);
const drillId = r.id;
r = sim.applyAction(s, w, 'p1', { k: 'belts', cells: [[dr[0] + 2, dr[1], 0], [dr[0] + 3, dr[1], 0]] });
ok(r.ok && r.n === 2, 'esteiras: ' + r.msg);
r = sim.applyAction(s, w, 'p1', { k: 'build', type: 'fundicao', x: dr[0] + 4, y: dr[1], rot: 0 });
ok(r.ok, 'fundição: ' + r.msg);
const fuId = r.id;
// energia: 3 painéis + bateria ligados
const ids = [drillId, fuId];
for (let k = 0; k < 3; k++) {
  const ps = findSpot('solar', { x: dr[0] + 2, z: dr[1] - 4 });
  const rr = sim.applyAction(s, w, 'p1', { k: 'build', type: 'solar', x: ps[0], y: ps[1], rot: 0 });
  ids.push(rr.id);
}
const pole = findSpot('poste', { x: dr[0] + 3, z: dr[1] - 2 });
const pr = sim.applyAction(s, w, 'p1', { k: 'build', type: 'poste', x: pole[0], y: pole[1], rot: 0 });
for (const id of ids) { const c = sim.applyAction(s, w, 'p1', { k: 'cable', a: pr.id, b: id }); ok(c.ok, 'cabo ao poste: ' + c.msg); }
s.time = 480 * 0.2; // meio-dia (tod 0.5)
const before = s.stats.produced.ferro || 0;
for (let i = 0; i < 600; i++) sim.step(s, w); // 60 s
const made = (s.stats.produced.ferro || 0) - before;
ok(made >= 5, 'fundição produziu barras pela esteira: ' + made + ' sat=' + sim.satOf(s, w, fuId));

// sobrevivência fora do ar
p.x = w.spawn.x + 30; p.z = w.spawn.z + 30;
const o2a = p.o2;
for (let i = 0; i < 100; i++) sim.step(s, w);
ok(p.o2 < o2a, 'O2 cai fora da bolha');

// remover devolve materiais
const placaAntes = p.inv.placa;
p.x = dr[0] + 4; p.z = dr[1] + 3;
r = sim.applyAction(s, w, 'p1', { k: 'rm', id: fuId });
ok(r.ok && p.inv.placa >= placaAntes + 4, 'desmontar devolve');

// serialização ida e volta
const json = JSON.stringify(s);
const s2 = JSON.parse(json);
for (let i = 0; i < 50; i++) { sim.step(s, w); sim.step(s2, w); }
ok(JSON.stringify(s) === JSON.stringify(s2), 'simulação determinística depois de serializar');

// desempenho: 300 esteiras + máquinas
t0 = performance.now();
for (let i = 0; i < 100; i++) sim.step(s, w);
const tickMs = (performance.now() - t0) / 100;
ok(tickMs < 3, 'tick rápido: ' + tickMs.toFixed(2) + ' ms');

console.log(`\n${passes} ok, ${fails} falhas (mundo em ${genMs.toFixed(0)} ms, tick ${tickMs.toFixed(2)} ms, ${(json.length / 1024).toFixed(1)} KB de estado)`);
process.exit(fails ? 1 : 0);
