// Ponto único da simulação: tick fixo + reexportações.
import { SIM_DT } from '../data.js';
import { powerTick } from './power.js';
import { factoryTick } from './factory.js';
import { survivalTick, weatherTick, nightCounter } from './survival.js';
import { storyTick } from './story.js';
import { botsTick, criarBot, upgradeBot, adotarPet, upgradePet, removerBotsDoHangar, ensureHelpers } from './bots.js';
import { HOOKS } from './core.js';
Object.assign(HOOKS, { criarBot, upgradeBot, adotarPet, upgradePet, removerHangar: removerBotsDoHangar });

export * from './core.js';
export { satOf, netStats, batteryCap, wantsPower, outCount, fluxoCabos } from './power.js';
export { frontCells } from './factory.js';
export { botSpeed, botCap, botRange, MAX_BOTS_HANGAR } from './bots.js';
export { missionProgress, currentMission, gerarMeta } from './story.js';

// regrow da flora cortada
function floraTick(s) {
  for (const k in s.floraCut) {
    const t = s.floraCut[k];
    if (t > 0 && s.time >= t) delete s.floraCut[k];
  }
}

export function step(s, world) {
  const dt = SIM_DT;
  s.time += dt;
  s.tick++;
  weatherTick(s, dt);
  powerTick(s, world, dt);
  factoryTick(s, world, dt);
  botsTick(s, world, dt);
  survivalTick(s, world, dt);
  if (s.tick % 10 === 0) { storyTick(s, world); nightCounter(s); }
  if (s.tick % 50 === 0) floraTick(s);
}
export { SIM_DT };
export { estadoConstrucao, tempoBateria } from './estado.js';
