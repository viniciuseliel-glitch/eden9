// Ícones dos itens desenhados em SVG (sem arquivos e sem depender dos emojis do aparelho).
// iconeItem('placa') → '<svg ...>'; a cor vem de ITEMS[k].cor.
import { ITEMS } from './data.js';

function tom(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  if (f >= 0) { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; } else { r *= 1 + f; g *= 1 + f; b *= 1 + f; }
  return '#' + [r, g, b].map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
}

// desenhos (c = cor, cl = clara, ce = escura, cee = bem escura)
const FORMAS = {
  minerio: (c, cl, ce, cee) => `<path d="M4 15 7 7l6-3 6 4 2 7-5 5H8z" fill="${cee}"/><path d="M7 7l6-3 6 4-4 3-6-1z" fill="#8a8f99"/><path d="M4 15 7 7l2 3 0 7z" fill="#5d626b"/><path d="M9 10l6 1 6 4-5 5H8l1-3z" fill="#71767f"/>
    <circle cx="11" cy="14" r="1.8" fill="${c}"/><circle cx="15.5" cy="16" r="1.3" fill="${cl}"/><circle cx="13" cy="8" r="1.2" fill="${c}"/><circle cx="7.5" cy="12.5" r="1" fill="${cl}"/>`,
  cristal: (c, cl, ce) => `<path d="M12 2l3 7-3 13-3-13z" fill="${c}"/><path d="M12 2l3 7-3 13z" fill="${ce}"/><path d="M6 8l2.5 4L7 21l-3-8z" fill="${cl}"/><path d="M18 9l2 5-3 7-1.5-8z" fill="${ce}"/><path d="M11 6l1-3 .8 3z" fill="#fff" opacity=".8"/>`,
  gelo: (c, cl, ce) => `<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" fill="${c}"/><path d="M12 12l8-4.5v9L12 21z" fill="${ce}"/><path d="M12 12 4 7.5 12 3l8 4.5z" fill="${cl}"/><path d="M7 8l3-1.6" stroke="#fff" stroke-width="1.2" stroke-linecap="round"/>`,
  carvao: (c, cl) => `<path d="M3 17l3-6 5-2 3 3-1 6-6 2z" fill="#2a2a31"/><path d="M11 9l5-3 5 4-1 7-6 1 1-6z" fill="#3d3d47"/><path d="M6 11l5-2 3 3-6 1z" fill="#55556a"/><path d="M16 6l5 4-5 1z" fill="#62627a"/>`,
  folha: (c, cl, ce) => `<path d="M4 20C4 10 10 4 21 3c-1 11-7 17-17 17z" fill="${c}"/><path d="M4 20C8 14 12 10 17 7" stroke="${ce}" stroke-width="1.6" fill="none" stroke-linecap="round"/><path d="M9 14l-1-4M12 11l-.5-4M10 15l4 .5" stroke="${ce}" stroke-width="1.1" stroke-linecap="round"/>`,
  barra: (c, cl, ce, cee) => `<path d="M2 16l4-7h12l4 7z" fill="${c}"/><path d="M6 9h12l-2 3H8z" fill="${cl}"/><path d="M2 16h20v3H2z" fill="${ce}"/><path d="M18 9l4 7h-6l-2-4z" fill="${ce}" opacity=".55"/><path d="M8 10.5h6" stroke="#fff" stroke-width="1" opacity=".7" stroke-linecap="round"/>`,
  wafer: (c, cl, ce) => `<circle cx="12" cy="12" r="9.5" fill="${ce}"/><circle cx="12" cy="12" r="8" fill="${c}"/><path d="M6 9h12M5 12h14M6 15h12M9 5.5v13M12 4v16M15 5.5v13" stroke="${ce}" stroke-width=".9"/><path d="M6 8a7 7 0 0 1 5-3.5" stroke="#fff" stroke-width="1.3" fill="none" opacity=".8" stroke-linecap="round"/>`,
  gota: (c, cl, ce) => `<path d="M12 2C9 7 5 11 5 15a7 7 0 0 0 14 0c0-4-4-8-7-13z" fill="${c}"/><path d="M12 2c3 5 7 9 7 13a7 7 0 0 1-7 7z" fill="${ce}" opacity=".45"/><path d="M8.5 14a4 4 0 0 0 2 4" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round" opacity=".85"/>`,
  placa: (c, cl, ce, cee) => `<path d="M3 8l9-4 9 4-9 4z" fill="${cl}"/><path d="M3 8v3l9 4v-3z" fill="${ce}"/><path d="M21 8v3l-9 4v-3z" fill="${cee}"/><path d="M3 13l9 4 9-4v2.5l-9 4-9-4z" fill="${ce}"/><circle cx="7" cy="8" r=".9" fill="${cee}"/><circle cx="17" cy="8" r=".9" fill="${cee}"/><circle cx="12" cy="5.8" r=".9" fill="${cee}"/><circle cx="12" cy="10.2" r=".9" fill="${cee}"/>`,
  fio: (c, cl, ce, cee) => `<rect x="4" y="4" width="16" height="3" rx="1" fill="#6b6f78"/><rect x="4" y="17" width="16" height="3" rx="1" fill="#6b6f78"/><rect x="6" y="7" width="12" height="10" fill="${ce}"/>
    <path d="M6 8.3h12M6 10.6h12M6 12.9h12M6 15.2h12" stroke="${c}" stroke-width="1.7"/><path d="M6 8.3h12" stroke="${cl}" stroke-width=".7"/><path d="M18 15.2c2 0 2.5 2 1.5 3.5" stroke="${c}" stroke-width="1.5" fill="none" stroke-linecap="round"/>`,
  engrenagem: (c, cl, ce) => {
    let d = '';
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; const x = 12 + Math.cos(a) * 8.2, y = 12 + Math.sin(a) * 8.2; d += `<rect x="${(x - 2).toFixed(2)}" y="${(y - 2).toFixed(2)}" width="4" height="4" rx=".6" fill="${ce}" transform="rotate(${i * 45} ${x.toFixed(2)} ${y.toFixed(2)})"/>`; }
    return d + `<circle cx="12" cy="12" r="7.3" fill="${c}"/><circle cx="12" cy="12" r="5" fill="${ce}"/><circle cx="12" cy="12" r="2.4" fill="#1d2230"/><path d="M7.5 9a5.5 5.5 0 0 1 3-2.6" stroke="${cl}" stroke-width="1.3" fill="none" stroke-linecap="round"/>`;
  },
  circuito: (c, cl, ce, cee) => `<rect x="3" y="3" width="18" height="18" rx="2" fill="${ce}"/><path d="M6 7h4v3h5M6 17h3v-3h6M18 6v5h-2M14 18v-4" stroke="${cl}" stroke-width="1.1" fill="none"/>
    <rect x="9" y="9" width="6" height="6" rx="1" fill="#1d2230"/><rect x="10.3" y="10.3" width="3.4" height="3.4" fill="#5d6577"/><circle cx="6" cy="7" r="1" fill="#ffd34d"/><circle cx="18" cy="6" r="1" fill="#ffd34d"/><circle cx="6" cy="17" r="1" fill="#ffd34d"/><circle cx="14" cy="18" r="1" fill="#ffd34d"/>`,
  motor: (c, cl, ce, cee) => `<rect x="3" y="7" width="13" height="10" rx="2" fill="${c}"/><path d="M5 7v10M8 7v10M11 7v10M14 7v10" stroke="${ce}" stroke-width="1.1"/><rect x="16" y="9" width="3" height="6" fill="#6b6f78"/><rect x="19" y="11" width="3" height="2" fill="#c9ced8"/><rect x="5" y="17" width="9" height="2.5" fill="#4a4f5a"/><path d="M4.5 8.5h10" stroke="${cl}" stroke-width="1" stroke-linecap="round"/>`,
  racao: (c, cl, ce) => `<path d="M5 6h14l-1 15H6z" fill="${c}"/><path d="M5 6h14l-1 3H6z" fill="${ce}"/><path d="M5 6l2-3h10l2 3z" fill="${cl}"/><rect x="8.5" y="11" width="7" height="6" rx="1" fill="#fff" opacity=".85"/><path d="M10 14h4M12 12v4" stroke="${ce}" stroke-width="1.4"/>`,
  batata: (c, cl, ce) => `<path d="M5 13c-1-5 3-9 8-9s7 4 6 8-4 8-8 8-5-3-6-7z" fill="${c}"/><path d="M19 12c-1 4-4 8-8 8-2 0-4-1-5-3 5 1 10-1 13-5z" fill="${ce}"/><circle cx="10" cy="9" r=".9" fill="${ce}"/><circle cx="14.5" cy="12" r=".9" fill="${ce}"/><circle cx="9" cy="14.5" r=".9" fill="${ce}"/><path d="M8 7a5 5 0 0 1 3-1.5" stroke="${cl}" stroke-width="1.3" fill="none" stroke-linecap="round"/>`,
  fruta: (c, cl, ce) => `<path d="M12 6c-5 0-8 3.5-8 8s3.5 8 8 8 8-3.5 8-8-3-8-8-8z" fill="${c}" opacity=".85"/><path d="M12 6c4 0 8 3 8 8s-3.5 8-8 8c3-2 5-5 5-8s-2-6-5-8z" fill="${ce}" opacity=".6"/><path d="M12 6c0-2 1-3.5 3-4" stroke="#4f8a3a" stroke-width="1.6" fill="none" stroke-linecap="round"/><path d="M7 11a5 5 0 0 1 3-3" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round"/><circle cx="12" cy="15" r="2" fill="#fff" opacity=".35"/>`,
  semente: (c, cl, ce) => `<path d="M12 3c4 3 6 7 6 10a6 6 0 0 1-12 0c0-3 2-7 6-10z" fill="${c}"/><path d="M12 3c4 3 6 7 6 10a6 6 0 0 1-6 6z" fill="${ce}" opacity=".5"/><path d="M12 9v9" stroke="${ce}" stroke-width="1.2"/><path d="M12 13c2-1 3-3 3-5" stroke="#7fe36a" stroke-width="1.5" fill="none" stroke-linecap="round"/>`,
  kit: (c, cl, ce) => `<rect x="3" y="7" width="18" height="13" rx="2.5" fill="#f2f4f8"/><rect x="3" y="7" width="18" height="3" rx="1.5" fill="${c}"/><path d="M9 7V5h6v2" stroke="#9aa0a8" stroke-width="1.6" fill="none"/><path d="M12 11.5v6M9 14.5h6" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>`,
  ovo: (c, cl, ce) => `<ellipse cx="12" cy="13.5" rx="7" ry="8.5" fill="${c}" opacity=".35"/><ellipse cx="12" cy="13.5" rx="5.6" ry="7.2" fill="${cl}"/><path d="M8 11l2 1.5 2-2 2 2 2-1.5" stroke="${ce}" stroke-width="1.1" fill="none"/><circle cx="10" cy="9" r="1.2" fill="#fff"/>`,
  caixa: (c, cl, ce) => `<path d="M3 8l9-4 9 4v9l-9 4-9-4z" fill="${c}"/><path d="M12 12l9-4v9l-9 4z" fill="${ce}"/><path d="M3 8l9-4 9 4-9 4z" fill="${cl}"/>`,
};

