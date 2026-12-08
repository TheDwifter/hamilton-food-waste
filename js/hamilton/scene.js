import * as THREE from 'three';
import { prefs, local } from '../core/prefs.js';
import { createStage } from '../core/stage.js';
import { createPace, milestone } from '../core/pace.js';
import { prepare } from '../core/prepare.js';
import { release as releaseGpu } from '../core/gpu.js';
import { AREAS } from './areas.js';
import { STEPS, TOTAL_SECS } from './explainer.js';

const t = (s) => s;

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const smooth = (x) => x * x * (3 - 2 * x);
const hero = $('#start');
const canvas = $('#world');
const labelsEl = $('.dio-labels');
const spotsEl = $('[data-spots]');

let world = null, camera = null, heroVisible = true, shadowTick = 0;
const clear = new THREE.Color('#0a0d14');

const stage = createStage(canvas, {
  onFrame: frame,
  onResize: () => fitCamera(),
  background: 0x12110d,
  onGiveUp: withoutThe3D,
});
if (!stage) syncView();
else init();

async function init() {
  milestone('stage');
  const { createHamiltonWorld, PLACES } = await import('./world.js');
  const pace = createPace(10, 26);
  await pace.yield();
  stage.renderer.shadowMap.enabled = stage.cfg.tier === 'high';
  stage.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  stage.renderer.shadowMap.autoUpdate = false;
  world = await createHamiltonWorld({ density: stage.density, pace });
  milestone('world');
  world.places = PLACES;
  camera = new THREE.PerspectiveCamera(30, 1, 1, 3000);
  fitCamera();
  await pace();
  buildLabels(PLACES);
  buildSpots(PLACES);
  buildBeacons(PLACES);
  { const v = Number(document.body.dataset.view) || 0; if (v) setView(v, true); }
  syncView();
  if (area >= 0) { flyToArea(area, true); world.setExplainer(true); }
  initHow();
  await pace();
  camera.position.copy(camPos); camera.lookAt(camLook);
  world.update(0, 0, prefs.reduced);
  await pace();
  if (!(await stage.through(() => prepare({ renderer: stage.renderer, scene: world.scene, camera, pace })))) return;
  await pace.yield();
  if (!(await stage.alive())) return;
  stage.start();
  document.documentElement.classList.add('model-ready');
  milestone('shown');
  setTimeout(releaseGpu, 300);
  if (/[?&]debug\b/.test(location.search)) window.__ham = { get world() { return world; }, get camera() { return camera; }, stage, get area() { return area; } };
}

function withoutThe3D() {
  document.querySelectorAll('.dio-label.is-on, .dio-spot.is-on, .dio-coach.is-on').forEach((el) => el.classList.remove('is-on'));
}

