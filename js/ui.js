// HUD, painéis e mensagens do ÉDEN-9.
import { BUILDINGS, BUILD_CATS, ITEMS, RECIPES, TECHS, MISSIONS, CROPS, ACHIEVEMENTS, COLONOS_TOTAL, BOTS, BOT_ATTRS, PET_ATTRS, MAX_NIVEL, botUpgradeCost, petUpgradeCost, MELHORIA, MELHORIA_TXT, melhoriaCusto, nivelDe, nivelMul } from './data.js';
import { DIRS, buildingAt } from './sim/core.js';
import { iconeItem } from './icones.js';

const $ = (id) => document.getElementById(id);
const ICONES = {
  capsula: '🛸', solar: '☀️', turbina: '🌀', gerador_bio: '🔥', geotermico: '🌋', bateria: '🔋', poste: '🗼',
  oxigenador: '💨', aquecedor: '♨️', habitat: '🏠', lampada: '💡', canteiro: '🌱', purificador: '💧',
  perfuratriz: '⛏', fundicao: '🏭', montadora: '🦾', esteira: '➡️', divisor: '🔀', descarregador: '📤', armazem: '📦', laboratorio: '🔬', antena: '📡', hangar: '🛸',
};
const fmt = (n) => (n >= 100 ? Math.round(n) : Math.round(n * 10) / 10);
const nomeItem = (k) => ITEMS[k]?.nome || k;
const bola = (k) => iconeItem(k);
const CAT_NOME = { bruto: 'Materiais brutos', refinado: 'Refinados', 'peça': 'Peças', comida: 'Comida', semente: 'Sementes', especial: 'Especiais' };
const CAT_ORDEM = ['comida', 'bruto', 'refinado', 'peça', 'semente', 'especial'];

export class UI {
  constructor(G, deps) {
    this.G = G; this.d = deps; this.sim = deps.sim;
    this.painel = null; this.painelArg = null; this.painelT = 0; this.aba = {};
    this.flutuantes = [];
    this.rotulos = new Map();
    this.ultimaMissao = -1;
    document.querySelectorAll('#barra-inf button').forEach(b => {
      b.onclick = () => {
        deps.audio.play('clique');
        const p = b.dataset.p;
        if (p === 'cabo') { deps.setMode(G.mode === 'cable' ? 'normal' : 'cable'); this.fecharPainel(true); return; }
        if (this.painel === p) this.fecharPainel(true); else this.abrir(p);
      };
    });
    $('painel-fechar').onclick = () => this.fecharPainel(true);
    $('btn-menu').onclick = () => (this.painel === 'menu' ? this.fecharPainel(true) : this.abrir('menu'));
    $('missao').onclick = () => this.abrir('diario');
    $('painel-corpo').addEventListener('click', (e) => this.cliquePainel(e));
    $('painel-corpo').addEventListener('input', (e) => {
      const k = e.target.dataset?.vol;
      if (!k) return;
      const v = deps.audio.getVolume?.() || {};
      deps.audio.setVolume?.({ ...v, [k]: +e.target.value });
    });
  }

  get s() { return this.G.sess.state; }
  get w() { return this.G.sess.world; }
  get me() { return this.G.sess.me(); }

  // ------------------------------------------------------------ mensagens
  log(e) {
    if (e.kind === 'pet' && e.por && e.por !== this.G.sess.myId) return; // achados do pet só para o dono
    if (e.n) { this.vistos ||= new Set(); if (this.vistos.has(e.n)) return; this.vistos.add(e.n); } // não repetir a mesma fala
    const tipos = { vesta: 'VESTA', diario: 'Silentes', alerta: 'Alerta', conquista: '🏆', missao: '✔', info: '•', marco: '★', pet: '🐾', colono: '🧑‍🚀' };
    const el = document.createElement('div');
    el.className = 'fala ' + e.kind;
    el.innerHTML = `<b>${tipos[e.kind] || ''}</b>${escapar(e.text)}`;
    $('falas').append(el);
    while ($('falas').children.length > 3) $('falas').firstChild.remove();
    const dur = e.kind === 'info' ? 4000 : 9000;
    setTimeout(() => { el.classList.add('sai'); setTimeout(() => el.remove(), 500); }, dur);
    const a = this.d.audio;
    if (e.kind === 'vesta') a.play('vesta');
    else if (e.kind === 'missao') a.play('missao');
    else if (e.kind === 'conquista') a.play('conquista');
    else if (e.kind === 'alerta') a.play('alarme');
    else if (e.kind === 'diario') a.play('pesquisa');
    else if (e.kind === 'marco') a.play('conquista');
    else if (e.kind === 'pet' || e.kind === 'colono') a.play('colheita');
  }

  aviso(txt, tipo = '') {
    const el = document.createElement('div');
    el.className = 'aviso ' + tipo;
    el.textContent = txt;
    $('avisos').append(el);
    while ($('avisos').children.length > 3) $('avisos').firstChild.remove();
    setTimeout(() => el.remove(), 2600);
  }

  flutua(txt, x, z) {
    if (!txt) return;
    const el = document.createElement('div');
    el.className = 'flutua';
    el.textContent = txt;
    $('rotulos').append(el);
    this.flutuantes.push({ el, x, z, y: this.w.heightAt(x, z) + 1.2 });
    setTimeout(() => { el.remove(); this.flutuantes = this.flutuantes.filter(f => f.el !== el); }, 1100);
  }

  netStatus(st) {
    const el = $('rede-status');
    const sess = this.G.sess;
    if (st.state === 'offline') { el.textContent = '🔒 offline'; el.className = 'off'; }
    else if (st.state === 'online') { el.textContent = `🌍 ${sess.planeta} · ${Object.values(this.s?.players || {}).filter(p => p.online).length} on${st.ping ? ' · ' + st.ping + 'ms' : ''}`; el.className = ''; }
    else if (st.state === 'reconectando') { el.textContent = '⟳ reconectando…'; el.className = 'off'; }
    else if (st.state === 'erro') { el.textContent = '⚠ ' + st.texto; el.className = 'off'; }
  }

