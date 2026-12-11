// Ponto de entrada da renderização 3D do ÉDEN-9.
// createRenderer(canvas, world, { quality }) → R  (contrato usado por main.js — ver comentário no fim)
import * as THREE from 'three';
import { createScene, QUALITY } from './scene.js';
import { createLights } from './lights.js';
import { createFx } from './fx.js';
import { createTerrain } from './terrain.js';
import { createFlora } from './flora.js';
import { createBuildings } from './buildings.js';
import { createBelts } from './belts.js';
import { createCables } from './cables.js';
import { createPlayers } from './players.js';
import { createHelpersScene } from './ajudantes-cena.js';
import { createColonos } from './colonos.js';
import { U, clamp, damp } from './common.js';

export { QUALITY };

export function createRenderer(canvas, world, { quality = 'media' } = {}) {
  if (!QUALITY[quality]) quality = 'media';
  const S = createScene(canvas, quality);
  S.setWorld(world);
  const lights = createLights(S.scene);
  lights.setCount(S.Q.lights);
  const fx = createFx(S.scene, S.Q.fx);
  const terrain = createTerrain(world, S.scene, fx);
  const flora = createFlora(world, S.scene, fx);
  const buildings = createBuildings(world, S.scene, fx);
  const belts = createBelts(world, S.scene);
  const cables = createCables(world, S.scene, buildings);
  const players = createPlayers(world, S.scene, fx, quality);
  const helpers = createHelpersScene(world, S.scene, quality);
  const colonos = createColonos(world, S.scene, quality);

  function applyQualityFlags(q) {
    const alta = q === 'alta';
    for (const m of flora.meshes) m.castShadow = alta;
  }
  applyQualityFlags(quality);

  let fps = 60, lastNow = performance.now();
  const ndc = new THREE.Vector2(), ray = new THREE.Raycaster(), v = new THREE.Vector3(), v2 = new THREE.Vector3();
  let rect = canvas.getBoundingClientRect(), rectT = 0;
  const getRect = () => { const n = performance.now(); if (n - rectT > 500) { rect = canvas.getBoundingClientRect(); rectT = n; } return rect; };

  const R = {
    camera: S.camera,
    scene: S.scene,
    renderer: S.renderer,

    update(state, ctx = {}, dt = 1 / 60) {
      const now = performance.now();
      const real = Math.max(1e-3, (now - lastNow) / 1000); lastNow = now;
      fps += (1 / real - fps) * 0.05;
      dt = clamp(Number.isFinite(dt) ? dt : 1 / 60, 0, 0.1);
      U.uTime.value += dt;
      const env = S.updateEnv(state, dt);
      U.uNight.value = env.glow;
      U.uWind.value = damp(U.uWind.value, env.wind, 1.2, dt);
      const target = S.updateCamera(ctx, dt);
      lights.begin();
      terrain.update(state, env, lights, target, dt);
      flora.update(state, env, lights, target, dt);
      buildings.update(state, ctx, env, lights, target, dt);
      belts.update(state, dt);
      cables.update(state, ctx, dt);
      players.update(state, ctx, env, lights, dt);
      helpers.update(state, env, lights, dt);
      colonos.update(state, env, dt, S.camera);
      lights.finish(target, dt);
      fx.update(dt, env, S.camera, S.renderer, U.uWindDir.value);
      S.renderer.info.reset();
      S.render();
    },

    // ponto do chão sob o pixel (marcha do raio contra world.heightAt)
    pick(clientX, clientY) {
      const r = getRect();
      if (!r.width || !r.height) return null;
      ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, S.camera);
      const o = ray.ray.origin, d = ray.ray.direction;
      let t = 0, pt = 0;
      for (let i = 0; i < 2000; i++) {
        const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
        if (y <= world.heightAt(x, z)) {
          let a = pt, b = t;
          for (let k = 0; k < 10; k++) {
            const m = (a + b) / 2;
            if (o.y + d.y * m <= world.heightAt(o.x + d.x * m, o.z + d.z * m)) b = m; else a = m;
          }
          const fx_ = o.x + d.x * b, fz = o.z + d.z * b;
          if (fx_ < 0 || fz < 0 || fx_ >= world.N || fz >= world.N) return null;
          return { x: fx_, z: fz };
        }
        pt = t;
        t += 0.25 + t * 0.008;
        if (t > 700 || (d.y >= 0 && y > 60)) break;
      }
      return null;
    },

    // ponto do mundo → pixels CSS
    toScreen(x, y, z) {
      const r = getRect();
      v.set(x, y, z);
      v2.copy(v).applyMatrix4(S.camera.matrixWorldInverse);
      v.project(S.camera);
      const visible = v2.z < 0 && v.x >= -1.1 && v.x <= 1.1 && v.y >= -1.1 && v.y <= 1.1;
      return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height, visible };
    },

    // efeitos pontuais: 'coleta' | 'construir' | 'remover' | 'faisca' | 'morte' (+ 'colheita', 'cresce')
    fx(kind, x, z, opts = {}) {
      const y = opts.y ?? world.heightAt(x, z);
      fx.burst(kind, x, y, z, opts);
      if (kind === 'morte' || kind === 'remover') S.cam.shake = Math.max(S.cam.shake, kind === 'morte' ? 0.8 : 0.25);
    },

    setQuality(q) {
      if (!QUALITY[q]) return;
      S.setQuality(q);
      helpers.setQuality(q);
      colonos.setQuality(q);
      lights.setCount(S.Q.lights);
      fx.setCap(S.Q.fx);
      applyQualityFlags(q);
    },
    get quality() { return S.quality; },
    resize() { S.resize(); rectT = 0; },
    info() {
      const i = S.renderer.info;
      return { colonos: colonos.count, ajudantes: helpers.count(), fps: Math.round(fps), calls: i.render.calls, tris: i.render.triangles, lights: S.Q.lights, fontes: lights.count, particulas: fx.count(), geo: i.memory.geometries, tex: i.memory.textures };
    },
    dispose() { S.dispose(); },
  };
  return R;
}

/* Contrato (main.js):
   R.update(state, ctx, dt) — todo quadro. ctx = { myId, players:{id:{x,z,rot,moving}}, ghost, cableFrom, pointer,
     selectedId, hoverCell, camYaw, camDist }.
     camYaw: câmera fica em alvo + (sin(yaw), ·, cos(yaw))·dist → "para frente" na tela = (-sin(yaw), -cos(yaw)) no chão.
     players[id].rot: o boneco olha para (sin(rot), cos(rot)) → rot = Math.atan2(dx, dz) do movimento.
   R.pick(clientX, clientY) → {x,z} | null      R.toScreen(x,y,z) → {x,y,visible}
   R.fx(kind, x, z, opts)   R.setQuality(q)   R.resize()   R.info()   R.camera */
