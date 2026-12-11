# ÉDEN-9 — documento de design

## Premissa
Ano 2391. A nave-colônia **Arca Meridiana** levava 4.000 colonos em criossono para Éden-9, catalogado como
"planeta jardim". Algo no sistema arrancou a nave da órbita. Você, **engenheira(o) de manutenção Kai Reyes**,
acorda numa cápsula de fuga caída. A nave ainda está em órbita, avariada, com os colonos dormindo — e com o
suporte de vida falhando aos poucos.

Sua companheira é **VESTA**, a IA da cápsula (voz calma, um pouco irônica, cada vez mais "humana").

O planeta não é um jardim: é um mundo de dia curto, noites geladas, flora bioluminescente e **ruínas de uma
civilização que sumiu** (os *Silentes*). Os monólitos deles reagem à energia que você produz.

## Arcos da história (missões)
1. **Respirar** — consertar a cápsula, ligar o primeiro painel solar, montar o oxigenador. (tutorial)
2. **Raízes** — estufa, primeiras colheitas, água do gelo. Sobreviver à primeira noite fria.
3. **Engrenagens** — mineração automática, fundição, esteiras: a fábrica começa.
4. **O Sinal** — um monólito pulsa quando a rede passa de 50 kW. Diários dos Silentes.
5. **Tempestade** — tempestades de poeira cortam o solar; baterias e geradores salvam a base.
6. **A Ponte** — construir a Antena de Longo Alcance e o Elevador de Carga para acordar e descer os colonos.
7. **Éden** (contínuo) — **o jogo nunca acaba** (pedido do usuário). Depois da Antena, metas infinitas geradas
   (encomendas da Arca, expansão, energia, colheitas, pesquisa) acordam os 4.000 colonos aos poucos e depois seguem
   aumentando a terraformação (que se aproxima de 100% sem nunca chegar). Novos atos podem ser adicionados, mas sem tela de fim.

Cada missão dá recompensas (projetos novos, itens) e uma fala da VESTA. Ruínas espalhadas dão **fragmentos de
diário** (lore) e **pontos de pesquisa**.

## Laço principal (por que é viciante)
- **Curto (segundos)**: coletar à mão, ver números subindo, máquina ligando com luz e som.
- **Médio (minutos)**: completar missão → desbloquear máquina → automatizar o que era chato.
- **Longo (horas)**: árvore de tecnologia, base crescendo, energia escalando, mistério dos Silentes, final.
- Feedback forte: brilho, partículas, sons, contadores "+3 ferro", conquistas, o mundo muda à noite.
- Pressão leve e justa: O₂ e comida caem devagar; a noite esfria; tempestades avisam antes.

## Ajudantes (pedido do usuário: bots e pets com upgrades)
- **Hangar de drones** (liberado na missão 6): até 3 drones por hangar, recarrega as baterias deles e guarda o que trazem.
  - Drone **coletor**: coleta minério/plantas no alcance do hangar (filtro opcional por recurso).
  - Drone **entregador**: abastece máquinas com o estoque da base e recolhe a produção.
  - Drone **jardineiro**: rega, semeia e colhe os canteiros.
  - Upgrades 1→5: velocidade, carga, alcance, bateria (circuito + placa/silício/aço/cristal).
- **Pet Lumi** (ovo na recompensa da missão 5 ou achado no pântano): segue o dono, fareja itens, aquece no frio e brilha
  à noite. Upgrades 1→5: brilho, faro, calor (biomassa, batata, fruta-vidro, cristal). Cada jogador tem o seu.

## Sobrevivência
| Barra | Cai por | Recupera |
|---|---|---|
| O₂ | sempre fora do habitat | dentro do raio de um Oxigenador ligado, tanques de O₂ |
| Comida | tempo | comer ração/colheitas (inventário) |
| Água | tempo | água (do gelo derretido / extrator) |
| Calor | noite, tempestade | perto de aquecedor/habitat ligado, de dia |
| Saúde | quando qualquer barra zera | descanso no habitat, kit médico |

Morrer: você acorda na cápsula, perde parte do inventário carregado (a base fica).

## Energia
- Construções elétricas têm **conectores**. O jogador liga com **cabos** (ferramenta Cabo: toque A → toque B).
- Alcance máximo do cabo: 10 células (poste de energia estende a rede).
- Cada rede = componente conexo. Geração vs consumo; sobra carrega baterias; falta descarrega; sem bateria
  → **apagão parcial** (máquinas trabalham proporcionalmente e as luzes piscam).
- Geradores: Painel solar (só de dia, cai com poeira), Turbina eólica (vento varia), Gerador a biomassa
  (queima biomassa), Gerador geotérmico (sobre fendas), Reator de cristal (final).

## Fábrica
- Recursos: ferro, cobre, silício, gelo, carbono, biomassa, cristal-silente (raro).
- Perfuratriz em jazida → produz minério e empurra para a esteira/armazém à frente.
- Esteiras levam itens; máquinas puxam da esteira que aponta para elas e empurram para a da frente.
- Fundição (minério → barra), Montadora (barras → peças), Refinaria, etc. Receitas em `data.js`.
- Armazém guarda tudo e o jogador retira/deposita.

## Plantações
- Canteiro hidropônico (precisa de água + luz: sol ou lâmpada de cultivo).
- Culturas: batata-marciana (comida rápida), alga-luz (O₂ + biomassa), fruta-vidro (comida+água), fungo-âmbar (noite).
- Crescimento visível em estágios, plantas balançam ao vento e brilham à noite.

## Visual
- Câmera em 3/4 de cima, zoom e rotação. Ciclo dia/noite de ~8 min reais.
- Sol com sombras, céu com gradiente, duas luas, estrelas, auroras ocasionais. Flora alienígena emite luz à noite.
- Máquinas com luzes de status (verde/âmbar/vermelho), fumaça/vapor, lâmpadas que iluminam a base à noite.
- Cabos pendem em catenária e balançam com o vento.
