// Draws every profile card twice (light and dark) into profile/cards/ and writes README.md.
// Everything is made of squares. Cards loop with CSS keyframes only (no JS), so they work as <img>.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';
import subsetFont from 'subset-font';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const CARDS = path.join(HERE, 'cards');
const require = createRequire(import.meta.url);
const config = JSON.parse(fs.readFileSync(path.join(HERE, 'config.json'), 'utf8'));

const FULL = 1280;
const HALF = 630;
const T = 12; // seconds per loop: build, hold, clear
const CHAR = 0.6; // JetBrains Mono advance width, in em

// ---------- data ----------

function loadData() {
  const file = path.join(HERE, 'data', 'github.json');
  if (fs.existsSync(file)) return { ...JSON.parse(fs.readFileSync(file, 'utf8')), sample: false };
  return sampleData();
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function isoDay(d) {
  return d.toISOString().slice(0, 10);
}

// Clearly labelled placeholder data, used only when fetch.mjs has not saved real data.
function sampleData() {
  const r = rng(20260101);
  const now = new Date();
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const days = [];
  for (let i = 364; i >= 0; i--) {
    const d = new Date(end);
    d.setUTCDate(end.getUTCDate() - i);
    const active = r() < 0.5 || (i > 120 && i < 140);
    const count = active ? 1 + Math.floor(r() * r() * 12) : 0;
    days.push({ date: isoDay(d), count });
  }
  const max = Math.max(...days.map((d) => d.count));
  for (const d of days) d.level = d.count === 0 ? 0 : Math.min(4, 1 + Math.floor((d.count / max) * 4));
  return {
    sample: true,
    totals: { commits: 520, prs: 34, issues: 12, stars: 40, repos: 16 },
    calendar: { total: days.reduce((s, d) => s + d.count, 0), days },
    languages: [
      { name: 'Python', bytes: 40 },
      { name: 'JavaScript', bytes: 25 },
      { name: 'C++', bytes: 18 },
      { name: 'C#', bytes: 10 },
      { name: 'Java', bytes: 7 },
    ],
    activity: [
      { type: 'commit', repo: 'example-repo', message: 'Sample commit message', date: isoDay(end) },
      { type: 'pr', repo: 'example-repo', message: 'Sample pull request', date: isoDay(end), state: 'MERGED' },
      { type: 'commit', repo: 'another-repo', message: 'Sample commit message', date: isoDay(end) },
      { type: 'commit', repo: 'another-repo', message: 'Sample commit message', date: isoDay(end) },
      { type: 'pr', repo: 'third-repo', message: 'Sample pull request', date: isoDay(end), state: 'OPEN' },
      { type: 'commit', repo: 'third-repo', message: 'Sample commit message', date: isoDay(end) },
    ],
  };
}

// ---------- small helpers ----------

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const textWidth = (s, size) => s.length * CHAR * size;
const fmt = (n) => n.toLocaleString('en-US');
const r2 = (n) => Math.round(n * 100) / 100;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDate = (iso, year = true) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}${year ? `, ${y}` : ''}`;
};
const fmtRange = (a, b) => {
  if (!a) return 'no streak yet';
  if (a === b) return fmtDate(a);
  const sameYear = a.slice(0, 4) === b.slice(0, 4);
  return `${fmtDate(a, !sameYear)} – ${fmtDate(b)}`;
};
const shortHash = (text) => crypto.createHash('sha1').update(text).digest('hex').slice(0, 7);
function truncate(s, max) {
  return s.length <= max ? s : s.slice(0, max - 1).trimEnd() + '…';
}
function wrap(text, maxChars, maxLines) {
  const words = text.split(/\s+/);
  const lines = [''];
  for (const w of words) {
    const cur = lines[lines.length - 1];
    if (!cur) lines[lines.length - 1] = w;
    else if ((cur + ' ' + w).length <= maxChars) lines[lines.length - 1] = cur + ' ' + w;
    else lines.push(w);
  }
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = truncate(kept[maxLines - 1] + ' ' + lines[maxLines], maxChars);
    return kept;
  }
  return lines;
}
function luminance(hex) {
  const c = hex.replace('#', '').match(/../g).map((x) => {
    const v = parseInt(x, 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

// ---------- logos ----------

const ICONS = {};
for (const value of Object.values(simpleIcons)) if (value && value.slug) ICONS[value.slug] = value;

// Simple line icons (24x24, stroked) for tools simple-icons does not carry.
const LINE = {
  brackets: 'M7 5 2 12l5 7M17 5l5 7-5 7M10.5 8.5 9.5 15.5M14.5 8.5l-1 7M8.5 10.5h7M8 13.5h7',
  cup: 'M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 11h2a2 2 0 0 1 0 4h-2M8.5 3c-1 1.5 1 2 0 3.5M12.5 3c-1 1.5 1 2 0 3.5M4 21.5h14',
  database: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  chip: 'M7 7h10v10H7zM10 10h4v4h-4zM9.5 3v4M14.5 3v4M9.5 17v4M14.5 17v4M3 9.5h4M3 14.5h4M17 9.5h4M17 14.5h4',
  chart: 'M4 3v17h17M7.5 15.5l4-5 3 3 5.5-7',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 4.5l-3 15',
  window: 'M3 4.5h18v15H3zM3 8.5h18M5.5 6.5h1M8 6.5h1M7 12l3 2.5L7 17M12 17h4',
  terminal: 'M3 4h18v16H3zM7 9l3.5 3L7 15M12.5 15.5H17',
  linkedin: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 10.5V17M8 7.2v.3M12 17v-6.5M12 13.5a2.8 2.8 0 0 1 5.6 0V17',
  mail: 'M3 5.5h18v13H3zM3.5 6.5l8.5 6.5 8.5-6.5',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9M12 3C9.5 5.6 8.2 8.6 8.2 12s1.3 6.4 3.8 9',
  cap: 'M2 9l10-5 10 5-10 5zM6 11v5c0 1.5 2.7 3 6 3s6-1.5 6-3v-5M22 9v6',
  repo: 'M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3M9 7h6',
  pin: 'M12 21s-6.5-6.2-6.5-11A6.5 6.5 0 0 1 18.5 10c0 4.8-6.5 11-6.5 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
};

// Returns SVG for a 24x24 logo drawn at (x, y) with the given size.
function logo(item, x, y, size, theme) {
  const s = r2(size / 24);
  const icon = item.icon && ICONS[item.icon];
  if (icon) {
    let color = `#${icon.hex}`;
    if (contrast(color, theme.card) < 2.4) color = theme.text;
    return `<g transform="translate(${r2(x)} ${r2(y)}) scale(${s})"><path d="${icon.path}" fill="${color}"/></g>`;
  }
  const d = LINE[item.line] || LINE.code;
  return `<g transform="translate(${r2(x)} ${r2(y)}) scale(${s})"><path d="${d}" fill="none" stroke="${theme.accent}" stroke-width="${r2(1.8)}" stroke-linecap="round" stroke-linejoin="round"/></g>`;
}

// ---------- 5x7 pixel font for the header name ----------

