// Jogador nunca nasce/renasce/volta preso dentro de construções (base cresce em volta da cápsula).
const base = new URL('../js/', import.meta.url).href;
const sim = await import(base + 'sim/index.js'); const { generateWorld } = await import(base + 'world.js');
let falhas = 0;
const conf = (nome, c) => { console.log((c ? 'ok   ' : 'FALHA ') + nome); if (!c) falhas++; };
const w = generateWorld(90210); const s = sim.createState(90210, w);
const T = { trust: true };
sim.addPlayer(s, w, 'p1', 'A'); const p1 = s.players.p1;
for (const k of ['ferro', 'placa', 'fio', 'circuito', 'engrenagem', 'silicio', 'vidro']) p1.inv[k] = 9999;
s.unlocked.push('armazem', 'esteira', 'solar', 'bateria');
// enche tudo em volta da cápsula de armazéns (2×2) e baterias, deixando só buracos de 1 célula
const sp = w.spawn; let n = 0;
for (let y = Math.floor(sp.z) - 9; y <= sp.z + 9; y += 2) for (let x = Math.floor(sp.x) - 9; x <= sp.x + 9; x += 2) {
  const r = sim.applyAction(s, w, 'p1', { k: 'build', type: 'armazem', x, y, rot: 0 }, T); if (r.ok) n++;
}
console.log('armazéns em volta da cápsula:', n);
const dentro = (p) => !sim.walkable(s, w, p.x, p.z) || sim.buildingAt(s, w, Math.floor(p.x), Math.floor(p.z));
const fora = (p) => !dentro(p) && sim.lugarLivre(s, w, p.x, p.z).x === p.x;
// jogador novo
sim.addPlayer(s, w, 'p2', 'B'); conf('jogador novo nasce fora das construções e num lugar aberto', fora(s.players.p2));
// jogador que volta com a posição salva em cima de uma construção
const b = Object.values(s.b).find(b => b.type === 'armazem');
s.players.p1.x = b.x + 0.7; s.players.p1.z = b.y + 0.7; const r0 = s.players.p1.respawned || 0;
sim.addPlayer(s, w, 'p1', 'A'); conf('jogador que volta é tirado de dentro da construção', fora(s.players.p1));
conf('cliente é avisado (respawned sobe)', (s.players.p1.respawned || 0) === r0 + 1);
// renascer depois de desmaiar
const p2 = s.players.p2; p2.health = 0; p2.downT = 10;
for (let i = 0; i < 80 && p2.health <= 0; i++) sim.step(s, w);
conf('renasce fora das construções', p2.health > 0 && fora(p2));
// jogador já livre não é mexido
const x0 = p2.x, z0 = p2.z; sim.addPlayer(s, w, 'p2', 'B'); conf('quem está livre fica onde está', p2.x === x0 && p2.z === z0);
if (falhas) process.exit(1);
console.log('nascer ok');
