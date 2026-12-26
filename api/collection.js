import { PEOPLE, CONDITIONS, getAll, setOwned, setCondition } from '../lib/store.js';

const CARD_ID = /^base[123]-\d{1,3}$/;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') {
      return res.status(200).json(await getAll());
    }

    if (req.method === 'POST') {
      let body = req.body;
      if (typeof body === 'string') body = JSON.parse(body || '{}');
      const { person, cardId, owned, condition } = body || {};
      if (!PEOPLE.includes(person) || !CARD_ID.test(String(cardId))) {
        return res.status(400).json({ error: 'Ungültige Anfrage' });
      }
      if (condition !== undefined) {
        // Zustand setzen (null = entfernen)
        if (condition !== null && !CONDITIONS.includes(condition)) return res.status(400).json({ error: 'Ungültiger Zustand' });
        await setCondition(person, cardId, condition);
        return res.status(200).json({ ok: true });
      }
      if (typeof owned !== 'boolean') return res.status(400).json({ error: 'Ungültige Anfrage' });
      await setOwned(person, cardId, owned);
      return res.status(200).json({ ok: true });
    }

    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Methode nicht erlaubt' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: err.message || 'Serverfehler' });
  }
}
