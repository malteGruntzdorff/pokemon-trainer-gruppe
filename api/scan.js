// Kartenerkennung per Foto mit Google Gemini (kostenlose Stufe).
// Kostenschutz: Der API-Schlüssel gehört zu einem Projekt OHNE Abrechnungskonto.
// Ist das Gratis-Kontingent aufgebraucht, antwortet Google mit einem Fehler statt Kosten
// zu erzeugen – dann meldet diese Function { fallback: true } und das Handy erkennt die
// Karte selbst (public/match.js).
import { GoogleGenAI, ApiError } from '@google/genai';
import { CARD_IDS, CARD_LINES } from '../lib/card-list.js';
import { rateLimit } from '../lib/store.js';

const MAX_IMAGE_BYTES = 3_000_000; // Base64-Länge; das Frontend verkleinert vorher auf ~1280 px
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
// Schnellstes Modell zuerst; das Handy wartet höchstens ~2,5 s und nutzt sonst seine eigene Erkennung
const MODELS = [process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite', 'gemini-3.8-flash'];
const DEADLINE_MS = 5000; // eigenes Limit; Googles Mindest-Timeout pro Anfrage ist 10 s

const SCHEMA = {
  type: 'object',
  properties: {
    cardId: { type: 'string', enum: [...CARD_IDS, 'none'] },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    seen: { type: 'string', description: 'Ein kurzer deutscher Satz: was auf der Karte zu lesen ist.' },
  },
  required: ['cardId', 'confidence', 'seen'],
  additionalProperties: false,
};

const SYSTEM = `You identify Pokémon trading cards from phone photos for a collection tracker.
The collection covers exactly these 228 cards from the first three English sets (id | set number | English name | German name | rarity | type):

${CARD_LINES}

Rules:
- Answer with the id of the card in the photo. Prints in other languages (e.g. German) and other editions (1st Edition, Shadowless, Unlimited) of the same card map to the same id.
- The set number in the bottom right corner (e.g. "4/102") and the set symbol decide between same-named cards: Base Set has no set symbol, Jungle has a flower symbol, Fossil has a fossil symbol. Jungle/Fossil numbers 1–16 are holo, 17–32 are the non-holo versions of the same Pokémon.
- If the card is not one of these 228 cards, or the photo shows no card, answer "none".
- confidence: "high" if name and number/set are clearly readable, "medium" if fairly sure from the artwork, "low" if guessing.
- seen: one short German sentence with what you can read on the card (name, number, language, edition).
Respond only with JSON matching the schema.`;

const fallback = (res, reason, detail) =>
  res.status(200).json({ fallback: true, reason, detail: detail ? String(detail).slice(0, 300) : undefined });

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Methode nicht erlaubt' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body || '{}'); } catch { body = {}; }
  }
  const { image, mediaType } = body || {};
  if (typeof image !== 'string' || !image || image.length > MAX_IMAGE_BYTES || !TYPES.includes(mediaType)) {
    return res.status(400).json({ error: 'Ungültiges oder zu großes Bild' });
  }

  if (!process.env.GEMINI_API_KEY) return fallback(res, 'not-configured');

  // Eigene Grenzen zusätzlich zu Googles Gratis-Kontingent (schont das Kontingent bei Missbrauch)
  const ip = String(req.headers['x-forwarded-for'] || 'local').split(',')[0].trim();
  const [perIp, total] = await Promise.all([
    rateLimit(`scan:ip:${ip}`, 40, 3600),
    rateLimit('scan:day', 400, 86400),
  ]);
  if (!perIp || !total) return fallback(res, 'own-limit');

  // Keine automatischen Wiederholungen (Standard: 5 Versuche mit bis zu 60 s Pause) und hartes Zeitlimit
  const started = Date.now();
  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: { timeout: 10000, retryOptions: { attempts: 1 } },
  });
  for (const model of MODELS) {
    if (Date.now() - started > DEADLINE_MS - 1000) return fallback(res, 'slow');
    try {
      const call = ai.models.generateContent({
        model,
        contents: [
          {
            role: 'user',
            parts: [{ inlineData: { mimeType: mediaType, data: image } }, { text: 'Which card is this?' }],
          },
        ],
        config: {
          systemInstruction: SYSTEM,
          responseMimeType: 'application/json',
          responseJsonSchema: SCHEMA,
          temperature: 0,
        },
      });
      const left = DEADLINE_MS - (Date.now() - started);
      const response = await Promise.race([
        call,
        new Promise((resolve) => setTimeout(() => resolve(null), Math.max(0, left))),
      ]);
      if (!response) return fallback(res, 'slow');
      const result = JSON.parse(response.text || '{}');
      if (!CARD_IDS.includes(result.cardId) && result.cardId !== 'none') throw new Error('Unbekannte Karten-ID');
      return res.status(200).json({ cardId: result.cardId, confidence: result.confidence || 'low', seen: result.seen || '', source: 'gemini' });
    } catch (err) {
      console.error(`Gemini (${model}) nach ${Date.now() - started} ms:`, err?.status, err?.message);
      // Modell unbekannt/nicht verfügbar -> nächstes Modell probieren
      if (err instanceof ApiError && (err.status === 404 || err.status === 400) && model !== MODELS.at(-1)) continue;
      if (err instanceof ApiError && err.status === 429) return fallback(res, 'quota', err.message);
      return fallback(res, 'error', `${err?.status ?? ''} ${err?.message ?? ''}`.trim());
    }
  }
  return fallback(res, 'error');
}
