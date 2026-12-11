// ÉDEN-9 — áudio 100% sintetizado com Web Audio (osciladores, ruído filtrado, envelopes,
// reverb por convolução com resposta gerada). Nenhum arquivo de som.
//
// Contrato:
//   audio.init()               — chamar após o primeiro gesto do usuário (cria o AudioContext)
//   audio.play(name, opts)     — efeitos (ver SFX abaixo). opts.x/opts.z => volume pela distância
//   audio.update(info)         — todo quadro: { x, z, sun, dark, wind, dust, storm, danger, machines, inAir }
//   audio.setVolume({master, music, sfx}) / audio.getVolume() — 0..1, salvo em localStorage 'eden9-audio'
//   audio.suspend() / audio.resume()
//
// Seguro antes do init(): tudo vira no-op. Não toca em window/document no topo do módulo
// (importável no Node para testes).

const STORE_KEY = 'eden9-audio';
const DEFAULT_VOL = { master: 0.8, music: 0.5, sfx: 0.8 };
const MAX_DIST = 25;          // som posicional some a partir daqui
const NEAR_DIST = 2;          // até aqui, volume cheio
const MAX_SFX_VOICES = 14;    // efeitos simultâneos
const MAX_MUSIC_NOTES = 20;   // notas de música simultâneas (pads contam)
const FADE_TAU = 8 / 3;       // constante de tempo => ~95% em 8 s
const MUSIC_BASE = 0.9;
const AMB_BASE = 0.9;

// ---------------------------------------------------------------- estado
let ctx = null;
let vol = null;
let noiseBuf = null;
let userSuspended = false;
let musicNotes = 0;
let lastParam = -1;
let breathNext = 0;
const N = {};                  // nós fixos do grafo
const L = { x: 0, z: 0 };      // ouvinte (jogador)
const voices = [];             // efeitos ativos
const dying = [];              // efeitos cortados aguardando desconectar
const lastPlay = {};
const lastT = {};
const musT = { day: 0, night: 0, tens: 0 };

// ---------------------------------------------------------------- utilidades
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => { const k = clamp((v - a) / (b - a)); return k * k * (3 - 2 * k); };
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const inRange = (pc, lo) => lo + (((pc - lo) % 12) + 12) % 12;   // pitch class -> MIDI >= lo
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const curve = (v) => v * v;    // volume perceptual

function loadVol() {
  if (vol) return vol;
  vol = { ...DEFAULT_VOL };
  try {
    if (typeof localStorage !== 'undefined') {
      const s = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      if (s && typeof s === 'object') {
        for (const k of Object.keys(DEFAULT_VOL)) if (Number.isFinite(s[k])) vol[k] = clamp(s[k]);
      }
    }
  } catch { /* sem storage */ }
  return vol;
}

function saveVol() {
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(STORE_KEY, JSON.stringify(vol)); } catch { /* cheio/privado */ }
}

function applyVol(tau = 0.05) {
  if (!ctx) return;
  const now = ctx.currentTime;
  N.master.gain.setTargetAtTime(curve(vol.master), now, tau);
  N.music.gain.setTargetAtTime(curve(vol.music) * MUSIC_BASE, now, tau);
  N.sfx.gain.setTargetAtTime(curve(vol.sfx), now, tau);
  N.sfxWet.gain.setTargetAtTime(curve(vol.sfx), now, tau);
  N.amb.gain.setTargetAtTime(curve(vol.sfx) * AMB_BASE, now, tau);
}

// muda parâmetro devagar, só quando o alvo mudou (evita empilhar eventos todo quadro)
function setT(param, key, v, tau) {
  const p = lastT[key];
  if (p !== undefined && Math.abs(p - v) < 0.0005 + Math.abs(v) * 0.01) return;
  lastT[key] = v;
  param.setTargetAtTime(v, ctx.currentTime, tau);
}

function safeDisconnect(n) { try { n.disconnect(); } catch { /* já desconectado */ } }
function safeStop(s, t) { try { s.stop(t); } catch { /* já parado */ } }

// ---------------------------------------------------------------- geradores básicos
function envelope(gp, t, a, peak, hold, dur) {
  peak = Math.max(peak, 0.0002);
  gp.setValueAtTime(0, t);
  gp.linearRampToValueAtTime(peak, t + a);
  if (hold > 0) gp.setValueAtTime(peak, t + a + hold);
  gp.exponentialRampToValueAtTime(0.0001, Math.max(t + a + hold + 0.01, t + dur));
}

// oscilador com envelope. o = { type, f, f2, glide, det, t, a, peak, hold, dur }
function tone(dest, o, list, onEnd) {
  const t = o.t, dur = o.dur;
  const osc = ctx.createOscillator();
  osc.type = o.type || 'sine';
  osc.frequency.setValueAtTime(o.f, t);
  if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, t + (o.glide || dur));
  if (o.det) osc.detune.value = o.det;
  const g = ctx.createGain();
  envelope(g.gain, t, o.a ?? 0.005, o.peak ?? 0.1, o.hold ?? 0, dur);
  osc.connect(g); g.connect(dest);
  osc.onended = () => { safeDisconnect(g); safeDisconnect(osc); if (onEnd) onEnd(); };
  osc.start(t); osc.stop(t + dur + 0.05);
  if (list) list.push(osc);
  return osc;
}

