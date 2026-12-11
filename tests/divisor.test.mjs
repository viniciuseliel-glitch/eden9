const base = new URL('../js/', import.meta.url).href;
const sim = await import(base + 'sim/index.js'); const { generateWorld } = await import(base + 'world.js');
const w = generateWorld(1234); const s = sim.createState(1234, w); const pid = 'p1'; sim.addPlayer(s, w, pid, 'T');
s.unlocked.push('esteira', 'divisor'); const p = s.players[pid]; p.inv.ferro = 100; p.inv.engrenagem = 5;
const T = { trust: true };
// achar faixa livre
let X = 60, Y = 60;
const ok = (k, x, y, rot) => { const r = sim.applyAction(s, w, pid, { k: 'build', type: k, x, y, rot }, T); if (!r.ok) throw new Error(k + ' ' + x + ',' + y + ' ' + r.msg); };
for (; X < 140; X++) { let livre = true; for (let dx = -2; dx <= 3; dx++) for (let dy = -3; dy <= 3; dy++) if (!sim.canPlace(s, w, 'esteira', X + dx, Y + dy, 0).ok) livre = false; if (livre) break; }
ok('esteira', X - 1, Y, 0); ok('divisor', X, Y, 0); ok('esteira', X + 1, Y, 0); ok('esteira', X, Y + 1, 1); ok('esteira', X, Y - 1, 3);
const B = (x, y) => Object.values(s.b).find(b => b.x === x && b.y === y);
const ent = B(X - 1, Y);
let colocados = 0;
for (let t = 0; t < 400; t++) { if (colocados < 30 && (ent.items.length === 0 || ent.items[ent.items.length - 1].p > 0.4)) { ent.items.push({ i: 'ferro', p: 0 }); colocados++; } sim.step(s, w); }
const cnt = (b) => b.items.length;
const a = cnt(B(X + 1, Y)), b2 = cnt(B(X, Y + 1)), c = cnt(B(X, Y - 1));
const ok2 = a >= 2 && b2 >= 2 && c >= 2 && Math.max(a, b2, c) - Math.min(a, b2, c) <= 1;
console.log(ok2 ? 'divisor ok' : 'FALHA divisor', a, b2, c); if (!ok2) process.exit(1);
