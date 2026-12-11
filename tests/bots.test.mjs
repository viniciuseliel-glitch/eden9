// Drones e pet: node eden9/tests/bots.test.mjs
import { generateWorld } from '../js/world.js';
import * as sim from '../js/sim/index.js';
import { BUILDINGS, WORLD_SIZE } from '../js/data.js';
let f = 0, o = 0; const ok = (c, m) => { if (c) o++; else { f++; console.log('FALHOU:', m); } };
const w = generateWorld(1234);
const s = sim.createState(1234, w);
const p = sim.addPlayer(s, w, 'p1', 'T');
s.unlocked = Object.keys(BUILDINGS);
Object.assign(p.inv, { placa: 300, circuito: 100, engrenagem: 100, fio: 100, silicio: 50, ferro: 100, cobre: 50, aco: 20, cristal: 10, biomassa: 100, frutavidro: 20, batata: 10, ovo_lumi: 1 });
s.time = 480 * 0.2;
const spot = (type, near, filt) => { const d = BUILDINGS[type]; for (let r = 1; r < 30; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = Math.floor(near.x) + dx, y = Math.floor(near.z) + dy; if (sim.canPlace(s, w, type, x, y).ok && (!filt || filt(x, y))) return [x, y]; } };
const build = (type, at) => { const r = sim.applyAction(s, w, 'p1', { k: 'build', type, x: at[0], y: at[1], rot: 0 }); ok(r.ok, type + ': ' + r.msg); return r.id; };
// ferro perto
let fe; for (let y = 0; y < WORLD_SIZE && !fe; y++) for (let x = 0; x < WORLD_SIZE; x++) if (w.deposit[y * WORLD_SIZE + x] === 1 && Math.hypot(x - w.spawn.x, y - w.spawn.z) < 20) { fe = { x, z: y }; break; }
const hid = build('hangar', spot('hangar', fe));
const pole = build('poste', spot('poste', fe));
for (let i = 0; i < 4; i++) { const id = build('solar', spot('solar', fe)); sim.applyAction(s, w, 'p1', { k: 'cable', a: pole, b: id }); }
sim.applyAction(s, w, 'p1', { k: 'cable', a: pole, b: hid });
// drone coletor
let r = sim.applyAction(s, w, 'p1', { k: 'bot_criar', h: hid, tipo: 'coletor' });
ok(r.ok, 'cria coletor: ' + r.msg);
const bid = r.id;
for (let i = 0; i < 900; i++) sim.step(s, w); // 90 s
const h = s.b[hid];
const guardado = Object.values(h.buf).reduce((a, b) => a + b, 0);
ok(guardado >= 6, 'coletor trouxe itens para o hangar: ' + JSON.stringify(h.buf) + ' est=' + s.bots[bid].est);
// upgrade
const v0 = sim.botSpeed(s.bots[bid]);
r = sim.applyAction(s, w, 'p1', { k: 'bot_up', id: bid, attr: 'vel' });
ok(r.ok && sim.botSpeed(s.bots[bid]) > v0, 'upgrade de velocidade');
for (let i = 0; i < 4; i++) sim.applyAction(s, w, 'p1', { k: 'bot_up', id: bid, attr: 'carga' });
ok(s.bots[bid].lv.carga === 5, 'carga até o nível 5: ' + s.bots[bid].lv.carga);
ok(!sim.applyAction(s, w, 'p1', { k: 'bot_up', id: bid, attr: 'carga' }).ok, 'não passa do nível 5');
// drone entregador abastece fundição com minério do estoque e recolhe barras
const fid = build('fundicao', spot('fundicao', fe));
sim.applyAction(s, w, 'p1', { k: 'cable', a: pole, b: fid });
h.buf.ferro_min = (h.buf.ferro_min || 0) + 30;
r = sim.applyAction(s, w, 'p1', { k: 'bot_criar', h: hid, tipo: 'entregador' });
ok(r.ok, 'cria entregador: ' + r.msg);
const antes = s.stats.produced.ferro || 0;
for (let i = 0; i < 1500; i++) sim.step(s, w);
ok((s.stats.produced.ferro || 0) - antes >= 5, 'fundição produziu com o entregador: ' + ((s.stats.produced.ferro || 0) - antes));
ok(sim.countAvailable(s, null, 'ferro') >= 3, 'barras voltaram para o estoque: ' + sim.countAvailable(s, null, 'ferro'));
// limite do hangar
sim.applyAction(s, w, 'p1', { k: 'bot_criar', h: hid, tipo: 'jardineiro' });
ok(!sim.applyAction(s, w, 'p1', { k: 'bot_criar', h: hid, tipo: 'coletor' }).ok, 'máximo de 3 drones por hangar');
// pet
r = sim.applyAction(s, w, 'p1', { k: 'pet_adotar' });
ok(r.ok && s.pets.p1, 'adotou o Lumi');
p.x += 5;
for (let i = 0; i < 50; i++) sim.step(s, w);
ok(Math.hypot(s.pets.p1.x - p.x, s.pets.p1.z - p.z) < 2.5, 'pet segue o dono');
const inv0 = JSON.stringify(p.inv);
for (let i = 0; i < 1200; i++) sim.step(s, w);
ok(JSON.stringify(p.inv) !== inv0, 'pet farejou algo');
r = sim.applyAction(s, w, 'p1', { k: 'pet_up', attr: 'calor' });
ok(r.ok && s.pets.p1.lv.calor === 2, 'upgrade do pet: ' + r.msg);
// desmontar hangar devolve drones
const placas = p.inv.placa;
p.x = h.x; p.z = h.y - 1;
r = sim.applyAction(s, w, 'p1', { k: 'rm', id: hid });
ok(r.ok && !Object.keys(s.bots).length && p.inv.placa > placas, 'desmontar hangar devolve os drones');
// determinismo
const s2 = JSON.parse(JSON.stringify(s));
for (let i = 0; i < 100; i++) { sim.step(s, w); sim.step(s2, w); }
ok(JSON.stringify(s) === JSON.stringify(s2), 'determinístico');
console.log(`${o} ok, ${f} falhas`);
process.exit(f ? 1 : 0);