const FORMA_DE = {
  ferro_min: 'minerio', cobre_min: 'minerio', quartzo: 'cristal', cristal: 'cristal', gelo: 'gelo', carbono: 'carvao', biomassa: 'folha',
  ferro: 'barra', cobre: 'barra', aco: 'barra', silicio: 'wafer', agua: 'gota',
  placa: 'placa', fio: 'fio', engrenagem: 'engrenagem', circuito: 'circuito', motor: 'motor', medkit: 'kit',
  racao: 'racao', batata: 'batata', frutavidro: 'fruta', sem_batata: 'semente', sem_alga: 'semente', sem_fruta: 'semente', ovo_lumi: 'ovo',
};

const cache = new Map();
export function iconeItem(k, cls = '') {
  const ch = k + '|' + cls;
  if (cache.has(ch)) return cache.get(ch);
  const it = ITEMS[k];
  const c = it?.cor || '#8a8f99';
  const f = FORMAS[FORMA_DE[k] || (it?.cat === 'semente' ? 'semente' : it?.cat === 'comida' ? 'racao' : 'caixa')];
  const svg = `<svg class="iit ${cls}" viewBox="0 0 24 24" aria-hidden="true">${f(c, tom(c, 0.45), tom(c, -0.35), tom(c, -0.6))}</svg>`;
  cache.set(ch, svg);
  return svg;
}
