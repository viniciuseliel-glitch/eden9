// Definições puras do jogo (itens, construções, receitas, tecnologias, missões).
// Energia: potência em kW, energia em kJ (kW·s). Tempo em segundos de jogo.

export const WORLD_SIZE = 160;
export const SIM_DT = 0.1;
export const DAY_SECONDS = 480;       // um dia completo
export const CABLE_RANGE = 10;        // alcance do cabo (células)
export const POLE_RANGE = 14;         // alcance do cabo saindo de um poste
export const REACH = 4.2;             // alcance das mãos do jogador
export const BELT_SPEED = 1.6;        // células/s
export const BELT_GAP = 0.34;         // espaço mínimo entre itens na esteira

export const ITEMS = {
  ferro_min:  { nome: 'Minério de ferro', cor: '#b5643c', cat: 'bruto' },
  cobre_min:  { nome: 'Minério de cobre', cor: '#3fb58e', cat: 'bruto' },
  quartzo:    { nome: 'Quartzo', cor: '#e8e2ff', cat: 'bruto' },
  gelo:       { nome: 'Gelo', cor: '#9fe3ff', cat: 'bruto' },
  carbono:    { nome: 'Carbono', cor: '#3a3a44', cat: 'bruto' },
  biomassa:   { nome: 'Biomassa', cor: '#6fd15a', cat: 'bruto' },
  cristal:    { nome: 'Cristal silente', cor: '#d66bff', cat: 'bruto' },
  ferro:      { nome: 'Barra de ferro', cor: '#a7adb8', cat: 'refinado' },
  cobre:      { nome: 'Barra de cobre', cor: '#e08a4a', cat: 'refinado' },
  silicio:    { nome: 'Silício', cor: '#7c8cff', cat: 'refinado' },
  agua:       { nome: 'Água', cor: '#3aa8ff', cat: 'refinado' },
  aco:        { nome: 'Aço', cor: '#6f7f99', cat: 'refinado' },
  placa:      { nome: 'Placa', cor: '#c9ced8', cat: 'peça' },
  fio:        { nome: 'Fio de cobre', cor: '#ff9d4d', cat: 'peça' },
  engrenagem: { nome: 'Engrenagem', cor: '#9aa0a8', cat: 'peça' },
  circuito:   { nome: 'Circuito', cor: '#41d67a', cat: 'peça' },
  motor:      { nome: 'Motor', cor: '#ffcf4a', cat: 'peça' },
  racao:      { nome: 'Ração', cor: '#d8b26a', cat: 'comida', comida: 35 },
  batata:     { nome: 'Batata-rubra', cor: '#c4573f', cat: 'comida', comida: 25 },
  frutavidro: { nome: 'Fruta-vidro', cor: '#8ff5ff', cat: 'comida', comida: 15, agua: 25 },
  sem_batata: { nome: 'Semente de batata-rubra', cor: '#a8553a', cat: 'semente', cultura: 'batata' },
  sem_alga:   { nome: 'Esporo de alga-luz', cor: '#5fffc8', cat: 'semente', cultura: 'alga' },
  sem_fruta:  { nome: 'Semente de fruta-vidro', cor: '#7fe8ff', cat: 'semente', cultura: 'fruta' },
  medkit:     { nome: 'Kit médico', cor: '#ff5a6a', cat: 'peça' },
  ovo_lumi:   { nome: 'Ovo de Lumi', cor: '#7ff7ff', cat: 'especial' },
};

export const CROPS = {
  batata: { nome: 'Batata-rubra', tempo: 80, colheita: { batata: 4, sem_batata: 2 }, cor: '#d4583c' },
  alga:   { nome: 'Alga-luz', tempo: 70, colheita: { biomassa: 6, sem_alga: 2 }, cor: '#4dffc3', o2: true },
  fruta:  { nome: 'Fruta-vidro', tempo: 120, colheita: { frutavidro: 4, sem_fruta: 2 }, cor: '#8ff5ff' },
};

// Jazidas se esgotam: cada célula tem uma quantidade (300 a 800, fixa pela semente). Esgotada, não dá mais para
// coletar à mão nem com drone; uma perfuratriz em cima ainda tira o resíduo, devagar (JAZIDA_RESIDUO da velocidade),
// para o jogo nunca travar.
export const JAZIDA_MIN = 300, JAZIDA_MAX = 800, JAZIDA_RESIDUO = 0.2;
export function capJazida(seed, i) {
  let h = (Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(seed | 0, 0xc2b2ae35)) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0; h = Math.imul(h, 0x27d4eb2f) >>> 0; h = (h ^ (h >>> 15)) >>> 0;
  return JAZIDA_MIN + Math.round((h % 1000) / 1000 * (JAZIDA_MAX - JAZIDA_MIN));
}

