import * as THREE from 'three';
import { prefs, tierConfig, noteReset } from './prefs.js';
import { note, probe, probeOn, quietFor } from './pace.js';

export function warmUp(renderer, scene, camera) {
  const hidden = [];
  scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
  try { renderer.compile(scene, camera); } catch (e) { console.warn('[stage] warm-up skipped', e); }
  finally { for (const o of hidden) o.visible = false; }
  const textures = new Set();
  scene.traverse((o) => {
    for (const m of [].concat(o.material || [])) {
      for (const k of ['map', 'emissiveMap', 'alphaMap']) if (m[k]?.isTexture) textures.add(m[k]);
      for (const u of Object.values(m.uniforms || {})) if (u?.value?.isTexture) textures.add(u.value);
    }
  });
  const list = [...textures];
  const next = () => { const t = list.shift(); if (!t) return; try { renderer.initTexture(t); } catch {  } whenIdle(next, 800); };
  whenIdle(next, 800);
}

export const whenIdle = (fn, timeout = 2000) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout }) : setTimeout(fn, 200));

export function createStage(canvas, { onFrame, onResize, onDensity, onGiveUp, background = 0x04070f } = {}) {
  if (!prefs.webgl) return null;
  const cfg = tierConfig();
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: cfg.antialias, powerPreference: 'high-performance', alpha: false, stencil: false });
  } catch (e) {
    console.warn('[stage] WebGL unavailable, falling back to text mode', e);
    document.documentElement.dataset['3d'] = 'off';
    return null;
  }
  renderer.setClearColor(background, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  let dpr = cfg.dpr;
  renderer.setPixelRatio(dpr);

  let w = 0, h = 0;
  const resize = () => {
    const nw = canvas.clientWidth || window.innerWidth, nh = canvas.clientHeight || window.innerHeight;
    if (nw === w && nh === h) return;
    w = nw; h = nh;
    renderer.setSize(w, h, false);
    onResize?.(w, h);
  };
  resize();
  window.addEventListener('resize', resize);

  const clock = new THREE.Clock();
  let raf = 0, running = false, last = 0, time = 0, paused = false;
  const docEl = document.documentElement;
  const minDelta = cfg.fpsCap ? 1000 / cfg.fpsCap - 2 : 0;
  const atStart = [];
  let blank = false, gone = false, lost = false, waiters = [];
  let acc = 0, frames = 0, slowStreak = 0, warm = 0, density = cfg.density, born = 0, crawl = 0, crawlAt = 0, due = 0;
  let reframe = false, turned = false;
  const steady = /[?&]steady\b/.test(location.search);

  const frame = (now) => {
    raf = requestAnimationFrame(frame);
    if (paused || docEl.classList.contains('pack-open')) { clock.getDelta(); due = 0; return; }
    if (minDelta && now - last < minDelta) return;
    const dt = Math.min(0.1, clock.getDelta());
    last = now;
    time += dt;
    if (reframe) { reframe = false; renderer.setPixelRatio(dpr); w = 0; resize(); }
    const f0 = performance.now();
    probe('between');
    if (atStart.length) {
      const job = atStart.shift();
      try { job.fn(); job.ok(); } catch (e) { job.no(e); }
      probe('prep');
    }
    const f1 = performance.now();
    onFrame?.(dt, time, renderer);
    if (performance.now() - f0 > 100) note(`long frame: prepared ${Math.round(f1 - f0)} ms, drew`, performance.now() - f1);
    if (blank && !lost && !renderer.getContext().isContextLost()) { blank = false; canvas.style.visibility = ''; }
    if (!born) born = now;
    if (docEl.classList.contains('is-turning')) { turned = true; return; }
    if (turned) { turned = false; crawl = 0; acc = 0; frames = 0; slowStreak = 0; due = 0; born = now - 1000; warm = Math.min(warm, 1); }
    const quiet = quietFor() >= 700;
    crawl = dt >= 0.1 && now - born > 4000 ? crawl + 1 : 0;
    if (crawl === 1) crawlAt = now;
    if (crawl >= 8 && !steady && (quiet || now - crawlAt >= 6000)) {
      crawl = 0; acc = 0; frames = 0; slowStreak = 0; due = 0;
      if (post) dropPost();
      if (dpr > 0.5) { dpr = Math.max(0.5, dpr * 0.6); reframe = true; }
      else if (density > 0.2) { density = Math.max(0.2, density * 0.7); onDensity?.(density); }
    }
    warm += dt;
    if (warm > 4 && !prefs.reduced && !steady) {
      acc += dt; frames++;
      if (acc > 2) {
        const avg = acc / frames;
        acc = 0; frames = 0;
        if (avg > (cfg.fpsCap ? 1 / (cfg.fpsCap * 0.8) : 1 / 45)) slowStreak++; else slowStreak = Math.max(0, slowStreak - 1);
        if (slowStreak < 2) due = 0; else if (!due) due = now;
      }
      if (due && (quiet || now - due >= 6000)) {
        due = 0; slowStreak = 0; acc = 0; frames = 0;
        if (post) {
          dropPost();
        } else if (dpr > 0.8) {
          dpr = Math.max(0.75, dpr - 0.25);
          reframe = true;
        } else if (density > 0.25) {
          density = Math.max(0.2, density * 0.7);
          onDensity?.(density);
        }
      }
    } else due = 0;
  };

  const post = null, dropPost = () => {};

  const stage = {
    renderer, cfg, THREE,
    render(scene, camera) { renderer.render(scene, camera); },
    get width() { return w; }, get height() { return h; },
    get density() { return density; },
    start() { if (running) return; running = true; clock.getDelta(); probeOn(renderer.getContext()); raf = requestAnimationFrame(frame); },
    inFrame(fn) { return gone ? Promise.reject(new Error('the 3D is off')) : new Promise((ok, no) => { atStart.push({ fn, ok, no }); }); },
    alive() {
      if (gone || (!lost && !renderer.getContext().isContextLost())) return Promise.resolve(!gone);
      return new Promise((r) => waiters.push(r));
    },
    async through(job) {
      for (;;) {
        if (!(await stage.alive())) return false;
        const was = losses;
        try { await job(); } catch (e) { if (gone) return false; if (was === losses && !renderer.getContext().isContextLost()) { console.warn('[stage] made ready on first draw instead', e); return true; } }
        if (was === losses && !renderer.getContext().isContextLost()) return !gone;
      }
    },
    stop() { running = false; cancelAnimationFrame(raf); },
    pause(v) { paused = v; if (!v) clock.getDelta(); },
    step(n = 1, dt = 1 / 60) { for (let i = 0; i < n; i++) { time += dt; onFrame?.(dt, time, renderer); } },
  };

  document.addEventListener('visibilitychange', () => { if (document.hidden) stage.pause(true); else stage.pause(false); });
  let losses = 0, waiting = 0, wasRunning = false;
  const answer = (ok) => { const w = waiters; waiters = []; w.forEach((r) => r(ok)); };
  const giveUp = () => {
    if (gone) return;
    gone = true;
    clearTimeout(waiting);
    stage.stop();
    document.documentElement.dataset['3d'] = 'off';
    atStart.splice(0).forEach((j) => j.no(new Error('the 3D is off')));
    answer(false);
    try { onGiveUp?.(); } catch (err) { console.warn('[stage] text mode incomplete', err); }
  };
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    noteReset();
    wasRunning ||= running;
    stage.stop();
    lost = true;
    blank = true; canvas.style.visibility = 'hidden';
    if (++losses > 2) { giveUp(); return; }
    clearTimeout(waiting); waiting = setTimeout(giveUp, 6000);
  });
  canvas.addEventListener('webglcontextrestored', () => {
    if (gone || losses > 2) return;
    clearTimeout(waiting);
    lost = false;
    document.documentElement.dataset['3d'] = 'on';
    dropPost();
    setTimeout(() => {
      dpr = Math.max(0.6, Math.min(dpr, 1) * 0.8); renderer.setPixelRatio(dpr); w = 0; resize();
      crawl = 0; born = 0; warm = 0; due = 0; slowStreak = 0; acc = 0; frames = 0;
      answer(true);
      if (wasRunning) stage.start();
    }, 0);
  });
  return stage;
}
