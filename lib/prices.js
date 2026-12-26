// Holt aktuelle Cardmarket-Preise (EUR) für alle Karten über die TCGdex-API.
const SETS = { base1: 102, base2: 64, base3: 62 };

export const ALL_IDS = Object.entries(SETS).flatMap(([set, n]) =>
  Array.from({ length: n }, (_, i) => `${set}-${i + 1}`)
);

const num = (v) => (typeof v === 'number' && v > 0 ? Math.round(v * 100) / 100 : null);

async function fetchCard(id, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(`https://api.tcgdex.net/v2/en/cards/${id}`, { signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const cm = (await r.json()).pricing?.cardmarket;
      if (!cm) return null;
      // Normale Preise bevorzugen, sonst die Holo-Werte von Cardmarket
      const low = num(cm.low) ?? num(cm['low-holo']);
      const trend = num(cm.trend) ?? num(cm['trend-holo']);
      const avg = num(cm.avg30) ?? num(cm.avg) ?? num(cm['avg30-holo']);
      return { low, trend, avg, updated: cm.updated };
    } catch (e) {
      if (i === tries - 1) return null;
      await new Promise((res) => setTimeout(res, 500 * (i + 1)));
    }
  }
}

export async function fetchAllPrices(concurrency = 16) {
  const prices = {};
  const queue = [...ALL_IDS];
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (queue.length) {
        const id = queue.shift();
        const p = await fetchCard(id);
        if (p) prices[id] = p;
      }
    })
  );
  return { fetchedAt: new Date().toISOString(), prices };
}