// Recursos do chão (jazidas). id → item gerado
export const DEPOSITS = {
  1: { id: 'ferro', item: 'ferro_min', nome: 'Jazida de ferro', cor: '#a2512e' },
  2: { id: 'cobre', item: 'cobre_min', nome: 'Jazida de cobre', cor: '#2f9c78' },
  3: { id: 'quartzo', item: 'quartzo', nome: 'Veio de quartzo', cor: '#d8d0f5' },
  4: { id: 'gelo', item: 'gelo', nome: 'Placa de gelo', cor: '#bfeeff' },
  5: { id: 'carbono', item: 'carbono', nome: 'Camada de carbono', cor: '#2a2a30' },
  6: { id: 'cristal', item: 'cristal', nome: 'Geodo silente', cor: '#b54dff' },
  7: { id: 'fenda', item: null, nome: 'Fenda geotérmica', cor: '#ff6a2a' },
};

// Receitas: in/out em quantidades, t = segundos
export const RECIPES = {
  // fundição (escolhida automaticamente pela entrada)
  f_ferro:   { maq: 'fundicao', nome: 'Barra de ferro', in: { ferro_min: 1 }, out: { ferro: 1 }, t: 2.5 },
  f_cobre:   { maq: 'fundicao', nome: 'Barra de cobre', in: { cobre_min: 1 }, out: { cobre: 1 }, t: 2.5 },
  f_silicio: { maq: 'fundicao', nome: 'Silício', in: { quartzo: 1 }, out: { silicio: 1 }, t: 3 },
  f_aco:     { maq: 'fundicao', nome: 'Aço', in: { ferro: 2, carbono: 1 }, out: { aco: 1 }, t: 5, tech: 'aco' },
  // purificador
  p_agua:    { maq: 'purificador', nome: 'Água', in: { gelo: 1 }, out: { agua: 2 }, t: 3 },
  // montadora (escolhida pelo jogador) — também valem para fabricar à mão (mao: true)
  m_placa:   { maq: 'montadora', nome: 'Placa', in: { ferro: 2 }, out: { placa: 1 }, t: 2, mao: true },
  m_fio:     { maq: 'montadora', nome: 'Fio de cobre', in: { cobre: 1 }, out: { fio: 2 }, t: 1.5, mao: true },
  m_engren:  { maq: 'montadora', nome: 'Engrenagem', in: { ferro: 2 }, out: { engrenagem: 1 }, t: 2, mao: true },
  m_circ:    { maq: 'montadora', nome: 'Circuito', in: { fio: 3, placa: 1, silicio: 1 }, out: { circuito: 1 }, t: 4, mao: true },
  m_motor:   { maq: 'montadora', nome: 'Motor', in: { engrenagem: 2, aco: 1, fio: 4 }, out: { motor: 1 }, t: 6, tech: 'motor' },
  m_racao:   { maq: 'montadora', nome: 'Ração', in: { biomassa: 3, agua: 1 }, out: { racao: 2 }, t: 4, mao: true },
  m_medkit:  { maq: 'montadora', nome: 'Kit médico', in: { biomassa: 4, agua: 2, placa: 1 }, out: { medkit: 1 }, t: 6, mao: true },
};

