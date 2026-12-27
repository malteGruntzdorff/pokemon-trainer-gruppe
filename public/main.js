// Trainer-Gruppe – Sammel-Tracker für Base Set, Jungle & Fossil
import { card3dHtml, mount3d, openViewer, closeViewer, revealCard, celebrateTile } from '/card3d.js';

const PEOPLE = [
  { id: 'malte', name: 'Malte' },
  { id: 'basti', name: 'Basti' },
  { id: 'nille', name: 'Nille' },
  { id: 'henni', name: 'Henni' },
];
const pColor = (id) => `var(--${id})`;
const TYPE_DE = {
  Grass: 'Pflanze', Fire: 'Feuer', Water: 'Wasser', Lightning: 'Elektro', Psychic: 'Psycho',
  Fighting: 'Kampf', Colorless: 'Farblos', Trainer: 'Trainer', Energy: 'Energie',
};
const RARITY_DE = { 'Rare Holo': 'Holo', Rare: 'Selten', Uncommon: 'Nicht so häufig', Common: 'Häufig', '': 'Ohne' };
const SET_SHORT = { base1: 'Base', base3: 'Fossil', base2: 'Jungle' };

const state = { sets: [], cards: [], byId: new Map(), owned: {}, modalCard: null, prices: {}, pricesAt: null, scan: null, de: {}, deAt: null };
PEOPLE.forEach((p) => (state.owned[p.id] = new Set()));
state.cond = {};
PEOPLE.forEach((p) => (state.cond[p.id] = {}));

// Zustände wie auf Cardmarket; Faktor = grobe Schätzung relativ zum Trendpreis
const CONDITIONS = [
  // Faktoren aus einer Stichprobe deutscher Angebote auf Cardmarket (Dez. 2026, 9 Base-Set-Karten)
  { id: 'MT', label: 'Mint', f: 1.4 },
  { id: 'NM', label: 'Near Mint', f: 1.15 },
  { id: 'EX', label: 'Excellent', f: 0.85 },
  { id: 'GD', label: 'Good', f: 0.6 },
  { id: 'LP', label: 'Light Played', f: 0.45 },
  { id: 'PL', label: 'Played', f: 0.3 },
  { id: 'PO', label: 'Poor', f: 0.15 },
];
const DEFAULT_COND = 'GD'; // ohne Angabe wird mit „Good“ gerechnet
const condOf = (personId, cardId) => state.cond[personId]?.[cardId] || null;
const condFactor = (id) => (CONDITIONS.find((c) => c.id === id) || CONDITIONS.find((c) => c.id === DEFAULT_COND)).f;
// Cardmarket direkt gefiltert öffnen: Deutsch (3), mindestens Good (4)
const cmUrl = (c) => `${c.cm}?language=3&minCondition=4`;
// CardTrader direkt auf deutsche Angebote gefiltert (Zustandsfilter übernimmt CardTrader per Link nicht zuverlässig)
const ctUrl = (url) => `${url}?${encodeURIComponent('q[terms][properties_hash.pokemon_language.keyword][]')}=de`;

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const owners = (cardId) => PEOPLE.filter((p) => state.owned[p.id].has(cardId));
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

// ---------- Preise (Cardmarket über TCGdex) ----------
const eur = (v) =>
  v == null ? '–' : v.toLocaleString('de-DE', { style: 'currency', currency: 'EUR', minimumFractionDigits: v >= 100 ? 0 : 2, maximumFractionDigits: v >= 100 ? 0 : 2 });
const trendOf = (id) => state.prices[id]?.trend ?? null;
function valueOf(ids) {
  let trend = 0, low = 0;
  for (const id of ids) {
    const p = state.prices[id];
    if (p) { trend += p.trend || 0; low += p.low || 0; }
  }
  return { trend, low };
}
const hasPrices = () => Object.keys(state.prices).length > 0;
function personValue(personId) {
  let total = 0, unset = 0;
  for (const id of state.owned[personId]) {
    const p = shownPrice(id, personId);
    if (!p) continue;
    if (!condOf(personId, id)) unset++;
    total += p.value;
  }
  return { total, unset };
}
const PRICE_NOTE = 'Preise je Zustand = günstigstes deutsches Angebot genau in diesem Zustand (CardTrader, täglich aktualisiert, ohne 1st Edition). Mit „~“ markiert = Schätzung aus dem Cardmarket-Trend (alle Sprachen, Faktor je Zustand), weil es gerade kein deutsches Angebot gibt. Karten ohne Zustandsangabe zählen als Good.';
// Angezeigter Preis: eigene Karte nach ihrem Zustand, sonst Schätzung für Good
// Preis einer Karte in einem Zustand: deutsches Angebot „ab Zustand“ (CardTrader) oder Schätzung
// Deutscher CardTrader-Preis, wenn plausibel: höchstens 1,5 × Near-Mint-Schätzung (wenige Angebote -> Ausreißer nach oben)
const MAX_DE_RATIO = 1.5;
function dePrice(cardId, cond) {
  const v = state.de[cardId]?.[cond];
  if (v == null) return null;
  const t = trendOf(cardId);
  // Ausreißer am Near-Mint-Niveau messen – ein „ab LP“-Preis darf über der LP-Schätzung liegen
  if (t != null && v > t * condFactor('NM') * MAX_DE_RATIO) return null;
  return v;
}
// Preis in einem Zustand: deutsches Angebot genau in diesem Zustand (CardTrader), sonst die
// niedrigste von mehreren Schätzungen (vorsichtig, weil der Cardmarket-Trend bei billigen Karten
// durch 1st Edition, andere Sprachen und Grading nach oben verzerrt ist).
function priceFor(cardId, cond) {
  const de = dePrice(cardId, cond);
  if (de != null) return { value: de, exact: true };
  const f = condFactor(cond);
  const p = state.prices[cardId] || {};
  const guesses = [];
  if (p.trend) guesses.push(p.trend * f);
  if (p.avg) guesses.push(p.avg * f);
  // Deutsche Angebote in anderen Zuständen, über die Zustandsfaktoren umgerechnet
  for (const k of CONDITIONS) {
    const v = k.id !== cond ? dePrice(cardId, k.id) : null;
    if (v != null) guesses.push((v * f) / k.f);
  }
  return guesses.length ? { value: Math.min(...guesses), exact: false } : null;
}
function shownPrice(cardId, personId) {
  const own = personId && state.owned[personId].has(cardId) ? condOf(personId, cardId) : null;
  const cond = own || DEFAULT_COND;
  const p = priceFor(cardId, cond);
  return p ? { ...p, cond, own: !!own } : null;
}
const priceHtml = (cardId, personId) => {
  const p = shownPrice(cardId, personId);
  return p ? `${p.exact ? '' : '~'}${eur(p.value)} <small class="${p.own ? 'own' : ''}">${p.cond}</small>` : '';
};
function sortCards(list, sort, personId) {
  const v = (c, missing) => shownPrice(c.id, personId)?.value ?? missing;
  if (sort === 'price-desc') return [...list].sort((a, b) => v(b, -1) - v(a, -1));
  if (sort === 'price-asc') return [...list].sort((a, b) => v(a, 1e9) - v(b, 1e9));
  return list;
}
async function loadPrices() {
  const r = await fetch('/api/prices');
  if (!r.ok) throw new Error('Preise nicht verfügbar');
  const data = await r.json();
  state.prices = data.prices || {};
  state.de = data.de || {};
  state.ctLinks = data.ctLinks || {};
  state.deAt = data.deAt || null;
  state.pricesAt = data.fallback ? null : data.fetchedAt;
}

