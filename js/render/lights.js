// Pool de PointLights: cada quadro os módulos registram "fontes de luz" candidatas; as N mais próximas
// do jogador (ponderadas por prioridade) recebem uma luz real, com fade para não piscar.
// O resto do brilho fica por conta de emissivo + bloom + sprites aditivos.
import * as THREE from 'three';

const CAP = 768;

export function createLights(scene) {
  const pool = [];
  const cx = new Float32Array(CAP), cy = new Float32Array(CAP), cz = new Float32Array(CAP);
  const cr = new Float32Array(CAP), cg = new Float32Array(CAP), cb = new Float32Array(CAP);
  const ci = new Float32Array(CAP), cd = new Float32Array(CAP), cs = new Float32Array(CAP);
  const ck = new Array(CAP);
  const order = [];
  let n = 0;

  function setCount(count) {
    while (pool.length < count) {
      const l = new THREE.PointLight(0xffffff, 0, 8, 1.5);
      l.castShadow = false;
      scene.add(l);
      pool.push({ l, key: null, want: 0 });
    }
    while (pool.length > count) { const s = pool.pop(); scene.remove(s.l); s.l.dispose?.(); }
  }

  function begin() { n = 0; }
  // key: identificador estável; color: THREE.Color (linear)
  function add(key, x, y, z, color, intensity, dist, prio = 1) {
    if (n >= CAP || intensity <= 0.01) return;
    cx[n] = x; cy[n] = y; cz[n] = z; cr[n] = color.r; cg[n] = color.g; cb[n] = color.b;
    ci[n] = intensity; cd[n] = dist; cs[n] = prio; ck[n] = key; n++;
  }

  const sel = new Map();
  function finish(target, dt) {
    const N = pool.length;
    order.length = 0;
    for (let i = 0; i < n; i++) {
      const dx = cx[i] - target.x, dz = cz[i] - target.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 46 * 46) continue;
      order.push(i);
      cs[i] = d2 / (cs[i] * cs[i]);  // vira "custo"
    }
    order.sort((a, b) => cs[a] - cs[b]);
    sel.clear();
    for (let k = 0; k < order.length && sel.size < N; k++) sel.set(ck[order[k]], order[k]);
    const used = new Set();
    for (const s of pool) {
      const i = s.key !== null ? sel.get(s.key) : undefined;
      if (i !== undefined) {
        used.add(s.key);
        s.l.position.set(cx[i], cy[i], cz[i]);
        s.l.color.setRGB(cr[i], cg[i], cb[i]);
        s.l.distance = cd[i];
        s.want = ci[i];
      } else {
        s.want = 0;
        if (s.l.intensity < 0.05) s.key = null;
      }
    }
    for (const [key, i] of sel) {
      if (used.has(key)) continue;
      const s = pool.find(p => p.key === null);
      if (!s) break;
      s.key = key; s.l.intensity = 0;
      s.l.position.set(cx[i], cy[i], cz[i]);
      s.l.color.setRGB(cr[i], cg[i], cb[i]);
      s.l.distance = cd[i]; s.want = ci[i];
    }
    const k = 1 - Math.exp(-7 * dt);
    for (const s of pool) {
      s.l.intensity += (s.want - s.l.intensity) * k;
      s.l.visible = true;
    }
  }

  return { setCount, begin, add, finish, get count() { return n; }, pool };
}
