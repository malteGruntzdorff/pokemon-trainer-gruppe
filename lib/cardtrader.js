// Deutsche Marktpreise von CardTrader (offizielle API v2).
// Ablauf: Expansions (Pokémon) -> Blueprints der drei Sets -> Zuordnung über
// card_market_ids zu unseren Karten -> deutsche Angebote (ohne 1st Edition) ->
// günstigstes Angebot je Zustand „ab diesem Zustand“.
import { CM_IDS } from './cm-ids.js';

const API = 'https://api.cardtrader.com/api/v2';
const GAME_POKEMON = 5;

// Zustände von CardTrader -> unsere Stufen (wie Cardmarket), von bestem zu schlechtestem
const CT_TO_OURS = {
  Mint: 'MT',
  'Near Mint': 'NM',
  'Slightly Played': 'EX',
  'Moderately Played': 'GD',
  Played: 'LP',
  'Heavily Played': 'PL',
  Poor: 'PO',
};
export const ORDER = ['MT', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO'];

// Unsere Karten über die Cardmarket-Produkt-ID finden
const BY_CMID = new Map(Object.entries(CM_IDS).map(([cardId, cmid]) => [cmid, cardId]));

async function ct(path, token) {
  const r = await fetch(`${API}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(60000),
  });
  if (!r.ok) throw new Error(`CardTrader ${path}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

// Base Set, Jungle, Fossil (inkl. evtl. eigener Expansions für Shadowless o. Ä.) – nicht Base Set 2
function isOurExpansion(e) {
  if (e.game_id !== GAME_POKEMON) return false;
  const n = (e.name || '').toLowerCase();
  if (n.includes('base set 2')) return false;
  return /^(base set|jungle|fossil)\b/.test(n);
}

export async function fetchGermanPrices(token) {
  const expansions = (await ct('/expansions', token)).filter(isOurExpansion);
  if (!expansions.length) throw new Error('Keine passenden Expansions bei CardTrader gefunden');

  // Blueprint -> unsere Karten-ID, dazu der Link zur CardTrader-Seite der Karte
  const bpToCard = new Map();
  const links = {};
  for (const e of expansions) {
    const blueprints = await ct(`/blueprints/export?expansion_id=${e.id}`, token);
    for (const bp of blueprints) {
      for (const cmid of bp.card_market_ids || []) {
        const cardId = BY_CMID.get(cmid);
        if (cardId) {
          bpToCard.set(bp.id, cardId);
          // Seiten-URL wie auf cardtrader.com: /cards/<id>-<slug>
          const slug = bp.slug && !String(bp.slug).startsWith(`${bp.id}-`) ? `${bp.id}-${bp.slug}` : bp.slug || String(bp.id);
          links[cardId] = `https://www.cardtrader.com/de/cards/${slug}`;
        }
      }
    }
  }

  // Deutsche Angebote je Expansion, günstigstes je Karte und Zustand
  const cheapest = {}; // cardId -> { MT: cents, ... } (exakter Zustand)
  const counts = {};
  for (const e of expansions) {
    if (![...bpToCard.keys()].length) break;
    const byBlueprint = await ct(`/marketplace/products?expansion_id=${e.id}&language=de`, token);
    for (const [bpId, products] of Object.entries(byBlueprint)) {
      const cardId = bpToCard.get(Number(bpId));
      if (!cardId) continue;
      for (const p of products) {
        const props = p.properties_hash || {};
        if (props.pokemon_language && props.pokemon_language !== 'de') continue;
        if (props.first_edition) continue;
        if (p.graded) continue;
        const cond = CT_TO_OURS[props.condition] || 'NM'; // ohne Angabe = Near Mint (wie CardTrader)
        const cents = p.price?.cents ?? p.price_cents;
        if (!cents) continue;
        cheapest[cardId] = cheapest[cardId] || {};
        if (!cheapest[cardId][cond] || cents < cheapest[cardId][cond]) cheapest[cardId][cond] = cents;
        counts[cardId] = (counts[cardId] || 0) + (p.quantity || 1);
      }
    }
  }

  // „Ab Zustand X“ = günstigstes Angebot in X oder besser (wie der Cardmarket-Filter)
  const prices = {};
  for (const [cardId, byCond] of Object.entries(cheapest)) {
    let best = null;
    const out = {};
    for (const c of ORDER) {
      if (byCond[c] != null && (best == null || byCond[c] < best)) best = byCond[c];
      if (best != null) out[c] = best / 100;
    }
    prices[cardId] = { ...out, n: counts[cardId] };
  }

  return {
    fetchedAt: new Date().toISOString(),
    expansions: expansions.map((e) => e.name),
    matchedCards: new Set(bpToCard.values()).size,
    prices,
    links,
  };
}