// Construções. w×h células. power: >0 gera, <0 consome (kW). conn: tem conector de cabo.
export const BUILDINGS = {
  capsula:     { nome: 'Cápsula de fuga', w: 2, h: 2, cat: 'base', conn: true, power: 0, cost: {}, fixo: true,
                 desc: 'Seu abrigo. Recicla um pouco de ar (reserva limitada) e guarda itens.' },
  solar:       { nome: 'Painel solar', w: 2, h: 2, cat: 'energia', conn: true, power: 4, cost: { placa: 3, silicio: 2, fio: 2 },
                 desc: 'Gera até 4 kW com sol forte. Nada à noite.' },
  turbina:     { nome: 'Turbina eólica', w: 1, h: 1, cat: 'energia', conn: true, power: 3.5, cost: { placa: 6, engrenagem: 5, fio: 4 }, tech: 'turbina',
                 desc: 'Gera com o vento, dia e noite.' },
  gerador_bio: { nome: 'Gerador a biomassa', w: 2, h: 2, cat: 'energia', conn: true, power: 9, cost: { placa: 8, engrenagem: 4, cobre: 6 }, tech: 'gerador_bio',
                 desc: 'Queima biomassa ou carbono: 9 kW sob demanda.' },
  geotermico:  { nome: 'Gerador geotérmico', w: 2, h: 2, cat: 'energia', conn: true, power: 25, cost: { aco: 20, motor: 4, circuito: 10 }, tech: 'geotermico', sobre: 7,
                 desc: '25 kW constantes. Precisa ficar sobre uma fenda geotérmica.' },
  bateria:     { nome: 'Bateria', w: 1, h: 1, cat: 'energia', conn: true, power: 0, cap: 600, cost: { placa: 4, fio: 3, circuito: 1 },
                 desc: 'Guarda 600 kJ. Segura a base durante a noite.' },
  poste:       { nome: 'Poste de energia', w: 1, h: 1, cat: 'energia', conn: true, power: 0, cost: { ferro: 2, fio: 1 },
                 desc: 'Leva cabos mais longe (alcance 14).' },
  oxigenador:  { nome: 'Oxigenador', w: 2, h: 2, cat: 'vida', conn: true, power: -2, raioO2: 8, cost: { placa: 6, circuito: 2, fio: 2 },
                 desc: 'Cria uma bolha de ar respirável (raio 8) enquanto tem energia.' },
  aquecedor:   { nome: 'Aquecedor', w: 1, h: 1, cat: 'vida', conn: true, power: -1.5, raioCalor: 6, cost: { placa: 3, cobre: 4, fio: 2 },
                 desc: 'Esquenta ao redor (raio 6). Liga sozinho quando esfria.' },
  habitat:     { nome: 'Habitat', w: 3, h: 3, cat: 'vida', conn: true, power: -3, raioO2: 10, raioCalor: 8, cost: { placa: 40, silicio: 10, circuito: 10 },
                 desc: 'Casa de verdade: ar, calor e cura rápida enquanto você está dentro.' },
  lampada:     { nome: 'Lâmpada', w: 1, h: 1, cat: 'vida', conn: true, power: -0.3, cost: { ferro: 1, fio: 1, silicio: 1 },
                 desc: 'Ilumina a noite. Plantas perto dela crescem no escuro.' },
  canteiro:    { nome: 'Canteiro hidropônico', w: 2, h: 2, cat: 'cultivo', conn: true, power: -0.5, cost: { placa: 4, fio: 2 },
                 desc: 'Planta sementes. Precisa de água e luz (sol ou lâmpada).' },
  purificador: { nome: 'Purificador', w: 2, h: 2, cat: 'producao', conn: true, power: -1.5, cost: { placa: 5, fio: 3, circuito: 1 },
                 desc: 'Derrete gelo e filtra: 1 gelo → 2 água.' },
  perfuratriz: { nome: 'Perfuratriz', w: 2, h: 2, cat: 'producao', conn: true, power: -3, cost: { placa: 4, engrenagem: 3, circuito: 1 },
                 desc: 'Sobre uma jazida, extrai minério e solta na frente (seta).' },
  fundicao:    { nome: 'Fundição', w: 2, h: 2, cat: 'producao', conn: true, power: -4, cost: { ferro: 6, placa: 4 },
                 desc: 'Funde minério em barras. Recebe pela esteira e solta na frente.' },
  montadora:   { nome: 'Montadora', w: 2, h: 2, cat: 'producao', conn: true, power: -5, cost: { placa: 6, engrenagem: 4, circuito: 2 },
                 desc: 'Monta peças pela receita escolhida.' },
  esteira:     { nome: 'Esteira', w: 1, h: 1, cat: 'logistica', conn: false, power: 0, cost: { ferro: 1 }, arrastar: true,
                 desc: 'Leva itens na direção da seta. Arraste para fazer várias.' },
  divisor:     { nome: 'Divisor de esteira', w: 1, h: 1, cat: 'logistica', conn: false, power: 0, cost: { ferro: 3, engrenagem: 1 },
                 desc: 'Recebe itens de uma esteira e reparte entre frente, esquerda e direita, alternando.' },
  descarregador: { nome: 'Descarregador', w: 1, h: 1, cat: 'logistica', conn: false, power: 0, cost: { ferro: 4, engrenagem: 2 },
                 desc: 'Tira itens do armazém, cápsula ou máquina atrás dele e põe na esteira ou máquina da frente. Toque nele para escolher um filtro.' },
  armazem:     { nome: 'Armazém', w: 2, h: 2, cat: 'logistica', conn: false, power: 0, capacidade: 600, cost: { ferro: 6, placa: 2 },
                 desc: 'Guarda 600 itens. Recebe de esteiras. Construções usam o que está nele.' },
  hangar:      { nome: 'Hangar de drones', w: 2, h: 2, cat: 'logistica', conn: true, power: -2, capacidade: 200, cost: { placa: 12, circuito: 4, engrenagem: 6 },
                 desc: 'Base de até 3 drones ajudantes. Recarrega as baterias deles e guarda o que trazem.' },
  laboratorio: { nome: 'Laboratório', w: 2, h: 2, cat: 'pesquisa', conn: true, power: -3, cost: { placa: 12, circuito: 6, silicio: 6 },
                 desc: 'Transforma circuitos em dados de pesquisa.' },
  antena:      { nome: 'Antena de longo alcance', w: 3, h: 3, cat: 'pesquisa', conn: true, power: -60, cost: { aco: 80, circuito: 50, motor: 20, silicio: 40 }, tech: 'antena',
                 desc: 'Fala com a Arca Meridiana. Precisa de 60 kW.' },
};

