// Missões, recompensas, ruínas dos Silentes e conquistas.
import { VESTA_MANHA, MISSIONS, RUIN_LOGS, ACHIEVEMENTS, COLONOS_TOTAL, META_FALAS, TECHS, ITEMS, BUILDINGS, COLONOS_NOMES, PEDIDOS, AGRADECIMENTOS } from '../data.js';
import { rt, pushLog, invAdd, dayNumber, isDark, sunLevel, rand, hasTech } from './core.js';

// missão atual: roteiro (MISSIONS) e, depois dele, metas infinitas geradas (s.meta)
export function currentMission(s) {
  return MISSIONS[s.mission] || s.meta || null;
}

export function missionProgress(s, world, m) {
  const [a, b] = rawProgress(s, world, m);
  const base = m.obj.base || 0;
  return [Math.max(0, a - base), b - base];
}

function rawProgress(s, world, m) {
  const o = m.obj;
  const r = rt(s, world);
  const bs = Object.values(s.b);
  switch (o.tipo) {
    case 'construir': return [bs.filter(b => b.type === o.id).length, o.n];
    case 'energizado': return [bs.filter(b => b.type === o.id && (r.sat[b.id] || 0) > 0.9).length, o.n];
    case 'coletar': return [s.stats.gathered[o.item] || 0, o.n];
    case 'produzir': return [s.stats.produced[o.item] || 0, o.n];
    case 'colher': return [s.stats.harvests, o.n];
    case 'dia': return [dayNumber(s), o.n];
    case 'ruinas': return [s.stats.ruins.length, o.n];
    case 'pesquisas': return [s.techs.length, o.n];
    case 'geracao': return [Math.floor(Math.max(0, ...r.nets.map(n => n.gen))), o.n];
    case 'tempestades': return [s.stats.storms, o.n];
  }
  return [0, 1];
}

function reward(s, rec) {
  if (!rec) return;
  for (const u of rec.libera || []) if (!s.unlocked.includes(u)) s.unlocked.push(u);
  if (rec.itens) {
    const cap = s.b[s.capsule];
    for (const k in rec.itens) invAdd(cap.buf, k, rec.itens[k]);
  }
  if (rec.dados) s.dados += rec.dados;
  if (rec.colonos) {
    const antes = s.colonos;
    s.colonos = Math.min(COLONOS_TOTAL, s.colonos + rec.colonos);
    const sobra = rec.colonos - (s.colonos - antes);
    if (sobra > 0) s.terra = Math.round((s.terra + sobra / 200) * 10) / 10; // depois de todos acordados: terraformação %
  }
}

function achieve(s, id) {
  if (s.ach.includes(id)) return;
  s.ach.push(id);
  const a = ACHIEVEMENTS.find(x => x.id === id);
  if (a) pushLog(s, 'conquista', `Conquista: ${a.nome} — ${a.desc}`);
}

