// Minimapa redondo no canto: terreno (bioma + relevo) pré-desenhado uma vez, recortado em volta do jogador e
// girado com a câmera (o "para cima" do mapa é o "para frente" da tela). Marca construções, outros jogadores,
// ruínas (apagadas depois de visitadas) e o alvo da missão. Toque/clique alterna entre perto e longe.
import { BUILDINGS } from './data.js';
import { BIOMES } from './world.js';
import { jazidaResto } from './sim/core.js';

export function createMinimapa(canvas, world) {
  const N = world.N;
  const base = document.createElement('canvas');
  base.width = N; base.height = N;
  const bctx = base.getContext('2d');
  const img = bctx.createImageData(N, N);
  let hMin = Infinity, hMax = -Infinity;
  for (let i = 0; i < N * N; i++) { const h = world.heights[i]; if (h < hMin) hMin = h; if (h > hMax) hMax = h; }
  const esgotadas = new Set();
  function pintar(i) {
    const x = i % N, y = Math.floor(i / N);
    const bi = BIOMES[world.biome[i]] || BIOMES[0];
    const h = (world.heights[i] - hMin) / Math.max(1e-3, hMax - hMin);
    // relevo: luz vinda do noroeste
    const hx = world.heights[y * N + Math.min(N - 1, x + 1)] - world.heights[i];
    const hz = world.heights[Math.min(N - 1, y + 1) * N + x] - world.heights[i];
    let k = 0.75 + h * 0.35 - (hx + hz) * 0.18;
    let c = bi.cor;
    const dep = esgotadas.has(i) ? 0 : world.deposit[i];
    if (dep === 4) c = [0.7, 0.86, 0.95];
    else if (dep === 7) c = [0.9, 0.35, 0.12];
    else if (dep) c = [c[0] * 0.8 + 0.1, c[1] * 0.8 + 0.08, c[2] * 0.8 + 0.06];
    if (world.blocked[i]) k *= 0.65;
    k = Math.max(0.35, Math.min(1.3, k));
    img.data[i * 4] = Math.min(255, c[0] * 255 * k);
    img.data[i * 4 + 1] = Math.min(255, c[1] * 255 * k);
    img.data[i * 4 + 2] = Math.min(255, c[2] * 255 * k);
    img.data[i * 4 + 3] = 255;
  }
  for (let i = 0; i < N * N; i++) pintar(i);
  bctx.putImageData(img, 0, 0);

  const ctx = canvas.getContext('2d');
  let raio = 32; // células mostradas do centro até a borda
  canvas.addEventListener('click', () => { raio = raio === 32 ? 70 : 32; });

  // jazidas que acabaram somem do mapa (confere só as células mexidas, a cada ~2 s)
  let jzT = 0;
  function atualizaJazidas(state) {
    const agora = performance.now();
    if (agora - jzT < 2000 || !state.jz) return;
    jzT = agora;
    let mudou = false;
    for (const k in state.jz) {
      const i = +k;
      if (!esgotadas.has(i) && jazidaResto(state, world, i) <= 0) { esgotadas.add(i); pintar(i); mudou = true; }
    }
    if (mudou) bctx.putImageData(img, 0, 0);
  }

  function draw(state, me, yaw, others, alvo, myId) {
    atualizaJazidas(state);
    const S = canvas.width, R = S / 2, esc = R / raio;
    ctx.save();
    ctx.clearRect(0, 0, S, S);
    ctx.beginPath(); ctx.arc(R, R, R - 1, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#05070f'; ctx.fillRect(0, 0, S, S);
    // mundo → mapa: girar para que (-sin yaw, -cos yaw) aponte para cima
    ctx.translate(R, R);
    ctx.rotate(yaw);
    ctx.scale(esc, esc);
    ctx.translate(-me.x, -me.z);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(base, 0, 0);
    // construções
    for (const b of Object.values(state.b)) {
      const d = BUILDINGS[b.type];
      if (!d) continue;
      ctx.fillStyle = b.type === 'esteira' ? 'rgba(255,200,90,0.8)' : b.type === 'capsula' ? '#ffffff' : '#e8eef8';
      ctx.fillRect(b.x, b.y, d.w, d.h);
    }
    // ruínas
    const vistas = state.stats?.ruins || [];
    for (const ru of world.ruins) {
      ctx.fillStyle = vistas.includes(ru.i) ? 'rgba(180,120,255,0.45)' : '#c77dff';
      ctx.beginPath(); ctx.arc(ru.x, ru.z, 1.6 / esc * 3, 0, Math.PI * 2); ctx.fill();
    }
    // alvo da missão
    if (alvo) {
      ctx.strokeStyle = '#ffd36b'; ctx.lineWidth = 2 / esc;
      ctx.beginPath(); ctx.arc(alvo.x, alvo.z, 6 / esc, 0, Math.PI * 2); ctx.stroke();
    }
    // outros jogadores
    for (const id in others) {
      const o = others[id], sp = state.players?.[id];
      ctx.fillStyle = sp?.cor || '#ffb347';
      ctx.beginPath(); ctx.arc(o.x, o.z, 3.5 / esc, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    // eu: seta no centro apontando para onde olho (relativo à câmera)
    ctx.save();
    ctx.translate(R, R);
    ctx.rotate(yaw - me.rot + Math.PI);
    ctx.fillStyle = state.players?.[myId]?.cor || '#ffb347';
    ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(5, 5); ctx.lineTo(0, 2.5); ctx.lineTo(-5, 5); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    // borda
    ctx.strokeStyle = 'rgba(140,200,255,0.55)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(R, R, R - 1.5, 0, Math.PI * 2); ctx.stroke();
  }
  return { draw };
}
