// Modelos procedurais das construções (low-poly). Cada modelo é construído virado para +x (frente = rot 0),
// centrado na origem, com o chão (topo da fundação) em y = 0.
// MODELS[type](root, own) → { conn:[x,y,z], led:[x,y,z], tick(info) }
import * as THREE from 'three';
import { ITEMS, RECIPES, BUILDINGS, nivelMul } from '../data.js';
import { U, TAU, clamp, lerp, G, std, glowMat, TEX, haloSprite, color, xf, pal } from './common.js';
import { cropGeometry, cropMaterials, stageOf, stageScale } from './crops.js';

const UP = new THREE.Vector3(0, 1, 0);
const C = (h) => new THREE.Color(h);

// ---------------------------------------------------------------- materiais compartilhados
let M = null;
export function mats() {
  if (M) return M;
  M = {
    hull: std(0xe6e0d2, { r: 0.55, m: 0.2 }),
    hull2: std(0xb7bfca, { r: 0.4, m: 0.55 }),
    dark: std(0x3a404a, { r: 0.45, m: 0.6 }),
    darker: std(0x22252b, { r: 0.6, m: 0.4 }),
    orange: std(0xff8a2a, { r: 0.5, m: 0.2 }),
    teal: std(0x2fb8b0, { r: 0.45, m: 0.3 }),
    yellow: std(0xffc533, { r: 0.5, m: 0.2 }),
    copper: std(0xc87533, { r: 0.3, m: 0.85 }),
    glass: std(0xa8dcff, { r: 0.05, m: 0.1, t: true, o: 0.32, env: 1.8, dw: false }),
    concrete: std(0x8a8279, { r: 0.95, m: 0.0 }),
    trim: std(0x565b63, { r: 0.5, m: 0.65 }),
    rubber: std(0x1c1e22, { r: 0.9, m: 0.0 }),
    brick: std(0x7a4a3a, { r: 0.9, m: 0.0 }),
    stone: std(0x5e5650, { r: 0.85, m: 0.05 }),
    ceramic: std(0xd8eef5, { r: 0.15, m: 0.0, env: 1.4 }),
    white: std(0xf4f2ec, { r: 0.35, m: 0.1 }),
    panel: new THREE.MeshStandardMaterial({ map: TEX.solar(), roughness: 0.22, metalness: 0.55, envMapIntensity: 1.6 }),
    hullTex: new THREE.MeshStandardMaterial({ map: TEX.panel(), roughness: 0.5, metalness: 0.15, flatShading: true }),
    hazard: new THREE.MeshStandardMaterial({ map: TEX.hazard(), roughness: 0.6, metalness: 0.1 }),
    screen: new THREE.MeshStandardMaterial({ color: 0x050505, emissive: 0xffffff, emissiveMap: TEX.screen(), emissiveIntensity: 1.2, roughness: 0.3 }),
    ledG: glowMat(0x3dff6a, 2.5), ledA: glowMat(0xffb020, 2.5), ledR: glowMat(0xff2a2a, 2.5), ledOff: std(0x202226, { r: 0.4 }),
    arrow: new THREE.MeshBasicMaterial({ color: 0xffc040, transparent: true, opacity: 0.85, depthWrite: false }),
    knob: glowMat(0x7ff6ff, 0.6, 0xc87533),
  };
  for (const k of ['hull', 'hull2', 'dark', 'darker', 'orange', 'teal', 'yellow', 'copper', 'concrete', 'trim', 'rubber', 'brick', 'stone', 'ceramic', 'white', 'ledOff']) pal(M[k]);
  return M;
}

// ---------------------------------------------------------------- ajudantes
function add(p, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = null) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  if (s !== null) { if (typeof s === 'number') m.scale.setScalar(s); else m.scale.set(s[0], s[1], s[2]); }
  const tr = mat.transparent || mat.blending === THREE.AdditiveBlending;
  m.castShadow = !tr; m.receiveShadow = !tr;
  p.add(m);
  return m;
}
const tmpV = new THREE.Vector3();
function strut(p, a, b, r, mat, seg = 5) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const v = tmpV.subVectors(B, A); const len = v.length();
  const m = new THREE.Mesh(G.cyl(r, r, 1, seg), mat);
  m.scale.y = len;
  m.position.copy(A).addScaledVector(v, 0.5);
  m.quaternion.setFromUnitVectors(UP, v.normalize());
  m.castShadow = true; m.receiveShadow = true;
  p.add(m);
  return m;
}
function bolts(p, n, r, y, mat, ax = 'y') {
  for (let k = 0; k < n; k++) {
    const a = k / n * TAU;
    const m = add(p, G.cyl(0.03, 0.03, 0.04, 6), mat, Math.cos(a) * r, y, Math.sin(a) * r);
    m.castShadow = false;
  }
}

