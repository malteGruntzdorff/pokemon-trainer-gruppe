// Bildvergleich ohne KI-Dienst: gemeinsamer Code für Browser (public/match.js)
// und Vorberechnung (scripts/build-features.mjs). Arbeitet auf RGBA-Pixeldaten.

export const CARD_W = 100;
export const CARD_H = 140;
// Bildausschnitt (Artwork) relativ zur Karte – mit etwas Innenrand gegen ungenaues Zuschneiden
const ART = { x0: 0.13, x1: 0.87, y0: 0.14, y1: 0.46 };
const GRID_W = 16;
const GRID_H = 10;

// Gelb über Farbton/Sättigung statt fester Helligkeit – robust gegen Licht und Farbstich
function isYellow(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max < 90 || b !== min) return false;
  const sat = (max - min) / max;
  if (sat < 0.38) return false;
  // Farbton (0–360°) für den Fall Blau = Minimum
  const hue = r >= g ? 60 * ((g - b) / (max - min)) : 60 * (2 - (r - b) / (max - min));
  return hue >= 36 && hue <= 66;
}

// Sucht den gelben Kartenrand und liefert das Rechteck der Karte (in Pixeln) – oder null
export function findCard(px, w, h) {
  const cols = new Uint32Array(w);
  const rows = new Uint32Array(h);
  let total = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (isYellow(px[i], px[i + 1], px[i + 2])) { cols[x]++; rows[y]++; total++; }
    }
  }
  if (total < w * h * 0.03) return null;
  // Ränder: erste/letzte Zeile bzw. Spalte mit nennenswertem Gelbanteil
  const edge = (arr, len, min) => {
    let a = 0, b = len - 1;
    while (a < len && arr[a] < min) a++;
    while (b > a && arr[b] < min) b--;
    return [a, b];
  };
  const [x0, x1] = edge(cols, w, h * 0.08);
  const [y0, y1] = edge(rows, h, w * 0.08);
  const cw = x1 - x0, ch = y1 - y0;
  if (cw < w * 0.2 || ch < h * 0.2) return null;
  const ratio = cw / ch;
  if (ratio < 0.55 || ratio > 0.9) return null; // passt nicht zum Kartenformat (≈ 0,72)
  return { x: x0, y: y0, w: cw + 1, h: ch + 1 };
}

// Mittelwert eines Rechtecks (bilinear genug für grobe Raster)
function cellMean(px, w, x0, y0, x1, y1) {
  let r = 0, g = 0, b = 0, n = 0;
  const xs = Math.max(0, Math.floor(x0)), xe = Math.max(xs + 1, Math.floor(x1));
  const ys = Math.max(0, Math.floor(y0)), ye = Math.max(ys + 1, Math.floor(y1));
  for (let y = ys; y < ye; y++) {
    for (let x = xs; x < xe; x++) {
      const i = (y * w + x) * 4;
      r += px[i]; g += px[i + 1]; b += px[i + 2]; n++;
    }
  }
  return [r / n, g / n, b / n];
}

// Fingerabdruck des Artworks: normiertes Farbraster + Helligkeitsverlauf (dHash)
export function features(px, w, h, rect) {
  const R = rect || { x: 0, y: 0, w, h };
  const ax = R.x + R.w * ART.x0, ay = R.y + R.h * ART.y0;
  const aw = R.w * (ART.x1 - ART.x0), ah = R.h * (ART.y1 - ART.y0);

  const color = new Float32Array(GRID_W * GRID_H * 3);
  for (let gy = 0; gy < GRID_H; gy++) {
    for (let gx = 0; gx < GRID_W; gx++) {
      const m = cellMean(px, w, ax + (gx * aw) / GRID_W, ay + (gy * ah) / GRID_H, ax + ((gx + 1) * aw) / GRID_W, ay + ((gy + 1) * ah) / GRID_H);
      color.set(m, (gy * GRID_W + gx) * 3);
    }
  }
  // Pro Farbkanal normieren -> unempfindlich gegen Helligkeit und Weißabgleich
  for (let c = 0; c < 3; c++) {
    let s = 0, s2 = 0;
    const n = GRID_W * GRID_H;
    for (let k = c; k < color.length; k += 3) { s += color[k]; s2 += color[k] * color[k]; }
    const mean = s / n, sd = Math.sqrt(Math.max(1e-6, s2 / n - mean * mean));
    for (let k = c; k < color.length; k += 3) color[k] = (color[k] - mean) / sd;
  }

  // dHash 9x8 auf Graustufen
  const hash = new Uint8Array(8);
  for (let gy = 0; gy < 8; gy++) {
    const row = [];
    for (let gx = 0; gx < 9; gx++) {
      const [r, g, b] = cellMean(px, w, ax + (gx * aw) / 9, ay + (gy * ah) / 8, ax + ((gx + 1) * aw) / 9, ay + ((gy + 1) * ah) / 8);
      row.push(0.299 * r + 0.587 * g + 0.114 * b);
    }
    let byte = 0;
    for (let gx = 0; gx < 8; gx++) byte = (byte << 1) | (row[gx] > row[gx + 1] ? 1 : 0);
    hash[gy] = byte;
  }
  return { color, hash };
}

// Kompakt speichern: Farbraster als Int8 (x32), Hash als Hex
export function pack(f) {
  const q = Int8Array.from(f.color, (v) => Math.max(-127, Math.min(127, Math.round(v * 32))));
  let bin = '';
  for (const b of new Uint8Array(q.buffer)) bin += String.fromCharCode(b);
  return { c: btoa(bin), h: [...f.hash].map((b) => b.toString(16).padStart(2, '0')).join('') };
}

export function unpack(p) {
  const bin = atob(p.c);
  const q = new Int8Array(bin.length);
  for (let i = 0; i < bin.length; i++) q[i] = (bin.charCodeAt(i) << 24) >> 24;
  const hash = new Uint8Array(8);
  for (let i = 0; i < 8; i++) hash[i] = parseInt(p.h.slice(i * 2, i * 2 + 2), 16);
  return { color: Float32Array.from(q, (v) => v / 32), hash };
}

const POP = Array.from({ length: 256 }, (_, i) => i.toString(2).replace(/0/g, '').length);

// Abstand: kleiner = ähnlicher
export function distance(a, b) {
  let d = 0;
  for (let i = 0; i < a.color.length; i++) { const t = a.color[i] - b.color[i]; d += t * t; }
  const colorDist = Math.sqrt(d / a.color.length); // ~0 (gleich) bis ~2
  let ham = 0;
  for (let i = 0; i < 8; i++) ham += POP[a.hash[i] ^ b.hash[i]];
  return colorDist + 0.8 * (ham / 64);
}
