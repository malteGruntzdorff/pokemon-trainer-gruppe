// Täglicher Cronjob (vercel.json): lädt deutsche Marktpreise von CardTrader nach Redis.
import { fetchGermanPrices } from '../lib/cardtrader.js';
import { getJSON, setJSON } from '../lib/store.js';

export const config = { maxDuration: 120 };

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const token = process.env.CARDTRADER_TOKEN;
  if (!token) return res.status(503).json({ error: 'CARDTRADER_TOKEN fehlt in Vercel.' });

  // Vercel-Cron schickt "Authorization: Bearer <CRON_SECRET>", falls CRON_SECRET gesetzt ist.
  // Ohne gültiges Secret höchstens einmal pro Stunde auslösbar (schont die CardTrader-API).
  const secret = process.env.CRON_SECRET;
  const authorized = secret && req.headers.authorization === `Bearer ${secret}`;
  if (!authorized) {
    const last = await getJSON('de-prices');
    if (last?.fetchedAt && Date.now() - Date.parse(last.fetchedAt) < 3600_000) {
      return res.status(429).json({ error: 'Gerade erst aktualisiert', fetchedAt: last.fetchedAt });
    }
  }

  try {
    const data = await fetchGermanPrices(token);
    await setJSON('de-prices', data);
    return res.status(200).json({
      ok: true,
      fetchedAt: data.fetchedAt,
      expansions: data.expansions,
      matchedCards: data.matchedCards,
      cardsWithGermanOffers: Object.keys(data.prices).length,
    });
  } catch (err) {
    console.error(err);
    return res.status(502).json({ error: String(err.message || err).slice(0, 300) });
  }
}