// ---------- Kleine Helfer für gespeicherte Filter ----------
const store = {
  get(k, d) { try { return { ...d, ...JSON.parse(localStorage.getItem(k) || '{}') }; } catch { return { ...d }; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

// ---------- API ----------
async function loadCollection() {
  const r = await fetch('/api/collection', { cache: 'no-store' });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'Laden fehlgeschlagen');
  PEOPLE.forEach((p) => (state.owned[p.id] = new Set(data.people[p.id] || [])));
  PEOPLE.forEach((p) => (state.cond[p.id] = data.conditions?.[p.id] || {}));
}

async function setOwned(person, cardId, owned, { undo = true } = {}) {
  const set = state.owned[person];
  const before = set.has(cardId);
  if (before === owned) return;
  const condBefore = condOf(person, cardId);
  owned ? set.add(cardId) : set.delete(cardId);
  if (!owned) delete state.cond[person][cardId];
  refreshCard(cardId);
  const shown = owned && undo ? celebrate(person, cardId) : null;
  try {
    const r = await fetch('/api/collection', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ person, cardId, owned }),
    });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Fehler ${r.status}`);
  } catch (e) {
    before ? set.add(cardId) : set.delete(cardId);
    if (condBefore) state.cond[person][cardId] = condBefore;
    refreshCard(cardId);
    if (shown) closeViewer();
    toast(`Nicht gespeichert: ${e.message}`, { error: true });
    return;
  }
  await shown; // Hinweis mit „Rückgängig“ erst nach der Enthüllung zeigen
  if (undo) {
    const c = state.byId.get(cardId);
    const who = PEOPLE.find((p) => p.id === person).name;
    toast(`${owned ? '✓' : '✕'} ${c.nameDe} ${owned ? 'bei' : 'entfernt bei'} ${who}`, {
      action: 'Rückgängig',
      onAction: () => setOwned(person, cardId, !owned, { undo: false }),
    });
  }
}

// Neue Karte feiern: groß aus dem Detail-Dialog, sonst kurz direkt im Raster (blockiert schnelles Abhaken nicht)
function celebrate(person, cardId) {
  const c = state.byId.get(cardId);
  if (state.modalCard !== cardId) {
    celebrateTile(document.querySelector(`.card[data-card="${cardId}"]`), c);
    return null;
  }
  const s = statsFor(person).perSet.find((x) => x.id === c.set);
  return revealCard(c, `${s.name} · ${s.have} von ${s.total} gesammelt`);
}

async function setCondition(person, cardId, condition) {
  const before = condOf(person, cardId);
  const apply = (v) => { if (v) state.cond[person][cardId] = v; else delete state.cond[person][cardId]; refreshCard(cardId); };
  apply(condition);
  try {
    const r = await fetch('/api/collection', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ person, cardId, condition }),
    });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Fehler ${r.status}`);
  } catch (e) {
    apply(before);
    toast(`Zustand nicht gespeichert: ${e.message}`, { error: true });
  }
}

// ---------- Toast ----------
let toastTimer;
function toast(msg, { action, onAction, error } = {}) {
  const el = $('#toast');
  el.className = 'toast show' + (error ? ' error' : '');
  el.innerHTML = `<span>${esc(msg)}</span>${action ? `<button>${esc(action)}</button>` : ''}`;
  if (action) el.querySelector('button').onclick = () => { el.classList.remove('show'); onAction(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), error ? 6000 : 4000);
}

// ---------- Router ----------
function route(keepScroll = false) {
  const path = decodeURIComponent(location.pathname).toLowerCase().replace(/\/+$/, '') || '/';
  const person = PEOPLE.find((p) => '/' + p.id === path);
  renderNav(path);
  if (keepScroll !== true) window.scrollTo(0, 0);
  if (person) return renderPerson(person);
  if (path === '/uebersicht') return renderOverview();
  return renderHome();
}
function go(href) { history.pushState({}, '', href); route(); }
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-link]');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  go(a.getAttribute('href'));
});
window.addEventListener('popstate', () => route());

