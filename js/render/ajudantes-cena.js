// Coloca na cena os ajudantes do estado do jogo: drones (state.bots) e pets Lumi (state.pets).
// Modelos e animações vêm de ajudantes.js; aqui só sincroniza com a simulação, suaviza o movimento
// (a simulação anda em passos de 0,1 s) e registra a luz do Lumi no pool de luzes do jogo.
import * as THREE from 'three';
import { ITEMS } from '../data.js';
import { createBot, createPet } from './ajudantes.js';
import { U, damp } from './common.js';

const LUMI_COR = new THREE.Color(0x6fe8ff);

export function createHelpersScene(world, scene, quality = 'media') {
  const bots = new Map(), pets = new Map();
  let q = quality;

  function nivelBot(lv) {
    const v = Object.values(lv || {});
    return v.length ? Math.max(1, Math.min(5, Math.round(v.reduce((a, b) => a + b, 0) / v.length))) : 1;
  }
  function corCarga(carga) {
    for (const k in carga || {}) if (carga[k] > 0) return ITEMS[k]?.cor || '#cccccc';
    return null;
  }

  function update(state, env, lights, dt) {
    const t = U.uTime.value, dark = env.night > 0.5;
    // ---- drones
    const sb = state.bots || {};
    for (const id in sb) {
      const b = sb[id];
      let M = bots.get(id);
      if (!M || M.tipo !== b.tipo) {
        if (M) { scene.remove(M.m.group); M.m.dispose(); }
        const m = createBot(b.tipo, { quality: q });
        scene.add(m.group);
        M = { m, tipo: b.tipo, x: b.x, z: b.z };
        bots.set(id, M);
      }
      if (Math.hypot(b.x - M.x, b.z - M.z) > 8) { M.x = b.x; M.z = b.z; }
      M.x = damp(M.x, b.x, 9, dt); M.z = damp(M.z, b.z, 9, dt);
      M.m.group.position.set(M.x, world.heightAt(M.x, M.z), M.z);
      M.m.update(dt, { voando: b.est !== 'casa', carregando: corCarga(b.carga), nivel: nivelBot(b.lv), bat: b.bat ?? 100, trabalhando: b.est === 'trab', t, dark });
    }
    for (const [id, M] of bots) if (!sb[id]) { scene.remove(M.m.group); M.m.dispose(); bots.delete(id); }

    // ---- pets
    const sp = state.pets || {};
    for (const dono in sp) {
      const p = sp[dono];
      const ownerOnline = state.players?.[dono]?.online !== false;
      let M = pets.get(dono);
      if (!ownerOnline) { if (M) { scene.remove(M.m.group); M.m.dispose(); pets.delete(dono); } continue; }
      if (!M) {
        const m = createPet(p.tipo || 'lumi', { quality: q, luz: false });
        scene.add(m.group);
        M = { m, x: p.x, z: p.z, vx: 0, vz: 0 };
        pets.set(dono, M);
      }
      if (Math.hypot(p.x - M.x, p.z - M.z) > 8) { M.x = p.x; M.z = p.z; }
      const ox = M.x, oz = M.z;
      M.x = damp(M.x, p.x, 8, dt); M.z = damp(M.z, p.z, 8, dt);
      const speed = dt > 0 ? Math.hypot(M.x - ox, M.z - oz) / dt : 0;
      M.m.group.position.set(M.x, world.heightAt(M.x, M.z), M.z);
      const lv = p.lv || {};
      M.m.update(dt, { moving: !!p.mv || speed > 0.3, speed, rot: p.rot || 0, nivelLuz: lv.luz || 1, nivelFaro: lv.faro || 1, nivelCalor: lv.calor || 1, feliz: (p.feliz || 0) > 0, t, dark });
      // brilho do Lumi à noite: cresce com o nível de luz
      if (env.glow > 0.05) lights.add('pet:' + dono, M.x, world.heightAt(M.x, M.z) + 0.7, M.z, LUMI_COR, env.glow * (1.2 + 0.5 * (lv.luz || 1)), 4 + 1.2 * (lv.luz || 1), 1.6);
    }
    for (const [dono, M] of pets) if (!sp[dono]) { scene.remove(M.m.group); M.m.dispose(); pets.delete(dono); }
  }

  function setQuality(nq) { q = nq; } // modelos novos usam a nova qualidade
  function count() { return { bots: bots.size, pets: pets.size }; }
  return { update, setQuality, count };
}