// ruído filtrado com envelope. o = { t, dur, a, peak, hold, ft, f, f2, q }
function noise(dest, o, list) {
  const t = o.t, dur = o.dur;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf; src.loop = true;
  const flt = ctx.createBiquadFilter();
  flt.type = o.ft || 'bandpass';
  flt.frequency.setValueAtTime(o.f || 1000, t);
  if (o.f2) flt.frequency.exponentialRampToValueAtTime(o.f2, t + (o.glide || dur));
  flt.Q.value = o.q ?? 1;
  const g = ctx.createGain();
  envelope(g.gain, t, o.a ?? 0.005, o.peak ?? 0.1, o.hold ?? 0, dur);
  src.connect(flt); flt.connect(g); g.connect(dest);
  src.onended = () => { safeDisconnect(g); safeDisconnect(flt); safeDisconnect(src); };
  src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
  if (list) list.push(src);
  return { src, flt };
}

function makeNoiseBuffer(sec = 2) {
  const len = Math.floor(ctx.sampleRate * sec);
  const b = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

// resposta ao impulso gerada: ruído estéreo com decaimento exponencial que escurece com o tempo
function makeImpulse(sec = 3.4, decay = 2.8) {
  const rate = ctx.sampleRate, len = Math.floor(rate * sec), pre = Math.floor(rate * 0.018);
  const b = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      if (i < pre) { d[i] = 0; continue; }
      const k = (i - pre) / (len - pre);
      const a = 0.85 - 0.75 * k;                 // filtro passa-baixa cada vez mais fechado
      lp += a * ((Math.random() * 2 - 1) - lp);
      d[i] = lp * Math.pow(1 - k, decay) * (1 + 0.6 * (1 - k));
    }
  }
  return b;
}

// ---------------------------------------------------------------- vozes de efeito
function cleanup(now) {
  for (let i = voices.length - 1; i >= 0; i--) {
    const v = voices[i];
    if (now > v.end + 0.25) { safeDisconnect(v.g); if (v.send) safeDisconnect(v.send); voices.splice(i, 1); }
  }
  for (let i = dying.length - 1; i >= 0; i--) {
    const v = dying[i];
    if (now > v.end) { safeDisconnect(v.g); if (v.send) safeDisconnect(v.send); dying.splice(i, 1); }
  }
}

function kill(v, now) {
  v.g.gain.cancelScheduledValues(now);
  v.g.gain.setValueAtTime(v.g.gain.value, now);
  v.g.gain.linearRampToValueAtTime(0, now + 0.04);
  for (const s of v.srcs) safeStop(s, now + 0.06);
  v.end = now + 0.15;
  dying.push(v);
}

function newVoice(prio, gain, dur, rev) {
  const now = ctx.currentTime;
  cleanup(now);
  if (voices.length >= MAX_SFX_VOICES) {
    let idx = -1;
    for (let i = 0; i < voices.length; i++) {
      const v = voices[i];
      if (v.prio > prio) continue;
      if (idx < 0 || v.prio < voices[idx].prio || (v.prio === voices[idx].prio && v.start < voices[idx].start)) idx = i;
    }
    if (idx < 0) return null;            // tudo mais importante tocando: descarta o novo
    kill(voices[idx], now);
    voices.splice(idx, 1);
  }
  const g = ctx.createGain();
  g.gain.value = gain;
  g.connect(N.sfx);
  let send = null;
  if (rev > 0) { send = ctx.createGain(); send.gain.value = rev; g.connect(send); send.connect(N.sfxWet); }
  const v = { g, send, srcs: [], prio, start: now, end: now + dur };
  voices.push(v);
  return v;
}

function distGain(o) {
  if (!o || typeof o.x !== 'number' || typeof o.z !== 'number') return 1;
  const d = Math.hypot(o.x - L.x, o.z - L.z);
  if (d >= MAX_DIST) return 0;
  if (d <= NEAR_DIST) return 1;
  const k = 1 - (d - NEAR_DIST) / (MAX_DIST - NEAR_DIST);
  return k * k;
}

function duck(level, hold) {
  if (!ctx) return;
  const now = ctx.currentTime, p = N.duck.gain;
  p.cancelScheduledValues(now);
  p.setValueAtTime(p.value, now);
  p.setTargetAtTime(level, now, 0.15);
  p.setTargetAtTime(1, now + hold, 1.6);
}

// atalhos usados pelos efeitos
const T = (v, o) => tone(o.to || v.g, o, v.srcs);
const Z = (v, o) => noise(v.g, o, v.srcs);
function filt(v, type, f, q = 1) {
  const fl = ctx.createBiquadFilter();
  fl.type = type; fl.frequency.value = f; fl.Q.value = q;
  fl.connect(v.g);
  return fl;
}
function boom(v, t, peak = 0.3, f = 90) {
  T(v, { f, f2: f * 0.52, glide: 0.45, t, a: 0.004, peak, dur: 0.9 });
  Z(v, { t, dur: 0.25, ft: 'lowpass', f: 260, q: 0.7, peak: peak * 0.5 });
}
function brass(v, t, m, dur, peak) {
  const f = mtof(m);
  const fl = filt(v, 'lowpass', f * 1.2, 1.6);
  fl.frequency.setValueAtTime(f * 1.2, t);
  fl.frequency.linearRampToValueAtTime(Math.min(f * 7, 9000), t + 0.07);
  fl.frequency.setTargetAtTime(f * 2.6, t + 0.09, 0.25);
  T(v, { type: 'sawtooth', f, det: -7, t, a: 0.03, peak: peak / 2, hold: dur * 0.45, dur, to: fl });
  tone(fl, { type: 'sawtooth', f, det: 7, t, a: 0.035, peak: peak / 2, hold: dur * 0.45, dur }, v.srcs);
}
function bellV(v, t, f, peak, dur = 1.4) {
  T(v, { f, t, a: 0.003, peak, dur });
  T(v, { f: f * 2.756, t, a: 0.002, peak: peak * 0.3, dur: dur * 0.35 });
  T(v, { f: f * 5.404, t, a: 0.001, peak: peak * 0.12, dur: dur * 0.15 });
}