export const BUILD_CATS = [
  { id: 'energia', nome: 'Energia', icone: '⚡' },
  { id: 'vida', nome: 'Vida', icone: '🫁' },
  { id: 'cultivo', nome: 'Cultivo', icone: '🌱' },
  { id: 'producao', nome: 'Produção', icone: '⚙️' },
  { id: 'logistica', nome: 'Logística', icone: '📦' },
  { id: 'pesquisa', nome: 'Pesquisa', icone: '📡' },
];

// O que já começa liberado
export const START_UNLOCKED = ['solar', 'poste', 'oxigenador'];

export const START_INV = {
  placa: 16, fio: 20, circuito: 4, silicio: 4, ferro: 10, racao: 4, agua: 6, sem_batata: 3, medkit: 1,
};

// Tecnologias (custo em dados de pesquisa)
export const TECHS = {
  turbina:      { nome: 'Turbinas eólicas', custo: 20, libera: ['turbina'], desc: 'Energia que não depende do sol.' },
  gerador_bio:  { nome: 'Combustão de biomassa', custo: 25, libera: ['gerador_bio'], desc: 'Energia sob demanda queimando plantas.' },
  perfura2:     { nome: 'Brocas de diamante', custo: 40, desc: 'Perfuratrizes 60% mais rápidas.' },
  esteira2:     { nome: 'Esteiras magnéticas', custo: 35, desc: 'Esteiras 60% mais rápidas.' },
  aco:          { nome: 'Metalurgia do aço', custo: 50, desc: 'Fundição faz aço (2 ferro + 1 carbono).' },
  motor:        { nome: 'Motores', custo: 50, req: ['aco'], desc: 'Montadora faz motores.' },
  bateria2:     { nome: 'Células densas', custo: 45, desc: 'Baterias guardam o dobro.' },
  solar2:       { nome: 'Fotovoltaica silente', custo: 70, req: ['solar_base'], desc: 'Painéis 50% mais fortes, mesmo com poeira.' },
  geotermico:   { nome: 'Geotermia', custo: 90, req: ['aco', 'motor'], libera: ['geotermico'], desc: 'Energia enorme das fendas.' },
  antena:       { nome: 'Comunicação orbital', custo: 100, req: ['motor'], libera: ['antena'], desc: 'O caminho até a Arca.' },
};
// tech "virtual" sempre pronta (para requisitos)
export const ALWAYS_TECH = ['solar_base'];