function renderNav(path) {
  $('#nav').innerHTML =
    PEOPLE.map((p) => `<a href="/${p.name}" data-link style="--c:${pColor(p.id)}" class="${path === '/' + p.id ? 'active' : ''}">${p.name}</a>`).join('') +
    `<a href="/uebersicht" data-link class="${path === '/uebersicht' ? 'active' : ''}">Übersicht</a>`;
}

// ---------- Statistik ----------
function statsFor(personId) {
  const set = state.owned[personId];
  const perSet = state.sets.map((s) => ({
    ...s,
    have: state.cards.filter((c) => c.set === s.id && set.has(c.id)).length,
  }));
  return { have: set.size, total: state.cards.length, perSet };
}

// ---------- Filter auf-/zuklappen (Zustand bleibt beim Seitenwechsel) ----------
let filtersOpen = (() => { try { return localStorage.getItem('filtersOpen') === '1'; } catch { return false; } })();
function bindToggle() {
  const btn = $('#f-toggle');
  const more = $('#f-more');
  const apply = () => {
    more.hidden = !filtersOpen;
    btn.setAttribute('aria-expanded', filtersOpen);
    btn.classList.toggle('open', filtersOpen);
  };
  btn.onclick = () => {
    filtersOpen = !filtersOpen;
    try { localStorage.setItem('filtersOpen', filtersOpen ? '1' : '0'); } catch {}
    openedAtY = window.scrollY;
    ignoreScrollUntil = performance.now() + 400;
    apply();
  };
  closeFilters = () => {
    if (!filtersOpen) return;
    filtersOpen = false;
    try { localStorage.setItem('filtersOpen', '0'); } catch {}
    apply();
  };
  openedAtY = window.scrollY;
  apply();
}
let openedAtY = 0;
let ignoreScrollUntil = 0;
let closeFilters = () => {};
window.addEventListener('scroll', () => {
  // Direkt nach dem Antippen: Scroll-Bewegungen des Browsers ignorieren
  if (performance.now() < ignoreScrollUntil) { openedAtY = window.scrollY; return; }
  // Nach unten scrollen (mehr als ein Stück) klappt die Filter zu
  if (filtersOpen && window.scrollY - openedAtY > 80) closeFilters();
  if (window.scrollY < openedAtY) openedAtY = window.scrollY;
}, { passive: true });

// ======================================================================
// Startseite
// ======================================================================
function renderHome() {
  current = null;
  const ranked = PEOPLE.map((p) => ({ ...p, ...statsFor(p.id), value: personValue(p.id) })).sort((a, b) => b.have - a.have);
  const groupValue = ranked.reduce((sum, p) => sum + p.value.total, 0);
  const fullValue = valueOf(state.cards.map((c) => c.id)).trend;
  const anyone = state.cards.filter((c) => owners(c.id).length > 0).length;
  const all4 = state.cards.filter((c) => owners(c.id).length === PEOPLE.length).length;
  const holos = state.cards.filter((c) => c.rarity === 'Rare Holo');
  const holosOwned = holos.filter((c) => owners(c.id).length > 0).length;

  $('#app').innerHTML = `
    <h1>Unsere Sammlung</h1>
    <p class="sub">Base Set, Jungle &amp; Fossil – ${state.cards.length} Karten. Tippe auf deinen Namen, um Karten abzuhaken.</p>

    <div class="people">
      ${ranked.map((p, i) => `
        <a class="panel person" href="/${p.name}" data-link style="--c:${pColor(p.id)}">
          <div class="top">
            <span class="nm"><span class="rank">${i + 1}</span>${p.name}</span>
            <span class="pct">${pct(p.have, p.total)} %</span>
          </div>
          <div class="bar"><i style="width:${pct(p.have, p.total)}%"></i></div>
          ${hasPrices() ? `<div class="worth">Wert nach Zustand ≈ <b>${eur(p.value.total)}</b></div>` : ''}
          <div class="lines">
            ${p.perSet.map((s) => `<div><span>${s.name}</span><div class="bar"><i style="width:${pct(s.have, s.total)}%"></i></div><span>${s.have}/${s.total}</span></div>`).join('')}
          </div>
        </a>`).join('')}
    </div>

    <h2>Gemeinsam</h2>
    <div class="stats">
      <div class="panel stat"><b>${anyone}<small style="font-size:14px;color:var(--muted)"> / ${state.cards.length}</small></b><span>Karten hat mindestens einer</span></div>
      <div class="panel stat"><b>${state.cards.length - anyone}</b><span>Karten hat noch niemand</span></div>
      <div class="panel stat"><b>${all4}</b><span>Karten haben alle vier</span></div>
      <div class="panel stat"><b>${holosOwned}<small style="font-size:14px;color:var(--muted)"> / ${holos.length}</small></b><span>Holos in der Gruppe</span></div>
      ${hasPrices() ? `
      <div class="panel stat"><b>${eur(groupValue)}</b><span>Wert aller vier Sammlungen (nach Zustand)</span></div>
      <div class="panel stat"><b>${eur(fullValue)}</b><span>Alle 228 Karten einmal komplett (Trend)</span></div>` : ''}
    </div>
    ${hasPrices() ? `<p class="note">${PRICE_NOTE}${state.pricesAt ? ` Stand: ${new Date(state.pricesAt).toLocaleDateString('de-DE')}.` : ''}</p>` : ''}

    <h2>Pro Set (Gruppe gesamt)</h2>
    <div class="stats">
      ${state.sets.map((s) => {
        const cs = state.cards.filter((c) => c.set === s.id);
        const n = cs.filter((c) => owners(c.id).length > 0).length;
        return `<div class="panel stat"><b>${n}<small style="font-size:14px;color:var(--muted)"> / ${cs.length}</small></b><span>${s.name} (${s.nameDe})</span><div class="bar" style="margin-top:8px"><i style="width:${pct(n, cs.length)}%"></i></div></div>`;
      }).join('')}
    </div>

    <p style="margin-top:24px"><a href="/uebersicht" data-link class="chip">Zur Übersicht: Wer hat welche Karte? →</a></p>
  `;
}