// ---------------------------------------------------------------- material da coleta
const MAT = {
  ferro_min: 'metal', cobre_min: 'metal', ferro: 'metal', cobre: 'metal', aco: 'metal', placa: 'metal',
  engrenagem: 'metal', fio: 'metal', motor: 'metal', circuito: 'metal', metal: 'metal',
  quartzo: 'cristal', cristal: 'cristal', silicio: 'cristal',
  gelo: 'gelo', agua: 'gelo',
  biomassa: 'planta', batata: 'planta', frutavidro: 'planta', planta: 'planta', alga: 'planta',
  fruta: 'planta', racao: 'planta',
  carbono: 'rocha', rocha: 'rocha', pedra: 'rocha',
};
function matOf(item) {
  if (!item) return 'rocha';
  const s = String(item).toLowerCase();
  if (MAT[s]) return MAT[s];
  if (s.startsWith('sem_')) return 'planta';
  if (/min|ferro|cobre|metal|aco|sucata/.test(s)) return 'metal';
  if (/crist|quartz|silic/.test(s)) return 'cristal';
  if (/gelo|agua|neve/.test(s)) return 'gelo';
  if (/plant|bio|flor|fung|alga|fruta|semente|folha/.test(s)) return 'planta';
  return 'rocha';
}

// ---------------------------------------------------------------- efeitos
// cada um: { prio, dur, rev, gap (intervalo mínimo), gain, fn(v, t, opts) }
const SFX = {
  coleta: { prio: 2, dur: 1.2, rev: 0.18, gap: 0.05, fn(v, t, o) {
    const r = rnd(0.95, 1.05);
    switch (matOf(o.item)) {
      case 'metal':
        T(v, { f: 160 * r, f2: 85, glide: 0.1, t, a: 0.002, peak: 0.22, dur: 0.14 });
        Z(v, { t, dur: 0.05, f: 3200, q: 2, peak: 0.16 });
        T(v, { type: 'triangle', f: 523 * r, t, a: 0.002, peak: 0.08, dur: 0.38 });
        T(v, { f: 1347 * r, t, a: 0.001, peak: 0.05, dur: 0.26 });
        T(v, { f: 2161 * r, t, a: 0.001, peak: 0.025, dur: 0.16 });
        T(v, { f: 1760, t: t + 0.06, a: 0.004, peak: 0.035, dur: 0.14 });
        break;
      case 'cristal':
        [81, 85, 88].forEach((m, i) => bellV(v, t + i * 0.05, mtof(m) * r, 0.05, 1.1));
        Z(v, { t, dur: 0.04, ft: 'highpass', f: 5000, peak: 0.05 });
        break;
      case 'gelo':
        for (let i = 0; i < 5; i++) Z(v, { t: t + Math.random() * 0.12, dur: 0.025, ft: 'highpass', f: rnd(4000, 7000), peak: rnd(0.06, 0.14) });
        Z(v, { t, dur: 0.09, ft: 'lowpass', f: 900, peak: 0.12 });
        T(v, { f: 2637 * r, t: t + 0.02, a: 0.002, peak: 0.04, dur: 0.3 });
        T(v, { f: 3520 * r, t: t + 0.05, a: 0.002, peak: 0.025, dur: 0.18 });
        break;
      case 'planta':
        Z(v, { t, dur: 0.2, f: 2600, f2: 1100, q: 0.8, a: 0.02, peak: 0.1 });
        T(v, { f: 420 * r, f2: 170, glide: 0.1, t, a: 0.003, peak: 0.18, dur: 0.13 });
        T(v, { f: 660 * r, f2: 990 * r, glide: 0.1, t: t + 0.05, a: 0.01, peak: 0.045, dur: 0.18 });
        break;
      default: // rocha / carbono
        Z(v, { t, dur: 0.12, ft: 'lowpass', f: 700, peak: 0.25 });
        T(v, { f: 140 * r, f2: 70, glide: 0.12, t, a: 0.003, peak: 0.22, dur: 0.16 });
        Z(v, { t: t + 0.01, dur: 0.03, ft: 'highpass', f: 3000, peak: 0.05 });
    }
  } },

  construir: { prio: 3, dur: 1.0, rev: 0.25, gap: 0.08, fn(v, t) {
    T(v, { f: 110, f2: 45, glide: 0.25, t, a: 0.003, peak: 0.32, dur: 0.32 });
    Z(v, { t, dur: 0.12, f: 1800, q: 3, peak: 0.18 });
    T(v, { type: 'triangle', f: 330, t, a: 0.002, peak: 0.05, dur: 0.3 });
    Z(v, { t: t + 0.05, dur: 0.25, ft: 'highpass', f: 2500, a: 0.02, peak: 0.035 });
    T(v, { f: 880, t: t + 0.14, a: 0.005, peak: 0.06, dur: 0.5 });
    T(v, { f: 1318.5, t: t + 0.22, a: 0.005, peak: 0.055, dur: 0.6 });
  } },

  remover: { prio: 3, dur: 0.8, rev: 0.2, gap: 0.08, fn(v, t) {
    Z(v, { t, dur: 0.35, f: 1400, f2: 280, q: 1.2, a: 0.03, peak: 0.12 });
    T(v, { f: 1318.5, t, a: 0.004, peak: 0.045, dur: 0.25 });
    T(v, { f: 880, t: t + 0.09, a: 0.004, peak: 0.045, dur: 0.35 });
    T(v, { f: 95, f2: 55, t: t + 0.05, a: 0.003, peak: 0.18, dur: 0.2 });
  } },

  cabo: { prio: 2, dur: 0.5, rev: 0.12, gap: 0.05, fn(v, t) {
    const bp = filt(v, 'bandpass', 1500, 1);
    tone(bp, { type: 'sawtooth', f: 1800, f2: 220, glide: 0.18, t, a: 0.002, peak: 0.1, dur: 0.2 }, v.srcs);
    Z(v, { t, dur: 0.12, ft: 'highpass', f: 3200, peak: 0.07 });
    T(v, { f: 2400, t, a: 0.001, peak: 0.08, dur: 0.025 });
    T(v, { type: 'triangle', f: 240, t: t + 0.06, a: 0.01, peak: 0.045, hold: 0.06, dur: 0.25 });
  } },

  erro: { prio: 3, dur: 0.5, rev: 0.08, gap: 0.15, fn(v, t) {
    const lp = filt(v, 'lowpass', 1300, 0.7);
    tone(lp, { type: 'triangle', f: 220, t, a: 0.006, peak: 0.13, hold: 0.06, dur: 0.15 }, v.srcs);
    tone(lp, { type: 'triangle', f: 174.6, t: t + 0.14, a: 0.006, peak: 0.13, hold: 0.08, dur: 0.25 }, v.srcs);
  } },

  clique: { prio: 1, dur: 0.1, rev: 0, gap: 0.03, fn(v, t) {
    T(v, { f: 1600 * rnd(0.97, 1.03), t, a: 0.001, peak: 0.07, dur: 0.035 });
    Z(v, { t, dur: 0.012, ft: 'highpass', f: 4000, peak: 0.04 });
  } },

  missao: { prio: 5, dur: 3.6, rev: 0.4, gap: 0.5, fn(v, t) {
    duck(0.2, 3.0);
    // anacruse ascendente (D lídio) -> E/D -> Dmaj9 brilhante
    brass(v, t, 69, 0.16, 0.07);
    brass(v, t + 0.12, 74, 0.16, 0.07);
    brass(v, t + 0.24, 76, 0.2, 0.08);
    boom(v, t + 0.4, 0.28, 85);
    for (const m of [50, 64, 68, 71]) brass(v, t + 0.4, m, 0.55, 0.06);
    boom(v, t + 1.0, 0.34, 73);
    for (const m of [50, 62, 69, 73, 76, 78]) brass(v, t + 1.0, m, 1.9, 0.055);
    [93, 88, 97, 92, 100].forEach((m, i) => bellV(v, t + 1.05 + i * 0.09, mtof(m), 0.025, 1.6));
    Z(v, { t: t + 1.0, dur: 1.6, ft: 'highpass', f: 6500, a: 0.3, peak: 0.015 });
  } },

  conquista: { prio: 4, dur: 2.0, rev: 0.45, gap: 0.4, fn(v, t) {
    duck(0.45, 1.5);
    [81, 85, 88, 93].forEach((m, i) => bellV(v, t + i * 0.07, mtof(m), 0.055, 1.4));
    for (const m of [69, 73, 76]) T(v, { f: mtof(m), t: t + 0.25, a: 0.15, peak: 0.025, hold: 0.4, dur: 1.4 });
    Z(v, { t, dur: 0.7, ft: 'highpass', f: 6500, a: 0.1, peak: 0.02 });
  } },

  vesta: { prio: 4, dur: 0.6, rev: 0.3, gap: 0.25, fn(v, t) {
    duck(0.6, 1.8);
    T(v, { f: 987.8, t, a: 0.01, peak: 0.055, hold: 0.04, dur: 0.14 });
    T(v, { f: 1318.5, t: t + 0.1, a: 0.012, peak: 0.045, hold: 0.05, dur: 0.32 });
    T(v, { type: 'triangle', f: 493.9, t, a: 0.02, peak: 0.015, dur: 0.4 });
  } },

  alarme: { prio: 5, dur: 1.4, rev: 0.1, gap: 2.0, fn(v, t) {
    const lp = filt(v, 'lowpass', 1800, 0.7);
    for (const k of [0, 0.6]) {
      tone(lp, { type: 'triangle', f: 659.3, t: t + k, a: 0.02, peak: 0.08, hold: 0.12, dur: 0.2 }, v.srcs);
      tone(lp, { type: 'triangle', f: 523.3, t: t + k + 0.22, a: 0.02, peak: 0.08, hold: 0.16, dur: 0.28 }, v.srcs);
    }
  } },

  passo: { prio: 0, dur: 0.15, rev: 0, gap: 0.09, gain: 0.8, fn(v, t) {
    Z(v, { t, dur: 0.07, ft: 'lowpass', f: rnd(450, 900), q: 0.8, peak: rnd(0.09, 0.13) });
    Z(v, { t, dur: 0.04, ft: 'highpass', f: rnd(2200, 3200), peak: 0.025 });
    T(v, { f: rnd(80, 100), f2: 55, t, a: 0.002, peak: 0.07, dur: 0.06 });
  } },

  colheita: { prio: 3, dur: 1.0, rev: 0.3, gap: 0.1, fn(v, t) {
    Z(v, { t, dur: 0.22, f: 2400, f2: 1000, q: 0.8, a: 0.02, peak: 0.1 });
    T(v, { f: 380, f2: 160, glide: 0.1, t, a: 0.003, peak: 0.16, dur: 0.13 });
    [76, 81, 85].forEach((m, i) => {
      T(v, { type: 'triangle', f: mtof(m), t: t + 0.08 + i * 0.08, a: 0.004, peak: 0.06, dur: 0.45 });
      T(v, { f: mtof(m + 12), t: t + 0.08 + i * 0.08, a: 0.004, peak: 0.015, dur: 0.25 });
    });
  } },

  pesquisa: { prio: 4, dur: 2.4, rev: 0.4, gap: 0.4, fn(v, t) {
    const scale = [76, 78, 80, 81, 83, 85, 88, 90, 92, 93];
    for (let i = 0; i < 8; i++) T(v, { f: mtof(pick(scale)), t: t + i * 0.045, a: 0.002, peak: 0.035, dur: 0.05 });
    T(v, { f: 400, f2: 1600, t: t + 0.35, a: 0.1, peak: 0.028, dur: 0.5 });
    for (const m of [81, 85, 88, 92]) T(v, { f: mtof(m), t: t + 0.75, a: 0.06, peak: 0.03, hold: 0.3, dur: 1.5 });
    bellV(v, t + 0.75, mtof(93), 0.03, 1.4);
  } },

  morte: { prio: 6, dur: 4.2, rev: 0.5, gap: 2.0, fn(v, t) {
    duck(0.12, 5.0);
    T(v, { f: 196, f2: 49, glide: 2.6, t, a: 0.05, peak: 0.18, hold: 0.8, dur: 3.6 });
    const lp = filt(v, 'lowpass', 1400, 0.8);
    lp.frequency.setValueAtTime(1400, t);
    lp.frequency.exponentialRampToValueAtTime(140, t + 3.2);
    for (const m of [50, 51, 57]) tone(lp, { type: 'sawtooth', f: mtof(m), t, a: 0.3, peak: 0.035, hold: 1.2, dur: 3.6 }, v.srcs);
    Z(v, { t, dur: 3.2, ft: 'lowpass', f: 420, a: 0.9, peak: 0.07 });
    for (const [k, p] of [[0, 0.28], [0.95, 0.22], [2.25, 0.14]]) {
      T(v, { f: 62, f2: 45, t: t + k, a: 0.004, peak: p, dur: 0.18 });
      T(v, { f: 58, f2: 42, t: t + k + 0.22, a: 0.004, peak: p * 0.6, dur: 0.16 });
    }
  } },

  tempestade: { prio: 4, dur: 3.2, rev: 0.15, gap: 1.5, fn(v, t) {
    const a = Z(v, { t, dur: 2.9, f: 300, q: 0.7, a: 0.9, hold: 0.4, peak: 0.22 });
    a.flt.frequency.setValueAtTime(300, t);
    a.flt.frequency.exponentialRampToValueAtTime(1300, t + 1.2);
    a.flt.frequency.exponentialRampToValueAtTime(380, t + 2.9);
    const w = Z(v, { t, dur: 2.7, f: 900, q: 10, a: 1.0, hold: 0.3, peak: 0.05 });
    w.flt.frequency.setValueAtTime(900, t);
    w.flt.frequency.exponentialRampToValueAtTime(1650, t + 1.3);
    w.flt.frequency.exponentialRampToValueAtTime(700, t + 2.7);
    Z(v, { t, dur: 2.6, ft: 'lowpass', f: 150, q: 0.7, a: 0.6, hold: 0.5, peak: 0.2 });
    Z(v, { t: t + 0.4, dur: 2.0, ft: 'highpass', f: 4500, a: 0.6, peak: 0.03 });
  } },
};