export function storyTick(s, world) {
  // ruínas
  for (const p of Object.values(s.players)) {
    if (!p.online || p.health <= 0) continue;
    for (const ru of world.ruins) {
      if (s.stats.ruins.includes(ru.i)) continue;
      if ((ru.x - p.x) ** 2 + (ru.z - p.z) ** 2 < 3.6 ** 2) {
        s.stats.ruins.push(ru.i);
        s.dados += 15;
        // fragmentos na ordem das visitas (a história se lê do 1 ao 8 em qualquer planeta)
        pushLog(s, 'diario', RUIN_LOGS[(s.stats.ruins.length - 1) % RUIN_LOGS.length], { ruin: ru.i, por: p.nome });
      }
    }
  }
  // missão atual (roteiro e depois metas infinitas — o jogo nunca acaba)
  if (s.mission >= MISSIONS.length && !s.meta) s.meta = gerarMeta(s, world);
  const m = currentMission(s);
  if (m) {
    const [a, b] = missionProgress(s, world, m);
    if (a >= b) {
      reward(s, m.recompensa);
      pushLog(s, 'missao', `${m.meta ? 'Meta' : 'Missão'} cumprida: ${m.titulo}`);
      if (m.pedido) pushLog(s, 'colono', `${m.pedido}: “${AGRADECIMENTOS[(s.metaN || 0) % AGRADECIMENTOS.length]}”`);
      else if (m.falaFim) pushLog(s, 'vesta', m.falaFim);
      if (m.meta) { if (m.pedido) s.stats.pedidos = (s.stats.pedidos || 0) + 1; s.metaN++; s.meta = gerarMeta(s, world); }
      else {
        s.mission++;
        const nx = MISSIONS[s.mission];
        if (nx) pushLog(s, 'vesta', nx.falaInicio);
        else {
          pushLog(s, 'marco', 'A Ponte está de pé. Agora começa a parte longa: cada meta cumprida acorda mais colonos da Arca.');
          s.meta = gerarMeta(s, world);
        }
      }
    }
  }
  // saves antigos: quem já tinha esteira ganha o divisor (adicionado depois)
  if (s.unlocked.includes('esteira')) for (const u of ['divisor', 'descarregador']) if (!s.unlocked.includes(u)) s.unlocked.push(u);
  // VESTA reage ao que acontece
  const r = rt(s, world);
  const ev = (s.ev ||= {});
  const escuro = sunLevel(s) < 0.12;
  if (escuro && !ev.noite) {
    ev.noite = true;
    const d = dayNumber(s);
    if (d === 1) pushLog(s, 'vesta', 'O sol está indo embora. Vai esfriar rápido: fique perto da cápsula ou de um aquecedor.');
    else if (d === 2) pushLog(s, 'vesta', 'Segunda noite. Repare nas plantas: elas acendem quando o sol some.');
  }
  if (!escuro && ev.noite) {
    // amanheceu
    const d = dayNumber(s);
    if (d >= 3) { const i = (ev.manha || 0); ev.manha = i + 1; pushLog(s, 'vesta', VESTA_MANHA[i % VESTA_MANHA.length]); }
  }
  if (!escuro) ev.noite = false;
  // canteiro parado por falta de água (o painel mostra, mas o jogador pode não abrir)
  if (Object.values(s.b).some(b => b.type === 'canteiro' && b.crop && b.wet === false) && (!ev.semAgua || s.time - ev.semAgua > 300)) {
    ev.semAgua = s.time;
    pushLog(s, 'alerta', 'Um canteiro parou de crescer: falta água. Coloque Água nele (purificador + gelo) ou deixe um drone jardineiro cuidar.');
  }
  // ajudantes
  const nb = Object.keys(s.bots || {}).length;
  if (nb >= 1 && !ev.drone1) { ev.drone1 = true; pushLog(s, 'vesta', 'Seu primeiro drone! Ele recarrega no hangar, então mantenha o hangar com energia. Toque no hangar para dar upgrades.'); }
  if (nb >= 3 && !ev.drone3) { ev.drone3 = true; pushLog(s, 'vesta', 'Três drones zumbindo pela base. Agora sim parece uma colônia.'); }
  if (Object.keys(s.pets || {}).length && !ev.pet1) { ev.pet1 = true; pushLog(s, 'vesta', 'Um Lumi! Eles seguem quem chocou o ovo, farejam coisas úteis e aquecem no frio. Dê comida na Mochila para ele crescer.'); }
  if (!ev.semBat && Object.values(s.bots || {}).some(b => b.est === 'casa' && b.bat < 15)) { ev.semBat = true; pushLog(s, 'alerta', 'Um drone está parado sem bateria. Hangar sem energia não recarrega: ligue-o com cabo a uma rede com geração.'); }
  const apagao = r.nets.some(n => n.dem > 0.5 && n.sat < 0.5);
  if (apagao && (!ev.apagao || s.time - ev.apagao > 240)) {
    ev.apagao = s.time;
    pushLog(s, 'alerta', escuro ? 'Apagão! Painéis não geram à noite: baterias, turbinas ou biomassa resolvem.' : 'Energia insuficiente na rede: construa mais geração.');
  }
  if (s.capsuleO2 < 120 && !ev.capsula && !Object.values(s.b).some(b => b.type === 'oxigenador')) {
    ev.capsula = true;
    pushLog(s, 'alerta', 'Reserva de ar da cápsula em 2 minutos! Construa o Oxigenador.');
  }
  // conquistas
  if (s.stats.cables >= 10) achieve(s, 'a_cabo10');
  if (s.stats.nights >= 3) achieve(s, 'a_noite3');
  if (r.nets.some(n => n.gen >= 100)) achieve(s, 'a_100kw');
  if (s.stats.harvests >= 20) achieve(s, 'a_colheita20');
  if (Object.values(s.b).filter(b => b.type === 'esteira').length >= 50) achieve(s, 'a_esteira50');
  if (s.stats.ruins.length >= world.ruins.length) achieve(s, 'a_ruinas');
  if (Object.keys(s.bots || {}).length >= 6) achieve(s, 'a_drones');
  if (Object.values(s.pets || {}).some(p => Object.values(p.lv).some(v => v >= 5))) achieve(s, 'a_pet5');
  if (s.tick % 10 === 0) { // as de longo prazo não precisam ser vistas a todo tick
    if (Object.values(s.b).filter(b => b.type === 'divisor').length >= 5) achieve(s, 'a_divisor5');
    if ((s.stats.produced.placa || 0) >= 1000) achieve(s, 'a_placa1000');
    if ((s.metaN || 0) >= 10) achieve(s, 'a_metas10');
    if ((s.metaN || 0) >= 50) achieve(s, 'a_metas50');
    if ((s.stats.pedidos || 0) >= 10) achieve(s, 'a_pedidos10');
    if (s.colonos >= 1000) achieve(s, 'a_colonos1000');
    if (s.colonos >= COLONOS_TOTAL) achieve(s, 'a_colonos4000');
    if ((s.terra || 0) >= 50) achieve(s, 'a_terra50');
    if ((s.stats.melhorias || 0) >= 1) achieve(s, 'a_melhoria1');
    if (Object.values(s.b).some(b => (b.nv || 1) >= 5)) achieve(s, 'a_nivel5');
  }
}

