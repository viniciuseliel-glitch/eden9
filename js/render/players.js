// Jogadores na cena: cada um é um astronauta de personagem.js (modelo com esqueleto e animações:
// andar/correr com IK, coletar, construir, carregar, sem ar, frio, desmaio). Aqui só sincroniza com o
// estado/ctx, mede a velocidade e registra a luz da mochila no pool de luzes.
// Convenção: o modelo olha para (sin rot, cos rot) → rot = Math.atan2(dx, dz). Quem gira é o update do personagem.
import * as THREE from 'three';
import { U, damp } from './common.js';
import { createCharacter } from './personagem.js';

export function createPlayers(world, scene, fx, quality = 'media') {
  const list = new Map();
  const ST = { speed: 0, rot: 0, moving: false, health: 100, o2: 100, heat: 100, acao: null, dark: false, t: 0 };

  function build(id, cor, me) {
    const C = createCharacter({ cor, isMe: me, quality });
    scene.add(C.group);
    return { C, root: C.group, cor, me, x: NaN, z: NaN, y: NaN, col: new THREE.Color(cor) };
  }
  function drop(id, P) { scene.remove(P.root); P.C.dispose(); list.delete(id); }

  function update(state, ctx, env, lights, dt) {
    const seen = new Set();
    const ps = ctx.players || {};
    for (const id in ps) {
      const cp = ps[id], sp = state.players?.[id];
      if (sp && sp.online === false) continue;
      seen.add(id);
      const cor = sp?.cor || '#ffb347';
      const me = id === ctx.myId;
      let P = list.get(id);
      if (P && P.me !== me) { drop(id, P); P = null; }
      if (P && P.cor !== cor) { P.C.setColor(cor); P.cor = cor; P.col.set(cor); }
      if (!P) { P = build(id, cor, me); list.set(id, P); }
      let speed = 0;
      if (!Number.isNaN(P.x)) speed = Math.hypot(cp.x - P.x, cp.z - P.z) / Math.max(dt, 1e-3);
      if (speed > 20) speed = 0; // teleporte/renascer
      P.x = cp.x; P.z = cp.z;
      const gy = world.heightAt(cp.x, cp.z);
      P.y = Number.isNaN(P.y) ? gy : damp(P.y, gy, 18, dt);
      P.root.position.set(cp.x, P.y, cp.z);
      const dead = (sp?.health ?? 100) <= 0;
      ST.speed = speed; ST.rot = cp.rot || 0; ST.moving = !!cp.moving && !dead;
      ST.health = sp?.health ?? 100; ST.o2 = sp?.o2 ?? 100; ST.heat = sp?.heat ?? 100;
      ST.acao = cp.acao || null; ST.dark = env.glow > 0.25; ST.t = U.uTime.value;
      P.C.update(dt, ST);
      lights.add('pl' + id, cp.x, P.y + 2.1, cp.z, P.col, 1.4 * (0.3 + env.glow), 4, me ? 3 : 1.6);
    }
    for (const [id, P] of list) if (!seen.has(id)) drop(id, P);
  }

  return { update, list };
}