// Missões: o jogo verifica `objetivo` no estado. recompensa libera construções/itens/dados.
export const MISSIONS = [
  { id: 'm1', dica: 'Toque em 🏗 Construir → ⚡ Energia → Painel solar → Colocar. Toque no chão para posicionar e ✓ para confirmar.', titulo: 'Primeira luz', texto: 'Construa um Painel solar perto da cápsula.',
    obj: { tipo: 'construir', id: 'solar', n: 1 },
    falaInicio: 'Bom dia, Kai. A cápsula caiu, a nave não. O reciclador de ar está morrendo. Vamos começar pelo sol.',
    falaFim: 'Painel no chão. Agora ele precisa estar ligado a algo útil.',
    recompensa: {} },
  { id: 'm2', dica: 'Construa o Oxigenador (aba 🫁 Vida). Depois 🔌 Cabo: toque no painel e em seguida no oxigenador.', titulo: 'Ar para respirar', texto: 'Construa um Oxigenador e ligue-o ao painel com um CABO.',
    obj: { tipo: 'energizado', id: 'oxigenador', n: 1 },
    falaInicio: 'Use a ferramenta Cabo: toque no painel, depois no oxigenador. Eletricidade é só um caminho até lá.',
    falaFim: 'Sinto o ar. Bom, você sente. Eu só finjo, mas com muita convicção.',
    recompensa: { libera: ['fundicao', 'perfuratriz', 'bateria'], itens: { placa: 6, engrenagem: 4 } } },
  { id: 'm3', dica: 'Ande até as rochas avermelhadas e toque nelas (ou segure ⛏ Coletar).', titulo: 'Mãos sujas', texto: 'Colete 12 minérios de ferro (toque nas rochas avermelhadas).',
    obj: { tipo: 'coletar', item: 'ferro_min', n: 12 },
    falaInicio: 'Ferro. Este planeta está cheio dele, enferrujando ao sol há milhões de anos.',
    falaFim: 'Agora uma fundição transforma isso em algo que preste.',
    recompensa: { libera: ['esteira', 'armazem', 'divisor', 'descarregador'] } },
  { id: 'm4', dica: 'Coloque a Fundição, ligue com cabo e ponha o minério nela (toque na fundição → Colocar da mochila). Ou: perfuratriz na jazida → esteiras → fundição.', titulo: 'Fogo controlado', texto: 'Produza 15 barras de ferro numa Fundição.',
    obj: { tipo: 'produzir', item: 'ferro', n: 15 },
    falaInicio: 'Fundição ligada, minério dentro, barra saindo. Esteiras e uma perfuratriz fazem isso por você.',
    falaFim: 'Uma fábrica. Pequena. Feia. Linda.',
    recompensa: { libera: ['canteiro', 'purificador', 'lampada'], itens: { sem_alga: 2 } } },
  { id: 'm5', dica: 'Canteiro + cabo. Coloque semente e água nele. Gelo → Purificador → água. Precisa de sol ou de uma lâmpada perto.', titulo: 'Raízes', texto: 'Colha 3 vezes num Canteiro hidropônico.',
    obj: { tipo: 'colher', n: 3 },
    falaInicio: 'A ração acaba. Canteiro, água e luz. Gelo vira água no purificador.',
    falaFim: 'Comida que você mesma(o) plantou. A Arca teria orgulho.',
    recompensa: { libera: ['aquecedor', 'montadora'], itens: { sem_fruta: 2, ovo_lumi: 1 } } },
  { id: 'm6', dica: 'Bateria (aba ⚡ Energia) + 🔌 Cabo até a rede. De dia ela carrega; à noite mantém o oxigenador ligado. No frio, fique perto da cápsula ou de um aquecedor.', titulo: 'A primeira noite', texto: 'Construa uma Bateria e ligue-a à rede para atravessar a noite.',
    obj: { tipo: 'energizado', id: 'bateria', n: 1 },
    falaInicio: 'A noite aqui é longa e fria. Baterias guardam o sol de hoje para o escuro.',
    falaFim: 'Você viu? As plantas brilham. Este lugar não está morto.',
    recompensa: { libera: ['laboratorio', 'hangar'] } },
  { id: 'm7', dica: 'Montadora: escolha a receita Placa e alimente com barras de ferro (esteira ou à mão). Dica: um Descarregador 📤 encostado na fundição passa as barras direto para a montadora.', titulo: 'Linha de montagem', texto: 'Produza 20 Placas numa Montadora.',
    obj: { tipo: 'produzir', item: 'placa', n: 20 },
    falaInicio: 'Montadora: escolha a receita, alimente pela esteira, colha peças.',
    falaFim: 'Agora podemos pensar em vez de só sobreviver.',
    recompensa: { dados: 10 } },
  { id: 'm8', dica: 'Siga o brilho roxo no horizonte. Chegue perto do monólito.', titulo: 'Ecos', texto: 'Visite uma ruína dos Silentes (procure o monólito brilhante).',
    obj: { tipo: 'ruinas', n: 1 },
    falaInicio: 'Há estruturas no horizonte. Não são naturais. E não são nossas.',
    falaFim: 'Escrita. Alguém viveu aqui. Os dados ajudam na pesquisa.',
    recompensa: { dados: 15 } },
  { id: 'm9', titulo: 'Ciência', texto: 'Pesquise qualquer tecnologia no Laboratório.',
    obj: { tipo: 'pesquisas', n: 1 },
    falaInicio: 'Circuitos viram dados no laboratório. Dados viram futuro.',
    falaFim: 'Cada descoberta me deixa um pouco menos preocupada.',
    recompensa: { itens: { circuito: 6 } } },
  { id: 'm10', titulo: 'Rede elétrica', texto: 'Gere 30 kW ao mesmo tempo numa rede.',
    obj: { tipo: 'geracao', n: 30 },
    falaInicio: 'Precisamos de muito mais energia. Turbinas, biomassa, tudo.',
    falaFim: '30 kW. O monólito mais próximo… acabou de pulsar.',
    recompensa: { libera: ['habitat'] } },
  { id: 'm11', titulo: 'O Sinal', texto: 'Visite 3 ruínas dos Silentes.',
    obj: { tipo: 'ruinas', n: 3 },
    falaInicio: 'Eles respondem à nossa energia. Quero entender por quê.',
    falaFim: 'Eles não morreram. Eles dormem. Como os nossos colonos.',
    recompensa: { dados: 30 } },
  { id: 'm12', titulo: 'Tempestade', texto: 'Sobreviva a uma tempestade de poeira.',
    obj: { tipo: 'tempestades', n: 1 },
    falaInicio: 'Pressão caindo. Tempestades cortam o solar. Baterias cheias, por favor.',
    falaFim: 'Passou. A base aguentou. Você aguentou.',
    recompensa: { itens: { motor: 2 } } },
  { id: 'm13', titulo: 'Aço', texto: 'Produza 40 de aço.',
    obj: { tipo: 'produzir', item: 'aco', n: 40 },
    falaInicio: 'Para alcançar a órbita precisamos de algo mais forte que ferro.',
    falaFim: 'Com isso dá para construir uma antena de verdade.',
    recompensa: { dados: 40 } },
  { id: 'm14', titulo: 'A Ponte', texto: 'Construa e energize a Antena de longo alcance.',
    obj: { tipo: 'energizado', id: 'antena', n: 1 },
    falaInicio: 'A Arca está lá em cima. 4.000 pessoas dormindo. Vamos chamá-las.',
    falaFim: 'Conexão estabelecida. Arca Meridiana responde. Kai… eles vão acordar.',
    recompensa: { dados: 50, colonos: 40 } },
];

