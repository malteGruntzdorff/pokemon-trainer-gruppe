// Berechnet die Bild-Fingerabdrücke der 228 Referenzkarten für den Scan ohne KI-Dienst.
// Aufruf: node scripts/build-features.mjs  ->  schreibt public/features.json
// Nur nötig, wenn sich Kartenbilder in public/cards.json ändern.
import { readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { findCard, features, pack } from '../public/match-core.js';

const { cards } = JSON.parse(await readFile(new URL('../public/cards.json', import.meta.url)));

export async function rgba(buf, maxSide = 400) {
  const { data, info } = await sharp(buf)
    .rotate()
    .resize(maxSide, maxSide, { fit: 'inside' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { px: data, w: info.width, h: info.height };
}

async function fetchBuf(url) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (r.ok) return Buffer.from(await r.arrayBuffer());
    } catch {}
    await new Promise((res) => setTimeout(res, 800));
  }
  throw new Error(`Download fehlgeschlagen: ${url}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = {};
  let noRect = [];
  const queue = [...cards];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      while (queue.length) {
        const c = queue.shift();
        const { px, w, h } = await rgba(await fetchBuf(c.imgL));
        const rect = findCard(px, w, h);
        if (!rect) noRect.push(c.id);
        out[c.id] = pack(features(px, w, h, rect));
      }
    })
  );
  const ordered = Object.fromEntries(cards.map((c) => [c.id, out[c.id]]));
  await writeFile(new URL('../public/features.json', import.meta.url), JSON.stringify(ordered));
  console.log(`features.json: ${Object.keys(ordered).length} Karten, ohne erkannten Rand: ${noRect.length}`, noRect.slice(0, 10));
}
