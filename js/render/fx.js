// Partículas leves: dois "pools" de Points (aditivo para brilho/faíscas, alfa para fumaça/poeira/lascas)
// + anéis no chão. Efeitos pontuais (R.fx) e emissores contínuos (vapor, fumaça, brasas, esporos).
import * as THREE from 'three';
import { TEX } from './common.js';

const VS = /* glsl */`
attribute float aSize; attribute float aAlpha;
uniform float uScale;
varying vec3 vC; varying float vA;
void main() {
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max( 1.0, aSize * uScale / -mv.z );
  vC = color; vA = aAlpha;
}`;
const FS = /* glsl */`
uniform float uLight; uniform float uHard;
varying vec3 vC; varying float vA;
void main() {
  float d = length( gl_PointCoord - 0.5 );
  float a = smoothstep( 0.5, mix( 0.0, 0.38, uHard ), d ) * vA;
  if ( a < 0.004 ) discard;
  gl_FragColor = vec4( vC * uLight, a );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function makePool(cap, additive, scene) {
  const g = new THREE.BufferGeometry();
  const P = new Float32Array(cap * 3), Cc = new Float32Array(cap * 3), S = new Float32Array(cap), A = new Float32Array(cap);
  g.setAttribute('position', new THREE.BufferAttribute(P, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('color', new THREE.BufferAttribute(Cc, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('aSize', new THREE.BufferAttribute(S, 1).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('aAlpha', new THREE.BufferAttribute(A, 1).setUsage(THREE.DynamicDrawUsage));
  g.setDrawRange(0, 0);
  const m = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 500 }, uLight: { value: 1 }, uHard: { value: additive ? 0 : 0.6 } },
    vertexShader: VS, fragmentShader: FS, vertexColors: true, transparent: true, depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  pts.renderOrder = additive ? 5 : 4;
  scene.add(pts);
  return {
    pts, cap, n: 0, P, Cc, S, A,
    vel: new Float32Array(cap * 3), life: new Float32Array(cap), max: new Float32Array(cap),
    s0: new Float32Array(cap), s1: new Float32Array(cap), a0: new Float32Array(cap), grav: new Float32Array(cap), drag: new Float32Array(cap),
    bc: new Float32Array(cap * 3),
  };
}

export function createFx(scene, cap = 2000) {
  let add = makePool(Math.floor(cap * 0.5), true, scene);
  let alp = makePool(Math.floor(cap * 0.5), false, scene);
  const tc = new THREE.Color();

  function spawn(pool, x, y, z, vx, vy, vz, hex, life, s0, s1, a0, grav = 0, drag = 0) {
    if (pool.n >= pool.cap) return;
    const i = pool.n++;
    pool.P[i * 3] = x; pool.P[i * 3 + 1] = y; pool.P[i * 3 + 2] = z;
    pool.vel[i * 3] = vx; pool.vel[i * 3 + 1] = vy; pool.vel[i * 3 + 2] = vz;
    if (typeof hex === 'object') tc.copy(hex); else tc.set(hex);
    pool.bc[i * 3] = tc.r; pool.bc[i * 3 + 1] = tc.g; pool.bc[i * 3 + 2] = tc.b;
    pool.life[i] = 0; pool.max[i] = life; pool.s0[i] = s0; pool.s1[i] = s1; pool.a0[i] = a0; pool.grav[i] = grav; pool.drag[i] = drag;
  }
  const rnd = (a = 1) => (Math.random() - 0.5) * 2 * a;

  // ---- anéis no chão
  const rings = [];
  const ringGeo = new THREE.PlaneGeometry(1, 1); ringGeo.rotateX(-Math.PI / 2);
  for (let k = 0; k < 6; k++) {
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ map: TEX.ring(), color: 0x66e0ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    m.visible = false; m.renderOrder = 6;
    scene.add(m);
    rings.push({ m, t: 1, d: 1, s0: 1, s1: 3 });
  }
  function ring(x, y, z, hex, s0, s1, d) {
    const r = rings.find(r => r.t >= r.d) || rings[0];
    r.m.position.set(x, y + 0.06, z); r.m.material.color.set(hex); r.t = 0; r.d = d; r.s0 = s0; r.s1 = s1; r.m.visible = true;
  }

  // ---------------------------------------------------------------- efeitos
  function burst(kind, x, y, z, o = {}) {
    const cor = o.cor || '#ffffff';
    switch (kind) {
      case 'coleta':
        for (let k = 0; k < 14; k++) spawn(alp, x + rnd(0.2), y + 0.3, z + rnd(0.2), rnd(1.6), 2 + Math.random() * 2.5, rnd(1.6), cor, 0.6 + Math.random() * 0.4, 0.13, 0.08, 1, -10, 0.5);
        for (let k = 0; k < 8; k++) spawn(add, x + rnd(0.3), y + 0.4 + Math.random() * 0.4, z + rnd(0.3), rnd(0.8), 1 + Math.random(), rnd(0.8), cor, 0.5 + Math.random() * 0.3, 0.2, 0.02, 0.9, 0, 2);
        break;
      case 'construir':
        for (let k = 0; k < 34; k++) {
          const a = Math.random() * Math.PI * 2, sp = 1.8 + Math.random() * 2.2;
          spawn(alp, x + Math.cos(a) * 0.6, y + 0.15, z + Math.sin(a) * 0.6, Math.cos(a) * sp, 0.4 + Math.random() * 0.8, Math.sin(a) * sp, '#b8916a', 0.9 + Math.random() * 0.6, 0.35, 1.1, 0.5, -0.5, 3);
        }
        for (let k = 0; k < 12; k++) spawn(add, x + rnd(0.8), y + 0.2, z + rnd(0.8), rnd(1.5), 2 + Math.random() * 3, rnd(1.5), '#ffd27a', 0.5 + Math.random() * 0.4, 0.12, 0.03, 1, -9, 0.5);
        ring(x, y, z, '#66e0ff', 0.5, (o.w || 2) * 2.2, 0.7);
        break;
      case 'remover':
        for (let k = 0; k < 18; k++) spawn(alp, x + rnd(0.6), y + 0.3, z + rnd(0.6), rnd(2.2), 2 + Math.random() * 3, rnd(2.2), Math.random() < 0.5 ? '#8a8f99' : '#5d5f66', 0.7 + Math.random() * 0.4, 0.16, 0.1, 1, -11, 0.4);
        for (let k = 0; k < 22; k++) spawn(alp, x + rnd(0.8), y + 0.2, z + rnd(0.8), rnd(1.2), 0.3 + Math.random() * 0.8, rnd(1.2), '#a08a74', 1 + Math.random() * 0.6, 0.4, 1.0, 0.45, 0, 2);
        ring(x, y, z, '#ff7a4a', 0.4, (o.w || 2) * 1.8, 0.5);
        break;
      case 'faisca':
        for (let k = 0; k < 24; k++) spawn(add, x, y, z, rnd(3.5), 1 + Math.random() * 4, rnd(3.5), Math.random() < 0.6 ? '#ffe9a0' : '#7ff6ff', 0.25 + Math.random() * 0.4, 0.1, 0.02, 1.2, -14, 0.3);
        spawn(add, x, y, z, 0, 0, 0, '#bff8ff', 0.18, 1.6, 0.4, 1.6);
        break;
      case 'morte':
        for (let k = 0; k < 44; k++) spawn(add, x + rnd(0.5), y + Math.random() * 1.4, z + rnd(0.5), rnd(0.6), 0.6 + Math.random() * 1.4, rnd(0.6), Math.random() < 0.5 ? '#7fd8ff' : '#c58bff', 1.4 + Math.random() * 0.9, 0.18, 0.02, 0.9, 0.4, 0.8);
        ring(x, y, z, '#ff4a6a', 0.3, 3.5, 1.0);
        break;
      case 'cresce':
        for (let k = 0; k < 8; k++) spawn(add, x + rnd(0.4), y + Math.random() * 0.6, z + rnd(0.4), 0, 0.6 + Math.random() * 0.6, 0, '#9dff9a', 0.8 + Math.random() * 0.5, 0.12, 0.02, 0.8, 0, 1);
        break;
      case 'colheita':
        for (let k = 0; k < 18; k++) spawn(add, x + rnd(0.7), y + Math.random() * 0.5, z + rnd(0.7), rnd(0.5), 1 + Math.random() * 1.5, rnd(0.5), cor, 0.9 + Math.random() * 0.5, 0.16, 0.03, 1, -1, 1);
        break;
    }
  }
  const fx = {
    burst,
    steam(x, y, z, s = 1) { spawn(alp, x + rnd(0.1), y, z + rnd(0.1), rnd(0.15), (0.6 + Math.random() * 0.5) * s, rnd(0.15), '#e8eef5', 2 + Math.random() * 1.2, 0.3 * s, 1.4 * s, 0.32, 0.15, 0.4); },
    smoke(x, y, z, s = 1) { spawn(alp, x + rnd(0.08), y, z + rnd(0.08), rnd(0.15), (0.8 + Math.random() * 0.4) * s, rnd(0.15), '#77706a', 2.2 + Math.random() * 1.0, 0.25 * s, 1.1 * s, 0.28, 0.1, 0.35); },
    ember(x, y, z, hex = '#ff9a3a') { spawn(add, x + rnd(0.1), y, z + rnd(0.1), rnd(0.4), 0.8 + Math.random() * 1.2, rnd(0.4), hex, 0.7 + Math.random() * 0.6, 0.09, 0.02, 1.3, 0.3, 0.6); },
    spark(x, y, z, hex = '#ffe9a0', n = 6) { for (let k = 0; k < n; k++) spawn(add, x, y, z, rnd(2.5), 0.5 + Math.random() * 3, rnd(2.5), hex, 0.2 + Math.random() * 0.3, 0.08, 0.02, 1.3, -12, 0.2); },
    spore(x, y, z, hex) { spawn(add, x + rnd(0.4), y + rnd(0.2), z + rnd(0.4), rnd(0.15), 0.12 + Math.random() * 0.2, rnd(0.15), hex, 3 + Math.random() * 2.5, 0.1, 0.06, 1.2, 0.02, 0.1); },
    bubble(x, y, z, hex) { spawn(add, x + rnd(0.3), y, z + rnd(0.3), 0, 0.3 + Math.random() * 0.3, 0, hex, 1 + Math.random(), 0.07, 0.05, 0.8, 0, 0); },
    chip(x, y, z, hex) { spawn(alp, x, y, z, rnd(1.2), 1 + Math.random() * 1.6, rnd(1.2), hex, 0.5 + Math.random() * 0.3, 0.09, 0.06, 1, -10, 0.3); },
    ring,
  };

  function step(pool, dt, wind) {
    let i = 0;
    while (i < pool.n) {
      pool.life[i] += dt;
      if (pool.life[i] >= pool.max[i]) {
        // remove trocando pelo último
        const j = --pool.n;
        if (i !== j) {
          for (let k = 0; k < 3; k++) { pool.P[i * 3 + k] = pool.P[j * 3 + k]; pool.vel[i * 3 + k] = pool.vel[j * 3 + k]; pool.bc[i * 3 + k] = pool.bc[j * 3 + k]; }
          pool.life[i] = pool.life[j]; pool.max[i] = pool.max[j]; pool.s0[i] = pool.s0[j]; pool.s1[i] = pool.s1[j];
          pool.a0[i] = pool.a0[j]; pool.grav[i] = pool.grav[j]; pool.drag[i] = pool.drag[j];
        }
        continue;
      }
      const t = pool.life[i] / pool.max[i];
      const dr = Math.exp(-pool.drag[i] * dt);
      pool.vel[i * 3] = pool.vel[i * 3] * dr + wind.x * dt * 0.6;
      pool.vel[i * 3 + 1] = pool.vel[i * 3 + 1] * dr + pool.grav[i] * dt;
      pool.vel[i * 3 + 2] = pool.vel[i * 3 + 2] * dr + wind.y * dt * 0.6;
      pool.P[i * 3] += pool.vel[i * 3] * dt; pool.P[i * 3 + 1] += pool.vel[i * 3 + 1] * dt; pool.P[i * 3 + 2] += pool.vel[i * 3 + 2] * dt;
      pool.S[i] = pool.s0[i] + (pool.s1[i] - pool.s0[i]) * t;
      const fade = Math.min(1, t * 8) * (1 - t * t);
      pool.A[i] = pool.a0[i] * fade;
      pool.Cc[i * 3] = pool.bc[i * 3]; pool.Cc[i * 3 + 1] = pool.bc[i * 3 + 1]; pool.Cc[i * 3 + 2] = pool.bc[i * 3 + 2];
      i++;
    }
    const g = pool.pts.geometry;
    g.setDrawRange(0, pool.n);
    for (const k of ['position', 'color', 'aSize', 'aAlpha']) {
      const a = g.attributes[k];
      a.needsUpdate = true;
      a.clearUpdateRanges?.();
      a.addUpdateRange?.(0, pool.n * a.itemSize);
    }
  }

  const windV = new THREE.Vector2();
  fx.update = (dt, env, camera, renderer, windDir) => {
    const scale = renderer.domElement.height / (2 * Math.tan(camera.fov * Math.PI / 360));
    add.pts.material.uniforms.uScale.value = scale; alp.pts.material.uniforms.uScale.value = scale;
    alp.pts.material.uniforms.uLight.value = 0.25 + 0.75 * env.ambient;
    windV.copy(windDir).multiplyScalar(env.wind * 1.5);
    step(add, dt, windV); step(alp, dt, windV);
    for (const r of rings) {
      if (r.t >= r.d) { r.m.visible = false; continue; }
      r.t += dt;
      const k = Math.min(1, r.t / r.d);
      const s = r.s0 + (r.s1 - r.s0) * (1 - (1 - k) * (1 - k));
      r.m.scale.set(s, 1, s);
      r.m.material.opacity = (1 - k) * 0.9;
    }
  };
  fx.setCap = (c) => {
    for (const p of [add, alp]) { scene.remove(p.pts); p.pts.geometry.dispose(); p.pts.material.dispose(); }
    add = makePool(Math.floor(c * 0.5), true, scene);
    alp = makePool(Math.floor(c * 0.5), false, scene);
  };
  fx.count = () => add.n + alp.n;
  return fx;
}