  // ------------------------------------------------------------ quadro a quadro
  quadro(dt, recurso) {
    const s = this.s, p = this.me;
    if (!p) return;
    this.amostraProducao(s);
    // barras
    const cores = { o2: '#5ff3ff', food: '#ffb347', water: '#3aa8ff', heat: '#ff7a4d', health: '#ff5a6a' };
    document.querySelectorAll('.barra').forEach(el => {
      const k = el.dataset.k, v = Math.max(0, Math.min(100, p[k]));
      el.style.setProperty('--v', v + '%');
      el.style.setProperty('--c', cores[k]);
      el.classList.toggle('baixa', v < 25);
    });
    // relógio
    const tod = this.sim.timeOfDay(s);
    const h = Math.floor(tod * 24), m = Math.floor((tod * 24 - h) * 60);
    const clima = s.weather.phase === 'ativa' ? ' 🌪' : s.weather.phase === 'aviso' ? ' ⚠️🌪' : '';
    $('relogio').textContent = `${this.sim.isDark(s) ? '🌙' : '☀️'} Dia ${this.sim.dayNumber(s)} · ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}${clima}`;
    // missão
    const mi = this.sim.currentMission(s);
    if (mi) {
      const [a, b] = this.sim.missionProgress(s, this.w, mi);
      const dica = mi.dica && s.mission < 8 ? `<small class="dica">💡 ${escapar(mi.dica)}</small>` : '';
      const cab = mi.meta ? `Meta ${(s.metaN || 0) + 1} · 👥 ${s.colonos}/${COLONOS_TOTAL}${s.terra ? ` · 🌍 ${terraPct(s.terra)}%` : ''}` : `Missão ${s.mission + 1}/${MISSIONS.length}`;
      const html = `<b>${cab}</b>${escapar(mi.texto)}${dica}<div class="prog"><i style="width:${Math.min(100, a / b * 100)}%"></i></div>`;
      if ($('missao').dataset.h !== html) { $('missao').innerHTML = html; $('missao').dataset.h = html; }
    }
    // energia da rede mais próxima / selecionada
    this.atualizaEnergia();
    // botões de contexto
    this.contexto(recurso);
    // rótulos dos outros jogadores e números flutuantes
    this.rotulosJogadores();
    this.alertasMaquinas();
    for (const f of this.flutuantes) {
      const sc = this.G.R.toScreen(f.x, f.y, f.z);
      f.el.style.left = sc.x + 'px'; f.el.style.top = sc.y + 'px';
    }
    // painel aberto: atualiza 4×/s
    this.painelT -= dt;
    if (this.painel && this.painelT <= 0) { this.painelT = 0.25; this.render(); }
    // morte
    if (p.health <= 0 && !this.avisouMorte) { this.avisouMorte = true; this.d.audio.play('morte'); }
    if (p.health > 0) this.avisouMorte = false;
  }

  atualizaEnergia() {
    const s = this.s, G = this.G;
    let id = G.selectedId && s.b[G.selectedId] && BUILDINGS[s.b[G.selectedId].type].conn ? G.selectedId : null;
    if (!id) {
      let bd = 9;
      for (const b of Object.values(s.b)) {
        if (!BUILDINGS[b.type].conn) continue;
        const c = this.sim.bCenter(b);
        const d = Math.hypot(c.x - G.me.x, c.z - G.me.z);
        if (d < bd) { bd = d; id = b.id; }
      }
    }
    const el = $('energia');
    const n = id ? this.sim.netStats(s, this.w, id) : null;
    if (!n || (n.ids.length < 2 && !n.gen && !n.dem)) { el.classList.add('oculto'); return; }
    el.classList.remove('oculto');
    const sat = Math.round(n.sat * 100);
    const bat = n.cap ? `🔋 ${Math.round(n.stored / n.cap * 100)}%` : '';
    el.innerHTML = `⚡ <b>${fmt(n.gen)}</b> / ${fmt(n.dem)} kW ${bat}<div class="eb"><i style="width:${Math.min(100, n.dem ? n.gen / n.dem * 100 : 100)}%;background:${sat >= 99 ? 'var(--verde)' : sat > 50 ? 'var(--ambar)' : 'var(--verm)'}"></i></div>`;
  }

  contexto(recurso) {
    const box = $('acoes-contexto');
    const chave = recurso ? 'r' + recurso.cell.join(',') : '';
    if (box.dataset.k === chave) return;
    box.dataset.k = chave;
    box.innerHTML = '';
    document.body.classList.toggle('com-acao', !!recurso); // no celular as falas sobem para não ficar sob o botão
    if (recurso) {
      const b = document.createElement('button');
      b.innerHTML = `<span class="ic">⛏</span>Coletar<small>${escapar(recurso.nome)}</small>`;
      const on = (e) => { e.preventDefault(); this.G.coletarSegurando(true); };
      const off = () => this.G.coletarSegurando(false);
      b.addEventListener('pointerdown', on);
      b.addEventListener('pointerup', off); b.addEventListener('pointerleave', off); b.addEventListener('pointercancel', off);
      box.append(b);
    }
  }

  // ícone de aviso flutuando sobre máquinas perto com problema (sem energia, saída cheia, sem água...)
  alertasMaquinas() {
    const s = this.s, G = this.G, sim = this.sim;
    const box = $('alertas');
    if (!box) return;
    const agora = performance.now();
    if (!this.alertasT || agora - this.alertasT > 500) {
      this.alertasT = agora;
      const lista = [];
      for (const b of Object.values(s.b)) {
        const d = BUILDINGS[b.type];
        if (!d || d.power === 0 && b.type !== 'bateria') continue;
        const c = sim.bCenter(b), dist = Math.hypot(c.x - G.me.x, c.z - G.me.z);
        if (dist > 26) continue;
        const e = sim.estadoConstrucao(s, this.w, b);
        if (e && (e.nv === 'erro' || e.nv === 'aviso')) lista.push({ id: b.id, c, e, dist });
      }
      lista.sort((a, b) => a.dist - b.dist);
      this.alertasLista = lista.slice(0, 10);
      const vistos = new Set();
      this.alertasEl ||= new Map();
      for (const a of this.alertasLista) {
        vistos.add(a.id);
        let el = this.alertasEl.get(a.id);
        if (!el) {
          el = document.createElement('button'); el.className = 'alerta-maq';
          el.addEventListener('click', () => { this.G.selectedId = +el.dataset.id; this.abrirConstrucao(+el.dataset.id); });
          box.append(el); this.alertasEl.set(a.id, el);
        }
        el.dataset.id = a.id; el.className = 'alerta-maq ' + a.e.nv; el.textContent = a.e.ic; el.title = a.e.txt;
      }
      for (const [id, el] of this.alertasEl) if (!vistos.has(id)) { el.remove(); this.alertasEl.delete(id); }
    }
    for (const a of this.alertasLista || []) {
      const el = this.alertasEl.get(a.id); if (!el) continue;
      const sc = G.R.toScreen(a.c.x, this.w.heightAt(a.c.x, a.c.z) + 2.4, a.c.z);
      el.style.display = sc.visible ? '' : 'none';
      el.style.left = sc.x + 'px'; el.style.top = sc.y + 'px';
    }
  }