const GLYPHS = {
  A: '01110 10001 10001 11111 10001 10001 10001', B: '11110 10001 10001 11110 10001 10001 11110',
  C: '01110 10001 10000 10000 10000 10001 01110', D: '11110 10001 10001 10001 10001 10001 11110',
  E: '11111 10000 10000 11110 10000 10000 11111', F: '11111 10000 10000 11110 10000 10000 10000',
  G: '01110 10001 10000 10111 10001 10001 01111', H: '10001 10001 10001 11111 10001 10001 10001',
  I: '01110 00100 00100 00100 00100 00100 01110', J: '00111 00010 00010 00010 00010 10010 01100',
  K: '10001 10010 10100 11000 10100 10010 10001', L: '10000 10000 10000 10000 10000 10000 11111',
  M: '10001 11011 10101 10101 10001 10001 10001', N: '10001 10001 11001 10101 10011 10001 10001',
  O: '01110 10001 10001 10001 10001 10001 01110', P: '11110 10001 10001 11110 10000 10000 10000',
  Q: '01110 10001 10001 10001 10101 10010 01101', R: '11110 10001 10001 11110 10100 10010 10001',
  S: '01111 10000 10000 01110 00001 00001 11110', T: '11111 00100 00100 00100 00100 00100 00100',
  U: '10001 10001 10001 10001 10001 10001 01110', V: '10001 10001 10001 10001 10001 01010 00100',
  W: '10001 10001 10001 10101 10101 10101 01010', X: '10001 10001 01010 00100 01010 10001 10001',
  Y: '10001 10001 01010 00100 00100 00100 00100', Z: '11111 00001 00010 00100 01000 10000 11111',
  0: '01110 10001 10011 10101 11001 10001 01110', 1: '00100 01100 00100 00100 00100 00100 01110',
  2: '01110 10001 00001 00010 00100 01000 11111', 3: '11110 00001 00001 01110 00001 00001 11110',
  4: '00010 00110 01010 10010 11111 00010 00010', 5: '11111 10000 11110 00001 00001 10001 01110',
  6: '00110 01000 10000 11110 10001 10001 01110', 7: '11111 00001 00010 00100 01000 01000 01000',
  8: '01110 10001 10001 01110 10001 10001 01110', 9: '01110 10001 10001 01111 00001 00010 01100',
  ' ': '00000 00000 00000 00000 00000 00000 00000', '-': '00000 00000 00000 11111 00000 00000 00000',
};

// ---------- fonts ----------

const FONT_DIR = path.dirname(require.resolve('@fontsource/jetbrains-mono/package.json'));
const FONTS = {
  400: fs.readFileSync(path.join(FONT_DIR, 'files/jetbrains-mono-latin-400-normal.woff2')),
  700: fs.readFileSync(path.join(FONT_DIR, 'files/jetbrains-mono-latin-700-normal.woff2')),
};

// ---------- card builder ----------

const KEYFRAMES = `
@keyframes pop{0%{opacity:0;transform:scale(.25)}5%{opacity:1;transform:scale(1.15)}8%,88%{opacity:1;transform:scale(1)}93%,100%{opacity:0;transform:scale(.25)}}
@keyframes fade{0%{opacity:0}6%,88%{opacity:1}93%,100%{opacity:0}}
@keyframes rise{0%{opacity:0;transform:translateY(12px)}6%,88%{opacity:1;transform:translateY(0)}93%,100%{opacity:0;transform:translateY(-6px)}}
@keyframes drop{0%{opacity:0;transform:translateY(-70px)}5%{opacity:1;transform:translateY(3px)}7%,88%{opacity:1;transform:translateY(0)}93%,100%{opacity:0;transform:translateY(0)}}
@keyframes flip{0%{opacity:0;transform:scaleX(0)}6%{opacity:1;transform:scaleX(1)}88%{opacity:1;transform:scaleX(1)}92%{opacity:1;transform:scaleX(0)}93%,100%{opacity:0;transform:scaleX(0)}}
@keyframes draw{0%{stroke-dashoffset:1}16%,88%{stroke-dashoffset:0}94%,100%{stroke-dashoffset:1}}
@keyframes twk{0%,40%{opacity:0}43%{opacity:1}48%,100%{opacity:0}}
@keyframes scan{0%,30%{transform:translateY(0)}52%,100%{transform:translateY(var(--scan))}}
@keyframes blink{0%,55%{opacity:1}56%,100%{opacity:0}}
@keyframes chase{0%,100%{opacity:.25}12%{opacity:1}30%{opacity:.25}}
@keyframes bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}}
@keyframes pulse{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(1.3);opacity:.6}}`;

