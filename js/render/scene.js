// Renderer, câmera 3/4, céu procedural (sol, 2 luas, estrelas, aurora), sol/lua direcional com sombra,
// luz hemisférica, neblina (tempestade), bloom e mapa de ambiente gerado do próprio céu.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { DAY_SECONDS } from '../data.js';
import * as sim from '../sim/index.js';
import { U, TAU, clamp, lerp, smooth, damp } from './common.js';

const IS_MOBILE = typeof navigator !== 'undefined' && (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 820));

export const QUALITY = {
  baixa: { pr: IS_MOBILE ? 1 : 1.25, shadow: 0, bloom: false, env: false, lights: 3, samples: 0, dust: 350, fx: 900 },
  media: { pr: 1.5, shadow: 1024, bloom: true, env: true, lights: 6, samples: 2, dust: 900, fx: 2000 },
  alta: { pr: IS_MOBILE ? 1.5 : 2, shadow: 2048, bloom: true, env: true, lights: 12, samples: 4, dust: 1600, fx: 3500 },
};

// ---------------------------------------------------------------- paleta do céu por elevação do sol
const KEYS = [
  // e, zênite, horizonte, cor do sol, hemi céu, hemi chão
  [-1.0, '#010309', '#040a1f', '#ff6a30', '#26398a', '#07081a'],
  [-0.3, '#020719', '#081638', '#ff6a30', '#2c4396', '#0a0b1e'],
  [-0.1, '#0b1238', '#2c2458', '#ff6a30', '#4a4aa0', '#120f24'],
  [-0.02, '#1d2763', '#b44f6e', '#ff5a2a', '#8a6aa8', '#2a1a22'],
  [0.06, '#30508f', '#f08a5a', '#ff8a48', '#c69a9a', '#4a2a20'],
  [0.2, '#3d6fb8', '#f7b07a', '#ffb070', '#c8d2f0', '#6e4630'],
  [0.45, '#3a7acb', '#eebc90', '#ffe2c0', '#cadcff', '#8a5a3c'],
  [1.0, '#3070c4', '#e8c29c', '#fff2e0', '#cfe0ff', '#8e5e40'],
].map(k => [k[0], ...k.slice(1).map(h => new THREE.Color(h))]);

function palette(e, out) {
  let i = 0;
  while (i < KEYS.length - 2 && e > KEYS[i + 1][0]) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  const t = clamp((e - a[0]) / (b[0] - a[0]), 0, 1);
  for (let k = 0; k < 5; k++) out[k].copy(a[k + 1]).lerp(b[k + 1], t);
  return out;
}

