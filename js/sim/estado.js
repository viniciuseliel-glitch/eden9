// Diagnóstico de cada construção: está trabalhando? se não, POR QUÊ? (para o painel e o aviso sobre a máquina)
// Retorna { nv: 'ok'|'espera'|'aviso'|'erro', ic, txt }. Só lê o estado, não muda nada.
import { BUILDINGS, RECIPES, ITEMS, JAZIDA_RESIDUO } from '../data.js';
import { rt, sunLevel, hasTech, FUELS } from './core.js';
import { outCount, wantsPower } from './power.js';

const nome = (k) => ITEMS[k]?.nome || k;
const LIMITE_SAIDA = { perfuratriz: 10, fundicao: 20, purificador: 20, montadora: 20, canteiro: 16 };

export function estadoConstrucao(s, world, b) {
  const d = BUILDINGS[b.type];
  if (!d) return null;
  const r = rt(s, world);
  const sat = r.sat?.[b.id] || 0;
  const net = r.nets?.[r.netOf?.[b.id]];
  const temRede = !!net && (net.gen > 0.01 || net.stored > 0.5);
  if (b.off) return { nv: 'espera', ic: '⏸', txt: 'Desligada' };

  // geradores
  if (d.power > 0) {
    if (b.type === 'solar') {
      if (sunLevel(s) < 0.02) return { nv: 'espera', ic: '🌙', txt: 'Noite: painel sem sol' };
      if (s.weather.dust > 0.3) return { nv: 'aviso', ic: '🌫', txt: `Poeira cobrindo o painel: ${Math.round(b.gen || 0)} de ${d.power} kW` };
    }
    if (b.type === 'turbina' && (b.gen || 0) < d.power * 0.25) return { nv: 'espera', ic: '🍃', txt: 'Pouco vento agora' };
    if (b.type === 'geotermico' && !((r.meta[b.id]?.cells || 0) >= 2)) return { nv: 'erro', ic: '⚠️', txt: 'Fora da fenda geotérmica: não gera' };
    if (b.type === 'gerador_bio' && !((b.fuel || 0) > 0) && !Object.keys(FUELS).some(f => (b.buf[f] || 0) > 0)) return { nv: 'aviso', ic: '🪵', txt: 'Sem combustível (biomassa ou carbono)' };
    if (net && net.ids.length < 2) return { nv: 'aviso', ic: '🔌', txt: 'Gerando, mas sem cabo: ninguém usa esta energia' };
    if (b.type === 'gerador_bio' && !((b.gen || 0) > 0)) return { nv: 'espera', ic: '💤', txt: 'Em espera: liga sozinho quando falta energia' };
    return { nv: 'ok', ic: '⚡', txt: `Gerando ${Math.round((b.gen || 0) * 10) / 10} kW` };
  }
  if (b.type === 'bateria') {
    if (!net || net.ids.length < 2) return { nv: 'aviso', ic: '🔌', txt: 'Sem cabo: não carrega nem alimenta' };
    return { nv: 'ok', ic: '🔋', txt: tempoBateria(net) };
  }
  if (d.power === 0) return null; // poste, esteira, armazém...

  // consumidores
  if (b.type === 'perfuratriz' && !r.meta[b.id]?.ore) return { nv: 'erro', ic: '⚠️', txt: 'Não está sobre uma jazida: mova para cima do minério' };
  if (b.type === 'perfuratriz' && r.meta[b.id].cells === 0) return { nv: 'aviso', ic: '🪨', txt: `Jazida esgotada: só tira o resto, a ${Math.round(JAZIDA_RESIDUO * 100)}% da velocidade. Mude a perfuratriz para outra jazida.` };
  const lim = LIMITE_SAIDA[b.type];
  if (lim && outCount(b) >= lim) return { nv: 'aviso', ic: '📦', txt: 'Saída cheia: ponha uma esteira ou armazém na frente (seta), ou pegue os itens' };
  if (b.type === 'montadora' && !b.recipe) return { nv: 'aviso', ic: '📝', txt: 'Escolha uma receita' };
  if (b.type === 'canteiro') {
    if (!b.crop) return { nv: 'espera', ic: '🌱', txt: 'Vazio: coloque uma semente' };
    if (b.wet === false) return { nv: 'aviso', ic: '💧', txt: 'Sem água: a planta parou de crescer' };
    if (b.light === false) return { nv: 'aviso', ic: '💡', txt: 'Sem luz: precisa de sol ou de uma lâmpada perto' };
  }
  const quer = wantsPower(s, b, r);
  if (!quer) {
    if (b.type === 'aquecedor' || b.type === 'lampada') return { nv: 'espera', ic: '💤', txt: b.type === 'lampada' ? 'Apagada: acende sozinha no escuro' : 'Em espera: liga sozinho no frio' };
    const falta = faltaInsumo(s, b);
    if (falta) return { nv: 'espera', ic: '⏳', txt: falta };
    return { nv: 'espera', ic: '💤', txt: 'Parada' };
  }
  if (!temRede || sat <= 0.01) return { nv: 'erro', ic: '🔌', txt: net && net.ids.length > 1 ? 'Sem energia: a rede não está gerando (noite? ligue uma bateria)' : 'Sem energia: ligue com um cabo a um gerador' };
  if (sat < 0.99) return { nv: 'aviso', ic: '🟠', txt: `Energia fraca (${Math.round(sat * 100)}%): trabalha mais devagar. Gere mais ou ligue menos coisas.` };
  return { nv: 'ok', ic: '✅', txt: b.cur && RECIPES[b.cur] ? `Fazendo ${RECIPES[b.cur].nome}` : 'Trabalhando' };
}

// o que falta para a máquina começar
function faltaInsumo(s, b) {
  if (b.type === 'laboratorio') return 'Esperando circuitos';
  if (b.type === 'purificador') return 'Esperando gelo';
  const rs = Object.entries(RECIPES).filter(([id, rc]) => rc.maq === b.type && (b.type !== 'montadora' || id === b.recipe) && (!rc.tech || hasTech(s, rc.tech)));
  if (!rs.length) return null;
  if (b.type === 'montadora') {
    const rc = rs[0][1];
    const f = Object.keys(rc.in).filter(k => (b.buf[k] || 0) < rc.in[k]).map(k => `${rc.in[k] - (b.buf[k] || 0)} ${nome(k)}`);
    return f.length ? 'Falta: ' + f.join(', ') : null;
  }
  return 'Esperando ' + [...new Set(rs.flatMap(([, rc]) => Object.keys(rc.in)))].map(nome).join(', ').replace(/, ([^,]*)$/, ' ou $1');
}

// texto com o tempo que a bateria aguenta ou falta para encher
export function tempoBateria(net) {
  const pct = net.cap ? Math.round(net.stored / net.cap * 100) : 0;
  const dif = net.gen - net.dem;
  const t = (seg) => seg >= 3600 ? 'mais de 1 h' : seg >= 60 ? `${Math.floor(seg / 60)} min ${String(Math.round(seg % 60)).padStart(2, '0')} s` : `${Math.round(seg)} s`;
  if (dif < -0.01 && net.stored > 0.5) return `${pct}% · descarregando, dura ~${t(net.stored / -dif)}`;
  if (dif > 0.01 && net.stored < net.cap - 0.5) return `${pct}% · carregando, cheia em ~${t((net.cap - net.stored) / dif)}`;
  if (net.stored >= net.cap - 0.5) return `${pct}% · cheia`;
  return `${pct}% · parada`;
}