  rotulosJogadores() {
    const s = this.s, G = this.G;
    const vistos = new Set();
    for (const [id, o] of Object.entries(G.others)) {
      const p = s.players[id];
      if (!p) continue;
      vistos.add(id);
      let el = this.rotulos.get(id);
      if (!el) { el = document.createElement('div'); el.className = 'rotulo'; $('rotulos').append(el); this.rotulos.set(id, el); }
      el.textContent = p.nome + (p.health <= 0 ? ' 💤' : '');
      el.style.color = p.cor;
      const sc = G.R.toScreen(o.x, this.w.heightAt(o.x, o.z) + 2.3, o.z);
      el.style.display = sc.visible ? '' : 'none';
      el.style.left = sc.x + 'px'; el.style.top = sc.y + 'px';
    }
    for (const [id, el] of this.rotulos) if (!vistos.has(id)) { el.remove(); this.rotulos.delete(id); }
  }

  // ------------------------------------------------------------ painéis
  abrir(p, arg) {
    this.painel = p; this.painelArg = arg;
    $('painel').classList.remove('oculto');
    document.querySelectorAll('#barra-inf button').forEach(b => b.classList.toggle('ativo', b.dataset.p === p));
    this.render(true);
  }
  abrirConstrucao(id) { this.abrir('construcao', id); }
  fecharPainel(force) {
    if (!force && this.painel === 'construcao') return;
    this.painel = null;
    this.G.selectedId = force ? null : this.G.selectedId;
    $('painel').classList.add('oculto');
    document.querySelectorAll('#barra-inf button').forEach(b => b.classList.remove('ativo'));
  }

  render(force) {
    const corpo = $('painel-corpo');
    // não redesenha enquanto o usuário rola ou segura um botão
    if (!force && (corpo.matches(':active') || this.segurando)) return;
    const fn = {
      construir: () => this.pConstruir(), fabricar: () => this.pFabricar(), inventario: () => this.pInventario(),
      pesquisa: () => this.pPesquisa(), diario: () => this.pDiario(), menu: () => this.pMenu(), construcao: () => this.pConstrucao(),
    }[this.painel];
    if (!fn) return;
    const [titulo, html] = fn();
    if (titulo === null) { this.fecharPainel(true); return; }
    $('painel-titulo').textContent = titulo;
    if (corpo.dataset.html !== html) {
      const sc = corpo.scrollTop;
      corpo.innerHTML = html;
      corpo.dataset.html = html;
      corpo.scrollTop = sc;
    }
  }

  custoHTML(cost) {
    const s = this.s, p = this.me;
    return '<div class="custo">' + Object.entries(cost).map(([k, n]) => {
      const tem = this.sim.countAvailable(s, p, k);
      return `<span class="${tem < n ? 'falta' : ''}" title="${nomeItem(k)}">${iconeItem(k)}<b>${n}</b> ${nomeItem(k)} <small>${tem < n ? `tem ${tem}` : `(${tem})`}</small></span>`;
    }).join('') + '</div>';
  }

  pConstruir() {
    const s = this.s, p = this.me;
    const aba = this.aba.construir || 'energia';
    // quantas dá para construir agora em cada aba (bolinha verde na aba)
    const prontas = {};
    for (const [id, d] of Object.entries(BUILDINGS)) if (!d.fixo && s.unlocked.includes(id) && this.sim.canPay(s, p, d.cost)) prontas[d.cat] = (prontas[d.cat] || 0) + 1;
    let html = '<div class="abas">' + BUILD_CATS.map(c => `<button data-aba="construir:${c.id}" class="${c.id === aba ? 'ativo' : ''}">${c.icone} ${c.nome}${prontas[c.id] ? `<i class="pronto">${prontas[c.id]}</i>` : ''}</button>`).join('') + '</div>';
    const tem = {};
    for (const b of Object.values(s.b)) tem[b.type] = (tem[b.type] || 0) + 1;
    const lista = Object.entries(BUILDINGS).filter(([, d]) => d.cat === aba && !d.fixo);
    const lib = lista.filter(([id]) => s.unlocked.includes(id)), bloq = lista.filter(([id]) => !s.unlocked.includes(id));
    for (const [id, d] of lib) {
      const pode = this.sim.canPay(s, p, d.cost);
      const pw = d.power > 0 ? `<span class="tag ger">⚡ gera ${d.power} kW</span>` : d.power < 0 ? `<span class="tag usa">⚡ usa ${-d.power} kW</span>` : '';
      const tam = `<span class="tag">${d.w}×${d.h}</span>`;
      const qtd = tem[id] ? `<span class="tag">na base: ${tem[id]}</span>` : '';
      html += `<div class="cartao constr ${pode ? 'pode' : ''}"><div class="ic grande">${ICONES[id] || '■'}</div><div class="tx"><b>${d.nome}</b><small>${d.desc}</small><div class="tags">${pw}${tam}${qtd}</div>${this.custoHTML(d.cost)}</div>
        <button data-construir="${id}" ${pode ? '' : 'disabled'}>${pode ? 'Colocar' : 'Faltam<br>itens'}</button></div>`;
    }
    if (bloq.length) {
      html += '<div class="sec">Ainda bloqueadas</div>';
      for (const [id, d] of bloq) html += `<div class="cartao bloq mini"><div class="ic">${ICONES[id] || '■'}</div><div class="tx"><b>${d.nome}</b><small>🔒 ${d.tech ? 'Pesquisa: ' + (TECHS[d.tech]?.nome || d.tech) : 'Liberada por uma missão'}</small></div></div>`;
    }
    return ['Construir', html];
  }

