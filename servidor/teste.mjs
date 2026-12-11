// Teste do servidor sem rede: node eden9/servidor/teste.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Planetas } from './planetas.js';

let falhas = 0, oks = 0;
const ok = (c, m) => { if (c) oks++; else { falhas++; console.log('FALHOU:', m); } };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eden9-'));
const P = new Planetas(dir);
const pub = P.obter('EDEN');
ok(pub && pub.code === 'EDEN', 'planeta público');
const caixa = { a: [], b: [] };
P.entrar(pub, 'aaa', 'Ana', (m) => caixa.a.push(m));
P.entrar(pub, 'bbb', 'Bia', (m) => caixa.b.push(m));
ok(caixa.a[0].t === 'ok' && caixa.a.some(m => m.t === 'S'), 'recebe ok + snapshot');
// ação de construir chega para os dois
const s = pub.state, w = pub.world;
let alvo = null;
for (let r = 3; r < 20 && !alvo; r++) for (let dx = -r; dx <= r && !alvo; dx++) {
  const x = Math.floor(w.spawn.x) + dx, y = Math.floor(w.spawn.z) + r;
  const cp = (await import('../js/sim/index.js')).canPlace(s, w, 'solar', x, y);
  if (cp.ok) alvo = [x, y];
}
P.mensagem(pub, 'aaa', { t: 'a', n: 1, a: { k: 'build', type: 'solar', x: alvo[0], y: alvo[1], rot: 0 } });
ok(caixa.a.some(m => m.t === 'r' && m.n === 1 && m.ok), 'resposta ok da ação');
ok(caixa.b.some(m => m.t === 'A' && m.pid === 'aaa'), 'ação repassada ao outro jogador');
// posição: teleporte é recusado, passo pequeno aceito
const p = s.players.aaa;
const x0 = p.x;
P.mensagem(pub, 'aaa', { t: 'pos', x: p.x + 50, z: p.z, rot: 0 });
ok(p.x === x0, 'teleporte recusado');
P.tick(0.5);
ok(caixa.b.some(m => m.t === 'P' && m.l.length === 2), 'posições transmitidas');
// salvar e recarregar
P.salvarTodos();
const P2 = new Planetas(dir);
const re = P2.obter('EDEN');
ok(Object.values(re.state.b).some(b => b.type === 'solar'), 'planeta persiste em disco');
const novo = P.criar();
ok(novo && /^[A-Z0-9]{5}$/.test(novo.code) && fs.existsSync(path.join(dir, novo.code + '.json')), 'cria planeta novo com código');
P.sair(pub, 'aaa', caixa.a.push.bind(caixa.a));
fs.rmSync(dir, { recursive: true, force: true });
console.log(`${oks} ok, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);