class Card {
  constructor(file, w, h, theme, title) {
    Object.assign(this, { file, w, h, theme, title });
    this.parts = [];
    this.chars = new Set();
    this.delays = new Set();
    this.extraCss = '';
  }
  add(s) {
    this.parts.push(s);
    return this;
  }
  // Animation class string for a given effect and delay in seconds.
  anim(effect, delay = 0) {
    const k = Math.max(0, Math.round(delay * 50));
    this.delays.add(k);
    return `a ${effect} d${k}`;
  }
  text(x, y, str, o = {}) {
    for (const ch of String(str)) this.chars.add(ch);
    const attrs = [
      `x="${r2(x)}"`,
      `y="${r2(y)}"`,
      `font-size="${o.size || 18}"`,
      o.weight ? `font-weight="${o.weight}"` : '',
      `fill="${o.fill || this.theme.text}"`,
      o.anchor ? `text-anchor="${o.anchor}"` : '',
      o.spacing ? `letter-spacing="${o.spacing}"` : '',
      o.cls ? `class="${o.cls}"` : '',
    ]
      .filter(Boolean)
      .join(' ');
    return `<text ${attrs}>${o.raw || esc(str)}</text>`;
  }
  // Heading with a small square marker, like a label in the contribution graph.
  // Free-running motion (blink, chase, bob, pulse) with a start offset.
  loop(effect, delay = 0) {
    return `class="${effect}" style="animation-delay:${r2(delay)}s"`;
  }
  heading(x, y, label, delay = 0) {
    const t = this.theme;
    return `<g class="${this.anim('fade', delay)}"><rect x="${x}" y="${y - 14}" width="14" height="14" rx="3" fill="${t.accent}"/>${this.text(x + 26, y, label, { size: 18, weight: 700, fill: t.text, spacing: 2 })}</g>`;
  }
  sampleBadge() {
    const t = this.theme;
    const label = 'Sample data';
    const w = textWidth(label, 15) + 24;
    const x = this.w - w - 24;
    return `<g><rect x="${r2(x)}" y="22" width="${r2(w)}" height="28" rx="6" fill="none" stroke="${t.secondary}" stroke-dasharray="4 3"/>${this.text(x + 12, 41, label, { size: 15, fill: t.secondary })}</g>`;
  }
  async toSVG() {
    const t = this.theme;
    const text = [...this.chars].join('') || ' ';
    const faces = [];
    for (const weight of [400, 700]) {
      const sub = await subsetFont(FONTS[weight], text, { targetFormat: 'woff2' });
      faces.push(
        `@font-face{font-family:'JBM';font-weight:${weight};src:url(data:font/woff2;base64,${sub.toString('base64')}) format('woff2')}`,
      );
    }
    const delayCss = [...this.delays]
      .sort((a, b) => a - b)
      .map((k) => `.d${k}{animation-delay:${r2(k / 50)}s}`)
      .join('');
    const css = `${faces.join('')}
text{font-family:'JBM',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.a{animation-duration:${T}s;animation-iteration-count:infinite;animation-fill-mode:both;animation-timing-function:cubic-bezier(.2,.7,.2,1);transform-box:fill-box;transform-origin:center}
.pop{animation-name:pop}.fade{animation-name:fade}.rise{animation-name:rise}.flip{animation-name:flip}
.drop{animation-name:drop;transform-origin:center bottom}.twk{animation-name:twk;opacity:0}.scan{animation-name:scan;animation-timing-function:ease-in-out}
.blink{animation:blink 1.1s steps(1) infinite}.chase{animation:chase 1.5s ease-in-out infinite}.bob{animation:bob 2.8s ease-in-out infinite;transform-box:fill-box}.pulse{animation:pulse 1.6s ease-in-out infinite;transform-box:fill-box;transform-origin:center}.draw{animation-name:draw;stroke-dasharray:1;animation-timing-function:linear}
${KEYFRAMES}${this.extraCss}
${delayCss}
@media (prefers-reduced-motion:reduce){.a,.blink,.chase,.bob,.pulse{animation:none!important}}`;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${this.w}" height="${this.h}" viewBox="0 0 ${this.w} ${this.h}" role="img" aria-label="${esc(this.title)}">
<title>${esc(this.title)}</title>
<style>${css}</style>
<rect x="0.5" y="0.5" width="${this.w - 1}" height="${this.h - 1}" rx="14" fill="${t.card}" stroke="${t.border}"/>
${this.parts.join('\n')}
</svg>
`;
  }
}

// ---------- cards ----------

async function photoGrid() {
  const { crop, mask, file } = config.photo;
  const N = 40;
  const { data } = await sharp(path.join(HERE, file))
    .extract({ left: crop.left, top: crop.top, width: crop.size, height: crop.size })
    .resize(N, N, { fit: 'fill', kernel: 'lanczos3' })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  // With no mask in the config, every square is part of the picture.
  const inside = (i, j) => {
    if (!mask) return true;
    const u = (i + 0.5) / N;
    const v = (j + 0.5) / N;
    const h = mask.head;
    if (((u - h.cx) / h.rx) ** 2 + ((v - h.cy) / h.ry) ** 2 <= 1) return true;
    const n = mask.neck;
    if (u >= n.x && u <= n.x + n.w && v >= n.y && v <= n.y + n.h) return true;
    const s = mask.shoulders;
    const half = 0.5 - s.inset;
    const curve = s.top + 0.22 * ((u - 0.5) / half) ** 2;
    return u >= s.inset && u <= 1 - s.inset && v >= curve;
  };
  const cells = [];
  const values = [];
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const on = inside(i, j);
      const v = data[j * N + i];
      cells.push({ i, j, on, v });
      if (on) values.push(v);
    }
  // Spread the photo's brightness (ignoring the 2% extremes) evenly over the 7 shades.
  values.sort((a, b) => a - b);
  const lo = values[Math.floor(values.length * 0.02)];
  const hi = values[Math.floor(values.length * 0.98)];
  for (const c of cells) {
    if (!c.on) continue;
    const t = Math.max(0, Math.min(1, (c.v - lo) / Math.max(1, hi - lo)));
    c.t = t;
  }
  return cells;
}

async function headerCard(theme, mode, cells) {
  const c = new Card(`header-${mode}.svg`, FULL, 420, theme, `${config.fullName}: ${config.role}. ${config.location}.${config.status ? ` ${config.status}.` : ''}`);
  // Photo: 40x40 squares.
  const px = 44, py = 38, cell = 8.6, sq = 7.2;
  const g = [];
  for (const p of cells) {
    // Light mode darkens the mid-tones so features stand out against a light card.
    const fill = p.on ? theme.photo[Math.round(p.t ** (mode === 'light' ? 1.7 : 1.1) * 6)] : theme.squares[0];
    const delay = ((p.i + p.j) / 78) * 1.5 + (p.on ? 0.15 : 0);
    g.push(`<rect class="${c.anim('pop', delay)}" x="${r2(px + p.i * cell)}" y="${r2(py + p.j * cell)}" width="${sq}" height="${sq}" rx="1.6" fill="${fill}"/>`);
  }
  c.add(`<g>${g.join('')}</g>`);
  // A band of light scans down the finished photo.
  const ph = 40 * cell;
  c.add(`<defs><clipPath id="ph"><rect x="${px}" y="${py}" width="${ph}" height="${ph}"/></clipPath><linearGradient id="sc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity="${mode === 'dark' ? 0.28 : 0.45}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>`);
  c.add(`<g clip-path="url(#ph)"><rect class="${c.anim('scan', 0.4)}" style="--scan:${r2(ph + 120)}px" x="${px}" y="${py - 110}" width="${ph}" height="90" fill="url(#sc)"/></g>`);

  // Name on a contribution-graph grid.
  const name = config.name.toUpperCase().slice(0, 8);
  const nameCols = name.length * 6 - 1;
  const cols = Math.max(49, nameCols + 8);
  const rows = 11;
  const cs = Math.min(16, 784 / cols);
  const gx = 440, gy = 52, s = r2(cs * 0.8);
  const ox = Math.floor((cols - nameCols) / 2), oy = 2;
  const lit = new Set();
  [...name].forEach((ch, k) => {
    const rowsBits = (GLYPHS[ch] || GLYPHS[' ']).split(' ');
    rowsBits.forEach((bits, ry) => [...bits].forEach((b, rx) => b === '1' && lit.add(`${ox + k * 6 + rx},${oy + ry}`)));
  });
  const r = rng(7);
  const bg = [], on = [], clip = [];
  for (let x = 0; x < cols; x++)
    for (let y = 0; y < rows; y++) {
      const roll = r();
      const level = roll < 0.62 ? 0 : 1;
      const rx = r2(gx + x * cs), ry = r2(gy + y * cs);
      const isLit = lit.has(`${x},${y}`);
      // Background squares sit low so the name reads clearly once it lights up.
      const fill = theme.squares[level];
      bg.push(`<rect class="${c.anim('pop', x * 0.025 + y * 0.01)}" x="${rx}" y="${ry}" width="${s}" height="${s}" rx="3" fill="${fill}"/>`);
      if (isLit) {
        on.push(`<rect class="${c.anim('pop', 1.3 + (x - ox) * 0.045 + y * 0.008)}" x="${rx}" y="${ry}" width="${s}" height="${s}" rx="3" fill="${theme.squares[4]}"/>`);
        clip.push(`<rect x="${rx}" y="${ry}" width="${s}" height="${s}" rx="3"/>`);
      }
    }
  c.add(`<g>${bg.join('')}</g><g>${on.join('')}</g>`);
  // A few background squares twinkle while the card holds.
  const tw = [];
  for (let k = 0; k < 26; k++) {
    const x = Math.floor(r() * cols), y = Math.floor(r() * rows);
    if (lit.has(`${x},${y}`)) continue;
    tw.push(`<rect class="${c.anim('twk', r() * 4.8)}" x="${r2(gx + x * cs)}" y="${r2(gy + y * cs)}" width="${s}" height="${s}" rx="3" fill="${theme.squares[3]}"/>`);
  }
  c.add(tw.join(''));
  // A soft light sweeps across the lit name.
  const gridW = cols * cs;
  c.add(`<defs><clipPath id="nm">${clip.join('')}</clipPath><linearGradient id="sw" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity="${mode === 'dark' ? 0.55 : 0.7}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>`);
  c.add(`<g clip-path="url(#nm)"><rect class="a sweep" x="${r2(gx - 180)}" y="${gy}" width="160" height="${r2(rows * cs)}" fill="url(#sw)"/></g>`);
  c.extraCss += `.sweep{animation-name:sweep;animation-timing-function:ease-in-out}@keyframes sweep{0%,27%{transform:translateX(0)}45%,100%{transform:translateX(${r2(gridW + 200)}px)}}`;

  // Role, education, location, handle.
  const tx = gx;
  const ed = config.education;
  c.add(`<g class="${c.anim('rise', 2.2)}">${c.text(tx, 282, truncate(config.role, 62), { size: 21, weight: 700 })}</g>`);
  if (ed) c.add(`<g class="${c.anim('rise', 2.35)}">${logo({ line: 'cap' }, tx - 2, 298, 22, theme)}${c.text(tx + 30, 316, `${ed.degree.replace('Computer Science and Engineering', 'CSE')} · ${ed.short} · ${ed.start}–${ed.end || 'present'}`, { size: 18 })}</g>`);
  // "Open to" badge, bottom right, with a pulsing dot.
  if (config.status) {
    const w = textWidth(config.status, 17) + 52;
    const bx = 1240 - w;
    c.add(`<g class="${c.anim('pop', 2.9)}"><rect x="${r2(bx)}" y="358" width="${r2(w)}" height="34" rx="8" fill="${theme.squares[1]}" stroke="${theme.accent}" stroke-width="1.5"/><rect ${c.loop('pulse')} x="${r2(bx + 16)}" y="370" width="10" height="10" rx="2.5" fill="${theme.accent}"/>${c.text(bx + 36, 381, config.status, { size: 17, weight: 700, fill: theme.text })}</g>`);
  }
  c.add(`<g class="${c.anim('rise', 2.5)}">${logo({ line: 'pin' }, tx - 2, 331, 22, theme)}${c.text(tx + 30, 349, config.location, { size: 18, fill: theme.secondary })}</g>`);
  c.add(`<g class="${c.anim('rise', 2.65)}">${logo({ icon: 'github' }, tx - 1, 365, 20, theme)}${c.text(tx + 30, 382, `github.com/${config.username}`, { size: 18, fill: theme.accent })}<rect ${c.loop('blink')} x="${r2(tx + 30 + textWidth(`github.com/${config.username}`, 18) + 4)}" y="368" width="10" height="18" fill="${theme.accent}"/></g>`);
  return c;
}

function aboutCard(theme, mode) {
  const items = config.about;
  const rowH = 54, top = 112;
  const h = top + rowH * (items.length - 1) + 64;
  const c = new Card(`about-${mode}.svg`, FULL, h, theme, `About: ${items.map((i) => `${i.message} (${i.date})`).join('; ')}`);
  c.add(c.heading(40, 52, 'ABOUT'));
  c.add(`<g class="${c.anim('fade', 0.1)}">${c.text(150, 52, '$ git log --graph --oneline', { size: 18, fill: theme.secondary })}<rect ${c.loop('blink', 0.3)} x="${150 + textWidth('$ git log --graph --oneline', 18) + 6}" y="37" width="10" height="18" fill="${theme.accent}"/></g>`);
  const lx = 58;
  const lastY = top + rowH * (items.length - 1);
  c.add(`<path class="${c.anim('draw', 0.2)}" pathLength="1" d="M${lx} ${top - 6} V${lastY}" stroke="${theme.squares[2]}" stroke-width="3" fill="none"/>`);
  items.forEach((it, i) => {
    const y = top + i * rowH;
    const d = 0.35 + i * Math.min(0.4, 2.6 / items.length);
    const hash = shortHash(it.message + it.date);
    c.add(`<rect class="${c.anim('pop', d)}" x="${lx - 9}" y="${y - 15}" width="18" height="18" rx="4" fill="${i === 0 ? theme.squares[4] : theme.squares[3]}" stroke="${theme.card}" stroke-width="3"/>`);
    let x = 90;
    const parts = [c.text(x, y, hash, { size: 19, fill: theme.accent })];
    x += textWidth(hash + ' ', 19);
    if (i === 0) {
      const head = '(HEAD -> main)';
      parts.push(c.text(x, y, head, { size: 19, weight: 700, fill: theme.squares[4] }));
      x += textWidth(head + ' ', 19);
    }
    const dateW = textWidth(it.date, 18);
    const room = Math.floor((1240 - dateW - 30 - x) / (CHAR * 19));
    parts.push(c.text(x, y, truncate(it.message, room), { size: 19 }));
    parts.push(c.text(1240, y, it.date, { size: 18, fill: theme.secondary, anchor: 'end' }));
    c.add(`<g class="${c.anim('rise', d + 0.1)}">${parts.join('')}</g>`);
  });
  return c;
}

function stackCard(theme, mode) {
  const items = config.stack;
  const per = 8, tw = 136, th = 120, gap = 14;
  const rows = Math.ceil(items.length / per);
  const top = 82;
  const h = top + rows * (th + gap) - gap + 36;
  const c = new Card(`stack-${mode}.svg`, FULL, h, theme, `Stack: ${items.map((i) => i.name).join(', ')}`);
  c.add(c.heading(40, 52, 'STACK'));
  const left = (FULL - (per * tw + (per - 1) * gap)) / 2;
  const step = Math.min(0.08, 2.4 / items.length);
  items.forEach((it, k) => {
    const col = k % per, row = Math.floor(k / per);
    const x = left + col * (tw + gap), y = top + row * (th + gap);
    const size = it.name.length > 12 ? 14 : 16;
    c.add(
      `<g class="${c.anim('flip', 0.2 + k * step)}"><rect x="${r2(x)}" y="${y}" width="${tw}" height="${th}" rx="10" fill="${theme.squares[0]}" stroke="${theme.border}"/><g ${c.loop('bob', col * 0.18 + row * 0.35)}>${logo(it, x + tw / 2 - 22, y + 20, 44, theme)}</g>${c.text(x + tw / 2, y + 98, it.name, { size, anchor: 'middle' })}</g>`,
    );
  });
  return c;
}

function statsCard(theme, mode, data) {
  const t = data.totals;
  const items = [
    ['COMMITS', t.commits],
    ['PRS', t.prs],
    ['ISSUES', t.issues],
    ['STARS', t.stars],
    ['REPOS', t.repos],
  ];
  const c = new Card(`stats-${mode}.svg`, HALF, 380, theme, `${data.sample ? 'Sample data. ' : ''}Stats: ${items.map(([l, v]) => `${fmt(v)} ${l.toLowerCase()}`).join(', ')}`);
  c.add(c.heading(32, 52, 'STATS'));
  if (data.sample) c.add(c.sampleBadge());
  const maxV = Math.max(...items.map((i) => i[1]), 1);
  const maxBlocks = 10, bs = 14, bg = 3, base = 318;
  const colW = (HALF - 64) / items.length;
  items.forEach(([label, v], k) => {
    const blocks = Math.max(1, Math.round(1 + (maxBlocks - 1) * (Math.log10(v + 1) / Math.log10(maxV + 1))));
    const cx = 32 + colW * k + colW / 2;
    const x0 = cx - (4 * bs + 3 * bg) / 2;
    const g = [];
    for (let b = 0; b < blocks; b++) {
      const y = base - (b + 1) * (bs + bg);
      const level = Math.min(4, 2 + Math.floor((b / maxBlocks) * 3));
      const row = [];
      for (let q = 0; q < 4; q++) row.push(`<rect x="${r2(x0 + q * (bs + bg))}" y="${y}" width="${bs}" height="${bs}" rx="3" fill="${theme.squares[level]}"/>`);
      g.push(`<g class="${c.anim('drop', 0.25 + k * 0.18 + b * 0.07)}">${row.join('')}</g>`);
    }
    const topY = base - blocks * (bs + bg) - 14;
    const ty = base - blocks * (bs + bg);
    g.push(`<rect class="${c.anim('twk', 0.6 + k * 0.7)}" x="${r2(x0 - 2)}" y="${ty - 2}" width="${4 * bs + 3 * bg + 4}" height="${bs + 4}" rx="4" fill="none" stroke="${theme.text}" stroke-width="2"/>`);
    c.add(g.join(''));
    c.add(`<g class="${c.anim('rise', 0.4 + k * 0.18 + blocks * 0.07)}">${c.text(cx, topY, fmt(v), { size: 24, weight: 700, anchor: 'middle' })}</g>`);
    c.add(`<g class="${c.anim('fade', 0.2 + k * 0.18)}">${c.text(cx, base + 32, label, { size: 16, fill: theme.secondary, anchor: 'middle', spacing: 1 })}</g>`);
  });
  return c;
}

function languageCard(theme, mode, data) {
  const langs = data.languages.filter((l) => l.bytes > 0);
  const total = langs.reduce((s, l) => s + l.bytes, 0) || 1;
  let shown = langs.slice(0, 4).map((l) => ({ name: l.name, bytes: l.bytes }));
  const rest = langs.slice(4).reduce((s, l) => s + l.bytes, 0);
  if (rest > 0) shown.push({ name: 'Other', bytes: rest });
  // Largest remainder so the 100 squares add up exactly.
  const raw = shown.map((l) => (l.bytes / total) * 100);
  const sq = raw.map(Math.floor);
  let left = 100 - sq.reduce((a, b) => a + b, 0);
  raw.map((v, i) => [v - Math.floor(v), i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => left-- > 0 && sq[i]++);
  const colors = [theme.squares[4], theme.squares[3], theme.squares[2], theme.squares[1], theme.secondary];
  shown = shown.map((l, i) => ({ ...l, squares: sq[i], color: l.name === 'Other' ? theme.secondary : colors[i] }));

  const c = new Card(`languages-${mode}.svg`, HALF, 380, theme, `${data.sample ? 'Sample data. ' : ''}Languages: ${shown.map((l) => `${l.name} ${l.squares}%`).join(', ')}`);
  c.add(c.heading(32, 52, 'LANGUAGES'));
  if (data.sample) c.add(c.sampleBadge());
  const gx = 32, gy = 88, cell = 24, s = 20;
  const fills = shown.flatMap((l) => Array(l.squares).fill(l.color));
  const g = [];
  for (let k = 0; k < 100; k++) {
    const x = gx + (k % 10) * cell, y = gy + Math.floor(k / 10) * cell;
    g.push(`<rect class="${c.anim('pop', 0.2 + k * 0.022)}" x="${x}" y="${y}" width="${s}" height="${s}" rx="4" fill="${fills[k] || theme.squares[0]}"/>`);
  }
  c.add(g.join(''));
  shown.forEach((l, i) => {
    const y = 112 + i * 44;
    const d = 0.4 + i * 0.25;
    c.add(`<g class="${c.anim('rise', d)}"><rect x="300" y="${y - 15}" width="18" height="18" rx="4" fill="${l.color}"/>${c.text(330, y, truncate(l.name, 15), { size: 18 })}${c.text(598, y, `${l.squares}%`, { size: 18, weight: 700, anchor: 'end' })}</g>`);
  });
  return c;
}

function streaks(days) {
  let longest = { len: 0 }, run = null;
  for (const d of days) {
    if (d.count > 0) {
      run = run ? { ...run, end: d.date, len: run.len + 1 } : { start: d.date, end: d.date, len: 1 };
      if (run.len > longest.len) longest = run;
    } else run = null;
  }
  let i = days.length - 1;
  if (i >= 0 && days[i].count === 0) i--; // today may not have contributions yet
  let current = { len: 0 };
  for (; i >= 0 && days[i].count > 0; i--) current = { start: days[i].date, end: current.end || days[i].date, len: current.len + 1 };
  return { longest, current };
}

function streakCard(theme, mode, data) {
  const days = data.calendar.days;
  const { longest, current } = streaks(days);
  const c = new Card(
    `streak-${mode}.svg`, FULL, 330, theme,
    `${data.sample ? 'Sample data. ' : ''}${fmt(data.calendar.total)} contributions in the last year. Current streak ${current.len} days, longest streak ${longest.len} days (${fmtRange(longest.start, longest.end)}).`,
  );
  c.add(c.heading(40, 52, 'CONTRIBUTIONS'));
  if (data.sample) c.add(c.sampleBadge());
  const gx = 40, gy = 112, cell = 15, s = 12;
  const firstDow = new Date(days[0].date + 'T00:00:00Z').getUTCDay();
  const pos = (k) => ({ col: Math.floor((k + firstDow) / 7), row: (k + firstDow) % 7 });
  const g = [];
  const labels = [];
  let lastMonth = -1;
  days.forEach((d, k) => {
    const { col, row } = pos(k);
    const x = gx + col * cell, y = gy + row * cell;
    g.push(`<rect class="${c.anim('pop', col * 0.03 + row * 0.01)}" x="${x}" y="${y}" width="${s}" height="${s}" rx="2.5" fill="${theme.squares[d.level]}"/>`);
    const m = Number(d.date.slice(5, 7));
    if (m !== lastMonth) {
      lastMonth = m;
      labels.push({ col: k === 0 ? 0 : col + (row === 0 ? 0 : 1), m });
    }
  });
  // Drop a month label when the next one starts too close to fit it.
  labels.forEach((l, i) => {
    const next = labels[i + 1];
    if ((next && next.col - l.col < 3) || l.col > 51) return;
    g.push(`<g class="${c.anim('fade', l.col * 0.03)}">${c.text(gx + l.col * cell, gy - 12, MONTHS[l.m - 1], { size: 15, fill: theme.secondary })}</g>`);
  });
  c.add(g.join(''));
  const tr = rng(3);
  const tws = [];
  for (let n = 0; n < 30; n++) {
    const k = Math.floor(tr() * days.length);
    const { col, row } = pos(k);
    tws.push(`<rect class="${c.anim('twk', tr() * 5)}" x="${gx + col * cell}" y="${gy + row * cell}" width="${s}" height="${s}" rx="2.5" fill="${theme.squares[3]}"/>`);
  }
  c.add(tws.join(''));
  // Longest streak lights up one day at a time.
  if (longest.len > 0) {
    const startK = days.findIndex((d) => d.date === longest.start);
    const step = Math.min(0.12, 2.6 / longest.len);
    const hl = [];
    for (let k = startK; k < startK + longest.len; k++) {
      const { col, row } = pos(k);
      hl.push(`<rect class="${c.anim('pop', 2.2 + (k - startK) * step)}" x="${gx + col * cell - 1.5}" y="${gy + row * cell - 1.5}" width="${s + 3}" height="${s + 3}" rx="3.5" fill="${theme.squares[4]}" stroke="${theme.text}" stroke-width="1.5"/>`);
    }
    c.add(hl.join(''));
  }
  // Legend.
  const ly = gy + 7 * cell + 30;
  const legend = [c.text(gx, ly, 'Less', { size: 15, fill: theme.secondary })];
  for (let l = 0; l < 5; l++) legend.push(`<rect x="${gx + 50 + l * 16}" y="${ly - 12}" width="12" height="12" rx="2.5" fill="${theme.squares[l]}"/>`);
  legend.push(c.text(gx + 136, ly, 'More', { size: 15, fill: theme.secondary }));
  legend.push(`<rect x="${gx + 210}" y="${ly - 13.5}" width="15" height="15" rx="3.5" fill="${theme.squares[4]}" stroke="${theme.text}" stroke-width="1.5"/>`);
  legend.push(c.text(gx + 234, ly, 'longest streak', { size: 15, fill: theme.secondary }));
  c.add(`<g class="${c.anim('fade', 1.6)}">${legend.join('')}</g>`);

  // Numbers.
  const sx = 900;
  const blocks = [
    ['TOTAL CONTRIBUTIONS', fmt(data.calendar.total), `${fmtDate(days[0].date)} – ${fmtDate(days[days.length - 1].date)}`],
    ['CURRENT STREAK', `${current.len} ${current.len === 1 ? 'day' : 'days'}`, fmtRange(current.start, current.end)],
    ['LONGEST STREAK', `${longest.len} ${longest.len === 1 ? 'day' : 'days'}`, fmtRange(longest.start, longest.end)],
  ];
  c.add(`<rect x="${sx - 28}" y="84" width="3" height="214" rx="1.5" fill="${theme.border}"/>`);
  blocks.forEach(([label, value, sub], i) => {
    const y = 104 + i * 76;
    c.add(`<g class="${c.anim('rise', 0.6 + i * 0.3)}">${c.text(sx, y, label, { size: 15, fill: theme.secondary, spacing: 1 })}${c.text(sx, y + 32, value, { size: 30, weight: 700, fill: i === 2 ? theme.accent : theme.text })}${c.text(sx + textWidth(value, 30) + 16, y + 30, sub, { size: 15, fill: theme.secondary })}</g>`);
  });
  return c;
}

function activityCard(theme, mode, data) {
  const items = (data.activity || []).slice(0, 6);
  if (!items.length) return null;
  const rowH = 46, top = 104;
  const h = top + rowH * (items.length - 1) + 50;
  const c = new Card(
    `activity-${mode}.svg`, FULL, h, theme,
    `${data.sample ? 'Sample data. ' : ''}Recent activity: ${items.map((a) => `${a.type === 'pr' ? 'pull request' : 'commit'} in ${a.repo}: ${a.message} (${fmtDate(a.date.slice(0, 10))})`).join('; ')}`,
  );
  c.add(c.heading(40, 52, 'RECENT ACTIVITY'));
  c.add(`<g class="${c.anim('fade', 0.1)}">${c.text(300, 52, '$ git log --all --author=me', { size: 18, fill: theme.secondary })}<rect ${c.loop('blink', 0.5)} x="${300 + textWidth('$ git log --all --author=me', 18) + 6}" y="37" width="10" height="18" fill="${theme.accent}"/></g>`);
  if (data.sample) c.add(c.sampleBadge());
  const STATE = { MERGED: 'merged', OPEN: 'open', CLOSED: 'closed' };
  const repoCol = Math.max(...items.map((a) => truncate(a.repo, 24).length));
  items.forEach((a, i) => {
    const y = top + i * rowH;
    const d = 0.3 + i * 0.3;
    const isPr = a.type === 'pr';
    const kind = isPr ? `PR ${STATE[a.state] || ''}`.trim() : 'commit';
    const kw = textWidth('PR merged', 14) + 20;
    // Row background slides in, the type badge pops, the text rises.
    c.add(`<rect class="${c.anim('fade', d)}" x="32" y="${y - 28}" width="${FULL - 64}" height="40" rx="8" fill="${i % 2 ? 'none' : theme.squares[0]}"/>`);
    c.add(`<g class="${c.anim('pop', d + 0.05)}"><rect x="48" y="${y - 20}" width="${r2(kw)}" height="24" rx="5" fill="${isPr ? theme.accent : theme.squares[1]}"/>${c.text(48 + kw / 2, y - 3, kind, { size: 14, weight: 700, anchor: 'middle', fill: isPr ? theme.card : theme.text })}</g>`);
    const rx = 48 + kw + 18;
    const repo = truncate(a.repo, 24);
    const dateStr = fmtDate(a.date.slice(0, 10));
    const msgX = rx + (repoCol + 2) * CHAR * 17;
    const room = Math.floor((1230 - textWidth(dateStr, 16) - 24 - msgX) / (CHAR * 17));
    c.add(`<g class="${c.anim('rise', d + 0.12)}">${c.text(rx, y, repo, { size: 17, weight: 700, fill: theme.accent })}${c.text(msgX, y, truncate(a.message, room), { size: 17 })}${c.text(1230, y, dateStr, { size: 16, fill: theme.secondary, anchor: 'end' })}</g>`);
  });
  return c;
}

function projectsHeadingCard(theme, mode) {
  const c = new Card(`projects-${mode}.svg`, FULL, 110, theme, `Projects: ${config.projects.map((p) => p.name).join(', ')}`);
  c.add(c.heading(40, 64, 'PROJECTS'));
  c.add(`<g class="${c.anim('fade', 0.2)}">${c.text(190, 64, `$ ls ~/${config.username}/repos --pinned`, { size: 18, fill: theme.secondary })}</g>`);
  const r = rng(11);
  const sq = [];
  for (let k = 0; k < 18; k++) {
    const level = 1 + Math.floor(r() * 4);
    sq.push(`<rect class="${c.anim('pop', 0.3 + k * 0.05)}" x="${960 + k * 15}" y="45" width="12" height="12" rx="2.5" fill="${theme.squares[level]}"/>`);
    if (k % 3 === 0) sq.push(`<rect class="${c.anim('pop', 0.35 + k * 0.05)}" x="${960 + k * 15}" y="60" width="12" height="12" rx="2.5" fill="${theme.squares[Math.max(1, level - 1)]}"/>`);
  }
  c.add(sq.join(''));
  return c;
}

const LANG_COLORS = {
  Python: '#3572A5', JavaScript: '#F1E05A', TypeScript: '#3178C6', 'C#': '#178600', 'C++': '#F34B7D', C: '#555555',
  Java: '#B07219', PHP: '#4F5D95', HTML: '#E34C26', CSS: '#663399', 'Jupyter Notebook': '#DA5B0B', Go: '#00ADD8', Rust: '#DEA584',
};

function projectCard(theme, mode, p, idx) {
  const H = 366;
  const c = new Card(
    `project-${idx + 1}-${mode}.svg`, HALF, H, theme,
    `${p.name} (${p.context}): ${p.description} ${(p.highlights || []).join('. ')}. ${p.metric ? p.metric + '. ' : ''}Language: ${p.language}. Tags: ${p.tags.join(', ')}.`,
  );
  // Title row.
  c.add(`<g class="${c.anim('pop', 0.1)}">${logo({ line: 'repo' }, 30, 30, 26, theme)}</g>`);
  c.add(`<g class="${c.anim('rise', 0.2)}">${c.text(68, 52, truncate(p.name, 22), { size: 26, weight: 700, fill: theme.accent })}</g>`);
  // Activity squares that chase each other while the card holds.
  const act = [];
  for (let k = 0; k < 8; k++) act.push(`<rect ${c.loop('chase', k * 0.12)} x="${HALF - 32 - (8 - k) * 15}" y="36" width="11" height="11" rx="2.5" fill="${theme.squares[k < 4 ? 3 : 4]}"/>`);
  c.add(`<g class="${c.anim('fade', 0.5)}">${act.join('')}</g>`);
  if (p.context) c.add(`<g class="${c.anim('fade', 0.3)}">${c.text(32, 84, truncate(p.context, 52), { size: 16, fill: theme.secondary })}</g>`);
  // Description.
  wrap(p.description, 50, 2).forEach((line, i) => {
    c.add(`<g class="${c.anim('rise', 0.4 + i * 0.1)}">${c.text(32, 122 + i * 27, line, { size: 18 })}</g>`);
  });
  // Highlights, each with a square bullet.
  (p.highlights || []).slice(0, 3).forEach((h, i) => {
    const y = 196 + i * 28;
    c.add(`<g class="${c.anim('rise', 0.75 + i * 0.15)}"><rect x="34" y="${y - 11}" width="10" height="10" rx="2" fill="${theme.squares[3]}"/>${c.text(56, y, truncate(h, 53), { size: 17, fill: theme.secondary })}</g>`);
  });
  // Result chip.
  if (p.metric) {
    const w = textWidth(p.metric, 15) + 40;
    c.add(`<g class="${c.anim('pop', 1.3)}"><rect x="32" y="${H - 92}" width="${r2(w)}" height="28" rx="6" fill="none" stroke="${theme.accent}" stroke-width="1.5"/><rect ${c.loop('pulse')} x="44" y="${H - 82}" width="8" height="8" rx="2" fill="${theme.accent}"/>${c.text(62, H - 73, p.metric, { size: 15, weight: 700, fill: theme.accent })}</g>`);
  }
  // Language and tags.
  const by = H - 26;
  const lc = LANG_COLORS[p.language] || theme.accent;
  c.add(`<g class="${c.anim('pop', 1.0)}"><rect x="32" y="${by - 14}" width="16" height="16" rx="4" fill="${lc}"/>${c.text(58, by, p.language, { size: 17 })}</g>`);
  let x = HALF - 32;
  [...p.tags].reverse().forEach((tag, i) => {
    const w = textWidth(tag, 15) + 20;
    x -= w;
    c.add(`<g class="${c.anim('pop', 1.4 + (p.tags.length - 1 - i) * 0.12)}"><rect x="${r2(x)}" y="${by - 20}" width="${r2(w)}" height="28" rx="6" fill="${theme.squares[1]}"/>${c.text(x + w / 2, by - 1, tag, { size: 15, anchor: 'middle', fill: theme.text })}</g>`);
    x -= 8;
  });
  return c;
}

function educationCard(theme, mode) {
  const ed = config.education;
  const c = new Card(`education-${mode}.svg`, FULL, 330, theme, `Education: ${ed.degree}, ${ed.university}, ${ed.start} to ${ed.end ? `${ed.end} (expected)` : 'present'}. Course projects: ${ed.courses.map((k) => `${k.project} (${k.course})`).join(', ')}.`);
  c.add(c.heading(40, 52, 'EDUCATION'));
  c.add(`<g class="${c.anim('fade', 0.1)}">${c.text(208, 52, '$ cat education.md', { size: 18, fill: theme.secondary })}</g>`);
  c.add(`<g class="${c.anim('pop', 0.2)}"><rect x="40" y="80" width="56" height="56" rx="12" fill="${theme.squares[1]}"/>${logo({ line: 'cap' }, 52, 92, 32, theme)}</g>`);
  c.add(`<g class="${c.anim('rise', 0.3)}">${c.text(116, 106, ed.university, { size: 24, weight: 700 })}</g>`);
  c.add(`<g class="${c.anim('rise', 0.45)}">${c.text(116, 136, ed.degree, { size: 19, fill: theme.accent })}</g>`);
  c.add(`<g class="${c.anim('rise', 0.6)}">${c.text(116, 164, ed.department, { size: 16, fill: theme.secondary })}</g>`);
  c.add(`<g class="${c.anim('rise', 0.75)}">${c.text(116, 190, `${ed.start} – ${ed.end ? `${ed.end} (expected)` : 'present'} · ${ed.location}`, { size: 16, fill: theme.secondary })}</g>`);

  // Course projects on the right.
  const rx = 850;
  c.add(`<rect x="${rx - 30}" y="80" width="3" height="128" rx="1.5" fill="${theme.border}"/>`);
  c.add(`<g class="${c.anim('fade', 0.5)}">${c.text(rx, 92, 'COURSE PROJECTS', { size: 15, fill: theme.secondary, spacing: 1 })}</g>`);
  ed.courses.slice(0, 4).forEach((k, i) => {
    const y = 124 + i * 28;
    c.add(`<g class="${c.anim('rise', 0.7 + i * 0.15)}"><rect x="${rx}" y="${y - 11}" width="10" height="10" rx="2" fill="${theme.squares[3]}"/>${c.text(rx + 20, y, truncate(k.course, 25), { size: 16 })}${c.text(1240, y, k.project, { size: 16, weight: 700, fill: theme.accent, anchor: 'end' })}</g>`);
  });

  // One square per month since the start year, lighting up to this month.
  const now = new Date();
  const months = (now.getUTCFullYear() - ed.start) * 12 + now.getUTCMonth() + 1;
  const total = Math.max(months, 12, ed.end ? (ed.end - ed.start + 1) * 12 : 0);
  const gap = 5, sq = Math.min(20, (1200 - (total - 1) * gap) / total);
  const ty = 246;
  const parts = [];
  for (let m = 0; m < total; m++) {
    const x = 40 + m * (sq + gap);
    const isNow = m === months - 1;
    const level = isNow ? 4 : 1 + Math.min(2, Math.floor((m / months) * 3));
    parts.push(`<rect x="${r2(x)}" y="${ty}" width="${r2(sq)}" height="${r2(sq)}" rx="4" fill="${theme.squares[0]}"/>`);
    const fill = `<rect x="${r2(x)}" y="${ty}" width="${r2(sq)}" height="${r2(sq)}" rx="4" fill="${theme.squares[level]}"/>`;
    if (m < months) parts.push(`<g class="${c.anim('pop', 1.0 + m * Math.min(0.04, 2 / months))}">${isNow ? `<g ${c.loop('pulse')}>${fill}</g>` : fill}</g>`);
    if (m % 12 === 0) parts.push(`<g class="${c.anim('fade', 1.0 + m * 0.03)}">${c.text(x, ty + sq + 26, String(ed.start + m / 12), { size: 15, fill: theme.secondary })}</g>`);
  }
  const nowX = 40 + (months - 1) * (sq + gap) + sq / 2;
  parts.push(`<g class="${c.anim('rise', 3.0)}">${c.text(Math.min(nowX, 1220), ty - 12, 'now', { size: 15, weight: 700, fill: theme.accent, anchor: 'middle' })}</g>`);
  if (ed.end) {
    const ex = 40 + (total - 1) * (sq + gap) + sq;
    parts.push(`<g class="${c.anim('fade', 3.2)}">${c.text(ex, ty + sq + 26, 'graduation', { size: 15, weight: 700, fill: theme.secondary, anchor: 'end' })}</g>`);
  }
  c.add(parts.join(''));
  return c;
}

function linkCard(theme, mode, l) {
  const c = new Card(`link-${l.label.toLowerCase()}-${mode}.svg`, 400, 88, theme, `${l.label}: ${l.handle}`);
  c.add(`<rect class="${c.anim('pop', 0.1)}" x="18" y="18" width="52" height="52" rx="10" fill="${theme.squares[0]}" stroke="${theme.border}"/>`);
  c.add(`<g class="${c.anim('pop', 0.25)}">${logo(l, 30, 30, 28, theme)}</g>`);
  c.add(`<g class="${c.anim('rise', 0.35)}">${c.text(86, 42, l.label, { size: 20, weight: 700 })}${c.text(86, 66, truncate(l.handle, 30), { size: 16, fill: theme.secondary })}</g>`);
  return c;
}

function footerCard(theme, mode) {
  const c = new Card(`footer-${mode}.svg`, FULL, 220, theme, 'git push origin main: Everything up-to-date');
  const prompt = c.text(40, 62, '$', { size: 20, weight: 700, fill: theme.accent });
  c.add(`<g class="${c.anim('fade', 0.1)}">${prompt}${c.text(64, 62, 'git push origin main', { size: 20, weight: 700 })}</g>`);
  const n = 44, s = 20, gap = 5, bx = 40, by = 92;
  const bar = [];
  for (let k = 0; k < n; k++) {
    const level = 1 + Math.min(3, Math.floor((k / n) * 4));
    bar.push(`<rect x="${bx + k * (s + gap)}" y="${by}" width="${s}" height="${s}" rx="4" fill="${theme.squares[0]}"/>`);
    bar.push(`<rect class="${c.anim('pop', 0.6 + k * 0.045)}" x="${bx + k * (s + gap)}" y="${by}" width="${s}" height="${s}" rx="4" fill="${theme.squares[level]}"/>`);
  }
  c.add(bar.join(''));
  c.add(`<g class="${c.anim('fade', 2.7)}">${c.text(bx + n * (s + gap) + 12, by + 16, 'done.', { size: 18, fill: theme.secondary })}</g>`);
  c.add(`<g class="${c.anim('rise', 2.9)}">${c.text(40, 170, 'Everything up-to-date', { size: 22, weight: 700, fill: theme.accent })}<rect ${c.loop('blink', 0.2)} x="${40 + textWidth('Everything up-to-date', 22) + 8}" y="153" width="12" height="22" fill="${theme.accent}"/></g>`);
  c.add(`<g class="${c.anim('fade', 3.2)}">${c.text(1240, 170, `${config.fullName} · ${config.location}`, { size: 16, fill: theme.secondary, anchor: 'end' })}</g>`);
  return c;
}

// ---------- README ----------

function pic(name, width, alt, href) {
  const img = `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img src="profile/cards/${name}-light.svg" width="${width}" alt="${esc(alt)}"></picture>`;
  return href ? `<a href="${esc(href)}">${img}</a>` : img;
}

const pairs = (list) => list.reduce((out, x, i) => (i % 2 ? out[out.length - 1].push(x) : out.push([x]), out), []);

// ---------- main ----------

async function main() {
  const data = loadData();
  fs.rmSync(CARDS, { recursive: true, force: true });
  fs.mkdirSync(CARDS, { recursive: true });
  const cells = await photoGrid();
  const alts = {};

  for (const mode of ['light', 'dark']) {
    const base = config.colors[mode];
    const theme = { ...base, accent: base.squares[mode === 'light' ? 3 : 4] };
    const cards = [
      await headerCard(theme, mode, cells),
      ...(config.education ? [educationCard(theme, mode)] : []),
      aboutCard(theme, mode),
      stackCard(theme, mode),
      statsCard(theme, mode, data),
      languageCard(theme, mode, data),
      streakCard(theme, mode, data),
      activityCard(theme, mode, data),
      projectsHeadingCard(theme, mode),
      ...config.projects.map((p, i) => projectCard(theme, mode, p, i)),
      ...config.links.map((l) => linkCard(theme, mode, l)),
      footerCard(theme, mode),
    ];
    for (const card of cards.filter(Boolean)) {
      fs.writeFileSync(path.join(CARDS, card.file), await card.toSVG());
      alts[card.file.replace(`-${mode}.svg`, '')] = card.title;
    }
  }

  const P = (n) => alts[n];
  const md = `<!-- Generated by profile/render.mjs from profile/config.json. Edit the config, not this file. -->
<p align="center">
  ${pic('header', '100%', P('header'))}
</p>

${config.education ? `<p align="center">
  ${pic('education', '100%', P('education'))}
</p>

` : ''}<p align="center">
  ${pic('about', '100%', P('about'))}
</p>

<p align="center">
  ${pic('stack', '100%', P('stack'))}
</p>

<p align="center">
  ${pic('stats', '49%', P('stats'))}
  ${pic('languages', '49%', P('languages'))}
</p>

<p align="center">
  ${pic('streak', '100%', P('streak'))}
</p>

${P('activity') ? `<p align="center">
  ${pic('activity', '100%', P('activity'))}
</p>
` : ''}
<p align="center">
  ${pic('projects', '100%', P('projects'))}
</p>

${pairs(config.projects).map((pair, r) => `<p align="center">
  ${pair.map((p, i) => pic(`project-${r * 2 + i + 1}`, '49%', P(`project-${r * 2 + i + 1}`), p.url)).join('\n  ')}
</p>`).join('\n')}

${config.links.reduce((rows, l, i) => (i % 3 ? rows[rows.length - 1].push(l) : rows.push([l]), rows), []).map((row) => `<p align="center">
  ${row.map((l) => pic(`link-${l.label.toLowerCase()}`, '32%', P(`link-${l.label.toLowerCase()}`), l.url)).join('\n  ')}
</p>`).join('\n')}

<p align="center">
  ${pic('footer', '100%', P('footer'))}
</p>
`;
  fs.writeFileSync(path.join(ROOT, 'README.md'), md);
  console.log(`render: wrote ${fs.readdirSync(CARDS).length} cards${data.sample ? ' (sample data)' : ''} and README.md`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
