// Gera os ícones PNG do PWA (sem dependências): node eden9/tools/gerar-icones.mjs
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'icons');

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, px) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; px.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (v) => Math.max(0, Math.min(1, v));
function desenhar(S, maskable) {
  const px = Buffer.alloc(S * S * 4);
  const ss = 3; // supersampling
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let R = 0, G = 0, B = 0, A = 0;
    for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
      const u = (x + (sx + 0.5) / ss) / S * 2 - 1, v = (y + (sy + 0.5) / ss) / S * 2 - 1;
      const sc = maskable ? 1.25 : 1;
      const U = u * sc, V = v * sc;
      // fundo: céu noturno com degradê
      let r = mix(0.02, 0.10, clamp((V + 1) / 2)), g = mix(0.03, 0.05, clamp((V + 1) / 2)), b = mix(0.12, 0.18, clamp((V + 1) / 2));
      const st = Math.sin(U * 91.7 + V * 47.3) * Math.sin(U * 33.1 - V * 77.9);
      if (st > 0.985) { r += 0.6; g += 0.6; b += 0.7; }
      // planeta
      const px0 = 0.0, py0 = 0.22, pr = 0.62;
      const dx = U - px0, dy = V - py0, d = Math.hypot(dx, dy);
      const glow = clamp(1 - Math.abs(d - pr) / 0.12);
      r += glow * 0.15; g += glow * 0.6; b += glow * 0.8;
      if (d < pr) {
        const lat = dy / pr, lon = dx / pr;
        const band = Math.sin(lat * 9 + Math.sin(lon * 4) * 1.2) * 0.5 + 0.5;
        const luz = clamp(0.35 + 0.75 * (-(dx * 0.6 + dy * 0.8) / pr + 0.2));
        r = mix(0.55, 0.85, band) * luz + 0.05; g = mix(0.22, 0.42, band) * luz + 0.03; b = mix(0.15, 0.28, band) * luz + 0.06;
        // pontos bioluminescentes no lado escuro
        const dots = Math.sin(U * 60) * Math.sin(V * 57);
        if (luz < 0.45 && dots > 0.93) { r = 0.3; g = 1; b = 0.95; }
      }
      // chão em primeiro plano com domo
      const ground = V > 0.62 + Math.sin(U * 3) * 0.04;
      if (ground) { r = 0.07; g = 0.06; b = 0.1; }
      const dd = Math.hypot(U + 0.05, (V - 0.66) * 1.25);
      if (dd < 0.26 && V < 0.66) { r = 0.75; g = 0.95; b = 1.0; const e = dd / 0.26; r *= 0.5 + 0.5 * e; g *= 0.6 + 0.4 * e; }
      const lamp = Math.hypot(U - 0.42, V - 0.6);
      if (lamp < 0.05) { r = 1; g = 0.75; b = 0.35; }
      r += clamp(1 - lamp / 0.25) * 0.25; g += clamp(1 - lamp / 0.25) * 0.15;
      // cantos arredondados (não-maskable)
      let a = 1;
      if (!maskable) { const q = Math.max(Math.abs(u), Math.abs(v)); const rr = Math.hypot(Math.max(0, Math.abs(u) - 0.78), Math.max(0, Math.abs(v) - 0.78)); if (rr > 0.22 || q > 1) a = 0; }
      R += clamp(r); G += clamp(g); B += clamp(b); A += a;
    }
    const n = ss * ss, i = (y * S + x) * 4;
    px[i] = Math.round(R / n * 255); px[i + 1] = Math.round(G / n * 255); px[i + 2] = Math.round(B / n * 255); px[i + 3] = Math.round(A / n * 255);
  }
  return png(S, S, px);
}
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'icon-192.png'), desenhar(192, false));
fs.writeFileSync(path.join(OUT, 'icon-512.png'), desenhar(512, false));
fs.writeFileSync(path.join(OUT, 'maskable-512.png'), desenhar(512, true));
console.log('ícones gerados em', OUT);