// Depois da história principal o jogo NÃO acaba: metas infinitas, cada vez maiores, acordam os
// colonos da Arca (COLONOS_TOTAL) e depois seguem terraformando o planeta para sempre.
export const COLONOS_TOTAL = 4000;
// Ato II: colonos acordados fazem pedidos (metade das metas, depois do 1º grupo acordar)
export const COLONOS_NOMES = ['Iara', 'Bento', 'Moana', 'Teo', 'Lúcia', 'Ravi', 'Dandara', 'Otto', 'Nalu', 'Caetano', 'Yuki', 'Benedita', 'Joaquim', 'Aiyra', 'Severino', 'Mei'];
export const PEDIDOS = {
  produzir: [
    'A oficina parou por falta disso. Sem pressa… mas com um pouco de pressa.',
    'Quero montar um telescópio para ver a Terra. Preciso de material.',
    'Os habitats novos estão quase prontos, falta só isso.',
    'Prometi às crianças um parquinho. Prometi cedo demais.',
    'A Arca precisa de reparos no casco antes da próxima tempestade.',
  ],
  construir: [
    'A base está crescendo mais rápido que a gente. Precisamos de espaço.',
    'Sonhei com uma base enorme brilhando à noite. Vamos fazer o sonho valer?',
    'Mais gente acordando, mais coisa para construir. Simples assim.',
  ],
  geracao: [
    'As luzes piscam quando todo mundo liga o aquecedor. Dá para resolver?',
    'O hospital não pode ficar no escuro nem um segundo.',
    'Quero ligar o forno à noite sem apagar meio planeta.',
  ],
  colher: [
    'A cozinha comunitária vai servir um banquete. Faltam ingredientes.',
    'As crianças nunca provaram fruta-vidro. Isso precisa mudar.',
    'Estamos acordando gente faminta. 200 anos de sono abrem o apetite.',
  ],
  pesquisas: [
    'Achei umas anotações dos Silentes que não entendo. Vamos pesquisar?',
    'A ciência é o que nos trouxe até aqui. Não vamos parar agora.',
  ],
};

export const AGRADECIMENTOS = [
  'Obrigado! Você não faz ideia do quanto isso ajudou.',
  'Perfeito. Vou contar para todo mundo que foi você.',
  'Eu sabia que podia contar com você. Bom, eu esperava.',
  'Valeu! Te devo uma batata-rubra. Das grandes.',
  'Isso! Agora sim dá para trabalhar.',
  'As crianças vão fazer um desenho para você. Prepare a parede.',
];

