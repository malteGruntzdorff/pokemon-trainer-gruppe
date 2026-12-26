// Kartenerkennung per Foto: Claude ordnet das Bild einer unserer 228 Karten zu.
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { CARD_IDS, CARD_LINES } from '../lib/card-list.js';
import { rateLimit } from '../lib/store.js';

const MAX_IMAGE_BYTES = 3_000_000; // Base64-Länge; das Frontend verkleinert vorher auf ~1280 px
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const ScanResult = z.object({
  cardId: z.enum([...CARD_IDS, 'none']),
  confidence: z.enum(['high', 'medium', 'low']),
  seen: z.string(), // kurz: was auf dem Foto zu erkennen ist (Name, Nummer, Sprache)
});

const SYSTEM = `You identify Pokémon trading cards from phone photos for a collection tracker.
The collection covers exactly these 228 cards from the first three English sets (id | set number | English name | German name | rarity | type):

${CARD_LINES}

Rules:
- Answer with the id of the card in the photo. Prints in other languages (e.g. German) and other editions (1st Edition, Shadowless, Unlimited) of the same card map to the same id.
- The set number in the bottom right corner (e.g. "4/102") and the set symbol decide between same-named cards: Base Set has no set symbol, Jungle has a flower symbol, Fossil has a fossil symbol. Jungle/Fossil numbers 1–16 are holo, 17–32 are the non-holo versions of the same Pokémon.
- If the card is not one of these 228 cards, or the photo shows no card, answer "none".
- confidence: "high" if name and number/set are clearly readable, "medium" if you are fairly sure from the artwork, "low" if you are guessing.
- seen: one short German sentence with what you can read on the card (name, number, language, edition).`;

const client = new Anthropic(); // liest ANTHROPIC_API_KEY aus den Vercel-Umgebungsvariablen

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Methode nicht erlaubt' });
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    return res.status(503).json({ error: 'Scan ist noch nicht eingerichtet: ANTHROPIC_API_KEY fehlt in Vercel.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body || '{}'); } catch { body = {}; }
  }
  const { image, mediaType } = body || {};
  if (typeof image !== 'string' || !image || image.length > MAX_IMAGE_BYTES || !TYPES.includes(mediaType)) {
    return res.status(400).json({ error: 'Ungültiges oder zu großes Bild' });
  }

  // Schutz vor Missbrauch: pro Gerät/IP und insgesamt pro Tag begrenzen
  const ip = String(req.headers['x-forwarded-for'] || 'local').split(',')[0].trim();
  const [perIp, total] = await Promise.all([
    rateLimit(`scan:ip:${ip}`, 40, 3600),
    rateLimit('scan:day', 400, 86400),
  ]);
  if (!perIp || !total) {
    return res.status(429).json({ error: 'Gerade zu viele Scans – bitte später nochmal versuchen.' });
  }

  try {
    const response = await client.beta.messages.parse({
      model: 'claude-opus-5-5',
      max_tokens: 2000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default', // springt ein, falls das Modell die Anfrage fälschlich ablehnt
      system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral', ttl: '1h' } }],
      output_config: { effort: 'low', format: betaZodOutputFormat(ScanResult) },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
            { type: 'text', text: 'Which card is this?' },
          ],
        },
      ],
    });

    if (response.stop_reason === 'refusal' || !response.parsed_output) {
      return res.status(200).json({ cardId: 'none', confidence: 'low', seen: 'Die Karte konnte nicht ausgewertet werden.' });
    }
    return res.status(200).json(response.parsed_output);
  } catch (err) {
    console.error(err);
    if (err instanceof Anthropic.AuthenticationError) {
      return res.status(503).json({ error: 'Der API-Schlüssel für den Scan ist ungültig.' });
    }
    if (err instanceof Anthropic.RateLimitError) {
      return res.status(429).json({ error: 'Die Bilderkennung ist gerade ausgelastet – bitte gleich nochmal.' });
    }
    if (err instanceof Anthropic.APIError) {
      return res.status(502).json({ error: `Bilderkennung fehlgeschlagen (${err.status ?? 'Netzwerk'})` });
    }
    return res.status(500).json({ error: 'Scan fehlgeschlagen' });
  }
}