  pFabricar() {
    const p = this.me, s = this.s;
    let html = '<p style="opacity:.75;margin-top:0">Fabricar à mão é lento. Uma Montadora faz isso sozinha.</p>';
    if (p.craft.length) {
      const j = p.craft[0], rc = RECIPES[j.r];
      const k0 = Object.keys(rc.out)[0];
      html += `<div class="sec">Fabricando (${p.craft.length} na fila)</div><div class="cartao"><div class="ic">${iconeItem(k0)}</div><div class="tx"><b>${rc?.nome}</b><div class="medidor"><i style="width:${Math.min(100, j.t / (rc.t * 1.5) * 100)}%"></i></div></div></div>`;
    }
    html += '<div class="sec">Receitas</div>';
    for (const [id, r] of Object.entries(RECIPES)) {
      if (!r.mao || (r.tech && !s.techs.includes(r.tech))) continue;
      const k0 = Object.keys(r.out)[0];
      const out = Object.entries(r.out).map(([k, n]) => `${n > 1 ? n + '× ' : ''}${nomeItem(k)}`).join(', ');
      // quantas dá para fazer com o que tem
      let max = 99;
      for (const k in r.in) max = Math.min(max, Math.floor(this.sim.countAvailable(s, p, k) / r.in[k]));
      const ent = Object.keys(r.in).map(k => iconeItem(k, 'mini')).join('');
      html += `<div class="cartao receita ${max > 0 ? 'pode' : ''}"><div class="ic grande">${iconeItem(k0)}</div><div class="tx"><b>${out}</b><small class="fluxo">${ent}<span>→</span>${iconeItem(k0, 'mini')} · ⏱ ${fmt(r.t * 1.5)} s · na mochila: ${p.inv[k0] || 0}</small>${this.custoHTML(r.in)}</div>
        <div class="botoes vert">${[1, 5, 10].map(n => `<button data-craft="${id}:${n}" ${max >= 1 ? '' : 'disabled'}>×${n}</button>`).join('')}</div></div>`;
    }
    return ['Fabricar', html];
  }

  petHTML() {
    const s = this.s, p = this.me;
    const pet = s.pets?.[p.id];
    if (!pet) {
      const ovos = this.sim.countAvailable(s, p, 'ovo_lumi');
      return ovos > 0 ? `<div class="cartao"><div class="ic">🥚</div><div class="tx"><b>Ovo de Lumi</b><small>Uma criaturinha luminosa vai seguir você, farejar itens e te aquecer.</small></div><button data-pet-adotar="1">Chocar</button></div>` : '';
    }
    let html = `<div class="cartao"><div class="ic">🐾</div><div class="tx"><b>${escapar(pet.nome)}</b><small>Segue você, acha itens e aquece no frio. Melhore com plantas e cristais.</small></div><button data-pet-nome="1">✏️</button></div>`;
    for (const [k, a] of Object.entries(PET_ATTRS)) {
      const L = pet.lv[k], cost = petUpgradeCost(L);
      html += `<div class="cartao"><div class="tx"><b>${a.nome} ${'★'.repeat(L)}${'☆'.repeat(MAX_NIVEL - L)}</b><small>${a.desc}</small>${cost ? this.custoHTML(cost) : '<small>Máximo!</small>'}</div>${cost ? `<button data-pet-up="${k}" ${this.sim.canPay(s, p, cost) ? '' : 'disabled'}>⬆</button>` : ''}</div>`;
    }
    return html + '<div class="sec">Mochila</div>';
  }

  pInventario() {
    const p = this.me;
    const ks = Object.keys(p.inv).filter(k => p.inv[k] > 0).sort((a, b) => (ITEMS[a]?.cat || '').localeCompare(ITEMS[b]?.cat || ''));
    let html = '';
    if (!ks.length) html = '<p>Mochila vazia.</p>';
    for (const cat of CAT_ORDEM) {
      const doCat = ks.filter(k => (ITEMS[k]?.cat || 'especial') === cat);
      if (!doCat.length) continue;
      html += `<div class="sec">${CAT_NOME[cat]}</div><div class="itens">` + doCat.map(k => `<div class="item ${ITEMS[k]?.comida || k === 'agua' || k === 'medkit' ? 'usavel' : ''}" data-item="${k}">${bola(k)}<b>${p.inv[k]}</b>${nomeItem(k)}</div>`).join('') + '</div>';
    }
    html = this.petHTML() + html;
    html += '<p style="opacity:.7;font-size:12px">Toque num item para comer, beber ou usar. Comida e água são consumidas sozinhas quando a barra fica baixa.</p>';
    // estoque da base
    const base = {};
    for (const b of this.sim.baseStores(this.s)) for (const k in b.buf) base[k] = (base[k] || 0) + b.buf[k];
    const bk = Object.keys(base).filter(k => base[k] > 0);
    if (bk.length) html += '<div class="sec">Estoque da base (armazéns + cápsula)</div><div class="itens">' + bk.map(k => `<div class="item">${bola(k)}<b>${base[k]}</b>${nomeItem(k)}</div>`).join('') + '</div>';
    if (this.usarItem && p.inv[this.usarItem]) {
      const k = this.usarItem, d = ITEMS[k];
      const comivel = d.comida || k === 'agua' || k === 'medkit';
      html = `<div class="cartao"><div class="ic">${bola(k)}</div><div class="tx"><b>${d.nome}</b><small>${p.inv[k]} na mochila</small></div></div><div class="botoes">
        ${comivel ? `<button data-usar="${k}">${k === 'agua' ? 'Beber' : k === 'medkit' ? 'Usar' : 'Comer'}</button>` : ''}
        <button data-jogar="${k}">Jogar 1 fora</button><button data-voltar="1">Voltar</button></div>` + html;
    }
    return ['Mochila', html];
  }

  pPesquisa() {
    const s = this.s;
    const temLab = Object.values(s.b).some(b => b.type === 'laboratorio');
    let html = `<div class="cartao"><div class="ic">🧠</div><div class="tx"><b>${Math.floor(s.dados)} dados</b><small>${temLab ? 'Laboratório transforma circuitos em dados. Ruínas também dão dados.' : 'Construa um Laboratório (missão "A primeira noite").'}</small></div></div>`;
    for (const [id, t] of Object.entries(TECHS)) {
      const feito = s.techs.includes(id);
      const req = (t.req || []).filter(r => !s.techs.includes(r) && r !== 'solar_base');
      const pode = !feito && temLab && !req.length && s.dados >= t.custo;
      html += `<div class="cartao ${feito ? '' : req.length ? 'bloq' : ''}"><div class="ic">${feito ? '✅' : '🔬'}</div><div class="tx"><b>${t.nome}</b><small>${t.desc}</small>
        <small>${feito ? 'Pesquisado' : req.length ? 'Requer: ' + req.map(r => TECHS[r]?.nome).join(', ') : t.custo + ' dados'}</small></div>
        ${feito ? '' : `<button data-pesquisar="${id}" ${pode ? '' : 'disabled'}>Pesquisar</button>`}</div>`;
    }
    return ['Pesquisa', html];
  }