export const META_FALAS = [
  'Mais uma cápsula desceu. Os colonos estão olhando para o céu roxo sem acreditar.',
  'A Arca pediu mais. Ela sempre pede mais. Eu gosto disso nela.',
  'Uma criança perguntou se as plantas que brilham mordem. Eu disse que só às vezes.',
  'Os Silentes estão mais quietos desde que chegamos. Quietos demais?',
  'Cada meta cumprida aqui embaixo é uma cama de criossono a menos lá em cima.',
  'O planeta está mudando. O ar perto da base tem um pouco mais de oxigênio a cada dia.',
  'Recebi uma mensagem da Arca: "obrigado". Só isso. Guardei.',
  'Encontraram sementes da Terra no porão da Arca. A fruta-vidro vai ter concorrência.',
  'A engenheira-chefe acordou e já reclamou do jeito que você passa os cabos. Bom sinal.',
  'Os colonos batizaram a planície de "Praça Kai". Não fui eu que sugeri. Talvez um pouco.',
  'Primeiro casamento do planeta: debaixo de uma lanterna-de-raiz. Os Silentes não reclamaram.',
  'Um grupo quer explorar a tundra. Eu disse que lá faz frio. Eles disseram "é por isso".',
  'Pedido da Arca: mais luz na base à noite. Crianças têm medo do brilho roxo no horizonte.',
  'O médico da colônia acordou. Ele quer saber quem anda comendo batata crua.',
  'Hoje os colonos fizeram uma corrida em volta da cápsula. A cápsula ganhou, ela não se mexe.',
  'Alguém plantou uma fruta-vidro no telhado de um habitat. Está crescendo. Ninguém sabe como.',
  'Os drones ganharam nomes. O coletor agora se chama Teimoso. Combina.',
  'Um colono jura que viu um Lumi selvagem. Vou fingir que não sei de nada.',
  'Estamos tirando mais oxigênio do planeta do que a Arca jamais produziu. A Arca está com ciúme.',
  'Um velho astrônomo acordou e chorou olhando as duas luas. Disse que valeu os 200 anos de sono.',
];
// VESTA ao amanhecer (a partir do 3º dia), uma por manhã, em ordem
export const VESTA_MANHA = [
  'Bom dia. Sobrevivemos a mais uma noite. Eu contei cada minuto, por hábito.',
  'O vento mudou de direção esta noite. Turbinas vão gostar.',
  'Medi a temperatura do solo: está subindo meio grau por semana perto da base. Somos nós.',
  'Uma lanterna-de-raiz floresceu do lado da cápsula. Acho que ela gosta da nossa luz.',
  'Lembrete amigável: comida não cresce sozinha. Bom, aqui cresce. Mas precisa de água.',
  'Ouvi algo nas ruínas esta noite. Provavelmente o vento. Provavelmente.',
  'A estrela vizinha está calma hoje. Bom dia para construir longe de casa.',
  'Se a fábrica parece bagunçada, está ótima. Fábrica arrumada é fábrica parada.',
  'Os sensores da Arca dizem que o planeta tem uma estação seca chegando. Daqui a uns 300 anos.',
  'Eu andei pensando: se os Silentes dormem com o planeta, será que sonham com a gente?',
  'Mais um dia. A Arca não diz, mas está orgulhosa.',
  'Dica de quem não tem pernas: esteiras economizam muitas caminhadas.',
  'Choveu poeira de cristal na tundra esta noite. Parecia neve. Não era neve.',
  'Os sensores captaram um pulso vindo do subsolo. Uma batida. Depois nada. Igual a um coração.',
  'Bom dia. Se a fábrica estiver parada, me pergunte por quê. Eu sempre sei. Quase sempre.',
  'O Lumi dormiu encostado no aquecedor. Eu não tenho câmeras de fofura, mas se tivesse…',
  'Hoje faz um ano-padrão da partida da Terra. Lá, alguém ainda olha para cá. Acho.',
  'As ruínas brilharam mais forte quando você ligou a última máquina. Coincidência é uma palavra bonita.',
];
export const RUIN_LOGS = [
  'Fragmento 1 — "Plantamos a luz nas raízes. A noite deixou de ter medo."',
  'Fragmento 2 — "O céu trouxe o metal que cai. Construímos torres para ouvi-lo."',
  'Fragmento 3 — "O planeta respira devagar. Um fôlego a cada mil anos."',
  'Fragmento 4 — "Decidimos dormir com ele. Quem vier, acorde-nos com cuidado."',
  'Fragmento 5 — "As pedras roxas guardam o que fomos. Não as queime."',
  'Fragmento 6 — "Se você lê isto, sua energia já nos tocou."',
  'Fragmento 7 — "Éramos muitos. Somos um. O jardim é nosso corpo."',
  'Fragmento 8 — "A estrela vizinha mente. A poeira vem quando ela grita."',
  'Fragmento 9 — "Medimos o tempo pelo crescer dos cristais. Um palmo, uma geração."',
  'Fragmento 10 — "Os que não quiseram dormir partiram nas torres. Nunca ouvimos resposta."',
  'Fragmento 11 — "Deixamos o ar guardado no gelo. Respirem devagar, como nós."',
  'Fragmento 12 — "Não somos ruínas. Somos sementes esperando a estação certa."',
];

// ------------------------------------------------------------------ ajudantes: drones e pet
export const BOTS = {
  coletor:    { nome: 'Drone coletor', icone: '🛸', desc: 'Coleta minério e plantas perto do hangar e traz para casa.', cost: { placa: 4, circuito: 2, engrenagem: 2 } },
  entregador: { nome: 'Drone entregador', icone: '📦', desc: 'Abastece máquinas com o estoque da base e recolhe o que elas produzem.', cost: { placa: 5, circuito: 3, engrenagem: 3 } },
  jardineiro: { nome: 'Drone jardineiro', icone: '🌿', desc: 'Rega e semeia os canteiros e recolhe a colheita.', cost: { placa: 4, circuito: 2, fio: 4 } },
};
export const BOT_ATTRS = {
  vel:     { nome: 'Velocidade', desc: 'voa e trabalha mais rápido' },
  carga:   { nome: 'Carga', desc: 'leva mais itens por viagem' },
  alcance: { nome: 'Alcance', desc: 'trabalha mais longe do hangar' },
  bateria: { nome: 'Bateria', desc: 'voa mais tempo sem voltar' },
};
export const PET_ATTRS = {
  luz:   { nome: 'Brilho', desc: 'ilumina mais à noite' },
  faro:  { nome: 'Faro', desc: 'acha itens com mais frequência (e cristais no nível 3+)' },
  calor: { nome: 'Calor', desc: 'aquece você no frio' },
};
export const MAX_NIVEL = 5;
// custo para subir do nível L para L+1
export function botUpgradeCost(L) {
  return [null, { circuito: 2, placa: 4 }, { circuito: 4, silicio: 4 }, { circuito: 6, aco: 4 }, { circuito: 8, cristal: 2 }][L] || null;
}
export function petUpgradeCost(L) {
  return [null, { biomassa: 6, batata: 2 }, { biomassa: 10, frutavidro: 3 }, { biomassa: 14, frutavidro: 4, cristal: 1 }, { biomassa: 20, frutavidro: 6, cristal: 3 }][L] || null;
}