// ---------------------------------------------------------------- grafo fixo
function buildGraph() {
  const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };
  const lfo = (f, depth, target, type = 'sine') => {
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = f;
    const d = g(depth); o.connect(d); d.connect(target); o.start();
    return d;
  };
  const loopNoise = () => {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    s.start(0, Math.random() * 1.5); return s;
  };
  const bq = (type, f, q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };

  // saída: soma -> compressor -> master -> alto-falante
  N.sum = g(1);
  N.comp = ctx.createDynamicsCompressor();
  N.comp.threshold.value = -16; N.comp.knee.value = 12; N.comp.ratio.value = 4;
  N.comp.attack.value = 0.008; N.comp.release.value = 0.25;
  N.master = g(0);
  N.sum.connect(N.comp); N.comp.connect(N.master); N.master.connect(ctx.destination);

  // reverb por convolução
  N.verb = ctx.createConvolver();
  N.verb.buffer = makeImpulse();
  N.verbRet = g(0.55);
  N.verb.connect(N.verbRet); N.verbRet.connect(N.sum);

  // barramentos
  N.sfx = g(0); N.sfx.connect(N.sum);
  N.sfxWet = g(0); N.sfxWet.connect(N.verb);
  N.amb = g(0); N.amb.connect(N.sum);
  N.duck = g(0);                                  // também faz o fade-in inicial
  N.music = g(0); N.duck.connect(N.music); N.music.connect(N.sum);
  N.musicSend = g(0.5); N.music.connect(N.musicSend); N.musicSend.connect(N.verb);

  // camadas de música
  N.dayBus = g(0); N.nightBus = g(0); N.tensBus = g(0);
  for (const b of [N.dayBus, N.nightBus, N.tensBus]) b.connect(N.duck);

  // dia: pads quentes (serra filtrada) + arpejo com eco
  N.dayPad = bq('lowpass', 950, 0.4); N.dayPad.connect(N.dayBus);
  lfo(0.05, 250, N.dayPad.frequency);
  N.arpBus = g(1);
  const arpLP = bq('lowpass', 3200, 0.5);
  N.arpBus.connect(arpLP); arpLP.connect(N.dayBus);
  const dl = ctx.createDelay(2); dl.delayTime.value = (60 / BPM) * 0.75;
  const dlLP = bq('lowpass', 1800, 0.5), dlFb = g(0.36), dlOut = g(0.4);
  arpLP.connect(dl); dl.connect(dlLP); dlLP.connect(dlFb); dlFb.connect(dl); dlLP.connect(dlOut); dlOut.connect(N.dayBus);

  // noite: pads frios (seno/triângulo agudos com tremolo lento) + sinos
  N.nightPadIn = bq('highpass', 180, 0.5);
  const nightLP = bq('lowpass', 2600, 0.5);
  N.nightTrem = g(0.75);
  N.nightPadIn.connect(nightLP); nightLP.connect(N.nightTrem); N.nightTrem.connect(N.nightBus);
  lfo(0.13, 0.22, N.nightTrem.gain);
  N.bellBus = g(1); N.bellBus.connect(N.nightBus);

  // tensão: drone grave com filtro que respira + pulsos
  N.droneFlt = bq('lowpass', 170, 2);
  lfo(0.07, 70, N.droneFlt.frequency);
  N.droneG = g(0.05);
  N.droneOsc = [];
  for (const det of [-6, 6]) {
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(38); o.detune.value = det;
    o.connect(N.droneFlt); o.start(); N.droneOsc.push(o);
  }
  N.droneFlt.connect(N.droneG); N.droneG.connect(N.tensBus);
  N.pulseBus = g(1); N.pulseBus.connect(N.tensBus);

  // ambiente: vento
  const wn = loopNoise();
  N.windBP = bq('bandpass', 500, 0.6);
  N.windLP = bq('lowpass', 1800, 0.5);
  N.windG = g(0);
  wn.connect(N.windBP); N.windBP.connect(N.windLP); N.windLP.connect(N.windG); N.windG.connect(N.amb);
  N.gust = g(0);                                  // rajadas lentas modulam o volume do vento
  for (const f of [0.083, 0.21]) { const o = ctx.createOscillator(); o.frequency.value = f; o.connect(N.gust); o.start(); }
  N.gust.connect(N.windG.gain);
  // assobio do vento
  const wn2 = loopNoise();
  N.whBP = bq('bandpass', 1100, 12);
  lfo(0.045, 320, N.whBP.frequency);
  N.whG = g(0);
  wn2.connect(N.whBP); N.whBP.connect(N.whG); N.whG.connect(N.amb);
  // areia/poeira (chiado) e ronco da tempestade
  N.hissHP = bq('highpass', 4200, 0.5); N.hissG = g(0);
  wn2.connect(N.hissHP); N.hissHP.connect(N.hissG); N.hissG.connect(N.amb);
  N.rumLP = bq('lowpass', 140, 0.8); N.rumG = g(0);
  wn.connect(N.rumLP); N.rumLP.connect(N.rumG); N.rumG.connect(N.amb);

  // máquinas: zumbido elétrico + giro + batida lenta
  N.machG = g(0);
  const humLP = bq('lowpass', 320, 0.9);
  for (const [type, f, v] of [['sawtooth', 55, 0.5], ['square', 110.4, 0.25], ['sine', 165.2, 0.4]]) {
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = f;
    const og = g(v); o.connect(og); og.connect(humLP); o.start();
  }
  humLP.connect(N.machG);
  const whir = bq('bandpass', 1500, 4), whirG = g(0.35);
  wn.connect(whir); whir.connect(whirG); whirG.connect(N.machG);
  N.chug = g(0);
  { const o = ctx.createOscillator(); o.frequency.value = 1.6; o.connect(N.chug); o.start(); }
  N.chug.connect(N.machG.gain);
  N.machG.connect(N.amb);
}

