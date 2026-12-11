// Terreno low-poly (cores por bioma, brilho noturno no chão), jazidas instanciadas, gelo, fendas
// geotérmicas, ruínas dos Silentes, pedregulhos e paredões/montanhas em volta do mapa.
import * as THREE from 'three';
import { DEPOSITS, BUILDINGS, capJazida } from '../data.js';
import { jazidaResto } from '../sim/core.js';
import { BIOMES } from '../world.js';
import { U, TAU, clamp, hash, rng, color, std, glowMat, TEX, haloSprite, bake, pal } from './common.js';

const C = (h) => new THREE.Color(h);

export function createTerrain(world, scene, fx) {
  const N = world.N, M = world.M, H = world.heights;
  const group = new THREE.Group();
  scene.add(group);

  // ---------------------------------------------------------------- cor base por célula
  const cellCol = new Float32Array(N * N * 3);
  const tmp = new THREE.Color(), tmp2 = new THREE.Color();
  const bc = BIOMES.map(b => [new THREE.Color().setRGB(...b.cor, THREE.SRGBColorSpace), new THREE.Color().setRGB(...b.cor2, THREE.SRGBColorSpace)]);
  const depCol = {};
  for (const k in DEPOSITS) depCol[k] = C(DEPOSITS[k].cor);
  const rock = C('#4a3a36'), basalt = C('#1c1517'), iceC = C('#a9cfe0'), wallC = C('#6b4a3a');
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    const b = world.biome[i];
    const f = clamp(0.5 + world.temp[i] * 1.2 + (hash(x, y, 3) - 0.5) * 0.35 + world.moist[i] * 0.6, 0, 1);
    tmp.copy(bc[b][0]).lerp(bc[b][1], f);
    const h = world.heightAt(x + 0.5, y + 0.5);
    tmp.multiplyScalar(0.86 + clamp(h / 6, -0.2, 0.35));
    const e = Math.min(x, y, N - 1 - x, N - 1 - y);
    if (b === 3) tmp.multiplyScalar(0.82);
    if (e < 7) tmp.lerp(wallC, clamp((7 - e) / 6, 0, 0.8));
    const d = world.deposit[i];
    if (d === 7) tmp.copy(basalt);
    else if (d === 4) tmp.lerp(iceC, 0.55);
    else if (d) tmp.lerp(depCol[d], 0.45);
    cellCol[i * 3] = tmp.r; cellCol[i * 3 + 1] = tmp.g; cellCol[i * 3 + 2] = tmp.b;
  }
  const cornerCol = (x, y, out) => {
    let r = 0, g = 0, bb = 0, n = 0;
    for (let yy = y - 1; yy <= y; yy++) for (let xx = x - 1; xx <= x; xx++) {
      if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue;
      const i = (yy * N + xx) * 3;
      r += cellCol[i]; g += cellCol[i + 1]; bb += cellCol[i + 2]; n++;
    }
    return out.setRGB(r / n, g / n, bb / n);
  };

  // ---------------------------------------------------------------- malha (não indexada → facetas)
  const triCount = N * N * 2;
  const pos = new Float32Array(triCount * 9);
  const col = new Float32Array(triCount * 9);
  const glow = new Float32Array(triCount * 12);
  const cc = [new THREE.Color(), new THREE.Color(), new THREE.Color(), new THREE.Color()];
  const glowSw = C('#1fffb0'), glowCr = C('#a46bff'), glowFe = C('#ff8a3a');
  const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3(), n3 = new THREE.Vector3();
  let t = 0;
  const hc = (x, y) => H[y * M + x];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    cornerCol(x, y, cc[0]); cornerCol(x + 1, y, cc[1]); cornerCol(x, y + 1, cc[2]); cornerCol(x + 1, y + 1, cc[3]);
    const P = [[x, hc(x, y), y], [x + 1, hc(x + 1, y), y], [x, hc(x, y + 1), y + 1], [x + 1, hc(x + 1, y + 1), y + 1]];
    const tris = hash(x, y, 11) < 0.5 ? [[0, 2, 3], [0, 3, 1]] : [[0, 2, 1], [1, 2, 3]];
    const dep = world.deposit[i], bio = world.biome[i];
    for (let k = 0; k < 2; k++) {
      const tri = tris[k];
      va.fromArray(P[tri[0]]); vb.fromArray(P[tri[1]]); vc.fromArray(P[tri[2]]);
      n3.subVectors(vb, va).cross(vc.clone().sub(va)).normalize();
      tmp.setRGB(0, 0, 0);
      for (let j = 0; j < 3; j++) {
        const p = P[tri[j]];
        pos[t * 9 + j * 3] = p[0]; pos[t * 9 + j * 3 + 1] = p[1]; pos[t * 9 + j * 3 + 2] = p[2];
        tmp.r += cc[tri[j]].r / 3; tmp.g += cc[tri[j]].g / 3; tmp.b += cc[tri[j]].b / 3;
      }
      // encosta = mais rochosa e escura; variação por faceta
      const slope = 1 - n3.y;
      tmp.lerp(rock, clamp(slope * 2.2, 0, 0.55));
      const jit = 0.9 + hash(x * 2 + k, y, 5) * 0.2;
      tmp.multiplyScalar(jit);
      for (let j = 0; j < 3; j++) { col[t * 9 + j * 3] = tmp.r; col[t * 9 + j * 3 + 1] = tmp.g; col[t * 9 + j * 3 + 2] = tmp.b; }
      // brilho noturno do chão
      let gr = 0, gg = 0, gb = 0, hot = 0;
      const hr = hash(x * 2 + k, y, 9);
      if (bio === 2 && hr < 0.045 && n3.y > 0.9) { const s = 0.12 + hr * 4; gr = glowSw.r * s; gg = glowSw.g * s; gb = glowSw.b * s; }
      else if (bio === 1 && hr < 0.03 && n3.y > 0.9) { const s = 0.15 + hr * 6; gr = glowCr.r * s; gg = glowCr.g * s; gb = glowCr.b * s; }
      if (dep === 6) { gr += glowCr.r * 0.5; gg += glowCr.g * 0.5; gb += glowCr.b * 0.5; }
      if (dep === 7) hot = 0.55 + hr * 0.6;
      else {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const xx = x + dx, yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < N && yy < N && world.deposit[yy * N + xx] === 7) hot = Math.max(hot, 0.12 * hr);
        }
      }
      for (let j = 0; j < 3; j++) { const o = t * 12 + j * 4; glow[o] = gr; glow[o + 1] = gg; glow[o + 2] = gb; glow[o + 3] = hot; }
      t++;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aGlow', new THREE.BufferAttribute(glow, 4));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.93, metalness: 0.0, envMapIntensity: 0.45 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = U.uTime; sh.uniforms.uNight = U.uNight;
    sh.vertexShader = 'attribute vec4 aGlow; varying vec4 vGlow; varying float vGPh;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow; vGPh = position.x * 0.61 + position.z * 0.37;');
    sh.fragmentShader = 'uniform float uTime; uniform float uNight; varying vec4 vGlow; varying float vGPh;\n' +
      sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vGlow.rgb * uNight * ( 0.7 + 0.3 * sin( uTime * 1.1 + vGPh * 2.0 ) );
        totalEmissiveRadiance += vec3( 1.0, 0.3, 0.05 ) * vGlow.a * ( 1.2 + 0.7 * sin( uTime * 2.1 + vGPh ) );`);
  };
  mat.customProgramCacheKey = () => 'terrain1';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true; mesh.castShadow = true;
  mesh.name = 'terreno';
  group.add(mesh);

  // ---------------------------------------------------------------- montanhas em volta (paredões)
  {
    const S = 5, ext = 22, n = N / S + ext * 2;
    const g = new THREE.PlaneGeometry(n * S, n * S, n, n);
    g.rotateX(-Math.PI / 2);
    g.translate(N / 2, 0, N / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const dx = Math.max(-x, x - N, 0), dz = Math.max(-z, z - N, 0);
      const out = Math.hypot(dx, dz);
      const inside = x > 0.01 && z > 0.01 && x < N - 0.01 && z < N - 0.01;
      let h;
      if (inside) h = -12;
      else if (out < 0.01) h = world.heightAt(clamp(x, 0, N), clamp(z, 0, N)) - 0.4;
      else {
        // borda: crista rochosa logo depois do paredão e depois desce (deixa o céu aparecer no horizonte)
        const r = hash(Math.round(x), Math.round(z), 21);
        const eh = world.heightAt(clamp(x, 0, N), clamp(z, 0, N));
        const rim = Math.min(1, out / 5) * (2.5 + Math.pow(Math.sin(x * 0.11 + 1.3) * Math.cos(z * 0.09) * 0.5 + 0.5, 2) * 5 + r * 2);
        h = eh + rim - Math.max(0, out - 12) * 0.35;
      }
      p.setY(i, h);
    }
    const ng = g.toNonIndexed();
    const pp = ng.attributes.position;
    const cols = new Float32Array(pp.count * 3);
    const c1 = C('#5e3d2f'), c2 = C('#8a5a40'), c3 = C('#b98a6a');
    for (let i = 0; i < pp.count; i += 3) {
      const yAvg = (pp.getY(i) + pp.getY(i + 1) + pp.getY(i + 2)) / 3;
      tmp.copy(c1).lerp(c2, clamp(yAvg / 14, 0, 1)).lerp(c3, clamp((yAvg - 12) / 8, 0, 1));
      tmp.multiplyScalar(0.85 + hash(i, 1, 2) * 0.3);
      for (let j = 0; j < 3; j++) { cols[(i + j) * 3] = tmp.r; cols[(i + j) * 3 + 1] = tmp.g; cols[(i + j) * 3 + 2] = tmp.b; }
    }
    ng.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    ng.deleteAttribute('uv');
    ng.computeVertexNormals();
    const m = new THREE.Mesh(ng, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, envMapIntensity: 0.3 }));
    m.receiveShadow = true;
    group.add(m);
  }

  // ---------------------------------------------------------------- jazidas e pedregulhos (instanciados)
  const rockGeo = new THREE.IcosahedronGeometry(0.5, 0);
  const crystalGeo = (() => {
    const g = new THREE.LatheGeometry([new THREE.Vector2(0, 0), new THREE.Vector2(0.5, 0.02), new THREE.Vector2(0.5, 0.72), new THREE.Vector2(0, 1)], 6);
    return g;
  })();
  const iceGeo = new THREE.CylinderGeometry(0.5, 0.56, 0.12, 6);
  const lavaGeo = new THREE.BoxGeometry(1, 0.05, 0.22);

  const rockMat = std(0xffffff, { r: 0.85, m: 0.05, env: 0.5 });
  const coalMat = std(0x2a2a30, { r: 0.35, m: 0.35, env: 1 });
  const mats = {
    cobre: new THREE.MeshStandardMaterial({ color: 0x2fc28e, emissive: 0x1fd69a, emissiveIntensity: 0.1, roughness: 0.25, metalness: 0.1, flatShading: true }),
    quartzo: new THREE.MeshStandardMaterial({ color: 0xe9e4ff, emissive: 0xc8b8ff, emissiveIntensity: 0.1, roughness: 0.22, metalness: 0.0, flatShading: true, transparent: true, opacity: 0.88 }),
    cristal: new THREE.MeshStandardMaterial({ color: 0x8a2fd8, emissive: 0xd66bff, emissiveIntensity: 0.4, roughness: 0.15, metalness: 0.0, flatShading: true }),
    ice: new THREE.MeshStandardMaterial({ color: 0x7fb3cc, emissive: 0x5fd8ff, emissiveIntensity: 0.0, roughness: 0.55, metalness: 0.0, flatShading: true, envMapIntensity: 0.45 }),
    lava: new THREE.MeshStandardMaterial({ color: 0x220800, emissive: 0xff5a14, emissiveIntensity: 2.2, roughness: 1, flatShading: true }),
  };
  const buckets = { rock: [], coal: [], cobre: [], quartzo: [], cristal: [], ice: [], lava: [] };
  const R = rng(world.seed * 31 + 7);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e3 = new THREE.Euler(), s3 = new THREE.Vector3(), p3 = new THREE.Vector3();
  const put = (bucket, cell, x, z, yOff, sx, sy, sz, rx, ry, rz, colr) => {
    e3.set(rx, ry, rz); q.setFromEuler(e3);
    p3.set(x, world.heightAt(x, z) + yOff, z); s3.set(sx, sy, sz);
    buckets[bucket].push({ cell, m: new THREE.Matrix4().compose(p3, q, s3), c: colr ? colr.clone() : null });
  };
  const fendaCells = [], cristalCells = [];
  const rockCol = new THREE.Color();
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, d = world.deposit[i];
    if (!d) {
      // pedregulhos decorativos
      if (world.floraAt[i] < 0 && !world.blocked[i] && R() < 0.035 && Math.min(x, y, N - x, N - y) > 7) {
        const b = world.biome[i];
        rockCol.copy(bc[b][0]).multiplyScalar(0.7 + R() * 0.25);
        const s = 0.18 + R() * 0.3;
        put('rock', i, x + 0.2 + R() * 0.6, y + 0.2 + R() * 0.6, s * 0.15, s * (1 + R() * 0.6), s * (0.6 + R() * 0.5), s, R() * 3, R() * 3, R() * 3, rockCol);
      }
      continue;
    }
    const cxw = x + 0.5, czw = y + 0.5;
    if (d === 1 || d === 5) {
      const k = 2 + (R() < 0.5 ? 1 : 0);
      for (let j = 0; j < k; j++) {
        const s = 0.28 + R() * 0.3;
        if (d === 1) rockCol.copy(depCol[1]).lerp(C('#d07040'), R() * 0.5).multiplyScalar(0.8 + R() * 0.4);
        put(d === 1 ? 'rock' : 'coal', i, x + 0.15 + R() * 0.7, y + 0.15 + R() * 0.7, s * 0.2, s * (1 + R() * 0.5), s * (0.7 + R() * 0.6), s * (0.9 + R() * 0.4), R() * 3, R() * 3, R() * 3, d === 1 ? rockCol : null);
      }
    } else if (d === 2) {
      const s = 0.3 + R() * 0.2;
      rockCol.set('#3b3f45').multiplyScalar(0.8 + R() * 0.3);
      put('rock', i, cxw + (R() - 0.5) * 0.4, czw + (R() - 0.5) * 0.4, s * 0.2, s * 1.3, s * 0.9, s, R() * 3, R() * 3, R() * 3, rockCol);
      for (let j = 0; j < 3; j++) put('cobre', i, x + 0.2 + R() * 0.6, y + 0.2 + R() * 0.6, -0.04, 0.14 + R() * 0.08, 0.25 + R() * 0.3, 0.14 + R() * 0.08, (R() - 0.5) * 0.9, R() * 3, (R() - 0.5) * 0.9);
    } else if (d === 3) {
      const k = 3 + Math.floor(R() * 3);
      for (let j = 0; j < k; j++) put('quartzo', i, x + 0.2 + R() * 0.6, y + 0.2 + R() * 0.6, -0.05, 0.12 + R() * 0.1, 0.35 + R() * 0.55, 0.12 + R() * 0.1, (R() - 0.5) * 1.0, R() * 3, (R() - 0.5) * 1.0);
    } else if (d === 6) {
      cristalCells.push(i);
      const k = 3 + Math.floor(R() * 3);
      for (let j = 0; j < k; j++) put('cristal', i, x + 0.2 + R() * 0.6, y + 0.2 + R() * 0.6, -0.08, 0.2 + R() * 0.15, 0.6 + R() * 1.0, 0.2 + R() * 0.15, (R() - 0.5) * 0.8, R() * 3, (R() - 0.5) * 0.8);
    } else if (d === 4) {
      put('ice', i, cxw + (R() - 0.5) * 0.15, czw + (R() - 0.5) * 0.15, 0.02, 0.95 + R() * 0.2, 0.8 + R() * 0.8, 0.95 + R() * 0.2, (R() - 0.5) * 0.08, R() * 3, (R() - 0.5) * 0.08);
      if (R() < 0.35) put('ice', i, x + 0.2 + R() * 0.6, y + 0.2 + R() * 0.6, 0.1, 0.3, 0.9 + R() * 1.1, 0.26, (R() - 0.5) * 0.5, R() * 3, (R() - 0.5) * 0.5);
    } else if (d === 7) {
      fendaCells.push(i);
      put('lava', i, cxw, czw, 0.02, 1.0, 1, 0.5 + R() * 0.8, 0, R() * 0.6 - 0.3, 0);
      for (let j = 0; j < 2; j++) {
        const s = 0.18 + R() * 0.22;
        rockCol.set('#2a1e1e').multiplyScalar(0.8 + R() * 0.4);
        put('rock', i, x + R(), y + (R() < 0.5 ? 0.05 : 0.95), s * 0.3, s * 1.4, s, s, R() * 3, R() * 3, R() * 3, rockCol);
      }
    }
  }
  const cellInst = new Map(); // cell → [[mesh, idx, matrix]]
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const meshes = {};
  const bucketMat = { rock: rockMat, coal: coalMat, cobre: mats.cobre, quartzo: mats.quartzo, cristal: mats.cristal, ice: mats.ice, lava: mats.lava };
  const bucketGeo = { rock: rockGeo, coal: rockGeo, cobre: crystalGeo, quartzo: crystalGeo, cristal: crystalGeo, ice: iceGeo, lava: lavaGeo };
  for (const k in buckets) {
    const list = buckets[k];
    if (!list.length) continue;
    const im = new THREE.InstancedMesh(bucketGeo[k], bucketMat[k], list.length);
    list.forEach((it, j) => {
      im.setMatrixAt(j, it.m);
      if (it.c) im.setColorAt(j, it.c);
      else if (k === 'rock') im.setColorAt(j, tmp2.set('#7a6a60'));
      let a = cellInst.get(it.cell); if (!a) cellInst.set(it.cell, a = []);
      a.push([im, j, it.m]);
    });
    if (k === 'rock' && !im.instanceColor) im.setColorAt(0, tmp2.set('#7a6a60'));
    im.castShadow = k !== 'lava' && k !== 'ice';
    im.receiveShadow = true;
    im.computeBoundingSphere();
    group.add(im);
    meshes[k] = im;
  }

  // ---------------------------------------------------------------- ruínas dos Silentes
  const stoneMat = pal(std(0x3d3848, { r: 0.8, m: 0.1 }));
  const ruinParts = [];
  const runes = TEX.runes();
  const monoGeo = (() => {
    const g = new THREE.BoxGeometry(0.85, 3.4, 0.42, 1, 4, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i); const k = 1 - (y + 1.7) / 3.4 * 0.28; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
    g.translate(0, 1.7, 0);
    return g;
  })();
  const capGeo = new THREE.ConeGeometry(0.44, 0.5, 4); capGeo.rotateY(Math.PI / 4); capGeo.scale(1, 1, 0.48 / 0.85 * 1.0);
  const daisGeo = new THREE.CylinderGeometry(1.45, 1.75, 0.5, 8);
  const ringGeo = new THREE.TorusGeometry(1.15, 0.045, 4, 32); ringGeo.rotateX(Math.PI / 2);
  const pillarGeo = new THREE.CylinderGeometry(0.17, 0.21, 1, 6); pillarGeo.translate(0, 0.5, 0);
  const shardGeo = new THREE.OctahedronGeometry(0.13, 0); shardGeo.scale(1, 1.8, 1);
  for (const ru of world.ruins) {
    const g = new THREE.Group();
    const r = rng(ru.i * 97 + 5);
    const by = world.areaHeight(Math.floor(ru.x) - 1, Math.floor(ru.z) - 1, 3, 3).min;
    g.position.set(ru.x, by, ru.z);
    g.rotation.y = ru.rot;
    const runeMat = new THREE.MeshStandardMaterial({ color: 0x1e1a28, roughness: 0.35, metalness: 0.55, emissive: 0xb46bff, emissiveMap: runes, emissiveIntensity: 1, flatShading: true });
    const inlay = glowMat(0xb46bff, 1);
    const dais = new THREE.Mesh(daisGeo, stoneMat); dais.position.y = 0.05; dais.receiveShadow = true; dais.castShadow = true; g.add(dais);
    const ring = new THREE.Mesh(ringGeo, inlay); ring.position.y = 0.31; g.add(ring);
    const mono = new THREE.Mesh(monoGeo, runeMat); mono.position.y = 0.28; mono.rotation.z = (r() - 0.5) * 0.08; mono.castShadow = true; g.add(mono);
    const cap = new THREE.Mesh(capGeo, runeMat); cap.position.y = 0.28 + 3.4 + 0.24; cap.castShadow = true; mono.add(cap); cap.position.set(0, 3.64, 0);
    const pillars = 5 + Math.floor(r() * 3);
    for (let k = 0; k < pillars; k++) {
      const a = (k / pillars) * TAU + r() * 0.3;
      const p = new THREE.Mesh(pillarGeo, stoneMat);
      const rad = 1.25 + r() * 0.2;
      p.position.set(Math.cos(a) * rad, 0.25, Math.sin(a) * rad);
      p.scale.set(1, 0.35 + r() * 1.5, 1);
      p.rotation.set((r() - 0.5) * 0.25, r() * 3, (r() - 0.5) * 0.25);
      if (k === 0) { p.rotation.set(0, a, Math.PI / 2 - 0.06); p.position.set(Math.cos(a) * (rad + 0.6), 0.35, Math.sin(a) * (rad + 0.6)); p.scale.set(1, 1.4, 1); }
      p.castShadow = true; p.receiveShadow = true;
      g.add(p);
    }
    const shards = new THREE.Group();
    for (let k = 0; k < 3; k++) {
      const s = new THREE.Mesh(shardGeo, inlay);
      s.position.set(Math.cos(k / 3 * TAU) * 0.8, 0, Math.sin(k / 3 * TAU) * 0.8);
      shards.add(s);
    }
    shards.position.y = 2.2; shards.visible = false;
    g.add(shards);
    const halo = haloSprite(0xb46bff, 3.2, 0.0); halo.position.y = 2.2; g.add(halo);
    bake(g);
    group.add(g);
    ruinParts.push({ ru, g, runeMat, inlay, shards, halo, by, lvl: 0.8 });
  }

  // ---------------------------------------------------------------- atualização
  const hotCol = C('#ff6a22'), purple = C('#b46bff'), magenta = C('#d66bff'), iceGlow = C('#5fd8ff');
  let near = [], nearT = 0;
  const fendaPts = fendaCells.filter((c, k) => k % 2 === 0).map(c => [c % N + 0.5, Math.floor(c / N) + 0.5]);
  const cristalPts = [];
  { // um ponto por aglomerado de cristal
    const used = new Set();
    for (const c of cristalCells) {
      if (used.has(c)) continue;
      const x = c % N, y = Math.floor(c / N);
      for (const o of cristalCells) if (Math.abs(o % N - x) <= 2 && Math.abs(Math.floor(o / N) - y) <= 2) used.add(o);
      cristalPts.push([x + 0.5, y + 0.5]);
    }
  }

  let occSig = '';
  function setOccupied(state) {
    let sig = '';
    for (const id in state.b) { const b = state.b[id]; sig += b.id + ','; }
    if (sig === occSig) return;
    occSig = sig;
    const occ = new Set();
    for (const id in state.b) {
      const b = state.b[id], d = BUILDINGS[b.type];
      if (!d) continue;
      for (let y = b.y; y < b.y + d.h; y++) for (let x = b.x; x < b.x + d.w; x++) occ.add(y * N + x);
    }
    occAtual = occ;
    const touched = new Set();
    for (const [cell, arr] of cellInst) aplicaCelula(cell, arr, touched);
    for (const im of touched) im.instanceMatrix.needsUpdate = true;
  }
  // nível da jazida (4 = cheia ... 1 = quase no fim, 0 = esgotada): as pedras encolhem e somem
  let occAtual = new Set();
  const nivelJz = new Map(), mt = new THREE.Matrix4(), pos3 = new THREE.Vector3(), q3 = new THREE.Quaternion(), sc3 = new THREE.Vector3();
  function aplicaCelula(cell, arr, touched) {
    const lv = nivelJz.has(cell) ? nivelJz.get(cell) : 4;
    const hide = occAtual.has(cell) || lv === 0;
    const k = 0.45 + 0.55 * lv / 4;
    for (const [im, j, m] of arr) {
      if (hide) im.setMatrixAt(j, zero);
      else if (lv >= 4) im.setMatrixAt(j, m);
      else { m.decompose(pos3, q3, sc3); sc3.multiplyScalar(k); pos3.y -= (1 - k) * 0.08; im.setMatrixAt(j, mt.compose(pos3, q3, sc3)); }
      touched.add(im);
    }
  }
  let jzT = 0;
  function setJazidas(state) {
    jzT -= 1; if (jzT > 0 || !state.jz) return;
    jzT = 30; // ~a cada meio segundo
    const touched = new Set();
    for (const key in state.jz) {
      const i = +key, arr = cellInst.get(i);
      if (!arr) continue;
      const resto = jazidaResto(state, world, i);
      const lv = resto <= 0 ? 0 : Math.ceil(resto / capJazida(world.seed, i) * 4);
      if (nivelJz.get(i) === lv) continue;
      nivelJz.set(i, lv);
      aplicaCelula(i, arr, touched);
    }
    for (const im of touched) im.instanceMatrix.needsUpdate = true;
  }

  function update(state, env, lights, target, dt) {
    const t = U.uTime.value, night = env.night, glowF = env.glow;
    setOccupied(state);
    setJazidas(state);
    mats.cristal.emissiveIntensity = 0.3 + glowF * 1.4 + Math.sin(t * 1.3) * 0.12;
    mats.quartzo.emissiveIntensity = 0.05 + glowF * 0.5;
    mats.cobre.emissiveIntensity = 0.05 + glowF * 0.45;
    mats.ice.emissiveIntensity = env.night * 0.12;
    mats.lava.emissiveIntensity = 2.0 + Math.sin(t * 2.3) * 0.6 + Math.sin(t * 5.1) * 0.25;
    // ruínas
    const visited = state.stats?.ruins || [];
    for (const rp of ruinParts) {
      const v = visited.includes(rp.ru.i);
      const want = v ? 2.2 : 0.7;
      rp.lvl += (want - rp.lvl) * Math.min(1, dt * 1.5);
      const pulse = 0.75 + 0.25 * Math.sin(t * (v ? 1.6 : 0.8) + rp.ru.i);
      rp.runeMat.emissiveIntensity = rp.lvl * pulse * (0.6 + glowF * 0.8);
      rp.inlay.emissiveIntensity = rp.lvl * 1.3 * pulse;
      rp.shards.visible = v;
      if (v) { rp.shards.rotation.y = t * 0.6; rp.shards.position.y = 2.3 + Math.sin(t * 1.2) * 0.15; rp.shards.children.forEach((s, k) => { s.rotation.y = t * 2 + k; }); }
      rp.halo.material.opacity = (v ? 0.55 : 0.18) * pulse * (0.3 + glowF);
      lights.add('ru' + rp.ru.i, rp.ru.x + 1.6, rp.by + 2.2, rp.ru.z + 0.6, purple, (v ? 5 : 2) * pulse * (0.4 + glowF), 9, v ? 1.3 : 0.8);
    }
    // fendas: luz + vapor
    nearT -= dt;
    if (nearT <= 0) {
      nearT = 0.5;
      near = fendaPts.filter(p => Math.abs(p[0] - target.x) < 32 && Math.abs(p[1] - target.z) < 32);
    }
    for (let k = 0; k < near.length; k++) {
      const p = near[k];
      const hy = world.heightAt(p[0], p[1]);
      if (k % 3 === 0) lights.add('fe' + p[0] + ':' + p[1], p[0], hy + 1.0, p[1], hotCol, 2.2 + Math.sin(t * 2.3 + k) * 0.5, 6, 0.7);
      if (fx && Math.random() < dt * 0.8) fx.steam(p[0] + (Math.random() - 0.5) * 0.8, hy + 0.1, p[1] + (Math.random() - 0.5) * 0.8, 0.9);
    }
    if (glowF > 0.05) for (const p of cristalPts) {
      if (Math.abs(p[0] - target.x) > 40 || Math.abs(p[1] - target.z) > 40) continue;
      lights.add('cr' + p[0] + ':' + p[1], p[0], world.heightAt(p[0], p[1]) + 1.8, p[1], magenta, 2.5 * glowF, 7, 0.75);
    }
  }

  return { group, mesh, update, setOccupied, ruinParts };
}