  // produção por minuto: amostras de stats.produced a cada 5 s de jogo, janela de ~1 min
  amostraProducao(s) {
    const am = (this.prodAm ||= []);
    const ult = am[am.length - 1];
    if (ult && s.time < ult.t) am.length = 0; // trocou de planeta / carregou save
    if (ult && s.time - ult.t < 5) return;
    am.push({ t: s.time, p: { ...s.stats.produced } });
    while (am.length > 2 && s.time - am[1].t >= 60) am.shift();
  }
  producaoPorMinuto() {
    const am = this.prodAm || [];
    if (am.length < 2) return [];
    const a = am[0], b = am[am.length - 1], dt = b.t - a.t;
    if (dt < 10) return [];
    return Object.keys(b.p).map(k => [k, ((b.p[k] || 0) - (a.p[k] || 0)) / dt * 60]).filter(([, v]) => v > 0.05).sort((x, y) => y[1] - x[1]);
  }

  pDiario() {
    const s = this.s;
    let html = '';
    const mi = this.sim.currentMission(s);
    if (s.mission >= MISSIONS.length) html += `<div class="cartao"><div class="ic">👥</div><div class="tx"><b>${s.colonos} de ${COLONOS_TOTAL} colonos acordados</b><small>${s.terra ? `Terraformação: ${terraPct(s.terra)}% · ` : ''}Metas cumpridas: ${s.metaN || 0}. O planeta nunca termina de crescer.</small></div></div>`;
    if (mi) {
      const [a, b] = this.sim.missionProgress(s, this.w, mi);
      html += `<div class="sec">${mi.meta ? 'Meta atual' : 'Missão atual'}</div><div class="cartao"><div class="ic">🎯</div><div class="tx"><b>${mi.titulo}</b><small>${mi.texto}</small><small>${Math.min(a, b)} / ${b}</small></div></div>`;
    }
    const prod = this.producaoPorMinuto();
    html += `<div class="sec">Produção da base (por minuto)</div>`;
    html += prod.length
      ? '<div class="prod">' + prod.slice(0, 12).map(([k, v]) => `<span>${iconeItem(k, 'mini')}${nomeItem(k)} <b>${v >= 10 ? Math.round(v) : v.toFixed(1)}</b></span>`).join('') + '</div>'
      : '<div class="log-item" style="opacity:.6">Nada sendo produzido agora. Máquinas, perfuratrizes e canteiros aparecem aqui.</div>';
    html += `<div class="sec">Missões cumpridas (${Math.min(s.mission, MISSIONS.length)})</div>`;
    html += MISSIONS.slice(0, s.mission).reverse().map(m => `<div class="log-item">✔ ${m.titulo}</div>`).join('');
    html += `<div class="sec">Conquistas (${s.ach.length}/${ACHIEVEMENTS.length})</div>`;
    html += ACHIEVEMENTS.map(a => `<div class="log-item" style="opacity:${s.ach.includes(a.id) ? 1 : 0.45}">${s.ach.includes(a.id) ? '🏆' : '▫️'} <b>${a.nome}</b> — ${a.desc}</div>`).join('');
    html += `<div class="sec">Registro</div>`;
    html += s.log.slice().reverse().map(e => `<div class="log-item">${e.kind === 'diario' ? '📜' : e.kind === 'vesta' ? '🤖' : '•'} ${escapar(e.text)}</div>`).join('');
    return ['Diário', html];
  }

  pMenu() {
    const sess = this.G.sess;
    const v = this.d.audio.getVolume?.() || { master: 0.8, music: 0.5, sfx: 0.8 };
    const q = localStorage.getItem('eden9-qualidade') || '';
    const link = sess.mode === 'online' ? location.origin + location.pathname + '?planeta=' + sess.planeta : '';
    let html = sess.mode === 'online'
      ? `<div class="cartao"><div class="ic">🌍</div><div class="tx"><b>Planeta ${sess.planeta}</b><small>Chame amigos: mesmo código, mesma base.</small><small style="word-break:break-all">${link}</small></div></div><div class="botoes"><button data-copiar="${link}">Copiar link</button></div>`
      : `<div class="cartao"><div class="ic">🔒</div><div class="tx"><b>Jogo offline</b><small>Salvo neste aparelho.</small></div></div>`;
    html += `<div class="sec">Jogadores</div>` + Object.values(this.s.players).map(p => `<div class="log-item"><span style="color:${p.cor}">●</span> ${escapar(p.nome)} ${p.online ? '' : '<small>(fora)</small>'}</div>`).join('');
    html += `<div class="sec">Qualidade gráfica</div><div class="abas">${['baixa', 'media', 'alta'].map(x => `<button data-qual="${x}" class="${q === x ? 'ativo' : ''}">${x === 'media' ? 'média' : x}</button>`).join('')}</div>`;
    html += `<div class="sec">Som</div>
      <label>Geral <input type="range" min="0" max="1" step="0.05" value="${v.master}" data-vol="master"></label><br>
      <label>Música <input type="range" min="0" max="1" step="0.05" value="${v.music}" data-vol="music"></label><br>
      <label>Efeitos <input type="range" min="0" max="1" step="0.05" value="${v.sfx}" data-vol="sfx"></label>`;
    html += `<div class="sec">Controles</div><div style="font-size:13px;opacity:.85">PC: WASD anda · clique coleta/abre · F segura para coletar · Q/E ou botão direito giram · roda = zoom · B construir · C cabo · X corta fio · R gira · Esc cancela.<br>Celular: joystick anda · toque coleta/abre/anda · arraste gira · pinça = zoom · no 🔌 Cabo, ✂️ corta fios.</div>`;
    html += `<div class="botoes"><button data-sair="1">Sair para o menu</button></div>`;
    return ['Menu', html];
  }

