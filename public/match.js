// Kartenerkennung direkt im Browser (Fallback, wenn Gemini nicht verfügbar ist)
import { findCard, features, unpack, distance } from './match-core.js';

let refs = null;

async function loadRefs() {
  if (!refs) {
    const data = await (await fetch('/features.json')).json();
    refs = Object.entries(data).map(([id, p]) => ({ id, f: unpack(p) }));
  }
  return refs;
}

// imageData: verkleinertes Foto (lange Kante ~400 px). Liefert die 3 ähnlichsten Karten.
export async function localMatch(imageData) {
  const list = await loadRefs();
  const { data, width, height } = imageData;
  const rect = findCard(data, width, height);
  const f = features(data, width, height, rect);
  const ranked = list.map((r) => ({ id: r.id, d: distance(f, r.f) })).sort((a, b) => a.d - b.d);
  return { cardFound: !!rect, top: ranked.slice(0, 3) };
}
