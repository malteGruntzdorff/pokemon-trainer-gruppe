// Drehbare 3D-Karte, Großansicht und Animation für neue Karten
const TYPE_COLOR = {
  Grass: '#5fc24d', Fire: '#ff7a2f', Water: '#3fa4ff', Lightning: '#ffd22e', Psychic: '#c065e8',
  Fighting: '#d8743c', Colorless: '#e9e2d0', Trainer: '#8fa3b8', Energy: '#ffe08a',
};
export const typeColor = (c) => TYPE_COLOR[c.type] || '#ffd22e';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const EDGES = [-2, -1, 0, 1, 2]; // gestapelte Ebenen = sichtbare Kartendicke
const BACK = `<svg viewBox="0 0 100 100" aria-hidden="true">
  <circle cx="50" cy="50" r="46" fill="#f7f5ef"/><path d="M4 50a46 46 0 0 1 92 0z" fill="#e3350d"/>
  <circle cx="50" cy="50" r="46" fill="none" stroke="#14213f" stroke-width="7"/>
  <path d="M4 50h30M66 50h30" stroke="#14213f" stroke-width="7"/>
  <circle cx="50" cy="50" r="14" fill="#f7f5ef" stroke="#14213f" stroke-width="7"/></svg>`;

export function card3dHtml(c, label) {
  return `<div class="c3d ${c.rarity === 'Rare Holo' ? 'is-holo' : ''}" role="button" tabindex="0" aria-label="${esc(c.nameDe)}: ${label}">
    <div class="c3d-body">
      ${EDGES.map((z) => `<i class="c3d-edge" style="transform:translateZ(${z}px)"></i>`).join('')}
      <div class="c3d-face c3d-back">${BACK}</div>
      <div class="c3d-face c3d-front"><img src="${c.imgL}" alt="" draggable="false" /><i class="c3d-foil"></i><i class="c3d-glare"></i></div>
    </div>
  </div>`;
}

// Macht eine Karte drehbar. Beim Loslassen federt sie zur nächsten Seite (vorne/hinten).
export function mount3d(el, { onTap } = {}) {
  let rx = 0, ry = 0, vx = 0, vy = 0, targetY = 0;
  let drag = null, frame = 0, last = 0;

  const draw = () => {
    const a = ((((ry + 180) % 360) + 360) % 360) - 180; // -180…180, 0 = Vorderseite
    el.style.setProperty('--rx', `${rx.toFixed(2)}deg`);
    el.style.setProperty('--ry', `${ry.toFixed(2)}deg`);
    el.style.setProperty('--gx', `${(50 + a * 1.3).toFixed(1)}%`);
    el.style.setProperty('--gy', `${(35 + rx * 1.5).toFixed(1)}%`);
    el.style.setProperty('--tilt', Math.min(1, (Math.abs(a) + Math.abs(rx)) / 35).toFixed(3));
  };
  const stop = () => { cancelAnimationFrame(frame); frame = 0; };
  const settle = () => {
    stop();
    if (reducedMotion()) { rx = 0; ry = targetY; vx = vy = 0; return draw(); }
    last = performance.now();
    const step = (now) => {
      const dt = clamp((now - last) / 1000, 0.001, 0.032);
      last = now;
      vx += (-90 * rx - 11 * vx) * dt;
      vy += (90 * (targetY - ry) - 11 * vy) * dt;
      rx += vx * dt;
      ry += vy * dt;
      if (Math.abs(rx) + Math.abs(targetY - ry) < 0.1 && Math.abs(vx) + Math.abs(vy) < 1) {
        rx = 0; ry = targetY; vx = vy = 0; frame = 0;
        return draw();
      }
      draw();
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  };
  const flip = (dir = 1) => { targetY = (Math.round(targetY / 180) + dir) * 180; settle(); };

  el.addEventListener('pointerdown', (e) => {
    if (drag || e.button) return;
    stop();
    vx = vy = 0;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, start: e.timeStamp, moved: 0 };
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerId !== drag?.id) return;
    if (!e.buttons) return release(e); // Loslassen verpasst (z. B. außerhalb des Fensters)
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    const dt = Math.max(0.008, (e.timeStamp - drag.t) / 1000);
    drag.moved += Math.abs(dx) + Math.abs(dy);
    ry += dx * 0.6;
    rx = clamp(rx - dy * 0.4, -50, 50);
    vy = clamp(vy * 0.4 + ((dx * 0.6) / dt) * 0.6, -1400, 1400);
    Object.assign(drag, { x: e.clientX, y: e.clientY, t: e.timeStamp });
    draw();
  });
  const release = (e) => {
    if (e.pointerId !== drag?.id) return;
    const { moved, start, t } = drag;
    drag = null;
    if (e.type === 'pointerup' && moved < 8 && e.timeStamp - start < 400) {
      settle();
      return onTap ? onTap() : flip();
    }
    if (e.timeStamp - t > 80) vy = 0; // vor dem Loslassen angehalten: kein Schwung
    targetY = Math.round((ry + vy * 0.18) / 180) * 180;
    settle();
  };
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('lostpointercapture', release);
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onTap ? onTap() : flip(); }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); flip(e.key === 'ArrowLeft' ? -1 : 1); }
  });
  draw();

  return {
    // Kurzes Anschwenken als Hinweis, dass man die Karte drehen kann
    wobble() { if (!reducedMotion()) { ry = targetY - 32; settle(); } },
    set(deg) { stop(); rx = vx = vy = 0; ry = targetY = deg; draw(); },
    spin(from, to, ms) {
      stop();
      const t0 = performance.now();
      const step = (now) => {
        const p = clamp((now - t0) / ms, 0, 1);
        ry = targetY = from + (to - from) * (1 - (1 - p) ** 3);
        draw();
        frame = p < 1 ? requestAnimationFrame(step) : 0;
      };
      frame = requestAnimationFrame(step);
    },
  };
}

