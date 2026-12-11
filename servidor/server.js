// Servidor do ÉDEN-9: roda no minipc, recebe os jogadores de qualquer lugar via PeerJS (ID fixo)
// e mantém os planetas persistentes com simulação autoritativa a 10 Hz.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ServidorPeer } from './rede.js';
import { Planetas, PUBLICO, normCode } from './planetas.js';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const PEER_ID = process.env.PEER_ID || 'eden9-srv-q8m2tz';
const DADOS = process.env.DADOS || path.join(AQUI, '..', 'dados');
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const planetas = new Planetas(DADOS, { log });
planetas.obter(PUBLICO);

new ServidorPeer(PEER_ID, {
  maxConexoes: 120,
  onConexao(cliente) {
    let pl = null, pid = null, visto = Date.now();
    const send = (o) => cliente.enviar(o);
    const vigia = setInterval(() => { if (Date.now() - visto > 25000) cliente.fechar(); }, 5000);
    cliente.onMensagem = (m) => {
      visto = Date.now();
      if (!m || typeof m.t !== 'string') return;
      if (m.t === 'ping') return send({ t: 'pong', c: m.c });
      if (m.t === 'lista') return send({ t: 'lista', l: planetas.lista() });
      if (m.t === 'entrar' || m.t === 'criar') {
        if (pl) return;
        const alvo = m.t === 'criar' ? planetas.criar(m.seed) : planetas.obter(normCode(m.planeta) || PUBLICO);
        if (!alvo) return send({ t: 'erro', texto: m.t === 'criar' ? 'Não consegui criar o planeta.' : 'Planeta não encontrado.' });
        const r = planetas.entrar(alvo, m.id, m.nome, send);
        if (!r.ok) return send({ t: 'erro', texto: r.texto });
        pl = alvo; pid = r.pid;
        log(`${r.p.nome} entrou em ${pl.code} (${pl.clientes.size} online)`);
        return;
      }
      if (pl) planetas.mensagem(pl, pid, m);
    };
    cliente.onFechar = () => {
      clearInterval(vigia);
      if (pl && pid) { planetas.sair(pl, pid, send); log(`saiu de ${pl.code} (${pl.clientes.size} online)`); }
    };
  },
});

let ultimo = performance.now();
setInterval(() => {
  const t = performance.now();
  const dt = (t - ultimo) / 1000; ultimo = t;
  try { planetas.tick(dt); } catch (e) { log('erro no tick:', e); }
}, 100);

const fim = () => { log('encerrando: salvando planetas'); planetas.salvarTodos(); process.exit(0); };
process.on('SIGTERM', fim);
process.on('SIGINT', fim);
log(`ÉDEN-9: servidor iniciando como "${PEER_ID}" (dados em ${DADOS})`);
