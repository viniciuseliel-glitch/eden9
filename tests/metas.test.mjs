// O jogo não acaba: depois da última missão, metas infinitas continuam aparecendo.
import { generateWorld } from '../js/world.js';
import * as sim from '../js/sim/index.js';
import { MISSIONS, COLONOS_TOTAL } from '../js/data.js';
let f = 0; const ok = (c, m) => { if (!c) { f++; console.log('FALHOU:', m); } };
const w = generateWorld(5);
const s = sim.createState(5, w);
sim.addPlayer(s, w, 'p', 'T');
s.mission = MISSIONS.length; // pula o roteiro
for (let i = 0; i < 10; i++) sim.step(s, w);
ok(s.meta && s.meta.meta, 'meta gerada depois do roteiro');
// cumpre 300 metas à força e garante que sempre há uma próxima e os números crescem
const tipos = new Set();
for (let k = 0; k < 300; k++) {
  const m = sim.currentMission(s);
  ok(!!m, 'sempre há meta (' + k + ')');
  tipos.add(m.obj.tipo);
  const o = m.obj;
  if (o.tipo === 'produzir') s.stats.produced[o.item] = o.n;
  else if (o.tipo === 'colher') s.stats.harvests = o.n;
  else if (o.tipo === 'pesquisas') s.techs.push('x' + k);
  else if (o.tipo === 'construir') { const n = o.n - Object.values(s.b).filter(b => b.type === o.id).length; for (let i = 0; i < n; i++) s.b[s.nextId] = { id: s.nextId++, type: o.id, x: 0, y: 0, rot: 0, buf: {}, out: {}, items: [] }; sim.resetRT(s); }
  else if (o.tipo === 'geracao') { s.metaN++; s.meta = sim.gerarMeta(s, w); continue; }
  for (let i = 0; i < 10; i++) sim.step(s, w);
}
ok(s.metaN > 200, 'metas cumpridas: ' + s.metaN);
ok(s.colonos === COLONOS_TOTAL && s.terra > 0, `colonos ${s.colonos}, terraformação ${s.terra}%`);
ok(!('final' in s) || !s.final, 'nenhum estado de fim');
console.log(`metas ok=${!f} · ${s.metaN} metas · tipos ${[...tipos].join(',')} · colonos ${s.colonos} · terra ${s.terra}%`);
process.exit(f ? 1 : 0);
