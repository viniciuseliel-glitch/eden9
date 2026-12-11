# ÉDEN-9 — progresso

Prazo do usuário: continuar até **sexta 2026-12-11 às 07:00**. Retomada automática: tarefa agendada `eden9-continuar` (de hora em hora; pula se `eden9/.sessao-ativa` tiver menos de 45 min).
Pedidos do usuário que valem sempre:
- servidor no minipc + jogo multiplayer;
- **jogo contínuo, sem "final" que acabe o jogo**;
- agente para gráficos dos personagens e movimentos (`eden-personagens`);
- bots/pets que ajudam nas tarefas, com upgrades.
Formato: `- [ ] (agente) tarefa — como saber que ficou pronto`. `[x]` feito (com evidência), `[!]` travado (com motivo).

## No ar
- Site: https://viniciuseliel-glitch.github.io/eden9/ (repo viniciuseliel-glitch/eden9, Pages na main)
- Servidor: minipc, serviço `eden9` (/opt/eden9), PeerJS `eden9-srv-q8m2tz`, planeta público `EDEN`

## Feito
- [x] (eden-planejador) CLAUDE.md, DESIGN.md, agentes `eden-*` (+ `eden-rede`, `eden-personagens`)
- [x] (eden-mundo) noise.js, world.js — mesma semente = mesmo mundo; recursos perto do início em 6 sementes; ~60 ms
- [x] (eden-evolucao) data.js — 21 construções, 10 techs, 14 missões com dicas, drones/pet/upgrades, conquistas
- [x] (eden-fabrica) sim/ — `node tests/sim.test.mjs` 32 ok
- [x] (eden-historia) metas infinitas depois da missão 14 (sem fim; colonos 0→4000, depois terraformação assintótica) — `node tests/metas.test.mjs` 300 metas seguidas ok; VESTA reage a noite/apagão/ar da cápsula
- [x] (eden-fabrica) drones (coletor, entregador, jardineiro) + hangar + pet Lumi com upgrades 1→5 — `node tests/bots.test.mjs` 22 ok
- [x] (eden-rede) servidor + cliente PeerJS — `node servidor/teste.mjs` 8 ok; instalado no minipc (active); testado no navegador com 2 abas no planeta EDEN: "2 on · 1ms", o outro jogador aparece e anda, construção de um aparece para o outro
- [x] (eden-graficos) js/render/* (céu, sol/luas, aurora, sombras, bloom, terreno, flora bioluminescente, plantações em estágios, 21 modelos, cabos em catenária, esteiras, partículas) — capturas em tests/capturas; 60 fps
- [x] (eden-audio) js/audio.js sintetizado
- [x] (eden-mobile) index.html, css, main.js, ui.js (HUD, painéis de construir/fabricar/mochila/pesquisa/diário/menu, hangar, pet), PWA (manifest, sw.js, ícones)
- [x] (eden-qa) navegador: missão 1 (painel pela UI) e 2 (cabo clicando nos dois prédios) completas; coleta com número flutuante; console sem erros
- [x] (eden-publicacao) repo público + GitHub Pages ativado
- [x] (eden-mobile) modo "Cortar fio" (pedido do usuário): barra do cabo Ligar/Cortar (tecla X), clique no fio corta (no toque: 1º marca em vermelho, 2º corta), painel da construção lista fios com ✂ — testado clicando no navegador, o cobre volta
- [x] (eden-graficos) gelo mais fosco/escuro, lanterna mais fraca, bloom recriado ao redimensionar
- [x] (eden-personagens) astronauta animado (personagem.js) integrado; ação coletar/construir vai pela rede (testado com 2 clientes headless no servidor do minipc)
- [x] (eden-graficos) drones e Lumi na cena (ajudantes-cena.js), luz do Lumi à noite; colonos acordados andando pela base (colonos.js)
- [x] (eden-historia) VESTA comenta cada manhã (VESTA_MANHA), 1º drone, 3 drones, Lumi, drone sem bateria; falas não repetem

- [x] (eden-rede) reconexão testada (headless no servidor do minipc): conexão derrubada volta em ~2,5 s; rede fora 6 s continua funcionando
- [x] (eden-graficos) tempestade jogável (névoa relativa à câmera), lâmpadas à noite conferidas, lanterna mais suave
- [x] (eden-mobile) seta-guia da missão; barra do cabo compacta no celular; corte de fio testado com toque; qualidade baixa sozinha se ficar < 28 fps por 6 s; animação de carregar ao pegar/guardar; caixa de Novidades; README com capturas

- [x] (eden-mobile) minimapa redondo que gira com a câmera (js/minimapa.js): biomas, construções, ruínas, alvo da missão, outros jogadores
- [x] (eden-evolucao) economia com jogador simulado (`node tests/economia.mjs`): Ato I ~2–2,4 h (era ~3 h), metas ~6 min no começo; m6 = construir e ligar bateria; terraformação nunca passa de 100%
- [x] (eden-fabrica) entregador deixa reserva de 12 itens na base; VESTA avisa canteiro sem água
- [x] (eden-fabrica) divisor de esteira 🔀 e descarregador 📤 com filtro — `node tests/divisor.test.mjs`
- [x] (eden-historia) +12 falas de metas, +6 manhãs da VESTA; diários dos Silentes em ordem de visita

## Em andamento

## Pendente
- [ ] (eden-mobile) testar num celular de verdade (no Chrome headless 375×812 com toque: 60 fps, falas embaixo, missão livre)
- [x] (eden-graficos) medido: na qualidade média (celular) 5 colonos = +32 draw calls (244 no total); na alta 10 colonos com sombra = +390 (PC aguenta). Colonos longe (neblina) não são desenhados nem animados. Merge só se um celular real sofrer
- [ ] (eden-rede) snapshot completo a cada 3 s: trocar por deltas quando passar de ~100 KB (medido: base de 175 construções = 28 KB; não é urgente)
- [x] (eden-historia) Ato II: metade das metas vira "Pedido de <colono>" com motivo (16 nomes, 16 motivos)
- [x] (eden-evolucao) +8 conquistas de longo prazo (10/50 metas, 10 pedidos, 1000/4000 colonos, terraformação 50%, 5 divisores, 1000 placas)
- [x] (eden-mobile) Diário mostra a produção da base por minuto (janela de 1 min)
- [x] (eden-historia/eden-mundo) +4 ruínas (12 no total) com fragmentos 9–12; geradas depois da flora com PRNG próprio, ≥45 células do início — `node tests/ruinas.test.mjs` confirma em 8 sementes que ruínas 1–8, flora e jazidas não mudam; testado no Chrome headless 375×812 (ruína acende, fala do fragmento aparece, console limpo) e online no EDEN
- [x] (eden-graficos) esteiras fazem curva nas quinas (itens seguem o arco)
- [x] (eden-fabrica) descarregador também liga máquina→máquina sem esteira (testado)

## Registro
- 2026-12-10 ~22h: início; limite de uso atingido depois de data.js/world.js.
- 2026-12-10 23:20–23:40: pedido de multiplayer com servidor no minipc. Simulação + servidor + cliente; servidor no ar.
- 2026-12-11 00:15–03:35: gráficos e áudio prontos (subagentes). Usuário pediu jogo sem final → metas infinitas. Pediu agente de personagens → criado e trabalhando. Pediu bots/pets com upgrades → drones e Lumi na simulação + painéis. Testado no navegador (offline e 2 abas online). Publicado no GitHub Pages; servidor atualizado no minipc.
- 2026-12-11 00:40–04:50: usuário pediu modo de remover fio → feito. Personagem novo, drones, Lumi e colonos na tela. Versões 0.2.1 → 0.3.1 publicadas; servidor reinstalado. Pausa por limite de uso ~01:30–04:20.
- 2026-12-11 04:50–05:00: minimapa (0.4.0), economia balanceada pelo subagente (0.4.1), reserva dos drones e aviso de água (0.4.2), divisor (0.5.0), descarregador (0.5.1). Servidor reinstalado a cada mudança de simulação; Pages conferido.
- 2026-12-11 05:00–05:15: esteiras com curva (0.5.2), Ato II com pedidos dos colonos (0.5.3) e agradecimento (0.5.8), +8 conquistas (0.5.5), colonos longe não desenhados (0.5.4), dica da m7 e seta na prévia (0.5.6–0.5.7), README com capturas novas. Testes: sim 32, bots 22, metas 300, divisor 4 casos, servidor 8; online com 2 clientes ok; site publicado conferido.
- 2026-12-11 06:12–06:35 (execução agendada): 4 ruínas novas dos Silentes + fragmentos 9–12 (0.6.0, cache v24), teste `tests/ruinas.test.mjs`. Testes: sim 32, bots 22, metas 300, servidor 8, ruínas ok. Servidor reinstalado no minipc (active, EDEN carregado); cliente online headless: 12 ruínas, ping 4 ms, sem erros. Obs.: o painel de navegador do app foi recusado nesta execução, testes feitos no Chrome headless (Playwright). Detalhe visto no celular (botão "Coletar" cobria o fim das falas) corrigido em 0.6.1: com o botão na tela as falas sobem (classe `com-acao`); conferido em 375×812, sem sobreposição.

Encerrado em 2026-12-11 07:12: prazo do usuário atingido
- 2026-12-11 08:20 (pedido do usuário: "melhorar o controle mobile e a posição do mapa" + "quadrados pretos na imagem"), 0.6.2: joystick flutuante (zona na metade de baixo à esquerda, a base aparece sob o dedo e acompanha quando o dedo passa da borda, curva suave de velocidade, toque curto na zona vale como toque no mundo); botão Coletar redondo 84 px; minimapa no canto de cima logo abaixo do relógio (energia passa para baixo dele; barra do cabo no celular ocupa o lugar do mapa). Quadrados pretos = NaN no shader da bolha de ar (pow de base negativa) espalhado pelo bloom; também corrigido pow(negativo) da aurora. Conferido em 375×812, 812×375 e 1280×720: 31 quadros seguidos sem pixel preto depois de ligar o oxigenador (antes 12 de 31 pretos).
- 2026-12-11 (pedido do usuário: "personagem nascendo preso nas instalações"), 0.6.3: nascer/renascer/voltar ao planeta usa `lugarLivre` (core.js): célula andável mais perto do ponto da cápsula que alcance ≥30 células livres (não cai em buraco cercado). Se alguém constrói em cima do jogador, ele anda livre até sair (cliente) e o servidor aceita a saída (até 6 u) quando a posição guardada está bloqueada. Teste novo `tests/nascer.test.mjs` (99 armazéns em volta da cápsula). Todos os testes ok; servidor reinstalado no minipc.
- 2026-12-11 (pedido do usuário: "adicione sistema de upgrade nas instalações"), 0.7.0: melhoria das construções nível 1→5 (`b.nv`). Máquinas (perfuratriz, fundição, montadora, purificador, canteiro, laboratório) +40% de velocidade por nível e +20% de consumo; geradores +35% de geração; bateria e armazém +50% de capacidade; oxigenador/aquecedor/habitat +15% de alcance. Custo = custo da construção × nível + 2 circuitos × nível; aço a partir do 3; motor no 4 e 5. Painel da construção com seção Melhoria (efeito atual → próximo e custo); marcas douradas na quina da base, uma por nível; a construção "pula" ao melhorar. Conquistas a_melhoria1 e a_nivel5. Teste novo `tests/melhoria.test.mjs` (fundição nv3 = 42 barras contra 24 no nv1). Todos os testes ok.
- 2026-12-11 (pedido do usuário: "melhorar o painel de construção e itens, ícones da fábrica não aparecem"), 0.7.1: causa = ícone do Fabricar era um div `.bola` que só tinha tamanho dentro de `.item` (no cartão ficava 0×0). Novo `js/icones.js`: ícones SVG desenhados por tipo de item (minério, cristal, gelo, barra, wafer, gota, placa, bobina, engrenagem, chip, motor, comida, semente, kit, ovo), cor do item, sem depender de emoji. Construir: número verde na aba com o que dá para construir agora, etiquetas (energia, tamanho, quantas na base), botão "Faltam itens", bloqueadas compactas no fim. Fabricar: entrada → saída com ícones, tempo, quantos tem, ×1/×5/×10. Mochila agrupada por tipo. Custos com ícone e "tem N" quando falta. Oxigenador sem o emoji 🫧 (não existe em Android antigo). Conferido em 375×812 e 1280×720 sem erros.
- 2026-12-11 (pedido do usuário: "energia deve correr pelo fio do lado correto" + "mais realismo e lógica"), 0.8.0: `fluxoCabos` (power.js) calcula o sentido em cada cabo — fontes = quem gera agora + baterias descarregando; consumidores = quem pede energia + baterias carregando; BFS a partir das fontes, ramo só pulsa se leva a um consumidor. Shader do cabo com atributo `iD` e pulso com cabeça e rastro. Novo `sim/estado.js`: `estadoConstrucao` diz por que cada construção parou (sem energia, energia fraca, saída cheia, falta insumo, sem receita, sem água/luz, fora da jazida/fenda, sem combustível, painel à noite/poeira, gerador sem cabo) e `tempoBateria` (dura/enche em X). Painel mostra o diagnóstico colorido; ícone de aviso flutua sobre as máquinas perto com problema (toque abre o painel). Testes novos `tests/fluxo.test.mjs` (7 casos: dia, bateria cheia, noite com bateria, nada consumindo) e `tests/estado.test.mjs` (12 casos).
- 2026-12-11 (pedido do usuário: "jazidas que esgotam"), 0.9.0: cada célula de jazida tem 300–800 (`capJazida`, fixo pela semente); `s.jz` guarda só o que foi tirado (save antigo = tudo cheio). Coleta à mão, drone coletor e perfuratriz tiram da célula (`extrair`); esgotada não dá mais para coletar à mão/drone e some do minimapa; as pedras encolhem em 4 degraus e somem. Perfuratriz recalcula o que vê quando uma célula acaba, VESTA avisa e o diagnóstico mostra "Jazida esgotada"; ela continua tirando o resíduo a 20% (o jogo contínuo nunca trava). Painel da perfuratriz mostra quanto resta. Seta da missão ignora jazidas esgotadas. Teste novo `tests/jazida.test.mjs` (13 casos). economia.mjs: Ato I sem travar (116–143 min); em ~3,5 h o jogador simulado esgota 25–30 células das ~1.800 do mundo.
