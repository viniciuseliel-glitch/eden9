// Colonos acordados andando pela base: só visual (não estão na simulação). Quantos aparecem cresce com
// state.colonos (metas infinitas), limitado pela qualidade. Cada um passeia entre pontos perto de habitats,
// da cápsula e de lâmpadas, para de vez em quando e às vezes "trabalha" (animação de construir) perto de máquinas.
// Determinístico por colono (semente pelo índice), para todos verem gente parecida no mesmo planeta.
import { BUILDINGS } from '../data.js';
import * as sim from '../sim/index.js';
import { U } from './common.js';
import { createCharacter } from './personagem.js';

const MAX_Q = { baixa: 2, media: 5, alta: 10 };
const CORES = ['#7fd1ff', '#ff9f6b', '#b7f07a', '#e7a3ff', '#ffd36b', '#6bffd8', '#ff7aa8', '#c0c8ff', '#9be15d', '#ffb86b', '#73e0ff', '#f5f5a0'];
const LUGARES = { habitat: 1, capsula: 1, lampada: 0.6, armazem: 0.5, laboratorio: 0.8, montadora: 0.7, fundicao: 0.6, canteiro: 0.7, hangar: 0.5 };
const TRABALHO = { laboratorio: 1, montadora: 1, fundicao: 1, canteiro: 1, hangar: 1 };

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function createColonos(world, scene, quality = 'media') {
  let q = quality;
  const list = [];
  const ST = { speed: 0, rot: 0, moving: false, health: 100, o2: 100, heat: 100, acao: null, dark: false, t: 0 };
  let pontos = [], pontosT = 0;

  function quantos(state) {
    const c = state.colonos || 0;
    if (c <= 0) return 0;
    return Math.min(MAX_Q[q] ?? 7, 1 + Math.floor(c / 60));
  }

  function atualizaPontos(state) {
    pontos = [];
    for (const b of Object.values(state.b)) {
      const w = LUGARES[b.type];
      if (!w) continue;
      const d = BUILDINGS[b.type];
      pontos.push({ x: b.x + d.w / 2, z: b.y + d.h / 2, r: Math.max(d.w, d.h) / 2 + 1.2, w, trab: !!TRABALHO[b.type] });
    }
  }

  function escolher(c, state) {
    if (!pontos.length) return;
    let tot = 0; for (const p of pontos) tot += p.w;
    let r = c.rnd() * tot, alvo = pontos[0];
    for (const p of pontos) { r -= p.w; if (r <= 0) { alvo = p; break; } }
    for (let k = 0; k < 8; k++) {
      const a = c.rnd() * Math.PI * 2, d = alvo.r + c.rnd() * 2.5;
      const x = alvo.x + Math.cos(a) * d, z = alvo.z + Math.sin(a) * d;
      if (sim.walkable(state, world, x, z)) { c.tx = x; c.tz = z; c.trabAlvo = alvo.trab ? alvo : null; return; }
    }
  }

  function novo(i, state) {
    const rnd = rng(9173 + i * 7919);
    const C = createCharacter({ cor: CORES[i % CORES.length], isMe: false, quality: q === 'alta' ? 'media' : 'baixa' });
    scene.add(C.group);
    // nasce num ponto livre ao lado da cápsula (descendo da nave)
    const cap = Object.values(state.b).find(b => b.type === 'capsula');
    const cx = cap ? cap.x + 1 : world.spawn.x, cz = cap ? cap.y + 1 : world.spawn.z;
    let x0 = cx, z0 = cz;
    for (let k = 0; k < 20; k++) {
      const a = rnd() * Math.PI * 2, d = 2.2 + rnd() * 2.5;
      if (sim.walkable(state, world, cx + Math.cos(a) * d, cz + Math.sin(a) * d)) { x0 = cx + Math.cos(a) * d; z0 = cz + Math.sin(a) * d; break; }
    }
    const c = { C, rnd, x: x0, z: z0, tx: x0, tz: z0, rot: rnd() * 6.28, espera: rnd() * 3, acao: null, trabAlvo: null, vel: 1.1 + rnd() * 0.6 };
    escolher(c, state);
    return c;
  }

  function update(state, env, dt, camera = null) {
    const LONGE2 = (q === 'alta' ? 60 : 42) ** 2; // além disso (neblina) não desenha nem anima
    pontosT -= dt;
    if (pontosT <= 0) { pontosT = 2; atualizaPontos(state); }
    const n = quantos(state);
    while (list.length < n) list.push(novo(list.length, state));
    while (list.length > n) { const c = list.pop(); scene.remove(c.C.group); c.C.dispose(); }
    const t = U.uTime.value;
    for (const c of list) {
      let moving = false, speed = 0;
      if (c.espera > 0) {
        c.espera -= dt;
        if (c.espera <= 0) { c.acao = null; escolher(c, state); }
      } else {
        const dx = c.tx - c.x, dz = c.tz - c.z, d = Math.hypot(dx, dz);
        if (d < 0.15) {
          // chegou: às vezes trabalha virado para a máquina, senão só fica um pouco
          if (c.trabAlvo && c.rnd() < 0.6) { c.acao = 'construir'; c.rot = Math.atan2(c.trabAlvo.x - c.x, c.trabAlvo.z - c.z); c.espera = 3 + c.rnd() * 5; }
          else c.espera = 1.5 + c.rnd() * 5;
        } else {
          const v = Math.min(d, c.vel * dt);
          const nx = c.x + dx / d * v, nz = c.z + dz / d * v;
          if (sim.walkable(state, world, nx, nz) || !sim.walkable(state, world, c.x, c.z)) { c.x = nx; c.z = nz; moving = true; speed = c.vel; c.rot = Math.atan2(dx, dz); }
          else { c.espera = 0.5; } // bloqueado (construíram algo no caminho): escolhe outro destino
        }
      }
      c.C.group.position.set(c.x, world.heightAt(c.x, c.z), c.z);
      const longe = camera && (camera.position.x - c.x) ** 2 + (camera.position.z - c.z) ** 2 > LONGE2;
      c.C.group.visible = !longe;
      if (longe) continue;
      ST.speed = speed; ST.rot = c.rot; ST.moving = moving; ST.acao = moving ? null : c.acao;
      ST.dark = env.glow > 0.25; ST.t = t;
      c.C.update(dt, ST);
    }
  }

  function setQuality(nq) { q = nq; }
  return { update, setQuality, get count() { return list.length; } };
}