// ------------------------------------------------------------------ metas infinitas
const PRODUZIVEIS = ['ferro', 'cobre', 'silicio', 'placa', 'fio', 'engrenagem', 'circuito', 'agua', 'racao', 'aco', 'motor'];
const CONSTRUIVEIS = ['solar', 'turbina', 'bateria', 'canteiro', 'esteira', 'perfuratriz', 'fundicao', 'montadora', 'lampada', 'habitat', 'geotermico'];

export function gerarMeta(s, world) {
  const n = s.metaN || 0;
  const lvl = 1 + n * 0.35;                     // tudo cresce devagar, sem teto
  const r = rt(s, world);
  const tipos = ['produzir', 'produzir', 'construir', 'geracao', 'colher', 'pesquisa'];
  let obj = null, titulo = '', texto = '';
  for (let tent = 0; tent < 12 && !obj; tent++) {
    const t = tipos[Math.floor(rand(s) * tipos.length)];
    if (t === 'produzir') {
      const ok = PRODUZIVEIS.filter(it => (it !== 'aco' || hasTech(s, 'aco')) && (it !== 'motor' || hasTech(s, 'motor')));
      const it = ok[Math.floor(rand(s) * ok.length)];
      const caro = { circuito: 0.3, motor: 0.12, aco: 0.4, engrenagem: 0.6, racao: 0.5 }[it] || 1;
      const qtd = Math.max(5, Math.round(60 * lvl * caro / 5) * 5);
      const base = s.stats.produced[it] || 0;
      obj = { tipo: 'produzir', item: it, n: base + qtd, base };
      titulo = `Encomenda da Arca: ${ITEMS[it].nome}`; texto = `Produza ${qtd} × ${ITEMS[it].nome} nas máquinas.`;
    } else if (t === 'construir') {
      const ok = CONSTRUIVEIS.filter(b => s.unlocked.includes(b));
      const tipo = ok[Math.floor(rand(s) * ok.length)];
      if (!tipo) continue;
      const tem = Object.values(s.b).filter(b => b.type === tipo).length;
      // construções caras (habitat, geotérmico) pedem menos unidades
      const caro = tipo === 'habitat' || tipo === 'geotermico';
      const mais = tipo === 'esteira' ? Math.round(10 * lvl) : Math.max(1, Math.round((caro ? 0.6 : 1.5) * lvl));
      obj = { tipo: 'construir', id: tipo, n: tem + mais };
      titulo = 'Expansão da base'; texto = `Tenha ${tem + mais} × ${BUILDINGS[tipo]?.nome || tipo} (agora: ${tem}).`;
    } else if (t === 'geracao') {
      // cresce de forma linear: o que a rede já gera (ou ~85% do instalado, que é o que sai ao meio-dia) + um degrau
      let inst = 0;
      for (const b of Object.values(s.b)) {
        if (b.off) continue;
        if (b.type === 'solar') inst += 4 * (hasTech(s, 'solar2') ? 1.5 : 1);
        else if (b.type === 'turbina') inst += 3.5 * 0.6;
        else if (b.type === 'geotermico') inst += 25;
        else if (b.type === 'gerador_bio') inst += 9;
      }
      const atual = Math.max(0, inst * 0.85, ...r.nets.map(x => x.gen));
      const alvo = Math.max(20, Math.round((atual + 8 + 4 * lvl) / 5) * 5);
      obj = { tipo: 'geracao', n: alvo };
      titulo = 'Mais energia'; texto = `Gere ${alvo} kW ao mesmo tempo numa rede.`;
    } else if (t === 'colher') {
      const qtd = Math.round(4 + 3 * lvl);
      obj = { tipo: 'colher', n: s.stats.harvests + qtd, base: s.stats.harvests };
      titulo = 'Comida para os colonos'; texto = `Colha ${qtd} vezes nos canteiros.`;
    } else if (t === 'pesquisa') {
      const falta = Object.keys(TECHS).filter(k => !s.techs.includes(k));
      if (!falta.length) continue;
      // com dados sobrando a meta seria instantânea: sorteia outra
      if (s.dados >= Math.min(...falta.map(k => TECHS[k].custo))) continue;
      obj = { tipo: 'pesquisas', n: s.techs.length + 1 };
      titulo = 'Ciência da colônia'; texto = 'Pesquise mais uma tecnologia.';
    }
  }
  // Ato II: metade das metas vira pedido de um colono com nome e motivo
  let pedido = null;
  if (obj && s.colonos >= 50 && rand(s) < 0.5) {
    const motivos = PEDIDOS[obj.tipo];
    if (motivos?.length) {
      const nome = COLONOS_NOMES[Math.floor(rand(s) * COLONOS_NOMES.length)];
      pedido = nome;
      titulo = `Pedido de ${nome}`;
      texto = `“${motivos[Math.floor(rand(s) * motivos.length)]}” ${texto}`;
    }
  }
  if (!obj) { const base = s.stats.produced.placa || 0; obj = { tipo: 'produzir', item: 'placa', n: base + 50, base }; titulo = 'Encomenda da Arca: Placa'; texto = 'Produza 50 placas.'; }
  let colonos = Math.round(30 + 20 * lvl);
  // todos acordados: o excedente vira terraformação (+3% do que falta), que se aproxima de 100% sem chegar
  if (s.colonos >= COLONOS_TOTAL) colonos = Math.max(1, Math.round((100 - (s.terra || 0)) * 200 * 0.03));
  return {
    id: 'meta' + n, meta: true, titulo, texto, obj, ...(pedido ? { pedido } : {}),
    falaFim: META_FALAS[n % META_FALAS.length],
    recompensa: { dados: Math.round(10 + 5 * lvl), colonos },
  };
}
