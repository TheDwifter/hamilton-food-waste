import { prefs } from '../core/prefs.js';
import { afterFirstPaint, nextTask, milestone } from '../core/pace.js';
import { gpuQuiet } from '../core/gpu.js';
import { AREAS, KINDS } from './areas.js';
import { STEPS } from './explainer.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const root = document.documentElement;

const list = $('[data-area-list]'), panel = $('[data-area-panel]');
let current = -1;
window.HamAreas = { get current() { return current; } };
if (list) {
  list.innerHTML = AREAS.map((a, i) => `<li><button type="button" class="area-btn k-${a.kind}" data-area="${i}" aria-pressed="false"><i>${i + 1}</i><span>${a.name}</span></button></li>`).join('');
  list.addEventListener('click', (e) => { const b = e.target.closest('[data-area]'); if (b) openArea(Number(b.dataset.area)); });
}
let viaKeyboard = false;
addEventListener('keydown', () => { viaKeyboard = true; }, true);
addEventListener('pointerdown', () => { viaKeyboard = false; }, true);
function openArea(i) {
  current = i;
  const a = AREAS[i];
  $$('[data-area]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.area) === i)));
  document.body.classList.toggle('in-area', !!a);
  if (panel) panel.hidden = !a;
  if (a) {
    $('[data-area-kind]').textContent = `${String(i + 1).padStart(2, '0')} · ${KINDS[a.kind]}`;
    $('[data-area-name]').textContent = a.name;
    $('[data-area-story]').textContent = a.story;
    $('[data-area-fix]').textContent = a.fix;
    $('[data-area-count]').textContent = `${i + 1} / ${AREAS.length}`;
    panel.scrollTop = 0;
    if (!$('#start').contains(document.activeElement) || document.activeElement?.dataset?.area !== undefined) $('[data-area-back]')?.focus({ preventScroll: true, focusVisible: viaKeyboard });
    if (window.scrollY > 2) window.scrollTo(0, 0);
  } else if (viaKeyboard) $('[data-tour]')?.focus({ preventScroll: true });
  window.dispatchEvent(new CustomEvent('ham:area', { detail: { index: i } }));
}
$('[data-tour]')?.addEventListener('click', () => openArea(0));
list?.addEventListener('pointerover', (e) => { const b = e.target.closest('[data-area]'); window.dispatchEvent(new CustomEvent('ham:hover', { detail: { index: b ? Number(b.dataset.area) : -1 } })); });
list?.addEventListener('pointerleave', () => window.dispatchEvent(new CustomEvent('ham:hover', { detail: { index: -1 } })));
window.addEventListener('ham:hover', (e) => $$('[data-area]').forEach((b) => b.classList.toggle('is-hot', Number(b.dataset.area) === e.detail.index)));
$('[data-area-back]')?.addEventListener('click', () => openArea(-1));
$('[data-area-prev]')?.addEventListener('click', () => openArea((current - 1 + AREAS.length) % AREAS.length));
$('[data-area-next]')?.addEventListener('click', () => openArea((current + 1) % AREAS.length));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && current >= 0) openArea(-1); });
window.addEventListener('ham:pick', (e) => openArea(e.detail.index));

function showView(v) {
  $$('button[data-view]').forEach((x) => x.setAttribute('aria-pressed', String(Number(x.dataset.view) === v)));
  document.body.dataset.view = String(v);
  window.dispatchEvent(new CustomEvent('ham:view', { detail: { view: v } }));
}
$$('button[data-view]').forEach((b) => b.addEventListener('click', () => showView(Number(b.dataset.view))));

const howList = $('[data-how-list]'), howDetails = $('[data-how-details]');
if (howList) howList.innerHTML = STEPS.map((s) => `<li>${s.text}</li>`).join('');
$('[data-how-play]')?.addEventListener('click', async () => {
  for (let i = 0; i < 60 && !window.HamHow?.start && root.dataset['3d'] !== 'off'; i++) await new Promise((r) => setTimeout(r, 250));
  if (window.HamHow?.start) window.HamHow.start();
  else if (howDetails) { howDetails.open = true; howDetails.scrollIntoView({ block: 'center', behavior: prefs.reduced ? 'auto' : 'smooth' }); howDetails.querySelector('summary')?.focus({ preventScroll: true }); }
});

root.classList.add('ham-built');

const textMode = () => { root.dataset['3d'] = 'off'; };
if (!prefs.webgl) textMode();
else load3D().catch((err) => { console.warn('[food-waste] 3D unavailable, switching to the text version', err); textMode(); });

async function load3D() {
  await prefs.ready;
  if (!prefs.webgl) { textMode(); return; }
  await afterFirstPaint();
  await import('three');
  await nextTask();
  const code = import('./world.js');
  await gpuQuiet();
  await code;
  milestone('gpu-free');
  await import('./scene.js');
}