// ======================================================================
// Personen-Seite (Checkliste)
// ======================================================================
const PERSON_DEFAULTS = { q: '', set: 'all', status: 'all', type: '', rarity: '', others: false, sort: 'num' };
const SORT_OPTIONS = `<option value="num">Sortieren: Nummer</option><option value="price-desc">Preis: teuerste zuerst</option><option value="price-asc">Preis: günstigste zuerst</option>`;
let current = null; // { person, filters }

function renderPerson(person, keepOpen = false) {
  const filters = store.get('f:' + person.id, PERSON_DEFAULTS);
  filters.q = '';
  if (keepOpen) filtersOpen = true;
  current = { person, filters };
  const types = [...new Set(state.cards.map((c) => c.type))];
  const rarities = ['Rare Holo', 'Rare', 'Uncommon', 'Common', ''];

  $('#app').innerHTML = `
    <section class="panel hero" id="hero" style="--c:${pColor(person.id)}"></section>
    <div class="filters" style="--c:${pColor(person.id)}">
      <div class="row">
        <input class="search" id="q" type="search" placeholder="Name oder Nr. suchen" autocomplete="off" />
        <button class="chip toggle" id="f-toggle" aria-expanded="false" aria-controls="f-more">Filter <span class="badge" id="f-badge"></span><span class="chev" aria-hidden="true">▾</span></button>
      </div>
      <div class="more" id="f-more" hidden>
      <div class="row">
        <div class="seg" id="f-set">
          <button data-v="all">Alle Sets</button>
          ${state.sets.map((s) => `<button data-v="${s.id}">${s.name}</button>`).join('')}
        </div>
        <div class="seg" id="f-status">
          <button data-v="all">Alle</button><button data-v="have">Habe ich</button><button data-v="missing">Fehlt mir</button>
        </div>
      </div>
      <div class="row">
        <select id="f-type" aria-label="Typ"><option value="">Alle Typen</option>${types.map((t) => `<option value="${t}">${TYPE_DE[t] || t}</option>`).join('')}</select>
        <select id="f-rarity" aria-label="Seltenheit"><option value="">Alle Seltenheiten</option>${rarities.map((r) => `<option value="${r || '-'}">${RARITY_DE[r]}</option>`).join('')}</select>
        <button class="chip" id="f-others" title="Karten, die dir fehlen, aber jemand anderes hat">Fehlt mir, andere haben sie</button>
        <select id="f-sort" aria-label="Sortierung">${SORT_OPTIONS}</select>
      </div>
      <div class="row"><button class="reset" id="f-reset">Filter zurücksetzen</button><span class="count" id="count"></span></div>
      </div>
    </div>
    <div class="grid" id="grid"></div>
  `;

  const save = () => { store.set('f:' + person.id, { ...filters, q: '' }); updateBadge(); };
  const updateBadge = () => {
    const n = ['set', 'status', 'type', 'rarity', 'others'].filter((k) => filters[k] !== PERSON_DEFAULTS[k]).length;
    $('#f-badge').textContent = n || '';
  };
  bindToggle();
  $('#f-reset').onclick = () => { Object.assign(filters, PERSON_DEFAULTS, { q: filters.q }); save(); renderPerson(person, true); };
  const bindSeg = (id, key) => {
    const el = $('#' + id);
    const sync = () => el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === filters[key]));
    el.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; filters[key] = b.dataset.v; sync(); save(); renderGrid(); };
    sync();
  };
  bindSeg('f-set', 'set');
  bindSeg('f-status', 'status');
  $('#f-type').value = filters.type;
  $('#f-rarity').value = filters.rarity;
  $('#f-type').onchange = (e) => { filters.type = e.target.value; save(); renderGrid(); };
  $('#f-rarity').onchange = (e) => { filters.rarity = e.target.value; save(); renderGrid(); };
  $('#f-sort').value = filters.sort;
  $('#f-sort').onchange = (e) => { filters.sort = e.target.value; save(); renderGrid(); };
  const othersBtn = $('#f-others');
  othersBtn.classList.toggle('on', filters.others);
  othersBtn.onclick = () => { filters.others = !filters.others; othersBtn.classList.toggle('on', filters.others); save(); renderGrid(); };
  let t;
  $('#q').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { filters.q = e.target.value; renderGrid(); }, 120); };

  $('#grid').onclick = (e) => {
    const tile = e.target.closest('.card');
    if (!tile) return;
    const id = tile.dataset.card;
    // Haken unten rechts = abhaken, Rest der Karte = Details
    if (e.target.closest('.check')) return setOwned(person.id, id, !state.owned[person.id].has(id));
    openModal(id);
  };
  $('#grid').onkeydown = (e) => {
    const tile = e.target.closest('.card');
    if (tile && e.target === tile && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openModal(tile.dataset.card); }
  };

  updateBadge();
  renderHero();
  renderGrid();
}