// ---------------------------------------------------------------- música gerativa
// Conjunto de notas de Lá maior = Ré lídio (o #4, Sol#, dá o brilho). Acordes por classe de altura.
const BPM = 64;
const STEP = 60 / BPM / 2;          // colcheia
const CHORD_STEPS = 32;             // 16 tempos ≈ 15 s por acorde
const CHORDS = [
  { root: 2, pcs: [2, 9, 1, 4, 8] },   // 0 Dmaj9(#11)  — tônica lídia
  { root: 4, pcs: [4, 11, 8, 1, 6] },  // 1 E6/9        — II maior (cor lídia)
  { root: 6, pcs: [6, 1, 9, 4, 8] },   // 2 F#m9
  { root: 11, pcs: [11, 6, 2, 9, 1] }, // 3 Bm9
  { root: 1, pcs: [1, 8, 4, 11, 6] },  // 4 C#m7(11)
];
const NEXT = [[1, 1, 2, 3], [0, 0, 2, 4], [3, 0, 4], [1, 0, 2], [2, 0, 3]];
const mus = { next: 0, step: 0, chord: 0, chordEnd: 0, arpI: 3, arpDir: 1, padEnd: { day: 0, night: 0 } };

function musicTone(dest, o, counted) {
  if (counted) musicNotes++;
  return tone(dest, o, null, counted ? () => { musicNotes = Math.max(0, musicNotes - 1); } : null);
}

