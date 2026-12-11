# ÉDEN-9 — guia do projeto (para pessoas e agentes)

Jogo de **sobrevivência + fábrica MULTIPLAYER** num planeta procedural desconhecido. Roda no navegador (PC e celular),
publicado no GitHub Pages e **instalável** (PWA: botão "Instalar" no menu inicial).

- Repositório: `viniciuseliel-glitch/eden9` → https://viniciuseliel-glitch.github.io/eden9/
- Plano e backlog: `PROGRESSO.md` (sempre atualizar). História/design: `DESIGN.md`.
- Agentes: `.claude/agents/eden-*.md` na pasta CLAUDE (o `eden-planejador` coordena).

## Decisões fixas
- **Sem build**: HTML + CSS + ES modules. three.js **0.160** por import map (CDN unpkg). Nenhuma outra dependência.
- **Tudo procedural**: terreno, modelos (geometrias three.js), texturas (canvas) e sons (Web Audio). Sem arquivos de arte externos.
- **Simulação separada da renderização**: `js/sim/*` não importa three.js. Estado do jogo é um objeto JSON serializável (`state`) salvo em `localStorage` (`eden9-save-v1`).
- **Grade**: o mundo é uma grade de `WORLD_SIZE`×`WORLD_SIZE` células (1 unidade = 1 célula). Construções ocupam células; cabos ligam construções (não células).
- **Celular primeiro**: tudo jogável só com toque (joystick virtual, toque para interagir, pinça para zoom). Níveis de qualidade `baixa/média/alta` (sombras, bloom, nº de luzes, densidade de plantas) com escolha automática.
- Texto do jogo em **português do Brasil**.
- **O jogo é contínuo: nunca ter um "final" que encerra o jogo** (pedido do usuário). Depois do roteiro vêm metas infinitas (`gerarMeta` em `sim/story.js`).
- Ajudantes: drones (`sim/bots.js`, construção `hangar`) e pet Lumi, com upgrades até o nível 5.
- Jazidas se esgotam: `s.jz[célula]` = quanto já foi tirado; `capJazida(seed, i)` (data.js) dá 300–800; use `depositoEm`/`jazidaResto`/`extrair` (core.js), nunca `world.deposit` direto para saber se dá para coletar. Perfuratriz em jazida esgotada rende `JAZIDA_RESIDUO` (o jogo nunca trava).
- Construções também melhoram até o nível 5 (`b.nv`; tabela `MELHORIA`, `nivelMul`, `nivelConsumo`, `melhoriaCusto` em `data.js`; ação `melhorar`).

## Multiplayer (pedido do usuário: servidor no minipc)
- **Servidor autoritativo no minipc**: serviço `eden9` em `/opt/eden9` (Node 20), PeerJS com ID fixo `eden9-srv-q8m2tz` via node-datachannel (mesmo esquema do `nucleo-ar`, sem abrir porta). Instalar: `bash servidor/instalar-minipc.sh`.
- **Planetas persistentes**: cada planeta tem um código (o público é `EDEN`) e uma semente; salvo em `/opt/eden9/dados/<CODIGO>.json`. Todos no mesmo planeta dividem a base (co-op); cada jogador tem seu corpo, barras de sobrevivência e inventário (`state.players[id]`), identificado por um id aleatório guardado no navegador.
- **Mesma simulação nos dois lados**: `js/sim/*`, `data.js`, `world.js`, `noise.js` rodam no navegador e no servidor (o instalador copia). Ações do jogador viram `{t:'a', a:{k:...}}` → servidor aplica com `applyAction` e repassa a todos; cada cliente aplica as ações confirmadas no seu estado local e recebe um snapshot completo a cada ~4 s para corrigir desvios. Movimento: cliente manda a própria posição a 10 Hz; servidor repassa posições de todos.
- **Modo offline de reserva**: sem servidor, o mesmo `LocalSession` roda a simulação no navegador e salva no `localStorage`.
- Especialista: `eden-rede`.

## Arquitetura (js/)
| Arquivo | Função |
|---|---|
| `main.js` | inicialização, laço principal, liga tudo |
| `data.js` | definições: itens, construções, receitas, tecnologias, missões (dados puros) |
| `noise.js` | ruído (simplex 2D) + PRNG com semente |
| `world.js` | gera o planeta pela semente: altura, biomas, jazidas, flora, ruínas |
| `sim/core.js` | estado, ticks, inventário, construir/desmontar |
| `sim/power.js` | redes elétricas (componentes ligados por cabo), geração/consumo/baterias |
| `sim/factory.js` | máquinas, esteiras, receitas, armazenamento |
| `sim/survival.js` | O₂, fome, sede, saúde, frio, clima |
| `sim/story.js` | missões, metas infinitas, diário da IA VESTA, ruínas |
| `sim/bots.js` | drones (coletor, entregador, jardineiro) e pet Lumi, upgrades |
| `render/scene.js` | renderer, câmera, céu, sol/lua, ciclo dia-noite, neblina, pós-processamento |
| `render/terrain.js` | malha do terreno, água/gelo, rochas |
| `render/flora.js` | vegetação alienígena instanciada, bioluminescência, plantações |
| `render/buildings.js` | modelos procedurais das construções + animações + luzes |
| `render/cables.js` | cabos com catenária (física de corda simples) |
| `render/fx.js` | partículas (poeira, vapor, faíscas), itens nas esteiras |
| `player.js` | personagem, movimento, colisão, lanterna |
| `input.js` | teclado/mouse/toque |
| `ui.js` | HUD, menus, construção, inventário, diário, tutorial |
| `audio.js` | sons e ambiente sintetizados |
| `save.js` | salvar/carregar/exportar (modo offline) |
| `net.js` | sessões: `LocalSession` (offline) e `RemoteSession` (PeerJS → minipc) |
| `servidor/` | server.js, rede.js (PeerJS↔node-datachannel), instalador, serviço systemd, teste |

## Testar
- Servidor local: `python -m http.server 5630 -d eden9` → http://localhost:5630 (config `eden9` em `.claude/launch.json`).
- `?debug` mostra fps e libera `window.__eden` (state, sim, render). `?seed=123` força a semente. `?novo` ignora o save.
- Testes (sem navegador): `node tests/sim.test.mjs`, `node tests/bots.test.mjs`, `node tests/metas.test.mjs`, `node tests/divisor.test.mjs`, `node tests/ruinas.test.mjs`, `node tests/nascer.test.mjs`, `node tests/melhoria.test.mjs`, `node tests/fluxo.test.mjs`, `node tests/estado.test.mjs`, `node tests/jazida.test.mjs`, `node servidor/teste.mjs`; ritmo/economia: `node tests/economia.mjs` (~30 s).
- Várias abas no mesmo planeta: `?debug&auto=online&pid=ana&nome=Ana` (pid troca a identidade só para teste).

## Regras para agentes
- Nunca quebrar saves antigos sem migração em `save.js` (campo `state.v`).
- Mudou simulação → rodar `node eden9/tests/sim.test.mjs`.
- Mudou visual → testar no navegador (PC e 375×812) e conferir console sem erros e fps.
- Publicar = `git push` na `main` (Pages serve a raiz). Subir `CACHE` em `sw.js` a cada publicação.