function renderHero() {
  const el = $('#hero');
  if (!el || !current) return;
  const { person } = current;
  const s = statsFor(person.id);
  el.innerHTML = `
    <div class="hero-top">
      <h1>${person.name}s Sammlung</h1>
      <div class="big">${s.have}<small> / ${s.total} · ${pct(s.have, s.total)} %</small></div>
    </div>
    <div class="bar"><i style="width:${pct(s.have, s.total)}%"></i></div>
    ${hasPrices() ? (() => { const v = personValue(person.id); return `<div class="worth">Sammlungswert nach Zustand ≈ <b>${eur(v.total)}</b>${v.unset ? ` <span>· ${v.unset} ohne Zustand (als Good gerechnet)</span>` : ''}</div>`; })() : ''}
    <div class="setstats">
      ${s.perSet.map((x) => `<div class="setstat"><span>${x.name}</span><b>${x.have}/${x.total}</b><div class="bar"><i style="width:${pct(x.have, x.total)}%"></i></div></div>`).join('')}
    </div>`;
}

function matches(c, f, personId) {
  const mine = state.owned[personId].has(c.id);
  if (f.set !== 'all' && c.set !== f.set) return false;
  if (f.status === 'have' && !mine) return false;
  if (f.status === 'missing' && mine) return false;
  if (f.type && c.type !== f.type) return false;
  if (f.rarity && (c.rarity || '-') !== f.rarity) return false;
  if (f.others && (mine || !owners(c.id).some((p) => p.id !== personId))) return false;
  if (f.q) {
    const q = f.q.trim().toLowerCase();
    if (q && !(c.name.toLowerCase().includes(q) || c.nameDe.toLowerCase().includes(q) || String(c.num) === q.replace('#', ''))) return false;
  }
  return true;
}

function tileHtml(c, personId) {
  const mine = state.owned[personId].has(c.id);
  return `
    <div class="img">
      <img src="${c.img}" alt="${esc(c.nameDe)}" loading="lazy" decoding="async" width="245" height="342" />
      <span class="cond-badge">${mine && condOf(personId, c.id) ? condOf(personId, c.id) : ''}</span>
      <button class="check" aria-pressed="${mine}" aria-label="${esc(c.nameDe)} ${mine ? 'entfernen' : 'abhaken'}"><span>✓</span></button>
    </div>
    <div class="meta">
      <span class="name">${esc(c.nameDe)}</span>
      <span class="num">#${c.num} · ${SET_SHORT[c.set]}</span>
      <span class="price-line">${priceHtml(c.id, personId)}</span>
      <div class="dots">${PEOPLE.map((p) => `<span class="dot ${state.owned[p.id].has(c.id) ? 'has' : ''}" style="--c:${pColor(p.id)}" title="${p.name}"></span>`).join('')}</div>
    </div>`;
}

function renderGrid() {
  const { person, filters } = current;
  const list = sortCards(state.cards.filter((c) => matches(c, filters, person.id)), filters.sort, person.id);
  $('#count').textContent = `${list.length} Karten`;
  if (!list.length) {
    $('#grid').innerHTML = `<p class="empty" style="grid-column:1/-1">Keine Karten für diese Filter.</p>`;
    return;
  }
  let html = '';
  let lastSet = null;
  for (const c of list) {
    if (filters.set === 'all' && filters.sort === 'num' && c.set !== lastSet) {
      const s = state.sets.find((x) => x.id === c.set);
      html += `<h3 class="set-title">${s.name} · ${s.nameDe}</h3>`;
      lastSet = c.set;
    }
    const mine = state.owned[person.id].has(c.id);
    html += `<div class="card ${mine ? 'owned' : ''}" data-card="${c.id}" style="--c:${pColor(person.id)}" role="button" tabindex="0" aria-label="Details zu ${esc(c.nameDe)}">${tileHtml(c, person.id)}</div>`;
  }
  $('#grid').innerHTML = html;
}

// ======================================================================
// Übersicht: Wer hat welche Karte?
// ======================================================================
const OV_DEFAULTS = { q: '', set: 'all', who: 'all', missingFor: '', sort: 'num' };

