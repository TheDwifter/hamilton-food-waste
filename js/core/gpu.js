import { nextTask } from './pace.js';

const WORKER = `let gl = null;
onmessage = (e) => {
  const id = e.data.id;
  if (e.data.ask === 'who') {
    let renderer = '', ok = false;
    try {
      const c = new OffscreenCanvas(1, 1), o = { powerPreference: 'high-performance', antialias: false, depth: false };
      gl = c.getContext('webgl2', o) || c.getContext('webgl', o);
      if (gl) {
        ok = true;
        const x = gl.getExtension('WEBGL_debug_renderer_info');
        if (x) renderer = String(gl.getParameter(x.UNMASKED_RENDERER_WEBGL) || '');
      }
    } catch (err) { ok = false; }
    postMessage({ id, ok, renderer });
  } else {
    try { gl && gl.getError(); } catch (err) { /* the context went */ }
    postMessage({ id });
  }
};`;

let worker = null, dead = false, seq = 0, who = null;
const waiting = new Map();

function ask(what, ms) {
  if (dead) return Promise.resolve(null);
  if (!worker) {
    try {
      if (typeof Worker !== 'function' || typeof OffscreenCanvas !== 'function') { dead = true; return Promise.resolve(null); }
      const url = URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' }));
      worker = new Worker(url);
      worker.onmessage = (e) => { const f = waiting.get(e.data.id); waiting.delete(e.data.id); f?.(e.data); };
      worker.onerror = () => { release(); };
    } catch { dead = true; worker = null; return Promise.resolve(null); }
  }
  const id = ++seq;
  return new Promise((res) => {
    const to = setTimeout(() => { waiting.delete(id); res(null); }, ms);
    waiting.set(id, (m) => { clearTimeout(to); res(m); });
    worker.postMessage({ id, ask: what });
  });
}

export function whoIsIt() {
  return (who ||= ask('who', 3000).then((a) => (a?.ok ? a : null)));
}

export async function gpuQuiet(limit = 500) {
  if (!(await whoIsIt()) || dead) return;
  const t = performance.now();
  if (!(await ask('ping', limit))) return;
  if (performance.now() - t > 70) await ask('ping', limit);
}

export function release() {
  dead = true;
  worker?.terminate(); worker = null;
  for (const f of waiting.values()) f(null);
  waiting.clear();
}

export async function gpuCaughtUp(gl, limit = globalThis.__dcDoor && !document.documentElement.classList.contains('world-ready') ? 60 : 900) {
  if (!gl.fenceSync || gl.isContextLost()) return;
  const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!f) return;
  gl.flush();
  const t0 = performance.now();
  for (let i = 0; performance.now() - t0 < limit; i++) {
    if (i < 3) await nextTask(); else await new Promise((r) => setTimeout(r, 4));
    if (gl.isContextLost() || gl.getSyncParameter(f, gl.SYNC_STATUS) === gl.SIGNALED) break;
  }
  gl.deleteSync(f);
}
