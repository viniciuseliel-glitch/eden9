// Cabos: todos num só InstancedMesh; a catenária (cai no meio), o balanço com o vento e o pulso de energia
// são calculados no shader a partir dos atributos por instância (ponta A, ponta B, energizado, fase).
import * as THREE from 'three';
import * as sim from '../sim/index.js';
import { U } from './common.js';

const SEG = 18, RAD = 5;

function cableGeometry() {
  const pos = [], idx = [];
  for (let i = 0; i <= SEG; i++) {
    const t = i / SEG;
    for (let j = 0; j < RAD; j++) {
      const a = j / RAD * Math.PI * 2;
      pos.push(t, Math.cos(a), Math.sin(a));
    }
  }
  for (let i = 0; i < SEG; i++) for (let j = 0; j < RAD; j++) {
    const a = i * RAD + j, b = i * RAD + (j + 1) % RAD, c = a + RAD, d = b + RAD;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map(() => 0), 3));
  g.setIndex(idx);
  return g;
}

const VS_HEAD = /* glsl */`
attribute vec3 iA; attribute vec3 iB; attribute float iE; attribute float iPh; attribute float iD;
uniform float uTime; uniform float uWind; uniform float uRad;
varying float vT; varying float vE; varying float vLen; varying float vD;
`;
const VS_NORMAL = /* glsl */`
float ct = position.x;
vec3 AB = iB - iA; float clen = length( AB );
float sag = 0.15 + clen * 0.075;
vec3 side = normalize( cross( AB, vec3( 0.0, 1.0, 0.0 ) ) + vec3( 1e-4, 0.0, 1e-4 ) );
float bell = 4.0 * ct * ( 1.0 - ct );
float sw = ( 0.2 + uWind * 1.0 ) * sin( uTime * ( 1.1 + uWind * 1.6 ) + iPh ) * 0.1 * ( 0.4 + clen * 0.12 );
float sv = 0.03 * sin( uTime * 2.3 + iPh * 2.0 ) * uWind;
vec3 cP = iA + AB * ct + vec3( 0.0, -sag * bell + sv * bell, 0.0 ) + side * sw * bell;
float db = 4.0 * ( 1.0 - 2.0 * ct );
vec3 T = normalize( AB + vec3( 0.0, -sag * db, 0.0 ) + side * sw * db );
vec3 Nn = normalize( cross( side, T ) );
vec3 Bn = normalize( cross( T, Nn ) );
vec3 objectNormal = Nn * position.y + Bn * position.z;
cP += objectNormal * uRad;
vT = ct; vE = iE; vLen = clen; vD = iD;
#ifdef USE_TANGENT
  vec3 objectTangent = vec3( tangent.xyz );
#endif
`;
const FS_HEAD = /* glsl */`
uniform float uTime; uniform float uDash; uniform vec3 uDashCol;
varying float vT; varying float vE; varying float vLen; varying float vD;
`;
const FS_EMIT = /* glsl */`
#include <emissivemap_fragment>
float cs = ( vD < 0.0 ? 1.0 - vT : vT ) * vLen; // o pulso anda no sentido da energia (da fonte para quem consome)
if ( uDash > 0.5 ) {
  if ( fract( cs * 2.2 - uTime * 2.0 ) > 0.55 ) discard;
  totalEmissiveRadiance += uDashCol * 1.8;
} else {
  // pulso com cabeça forte e rastro que vai sumindo para trás (mostra o sentido)
  // q = 0 na cabeça do pulso (que anda para cs maior); q cresce para trás, onde fica o rastro
  float ph = fract( uTime * 0.9 - cs * 0.22 );
  float pulse = smoothstep( 0.0, 0.015, ph ) * ( 1.0 - smoothstep( 0.015, 0.16, ph ) );
  totalEmissiveRadiance += vec3( 0.35, 1.0, 0.95 ) * vE * abs( vD ) * pulse * 2.4;
}
`;

function cableMaterial(dash, col = [1.0, 0.85, 0.35], rad = 0.032, base = 0x553a10) {
  const m = new THREE.MeshStandardMaterial({ color: dash ? base : 0x17191d, roughness: 0.55, metalness: 0.2, envMapIntensity: 0.4 });
  const uDash = { value: dash ? 1 : 0 }, uRad = { value: dash ? rad : 0.024 }, uDashCol = { value: new THREE.Vector3(...col) };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = U.uTime; sh.uniforms.uWind = U.uWind; sh.uniforms.uDash = uDash; sh.uniforms.uRad = uRad; sh.uniforms.uDashCol = uDashCol;
    sh.vertexShader = VS_HEAD + sh.vertexShader
      .replace('#include <beginnormal_vertex>', VS_NORMAL)
      .replace('#include <begin_vertex>', 'vec3 transformed = cP;');
    sh.fragmentShader = FS_HEAD + sh.fragmentShader.replace('#include <emissivemap_fragment>', FS_EMIT);
  };
  m.customProgramCacheKey = () => 'cable3';
  return m;
}

