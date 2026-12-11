// Ruínas extras (9–12): não mudam nada do mundo antigo (ruínas 1–8, flora, jazidas) e aparecem em todas as sementes.
// Uso: node tests/ruinas.test.mjs [caminho/do/world_antigo.js]
import { generateWorld } from '../js/world.js';
import { RUIN_LOGS } from '../js/data.js';
const antigo = process.argv[2] ? (await import(new URL('file:///' + process.argv[2].replace(/\\/g, '/')).href)).generateWorld : null;
let falhas = 0;
const ok = (c, m) => { if (!c) { falhas++; console.log('FALHOU', m); } };
for (const seed of [1, 7, 42, 123, 999, 31337, 2026, 0x5eed]) {
  const w = generateWorld(seed);
  ok(w.ruins.length === 12, `seed ${seed}: ${w.ruins.length} ruínas`);
  ok(RUIN_LOGS.length >= w.ruins.length, 'fragmentos suficientes');
  for (const r of w.ruins.slice(8)) ok(Math.hypot(r.x - w.spawn.x, r.z - w.spawn.z) >= 45, `seed ${seed}: ruína ${r.i} perto do início`);
  if (antigo) {
    const v = antigo(seed);
    ok(JSON.stringify(v.ruins) === JSON.stringify(w.ruins.slice(0, 8)), `seed ${seed}: ruínas 1–8 mudaram`);
    ok(v.flora.length === w.flora.length && JSON.stringify(v.flora) === JSON.stringify(w.flora), `seed ${seed}: flora mudou`);
    ok(v.deposit.every((d, i) => d === w.deposit[i]), `seed ${seed}: jazidas mudaram`);
  }
}
console.log(falhas ? `${falhas} falha(s)` : `ruínas ok (8 sementes${antigo ? ', mundo antigo intacto' : ''})`);
process.exit(falhas ? 1 : 0);
