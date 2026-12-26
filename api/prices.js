import { fetchAllPrices, ALL_IDS } from '../lib/prices.js';
import snapshot from '../lib/prices-snapshot.js';

// Live-Preise von TCGdex (Quelle: Cardmarket). Vercels CDN speichert die Antwort
// 6 Stunden zwischen und liefert danach bis zu 1 Tag die alte Version, während neu geladen wird.
export default async function handler(req, res) {
  let data;
  try {
    const live = await fetchAllPrices();
    const found = Object.keys(live.prices).length;
    if (found >= ALL_IDS.length * 0.9) {
      data = live;
    } else {
      // Lückenhafte Antwort mit dem Stand aus dem Code auffüllen
      data = { ...live, prices: { ...snapshot.prices, ...live.prices }, partial: true };
    }
  } catch (err) {
    console.error(err);
  }
  if (!data) data = { ...snapshot, fallback: true };

  res.setHeader('Cache-Control', data.fallback ? 'public, s-maxage=600' : 'public, s-maxage=21600, stale-while-revalidate=86400');
  return res.status(200).json(data);
}
