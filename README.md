# Trainer-Gruppe

Sammel-Tracker für die ersten drei Pokémon-Sets (Base Set, Jungle, Fossil – 228 Karten) für Malte, Basti, Nille und Henni.

- `/` – Rangliste & Gruppen-Statistik
- `/Malte`, `/Basti`, `/Nille`, `/Henni` – persönliche Checkliste (Karte antippen = abhaken)
- `/uebersicht` – Wer hat welche Karte? (Filter: hat keiner, nur einer, alle vier, fehlt bei …)

## Aufbau

| Teil | Datei |
|---|---|
| Frontend (ohne Build) | `public/index.html`, `public/main.js`, `public/styles.css` |
| Kartendaten (inkl. deutscher Namen) | `public/cards.json` |
| API (Vercel Function) | `api/collection.js` – `GET` alle Sammlungen, `POST {person, cardId, owned}` |
| Speicher | `lib/store.js` – Upstash Redis auf Vercel, lokal `.data/collection.json` |

Kartenbilder kommen von `images.pokemontcg.io`.

## Lokal starten

```bash
npm install
npm run dev   # http://localhost:3000
```

## Auf Vercel deployen

1. Projekt auf GitHub pushen und in Vercel importieren (Framework: **Other**, keine Build-Einstellungen nötig).
2. In Vercel im Projekt: **Storage → Create Database → Upstash (Redis)** und mit dem Projekt verbinden.
   Dabei werden `KV_REST_API_URL` und `KV_REST_API_TOKEN` automatisch gesetzt.
3. Einmal neu deployen. Fertig.

Ohne verbundene Datenbank zeigt die Seite auf Vercel einen Hinweis statt still Daten zu verlieren.