let baseFov = 30;
function fitCamera() {
  if (!camera) return;
  const r = hero.getBoundingClientRect();
  const aspect = Math.max(0.3, r.width / Math.max(1, r.height));
  camera.aspect = aspect;
  const narrow = mqNarrow.matches;
  const W = r.width, H = r.height, top = 64 + 14;
  const copy = hero.querySelector('[data-opening-text]'), title = hero.querySelector('#start-title');
  let L = 16, R = W - 16, T = top, B = Math.min(H, innerHeight) - 36;
  if (narrow || innerWidth / Math.max(1, innerHeight) < 1) {
    T = top + 64;
    const tt = title ? title.getBoundingClientRect().top - r.top : H * 0.5;
    B = Math.max(top + 160, tt - 14);
  } else if (copy) {
    const cr = copy.getBoundingClientRect();
    L = cr.right - r.left + 24; R = W - 44;
    if (R - L < W * 0.4) { L = 24; B = Math.max(top + 200, cr.top - r.top - 14); }
  }
  const rw = Math.max(80, R - L), rh = Math.max(80, B - T);
  fitCam.position.copy(camPos); fitCam.lookAt(camLook); fitCam.updateMatrixWorld();
  let tx0 = Infinity, tx1 = -Infinity, ty0 = Infinity, ty1 = -Infinity;
  for (const x of [-236, 236]) for (const y of [0, 38]) for (const z of [-122, 156]) {
    fitV.set(x, y, z).applyMatrix4(fitCam.matrixWorldInverse);
    const tx = fitV.x / -fitV.z, ty = fitV.y / -fitV.z;
    tx0 = Math.min(tx0, tx); tx1 = Math.max(tx1, tx); ty0 = Math.min(ty0, ty); ty1 = Math.max(ty1, ty);
  }
  const s = Math.min(rw / (tx1 - tx0), rh / (ty1 - ty0)) * (narrow || aspect < 1 ? 0.97 : 1.1);
  baseFov = THREE.MathUtils.radToDeg(2 * Math.atan(H / 2 / s));
  const x0 = (L + R) / 2 - ((tx0 + tx1) / 2) * s, y0 = (T + B) / 2 + ((ty0 + ty1) / 2) * s;
  ovOff.set(W / 2 - x0, H / 2 - y0);
  areaOff.set(0, 0);
  if (!narrow && aspect >= 1) {
    const pr = hero.querySelector('[data-area-panel]'), lr = hero.querySelector('[data-area-list]');
    const pl = pr && !pr.hidden ? pr.getBoundingClientRect().left - r.left : W - 420, ll = lr ? Math.min(W * 0.3, lr.getBoundingClientRect().right - r.left) : 0;
    areaOff.set(W / 2 - (Math.max(0, ll) + pl) / 2, 0);
  } else {
    areaOff.set(0, H / 2 - (top + innerHeight * 0.54) / 2 + 30);
  }
  camera.updateProjectionMatrix();
}
const truck = 0, lift = 0, ZERO2 = new THREE.Vector2();
const fitCam = new THREE.PerspectiveCamera(), fitV = new THREE.Vector3();
const ovOff = new THREE.Vector2(), areaOff = new THREE.Vector2(), off = new THREE.Vector2(), offT = new THREE.Vector2(9e9, 0);

new IntersectionObserver((en) => { heroVisible = en.some((e) => e.isIntersecting); }, { threshold: 0 }).observe(hero);

let view = 0;
function setView(v, instant = false) {
  view = v;
  world?.setState(v >= 1 ? 1 : 0, instant);
  world?.setProposal(v === 2, instant);
  document.body.classList.toggle('show-proposal', v === 2);
  document.body.dataset.view = String(v);
  syncView();
}
function syncView() {
  $$('button[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.view) === view)));
  document.body.removeAttribute('aria-pressed');
  $$('[data-compare]').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.compare === 'proposal') === (view === 2))));
}
window.addEventListener('ham:view', (e) => setView(e.detail.view));

let labels = [];
function buildLabels(P) {
  const defs = [
    [world.paths.toLandfill.getPoint(0.5), 'unsold food, to the landfill', 'today', 'warn'],
    ['bridge', 'no link to the food bank', 0, 'gap'],
    ['stores', 'no one counts what is thrown out here', 1, 'warn', -8],
    ['landfill', 'still-edible food ends up here', 1, 'warn'],
    ['foodbank', 'food bank use up about 50% since 2021', 1, 'warn', 26],
    ['bridge', 'the missing middle layer', 1, 'gap'],
    ['bridge', 'incentives + the middle layer', 2, 'good', -22],
    [world.paths.toBank.getPoint(0.82), 'rerouted, and counted', 2, 'good'],
    ['foodbank', 'the gap between incomes and costs remains', 2, 'note', 50],
  ];
  labelsEl.innerHTML = '';
  labels = defs.map(([key, text, state, kind = '', dy = 0]) => {
    const el = document.createElement('span');
    el.className = `dio-label ${kind ? `dio-label--${kind}` : ''}`;
    el.textContent = t(text);
    labelsEl.appendChild(el);
    return { el, p: (typeof key === 'string' ? P[key] : key).clone(), state, dy };
  });
}
let spots = [];
function buildSpots(P) {
  if (!spotsEl) return;
  spotsEl.innerHTML = '';
  spotsEl.removeAttribute('aria-hidden');
  spots = AREAS.map((a, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = `dio-spot k-${a.kind}`; b.tabIndex = -1;
    b.innerHTML = `<i>${i + 1}</i><span>${t(a.name)}</span>`;
    b.addEventListener('click', () => window.dispatchEvent(new CustomEvent('ham:pick', { detail: { index: i } })));
    b.addEventListener('pointerenter', () => window.dispatchEvent(new CustomEvent('ham:hover', { detail: { index: i } })));
    b.addEventListener('pointerleave', () => window.dispatchEvent(new CustomEvent('ham:hover', { detail: { index: -1 } })));
    spotsEl.appendChild(b);
    const p = P[a.place].clone(); if (a.id === 'limits') p.x += 14;
    return { el: b, p };
  });
  if (!local.get(COACH_KEY, false)) {
    coach = document.createElement('div');
    coach.className = 'dio-coach';
    coach.innerHTML = `<i aria-hidden="true"></i><b>${t(matchMedia('(pointer: coarse)').matches ? 'Tap any numbered place to stand in it' : 'Click any numbered place to stand in it')}</b>`;
    spotsEl.appendChild(coach);
  }
}
const COACH_KEY = 'hamilton-food.coached';
let coach = null, hot = -1;
window.addEventListener('ham:hover', (e) => { hot = e.detail.index; spots.forEach((S, i) => S.el.classList.toggle('is-hot', i === hot)); });