function renderOverview() {
  current = null;
  const f = store.get('f:overview', OV_DEFAULTS);
  f.q = '';
  $('#app').innerHTML = `
    <h1>Wer hat welche Karte?</h1>
    <p class="sub">Tippe auf eine Karte für Details und Preise. Abhaken geht auf der eigenen Seite.</p>
    <div class="filters">
      <div class="row">
        <input class="search" id="q" type="search" placeholder="Name oder Nr. suchen" autocomplete="off" />
        <button class="chip toggle" id="f-toggle" aria-expanded="false" aria-controls="f-more">Filter <span class="badge" id="f-badge"></span><span class="chev" aria-hidden="true">▾</span></button>
      </div>
      <div class="more" id="f-more" hidden>
      <div class="row">
        <div class="seg" id="f-set"><button data-v="all">Alle Sets</button>${state.sets.map((s) => `<button data-v="${s.id}">${s.name}</button>`).join('')}</div>
        <div class="seg" id="f-who">
          <button data-v="all">Alle</button><button data-v="none">Hat keiner</button><button data-v="one">Nur einer</button><button data-v="some">Mind. einer</button><button data-v="every">Alle vier</button>
        </div>
      </div>
      <div class="row">
        <select id="f-missing" aria-label="Fehlt bei">
          <option value="">Fehlt bei: egal</option>
          ${PEOPLE.map((p) => `<option value="${p.id}">Fehlt bei ${p.name}</option>`).join('')}
        </select>
        <select id="f-sort" aria-label="Sortierung">${SORT_OPTIONS}</select>
        <button class="reset" id="f-reset">Filter zurücksetzen</button>
        <span class="count" id="count"></span>
      </div>
      </div>
    </div>
    <div class="panel list" id="list"></div>
  `;
  const updateBadge = () => {
    $('#f-badge').textContent = ['set', 'who', 'missingFor'].filter((k) => f[k] !== OV_DEFAULTS[k]).length || '';
  };
  const save = () => { store.set('f:overview', { ...f, q: '' }); updateBadge(); };
  bindToggle();
  updateBadge();
  $('#f-reset').onclick = () => { store.set('f:overview', OV_DEFAULTS); filtersOpen = true; renderOverview(); };
  for (const [id, key] of [['f-set', 'set'], ['f-who', 'who']]) {
    const el = $('#' + id);
    const sync = () => el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === f[key]));
    el.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; f[key] = b.dataset.v; sync(); save(); draw(); };
    sync();
  }
  $('#f-missing').value = f.missingFor;
  $('#f-missing').onchange = (e) => { f.missingFor = e.target.value; save(); draw(); };
  $('#f-sort').value = f.sort;
  $('#f-sort').onchange = (e) => { f.sort = e.target.value; save(); draw(); };
  let t;
  $('#q').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { f.q = e.target.value; draw(); }, 120); };
  $('#list').onclick = (e) => { const r = e.target.closest('.list-row'); if (r) openModal(r.dataset.card); };

  function draw() {
    const q = f.q.trim().toLowerCase();
    const list = sortCards(state.cards.filter((c) => {
      const n = owners(c.id).length;
      if (f.set !== 'all' && c.set !== f.set) return false;
      if (f.who === 'none' && n !== 0) return false;
      if (f.who === 'one' && n !== 1) return false;
      if (f.who === 'some' && n === 0) return false;
      if (f.who === 'every' && n !== PEOPLE.length) return false;
      if (f.missingFor && state.owned[f.missingFor].has(c.id)) return false;
      if (q && !(c.name.toLowerCase().includes(q) || c.nameDe.toLowerCase().includes(q) || String(c.num) === q.replace('#', ''))) return false;
      return true;
    }), f.sort);
    $('#count').textContent = `${list.length} Karten`;
    $('#list').innerHTML = list.length
      ? `<div class="list-head"><span></span><span style="text-align:left">Karte</span>${PEOPLE.map((p) => `<span style="color:${pColor(p.id)}">${p.name[0]}</span>`).join('')}</div>` +
        list.map((c) => `<div class="list-row" data-card="${c.id}">${rowHtml(c)}</div>`).join('')
      : `<p class="empty">Keine Karten für diese Filter.</p>`;
  }
  draw();
}

function rowHtml(c) {
  return `
    <img src="${c.img}" alt="" loading="lazy" decoding="async" width="245" height="342" />
    <div class="t"><b>${esc(c.nameDe)}</b><small>#${c.num} ${SET_SHORT[c.set]} · ${esc(c.name)}${trendOf(c.id) != null ? ` · <b class="price">${priceHtml(c.id)}</b>` : ''}</small></div>
    ${PEOPLE.map((p) => `<span class="cell ${state.owned[p.id].has(c.id) ? 'has' : ''}" style="--c:${pColor(p.id)}" title="${p.name}">${p.name[0]}</span>`).join('')}`;
}

// ======================================================================
// Detail-Modal
// ======================================================================
function openModal(cardId) {
  state.modalCard = cardId;
  renderModal();
  const m = $('#modal');
  // Fokus vorher lösen, sonst springt er beim Schließen auf die Karte zurück (Rahmen)
  if (!m.open) { document.activeElement?.blur(); m.showModal(); }
  modal3d?.wobble();
}
let modal3d = null;
function renderModal() {
  const c = state.byId.get(state.modalCard);
  if (!c) return;
  const s = state.sets.find((x) => x.id === c.set);
  $('#modal').innerHTML = `
    <button class="modal-x" id="modal-x" aria-label="Schließen">✕</button>
    <div class="modal-body">
      ${card3dHtml(c, 'wischen zum Drehen, tippen für Großansicht')}
      <p class="c3d-hint">Wischen zum Drehen · Tippen für groß</p>
      ${scanBannerHtml(c)}
      <div>
        <h3>${esc(c.nameDe)} <small style="color:var(--muted);font-weight:600">· ${esc(c.name)}</small></h3>
        <div class="facts">${s.name} #${c.num}/${s.total} · ${TYPE_DE[c.type] || c.type} · ${RARITY_DE[c.rarity] || c.rarity}</div>
      </div>
      ${(() => {
        const me = current?.person;
        const mine = me && state.owned[me.id].has(c.id);
        const myCond = mine ? condOf(me.id, c.id) : null;
        const toggle = me
          ? `<button class="own-toggle ${mine ? 'has' : ''}" id="own-toggle" style="--c:${pColor(me.id)}" aria-pressed="${mine}">${mine ? `✓ ${me.name} hat sie – entfernen` : `Als „hab ich“ abhaken`}</button>`
          : '';

        // Zustände mit Preis – auf der eigenen Seite zugleich die Zustandsauswahl
        const hasPrice = state.prices[c.id] || state.de[c.id];
        const chips = hasPrice
          ? `<div class="cond-prices" style="--c:${me ? pColor(me.id) : 'var(--text)'}">${CONDITIONS.map((k) => {
              const pf = priceFor(c.id, k.id);
              const price = pf ? `${pf.exact ? '' : '~'}${eur(pf.value)}` : '–';
              const inner = `<b>${k.id}</b><span class="${pf?.exact ? '' : 'est'}">${price}</span>`;
              return mine
                ? `<button class="cond ${myCond === k.id ? 'on' : ''}" data-cond="${k.id}" type="button" title="${k.label}">${inner}</button>`
                : `<div class="cond static" title="${k.label}">${inner}</div>`;
            }).join('')}</div>`
          : '';
        const sp = mine ? shownPrice(c.id, me.id) : null;
        const mineLine = mine
          ? `<p class="line">${myCond ? `Deine Karte (${myCond})` : 'Tippe auf den Zustand deiner Karte – bis dahin gilt Good'}${sp ? `: <b>${sp.exact ? '' : '~'}${eur(sp.value)}</b>` : ''}</p>`
          : hasPrice ? '<p class="line muted">Preise je Zustand, deutsch</p>' : '';

        // Bei den anderen – eine Zeile
        const others = PEOPLE.filter((p) => p.id !== me?.id);
        const have = others.filter((p) => state.owned[p.id].has(c.id));
        const miss = others.filter((p) => !state.owned[p.id].has(c.id));
        const tag = (p) => `<span class="who" style="--c:${pColor(p.id)}">${p.name}${condOf(p.id, c.id) ? ` ${condOf(p.id, c.id)}` : ''}</span>`;
        const othersLine = `<p class="line">${have.length ? `Haben sie: ${have.map(tag).join(' ')}` : ''}${have.length && miss.length ? '<br>' : ''}${miss.length ? `Fehlt noch: ${miss.map((p) => p.name).join(', ')}` : ''}</p>`;

        // Cardmarket kompakt + Links nebeneinander
        const p = state.prices[c.id];
        const cmLine = p ? `<p class="line muted">Cardmarket (alle Sprachen): Trend ${eur(p.trend)} · ab ${eur(p.low)}</p>` : '';
        const ct = state.ctLinks?.[c.id];
        const links = `<div class="links">${c.cm ? `<a class="cm-link" href="${cmUrl(c)}" target="_blank" rel="noopener">Cardmarket ↗</a>` : ''}${ct ? `<a class="cm-link ct-link" href="${esc(ctUrl(ct))}" target="_blank" rel="noopener">CardTrader ↗</a>` : ''}</div>`;
        const note = hasPrice ? '<p class="note">~ = kein deutsches Angebot in diesem Zustand, geschätzt aus Cardmarket</p>' : '';

        return `${toggle}${chips}${mineLine}${othersLine}${cmLine}${links}${note}`;
      })()}
      <button class="close" id="close">Schließen</button>
    </div>`;
  modal3d = mount3d($('#modal .c3d'), { onTap: () => openViewer(c) });
  $('#close').onclick = () => $('#modal').close();
  $('#modal-x').onclick = () => $('#modal').close();
  const again = $('#scan-again');
  if (again) again.onclick = () => $('#scan-input').click();
  const own = $('#own-toggle');
  if (own && current) {
    const me = current.person.id;
    own.onclick = () => setOwned(me, c.id, !state.owned[me].has(c.id));
    $('#modal').querySelectorAll('button.cond[data-cond]').forEach((b) => {
      b.onclick = () => setCondition(me, c.id, condOf(me, c.id) === b.dataset.cond ? null : b.dataset.cond);
    });
  }
}
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') e.target.close(); });
$('#modal').addEventListener('close', () => {
  state.modalCard = null;
  state.scan = null;
  // Fokus-Rahmen auf der zuvor angetippten Karte entfernen
  const blur = () => document.activeElement?.closest?.('.card, .list-row') && document.activeElement.blur();
  blur();
  setTimeout(blur, 0);
});

