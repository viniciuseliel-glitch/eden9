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

## Em andamento
- [ ] (eden-personagens) `js/render/personagem.js` (astronauta novo com animações: andar/correr/coletar/construir/carregar/sem ar/frio/desmaiar) + `js/render/ajudantes.js` (modelos dos drones e do pet) — subagente trabalhando; depois INTEGRAR em players.js e desenhar s.bots e s.pets na cena (hoje os drones e o pet existem na simulação mas ainda NÃO aparecem na tela)

## Pendente
- [ ] (eden-graficos) integrar ajudantes.js: desenhar `state.bots` (posição x,z, est, carga, lv, bat) e `state.pets` (x,z,rot,mv,lv,feliz) com interpolação
- [ ] (eden-personagens) integrar personagem.js em players.js; passar `acao` ('coletar' quando o jogador coletou há <0.5 s, 'construir' ao confirmar construção)
- [ ] (eden-graficos) defeitos vistos: luz estourando em branco perto de lâmpadas à noite; placas de gelo grandes/claras demais; com o painel do navegador em tamanho emulado o bloom só pinta parte da tela (verificar em Chrome real redimensionando a janela)
- [ ] (eden-mobile) testar no celular de verdade (375×812) a 30+ fps no "baixa"; falas da VESTA não podem cobrir a missão
- [ ] (eden-rede) snapshot completo a cada 3 s: trocar por deltas quando passar de ~100 KB; reconexão automática testada derrubando a rede
- [ ] (eden-evolucao) simular economia (tempo até cada missão) e ajustar custos; ritmo das metas infinitas
- [ ] (eden-historia) mais diários dos Silentes, Ato II (colonos descendo, pedidos deles), falas da VESTA sobre drones e pet
- [ ] (eden-fabrica) divisor/filtro de esteira, esteira com curva visual, descarregador de armazém
- [ ] (eden-graficos) tempestade visual mais forte, colonos andando pela base depois de acordarem

## Registro
- 2026-12-10 ~22h: início; limite de uso atingido depois de data.js/world.js.
- 2026-12-10 23:20–23:40: pedido de multiplayer com servidor no minipc. Simulação + servidor + cliente; servidor no ar.
- 2026-12-11 00:15–03:35: gráficos e áudio prontos (subagentes). Usuário pediu jogo sem final → metas infinitas. Pediu agente de personagens → criado e trabalhando. Pediu bots/pets com upgrades → drones e Lumi na simulação + painéis. Testado no navegador (offline e 2 abas online). Publicado no GitHub Pages; servidor atualizado no minipc.
