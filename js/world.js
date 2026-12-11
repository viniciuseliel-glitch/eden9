// Geração procedural do planeta a partir de uma semente.
import { makeSimplex, mulberry32 } from './noise.js';
import { WORLD_SIZE } from './data.js';

export const BIOMES = [
  { id: 'ferrugem', nome: 'Planície de ferrugem', cor: [0.62, 0.36, 0.24], cor2: [0.78, 0.52, 0.32] },
  { id: 'cristal', nome: 'Campos de cristal', cor: [0.42, 0.33, 0.55], cor2: [0.62, 0.5, 0.72] },
  { id: 'pantano', nome: 'Pântano luminoso', cor: [0.16, 0.34, 0.33], cor2: [0.25, 0.5, 0.42] },
  { id: 'tundra', nome: 'Tundra pálida', cor: [0.66, 0.7, 0.74], cor2: [0.83, 0.86, 0.9] },
];

// Tipos de flora: g = brilha à noite, item = o que dá ao coletar
export const FLORA = [
  { id: 'lanterna', nome: 'Lanterna-do-brejo', item: 'biomassa', n: 3, g: '#4dfff0' },
  { id: 'coral', nome: 'Coral-terrestre', item: 'biomassa', n: 2, g: '#ff5fd2' },
  { id: 'fragmento', nome: 'Espinho de cristal', item: 'quartzo', n: 2, g: '#b98bff' },
  { id: 'samambaia', nome: 'Samambaia-ferrugem', item: 'biomassa', n: 2, g: null },
  { id: 'cogumelo', nome: 'Cogumelo-âmbar', item: 'biomassa', n: 4, g: '#ffb347', semente: 'sem_alga' },
];