// ---------- Nach Änderungen gezielt aktualisieren ----------
function refreshCard(cardId) {
  const c = state.byId.get(cardId);
  if (current) {
    const tile = document.querySelector(`.card[data-card="${cardId}"]`);
    if (tile) {
      const mine = state.owned[current.person.id].has(cardId);
      tile.classList.toggle('owned', mine);
      const chk = $('.check', tile);
      chk.setAttribute('aria-pressed', mine);
      chk.setAttribute('aria-label', `${c.nameDe} ${mine ? 'entfernen' : 'abhaken'}`);
      $('.cond-badge', tile).textContent = mine ? condOf(current.person.id, cardId) || '' : '';
      $('.price-line', tile).innerHTML = priceHtml(cardId, current.person.id);
      tile.querySelectorAll('.dot').forEach((d, i) => d.classList.toggle('has', state.owned[PEOPLE[i].id].has(cardId)));
    }
    renderHero();
  }
  const row = document.querySelector(`.list-row[data-card="${cardId}"]`);
  if (row) row.innerHTML = rowHtml(c);
  if (state.modalCard === cardId) renderModal();
}
function refreshAll() {
  const path = location.pathname.toLowerCase();
  if (path === '/' || path === '') return renderHome();
  state.cards.forEach((c) => refreshCard(c.id));
}

// Höhe der Kopfzeile für die klebende Filterleiste
new ResizeObserver(([e]) => document.documentElement.style.setProperty('--topbar-h', e.target.offsetHeight + 'px')).observe($('.topbar'));

// Wenn man zur App zurückkehrt: Daten der anderen neu laden
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible') return;
  try { await loadCollection(); refreshAll(); } catch {}
});

// ======================================================================
// Karte scannen (Foto -> /api/scan -> Detail-Dialog)
// ======================================================================
const CONF_DE = { high: 'sicher erkannt', medium: 'ziemlich sicher', low: 'unsicher – bitte prüfen' };

function scanBannerHtml(c) {
  const sc = state.scan;
  if (!sc || sc.cardId !== c.id) return '';
  const missing = PEOPLE.filter((p) => !state.owned[p.id].has(c.id)).map((p) => p.name);
  return `
    <div class="scan-banner ${sc.confidence}">
      <div class="scan-head"><b>📷 Gescannt</b><span>${CONF_DE[sc.confidence] || ''}</span></div>
      ${sc.seen ? `<p>${esc(sc.seen)}</p>` : ''}
      <p class="scan-missing">${missing.length ? `Fehlt noch bei: <b>${missing.join(', ')}</b>` : 'Haben schon alle vier.'}</p>
      <button class="scan-again" id="scan-again" type="button">Andere Karte scannen</button>
    </div>`;
}

