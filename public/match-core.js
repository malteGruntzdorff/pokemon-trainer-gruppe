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
  let total = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (isYellow(px[i], px[i + 1], px[i + 2])) {
        cols[x]++; rows[y]++; total++;
        sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y;
      }
    }
  }
  if (total < w * h * 0.008) return null;
  // Ränder: erste/letzte Zeile bzw. Spalte mit nennenswertem Gelbanteil
  const edge = (arr, len, min) => {
    let a = 0, b = len - 1;
    while (a < len && arr[a] < min) a++;
    while (b > a && arr[b] < min) b--;
    return [a, b];
  };
  // Schwelle relativ zur stärksten Spalte/Zeile -> funktioniert auch, wenn die Karte klein im Bild ist
  const [x0, x1] = edge(cols, w, Math.max(4, Math.max(...cols) * 0.3));
  const [y0, y1] = edge(rows, h, Math.max(4, Math.max(...rows) * 0.3));
  const cw = x1 - x0, ch = y1 - y0;
  if (cw < w * 0.15 || ch < h * 0.15) return null;
  const ratio = cw / ch;
  if (ratio < 0.5 || ratio > 1.0) return null; // passt nicht zum Kartenformat (≈ 0,72, schräg etwas breiter)
  // Drehwinkel aus den Momenten des gelben Rahmens (Hauptachse = lange Kartenseite)
  const mx = sx / total, my = sy / total;
  const mu20 = sxx / total - mx * mx, mu02 = syy / total - my * my, mu11 = sxy / total - mx * my;
  let angle = 0.5 * Math.atan2(2 * mu11, mu20 - mu02) - Math.PI / 2; // Hochformat: Hauptachse ~ senkrecht
  while (angle > Math.PI / 2) angle -= Math.PI;
  while (angle < -Math.PI / 2) angle += Math.PI;
  if (Math.abs(angle) > (15 * Math.PI) / 180) angle = 0; // unplausibel -> ignorieren
  // Ungedrehte Kartengröße aus der Bounding-Box zurückrechnen
  const c = Math.cos(angle), s = Math.abs(Math.sin(angle)), den = c * c - s * s;
  const bw = cw + 1, bh = ch + 1;
  const realW = (bw * c - bh * s) / den, realH = (bh * c - bw * s) / den;
  return {
    x: x0, y: y0, w: bw, h: bh,
    cx: x0 + bw / 2, cy: y0 + bh / 2, angle,
    cardW: realW > 10 ? realW : bw, cardH: realH > 10 ? realH : bh,
  };
}

// Pixel an Kartenkoordinate (u, v in 0..1) – berücksichtigt Lage und Drehung der Karte
function sampler(px, w, h, R) {
  const cx = R.cx ?? R.x + R.w / 2, cy = R.cy ?? R.y + R.h / 2;
  const cw = R.cardW ?? R.w, ch = R.cardH ?? R.h;
  const cos = Math.cos(R.angle || 0), sin = Math.sin(R.angle || 0);
  return (u, v) => {
    const dx = (u - 0.5) * cw, dy = (v - 0.5) * ch;
    const x = Math.min(w - 1, Math.max(0, Math.round(cx + dx * cos - dy * sin)));
    const y = Math.min(h - 1, Math.max(0, Math.round(cy + dx * sin + dy * cos)));
    const i = (y * w + x) * 4;
    return [px[i], px[i + 1], px[i + 2]];
  };
}

// Mittelwert einer Zelle über k×k Stichproben
function cellMean(at, u0, v0, u1, v1, k = 4) {
  let r = 0, g = 0, b = 0;
  for (let j = 0; j < k; j++) {
    for (let i = 0; i < k; i++) {
      const [pr, pg, pb] = at(u0 + ((i + 0.5) * (u1 - u0)) / k, v0 + ((j + 0.5) * (v1 - v0)) / k);
      r += pr; g += pg; b += pb;
    }
  }
  const n = k * k;
  return [r / n, g / n, b / n];
}

// Fingerabdruck des Artworks: normiertes Farbraster + Helligkeitsverlauf (dHash)
export function features(px, w, h, rect) {
  const at = sampler(px, w, h, rect || { x: 0, y: 0, w, h });
  const uw = ART.x1 - ART.x0, vh = ART.y1 - ART.y0;
  const cell = (gx, gy, nx, ny) =>
    cellMean(at, ART.x0 + (gx * uw) / nx, ART.y0 + (gy * vh) / ny, ART.x0 + ((gx + 1) * uw) / nx, ART.y0 + ((gy + 1) * vh) / ny);

  const color = new Float32Array(GRID_W * GRID_H * 3);
  for (let gy = 0; gy < GRID_H; gy++) {
    for (let gx = 0; gx < GRID_W; gx++) color.set(cell(gx, gy, GRID_W, GRID_H), (gy * GRID_W + gx) * 3);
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
      const [r, g, b] = cell(gx, gy, 9, 8);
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