// ---------------------------------------------------------------- shader do céu
const SKY_VS = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = normalize( position );
  vec4 p = modelViewMatrix * vec4( position, 1.0 );
  gl_Position = projectionMatrix * p;
}`;
const SKY_FS = /* glsl */`
uniform vec3 uZenith, uHorizon, uGround, uSunCol, uDustCol;
uniform vec3 uSunDir, uMoonA, uMoonB;
uniform float uNight, uTime, uAurora, uDust, uSunVis;
varying vec3 vDir;
float h13( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float vnoise( vec3 x ) {
  vec3 i = floor( x ); vec3 f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( h13( i ), h13( i + vec3( 1, 0, 0 ) ), f.x ), mix( h13( i + vec3( 0, 1, 0 ) ), h13( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( h13( i + vec3( 0, 0, 1 ) ), h13( i + vec3( 1, 0, 1 ) ), f.x ), mix( h13( i + vec3( 0, 1, 1 ) ), h13( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
vec3 starLayer( vec3 d, float K, float thr, float br ) {
  vec3 p = d * K; vec3 c = floor( p ); float r = h13( c );
  if ( r < thr ) return vec3( 0.0 );
  vec3 sp = normalize( c + 0.5 + ( vec3( h13( c + 1.3 ), h13( c + 2.7 ), h13( c + 5.1 ) ) - 0.5 ) * 0.5 ) * K;
  float b = smoothstep( 0.2, 0.0, length( p - sp ) );
  float tw = 0.55 + 0.45 * sin( uTime * ( 1.3 + r * 5.0 ) + r * 91.0 );
  vec3 tint = mix( vec3( 0.65, 0.78, 1.0 ), vec3( 1.0, 0.82, 0.62 ), h13( c + 9.1 ) );
  return tint * b * tw * br * ( 0.4 + ( r - thr ) / ( 1.0 - thr ) );
}
vec3 moon( vec3 d, vec3 md, float size, vec3 tint ) {
  float c = dot( d, md );
  if ( c < cos( size * 1.6 ) ) return vec3( 0.0 );
  vec3 t1 = normalize( cross( md, vec3( 0.0, 1.0, 0.0 ) ) ); vec3 t2 = cross( t1, md );
  vec2 uv = vec2( dot( d, t1 ), dot( d, t2 ) ) / size;
  float r2 = dot( uv, uv );
  float disc = smoothstep( 1.0, 0.92, r2 );
  vec3 n = t1 * uv.x + t2 * uv.y - md * sqrt( max( 0.0, 1.0 - r2 ) );
  float lit = clamp( dot( n, uSunDir ) * 1.6 + 0.12, 0.06, 1.0 );
  float cr = vnoise( vec3( uv * 3.5, size * 40.0 ) ) * 0.5 + vnoise( vec3( uv * 9.0, 3.0 ) ) * 0.25;
  vec3 col = tint * ( 0.75 + 0.35 * cr ) * lit * 2.4 * disc;
  float halo = exp( -max( 0.0, sqrt( r2 ) - 1.0 ) * 3.0 ) * 0.08 * ( 1.0 - disc );
  return col + tint * halo;
}
void main() {
  vec3 d = normalize( vDir );
  float y = d.y;
  // gradiente: horizonte -> zênite; abaixo do horizonte -> chão
  float hz = pow( clamp( 1.0 - max( y, 0.0 ), 0.0, 1.0 ), 4.0 );
  vec3 col = mix( uZenith, uHorizon, hz );
  // brilho do horizonte do lado do sol (nascer/pôr)
  vec2 sxz = normalize( uSunDir.xz + 1e-4 );
  float side = max( dot( normalize( d.xz + 1e-4 ), sxz ), 0.0 );
  float twilight = smoothstep( 0.45, 0.0, abs( uSunDir.y + 0.03 ) );
  col += uSunCol * pow( side, 3.0 ) * hz * twilight * 0.9;
  col = mix( col, uGround, smoothstep( 0.0, -0.12, y ) );
  // sol
  float sd = dot( d, uSunDir );
  col += uSunCol * ( smoothstep( 0.9994, 0.99965, sd ) * 22.0 + pow( max( sd, 0.0 ), 180.0 ) * 1.4 + pow( max( sd, 0.0 ), 12.0 ) * 0.22 ) * uSunVis;
  // noite: estrelas, faixa galáctica, luas, aurora
  float above = smoothstep( -0.02, 0.12, y );
  if ( uNight > 0.01 ) {
    float sv = uNight * above * ( 1.0 - uDust );
    vec3 bandN = normalize( vec3( 0.35, 0.25, 0.9 ) );
    float bq = dot( d, bandN ) * 3.2; float band = exp( -bq * bq ); // pow(negativo) é indefinido em GLSL
    float bn = vnoise( d * 9.0 ) * 0.6 + vnoise( d * 23.0 ) * 0.4;
    col += vec3( 0.18, 0.16, 0.32 ) * band * bn * 0.35 * sv;
    col += ( starLayer( d, 210.0, 0.93, 1.4 ) + starLayer( d, 90.0, 0.975, 2.6 ) * ( 0.6 + band ) ) * sv;
    if ( uAurora > 0.01 ) {
      vec2 q = d.xz / ( y + 0.35 );
      float wave = q.y + 1.1 + 0.35 * sin( q.x * 1.4 + uTime * 0.06 ) + 0.15 * sin( q.x * 3.7 - uTime * 0.11 );
      float bandA = smoothstep( 0.55, 0.0, abs( wave ) );
      float curtain = vnoise( vec3( q.x * 2.2 + uTime * 0.04, q.y * 0.6, uTime * 0.05 ) );
      float rays = 0.55 + 0.45 * vnoise( vec3( q.x * 14.0, 0.0, uTime * 0.2 ) );
      float a = bandA * curtain * rays * smoothstep( 0.03, 0.3, y ) * smoothstep( 1.0, 0.5, y );
      vec3 ac = mix( vec3( 0.1, 1.0, 0.55 ), vec3( 0.75, 0.2, 1.0 ), smoothstep( 0.15, 0.65, y + curtain * 0.2 ) );
      col += ac * a * uAurora * 1.6 * sv;
    }
  }
  float mv = above * ( 1.0 - uDust * 0.9 ) * ( 0.35 + 0.65 * uNight );
  col += ( moon( d, uMoonA, 0.055, vec3( 0.86, 0.9, 1.0 ) ) + moon( d, uMoonB, 0.026, vec3( 1.0, 0.72, 0.55 ) ) ) * mv;
  // tempestade de poeira
  col = mix( col, uDustCol, uDust * ( 0.55 + 0.45 * hz ) );
  gl_FragColor = vec4( col, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// partículas de poeira da tempestade
const DUST_VS = /* glsl */`
attribute float aSeed;
uniform float uScale, uTime;
varying float vA;
void main() {
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  gl_Position = projectionMatrix * mv;
  gl_PointSize = ( 0.35 + aSeed * 0.5 ) * uScale / -mv.z;
  vA = 0.5 + 0.5 * sin( uTime * 2.0 + aSeed * 40.0 );
}`;
const DUST_FS = /* glsl */`
uniform vec3 uCol; uniform float uOp;
varying float vA;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float a = smoothstep( 0.5, 0.0, length( c ) ) * uOp * ( 0.5 + 0.5 * vA );
  gl_FragColor = vec4( uCol, a );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function createScene(canvas, quality) {
  const q0 = QUALITY[quality] || QUALITY.media;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'baixa', powerPreference: 'high-performance', stencil: false });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x0a1a42, 40, 160);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 900);
  camera.position.set(80, 30, 100);

  // ---- céu
  const skyU = {
    uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uGround: { value: new THREE.Color(0x1a1410) },
    uSunCol: { value: new THREE.Color() }, uDustCol: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonA: { value: new THREE.Vector3(0, 1, 0) }, uMoonB: { value: new THREE.Vector3(0, 1, 0) },
    uNight: { value: 0 }, uTime: U.uTime, uAurora: { value: 0 }, uDust: { value: 0 }, uSunVis: { value: 1 },
  };
  const skyMat = new THREE.ShaderMaterial({ uniforms: skyU, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false, fog: false });
  const skyGeo = new THREE.SphereGeometry(1, 48, 24);
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.scale.setScalar(700);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);

  // ---- mapa de ambiente (céu → cubo → PMREM)
  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(skyGeo, skyMat);
  envSky.scale.setScalar(50);
  envScene.add(envSky);
  const cubeRT = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType });
  const cubeCam = new THREE.CubeCamera(1, 100, cubeRT);
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envRT = null, envKey = -99, envTimer = 0;

  // ---- luzes
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 220;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.035;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xcfe0ff, 0x8e5e40, 1.4);
  scene.add(hemi);

  // ---- poeira da tempestade
  const DUST_BOX = 70, DUST_H = 22;
  let dust = null;
  function makeDust(n) {
    if (dust) { scene.remove(dust); dust.geometry.dispose(); }
    const pos = new Float32Array(n * 3), seed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * DUST_BOX; pos[i * 3 + 1] = Math.random() * DUST_H; pos[i * 3 + 2] = (Math.random() - 0.5) * DUST_BOX;
      seed[i] = Math.random();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 400 }, uTime: U.uTime, uCol: { value: new THREE.Color(0xb08a60) }, uOp: { value: 0 } },
      vertexShader: DUST_VS, fragmentShader: DUST_FS, transparent: true, depthWrite: false,
    });
    dust = new THREE.Points(g, m);
    dust.frustumCulled = false;
    dust.visible = false;
    scene.add(dust);
  }

  // ---- pós-processamento
  let composer = null, bloom = null, Q = q0, qName = quality;
  function buildComposer() {
    if (composer) { for (const p of composer.passes) p.dispose?.(); composer.dispose(); composer = null; bloom = null; }
    if (!Q.bloom) return;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: Q.samples });
    composer = new EffectComposer(renderer, rt);
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.5, 0.55, 0.9);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }

  // ---- estado da câmera
  const cam = { yaw: 0.6, dist: 20, x: 80, y: 0, z: 80, init: false, shake: 0 };
  const target = new THREE.Vector3();
  const env = {
    tod: 0.3, e: 0, night: 0, glow: 0, dust: 0, wind: 0.5, sunDir: new THREE.Vector3(), lightDir: new THREE.Vector3(),
    dark: false, ambient: 1, hor: new THREE.Color(), fogCol: new THREE.Color(),
  };
  const pal = [new THREE.Color(), new THREE.Color(), new THREE.Color(), new THREE.Color(), new THREE.Color()];
  const tmpC = new THREE.Color(), moonCol = new THREE.Color(0x9ab4ff), dustBase = new THREE.Color(0xa47a52);

  let world = null;
  function setWorld(w) { world = w; }

  // ---------------------------------------------------------------- por quadro
  function updateEnv(state, dt) {
    const tod = sim.timeOfDay(state);
    const a = (tod - 0.25) * TAU;
    const e = Math.sin(a);
    const dustV = state.weather?.dust || 0;
    env.tod = tod; env.e = e; env.dust = dustV; env.wind = state.weather?.wind ?? 0.5;
    env.sunDir.set(Math.cos(a), Math.sin(a) * 0.93, 0.36).normalize();
    const am = a + Math.PI + 0.5;
    const moonA = skyU.uMoonA.value.set(Math.cos(am) * 0.85, Math.max(Math.sin(am), -0.3) * 0.2 + 0.06, -0.6).normalize();
    const bm = (state.time / DAY_SECONDS) * TAU * 1.37 + 1.1;
    skyU.uMoonB.value.set(Math.cos(bm) * 0.7, Math.sin(bm) * 0.3 + 0.1, 0.55).normalize();
    env.night = 1 - smooth(-0.14, 0.1, e);
    env.dark = sim.isDark(state);
    env.glow = Math.max(env.night, smooth(0.35, 0.75, dustV) * 0.8);

    palette(e, pal);
    const [zen, hor, sunC, hs, hg] = pal;
    skyU.uZenith.value.copy(zen); skyU.uHorizon.value.copy(hor); skyU.uSunCol.value.copy(sunC);
    skyU.uSunDir.value.copy(env.sunDir); skyU.uNight.value = env.night; skyU.uDust.value = dustV;
    skyU.uSunVis.value = 1 - dustV * 0.85;
    skyU.uGround.value.copy(hg).multiplyScalar(0.35);
    const aur = clamp(Math.sin(state.time / 173 + 1.3) * 1.6 - 0.5, 0, 1);
    skyU.uAurora.value = aur;
    const lightLvl = 0.08 + 0.92 * smooth(-0.15, 0.25, e);
    tmpC.copy(dustBase).multiplyScalar(lightLvl * 0.9);
    skyU.uDustCol.value.copy(tmpC);

    // sol / lua
    const sunI = 3.3 * smooth(-0.03, 0.3, e) * (1 - dustV * 0.8);
    const moonI = 0.65 * smooth(-0.03, -0.25, e) * (1 - dustV * 0.7) * (0.75 + 0.25 * Math.max(0, moonA.y));
    if (sunI >= moonI) {
      env.lightDir.copy(env.sunDir); sun.color.copy(sunC); sun.intensity = sunI;
    } else {
      env.lightDir.copy(moonA); if (env.lightDir.y < 0.35) { env.lightDir.y = 0.35; env.lightDir.normalize(); }
      sun.color.copy(moonCol); sun.intensity = moonI;
    }
    if (env.lightDir.y < 0.08) { env.lightDir.y = 0.08; env.lightDir.normalize(); }
    hemi.color.copy(hs); hemi.groundColor.copy(hg);
    hemi.intensity = lerp(1.05, 1.75, smooth(-0.2, 0.3, e)) * (1 - dustV * 0.25);
    if (dustV > 0) { hemi.color.lerp(tmpC.copy(dustBase).multiplyScalar(1.4), dustV * 0.6); }
    env.ambient = lightLvl;

    // neblina
    env.hor.copy(hor);
    env.fogCol.copy(hor).lerp(zen, 0.25 + 0.2 * smooth(0.25, 0.0, Math.abs(e)));
    env.fogCol.lerp(skyU.uDustCol.value, clamp(dustV * 1.3, 0, 1));
    scene.fog.color.copy(env.fogCol);
    const near = cam.dist * 0.9 + 26, far = near + 175;
    // na tempestade a visão fecha em volta do JOGADOR (a névoa conta a partir da câmera, que fica a cam.dist dele)
    const cd = cam.dist || 20;
    scene.fog.near = lerp(near, cd * 0.55, clamp(dustV * 1.15, 0, 1));
    scene.fog.far = lerp(far, cd + 16, clamp(dustV * 1.1, 0, 1));

    renderer.toneMappingExposure = lerp(1.0, 1.2, env.night);
    if (bloom) {
      bloom.strength = lerp(0.22, 0.7, env.glow);
      bloom.threshold = lerp(1.05, 0.62, env.night);
      bloom.radius = lerp(0.45, 0.65, env.glow);
    }

    // poeira
    if (dust) {
      const on = dustV > 0.03;
      dust.visible = on;
      if (on) {
        const p = dust.geometry.attributes.position, arr = p.array;
        const wd = U.uWindDir.value, sp = (5 + env.wind * 12) * dt;
        const half = DUST_BOX / 2;
        for (let i = 0; i < arr.length; i += 3) {
          arr[i] += wd.x * sp; arr[i + 2] += wd.y * sp; arr[i + 1] -= sp * 0.08;
          if (arr[i] > half) arr[i] -= DUST_BOX; else if (arr[i] < -half) arr[i] += DUST_BOX;
          if (arr[i + 2] > half) arr[i + 2] -= DUST_BOX; else if (arr[i + 2] < -half) arr[i + 2] += DUST_BOX;
          if (arr[i + 1] < 0) arr[i + 1] += DUST_H;
        }
        p.needsUpdate = true;
        dust.position.set(Math.round(target.x), target.y - 4, Math.round(target.z));
        dust.material.uniforms.uOp.value = smooth(0.03, 0.7, dustV) * 0.4;
        dust.material.uniforms.uCol.value.copy(skyU.uDustCol.value).multiplyScalar(1.5);
        dust.material.uniforms.uScale.value = renderer.domElement.height / (2 * Math.tan(camera.fov * Math.PI / 360));
      }
    }

    // mapa de ambiente: atualiza quando o céu muda o suficiente
    envTimer -= dt;
    if (Q.env) {
      const key = Math.round(tod * 400) + Math.round(dustV * 20) * 1000;
      if (key !== envKey && envTimer <= 0) {
        envKey = key; envTimer = 1.5;
        cubeCam.update(renderer, envScene);
        const nrt = pmrem.fromCubemap(cubeRT.texture);
        if (envRT) envRT.dispose();
        envRT = nrt;
        scene.environment = envRT.texture;
      }
    } else if (scene.environment) { scene.environment = null; if (envRT) envRT.dispose(); envRT = null; envKey = -99; }
    return env;
  }

  function updateCamera(ctx, dt) {
    const me = ctx.players?.[ctx.myId];
    const px = me ? me.x : (world ? world.spawn.x : 80), pz = me ? me.z : (world ? world.spawn.z : 80);
    const py = world ? world.heightAt(px, pz) : 0;
    const wantYaw = ctx.camYaw ?? 0.6, wantDist = clamp(ctx.camDist ?? 20, 6, 70);
    if (!cam.init) { cam.yaw = wantYaw; cam.dist = wantDist; cam.x = px; cam.y = py; cam.z = pz; cam.init = true; }
    let dy = wantYaw - cam.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    cam.yaw += dy * (1 - Math.exp(-10 * dt));
    cam.dist = damp(cam.dist, wantDist, 9, dt);
    cam.x = damp(cam.x, px, 12, dt); cam.z = damp(cam.z, pz, 12, dt); cam.y = damp(cam.y, py, 6, dt);
    const t = clamp((cam.dist - 8) / 52, 0, 1);
    const pitch = lerp(0.2, 1.0, Math.pow(t, 1.1));
    const lookUp = lerp(1.5, 0.6, t);
    target.set(cam.x, cam.y + lookUp, cam.z);
    const cp = Math.cos(pitch);
    camera.position.set(target.x + Math.sin(cam.yaw) * cp * cam.dist, target.y + Math.sin(pitch) * cam.dist, target.z + Math.cos(cam.yaw) * cp * cam.dist);
    if (world) {
      const gh = world.heightAt(camera.position.x, camera.position.z) + 0.8;
      if (camera.position.y < gh) camera.position.y = gh;
    }
    if (cam.shake > 0) {
      cam.shake = Math.max(0, cam.shake - dt * 2);
      camera.position.x += (Math.random() - 0.5) * cam.shake * 0.3;
      camera.position.y += (Math.random() - 0.5) * cam.shake * 0.3;
    }
    camera.lookAt(target);
    sky.position.copy(camera.position);

    // sombra segue o jogador (com encaixe na grade de texels para reduzir tremulação)
    if (Q.shadow) {
      const S = clamp(cam.dist * 1.05 + 10, 18, 52);
      const sc = sun.shadow.camera;
      if (sc.right !== S) { sc.left = -S; sc.right = S; sc.top = S; sc.bottom = -S; sc.updateProjectionMatrix(); }
      const tex = (2 * S) / Q.shadow;
      const tx = Math.round(target.x / tex) * tex, tz = Math.round(target.z / tex) * tex;
      sun.target.position.set(tx, cam.y, tz);
      sun.position.set(tx + env.lightDir.x * 100, cam.y + env.lightDir.y * 100, tz + env.lightDir.z * 100);
    } else {
      sun.target.position.set(target.x, cam.y, target.z);
      sun.position.copy(sun.target.position).addScaledVector(env.lightDir, 100);
    }
    return target;
  }

  // ---------------------------------------------------------------- qualidade / tamanho
  function setQuality(name) {
    Q = QUALITY[name] || QUALITY.media; qName = name;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.pr));
    const wantShadow = !!Q.shadow;
    const changed = renderer.shadowMap.enabled !== wantShadow;
    renderer.shadowMap.enabled = wantShadow;
    sun.castShadow = wantShadow;
    if (wantShadow && sun.shadow.mapSize.x !== Q.shadow) {
      sun.shadow.mapSize.set(Q.shadow, Q.shadow);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
    if (changed) scene.traverse(o => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.needsUpdate = true; }); });
    makeDust(Q.dust);
    if (composer) { for (const p of composer.passes) p.dispose?.(); composer.dispose(); composer = null; bloom = null; }
    resize();
    buildComposer();
  }
  function resize() {
    const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.fov = camera.aspect < 1 ? clamp(50 / Math.sqrt(camera.aspect), 50, 68) : 50;
    camera.updateProjectionMatrix();
    // setSize do composer com alvo multiamostrado não atualiza tudo: recria (barato e raro)
    if (composer) buildComposer();
  }

  function render() {
    if (composer) composer.render(); else renderer.render(scene, camera);
  }

  setQuality(quality);

  return {
    renderer, scene, camera, sun, hemi, env, cam, target, setWorld,
    get quality() { return qName; }, get Q() { return Q; },
    updateEnv, updateCamera, setQuality, resize, render,
    dispose() { renderer.dispose(); pmrem.dispose(); cubeRT.dispose(); if (envRT) envRT.dispose(); },
  };
}