export function generateWorld(seed) {
  const N = WORLD_SIZE;
  const S = makeSimplex(seed);
  const S2 = makeSimplex(seed * 7 + 13);
  const rnd = mulberry32(seed ^ 0x9e3779b9);
  const spawn = { x: N / 2, z: N / 2 };

  // --- biomas
  const biome = new Uint8Array(N * N);
  const temp = new Float32Array(N * N), moist = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    const t = S.fbm(x / 95 + 31.7, y / 95 - 12.2, 3);
    const m = S2.fbm(x / 70 - 7.1, y / 70 + 44.4, 3);
    temp[i] = t; moist[i] = m;
    let b = 0;
    if (t < -0.28) b = 3;
    else if (m > 0.22) b = 2;
    else if (m < -0.25 && t > -0.1) b = 1;
    biome[i] = b;
  }
  // nascimento sempre em ferrugem
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const d = Math.hypot(x + 0.5 - spawn.x, y + 0.5 - spawn.z);
    if (d < 14) biome[y * N + x] = 0;
  }

  // --- altura (cantos)
  const M = N + 1;
  const heights = new Float32Array(M * M);
  for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) {
    let h = S.fbm(x / 38, y / 38, 4) * 3.2 + S2.fbm(x / 11, y / 11, 2) * 0.45;
    const ridge = 1 - Math.abs(S2.noise(x / 60 + 5, y / 60 - 5));
    h += Math.pow(ridge, 6) * 3.5;
    const d = Math.hypot(x - spawn.x, y - spawn.z);
    const flat = Math.min(1, Math.max(0, (d - 9) / 10));
    h = h * flat;
    // borda do mapa sobe (paredão natural)
    const e = Math.min(x, y, N - x, N - y);
    if (e < 6) h += (6 - e) * 1.4;
    heights[y * M + x] = h;
  }

  // --- jazidas
  const deposit = new Uint8Array(N * N);
  const blob = (cx, cy, r, type, density = 0.7) => {
    for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
      if (x < 6 || y < 6 || x >= N - 6 || y >= N - 6) continue;
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      const n = S.noise(x * 0.5 + type * 17, y * 0.5 - type * 9) * 0.35;
      if (d / r + n < density + 0.3 && Math.hypot(x + 0.5 - spawn.x, y + 0.5 - spawn.z) > 5) deposit[y * N + x] = type;
    }
  };
  // garantidas perto do início
  const a0 = rnd() * Math.PI * 2;
  const near = [[1, 9, 2.6], [2, 12, 2.3], [3, 11, 2.0], [4, 15, 2.6], [5, 20, 2.0]];
  near.forEach(([type, dist, r], k) => {
    const a = a0 + k * 1.3 + rnd() * 0.4;
    blob(spawn.x + Math.cos(a) * dist, spawn.z + Math.sin(a) * dist, r, type);
  });
  // espalhadas
  const scatter = (type, count, minD, rmin, rmax, biomePref = -1) => {
    let placed = 0, tries = 0;
    while (placed < count && tries < count * 40) {
      tries++;
      const x = 10 + rnd() * (N - 20), y = 10 + rnd() * (N - 20);
      if (Math.hypot(x - spawn.x, y - spawn.z) < minD) continue;
      if (biomePref >= 0 && biome[Math.floor(y) * N + Math.floor(x)] !== biomePref && rnd() < 0.7) continue;
      blob(x, y, rmin + rnd() * (rmax - rmin), type);
      placed++;
    }
  };
  scatter(1, 16, 18, 2, 4, 0);
  scatter(2, 13, 18, 2, 3.6);
  scatter(3, 12, 16, 1.6, 3, 1);
  scatter(4, 12, 16, 2.5, 4.5, 3);
  scatter(5, 10, 18, 2, 3.5, 2);
  scatter(6, 6, 38, 1.4, 2.2, 1);
  // fendas geotérmicas: linhas curtas
  for (let k = 0; k < 7; k++) {
    let x = 14 + rnd() * (N - 28), y = 14 + rnd() * (N - 28);
    if (Math.hypot(x - spawn.x, y - spawn.z) < 30) { k--; continue; }
    const a = rnd() * Math.PI;
    for (let s = 0; s < 5; s++) {
      const cx = Math.floor(x + Math.cos(a) * s), cy = Math.floor(y + Math.sin(a) * s);
      deposit[cy * N + cx] = 7;
      deposit[cy * N + cx + 1] = 7;
    }
  }
  // gelo deixa o chão um pouco mais baixo e liso; fenda afunda
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const d = deposit[y * N + x];
    if (d === 4 || d === 7) {
      const dz = d === 4 ? -0.12 : -0.35;
      heights[y * M + x] += dz * 0.25; heights[y * M + x + 1] += dz * 0.25;
      heights[(y + 1) * M + x] += dz * 0.25; heights[(y + 1) * M + x + 1] += dz * 0.25;
    }
  }

  // --- ruínas dos Silentes
  const ruins = [];
  const blocked = new Uint8Array(N * N);
  {
    let tries = 0;
    while (ruins.length < 8 && tries < 2000) {
      tries++;
      const minD = ruins.length === 0 ? 20 : 30;
      const maxD = ruins.length === 0 ? 26 : 999;
      const x = Math.floor(12 + rnd() * (N - 24)), y = Math.floor(12 + rnd() * (N - 24));
      const d = Math.hypot(x - spawn.x, y - spawn.z);
      if (d < minD || d > maxD) continue;
      if (ruins.some(r => Math.hypot(r.x - x, r.z - y) < 22)) continue;
      ruins.push({ x: x + 0.5, z: y + 0.5, i: ruins.length, rot: rnd() * Math.PI * 2 });
      for (let yy = y - 1; yy <= y + 1; yy++) for (let xx = x - 1; xx <= x + 1; xx++) {
        blocked[yy * N + xx] = 1; deposit[yy * N + xx] = 0;
      }
    }
  }

  // --- flora
  const flora = [];
  const floraAt = new Int32Array(N * N).fill(-1);
  for (let y = 7; y < N - 7; y++) for (let x = 7; x < N - 7; x++) {
    const i = y * N + x;
    if (deposit[i] || blocked[i]) continue;
    if (Math.hypot(x + 0.5 - spawn.x, y + 0.5 - spawn.z) < 6) continue;
    const b = biome[i];
    const dens = [0.05, 0.08, 0.2, 0.035][b] * (0.6 + 0.8 * (S2.noise(x / 9, y / 9) * 0.5 + 0.5));
    if (rnd() > dens) continue;
    let t;
    const r = rnd();
    if (b === 0) t = r < 0.6 ? 3 : (r < 0.85 ? 4 : 1);
    else if (b === 1) t = r < 0.65 ? 2 : (r < 0.85 ? 1 : 0);
    else if (b === 2) t = r < 0.55 ? 0 : (r < 0.8 ? 4 : 1);
    else t = r < 0.5 ? 2 : 3;
    floraAt[i] = flora.length;
    flora.push({ x: x + 0.2 + rnd() * 0.6, z: y + 0.2 + rnd() * 0.6, t, s: 0.7 + rnd() * 0.7, r: rnd() * Math.PI * 2, cell: i });
  }

  // --- ruínas extras (9–12): geradas DEPOIS da flora, com PRNG próprio, longe do início e só em
  // células livres (sem flora nem jazida) — assim planetas que já existem não mudam nada além delas.
  {
    const r2 = mulberry32(seed ^ 0x51e7e5);
    let tries = 0;
    while (ruins.length < 12 && tries < 3000) {
      tries++;
      const x = Math.floor(14 + r2() * (N - 28)), y = Math.floor(14 + r2() * (N - 28));
      if (Math.hypot(x - spawn.x, y - spawn.z) < 45) continue;
      if (ruins.some(r => Math.hypot(r.x - x, r.z - y) < 20)) continue;
      let livre = true;
      for (let yy = y - 2; yy <= y + 2 && livre; yy++) for (let xx = x - 2; xx <= x + 2; xx++) {
        const i = yy * N + xx;
        if (floraAt[i] >= 0 || deposit[i] || blocked[i]) { livre = false; break; }
      }
      if (!livre) continue;
      ruins.push({ x: x + 0.5, z: y + 0.5, i: ruins.length, rot: r2() * Math.PI * 2 });
      for (let yy = y - 1; yy <= y + 1; yy++) for (let xx = x - 1; xx <= x + 1; xx++) blocked[yy * N + xx] = 1;
    }
  }

  function cornerH(x, y) {
    x = Math.max(0, Math.min(N, x)); y = Math.max(0, Math.min(N, y));
    return heights[y * M + x];
  }
  function heightAt(px, pz) {
    const x = Math.max(0, Math.min(N - 0.001, px)), z = Math.max(0, Math.min(N - 0.001, pz));
    const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
    const h00 = heights[iz * M + ix], h10 = heights[iz * M + ix + 1];
    const h01 = heights[(iz + 1) * M + ix], h11 = heights[(iz + 1) * M + ix + 1];
    return (h00 * (1 - fx) + h10 * fx) * (1 - fz) + (h01 * (1 - fx) + h11 * fx) * fz;
  }
  function areaHeight(x, y, w, h) {
    let mn = Infinity, mx = -Infinity, s = 0, c = 0;
    for (let yy = y; yy <= y + h; yy++) for (let xx = x; xx <= x + w; xx++) {
      const v = cornerH(xx, yy); mn = Math.min(mn, v); mx = Math.max(mx, v); s += v; c++;
    }
    return { min: mn, max: mx, avg: s / c };
  }

  return { seed, N, M, heights, biome, temp, moist, deposit, flora, floraAt, ruins, blocked, spawn, heightAt, areaHeight, cornerH };
}