function padNote(dest, type, m, t, len, peak, det) {
  const f = mtof(m);
  for (const d of [-det, det]) {
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = d;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak / 2, t + 3.5);
    g.gain.setValueAtTime(peak / 2, t + len);
    g.gain.setTargetAtTime(0, t + len, 1.6);
    o.connect(g); g.connect(dest);
    musicNotes++;
    o.onended = () => { musicNotes = Math.max(0, musicNotes - 1); safeDisconnect(g); safeDisconnect(o); };
    o.start(t); o.stop(t + len + 6);
  }
}

function spawnPad(layer, t, len) {
  const ch = CHORDS[mus.chord];
  mus.padEnd[layer] = t + len;
  if (layer === 'day') {
    padNote(N.dayPad, 'sawtooth', inRange(ch.root, 38), t, len, 0.03, 6);
    for (const pc of ch.pcs.slice(1, 4)) padNote(N.dayPad, 'sawtooth', inRange(pc, 55), t, len, 0.02, 9);
  } else {
    padNote(N.nightPadIn, 'sine', inRange(ch.root, 45), t, len, 0.03, 3);
    for (const pc of ch.pcs.slice(0, 4)) padNote(N.nightPadIn, 'triangle', inRange(pc, 67), t, len, 0.012, 5);
  }
}