// Melhoria das construções (nível 1 a 5): o que cada nível dá, por tipo.
//  vel = trabalha mais rápido · ger = gera mais · cap = guarda mais · raio = alcance maior
export const MELHORIA = {
  solar: 'ger', turbina: 'ger', gerador_bio: 'ger', geotermico: 'ger',
  bateria: 'cap', armazem: 'cap',
  oxigenador: 'raio', aquecedor: 'raio', habitat: 'raio',
  perfuratriz: 'vel', fundicao: 'vel', montadora: 'vel', purificador: 'vel', canteiro: 'vel', laboratorio: 'vel',
};
export const MELHORIA_TXT = { vel: 'velocidade', ger: 'geração', cap: 'capacidade', raio: 'alcance' };
const MELHORIA_PASSO = { vel: 0.4, ger: 0.35, cap: 0.5, raio: 0.15 };
export function nivelDe(b) { return (b && b.nv) || 1; }
// multiplicador do efeito principal (1 no nível 1)
export function nivelMul(b) { const t = b && MELHORIA[b.type]; return t ? 1 + MELHORIA_PASSO[t] * (nivelDe(b) - 1) : 1; }
// máquinas melhoradas gastam um pouco mais de energia (mas produzem bem mais por kW)
export function nivelConsumo(b) { const t = b && MELHORIA[b.type]; return t === 'vel' || t === 'raio' ? 1 + 0.2 * (nivelDe(b) - 1) : 1; }
// custo para subir do nível L para L+1: o custo da construção × L, + circuitos; aço do 3 em diante; motor no 4 e no 5
export function melhoriaCusto(type, L) {
  const d = BUILDINGS[type];
  if (!d || !MELHORIA[type] || L >= MAX_NIVEL) return null;
  const c = {};
  for (const k in d.cost) c[k] = d.cost[k] * L;
  c.circuito = (c.circuito || 0) + 2 * L;
  if (L >= 2) c.aco = (c.aco || 0) + 4 * (L - 1);
  if (L >= 3) c.motor = (c.motor || 0) + (L - 2);
  return c;
}

export const ACHIEVEMENTS = [
  { id: 'a_cabo10', nome: 'Eletricista', desc: 'Lance 10 cabos.' },
  { id: 'a_noite3', nome: 'Notívago', desc: 'Sobreviva 3 noites.' },
  { id: 'a_100kw', nome: 'Usina', desc: 'Gere 100 kW numa rede.' },
  { id: 'a_colheita20', nome: 'Jardineiro de Éden', desc: 'Colha 20 vezes.' },
  { id: 'a_esteira50', nome: 'Rio de metal', desc: 'Tenha 50 esteiras.' },
  { id: 'a_ruinas', nome: 'Arqueólogo', desc: 'Visite todas as ruínas.' },
  { id: 'a_drones', nome: 'Enxame', desc: 'Tenha 6 drones.' },
  { id: 'a_pet5', nome: 'Melhor amigo', desc: 'Leve um atributo do pet ao nível 5.' },
  { id: 'a_divisor5', nome: 'Engenharia de tráfego', desc: 'Tenha 5 divisores de esteira.' },
  { id: 'a_placa1000', nome: 'Indústria pesada', desc: 'Produza 1000 placas.' },
  { id: 'a_metas10', nome: 'Colônia em marcha', desc: 'Cumpra 10 metas da Arca.' },
  { id: 'a_pedidos10', nome: 'Vizinho querido', desc: 'Atenda 10 pedidos dos colonos.' },
  { id: 'a_colonos1000', nome: 'Cidade', desc: 'Acorde 1000 colonos.' },
  { id: 'a_colonos4000', nome: 'A Arca está vazia', desc: 'Acorde todos os colonos.' },
  { id: 'a_metas50', nome: 'Lenda de Éden', desc: 'Cumpra 50 metas da Arca.' },
  { id: 'a_terra50', nome: 'Jardim de um planeta', desc: 'Leve a terraformação a 50%.' },
  { id: 'a_melhoria1', nome: 'Mão na graxa', desc: 'Melhore uma construção pela primeira vez.' },
  { id: 'a_nivel5', nome: 'Obra-prima', desc: 'Leve uma construção ao nível 5.' },
];