// Funken, die von der Mitte des Elements wegfliegen
function burst(host, color, count, dist) {
  const box = document.createElement('div');
  box.className = 'burst';
  host.append(box);
  const runs = Array.from({ length: count }, (_, i) => {
    const s = document.createElement('i');
    const size = 4 + Math.random() * 7;
    s.style.cssText = `width:${size}px;height:${size}px;background:${i % 3 ? color : '#fff'}`;
    box.append(s);
    const a = (i / count) * Math.PI * 2 + Math.random() * 0.5;
    const d = dist * (0.55 + Math.random() * 0.6);
    const x = Math.cos(a) * d, y = Math.sin(a) * d;
    return s.animate(
      [
        { transform: 'translate(-50%, -50%) scale(1.2)', opacity: 1 },
        { transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y}px)) scale(1)`, opacity: 1, offset: 0.6 },
        { transform: `translate(calc(-50% + ${x * 1.15}px), calc(-50% + ${y * 1.15 + 24}px)) scale(0)`, opacity: 0 },
      ],
      { duration: 700 + Math.random() * 500, easing: 'cubic-bezier(.15,.7,.3,1)', fill: 'both' },
    ).finished;
  });
  Promise.allSettled(runs).then(() => box.remove());
}

// Abhaken im Raster: Karte dreht sich an Ort und Stelle und bekommt Farbe
export function celebrateTile(tile, c) {
  if (!tile || reducedMotion()) return;
  const gray = 'grayscale(1) contrast(.9)';
  const color = 'grayscale(0) contrast(1)';
  tile.classList.add('unlocking');
  tile.querySelector('.img').animate(
    [
      { transform: 'perspective(700px) rotateY(0) scale(1)', filter: gray, opacity: 0.45, easing: 'ease-in' },
      { transform: 'perspective(700px) rotateY(90deg) scale(1.1)', filter: gray, opacity: 0.8, offset: 0.35 },
      { transform: 'perspective(700px) rotateY(-90deg) scale(1.1)', filter: color, opacity: 1, offset: 0.35, easing: 'ease-out' },
      { transform: 'perspective(700px) rotateY(14deg) scale(1.12)', filter: color, opacity: 1, offset: 0.75, easing: 'ease-in-out' },
      { transform: 'perspective(700px) rotateY(0) scale(1)', filter: color, opacity: 1 },
    ],
    { duration: 750 },
  ).finished.catch(() => {}).then(() => tile.classList.remove('unlocking'));
  setTimeout(() => burst(tile.querySelector('.img').parentElement, typeColor(c), 16, tile.offsetWidth * 0.75), 280);
}

// ---------- Großansicht ----------
const viewer = document.getElementById('viewer');
let onViewerClose = null;
viewer.addEventListener('close', () => {
  viewer.innerHTML = '';
  onViewerClose?.();
  onViewerClose = null;
});
export const closeViewer = () => viewer.open && viewer.close();

function showViewer(c, cls, body) {
  closeViewer();
  viewer.className = `viewer ${cls}`;
  viewer.style.setProperty('--glow', typeColor(c));
  viewer.innerHTML = body;
  viewer.showModal();
  viewer.querySelectorAll('[data-close]').forEach((b) => (b.onclick = closeViewer));
  return mount3d(viewer.querySelector('.c3d'));
}

export function openViewer(c) {
  const card = showViewer(c, '', `
    <button class="modal-x" data-close aria-label="Schließen">✕</button>
    <div class="viewer-stage">${card3dHtml(c, 'wischen zum Drehen, tippen zum Umdrehen')}</div>
    <p class="viewer-hint">Wischen zum Drehen · Tippen zum Umdrehen</p>`);
  viewer.onclick = (e) => { if (!e.target.closest('.c3d')) closeViewer(); };
  card.wobble();
}

// Große Enthüllung; das Promise endet, wenn die Ansicht geschlossen wird
export function revealCard(c, subtitle) {
  if (reducedMotion()) return Promise.resolve();
  const card = showViewer(c, 'reveal', `
    <div class="reveal-rays" aria-hidden="true"></div>
    <div class="viewer-stage">${card3dHtml(c, 'wischen zum Drehen, tippen zum Umdrehen')}</div>
    <div class="reveal-flash" aria-hidden="true"></div>
    <div class="reveal-text"><small>Neue Karte!</small><b>${esc(c.nameDe)}</b><span>${esc(subtitle)}</span>
      <button class="reveal-next" data-close type="button">Weiter</button></div>`);
  const closed = new Promise((r) => (onViewerClose = r));
  const stage = viewer.querySelector('.viewer-stage');
  let done = false;
  const finish = () => {
    if (done || !stage.isConnected) return;
    done = true;
    viewer.classList.add('done');
    burst(stage, typeColor(c), 42, Math.min(innerWidth, 620) * 0.55);
  };
  // Tippen: während der Animation überspringen, danach neben der Karte schließen
  viewer.onclick = (e) => {
    if (!done) { stage.getAnimations().forEach((a) => a.cancel()); card.set(0); finish(); } else if (!e.target.closest('.c3d')) closeViewer();
  };

  (async () => {
    card.set(180);
    stage.animate(
      [
        { transform: 'translateY(40vh) scale(.3)', opacity: 0, easing: 'cubic-bezier(.2,.9,.3,1.15)' },
        { transform: 'translateY(0) scale(.82)', opacity: 1, offset: 0.5 },
        ...[-2, 2.5, -3, 3.5, -4, 4].map((r, i) => ({ transform: `translateY(0) scale(.8) rotate(${r}deg)`, opacity: 1, offset: 0.58 + i * 0.065 })),
        { transform: 'translateY(0) scale(.76)', opacity: 1 },
      ],
      { duration: 1050, fill: 'forwards' },
    );
    await wait(1050);
    if (done || !stage.isConnected) return;
    stage.animate(
      [{ transform: 'scale(.76)' }, { transform: 'scale(1.12)', offset: 0.55 }, { transform: 'scale(1)' }],
      { duration: 1000, easing: 'ease-out' },
    );
    stage.getAnimations()[0]?.cancel();
    card.spin(180, 1080, 1000);
    await wait(620);
    finish();
  })();
  return closed;
}