  pConstrucao() {
    const s = this.s, id = this.painelArg, b = s.b[id];
    if (!b) return [null, ''];
    const d = BUILDINGS[b.type];
    const sim = this.sim;
    let html = `<p style="margin-top:0;opacity:.8">${d.desc}</p>`;
    if (d.conn) {
      const n = sim.netStats(s, this.w, id);
      // sem geração nem bateria na rede = sem energia, mesmo que o prédio não esteja pedindo nada agora
      const sat = n && (n.gen > 0.01 || n.stored > 0.5) ? sim.satOf(s, this.w, id) : 0;
      void sat;
      const e = sim.estadoConstrucao(s, this.w, b);
      if (e) html += `<div class="diag ${e.nv}"><span>${e.ic}</span>${escapar(e.txt)}</div>`;
      if (n && n.ids.length > 1) html += `<small style="opacity:.7">Rede: ${n.ids.length} construções · gera ${fmt(n.gen)} kW · usa ${fmt(n.dem)} kW${n.cap ? ` · baterias ${Math.round(n.stored)}/${Math.round(n.cap)} kJ${b.type === 'bateria' ? '' : ` (${sim.tempoBateria(n)})`}` : ''}</small>`;
      if (b.type === 'bateria') html += `<div class="medidor"><i style="width:${(b.charge || 0) / (sim.batteryCap(s) * nivelMul(b)) * 100}%"></i></div>`;
      const cabos = s.cables.filter(c => c.a === id || c.b === id).length;
      html += `<div style="font-size:12px;opacity:.7">🔌 ${cabos} cabo(s)</div>`;
    }
    if (b.type === 'perfuratriz') {
      const m = sim.rt(s, this.w).meta[id];
      const resta = (m?.lista || []).reduce((t, i) => t + sim.jazidaResto(s, this.w, i), 0);
      html += `<div>Extraindo: <b>${m?.ore ? nomeItem(m.ore) : 'nada'}</b> (${m?.cells || 0} células com minério${m?.resid ? `, ${m.resid} esgotada(s)` : ''})</div>`
        + (m?.ore ? `<small style="opacity:.8">⛰ Resta na jazida: ~${resta} ${nomeItem(m.ore)}${m.cells === 0 ? ' — esgotada, só o resíduo' : ''}</small>` : '')
        + `<div class="medidor"><i style="width:${(b.prog || 0) * 100}%"></i></div>`;
    }
    if (b.cur && RECIPES[b.cur]) html += `<div>Fazendo: ${RECIPES[b.cur].nome}</div><div class="medidor"><i style="width:${(b.prog || 0) * 100}%"></i></div>`;
    if (b.type === 'laboratorio') html += `<div>Dados: ${Math.floor(s.dados)}</div><div class="medidor"><i style="width:${(b.prog || 0) * 100}%"></i></div>`;
    if (b.type === 'gerador_bio') html += `<div>Combustível: ${Math.ceil(b.fuel || 0)} s</div>`;
    if (b.type === 'hangar') html += this.hangarHTML(b);
    if (b.type === 'montadora') {
      html += '<div class="sec">Receita</div><div class="abas">' + Object.entries(RECIPES).filter(([, r]) => r.maq === 'montadora' && (!r.tech || s.techs.includes(r.tech)))
        .map(([rid, r]) => `<button data-receita="${rid}" class="${b.recipe === rid ? 'ativo' : ''}">${r.nome}</button>`).join('') + '</div>';
      const r = RECIPES[b.recipe];
      if (r) html += `<small>Precisa: ${Object.entries(r.in).map(([k, n]) => n + ' ' + nomeItem(k)).join(' + ')} → ${Object.entries(r.out).map(([k, n]) => n + ' ' + nomeItem(k)).join(', ')}</small>`;
    }
    if (b.type === 'canteiro') {
      if (b.crop) {
        const c = CROPS[b.crop.c];
        html += `<div>🌱 ${c.nome}: ${Math.floor(b.crop.g * 100)}% ${b.light === false ? '· <span style="color:#ffb347">sem luz</span>' : ''} ${b.wet === false ? '· <span style="color:#ff8a8a">sem água</span>' : ''}</div><div class="medidor"><i style="width:${b.crop.g * 100}%;background:${c.cor}"></i></div>`;
      } else html += '<div>Vazio. Coloque uma semente (e água).</div>';
    }
    if (b.type === 'fundicao' || b.type === 'perfuratriz' || b.type === 'montadora' || b.type === 'purificador' || b.type === 'canteiro') {
      html += `<div style="font-size:12px;opacity:.7">Saída pela frente: ${['→ leste', '↓ sul', '← oeste', '↑ norte'][b.rot]}</div>`;
    }
    // conteúdo
    const lista = (obj) => Object.keys(obj).filter(k => obj[k] > 0).map(k => `<div class="item" data-tirar="${k}">${bola(k)}<b>${obj[k]}</b>${nomeItem(k)}</div>`).join('');
    const ehEstoque = b.type === 'armazem' || b.type === 'capsula';
    const entrada = ehEstoque ? '' : lista(b.buf).replace(/data-tirar="[^"]*"/g, '');
    if (entrada) html += `<div class="sec">Entrada</div><div class="itens">${entrada}</div>`;
    const saida = lista(ehEstoque ? b.buf : b.out);
    if (saida) html += `<div class="sec">${ehEstoque ? 'Guardado (toque para pegar)' : 'Saída (toque para pegar)'}</div><div class="itens">${saida}</div><div class="botoes"><button data-pegar="${id}">Pegar tudo</button></div>`;
    // colocar itens da mochila que ela aceita
    const p = this.me;
    const aceitos = Object.keys(p.inv).filter(k => p.inv[k] > 0 && sim.accepts(s, b, k, true));
    if (aceitos.length) html += `<div class="sec">Colocar da mochila</div><div class="itens">${aceitos.map(k => `<div class="item" data-por="${k}">${bola(k)}<b>${p.inv[k]}</b>${nomeItem(k)}</div>`).join('')}</div>`;
    if (b.type === 'descarregador') {
      const [dx, dy] = DIRS[b.rot];
      const src = buildingAt(s, this.w, b.x - dx, b.y - dy);
      const de = src ? (src.type === 'armazem' || src.type === 'capsula' || src.type === 'hangar' ? src.buf : src.out) || {} : {};
      html += `<div>${src && src !== b ? `Tirando de: ${ICONES[src.type] || ''} ${BUILDINGS[src.type].nome}` : '<span style="color:#ffb347">Nada atrás dele: coloque-o encostado num armazém ou máquina, com a seta para a esteira.</span>'}</div>`;
      const op = ['', ...new Set([...(b.filtro ? [b.filtro] : []), ...Object.keys(de).filter(k => de[k] > 0)])].slice(0, 16);
      html += '<div class="sec">Filtro</div><div class="abas">' + op.map(k => `<button data-filtro="${k}" class="${(b.filtro || '') === k ? 'ativo' : ''}">${k ? nomeItem(k) : 'Qualquer'}</button>`).join('') + '</div>';
    }
    // fios ligados
    const meus = d.conn ? (s.cables || []).filter(c => c.a === b.id || c.b === b.id) : [];
    if (meus.length) {
      html += `<div class="sec">Fios ligados (${meus.length})</div><div class="fios">` + meus.map(c => {
        const o = s.b[c.a === b.id ? c.b : c.a];
        const on = o ? BUILDINGS[o.type] : null;
        return `<div class="fio"><span>${o ? (ICONES[o.type] || '') + ' ' + on.nome : '?'}</span><button data-cortar="${c.a}:${c.b}">✂️ Cortar</button></div>`;
      }).join('') + '</div>';
    }
    // melhoria (nível 1 a 5)
    if (MELHORIA[b.type]) {
      const L = nivelDe(b), t = MELHORIA[b.type], cost = melhoriaCusto(b.type, L);
      const x = (v) => '×' + (Math.round(v * 100) / 100).toString().replace('.', ',');
      const prox = cost ? nivelMul({ type: b.type, nv: L + 1 }) : 0;
      html += `<div class="sec">Melhoria</div><div class="cartao"><div class="ic">⬆️</div><div class="tx"><b>Nível ${L} <span style="color:#ffd34d">${'★'.repeat(L)}</span>${'☆'.repeat(MAX_NIVEL - L)}</b>`
        + `<small>${MELHORIA_TXT[t][0].toUpperCase() + MELHORIA_TXT[t].slice(1)} ${x(nivelMul(b))}${cost ? ` → <b style="display:inline;color:var(--verde)">${x(prox)}</b>` : ' (máximo)'}${cost && (t === 'vel' || t === 'raio') ? ' · gasta um pouco mais de energia' : ''}</small>`
        + `${cost ? this.custoHTML(cost) : ''}</div>${cost ? `<button data-melhorar="${id}" ${sim.canPay(s, this.me, cost) ? '' : 'disabled'}>⬆ Melhorar</button>` : ''}</div>`;
    }
    // botões
    html += '<div class="botoes">';
    if (d.conn) html += `<button data-cabo-de="${id}">🔌 Cabo daqui</button>`;
    const fios = d.conn ? (s.cables || []).filter(c => c.a === b.id || c.b === b.id) : [];
    if (fios.length) html += `<button data-cortar-modo="1">✂️ Cortar fios</button>`;
    if (!d.fixo && b.type !== 'esteira') html += `<button data-girar="${id}">⟳ Girar</button>`;
    if (d.power < 0) html += `<button data-ligar="${id}">${b.off ? '▶ Ligar' : '⏸ Desligar'}</button>`;
    if (!d.fixo) html += `<button data-remover="${id}">🗑 Desmontar</button>`;
    html += '</div>';
    return [`${ICONES[b.type] || ''} ${d.nome}${MELHORIA[b.type] && nivelDe(b) > 1 ? ' · nv ' + nivelDe(b) : ''}`, html];
  }