const KIND_COLOR = { source: '#f0a24a', policy: '#c4b5fd', end: '#e06a5a', people: '#8fd3ff', gap: '#b8e26b', limit: '#d9d4c6' };
let beacons = null;
function buildBeacons(P) {
  beacons = new THREE.Group();
  const colGeo = new THREE.CylinderGeometry(0.4, 2.4, 64, 20, 1, true).translate(0, 32, 0);
  const ringGeo = new THREE.RingGeometry(0.82, 1, 56).rotateX(-Math.PI / 2);
  const vert = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
  beacons.userData.items = AREAS.map((a, i) => {
    const u = { uColor: { value: new THREE.Color(KIND_COLOR[a.kind]) }, uA: { value: 0 } };
    const mk = (frag) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const col = new THREE.Mesh(colGeo, mk('uniform vec3 uColor; uniform float uA; varying vec2 vUv; void main(){ gl_FragColor = vec4(uColor, pow(1.0 - vUv.y, 2.2) * uA); }'));
    const ringMat = new THREE.MeshBasicMaterial({ color: KIND_COLOR[a.kind], transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
    const ring = new THREE.Mesh(ringGeo, ringMat), ripple = new THREE.Mesh(ringGeo, ringMat.clone());
    const p = P[a.place].clone(); if (a.id === 'limits') p.x += 14;
    const g = new THREE.Group(); g.position.set(p.x, 0.5, p.z);
    ring.scale.setScalar(9); g.add(col, ring, ripple);
    beacons.add(g);
    return { u, ring, ripple, ph: i * 0.37 };
  });
  world.scene.add(beacons);
}
function updateBeacons(time, reduced) {
  if (!beacons) return;
  beacons.visible = area < 0 && !flight && (!how.on || camera.position.y > 80);
  if (!beacons.visible) return;
  beacons.userData.items.forEach((b, i) => {
    const on = i === hot ? 1 : 0, k = reduced ? 0.4 : (time * 0.45 + b.ph) % 1;
    const rest = how.on ? 0.25 : 1;
    b.u.uA.value += (((0.2 + (reduced ? 0 : 0.06 * Math.sin(time * 2 + i))) * rest + on * (how.on ? 0.85 : 0.5)) - b.u.uA.value) * 0.15;
    b.ring.material.opacity = (0.55 * rest) + on * 0.45;
    b.ripple.scale.setScalar(9 + k * (how.on && on ? 16 : 9)); b.ripple.material.opacity = (1 - k) * (0.5 * rest + on * 0.5);
  });
}
const v = new THREE.Vector3();
const textBlock = $('.opening__text');
function placeOverlays(rect) {
  const overview = area < 0 && !flight && !how.on;
  const tb = textBlock.getBoundingClientRect();
  const taken = [];
  for (const S of spots) {
    S.el.classList.toggle('is-on', overview);
    if (!overview) continue;
    v.copy(S.p).project(camera);
    const x = (v.x + 1) / 2 * rect.width, y = (1 - v.y) / 2 * rect.height;
    S.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    taken.push([x - 28, y - 28, x + 28, y + 28]);
  }
  const shown = [];
  for (const L of labels) {
    const show = overview && (L.state === 'today' ? view < 2 : view === L.state);
    L.el.classList.toggle('is-on', show);
    if (!show) continue;
    v.copy(L.p).project(camera);
    shown.push({ L, ax: (v.x + 1) / 2 * rect.width, ay: (1 - v.y) / 2 * rect.height, w: L.w || (L.w = L.el.offsetWidth), h: L.h || (L.h = L.el.offsetHeight) });
  }
  if (shown.length) {
    shown.sort((a, b) => a.ax - b.ax);
    const top = Math.min(...shown.map((s) => s.ay), ...taken.map((b) => b[1]));
    const minX = 8, maxX = rect.width - 8, gap = 10;
    let row = 0, cursor = minX;
    for (const s of shown) {
      let x0 = Math.max(cursor, s.ax - s.w / 2);
      if (x0 + s.w > maxX && cursor > minX) { row++; cursor = minX; x0 = Math.max(cursor, s.ax - s.w / 2); }
      x0 = Math.min(x0, maxX - s.w);
      s.x = x0 + s.w / 2; s.row = row; cursor = x0 + s.w + gap;
    }
    const base = Math.max(66 + row * 30, top - 30);
    for (const s of shown) {
      s.y = base - s.row * (s.h + 10);
      s.L.el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -100%)`;
      const lx = s.ax - s.x, ly = s.ay - s.y;
      s.L.el.style.setProperty('--lead', `${Math.max(8, Math.hypot(lx, ly) - 4).toFixed(0)}px`);
      s.L.el.style.setProperty('--lead-a', `${(Math.atan2(lx, ly) * -180 / Math.PI).toFixed(1)}deg`);
      const gx = rect.left + s.x, gy = rect.top + s.y;
      s.L.el.classList.toggle('is-under', gx + s.w / 2 > tb.left && gx - s.w / 2 < tb.right && gy > tb.top - 6 && gy - 22 < tb.bottom);
    }
  }
  if (coach) coach.classList.toggle('is-on', overview);
}

const gaze = { yaw: 0, pitch: 0, tyaw: 0, tpitch: 0 };
{
  let drag = null;
  hero.addEventListener('pointerdown', (e) => {
    if (area < 0 || flight || how.on || e.button !== 0 || e.target.closest('button, a, input, .area-panel, .opening__text, .guide')) return;
    drag = { x: e.clientX, y: e.clientY, yaw: gaze.tyaw, pitch: gaze.tpitch };
    hero.classList.add('is-looking');
    try { hero.setPointerCapture(e.pointerId); } catch {  }
  });
  hero.addEventListener('pointermove', (e) => {
    if (!drag) return;
    gaze.tyaw = drag.yaw + (e.clientX - drag.x) * 0.0042;
    gaze.tpitch = Math.max(-0.55, Math.min(0.6, drag.pitch + (e.clientY - drag.y) * 0.003));
  });
  const end = () => { drag = null; hero.classList.remove('is-looking'); };
  hero.addEventListener('pointerup', end); hero.addEventListener('pointercancel', end);
  window.addEventListener('keydown', (e) => {
    if (area < 0 || !/^Arrow(Left|Right)$/.test(e.key) || e.target.closest?.('input, textarea, [contenteditable]') || !e.shiftKey) return;
    gaze.tyaw += e.key === 'ArrowLeft' ? 0.3 : -0.3;
  });
}
let area = window.HamAreas?.current ?? -1, flight = null;
const curPos = new THREE.Vector3(), curLook = new THREE.Vector3(), aPos = new THREE.Vector3(), aLook = new THREE.Vector3();
let curFov = 30;
window.addEventListener('ham:area', (e) => {
  if (how.on && e.detail.index >= 0) stopHow(false, true);
  area = e.detail.index;
  gaze.yaw = gaze.pitch = gaze.tyaw = gaze.tpitch = 0;
  world?.setExplainer(area >= 0 || how.on);
  if (area >= 0 && coach) { coach.remove(); coach = null; local.set(COACH_KEY, true); }
  if (camera) { fitCamera(); flyToArea(area); }
});
function flyToArea(i, instant = false) {
  const to = i >= 0 ? { pos: new THREE.Vector3(...AREAS[i].cam.pos), look: new THREE.Vector3(...AREAS[i].cam.look), fov: camera.aspect < 0.8 ? 78 : 60 } : null;
  flight = { t: instant || prefs.reduced ? 1 : 0, from: { pos: curPos.clone(), look: curLook.clone(), fov: curFov }, to };
}

const HOW_KEY = 'hamilton-food.howSeen';
const how = { on: false, playing: false, i: 0, t: 0, from: null, counted: 0, truckAt: null };
const howBar = $('[data-how-bar]'), howCap = $('[data-how-cap]'), howCount = $('[data-how-count]'), howFill = $('[data-how-fill]'), howProg = $('[data-how-progress]');
const howCounter = $('[data-how-counter]'), howN = $('[data-how-n]'), howToggle = $('[data-how="toggle"]'), howPlay = $('[data-how-play]');
const hv = new THREE.Vector3(), hv2 = new THREE.Vector3();
const BAG = {
  store: new THREE.Vector3(60, 3, -27), roof: new THREE.Vector3(60, 22, -42), bin: new THREE.Vector3(52.5, 3.6, -57),
  gate: new THREE.Vector3(158, 6, 64), bankDoor: new THREE.Vector3(-55, 2.4, 85),
};
function initHow() {
  if (!howBar || !howPlay) return;
  window.HamHow = { start: startHow, get on() { return how.on; }, get step() { return how.i; }, get t() { return how.t; }, get playing() { return how.playing; } };
  if (!local.get(HOW_KEY, false)) howPlay.classList.add('is-new');
  $('[data-how="toggle"]').addEventListener('click', () => setHowPlaying(!how.playing));
  $('[data-how="prev"]').addEventListener('click', () => goStep(Math.max(0, how.i - 1)));
  $('[data-how="next"]').addEventListener('click', () => (how.i >= STEPS.length - 1 ? stopHow(true) : goStep(how.i + 1)));
  $('[data-how="skip"]').addEventListener('click', () => stopHow(false));
  howBar.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') { goStep(Math.max(0, how.i - 1)); e.preventDefault(); }
    if (e.key === 'ArrowRight') { how.i >= STEPS.length - 1 ? stopHow(true) : goStep(how.i + 1); e.preventDefault(); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && how.on) stopHow(false); });
}
function setHowPlaying(v) {
  how.playing = v;
  howToggle.textContent = t(v ? 'Pause' : 'Play');
  howToggle.setAttribute('aria-pressed', String(!v));
}
function startHow() {
  if (how.on || !world) return;
  if (area >= 0) window.dispatchEvent(new CustomEvent('ham:pick', { detail: { index: -1 } }));
  flight = null;
  how.on = true;
  local.set(HOW_KEY, true); howPlay.classList.remove('is-new');
  document.body.classList.add('in-how');
  world.setExplainer(true);
  howBar.hidden = false;
  setHowPlaying(true);
  goStep(0);
  howToggle.focus({ preventScroll: true });
  if (hero.getBoundingClientRect().top < -40) window.scrollTo(0, 0);
}
function goStep(i) {
  const s = STEPS[i];
  how.i = i; how.t = 0; how.counted = 0; how.truckAt = null;
  how.from = { pos: curPos.clone(), look: curLook.clone(), fov: curFov };
  if (view !== s.view) setView(s.view);
  howCap.textContent = t(s.text);
  howCount.textContent = `${i + 1} / ${STEPS.length}`;
  howCounter.hidden = !s.count; howN.textContent = '0';
  hot = AREAS.findIndex((a) => a.id === s.place);
  spots.forEach((S, k) => S.el.classList.toggle('is-hot', k === hot));
  if (s.bag !== 'truck') world.setTourTruck(null);
}
function stopHow(finished, quiet = false) {
  if (!how.on) return;
  how.on = false; how.playing = false;
  world.setBag(null); world.setTourTruck(null); world.setExplainer(area >= 0);
  document.body.classList.remove('in-how');
  howBar.hidden = true;
  hot = -1; spots.forEach((S) => S.el.classList.remove('is-hot'));
  if (!quiet) { flight = { t: prefs.reduced ? 1 : 0, from: { pos: curPos.clone(), look: curLook.clone(), fov: curFov }, to: null }; howPlay.focus({ preventScroll: true }); }
}
function frameHow(dt, time, reduced) {
  const s = STEPS[how.i];
  if (how.playing && !document.hidden) how.t += dt;
  const u = clamp01(how.t / s.secs);
  let bagAt = null, bagScale = 1, lookAt = hv2.set(...s.cam.look);
  const leg = (from, to, lift, k) => hv.lerpVectors(from, to, k).setY(hv.y + Math.sin(Math.PI * k) * lift);
  const bob = reduced ? 0 : Math.sin(time * 3) * 0.6;
  if (s.bag === 'atStore') bagAt = hv.copy(BAG.store).setY(BAG.store.y + 4 + bob);
  else if (s.bag === 'toDumpster') {
    const k = reduced ? 1 : smooth(clamp01((how.t - 0.9) / (s.secs - 2)));
    bagAt = k < 0.5 ? leg(BAG.store, BAG.roof, 6, k * 2) : leg(BAG.roof, BAG.bin, 4, k * 2 - 1);
  } else if (s.bag === 'inDumpster') bagAt = hv.copy(BAG.bin);
  else if (s.bag === 'truck') {
    const f = reduced ? 1 : smooth(clamp01((how.t - 0.6) / (s.secs - 1.8)));
    const tp = world.setTourTruck(f);
    how.truckAt = tp;
    const tip = clamp01((how.t - (s.secs - 1.1)) / 0.9);
    bagAt = tip > 0 ? leg(BAG.gate, world.places.landfill, 10, smooth(tip)) : hv.copy(tp).setY(7);
    bagScale = 1 - 0.6 * tip;
    lookAt = hv2.copy(tp).lerp(hv2.clone().set(...s.cam.look), 0.45);
  } else if (s.bag === 'toBank') {
    const k = reduced ? 1 : smooth(clamp01((how.t - 0.8) / (s.secs - 2.4)));
    bagAt = world.paths.toBank.getPoint(k, hv);
    if (k >= 1 && !how.counted) { how.counted = 1; howN.textContent = '1'; howCounter.classList.remove('is-tick'); void howCounter.offsetWidth; howCounter.classList.add('is-tick'); }
  } else if (s.bag === 'atBank') bagAt = hv.copy(BAG.bankDoor).setY(BAG.bankDoor.y + 3 + bob);
  world.setBag(bagAt, bagScale);
  const k = reduced ? 1 : smooth(clamp01(how.t / 1.4));
  curPos.set(...s.cam.pos); if (!reduced) curPos.x += Math.sin(time * 0.25) * 2;
  curPos.lerpVectors(how.from.pos, curPos, k);
  curLook.lerpVectors(how.from.look, lookAt, k);
  const done = STEPS.slice(0, how.i).reduce((n, x) => n + x.secs, 0) + Math.min(how.t, s.secs);
  const pct = Math.round((done / TOTAL_SECS) * 100);
  if (howProg.getAttribute('aria-valuenow') !== String(pct)) { howProg.setAttribute('aria-valuenow', String(pct)); howFill.style.transform = `scaleX(${(done / TOTAL_SECS).toFixed(4)})`; }
  if (u >= 1) { if (how.i >= STEPS.length - 1) stopHow(true); else goStep(how.i + 1); }
  return how.from.fov + ((camera.aspect < 0.8 ? 46 : 34) - how.from.fov) * k;
}
const clamp01 = (x) => Math.min(1, Math.max(0, x));

let camPos = new THREE.Vector3(-40, 350, 560), camLook = new THREE.Vector3(0, 0, 24);
const mqNarrow = matchMedia('(max-width: 900px)');
const setFraming = () => {
  if (mqNarrow.matches) { camPos = new THREE.Vector3(-20, 520, 520); camLook = new THREE.Vector3(0, 0, 20); }
  else { camPos = new THREE.Vector3(-40, 470, 410); camLook = new THREE.Vector3(0, 0, 16); }
  fitCamera();
};
setFraming(); mqNarrow.addEventListener?.('change', setFraming);
function frame(dt, time, renderer) {
  if (!world) return;
  const reduced = prefs.reduced;
  renderer.setClearColor(clear);
  renderer.clear();
  world.setCameraHeight?.(camera.position.y);
  world.update(dt, time, reduced);
  updateBeacons(time, reduced);
  if (renderer.shadowMap.enabled && (shadowTick++ & 3) === 0) renderer.shadowMap.needsUpdate = true;
  if (how.on && !heroVisible) stopHow(false, true);
  if (heroVisible) {
    const rect = hero.getBoundingClientRect();
    const cr = canvas.getBoundingClientRect();
    if (rect.bottom > 0 && rect.top < cr.height) {
      const sway = reduced ? 0 : Math.sin(time * 0.12) * 0.06;
      aPos.set(camPos.x * Math.cos(sway) - camPos.z * Math.sin(sway), camPos.y, camPos.z * Math.cos(sway) + camPos.x * Math.sin(sway));
      aLook.copy(camLook);
      { const sh = truck * camPos.distanceTo(camLook); aPos.x -= sh; aLook.x -= sh; aLook.z += lift; }
      let fov = baseFov;
      if (how.on) fov = frameHow(dt, time, reduced);
      else if (flight) {
        flight.t = Math.min(1, flight.t + dt / 1.5);
        const k = smooth(flight.t);
        const toPos = flight.to ? flight.to.pos : aPos, toLook = flight.to ? flight.to.look : aLook, toFov = flight.to ? flight.to.fov : baseFov;
        curPos.lerpVectors(flight.from.pos, toPos, k);
        curPos.y += Math.sin(Math.PI * k) * (flight.to ? 14 : 8);
        curLook.lerpVectors(flight.from.look, toLook, k);
        fov = flight.from.fov + (toFov - flight.from.fov) * k;
        if (flight.t >= 1) flight = null;
      } else if (area >= 0) {
        const a = AREAS[area];
        curPos.set(...a.cam.pos); curLook.set(...a.cam.look);
        if (!reduced) curLook.x += Math.sin(time * 0.3) * 0.8;
        const ge = 1 - Math.exp(-dt * 8);
        gaze.yaw += (gaze.tyaw - gaze.yaw) * ge; gaze.pitch += (gaze.tpitch - gaze.pitch) * ge;
        if (gaze.yaw || gaze.pitch) {
          const dx = curLook.x - curPos.x, dy = curLook.y - curPos.y, dz = curLook.z - curPos.z, len = Math.hypot(dx, dy, dz);
          const yaw = Math.atan2(dx, dz) + gaze.yaw, pitch = Math.max(-1.2, Math.min(1.2, Math.asin(dy / len) + gaze.pitch));
          curLook.set(curPos.x + Math.sin(yaw) * Math.cos(pitch) * len, curPos.y + Math.sin(pitch) * len, curPos.z + Math.cos(yaw) * Math.cos(pitch) * len);
        }
        fov = camera.aspect < 0.8 ? 78 : 60;
      } else { curPos.copy(aPos); curLook.copy(aLook); }
      curFov = fov;
      camera.position.copy(curPos);
      camera.lookAt(curLook);
      const aspect = rect.width / Math.max(1, rect.height);
      if (Math.abs(aspect - camera.aspect) > 0.01) fitCamera();
      {
        const tgt = how.on ? ZERO2 : (area >= 0 || flight?.to) ? areaOff : ovOff;
        if (offT.x === 9e9) off.copy(tgt); else off.lerp(tgt, 1 - Math.exp(-dt * 3.5));
        offT.set(0, 0);
        if (!camera.view || Math.abs(camera.view.offsetX - off.x) > 0.05 || Math.abs(camera.view.offsetY - off.y) > 0.05 || camera.view.fullWidth !== rect.width || camera.view.fullHeight !== rect.height) {
          camera.setViewOffset(rect.width, rect.height, off.x, off.y, rect.width, rect.height);
        }
      }
      if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
      const x = rect.left - cr.left, y = cr.bottom - rect.bottom;
      renderer.autoClear = false;
      renderer.setViewport(x, y, rect.width, rect.height); renderer.setScissor(x, y, rect.width, rect.height); renderer.setScissorTest(true);
      renderer.render(world.scene, camera);
      renderer.setScissorTest(false); renderer.setViewport(0, 0, cr.width, cr.height);
      renderer.autoClear = true;
      placeOverlays(rect);
    }
  }
}
