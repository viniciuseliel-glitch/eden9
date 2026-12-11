# ÉDEN-9 — progresso

Prazo do usuário: continuar até **sexta 2026-12-11 às 07:00**. Retomada automática: tarefa agendada `eden9-continuar` (de hora em hora; pula se `eden9/.sessao-ativa` tiver menos de 45 min).
Pedido extra do usuário (2026-12-10 23h): **o servidor deve rodar no minipc e o jogo deve ser multiplayer.**
Formato: `- [ ] (agente) tarefa — como saber que ficou pronto`. `[x]` feito (com evidência), `[!]` travado (com motivo).

## Feito
- [x] (eden-planejador) CLAUDE.md, DESIGN.md, agentes `eden-*` (+ `eden-rede` para multiplayer)
- [x] (eden-mundo) `js/noise.js`, `js/world.js` — teste: mesma semente = mesmo mundo; ferro/cobre/quartzo/gelo perto do início em 6 sementes; geração ~60 ms
- [x] (eden-evolucao) `js/data.js` (itens, culturas, receitas, 20 construções, 10 techs, 14 missões, diários, conquistas)
- [x] (eden-fabrica) simulação `js/sim/` (core, power, factory, survival, story, index) — `node tests/sim.test.mjs` 32 ok (energia por cabo, apagão, baterias, perfuratriz→esteira→fundição, O₂, desmontar devolve, determinismo após serializar, tick 0.02 ms)
- [x] (eden-rede) servidor `servidor/` (planetas.js, server.js, rede.js, eden9.service, instalar-minipc.sh, teste.mjs 8 ok) — **instalado no minipc**: `systemctl is-active eden9` = active, log "no ar como eden9-srv-q8m2tz"
- [x] (eden-rede) cliente `js/net.js` (RemoteSession PeerJS + LocalSession offline)
- [x] (eden-mobile) `index.html`, `css/style.css`, `js/main.js` (movimento, câmera, toque/joystick/pinça, construir, cabos, coletar), `js/ui.js` (HUD, painéis), `manifest.webmanifest`, `sw.js`, ícones (`tools/gerar-icones.mjs`)

## Em andamento
- [ ] (eden-graficos) `js/render/*` com o contrato `createRenderer(canvas, world, {quality})` → `update/pick/toScreen/fx/setQuality/resize/info` (subagente trabalhando). Convenção de câmera usada no main.js: câmera fica em jogador + (sin(yaw), cos(yaw))·dist, olhando para o jogador; "frente" do joystick = (-sin yaw, -cos yaw).
- [ ] (eden-audio) `js/audio.js` (subagente)

## Pendente
- [ ] (eden-qa) testar no navegador: offline completo (missões 1–4) e online com duas abas no planeta EDEN (ver o outro jogador andando, construção aparecendo para os dois)
- [ ] (eden-publicacao) `gh repo create viniciuseliel-glitch/eden9 --public --source . --push` + Pages na main + conferir 200. O usuário JÁ AUTORIZOU.
- [ ] (eden-rede) snapshot a cada 3 s manda o estado inteiro: trocar por deltas quando passar de ~100 KB
- [ ] (eden-mobile) tutorial visual (setas indicando onde tocar nas 3 primeiras missões)
- [ ] (eden-graficos) auroras, tempestade visual forte, mais detalhes nas plantações
- [ ] (eden-evolucao) simular a economia (tempo até cada missão) e ajustar custos
- [ ] (eden-historia) mais diários, falas da VESTA reagindo a eventos (noite, apagão, primeira morte), Ato II
- [ ] (eden-fabrica) divisor/filtro de esteira, descarregador de armazém, esteira subterrânea

## Registro
- 2026-12-10 ~22h: início; limite de uso atingido depois de data.js/world.js.
- 2026-12-10 23:20–23:40: usuário pediu multiplayer com servidor no minipc. Simulação + servidor + cliente escritos; servidor instalado e no ar no minipc. Gráficos e áudio delegados a subagentes.