  hangarHTML(h) {
    const s = this.s, p = this.me, sim = this.sim;
    const bots = Object.values(s.bots || {}).filter(b => b.h === h.id);
    const EST = { casa: 'no hangar', ir: 'a caminho', trab: 'trabalhando', volta: 'voltando', casa_busca: 'procurando' };
    let html = `<div class="sec">Drones (${bots.length}/${sim.MAX_BOTS_HANGAR})</div>`;
    for (const bot of bots) {
      const d = BOTS[bot.tipo];
      const aberto = this.botAberto === bot.id;
      html += `<div class="cartao" data-bot="${bot.id}"><div class="ic">${d.icone}</div><div class="tx"><b>${d.nome}</b><small>${EST[bot.est] || bot.est} · 🔋 ${Math.round(bot.bat)}%${bot.filtro ? ' · só ' + nomeItem(bot.filtro) : ''}</small>
        <small>⚡${bot.lv.vel} 📦${bot.lv.carga} 📡${bot.lv.alcance} 🔋${bot.lv.bateria}</small></div><button data-bot-abrir="${bot.id}">${aberto ? '▲' : '⬆'}</button></div>`;
      if (aberto) {
        for (const [k, a] of Object.entries(BOT_ATTRS)) {
          const L = bot.lv[k], cost = botUpgradeCost(L);
          html += `<div class="cartao" style="margin-left:14px"><div class="tx"><b>${a.nome} ${'★'.repeat(L)}${'☆'.repeat(MAX_NIVEL - L)}</b><small>${a.desc}</small>${cost ? this.custoHTML(cost) : '<small>Máximo!</small>'}</div>${cost ? `<button data-bot-up="${bot.id}:${k}" ${sim.canPay(s, p, cost) ? '' : 'disabled'}>⬆</button>` : ''}</div>`;
        }
        if (bot.tipo === 'coletor') {
          const op = ['', 'ferro_min', 'cobre_min', 'quartzo', 'gelo', 'carbono', 'biomassa', 'cristal'];
          html += '<div class="abas" style="margin-left:14px">' + op.map(k => `<button data-bot-filtro="${bot.id}:${k}" class="${(bot.filtro || '') === k ? 'ativo' : ''}">${k ? nomeItem(k) : 'Qualquer'}</button>`).join('') + '</div>';
        }
      }
    }
    if (bots.length < sim.MAX_BOTS_HANGAR) {
      html += '<div class="sec">Fabricar drone</div>';
      for (const [k, d] of Object.entries(BOTS)) {
        html += `<div class="cartao"><div class="ic">${d.icone}</div><div class="tx"><b>${d.nome}</b><small>${d.desc}</small>${this.custoHTML(d.cost)}</div><button data-bot-criar="${k}" ${sim.canPay(s, p, d.cost) ? '' : 'disabled'}>Fazer</button></div>`;
      }
    }
    return html;
  }

