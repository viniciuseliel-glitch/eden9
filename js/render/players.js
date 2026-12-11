// Personagens: traje espacial estilizado, capacete com viseira refletiva, mochila de O2 com luz na cor do
// jogador, animação de andar, deitado quando health<=0, lanterna de capacete (SpotLight) só do meu jogador à noite.
// Convenção: o modelo olha para +z quando rot = 0 (rotation.y = rot) → direção = (sin rot, cos rot).
import * as THREE from 'three';
import { U, G, std, glowMat, clamp, damp, haloSprite, bake, pal } from './common.js';

export function createPlayers(world, scene, fx) {
  const suit = pal(std(0xece8df, { r: 0.6, m: 0.05 }));
  const suitDark = pal(std(0x3a3f48, { r: 0.6, m: 0.3 }));
  const boot = pal(std(0x2a2d33, { r: 0.8 }));
  const visor = new THREE.MeshStandardMaterial({ color: 0x1b2a4a, roughness: 0.06, metalness: 1.0, envMapIntensity: 2.5, emissive: 0x0a1426, emissiveIntensity: 0.4 });
  const tank = pal(std(0xb9c2cc, { r: 0.35, m: 0.7 }));
  const legGeo = G.get('pleg', () => { const g = new THREE.CylinderGeometry(0.085, 0.07, 0.42, 7); g.translate(0, -0.21, 0); return g; });
  const armGeo = G.get('parm', () => { const g = new THREE.CylinderGeometry(0.065, 0.055, 0.4, 7); g.translate(0, -0.2, 0); return g; });
  const visorGeo = G.get('pvisor', () => new THREE.SphereGeometry(0.235, 14, 8, Math.PI * 0.08, Math.PI * 0.84, Math.PI * 0.22, Math.PI * 0.42));

  const list = new Map();
  function build(id, cor) {
    const root = new THREE.Group();
    const body = new THREE.Group(); root.add(body);
    const accent = pal(std(cor, { r: 0.5, m: 0.1 }));
    const glow = glowMat(cor, 2);
    const mk = (geo, mat, x, y, z, parent = body) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
    // pernas
    const legs = [-1, 1].map(s => {
      const p = new THREE.Group(); p.position.set(s * 0.1, 0.5, 0); body.add(p);
      mk(legGeo, suit, 0, 0, 0, p);
      mk(G.box(0.14, 0.1, 0.22), boot, 0, -0.44, 0.03, p);
      mk(G.cyl(0.09, 0.09, 0.05, 7), accent, 0, -0.2, 0, p);
      return p;
    });
    mk(G.cyl(0.2, 0.17, 0.12, 8), suitDark, 0, 0.55, 0);
    mk(G.cyl(0.19, 0.22, 0.42, 8), suit, 0, 0.8, 0);
    mk(G.box(0.2, 0.14, 0.06), accent, 0, 0.86, 0.19);
    mk(G.box(0.06, 0.04, 0.02), glow, 0.04, 0.88, 0.225);
    // mochila
    mk(G.box(0.32, 0.38, 0.15), suitDark, 0, 0.84, -0.2);
    mk(G.cyl(0.065, 0.065, 0.36, 8), tank, -0.09, 0.86, -0.3);
    mk(G.cyl(0.065, 0.065, 0.36, 8), tank, 0.09, 0.86, -0.3);
    mk(G.box(0.26, 0.04, 0.04), glow, 0, 0.7, -0.29);
    mk(G.box(0.04, 0.3, 0.03), glow, 0, 0.86, -0.375);
    // braços
    const arms = [-1, 1].map(s => {
      const p = new THREE.Group(); p.position.set(s * 0.27, 0.98, 0); body.add(p);
      mk(armGeo, suit, 0, 0, 0, p);
      mk(G.sph(0.07, 7, 5), suitDark, 0, -0.42, 0, p);
      mk(G.cyl(0.07, 0.07, 0.05, 7), accent, 0, -0.3, 0, p);
      p.rotation.z = s * 0.12;
      return p;
    });
    // capacete
    const head = new THREE.Group(); head.position.y = 1.24; body.add(head);
    mk(G.cyl(0.13, 0.16, 0.08, 8), suitDark, 0, -0.18, 0, head);
    mk(G.sph(0.225, 12, 9), suit, 0, 0, 0, head);
    const v = mk(visorGeo, visor, 0, 0, 0.0, head); v.scale.setScalar(1.04);
    mk(G.box(0.07, 0.06, 0.08), suitDark, 0.2, 0.08, 0.02, head);
    const lamp = mk(G.sph(0.03, 6, 4), glowMat(0xfff2d0, 0.5), 0.2, 0.08, 0.07, head);
    const halo = haloSprite(cor, 0.9, 0); halo.position.set(0, 0.84, -0.42); body.add(halo);
    bake(body);
    scene.add(root);
    return { root, body, legs, arms, head, glow, accent, lamp, halo, cor, ph: 0, x: NaN, z: NaN, y: NaN, down: 0, col: new THREE.Color(cor) };
  }

  // lanterna do meu jogador
  const spot = new THREE.SpotLight(0xfff1dc, 0, 16, 0.6, 0.65, 1.6);
  spot.castShadow = false;
  scene.add(spot, spot.target);
  const tmp = new THREE.Vector3();

  function update(state, ctx, env, lights, dt) {
    const seen = new Set();
    const ps = ctx.players || {};
    for (const id in ps) {
      const cp = ps[id], sp = state.players?.[id];
      if (sp && sp.online === false) continue;
      seen.add(id);
      const cor = sp?.cor || '#ffb347';
      let P = list.get(id);
      if (P && P.cor !== cor) { scene.remove(P.root); list.delete(id); P = null; }
      if (!P) { P = build(id, cor); list.set(id, P); }
      // velocidade estimada para a passada
      let speed = 0;
      if (!Number.isNaN(P.x)) speed = Math.hypot(cp.x - P.x, cp.z - P.z) / Math.max(dt, 1e-3);
      P.x = cp.x; P.z = cp.z;
      const gy = world.heightAt(cp.x, cp.z);
      P.y = Number.isNaN(P.y) ? gy : damp(P.y, gy, 18, dt);
      P.root.position.set(cp.x, P.y, cp.z);
      let dr = (cp.rot || 0) - P.root.rotation.y;
      dr = Math.atan2(Math.sin(dr), Math.cos(dr));
      P.root.rotation.y += dr * (1 - Math.exp(-14 * dt));
      const dead = (sp?.health ?? 100) <= 0;
      P.down = damp(P.down, dead ? 1 : 0, 6, dt);
      const moving = !!cp.moving && !dead;
      const sv = moving ? clamp(speed || 3, 1.5, 7) : 0;
      if (moving) P.ph += dt * sv * 3.2; else P.ph *= Math.exp(-dt * 8);
      const sw = moving ? Math.sin(P.ph) : 0;
      const t = U.uTime.value;
      P.legs[0].rotation.x = sw * 0.7; P.legs[1].rotation.x = -sw * 0.7;
      P.arms[0].rotation.x = -sw * 0.6; P.arms[1].rotation.x = sw * 0.6;
      const bob = moving ? Math.abs(Math.cos(P.ph)) * 0.06 : Math.sin(t * 1.8) * 0.01;
      P.body.position.y = bob * (1 - P.down) + P.down * 0.2;
      P.body.rotation.x = -P.down * Math.PI / 2 + (moving ? 0.08 : 0);
      P.head.rotation.x = moving ? -0.06 : Math.sin(t * 0.7) * 0.05;
      // luz da mochila
      const gI = 0.8 + env.glow * 1.3;
      P.glow.emissiveIntensity = dead ? 0.2 : gI * (0.85 + 0.15 * Math.sin(t * 2.5));
      P.halo.material.opacity = dead ? 0 : 0.15 + env.glow * 0.45;
      const me = id === ctx.myId;
      lights.add('pl' + id, cp.x, P.y + 2.1, cp.z, P.col, 1.4 * (0.3 + env.glow), 4, me ? 3 : 1.6);
      if (moving && fx && Math.random() < dt * sv * 1.2) fx.chip(cp.x, P.y + 0.05, cp.z, '#a98a6a');
      if (me) {
        const on = env.glow > 0.25 && !dead;
        spot.intensity = damp(spot.intensity, on ? 9 * env.glow : 0, 5, dt);
        P.lamp.material.emissiveIntensity = on ? 4 : 0.3;
        P.head.updateWorldMatrix(true, false);
        tmp.set(0.2, 0.08, 0.1); P.head.localToWorld(tmp);
        spot.position.copy(tmp);
        const r = P.root.rotation.y;
        spot.target.position.set(cp.x + Math.sin(r) * 5, P.y - 0.2, cp.z + Math.cos(r) * 5);
        spot.visible = true;
      }
    }
    for (const [id, P] of list) if (!seen.has(id)) { scene.remove(P.root); list.delete(id); }
    if (!list.has(ctx.myId)) spot.intensity = 0;
  }

  return { update, list };
}