// Bolha de ar (fresnel aditivo) — raio do oxigênio
const BUB_VS = /* glsl */`
varying vec3 vN; varying vec3 vV; varying vec3 vP;
void main() {
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  vN = normalize( normalMatrix * normal ); vV = normalize( -mv.xyz ); vP = position;
  gl_Position = projectionMatrix * mv;
}`;
const BUB_FS = /* glsl */`
uniform vec3 uCol; uniform float uOp; uniform float uTime;
varying vec3 vN; varying vec3 vV; varying vec3 vP;
void main() {
  // max(0): de frente, o arredondamento deixava a base < 0 e pow() dava NaN (quadrados pretos no bloom)
  float f = pow( max( 0.0, 1.0 - abs( dot( normalize( vN ), normalize( vV ) ) ) ), 2.2 );
  float hex = smoothstep( 0.92, 1.0, abs( sin( vP.x * 14.0 + vP.y * 6.0 ) * sin( vP.z * 14.0 - vP.y * 6.0 ) ) );
  float wave = 0.65 + 0.35 * sin( uTime * 1.4 - vP.y * 6.0 );
  float a = ( f * 0.9 + hex * 0.12 + 0.025 ) * uOp * wave;
  gl_FragColor = vec4( uCol * a, a );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const bubbleBase = new THREE.ShaderMaterial({
  uniforms: { uCol: { value: new THREE.Color(0x5fe8ff) }, uOp: { value: 0.5 }, uTime: U.uTime },
  vertexShader: BUB_VS, fragmentShader: BUB_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
});
export function bubbleMat() { const m = bubbleBase.clone(); m.uniforms.uTime = U.uTime; return m; }
const bubbleGeo = new THREE.SphereGeometry(1, 32, 16, 0, TAU, 0, Math.PI / 2);

// Cúpula geodésica (meia icosfera) com triângulos de janela no grupo 1
function domeGeo(r) {
  const ico = new THREE.IcosahedronGeometry(r, 1);
  const p = ico.attributes.position;
  const keep = [], win = [];
  for (let i = 0; i < p.count; i += 3) {
    const cy = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3;
    if (cy < -0.02) continue;
    const tri = [];
    for (let j = 0; j < 3; j++) tri.push(p.getX(i + j), Math.max(0, p.getY(i + j)), p.getZ(i + j));
    const cx = (tri[0] + tri[3] + tri[6]) / 3, cz = (tri[2] + tri[5] + tri[8]) / 3;
    const isWin = cy > r * 0.12 && cy < r * 0.75 && ((Math.atan2(cz, cx) * 3.0 / Math.PI) % 1 + 1) % 1 < 0.42 && (i / 3) % 2 === 0;
    (isWin ? win : keep).push(...tri);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...keep, ...win], 3));
  g.computeVertexNormals();
  g.addGroup(0, keep.length / 3, 0);
  g.addGroup(keep.length / 3, win.length / 3, 1);
  return g;
}

// ---------------------------------------------------------------- modelos
export const MODELS = {
  capsula(root, own) {
    const m = mats();
    const pod = new THREE.Group();
    pod.position.set(0, 0.42, 0); pod.rotation.set(0.12, 0, Math.PI / 2 - 0.22);
    root.add(pod);
    const prof = [[0, -1.0], [0.3, -0.97], [0.52, -0.78], [0.62, -0.35], [0.62, 0.3], [0.52, 0.7], [0.3, 0.93], [0.0, 1.0]].map(([r, y]) => new THREE.Vector2(r, y));
    add(pod, G.get('podLathe', () => new THREE.LatheGeometry(prof, 12)), m.white);
    add(pod, G.tor(0.6, 0.05, 4, 16), m.orange, 0, -0.25, 0, Math.PI / 2);
    add(pod, G.tor(0.62, 0.04, 4, 16), m.orange, 0, 0.32, 0, Math.PI / 2);
    for (let k = 0; k < 10; k++) { const a = k / 10 * TAU; add(pod, G.cyl(0.025, 0.025, 0.05, 5), m.trim, Math.cos(a) * 0.64, 0.05, Math.sin(a) * 0.64, 0, 0, Math.PI / 2); }
    // escotilha e janela
    const winMat = own(glowMat(0xffc98a, 1.5, 0x332211));
    add(pod, G.tor(0.15, 0.035, 4, 12), m.trim, 0.05, 0.2, 0.6, 0, 0, 0);
    add(pod, G.cyl(0.14, 0.14, 0.03, 10), winMat, 0.05, 0.2, 0.6, Math.PI / 2);
    add(pod, G.cyl(0.26, 0.26, 0.04, 10), m.darker, -0.1, -0.35, -0.58, Math.PI / 2);
    // aletas traseiras
    for (let k = 0; k < 3; k++) { const a = k / 3 * TAU; add(pod, G.box(0.04, 0.35, 0.3), m.orange, Math.cos(a) * 0.5, -0.85, Math.sin(a) * 0.5, 0, -a, 0); }
    // bico com bocal queimado
    add(pod, G.cyl(0.22, 0.32, 0.18, 8), m.dark, 0, -1.04, 0);
    // tampa da escotilha caída no chão
    add(root, G.cyl(0.28, 0.28, 0.05, 10), m.white, -0.25, 0.03, -0.95, 0.05, 0, 0.12);
    // antena torta
    const ant = add(pod, G.cyl(0.015, 0.02, 0.7, 4), m.trim, 0.45, 0.55, 0.2, 0, 0, -0.6);
    const beaconMat = own(glowMat(0xff3a2a, 2));
    const beacon = add(root, G.sph(0.06, 6, 4), beaconMat, 0.55, 1.12, 0.05);
    // destroços e marca de queimado
    const sc = new THREE.Mesh(G.plane(3.4, 3.4), new THREE.MeshBasicMaterial({ map: TEX.scorch(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    sc.rotation.x = -Math.PI / 2; sc.position.y = 0.03; root.add(sc);
    add(root, G.box(0.35, 0.03, 0.22), m.hull2, 0.75, 0.04, 0.8, 0.1, 0.6, 0.05);
    add(root, G.box(0.22, 0.03, 0.18), m.orange, -0.85, 0.04, 0.6, -0.1, 1.2, 0.08);
    const halo = haloSprite(0xffb070, 1.6, 0.4); halo.position.set(0.1, 0.55, 0.75); root.add(halo);
    return {
      conn: [-0.75, 0.95, 0.2], led: [0.15, 0.95, 0.45], noBase: true,
      tick(I) {
        const blink = (Math.sin(I.t * 3) > 0.6) ? 1 : 0.15;
        beaconMat.emissiveIntensity = 0.5 + blink * 3;
        winMat.emissiveIntensity = 0.6 + I.glow * 1.4;
        halo.material.opacity = I.glow * 0.12;
        I.L('cap', 0.2, 1.1, 1.7, C_WARM, 2.2 * I.glow + 0.2, 6, 1.4);
      },
    };
  },

  solar(root, own) {
    const m = mats();
    add(root, G.cyl(0.25, 0.32, 0.12, 8), m.dark, 0, 0.06, 0);
    add(root, G.cyl(0.07, 0.08, 0.75, 6), m.hull2, 0, 0.45, 0);
    add(root, G.box(0.2, 0.22, 0.14), m.hull, -0.05, 0.35, 0.13);
    const pivot = new THREE.Group(); pivot.position.set(0, 0.9, 0); pivot.rotation.x = -1.0; root.add(pivot);
    add(pivot, G.box(0.18, 0.12, 0.12), m.dark, 0, 0, 0);
    const panel = new THREE.Group(); panel.position.z = 0.06; pivot.add(panel);
    add(panel, G.box(1.84, 1.18, 0.05), m.trim, 0, 0, 0);
    const face = add(panel, G.plane(1.78, 1.12), m.panel, 0, 0, 0.027); face.castShadow = false;
    add(panel, G.box(1.6, 0.04, 0.04), m.dark, 0, -0.3, -0.04); add(panel, G.box(1.6, 0.04, 0.04), m.dark, 0, 0.3, -0.04);
    const q = new THREE.Quaternion(), wp = new THREE.Vector3(), dir = new THREE.Vector3(), tmpO = new THREE.Object3D();
    let init = false;
    return {
      conn: [-0.12, 0.46, 0.22], led: [-0.05, 0.42, 0.205],
      tick(I) {
        // painel segue o sol; à noite fica deitado
        const sd = I.env.sunDir;
        if (I.env.e > 0.02 && !I.b.off) dir.set(sd.x, Math.max(0.3, sd.y), sd.z).normalize(); else dir.set(0.05, 1, 0.02).normalize();
        pivot.getWorldPosition(wp);
        tmpO.position.copy(wp); tmpO.lookAt(wp.x + dir.x, wp.y + dir.y, wp.z + dir.z); tmpO.updateMatrixWorld();
        // converte para o espaço do pai
        root.getWorldQuaternion(q).invert();
        q.multiply(tmpO.quaternion);
        if (!init) { pivot.quaternion.copy(q); init = true; } else pivot.quaternion.slerp(q, 1 - Math.exp(-1.5 * I.dt));
      },
    };
  },

  turbina(root, own) {
    const m = mats();
    add(root, G.box(0.7, 0.18, 0.7), m.concrete, 0, 0.09, 0);
    add(root, G.cyl(0.07, 0.15, 3.3, 7), m.white, 0, 1.83, 0);
    add(root, G.tor(0.12, 0.025, 4, 10), m.orange, 0, 1.2, 0, Math.PI / 2);
    const nac = new THREE.Group(); nac.position.y = 3.55; root.add(nac);
    add(nac, G.box(0.55, 0.22, 0.22), m.white, -0.05, 0, 0);
    add(nac, G.box(0.2, 0.05, 0.24), m.orange, -0.2, 0.12, 0);
    const rotor = new THREE.Group(); rotor.position.x = 0.28; nac.add(rotor);
    add(rotor, G.cone(0.1, 0.22, 8), m.hull, 0.08, 0, 0, 0, 0, -Math.PI / 2);
    const bladeGeo = G.get('blade', () => { const g = new THREE.BoxGeometry(0.03, 1.3, 0.13); g.translate(0, 0.7, 0); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setZ(i, p.getZ(i) * (1.2 - y / 1.6)); } g.computeVertexNormals(); return g; });
    for (let k = 0; k < 3; k++) add(rotor, bladeGeo, m.white, 0, 0, 0, k / 3 * TAU, 0, 0).rotation.set(k / 3 * TAU, 0.25, 0);
    const bMat = own(glowMat(0xff2020, 1));
    add(nac, G.sph(0.04, 6, 4), bMat, -0.2, 0.16, 0);
    let ang = 0;
    return {
      conn: [0.3, 0.3, 0.3], led: [0.25, 0.19, 0.36],
      tick(I) {
        const wd = U.uWindDir.value;
        const yawW = Math.atan2(wd.y, -wd.x);
        nac.rotation.y = yawW - I.rotY;
        const sp = I.b.off ? 0 : (0.6 + I.env.wind * 7);
        ang += sp * I.dt;
        rotor.rotation.x = ang;
        bMat.emissiveIntensity = (Math.sin(I.t * 2.5) > 0.7 ? 3 : 0.2) * (0.3 + I.glow);
      },
    };
  },

  gerador_bio(root, own) {
    const m = mats();
    add(root, G.box(1.3, 0.95, 1.25), m.dark, -0.15, 0.475, 0);
    add(root, G.box(1.34, 0.08, 1.29), m.orange, -0.15, 0.96, 0);
    const fireMat = own(glowMat(0xff7a1a, 0.2, 0x110500));
    add(root, G.tor(0.26, 0.05, 5, 12), m.trim, 0.51, 0.45, 0, 0, Math.PI / 2);
    const fire = add(root, G.cyl(0.24, 0.24, 0.04, 12), fireMat, 0.5, 0.45, 0, 0, 0, Math.PI / 2);
    for (let k = -1; k <= 1; k++) add(root, G.box(0.03, 0.42, 0.025), m.darker, 0.54, 0.45, k * 0.1);
    add(root, G.cyl(0.13, 0.15, 1.5, 8), m.trim, -0.55, 1.4, -0.38);
    add(root, G.cyl(0.18, 0.18, 0.08, 8), m.darker, -0.55, 2.15, -0.38);
    add(root, G.cyl(0.36, 0.22, 0.4, 4), m.orange, -0.25, 1.2, 0.32, 0, Math.PI / 4);
    add(root, G.cyl(0.18, 0.18, 0.9, 8), m.hull2, 0.15, 0.25, 0.78, Math.PI / 2);
    add(root, G.cyl(0.04, 0.04, 0.8, 5), m.copper, -0.7, 0.55, 0.65, Math.PI / 2);
    const halo = haloSprite(0xff8a3a, 1.2, 0); halo.position.set(0.62, 0.45, 0); root.add(halo);
    return {
      conn: [-0.75, 1.05, 0.62], led: [0.52, 0.85, 0.45], out: false,
      tick(I) {
        const on = (I.b.gen || 0) > 0.01;
        const fl = on ? 1.6 + Math.sin(I.t * 13) * 0.4 + Math.sin(I.t * 7.3) * 0.3 : 0.08;
        fireMat.emissiveIntensity = fl * (on ? 1.6 : 1);
        halo.material.opacity = on ? 0.5 + Math.sin(I.t * 11) * 0.1 : 0;
        if (on) {
          I.L('bio', 1.4, 0.7, 0, C_FIRE, 4 * (fl / 1.6), 7, 1.1);
          if (I.near && Math.random() < I.dt * 7) I.emit('smoke', -0.55, 2.2, -0.38, 0.8);
          if (I.near && Math.random() < I.dt * 3) I.emit('ember', -0.55, 2.2, -0.38);
        }
      },
    };
  },

  geotermico(root, own) {
    const m = mats();
    add(root, G.cyl(0.85, 0.95, 0.3, 10), m.concrete, 0, 0.15, 0);
    const hotMat = own(glowMat(0xff5a14, 2, 0x220800));
    add(root, G.tor(0.82, 0.06, 4, 20), hotMat, 0, 0.3, 0, Math.PI / 2);
    add(root, G.cyl(0.6, 0.7, 0.7, 10), m.hull2, 0, 0.65, 0);
    add(root, G.sph(0.6, 10, 4), m.hull2, 0, 1.0, 0, 0, 0, 0, [1, 0.5, 1]);
    add(root, G.box(0.5, 0.35, 0.5), m.orange, 0, 1.42, 0);
    const fan = new THREE.Group(); fan.position.set(0, 1.62, 0); root.add(fan);
    for (let k = 0; k < 4; k++) add(fan, G.box(0.38, 0.02, 0.08), m.dark, 0, 0, 0, 0, k * Math.PI / 2, 0).geometry;
    for (const [x, z] of [[0.75, 0.75], [-0.75, 0.75], [0.75, -0.75], [-0.75, -0.75]]) {
      add(root, G.cyl(0.08, 0.08, 0.6, 6), m.copper, x, 0.3, z);
      strut(root, [x, 0.55, z], [x * 0.6, 0.8, z * 0.6], 0.07, m.copper, 6);
    }
    add(root, G.cyl(0.1, 0.12, 1.2, 6), m.trim, 0.6, 0.9, -0.55);
    add(root, G.cyl(0.1, 0.12, 0.9, 6), m.trim, -0.6, 0.75, 0.55);
    return {
      conn: [-0.85, 0.7, -0.6], led: [0.62, 0.62, 0.25],
      tick(I) {
        const on = (I.b.gen || 0) > 0.01;
        hotMat.emissiveIntensity = (on ? 2.2 : 0.8) + Math.sin(I.t * 2.2) * 0.5;
        fan.rotation.y += I.dt * (on ? 9 : 0.5);
        I.L('geo', 1.5, 1.0, 0, C_FIRE, on ? 4 : 2, 7, 1);
        if (I.near && on) {
          if (Math.random() < I.dt * 5) I.emit('steam', 0.6, 1.55, -0.55, 1.2);
          if (Math.random() < I.dt * 4) I.emit('steam', -0.6, 1.25, 0.55, 1);
        }
      },
    };
  },

  bateria(root, own) {
    const m = mats();
    add(root, G.box(0.8, 0.1, 0.8), m.dark, 0, 0.05, 0);
    for (const z of [-0.18, 0.18]) {
      add(root, G.cyl(0.17, 0.17, 0.85, 10), m.teal, -0.12, 0.52, z);
      add(root, G.cyl(0.175, 0.175, 0.05, 10), m.hull, -0.12, 0.96, z);
      add(root, G.cyl(0.04, 0.04, 0.08, 6), m.copper, -0.12, 1.02, z);
    }
    add(root, G.box(0.08, 0.82, 0.26), m.darker, 0.23, 0.5, 0);
    const barMat = own(glowMat(0x3dff6a, 1.8));
    const barGeo = G.get('batbar', () => { const g = new THREE.BoxGeometry(0.03, 0.74, 0.17); g.translate(0, 0.37, 0); return g; });
    const bar = add(root, barGeo, barMat, 0.275, 0.13, 0); bar.castShadow = false; bar.userData.dyn = true;
    for (let k = 1; k < 5; k++) add(root, G.box(0.035, 0.012, 0.2), m.darker, 0.28, 0.13 + k * 0.148, 0).castShadow = false;
    const cR = C('#ff3a2a'), cA = C('#ffb020'), cG = C('#3dff6a');
    return {
      conn: [-0.12, 1.07, 0.18], led: [0.25, 0.97, 0.1],
      tick(I) {
        const f = clamp((I.b.charge || 0) / I.batCap, 0, 1);
        bar.scale.y = Math.max(0.02, f);
        barMat.emissive.copy(f < 0.5 ? cR.clone().lerp(cA, f * 2) : cA.clone().lerp(cG, (f - 0.5) * 2));
        barMat.emissiveIntensity = 1.4 + (I.charging ? Math.sin(I.t * 5) * 0.6 : 0);
      },
    };
  },

  poste(root, own) {
    const m = mats();
    add(root, G.box(0.36, 0.2, 0.36), m.concrete, 0, 0.1, 0);
    add(root, G.cyl(0.05, 0.08, 2.8, 6), m.trim, 0, 1.5, 0);
    add(root, G.box(0.07, 0.07, 0.9), m.dark, 0, 2.55, 0);
    for (const [y, z] of [[2.62, -0.4], [2.62, 0.4], [2.95, 0]]) {
      for (let k = 0; k < 3; k++) add(root, G.cyl(0.075 - k * 0.012, 0.075 - k * 0.012, 0.035, 8), m.ceramic, 0, y + k * 0.05, z);
    }
    add(root, G.cyl(0.03, 0.03, 0.08, 5), m.trim, 0, 2.88, 0);
    return { conn: [0, 3.1, 0], led: [0.06, 1.0, 0] };
  },

  oxigenador(root, own) {
    const m = mats();
    add(root, G.cyl(0.62, 0.66, 1.0, 12), m.hull, 0, 0.5, 0);
    const ringMat = own(glowMat(0x4ff0ff, 1.5));
    add(root, G.cyl(0.67, 0.67, 0.08, 12), ringMat, 0, 0.62, 0);
    add(root, G.cyl(0.6, 0.6, 0.06, 12), m.dark, 0, 1.02, 0);
    add(root, G.tor(0.52, 0.05, 4, 16), m.hull2, 0, 1.06, 0, Math.PI / 2);
    const fan = new THREE.Group(); fan.position.y = 1.07; root.add(fan);
    for (let k = 0; k < 5; k++) add(fan, G.box(0.46, 0.02, 0.12), m.hull2, 0, 0, 0, 0.25, k / 5 * TAU, 0).position.set(0, 0, 0);
    add(fan, G.cyl(0.08, 0.08, 0.06, 8), m.orange, 0, 0.02, 0);
    for (const [x, z] of [[0.7, 0.62], [0.7, -0.62]]) { add(root, G.cyl(0.18, 0.18, 0.7, 8), m.teal, x, 0.35, z); add(root, G.sph(0.18, 8, 4), m.teal, x, 0.7, z, 0, 0, 0, [1, 0.6, 1]); }
    strut(root, [0.7, 0.5, 0.45], [0.5, 0.5, 0.3], 0.04, m.copper);
    strut(root, [0.7, 0.5, -0.45], [0.5, 0.5, -0.3], 0.04, m.copper);
    const bub = new THREE.Mesh(bubbleGeo, own(bubbleMat()));
    bub.renderOrder = 3; bub.castShadow = false; root.add(bub);
    let rad = 0.01;
    return {
      conn: [-0.75, 0.75, 0.6], led: [0.62, 0.85, 0.0], bubble: bub,
      tick(I) {
        const on = !I.b.off && I.sat > 0.5;
        const want = on ? BUILDINGS.oxigenador.raioO2 * nivelMul(I.b) * Math.min(1, 0.4 + 0.6 * I.sat) : 0.01;
        rad += (want - rad) * Math.min(1, I.dt * 2);
        bub.visible = rad > 0.05 && I.showBubble;
        bub.scale.setScalar(rad);
        bub.material.uniforms.uOp.value = 0.35 + I.glow * 0.25;
        ringMat.emissiveIntensity = on ? 1.4 + Math.sin(I.t * 2) * 0.5 : 0.05;
        fan.rotation.y += I.dt * (on ? 6 * I.sat : 0);
        if (on) I.L('oxi', 0, 2.0, 0, C_CYAN, 2, 6, 0.8);
      },
    };
  },

  aquecedor(root, own) {
    const m = mats();
    add(root, G.box(0.55, 0.75, 0.62), m.dark, -0.05, 0.375, 0);
    add(root, G.box(0.57, 0.06, 0.64), m.orange, -0.05, 0.78, 0);
    const coil = own(glowMat(0xff5a1a, 0.1, 0x2a1008));
    for (let k = 0; k < 5; k++) add(root, G.box(0.04, 0.05, 0.46), coil, 0.24, 0.18 + k * 0.11, 0);
    for (let k = 0; k < 5; k++) add(root, G.box(0.42, 0.14, 0.02), m.trim, -0.08, 0.88, -0.22 + k * 0.11);
    const halo = haloSprite(0xff6a2a, 1.4, 0); halo.position.set(0.35, 0.4, 0); root.add(halo);
    return {
      conn: [-0.25, 0.92, 0.25], led: [0.23, 0.72, 0.25],
      tick(I) {
        const on = I.work;
        const k = on ? I.sat * (1.6 + Math.sin(I.t * 3) * 0.25) : 0.05;
        coil.emissiveIntensity = k * 1.6;
        halo.material.opacity = on ? 0.35 * I.sat : 0;
        if (on) I.L('aq', 0.9, 0.6, 0, C_FIRE, 3 * I.sat, 6, 1);
      },
    };
  },

  habitat(root, own) {
    const m = mats();
    add(root, G.cyl(1.42, 1.48, 0.22, 12), m.dark, 0, 0.11, 0);
    const winMat = own(glowMat(0xffcf8a, 0.2, 0x3a5878)); winMat.metalness = 0.6; winMat.roughness = 0.15;
    const dome = new THREE.Mesh(G.get('dome', () => domeGeo(1.32)), [m.white, winMat]);
    dome.position.y = 0.2; dome.castShadow = true; dome.receiveShadow = true; root.add(dome);
    add(root, G.cyl(0.36, 0.36, 0.7, 10), m.hull, 1.35, 0.45, 0, 0, 0, Math.PI / 2);
    add(root, G.tor(0.36, 0.04, 4, 12), m.orange, 1.62, 0.45, 0, 0, Math.PI / 2, 0);
    const doorMat = own(glowMat(0x7fffb0, 1));
    add(root, G.box(0.04, 0.42, 0.3), m.darker, 1.71, 0.42, 0);
    add(root, G.box(0.05, 0.05, 0.2), doorMat, 1.72, 0.7, 0);
    add(root, G.cyl(0.02, 0.02, 0.6, 4), m.trim, -0.3, 1.75, 0.3);
    const bMat = own(glowMat(0xff4030, 1));
    add(root, G.sph(0.04, 6, 4), bMat, -0.3, 2.06, 0.3);
    add(root, G.box(0.5, 0.3, 0.4), m.hull2, -1.05, 0.35, -0.9);
    const bub = new THREE.Mesh(bubbleGeo, own(bubbleMat()));
    bub.renderOrder = 3; root.add(bub);
    let rad = 0.01;
    return {
      conn: [-1.05, 0.55, -1.1], led: [1.73, 0.82, 0.12], bubble: bub,
      tick(I) {
        const on = !I.b.off && I.sat > 0.5;
        const flick = I.sat < 0.95 && I.sat > 0.05 ? (Math.random() < 0.15 ? 0.3 : 1) : 1;
        winMat.emissiveIntensity = on ? (0.3 + I.glow * 2.6) * flick : 0.05;
        doorMat.emissiveIntensity = on ? 1.5 : 0.1;
        bMat.emissiveIntensity = Math.sin(I.t * 2) > 0.8 ? 3 : 0.2;
        const want = on ? BUILDINGS.habitat.raioO2 * nivelMul(I.b) * Math.min(1, 0.4 + 0.6 * I.sat) : 0.01;
        rad += (want - rad) * Math.min(1, I.dt * 2);
        bub.visible = rad > 0.05 && I.showBubble;
        bub.scale.setScalar(rad);
        bub.material.uniforms.uOp.value = 0.22 + I.glow * 0.15;
        if (on) I.L('hab', 2.1, 1.0, 0, C_WARM, (2 + I.glow * 5) * flick, 9, 1.3);
      },
    };
  },

  lampada(root, own) {
    const m = mats();
    add(root, G.cyl(0.14, 0.18, 0.14, 8), m.dark, 0, 0.07, 0);
    add(root, G.cyl(0.035, 0.05, 2.2, 6), m.trim, 0, 1.15, 0);
    strut(root, [0, 2.2, 0], [0.2, 2.38, 0], 0.03, m.trim);
    strut(root, [0.2, 2.38, 0], [0.42, 2.35, 0], 0.03, m.trim);
    add(root, G.cone(0.16, 0.14, 8), m.dark, 0.45, 2.33, 0);
    const bulbMat = own(glowMat(0xffe0a8, 0.1, 0x332a20));
    add(root, G.sph(0.08, 8, 4), bulbMat, 0.45, 2.25, 0, 0, 0, 0, [1, 0.6, 1]);
    const halo = haloSprite(0xffd9a0, 2.4, 0); halo.position.set(0.45, 2.2, 0); root.add(halo);
    // cone de luz suave
    const coneMat = own(new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    const cone = add(root, G.get('lampcone', () => { const g = new THREE.CylinderGeometry(0.08, 1.1, 2.15, 14, 1, true); g.translate(0, -1.08, 0); return g; }), coneMat, 0.45, 2.22, 0);
    cone.renderOrder = 4;
    let lvl = 0;
    return {
      conn: [-0.06, 1.0, 0], led: [0.06, 0.6, 0],
      tick(I) {
        const on = I.work && I.env.dark;
        let want = on ? 1 : 0;
        if (on && I.sat < 0.95) want *= Math.random() < 0.2 ? 0.25 : 1; // apagão parcial: pisca
        lvl += (want - lvl) * Math.min(1, I.dt * (want > lvl ? 6 : 3));
        bulbMat.emissiveIntensity = 0.1 + lvl * 2.6;
        halo.material.opacity = lvl * 0.4;
        coneMat.opacity = lvl * 0.035;
        if (lvl > 0.02) I.L('lamp', 0.45, 2.05, 0, C_LAMP, 7 * lvl, 10, 2.2);
      },
    };
  },

  canteiro(root, own) {
    const m = mats();
    add(root, G.box(1.84, 0.12, 1.84), m.dark, 0, 0.06, 0);
    for (const [x, z, w, d] of [[0, 0.88, 1.84, 0.08], [0, -0.88, 1.84, 0.08], [0.88, 0, 0.08, 1.68], [-0.88, 0, 0.08, 1.68]]) add(root, G.box(w, 0.32, d), m.white, x, 0.2, z);
    add(root, G.box(1.86, 0.04, 0.1), m.teal, 0, 0.37, 0.88); add(root, G.box(1.86, 0.04, 0.1), m.teal, 0, 0.37, -0.88);
    const waterMat = own(new THREE.MeshStandardMaterial({ color: 0x2a7f9a, emissive: 0x1a6a8a, emissiveIntensity: 0.1, roughness: 0.22, metalness: 0.1, transparent: true, opacity: 0.85, envMapIntensity: 1.4 }));
    const water = add(root, G.plane(1.68, 1.68), waterMat, 0, 0.28, 0, -Math.PI / 2); water.receiveShadow = true; water.userData.dyn = true;
    const soil = add(root, G.plane(1.68, 1.68), SOIL, 0, 0.24, 0, -Math.PI / 2); soil.userData.dyn = true;
    // arco da luz de cultivo
    for (const z of [-0.84, 0.84]) add(root, G.box(0.05, 1.25, 0.05), m.trim, -0.82, 0.62, z);
    add(root, G.box(0.06, 0.06, 1.74), m.trim, -0.82, 1.25, 0);
    add(root, G.box(0.24, 0.05, 1.6), m.dark, -0.72, 1.22, 0);
    const growMat = own(glowMat(0xff4fd8, 0.05, 0x221020));
    add(root, G.box(0.18, 0.02, 1.5), growMat, -0.72, 1.19, 0).castShadow = false;
    const growHalo = own(new THREE.MeshBasicMaterial({ color: 0xff4fd8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    const cone = add(root, G.get('growcone', () => { const g = new THREE.CylinderGeometry(0.12, 1.15, 0.95, 4, 1, true); g.rotateY(Math.PI / 4); g.translate(0, -0.47, 0); g.scale(0.8, 1, 1.0); return g; }), growHalo, -0.5, 1.18, 0);
    cone.renderOrder = 4;
    let plant = null, cur = '', lastStage = -1, lastCrop = null;
    const C_GROW = C('#ff4fd8');
    return {
      conn: [-0.82, 0.3, 0.88], led: [0.9, 0.38, 0.6], out: true,
      tick(I) {
        const b = I.b, crop = b.crop;
        const wet = (b.buf?.agua || 0) > 0 || (crop && crop.w > 0);
        water.visible = !!wet; soil.visible = !wet;
        waterMat.emissiveIntensity = 0.1 + I.glow * (crop?.c === 'alga' ? 1.2 : 0.4);
        const key = crop ? crop.c + ':' + stageOf(crop.g) : '';
        if (key !== cur) {
          if (lastCrop && lastStage === 3 && (!crop || stageOf(crop.g) < 2)) I.emit('colheita', 0, 0.5, 0, CROP_COL[lastCrop]);
          cur = key;
          if (plant) { root.remove(plant); plant = null; }
          if (crop) {
            plant = new THREE.Mesh(cropGeometry(crop.c, stageOf(crop.g)), cropMaterials(crop.c));
            plant.position.y = 0.28; plant.castShadow = true; plant.receiveShadow = true;
            root.add(plant);
          }
          lastStage = crop ? stageOf(crop.g) : -1; lastCrop = crop ? crop.c : null;
        }
        if (plant) {
          const s = stageScale(crop.g);
          plant.scale.set(1.12 + s * 0.08, s * 1.35, 1.12 + s * 0.08);
        }
        const grow = !!crop && I.env.dark && !b.off && I.sat > 0.2;
        growMat.emissiveIntensity = grow ? 2.2 : 0.05;
        growHalo.opacity = grow ? 0.05 : 0;
        if (grow) I.L('grow', 0.2, 1.3, 0, C_GROW, 3, 5, 1.2);
        if (crop?.c === 'alga' && I.glow > 0.2) I.L('alga', 0, 1.3, 0, C_CYAN, 2 * I.glow, 5, 0.9);
        if (I.near && crop) {
          if (crop.g >= 0.97 && Math.random() < I.dt * 3) I.emit('spore', (Math.random() - 0.5) * 1.4, 0.7, (Math.random() - 0.5) * 1.4, '#fff2a0');
          if (crop.c === 'alga' && Math.random() < I.dt * 2) I.emit('bubble', (Math.random() - 0.5) * 1.4, 0.3, (Math.random() - 0.5) * 1.4, '#7fffe0');
        }
      },
    };
  },

  purificador(root, own) {
    const m = mats();
    add(root, G.box(1.7, 0.16, 1.5), m.dark, 0, 0.08, 0);
    add(root, G.cyl(0.42, 0.42, 1.2, 12), m.glass, -0.35, 0.76, 0.35);
    const wMat = own(new THREE.MeshStandardMaterial({ color: 0x3aa8ff, emissive: 0x1a78ff, emissiveIntensity: 0.4, roughness: 0.1, transparent: true, opacity: 0.8 }));
    const waterGeo = G.get('purW', () => { const g = new THREE.CylinderGeometry(0.38, 0.38, 1.1, 12); g.translate(0, 0.55, 0); return g; });
    const wcol = add(root, waterGeo, wMat, -0.35, 0.18, 0.35); wcol.castShadow = false; wcol.userData.dyn = true;
    add(root, G.cyl(0.44, 0.44, 0.06, 12), m.hull2, -0.35, 1.38, 0.35);
    add(root, G.cyl(0.44, 0.44, 0.06, 12), m.hull2, -0.35, 0.18, 0.35);
    add(root, G.cyl(0.36, 0.36, 1.0, 10), m.hull, -0.3, 0.66, -0.45);
    add(root, G.sph(0.36, 10, 4), m.hull, -0.3, 1.16, -0.45, 0, 0, 0, [1, 0.5, 1]);
    add(root, G.box(0.5, 0.45, 0.6), m.teal, 0.45, 0.38, 0);
    add(root, G.cyl(0.08, 0.08, 0.6, 6), m.trim, 0.45, 0.9, -0.15);
    strut(root, [0.1, 0.5, 0.35], [0.3, 0.5, 0.15], 0.05, m.copper);
    strut(root, [-0.3, 0.9, -0.1], [-0.35, 0.9, 0.0], 0.05, m.copper);
    return {
      conn: [-0.75, 0.3, -0.62], led: [0.71, 0.5, 0.2], out: true,
      tick(I) {
        const f = clamp(((I.b.buf?.gelo || 0) + (I.b.out?.agua || 0) / 2) / 12, 0.1, 1);
        wcol.scale.y = f + (I.work ? Math.sin(I.t * 3) * 0.03 : 0);
        wMat.emissiveIntensity = 0.3 + I.glow * 0.8 + (I.work ? 0.4 : 0);
        if (I.work && I.near && Math.random() < I.dt * 5) I.emit('steam', 0.45, 1.25, -0.15, 0.8);
      },
    };
  },

  perfuratriz(root, own) {
    const m = mats();
    add(root, G.box(1.8, 0.14, 1.8), m.dark, 0, 0.07, 0);
    add(root, G.cyl(0.35, 0.4, 0.12, 10), m.darker, 0, 0.18, 0);
    const top = [0, 2.3, 0];
    for (const [x, z] of [[0.75, 0.75], [-0.75, 0.75], [0.75, -0.75], [-0.75, -0.75]]) strut(root, [x, 0.1, z], [x * 0.2, 2.2, z * 0.2], 0.05, m.orange, 4);
    for (const y of [0.8, 1.5]) {
      const k = 1 - (y - 0.1) / 2.1 * 0.8;
      for (const [a, b] of [[[1, 1], [-1, 1]], [[-1, 1], [-1, -1]], [[-1, -1], [1, -1]], [[1, -1], [1, 1]]]) strut(root, [a[0] * 0.75 * k, y, a[1] * 0.75 * k], [b[0] * 0.75 * k, y, b[1] * 0.75 * k], 0.025, m.trim, 4);
    }
    add(root, G.box(0.45, 0.3, 0.45), m.hull, 0, 2.35, 0);
    const wheel = add(root, G.cyl(0.18, 0.18, 0.06, 10), m.dark, 0, 2.35, 0.26, Math.PI / 2);
    const drill = new THREE.Group(); root.add(drill);
    add(drill, G.cyl(0.05, 0.05, 1.6, 6), m.hull2, 0, 0.8, 0);
    add(drill, G.cone(0.2, 0.55, 8), m.trim, 0, -0.27, 0, Math.PI);
    for (let k = 0; k < 3; k++) add(drill, G.tor(0.17 - k * 0.04, 0.025, 3, 8), m.yellow, 0, -0.1 - k * 0.14, 0, Math.PI / 2 + 0.25, 0, 0);
    add(root, G.box(0.5, 0.45, 0.6), m.hull, -0.55, 0.38, 0.5);
    add(root, G.cyl(0.05, 0.05, 0.4, 5), m.darker, -0.7, 0.75, 0.65);
    let ang = 0, ph = 0;
    return {
      conn: [-0.55, 0.64, 0.3], led: [-0.29, 0.5, 0.65], out: true,
      tick(I) {
        const w = I.work ? I.sat : 0;
        ang += I.dt * (w * 14);
        ph += I.dt * w * 2.2;
        drill.rotation.y = ang;
        drill.position.y = 0.55 + Math.sin(ph) * 0.18 * (w > 0 ? 1 : 0) - (w > 0 ? 0.1 : -0.15);
        wheel.rotation.y = ang * 0.5;
        if (w > 0 && I.near) {
          if (Math.random() < I.dt * 10) I.emit('chip', (Math.random() - 0.5) * 0.3, 0.2, (Math.random() - 0.5) * 0.3, I.oreCol || '#a2512e');
          if (Math.random() < I.dt * 2) I.emit('smoke', -0.7, 0.95, 0.65, 0.4);
        }
      },
    };
  },

  fundicao(root, own) {
    const m = mats();
    add(root, G.box(1.8, 0.12, 1.8), m.dark, 0, 0.06, 0);
    add(root, G.cyl(0.72, 0.85, 1.25, 8), m.brick, -0.15, 0.74, 0, 0, Math.PI / 8);
    add(root, G.cyl(0.76, 0.76, 0.1, 8), m.trim, -0.15, 1.38, 0, 0, Math.PI / 8);
    add(root, G.cyl(0.24, 0.3, 0.9, 8), m.trim, -0.3, 1.85, -0.15);
    add(root, G.cyl(0.28, 0.28, 0.06, 8), m.darker, -0.3, 2.3, -0.15);
    const mouthMat = own(glowMat(0xffa02a, 0.3, 0x220a00));
    add(root, G.box(0.22, 0.52, 0.66), m.darker, 0.58, 0.55, 0);
    add(root, G.box(0.06, 0.4, 0.52), mouthMat, 0.69, 0.53, 0).castShadow = false;
    add(root, G.box(0.4, 0.06, 0.3), m.trim, 0.78, 0.25, 0, 0, 0, -0.35);
    add(root, G.cyl(0.18, 0.12, 0.22, 8), m.hull2, 0.4, 0.3, 0.7);
    const halo = haloSprite(0xff8a2a, 1.6, 0); halo.position.set(0.8, 0.55, 0); root.add(halo);
    let heat = 0;
    return {
      conn: [-0.7, 1.45, 0.5], led: [0.7, 0.88, 0.25], out: true,
      tick(I) {
        heat += ((I.work ? I.sat : 0) - heat) * Math.min(1, I.dt * 1.5);
        const fl = 1 + Math.sin(I.t * 9) * 0.1 + Math.sin(I.t * 23) * 0.06;
        mouthMat.emissiveIntensity = 0.25 + heat * 3.2 * fl;
        halo.material.opacity = heat * 0.6 * fl;
        if (heat > 0.05) I.L('fun', 1.5, 0.7, 0, C_FIRE, 5 * heat * fl, 7, 1.2);
        if (heat > 0.3 && I.near) {
          if (Math.random() < I.dt * 6) I.emit('smoke', -0.3, 2.35, -0.15, 0.9);
          if (Math.random() < I.dt * 5) I.emit('ember', 0.75, 0.5, (Math.random() - 0.5) * 0.4, '#ffb04a');
        }
      },
    };
  },

  montadora(root, own) {
    const m = mats();
    add(root, G.box(1.8, 0.12, 1.8), m.dark, 0, 0.06, 0);
    add(root, G.box(1.5, 0.45, 1.2), m.hull2, 0.05, 0.345, 0);
    add(root, G.box(1.55, 0.05, 1.25), m.hazard, 0.05, 0.595, 0);
    const scr = add(root, G.box(0.06, 0.4, 0.55), m.dark, -0.75, 0.95, -0.5, 0, 0, 0.15);
    add(root, G.plane(0.5, 0.35), m.screen, -0.71, 0.96, -0.5, 0, Math.PI / 2, 0).rotation.set(0, Math.PI / 2, 0.15);
    const base = new THREE.Group(); base.position.set(-0.35, 0.62, 0.15); root.add(base);
    add(base, G.cyl(0.16, 0.2, 0.12, 10), m.orange, 0, 0.06, 0);
    const sh = new THREE.Group(); sh.position.y = 0.14; base.add(sh);
    add(sh, G.sph(0.09, 8, 6), m.dark, 0, 0, 0);
    const up = add(sh, G.get('armU', () => { const g = new THREE.BoxGeometry(0.1, 0.62, 0.1); g.translate(0, 0.31, 0); return g; }), m.orange);
    const el = new THREE.Group(); el.position.y = 0.62; sh.add(el);
    add(el, G.sph(0.07, 8, 6), m.dark, 0, 0, 0);
    add(el, G.get('armF', () => { const g = new THREE.BoxGeometry(0.08, 0.5, 0.08); g.translate(0, 0.25, 0); return g; }), m.orange);
    const tip = new THREE.Group(); tip.position.y = 0.5; el.add(tip);
    add(tip, G.box(0.14, 0.05, 0.1), m.trim, 0, 0, 0);
    add(tip, G.box(0.03, 0.1, 0.06), m.trim, -0.05, -0.06, 0); add(tip, G.box(0.03, 0.1, 0.06), m.trim, 0.05, -0.06, 0);
    const pieceMats = new Map();
    const piece = add(root, G.box(0.22, 0.12, 0.22), m.hull2, 0.35, 0.68, 0.1); piece.userData.dyn = true;
    const tipW = new THREE.Vector3();
    return {
      conn: [-0.75, 0.62, 0.65], led: [0.81, 0.45, 0.45], out: true,
      tick(I) {
        const w = I.work ? I.sat : 0;
        const t = I.t;
            base.rotation.y = Math.sin(t * 1.3) * 0.9 * w - 0.6;
        sh.rotation.z = -0.55 + Math.sin(t * 2.1) * 0.35 * w;
        el.rotation.z = -1.5 + Math.sin(t * 2.7 + 1) * 0.4 * w;
        const r = RECIPES[I.b.recipe || 'm_placa'];
        const outId = r ? Object.keys(r.out)[0] : null;
        if (outId) {
          let pm = pieceMats.get(outId);
          if (!pm) { pm = std(ITEMS[outId]?.cor || '#ccc', { r: 0.4, m: 0.4 }); pieceMats.set(outId, pm); own(pm); }
          piece.material = pm;
        }
        piece.visible = !!I.b.cur;
        if (w > 0 && I.near && Math.random() < I.dt * 4) {
          tip.getWorldPosition(tipW);
          I.emitW('spark', tipW.x, tipW.y - 0.1, tipW.z, '#bff8ff');
        }
        if (w > 0) I.L('mont', 0.3, 1.5, 0, C_CYAN, 1 + (Math.random() < 0.1 ? 2 : 0), 4, 0.6);
      },
    };
  },

  descarregador(root, own) {
    // braço que pega atrás (-x) e solta na frente (+x); a garra leva um cubo da cor do item
    const m = mats();
    add(root, G.box(0.9, 0.12, 0.7), m.trim, 0, 0.06, 0);
    add(root, G.box(0.7, 0.06, 0.5), m.dark, 0.05, 0.15, 0);
    add(root, G.cyl(0.13, 0.17, 0.22, 10), m.orange, 0, 0.29, 0);
    const piv = new THREE.Group(); piv.position.y = 0.42; root.add(piv);
    add(piv, G.cyl(0.07, 0.07, 0.14, 8), m.hull2, 0, 0, 0, Math.PI / 2, 0, 0);
    const braco = new THREE.Group(); piv.add(braco);
    add(braco, G.box(0.42, 0.06, 0.08), m.hull, 0.2, 0, 0);
    add(braco, G.box(0.05, 0.14, 0.12), m.dark, 0.42, -0.06, 0);
    const itemMat = own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }));
    const item = add(braco, G.box(0.11, 0.11, 0.11), itemMat, 0.42, -0.17, 0);
    item.visible = false; item.userData.dyn = true;
    const filtroMat = own(glowMat(0x7fe8ff, 0.4, 0x0a2a33));
    add(root, G.box(0.08, 0.04, 0.3), filtroMat, -0.38, 0.14, 0);
    let fase = 1, ultT = 9;
    return {
      noLed: true, conn: null, out: true,
      tick(I) {
        const b = I.b;
        if (b.t != null && b.t < ultT && b.ult) { fase = 0; itemMat.color.set(ITEMS[b.ult]?.cor || '#cccccc'); }
        ultT = b.t ?? 9;
        fase = Math.min(1, fase + I.dt * 3.2);
        // 0 → pegou atrás; 1 → soltou na frente
        braco.rotation.y = Math.PI * (1 - fase);
        braco.position.y = Math.sin(fase * Math.PI) * 0.06;
        item.visible = fase < 0.95;
        filtroMat.emissive.set(b.filtro ? (ITEMS[b.filtro]?.cor || '#7fe8ff') : '#7fe8ff');
      },
    };
  },

  divisor(root, own) {
    // plataforma baixa, rotor central e três setas (frente/direita/esquerda); a seta da última saída acende
    const m = mats();
    add(root, G.box(0.92, 0.12, 0.92), m.trim, 0, 0.06, 0);
    add(root, G.box(0.7, 0.05, 0.7), m.dark, 0, 0.145, 0);
    const rotor = new THREE.Group(); rotor.position.y = 0.2; root.add(rotor);
    add(rotor, G.cyl(0.16, 0.16, 0.06, 10), m.orange, 0, 0, 0);
    for (let i = 0; i < 3; i++) add(rotor, G.box(0.3, 0.04, 0.06), m.hull2, 0, 0.03, 0, 0, i * TAU / 3, 0);
    const itemMat = own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }));
    const item = add(rotor, G.box(0.13, 0.13, 0.13), itemMat, 0, 0.12, 0);
    item.visible = false; item.userData.dyn = true;
    const seta = (x, z, ry) => {
      const mt = own(glowMat(0x7fe8ff, 0.3, 0x0a2a33));
      const g = new THREE.Group(); g.position.set(x, 0.17, z); g.rotation.y = ry; root.add(g);
      add(g, G.box(0.16, 0.025, 0.05), mt, -0.02, 0, 0.045, 0, 0.6, 0);
      add(g, G.box(0.16, 0.025, 0.05), mt, -0.02, 0, -0.045, 0, -0.6, 0);
      return mt;
    };
    // local: frente = +x, rel 1 = +z, rel 3 = -z
    const setas = { 0: seta(0.36, 0, 0), 1: seta(0, 0.36, -Math.PI / 2), 3: seta(0, -0.36, Math.PI / 2) };
    const nivel = { 0: 0, 1: 0, 3: 0 };
    let spin = 0;
    return {
      noLed: true, conn: null, out: true,
      tick(I) {
        const b = I.b, buf = b.buf || {};
        const k = Object.keys(buf).find(i => buf[i] > 0);
        item.visible = !!k;
        if (k) itemMat.color.set(ITEMS[k]?.cor || '#cccccc');
        spin = clamp(spin + (k ? 1 : -1) * I.dt * 3, 0, 1);
        rotor.rotation.y += I.dt * 6 * spin;
        if (b.ult != null && b.t != null && b.t < 0.05) nivel[(b.ult - b.rot + 4) % 4] = 1;
        for (const r in setas) { nivel[r] = Math.max(0, nivel[r] - I.dt * 3); setas[r].emissiveIntensity = 0.3 + nivel[r] * 2.5; }
      },
    };
  },

  armazem(root, own) {
    const m = mats();
    add(root, G.box(1.84, 0.1, 1.84), m.trim, 0, 0.05, 0);
    add(root, G.box(0.08, 1.2, 1.84), m.hull2, -0.88, 0.65, 0);
    for (const z of [-0.88, 0.88]) add(root, G.box(1.84, 1.2, 0.08), m.hullTex, 0, 0.65, z);
    for (const [x, z] of [[0.88, 0.88], [0.88, -0.88]]) add(root, G.box(0.12, 1.3, 0.12), m.orange, x, 0.65, z);
    add(root, G.box(0.12, 0.1, 1.84), m.orange, 0.88, 1.3, 0);
    const crateMats = new Map();
    const crateMat = (cor) => { let mm = crateMats.get(cor); if (!mm) { mm = new THREE.MeshStandardMaterial({ map: TEX.crate(), color: cor, roughness: 0.6, metalness: 0.1 }); crateMats.set(cor, mm); own(mm); } return mm; };
    const crates = [];
    for (let lv = 0; lv < 2; lv++) for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
      const c = add(root, G.box(0.42, 0.42, 0.42), m.hull, -0.45 + i * 0.5, 0.31 + lv * 0.43, -0.3 + j * 0.6, 0, (i * 7 + j * 3 + lv) % 5 * 0.08 - 0.15, 0);
      c.visible = false; c.userData.dyn = true; crates.push(c);
    }
    let sig = '';
    return {
      noLed: true, conn: null,
      tick(I) {
        const buf = I.b.buf || {};
        let tot = 0; const ks = Object.keys(buf).filter(k => buf[k] > 0).sort((a, b) => buf[b] - buf[a]);
        for (const k of ks) tot += buf[k];
        const n = tot <= 0 ? 0 : Math.min(12, Math.ceil(tot / (BUILDINGS.armazem.capacidade * nivelMul(I.b) / 12)));
        const s = n + ':' + ks.slice(0, 4).join(',');
        if (s === sig) return;
        sig = s;
        crates.forEach((c, i) => {
          c.visible = i < n;
          if (c.visible) c.material = crateMat(ITEMS[ks[i % Math.max(1, Math.min(ks.length, 4))]]?.cor || '#c9a36a');
        });
      },
    };
  },

  laboratorio(root, own) {
    const m = mats();
    add(root, G.box(1.8, 0.12, 1.8), m.dark, 0, 0.06, 0);
    add(root, G.box(1.5, 0.8, 1.5), m.hullTex, -0.05, 0.52, 0);
    add(root, G.box(1.54, 0.06, 1.54), m.teal, -0.05, 0.94, 0);
    const winMat = own(glowMat(0x6ff6ff, 0.3, 0x0a1a1f));
    add(root, G.box(0.04, 0.16, 1.1), winMat, 0.71, 0.62, 0);
    add(root, G.box(1.1, 0.16, 0.04), winMat, -0.05, 0.62, 0.76);
    const dome = add(root, G.get('labdome', () => new THREE.SphereGeometry(0.55, 12, 6, 0, TAU, 0, Math.PI / 2)), m.glass, -0.05, 0.97, 0);
    dome.renderOrder = 2;
    add(root, G.cyl(0.18, 0.22, 0.1, 10), m.dark, -0.05, 1.0, 0);
    const holoMat = own(new THREE.MeshBasicMaterial({ color: 0x5ff6ff, wireframe: true, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    const holo = new THREE.Group(); holo.position.set(-0.05, 1.28, 0); root.add(holo);
    const h1 = add(holo, G.ico(0.17, 1), holoMat);
    const h2 = add(holo, G.tor(0.3, 0.005, 3, 32), holoMat, 0, 0, 0, Math.PI / 2 + 0.3);
    const h3 = add(holo, G.tor(0.24, 0.005, 3, 32), holoMat, 0, 0, 0, Math.PI / 2 - 0.5, 0.6);
    const beamMat = own(new THREE.MeshBasicMaterial({ color: 0x5ff6ff, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
    add(root, G.get('holobeam', () => { const g = new THREE.CylinderGeometry(0.3, 0.12, 0.3, 12, 1, true); g.translate(0, 0.15, 0); return g; }), beamMat, -0.05, 1.03, 0);
    const dish = new THREE.Group(); dish.position.set(0.55, 1.0, -0.55); root.add(dish);
    add(dish, G.cyl(0.02, 0.02, 0.3, 4), m.trim, 0, 0.15, 0);
    add(dish, G.get('smalldish', () => new THREE.SphereGeometry(0.2, 10, 4, 0, TAU, 0, 0.9)), m.white, 0, 0.32, 0, 2.4, 0, 0).material.side = THREE.DoubleSide;
    return {
      conn: [-0.7, 1.0, -0.6], led: [0.71, 0.82, 0.5],
      tick(I) {
        const on = !I.b.off && I.sat > 0.3;
        holo.visible = on;
        beamMat.opacity = on ? 0.1 + Math.sin(I.t * 4) * 0.03 : 0;
        if (on) {
          const sp = I.work ? 1.6 : 0.4;
          h1.rotation.y += I.dt * sp; h1.rotation.x += I.dt * sp * 0.6;
          h2.rotation.z += I.dt * sp * 1.4; h3.rotation.z -= I.dt * sp;
          holoMat.opacity = (0.55 + Math.sin(I.t * 13) * 0.08) * (Math.random() < 0.03 ? 0.3 : 1);
          holo.position.y = 1.28 + Math.sin(I.t * 1.5) * 0.03;
          I.L('lab', 0, 2.0, 0, C_CYAN, I.work ? 2.5 : 1.2, 5, 0.9);
        }
        winMat.emissiveIntensity = on ? 0.4 + I.glow * 1.8 : 0.05;
        dish.rotation.y += I.dt * 0.3;
      },
    };
  },

  antena(root, own) {
    const m = mats();
    add(root, G.cyl(1.35, 1.45, 0.25, 10), m.concrete, 0, 0.125, 0);
    add(root, G.tor(1.3, 0.05, 4, 20), m.hazard, 0, 0.26, 0, Math.PI / 2);
    const H = 4.2, b0 = 0.95, b1 = 0.25;
    const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
    for (const [x, z] of corners) strut(root, [x * b0, 0.25, z * b0], [x * b1, H, z * b1], 0.05, m.hull2, 5);
    const lv = 5;
    for (let k = 0; k < lv; k++) {
      const y0 = 0.25 + (H - 0.25) * k / lv, y1 = 0.25 + (H - 0.25) * (k + 1) / lv;
      const r0 = b0 + (b1 - b0) * k / lv, r1 = b0 + (b1 - b0) * (k + 1) / lv;
      for (let c = 0; c < 4; c++) {
        const a = corners[c], b = corners[(c + 1) % 4];
        strut(root, [a[0] * r0, y0, a[1] * r0], [b[0] * r1, y1, b[1] * r1], 0.02, m.trim, 4);
        strut(root, [a[0] * r1, y1, a[1] * r1], [b[0] * r1, y1, b[1] * r1], 0.02, m.trim, 4);
      }
    }
    const head = new THREE.Group(); head.position.y = H; root.add(head);
    add(head, G.cyl(0.32, 0.32, 0.25, 10), m.dark, 0, 0.12, 0);
    const tilt = new THREE.Group(); tilt.position.y = 0.35; tilt.rotation.z = 0.7; head.add(tilt);
    const dishGeo = G.get('bigdish', () => { const pts = []; for (let i = 0; i <= 8; i++) { const r = i / 8 * 1.5; pts.push(new THREE.Vector2(r, r * r * 0.16)); } return new THREE.LatheGeometry(pts, 18); });
    const dm = std(0xf2f0ea, { r: 0.35, m: 0.3, side: THREE.DoubleSide });
    add(tilt, dishGeo, dm, 0, 0, 0);
    for (let k = 0; k < 3; k++) { const a = k / 3 * TAU; strut(tilt, [Math.cos(a) * 1.3, 0.27, Math.sin(a) * 1.3], [0, 1.2, 0], 0.02, m.trim, 4); }
    const feedMat = own(glowMat(0xff3a3a, 1));
    add(tilt, G.cyl(0.08, 0.12, 0.2, 8), m.dark, 0, 1.2, 0);
    add(tilt, G.sph(0.06, 6, 4), feedMat, 0, 1.1, 0);
    const beamMat = own(new THREE.MeshBasicMaterial({ color: 0x7ff6ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
    const beam = add(tilt, G.get('beam', () => { const g = new THREE.CylinderGeometry(0.05, 0.6, 60, 10, 1, true); g.translate(0, 31, 0); return g; }), beamMat, 0, 0, 0);
    beam.renderOrder = 5; beam.frustumCulled = false;
    const bMats = [own(glowMat(0xff2a2a, 1)), own(glowMat(0xff2a2a, 1))];
    add(root, G.sph(0.06, 6, 4), bMats[0], 0.27, H - 0.1, 0.27);
    add(root, G.sph(0.06, 6, 4), bMats[1], -0.27, H - 0.1, -0.27);
    return {
      conn: [-1.15, 0.45, -0.6], led: [1.0, 0.4, 1.0],
      tick(I) {
        const on = !I.b.off && I.sat > 0.9;
        head.rotation.y += I.dt * (on ? 0.25 : 0.04);
        const bl = Math.sin(I.t * 2.2) > 0.6 ? 3 : 0.15;
        bMats[0].emissiveIntensity = bl; bMats[1].emissiveIntensity = Math.sin(I.t * 2.2 + 2) > 0.6 ? 3 : 0.15;
        feedMat.emissive.set(on ? 0x7ff6ff : 0xff3a3a);
        feedMat.emissiveIntensity = on ? 3 + Math.sin(I.t * 5) : 0.6;
        beamMat.opacity = on ? 0.12 + Math.sin(I.t * 3) * 0.05 : 0;
        if (on) I.L('ant', 0, H + 2, 0, C_CYAN, 6, 12, 1.5);
      },
    };
  },
};

const SOIL = std(0x4a3426, { r: 1 });
const C_WARM = C('#ffc98a'), C_FIRE = C('#ff7a2a'), C_CYAN = C('#5ff6ff'), C_LAMP = C('#ffd6a0');
const CROP_COL = { batata: '#ff6a4a', alga: '#4dffc3', fruta: '#8ff5ff' };