  // ------------------------------------------------------------ cliques nos painéis
  async cliquePainel(e) {
    const t = e.target.closest('[data-aba],[data-construir],[data-craft],[data-item],[data-usar],[data-jogar],[data-voltar],[data-pesquisar],[data-qual],[data-sair],[data-copiar],[data-receita],[data-tirar],[data-pegar],[data-por],[data-cabo-de],[data-cortar],[data-cortar-modo],[data-filtro],[data-girar],[data-ligar],[data-remover],[data-pet-adotar],[data-pet-nome],[data-pet-up],[data-bot-abrir],[data-bot-up],[data-bot-filtro],[data-bot-criar],[data-melhorar]');
    if (!t) return;
    const ds = t.dataset, act = this.d.act, a = this.d.audio;
    a.play('clique');
    const id = this.painelArg;
    const longe = async (fn) => {
      const r = await fn();
      if (r?.msg === 'Chegue mais perto.') {
        const b = this.s.b[id];
        if (b) { const c = this.d.sim.bCenter(b); this.G.irPara(c.x, c.z, fn); this.aviso('Indo até lá…'); }
      }
      return r;
    };
    if (ds.aba) { const [k, v] = ds.aba.split(':'); this.aba[k] = v; }
    else if (ds.construir) { this.d.startBuild(ds.construir); return; }
    else if (ds.craft) { const [r, n] = ds.craft.split(':'); const res = await act({ k: 'craft', r, n: +n }); if (res.ok) this.aviso(`Fabricando ×${res.n}`); }
    else if (ds.item) this.usarItem = ds.item;
    else if (ds.voltar) this.usarItem = null;
    else if (ds.usar) { const r = await act({ k: 'eat', item: ds.usar }); if (r.ok) this.aviso('Hmm.', 'ganho'); }
    else if (ds.jogar) await act({ k: 'drop', item: ds.jogar, n: 1 });
    else if (ds.pesquisar) { const r = await act({ k: 'research', tech: ds.pesquisar }); if (r.ok) a.play('pesquisa'); }
    else if (ds.qual) this.d.onQuality(ds.qual);
    else if (ds.sair) this.d.sair();
    else if (ds.copiar) { try { await navigator.clipboard.writeText(ds.copiar); this.aviso('Link copiado!', 'ganho'); } catch { this.aviso(ds.copiar); } }
    else if (ds.receita) await act({ k: 'recipe', id, r: ds.receita });
    else if (ds.tirar) await longe(() => act({ k: 'take', id, item: ds.tirar }));
    else if (ds.pegar) { const r = await longe(() => act({ k: 'take', id })); if (r?.ok && Object.keys(r.got || {}).length) this.aviso(Object.entries(r.got).map(([k, n]) => `+${n} ${nomeItem(k)}`).join('  '), 'ganho'); }
    else if (ds.por) await longe(() => act({ k: 'put', id, item: ds.por, n: 99 }));
    else if (ds.cortar) {
      const [ca, cb] = ds.cortar.split(':').map(Number);
      this.G.cortarCabo({ a: ca, b: cb }).then(() => { if (this.painel === 'construcao') this.abrirConstrucao(id); });
      return;
    }
    else if (ds.cortarModo) { this.d.setMode('cut'); this.fecharPainel(true); return; }
    else if (ds.caboDe) { this.d.setMode('cable'); this.G.cableFrom = +ds.caboDe; this.fecharPainel(false); $('painel').classList.add('oculto'); this.painel = null; return; }
    else if (ds.girar) await act({ k: 'rot', id: +ds.girar });
    else if (ds.petAdotar) { const r = await act({ k: 'pet_adotar' }); if (r.ok) a.play('conquista'); }
    else if (ds.petNome) { const n = prompt('Nome do seu Lumi:', this.s.pets?.[this.G.sess.myId]?.nome || 'Lumi'); if (n) await act({ k: 'pet_nome', nome: n }); }
    else if (ds.petUp) { const r = await act({ k: 'pet_up', attr: ds.petUp }); if (r.ok) { a.play('pesquisa'); this.aviso('Lumi ficou mais forte!', 'ganho'); } }
    else if (ds.botAbrir) this.botAberto = this.botAberto === +ds.botAbrir ? null : +ds.botAbrir;
    else if (ds.melhorar) { const r = await act({ k: 'melhorar', id: +ds.melhorar }); if (r.ok) { a.play('pesquisa'); this.aviso(r.nv ? `Melhorada para o nível ${r.nv}!` : 'Construção melhorada!', 'ganho'); this.G.R?.fx?.('construir', this.sim.bCenter(this.s.b[+ds.melhorar]).x, this.sim.bCenter(this.s.b[+ds.melhorar]).z); } }
    else if (ds.botUp) { const [bid, attr] = ds.botUp.split(':'); const r = await act({ k: 'bot_up', id: +bid, attr }); if (r.ok) a.play('pesquisa'); }
    else if (ds.filtro !== undefined) await act({ k: 'filtro', id, item: ds.filtro || null });
    else if (ds.botFiltro) { const [bid, item] = ds.botFiltro.split(':'); await act({ k: 'bot_filtro', id: +bid, item: item || null }); }
    else if (ds.botCriar) { const r = await act({ k: 'bot_criar', h: id, tipo: ds.botCriar }); if (r.ok) { a.play('construir'); this.aviso('Drone pronto!', 'ganho'); } }
    else if (ds.ligar) await act({ k: 'toggle', id: +ds.ligar });
    else if (ds.remover) {
      if (!t.dataset.conf) { t.dataset.conf = '1'; t.textContent = 'Confirmar?'; this.segurando = true; setTimeout(() => (this.segurando = false), 2500); return; }
      this.segurando = false;
      const b = this.s.b[+ds.remover];
      const r = await act({ k: 'rm', id: +ds.remover });
      if (r.ok) { a.play('remover'); if (b) { const c = this.d.sim.bCenter(b); this.G.R.fx('remover', c.x, c.z); } this.fecharPainel(true); return; }
    }
    this.render(true);
  }
}

// terraformação se aproxima de 100% sem nunca chegar: o planeta sempre pode melhorar
function terraPct(t) { return Math.min(99.9, t || 0).toFixed(1); } // gerarMeta soma 3% do que falta: nunca chega a 100
function escapar(t) { return String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