export function createCables(world, scene, buildings) {
  const geo = cableGeometry();
  let cap = 0, mesh = null, aA, aB, aE, aP, aD;
  const mat = cableMaterial(false);
  function ensure(n) {
    if (n <= cap) return;
    cap = Math.max(32, cap * 2, n);
    if (mesh) { scene.remove(mesh); mesh.dispose(); }
    const g = geo.clone();
    aA = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    aB = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    aE = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
    aP = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
    aD = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
    g.setAttribute('iA', aA); g.setAttribute('iB', aB); g.setAttribute('iE', aE);
    g.setAttribute('iPh', aP); g.setAttribute('iD', aD);
    mesh = new THREE.InstancedMesh(g, mat, cap);
    mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = false;
    scene.add(mesh);
  }
  ensure(32);

  // cabo provisório
  const tg = geo.clone();
  const tA = new THREE.InstancedBufferAttribute(new Float32Array(3), 3), tB = new THREE.InstancedBufferAttribute(new Float32Array(3), 3);
  tg.setAttribute('iA', tA); tg.setAttribute('iB', tB);
  tg.setAttribute('iE', new THREE.InstancedBufferAttribute(new Float32Array([1]), 1));
  tg.setAttribute('iPh', new THREE.InstancedBufferAttribute(new Float32Array([0.5]), 1));
  tg.setAttribute('iD', new THREE.InstancedBufferAttribute(new Float32Array([1]), 1));
  const temp = new THREE.InstancedMesh(tg, cableMaterial(true), 1);
  temp.frustumCulled = false; temp.visible = false;
  scene.add(temp);

  // fio marcado para cortar (vermelho tracejado, um pouco mais grosso)
  const cg = geo.clone();
  const kA = new THREE.InstancedBufferAttribute(new Float32Array(3), 3), kB = new THREE.InstancedBufferAttribute(new Float32Array(3), 3);
  cg.setAttribute('iA', kA); cg.setAttribute('iB', kB);
  cg.setAttribute('iE', new THREE.InstancedBufferAttribute(new Float32Array([1]), 1));
  cg.setAttribute('iPh', new THREE.InstancedBufferAttribute(new Float32Array([0.5]), 1));
  cg.setAttribute('iD', new THREE.InstancedBufferAttribute(new Float32Array([1]), 1));
  const cutM = cableMaterial(true, [0.9, 0.02, 0.01], 0.05, 0x8a0d08);
  const cut = new THREE.InstancedMesh(cg, cutM, 1);
  cut.frustumCulled = false; cut.visible = false;
  scene.add(cut);

  let timer = 0, lastN = -1;
  function update(state, ctx, dt) {
    timer -= dt;
    const cs = state.cables || [];
    if (timer <= 0 || cs.length !== lastN) {
      timer = 0.25; lastN = cs.length;
      ensure(cs.length);
      let n = 0;
      const fluxo = sim.fluxoCabos(state, world);
      for (let ci = 0; ci < cs.length; ci++) {
        const c = cs[ci];
        const A = buildings.connectorPos(c.a), B = buildings.connectorPos(c.b);
        if (!A || !B) continue;
        aA.setXYZ(n, A.x, A.y, A.z); aB.setXYZ(n, B.x, B.y, B.z);
        const ns = sim.netStats(state, world, c.a);
        aE.setX(n, ns && (ns.gen > 0.01 || ns.stored > 0.5) ? Math.max(0.25, Math.min(1, ns.sat || 0)) : 0);
        aP.setX(n, (c.a * 1.37 + c.b * 2.11) % 6.28);
        aD.setX(n, fluxo[ci] || 0);
        n++;
      }
      mesh.count = n;
      aA.needsUpdate = aB.needsUpdate = aE.needsUpdate = aP.needsUpdate = aD.needsUpdate = true;
    }
    // provisório
    const from = ctx.cableFrom != null ? buildings.connectorPos(ctx.cableFrom) : null;
    if (from && ctx.pointer) {
      temp.visible = true;
      tA.setXYZ(0, from.x, from.y, from.z);
      tB.setXYZ(0, ctx.pointer.x, world.heightAt(ctx.pointer.x, ctx.pointer.z) + 0.5, ctx.pointer.z);
      tA.needsUpdate = tB.needsUpdate = true;
    } else temp.visible = false;
    const k = ctx.cutCable;
    const KA = k ? buildings.connectorPos(k.a) : null, KB = k ? buildings.connectorPos(k.b) : null;
    if (KA && KB) {
      cut.visible = true;
      kA.setXYZ(0, KA.x, KA.y + 0.01, KA.z); kB.setXYZ(0, KB.x, KB.y + 0.01, KB.z);
      kA.needsUpdate = kB.needsUpdate = true;
    } else cut.visible = false;
  }
  return { update };
}