function showScanState(html) {
  const m = $('#modal');
  m.innerHTML = `<button class="modal-x" id="modal-x" aria-label="Schließen">✕</button><div class="modal-body scan-state">${html}</div>`;
  $('#modal-x').onclick = () => m.close();
  const again = $('#scan-again');
  if (again) again.onclick = () => $('#scan-input').click();
  if (!m.open) { document.activeElement?.blur(); m.showModal(); }
}

// Foto verkleinern (lange Kante max. 1280 px) und als JPEG-Base64 liefern
async function shrinkImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Bild konnte nicht gelesen werden'));
      i.src = url;
    });
    const scale = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    // Kleine Version für die Erkennung ohne KI-Dienst
    const small = document.createElement('canvas');
    const s2 = Math.min(1, 400 / Math.max(canvas.width, canvas.height));
    small.width = Math.round(canvas.width * s2);
    small.height = Math.round(canvas.height * s2);
    const sctx = small.getContext('2d', { willReadFrequently: true });
    sctx.drawImage(canvas, 0, 0, small.width, small.height);
    const pixels = sctx.getImageData(0, 0, small.width, small.height);
    return { preview: dataUrl, data: dataUrl.split(',')[1], mediaType: 'image/jpeg', pixels };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Ablauf: Handy-Vergleich zeigt sofort Vorschläge, Gemini markiert im Hintergrund den KI-Treffer
const GEMINI_MAX_MS = 6000;
let scanSeq = 0;

async function scanFile(file) {
  const seq = ++scanSeq;
  showScanState(`<div class="spinner" aria-hidden="true"></div><p class="scan-wait">Karte wird erkannt …</p>`);
  try {
    const { preview, data, mediaType, pixels } = await shrinkImage(file);
    const { localMatch } = await import('/match.js');
    const local = await localMatch(pixels);
    if (seq !== scanSeq) return;
    showPicks(preview, local);
    askGemini(seq, data, mediaType);
  } catch (e) {
    showScanState(`<h3>Scan fehlgeschlagen</h3><p class="note">${esc(e.message)}</p><button class="scan-again" id="scan-again" type="button">Nochmal versuchen</button>`);
  }
}

async function askGemini(seq, data, mediaType) {
  const status = () => (seq === scanSeq ? $('#ai-status') : null);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), GEMINI_MAX_MS);
  let res = null;
  try {
    const r = await fetch('/api/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: data, mediaType }),
      signal: ctrl.signal,
    });
    res = await r.json().catch(() => null);
  } catch {
    res = null;
  } finally {
    clearTimeout(timer);
  }
  const el = status();
  if (!el) return; // Auswahl schon geschlossen oder neuer Scan
  if (!res || res.fallback || !state.byId.has(res.cardId)) {
    el.textContent = res?.fallback && res.reason === 'quota' ? 'KI-Kontingent für heute aufgebraucht.' : '';
    el.classList.add('done');
    return;
  }
  // KI-Treffer markieren bzw. oben ergänzen
  const picks = $('#modal .picks');
  let btn = picks.querySelector(`.pick[data-id="${res.cardId}"]`);
  if (!btn) {
    picks.insertAdjacentHTML('afterbegin', pickHtml(state.byId.get(res.cardId)));
    btn = picks.querySelector(`.pick[data-id="${res.cardId}"]`);
    bindPick(btn);
  } else {
    picks.prepend(btn);
  }
  picks.querySelectorAll('.pick').forEach((b) => b.classList.remove('best'));
  btn.classList.add('best', 'ai');
  btn.dataset.conf = res.confidence;
  btn.dataset.seen = res.seen || '';
  el.textContent = 'KI-Treffer markiert ✓';
  el.classList.add('done');
}

function pickHtml(c) {
  return `<button class="pick" data-id="${c.id}" type="button">
      <img src="${c.img}" alt="" />
      <span><b>${esc(c.nameDe)}</b><small>${SET_SHORT[c.set]} #${c.num}</small></span>
      <em class="ai-badge">KI-Treffer</em>
    </button>`;
}

function bindPick(b) {
  b.onclick = () => {
    const ai = b.classList.contains('ai');
    state.scan = {
      cardId: b.dataset.id,
      confidence: ai ? b.dataset.conf || 'medium' : 'low',
      seen: ai ? b.dataset.seen : 'Auf dem Handy verglichen – bitte prüfen.',
    };
    state.modalCard = b.dataset.id;
    renderModal();
  };
}

function showPicks(preview, { cardFound, top }) {
  const options = top.map(({ id }) => pickHtml(state.byId.get(id))).join('');
  showScanState(`<img class="scan-preview small" src="${preview}" alt="Dein Foto" />
    <h3>Welche Karte ist es?</h3>
    ${cardFound ? '' : '<p class="note">Kartenrand schwer zu erkennen – am besten formatfüllend fotografieren.</p>'}
    <div class="picks">${options}</div>
    <p class="ai-status" id="ai-status"><span class="dot-pulse"></span> KI prüft …</p>
    <button class="scan-again" id="scan-again" type="button">Keine davon – nochmal scannen</button>`);
  const first = $('#modal .pick');
  if (first) first.classList.add('best');
  $('#modal').querySelectorAll('.pick').forEach(bindPick);
}

$('#scan-btn').onclick = () => $('#scan-input').click();
$('#scan-input').onchange = (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (file) scanFile(file);
};

// ---------- Start ----------
(async function init() {
  try {
    const data = await (await fetch('/cards.json')).json();
    state.sets = data.sets;
    state.cards = data.cards;
    data.cards.forEach((c) => state.byId.set(c.id, c));
    await loadCollection();
  } catch (e) {
    $('#app').innerHTML = `<p class="empty">Fehler beim Laden: ${esc(e.message)}</p>`;
    return;
  }
  route();
  loadPrices()
    .then(() => route(true))
    .catch(() => {});
})();
