const chan = typeof MessageChannel === 'function' ? new MessageChannel() : null, queue = [];
if (chan) chan.port1.onmessage = () => queue.shift()?.();

export function nextTask() {
  if (globalThis.scheduler?.postTask) return new Promise((r) => { scheduler.postTask(r, { priority: 'user-visible' }).catch(r); });
  if (chan) return new Promise((r) => { queue.push(r); chan.port2.postMessage(0); });
  return new Promise((r) => setTimeout(r, 0));
}

export function afterFrame(fallback = 80) {
  return new Promise((res) => {
    let done = false;
    const end = () => { if (!done) { done = true; nextTask().then(res); } };
    if (!document.hidden) requestAnimationFrame(end);
    setTimeout(end, fallback);
  });
}

let lastMove = -1e9;
const moved = () => { lastMove = performance.now(); };
for (const ev of ['wheel', 'touchmove', 'scroll', 'keydown', 'pointerdown']) addEventListener(ev, moved, { passive: true, capture: true });
export const quietFor = () => performance.now() - lastMove;
export function whenStill(quiet = 650, most = 8000) {
  const t0 = performance.now();
  return new Promise((res) => {
    const look = () => {
      const now = performance.now();
      if (now - lastMove >= quiet || now - t0 >= most) res();
      else setTimeout(look, Math.min(200, quiet - (now - lastMove) + 10));
    };
    look();
  });
}

const notes = (globalThis.__dcNotes ||= []);
export const note = (what, ms = 0) => { if (notes.length < 500) notes.push([Math.round(performance.now()), ms ? `${what} ${Math.round(ms)} ms` : what]); };

let probeGl = null, probeT = 0;
const PROBE = typeof location !== 'undefined' && /[?&]probe\b/.test(location.search);
const probed = PROBE ? (globalThis.__dcProbe = []) : null;
export const probeOn = PROBE ? (gl) => { probeGl = gl; probeT = performance.now(); } : () => {};
export const probe = PROBE ? (name) => {
  if (!probeGl || probeGl.isContextLost()) return;
  probeGl.finish();
  const n = performance.now();
  if (probed.length < 200000) probed.push([Math.round(n), name, Math.round((n - probeT) * 10) / 10]);
  probeT = n;
} : () => {};

export const milestone = (name) => { try { performance.mark(`dc:${name}`); } catch {  } };

let painted = null;
export function afterFirstPaint() {
  if (!painted && typeof document !== 'undefined' && document.prerendering) {
    painted = new Promise((r) => document.addEventListener('prerenderingchange', r, { once: true })).then(() => { painted = null; return afterFirstPaint(); });
    return painted;
  }
  return (painted ||= new Promise((res) => {
    const go = () => afterFrame(120).then(res);
    if (document.hidden || performance.getEntriesByName?.('first-contentful-paint').length) { go(); return; }
    let done = false, po = null;
    const end = () => { if (done) return; done = true; po?.disconnect(); go(); };
    try {
      po = new PerformanceObserver((l) => { if (l.getEntries().some((e) => e.name === 'first-contentful-paint')) end(); });
      po.observe({ type: 'paint', buffered: true });
    } catch { afterFrame().then(end); }
    setTimeout(end, 1500);
  }));
}

export function createPace(ms = 9, most = ms) {
  let from = performance.now(), away = 0;
  const pace = async () => {
    if (performance.now() - from < pace.ms) return;
    const left = performance.now();
    await nextTask();
    from = performance.now();
    if (most > ms && !hurried) {
      away = away * 0.75 + Math.min(40, from - left) * 0.25;
      pace.ms = Math.min(most, Math.max(ms, away * 2));
    }
  };
  let hurried = false;
  pace.ms = ms;
  pace.due = () => performance.now() - from >= pace.ms;
  pace.reset = () => { from = performance.now(); };
  pace.yield = async () => { await nextTask(); from = performance.now(); };
  pace.hurry = () => { hurried = true; pace.ms = Math.max(pace.ms, 24); };
  return pace;
}