function poolOf(ch, lo, hi) {
  const out = [];
  for (let m = lo; m <= hi; m++) if (ch.pcs.includes(m % 12)) out.push(m);
  return out;
}

function arpNote(t, ch) {
  const pool = poolOf(ch, 64, 86);
  mus.arpI += mus.arpDir * (Math.random() < 0.82 ? 1 : 2);
  if (mus.arpI >= pool.length - 1) { mus.arpI = pool.length - 1; mus.arpDir = -1; }
  if (mus.arpI <= 0) { mus.arpI = 0; mus.arpDir = 1; }
  if (Math.random() < 0.08) mus.arpDir *= -1;
  const f = mtof(pool[mus.arpI]);
  const p = rnd(0.016, 0.028);
  musicTone(N.arpBus, { type: 'triangle', f, t, a: 0.008, peak: p, dur: 1.5 }, true);
  musicTone(N.arpBus, { f: f * 2, t, a: 0.006, peak: p * 0.25, dur: 0.7 }, false);
}

function bellNote(t, ch, peak = 0.014) {
  const pool = poolOf(ch, 79, 96);
  const f = mtof(pick(pool));
  let dest = N.bellBus, pan = null;
  if (ctx.createStereoPanner) { pan = ctx.createStereoPanner(); pan.pan.value = rnd(-0.6, 0.6); pan.connect(N.bellBus); dest = pan; }
  // FM inarmônico: soa como vidro/cristal
  const car = musicTone(dest, { f, t, a: 0.004, peak, dur: 4.2 }, true);
  const mod = ctx.createOscillator(); mod.frequency.value = f * 3.5;
  const mg = ctx.createGain();
  mg.gain.setValueAtTime(f * 1.4, t);
  mg.gain.exponentialRampToValueAtTime(f * 0.03, t + 1.4);
  mod.connect(mg); mg.connect(car.frequency);
  mod.start(t); mod.stop(t + 4.3);
  mod.onended = () => { safeDisconnect(mg); safeDisconnect(mod); if (pan) setTimeout(() => safeDisconnect(pan), 200); };
  musicTone(dest, { f: f * 2.756, t, a: 0.002, peak: peak * 0.25, dur: 1.3 }, false);
}

function pulse(t, ch) {
  const f = mtof(inRange(ch.root, 31));        // ~35-55 Hz
  for (const [k, p] of [[0, 1], [0.24, 0.6]]) {
    musicTone(N.pulseBus, { f, t: t + k, a: 0.01, peak: 0.2 * p, dur: 0.38 }, false);
    musicTone(N.pulseBus, { f: f * 2, t: t + k, a: 0.008, peak: 0.09 * p, dur: 0.26 }, false);
    musicTone(N.pulseBus, { type: 'triangle', f: f * 4, t: t + k, a: 0.004, peak: 0.02 * p, dur: 0.12 }, false);
  }
}

function musicStep(t, s) {
  if (s % CHORD_STEPS === 0) {
    mus.chord = s === 0 ? 0 : pick(NEXT[mus.chord]);
    const len = CHORD_STEPS * STEP;
    mus.chordEnd = t + len;
    if (musT.day > 0.04) spawnPad('day', t, len);
    if (musT.night > 0.04) { spawnPad('night', t, len); bellNote(t + 0.3, CHORDS[mus.chord], 0.012); }
    const df = mtof(inRange(CHORDS[mus.chord].root, 38));
    for (const o of N.droneOsc) o.frequency.setTargetAtTime(df, t, 2);
  }
  const ch = CHORDS[mus.chord];
  const room = musicNotes < MAX_MUSIC_NOTES;
  if (room && musT.day > 0.06) {
    const p = s % 8 === 0 ? 0.85 : s % 2 === 0 ? 0.5 : 0.28;
    if (Math.random() < p * (0.35 + 0.65 * musT.day)) arpNote(t, ch);
  }
  if (room && musT.night > 0.06 && Math.random() < 0.075) bellNote(t + Math.random() * STEP * 0.5, ch);
  if (musT.tens > 0.03 && s % 2 === 0) pulse(t, ch);
}

function scheduleMusic(now) {
  if (mus.next < now - 0.5) mus.next = now + 0.1;   // voltou de pausa: não despeja notas atrasadas
  while (mus.next < now + 0.3) { musicStep(mus.next, mus.step); mus.next += STEP; mus.step++; }
  // camada que ficou audível no meio de um acorde ganha seu pad agora
  for (const layer of ['day', 'night']) {
    if (musT[layer] > 0.04 && mus.padEnd[layer] < now + 0.5 && mus.chordEnd - now > 4) spawnPad(layer, now + 0.05, mus.chordEnd - now - 0.05);
  }
}

