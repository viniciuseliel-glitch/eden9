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

// ---- descarregador: armazém → esteira, com filtro
{
  const Y2 = Y + 8;
  let X2 = 60;
  for (; X2 < 150; X2++) { let livre = true; for (let dx = -3; dx <= 4; dx++) for (let dy = -2; dy <= 2; dy++) if (!sim.canPlace(s, w, 'esteira', X2 + dx, Y2 + dy, 0).ok) livre = false; if (livre) break; }
  p.inv.placa = 10; p.inv.engrenagem = 5; p.inv.ferro = 100; s.unlocked.push('armazem', 'descarregador');
  ok('armazem', X2 - 2, Y2, 0); ok('descarregador', X2, Y2, 0); ok('esteira', X2 + 1, Y2, 0); ok('esteira', X2 + 2, Y2, 0); ok('esteira', X2 + 3, Y2, 0);
  const arm = B(X2 - 2, Y2), des = B(X2, Y2);
  arm.buf = { cobre_min: 5, quartzo: 5 };
  sim.applyAction(s, w, pid, { k: 'filtro', id: des.id, item: 'quartzo' }, T);
  for (let t = 0; t < 100; t++) sim.step(s, w);
  const naEsteira = [B(X2 + 1, Y2), B(X2 + 2, Y2), B(X2 + 3, Y2)].flatMap(b => b.items.map(i => i.i));
  const ok3 = (arm.buf.quartzo || 0) < 5 && (arm.buf.cobre_min || 0) === 5 && naEsteira.length > 0 && naEsteira.every(i => i === 'quartzo');
  console.log(ok3 ? 'descarregador ok' : 'FALHA descarregador', JSON.stringify(arm.buf), naEsteira.length);
  if (!ok3) process.exit(1);
}

// ---- descarregador entre duas construções (sem esteira): armazém → descarregador → armazém
{
  const Y3 = Y + 16;
  let X3 = 60;
  for (; X3 < 150; X3++) { let livre = true; for (let dx = -3; dx <= 4; dx++) for (let dy = -2; dy <= 3; dy++) if (!sim.canPlace(s, w, 'esteira', X3 + dx, Y3 + dy, 0).ok) livre = false; if (livre) break; }
  p.inv.placa = 10; p.inv.ferro = 100; p.inv.engrenagem = 5;
  ok('armazem', X3 - 2, Y3, 0); ok('descarregador', X3, Y3, 0); ok('armazem', X3 + 1, Y3, 0);
  const a1 = B(X3 - 2, Y3), a2 = B(X3 + 1, Y3);
  a1.buf = { ferro: 6 };
  for (let t = 0; t < 60; t++) sim.step(s, w);
  const ok4 = (a2.buf.ferro || 0) === 6 && !(a1.buf.ferro > 0);
  console.log(ok4 ? 'descarregador direto ok' : 'FALHA descarregador direto', JSON.stringify(a1.buf), JSON.stringify(a2.buf));
  if (!ok4) process.exit(1);
}