// ---------------------------------------------------------------- ambiente
function updateMix(info) {
  const storm = info.storm;
  const ativa = storm === 'ativa', aviso = storm === 'aviso';
  const w = clamp(num(info.wind, 0.3));
  const dust = clamp(num(info.dust, 0));
  const danger = clamp(num(info.danger, 0));
  const tauW = ativa || aviso ? 2.5 : 1.2;

  // vento
  const wl = 0.012 + 0.05 * w + (aviso ? 0.025 : 0) + (ativa ? 0.13 : 0);
  setT(N.windG.gain, 'wg', wl, tauW);
  setT(N.gust.gain, 'gust', wl * (ativa ? 0.28 : 0.2), tauW);
  setT(N.windBP.frequency, 'wf', ativa ? 240 + 180 * w : 380 + 650 * w, tauW);
  setT(N.windLP.frequency, 'wlp', ativa ? 900 : 1400 + 1200 * w, tauW);
  setT(N.whG.gain, 'wh', 0.003 + 0.018 * w * w + (ativa ? 0.025 : 0), tauW);
  setT(N.hissG.gain, 'hiss', 0.012 * dust + (ativa ? 0.02 : 0), tauW);
  setT(N.rumG.gain, 'rum', ativa ? 0.12 : aviso ? 0.03 : 0, tauW);

  // máquinas
  const m = Math.max(0, num(info.machines, 0));
  const ml = 0.045 * (1 - Math.exp(-m / 3));
  setT(N.machG.gain, 'mach', ml, 0.8);
  setT(N.chug.gain, 'chug', ml * 0.3, 0.8);

  // música: dia/noite/tensão com transições de ~8 s
  let d = smooth(0.08, 0.45, clamp(num(info.sun, 1)));
  if (info.dark) d = Math.min(d, 0.2);
  const tens = Math.max(smooth(0.58, 0.82, danger), ativa ? 1 : aviso ? 0.55 : 0);
  musT.day = d * (1 - 0.55 * tens);
  musT.night = (1 - d) * (1 - 0.45 * tens);
  musT.tens = tens;
  setT(N.dayBus.gain, 'day', musT.day, FADE_TAU);
  setT(N.nightBus.gain, 'night', musT.night, FADE_TAU);
  setT(N.tensBus.gain, 'tens', musT.tens, FADE_TAU);
}

// respiração no capacete: fora do ar e com alguma barra baixa
function breathing(info, now) {
  const danger = clamp(num(info.danger, 0));
  if (info.inAir !== false || danger < 0.45 || now < breathNext) return;
  const k = clamp((danger - 0.45) / 0.5);
  const period = 4.2 - 2.1 * k;
  const g = 0.015 + 0.045 * k;
  const t = now + 0.05;
  noise(N.amb, { t, dur: period * 0.38, a: period * 0.26, peak: g, f: 700, f2: 1400, q: 1.2 });
  noise(N.amb, { t: t + period * 0.45, dur: period * 0.42, a: 0.08, peak: g * 0.8, f: 1000, f2: 450, q: 1 });
  breathNext = now + period;
}

// ---------------------------------------------------------------- API pública
export const audio = {
  init() {
    if (ctx) { if (!userSuspended && ctx.state !== 'running') ctx.resume().catch(() => {}); return true; }
    try {
      const G = typeof globalThis !== 'undefined' ? globalThis : {};
      const AC = G.AudioContext || G.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC({ latencyHint: 'playback' });
      loadVol();
      noiseBuf = makeNoiseBuffer();
      buildGraph();
      applyVol(0.01);
      const now = ctx.currentTime;
      N.duck.gain.setValueAtTime(0, now);
      N.duck.gain.setTargetAtTime(1, now + 0.5, 2);    // música entra suave
      mus.next = now + 0.2; mus.step = 0;
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
      return true;
    } catch (e) {
      ctx = null;
      return false;
    }
  },

  play(name, opts) {
    if (!ctx) return;
    try {
      const def = SFX[name];
      if (!def) return;
      if (ctx.state === 'suspended' && !userSuspended) ctx.resume().catch(() => {});
      const o = opts || {};
      const now = ctx.currentTime;
      if (def.gap && now - (lastPlay[name] ?? -99) < def.gap) return;
      const g = distGain(o) * clamp(num(o.vol, 1), 0, 2) * (def.gain ?? 1);
      if (g < 0.01) return;
      lastPlay[name] = now;
      const v = newVoice(def.prio, g, def.dur, def.rev);
      if (!v) return;
      def.fn(v, now + 0.01, o);
    } catch { /* nunca derrubar o jogo por causa de som */ }
  },

  update(info) {
    const i = info || {};
    if (typeof i.x === 'number') L.x = i.x;
    if (typeof i.z === 'number') L.z = i.z;
    if (!ctx || userSuspended) return;
    try {
      const now = ctx.currentTime;
      cleanup(now);
      if (now - lastParam > 0.1 || now < lastParam) { lastParam = now; updateMix(i); }
      breathing(i, now);
      scheduleMusic(now);
    } catch { /* silencioso */ }
  },

  setVolume(v) {
    loadVol();
    if (v && typeof v === 'object') {
      for (const k of Object.keys(DEFAULT_VOL)) if (Number.isFinite(v[k])) vol[k] = clamp(v[k]);
    }
    saveVol();
    try { applyVol(); } catch { /* */ }
  },

  getVolume() { return { ...loadVol() }; },

  suspend() {
    userSuspended = true;
    if (ctx) ctx.suspend().catch(() => {});
  },

  resume() {
    userSuspended = false;
    if (ctx) ctx.resume().catch(() => {});
  },

  // depuração (não faz parte do contrato)
  _stats() {
    return { ready: !!ctx, state: ctx ? ctx.state : 'off', sfxVoices: voices.length, musicNotes, mix: { ...musT }, chord: mus.chord };
  },
};

export default audio;
