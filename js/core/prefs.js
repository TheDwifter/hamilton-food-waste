import { whoIsIt } from './gpu.js';
import { afterFirstPaint } from './pace.js';

const KEY = 'hamilton-food.prefs.v1', TIER_KEY = 'hamilton-food.tier.v1', RESET_KEY = 'hamilton-food.gpu-resets.v1';
const RESET_MEMORY = 3 * 24 * 3600 * 1000;

function safe(storage) {
  return {
    get(k, d = null) {
      try { const v = storage().getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; }
    },
    set(k, v) { try { storage().setItem(k, JSON.stringify(v)); } catch {  } },
    remove(k) { try { storage().removeItem(k); } catch { } },
  };
}
export const local = safe(() => window.localStorage);
export const session = safe(() => window.sessionStorage);

const html = document.documentElement;
const CALM = matchMedia('(prefers-reduced-motion: reduce)');
const listeners = new Set();
const saved = local.get(KEY, {}) || {};
const state = {
  quality: saved.quality || 'auto',
  motion: saved.motion || 'auto',
  sound: !!saved.sound,
};

let detected = null, guessed = null, builtIn = false;
export const BUILT_IN = /Intel(\(R\))? (HD|UHD|Iris)|Intel(\(R\))? (Arc(\(TM\))? )?Graphics|Radeon(\(TM\))? (Vega \d+ )?Graphics|Radeon(\(TM\))? (Vega \d+|\d{3}M)\b/i;
export function builtInGraphics() { return builtIn; }

function resetsSeen() {
  const r = local.get(RESET_KEY, null);
  return r && Date.now() - r.t < RESET_MEMORY ? r.n : 0;
}
let resets = resetsSeen();
export function noteReset() {
  local.set(RESET_KEY, { n: resetsSeen() + 1, t: Date.now() });
}
function autoTier() {
  const t = detectTier();
  if (t === 'off' || resets >= 3) return 'off';
  if (resets) return 'low';
  return t === 'high' && builtIn ? 'medium' : t;
}

function tierFor(renderer) {
  const mem = navigator.deviceMemory || 4;
  const cores = navigator.hardwareConcurrency || 4;
  const coarse = matchMedia('(pointer: coarse)').matches;
  const small = coarse && Math.min(screen.width || 9999, screen.height || 9999) < 820;
  const software = /SwiftShader|llvmpipe|Software|Basic Render/i.test(renderer);
  const weakGpu = /Mali-[GT]\d{2}\b|Mali-4|Adreno \(TM\) [3-5]\d\d|PowerVR|Intel\(R\) HD Graphics [2-5]\d{2,3}\b/i.test(renderer);
  if (software || mem <= 2 || cores <= 2 || weakGpu) return 'low';
  if (coarse || small || mem <= 4) return 'medium';
  return 'high';
}
export function detectTier() {
  return detected || (guessed ||= tierFor(''));
}

const signature = () => `${navigator.userAgent}|${navigator.hardwareConcurrency}|${navigator.deviceMemory}|${screen.width}x${screen.height}`;

function knownTier() {
  if (/[?&]no3d\b/.test(location.search)) return 'off';
  if (!window.WebGL2RenderingContext) return 'off';
  const known = local.get(TIER_KEY, null);
  if (known && known.sig === signature() && typeof known.builtIn === 'boolean' && ['high', 'medium', 'low'].includes(known.tier)) { builtIn = known.builtIn; return known.tier; }
  return null;
}

function askHere() {
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    const gl = c.getContext('webgl2', { powerPreference: 'high-performance' }) || c.getContext('webgl');
    if (!gl) return null;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : '';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { renderer };
  } catch { return null; }
}

async function findOut() {
  let who = await whoIsIt();
  if (!who) { await afterFirstPaint(); who = askHere(); }
  if (who) {
    detected = tierFor(who.renderer);
    builtIn = BUILT_IN.test(who.renderer);
    local.set(TIER_KEY, { sig: signature(), tier: detected, builtIn });
  } else detected = 'off';
  if (html.dataset.tier === prefs.tier) return;
  apply();
  listeners.forEach((fn) => fn({ ...state, tier: prefs.tier, reduced: prefs.reduced }, { tier: detected }));
}

export const prefs = {
  get quality() { return state.quality; },
  get motion() { return state.motion; },
  get sound() { return state.sound; },
  get tier() { return state.quality === 'auto' ? autoTier() : (state.quality === 'off' || detectTier() !== 'off' ? state.quality : 'off'); },
  get reduced() {
    if (state.motion === 'reduced') return true;
    if (state.motion === 'full') return false;
    return CALM.matches;
  },
  get webgl() { return this.tier !== 'off'; },
  ready: null,
  set(patch) {
    if ('quality' in patch) { local.remove(RESET_KEY); resets = 0; }
    Object.assign(state, patch);
    local.set(KEY, { ...state });
    apply();
    listeners.forEach((fn) => fn({ ...state, tier: this.tier, reduced: this.reduced }, patch));
  },
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};

export function apply() {
  html.dataset.tier = prefs.tier;
  html.dataset['3d'] = prefs.webgl ? 'on' : 'off';
  html.dataset.motion = prefs.reduced ? 'reduced' : 'full';
}

export function tierConfig(tier = prefs.tier) {
  const dpr = window.devicePixelRatio || 1;
  switch (tier) {
    case 'high': return { tier, dpr: Math.min(dpr, 1.75), density: 1, antialias: true, fpsCap: 0 };
    case 'medium': return { tier, dpr: Math.min(dpr, 1.5), density: 0.62, antialias: dpr < 1.5, fpsCap: builtIn ? 30 : matchMedia('(pointer: coarse)').matches ? 60 : 0 };
    case 'low': return { tier, dpr: 1, density: 0.36, antialias: false, fpsCap: 30 };
    default: return { tier: 'off', dpr: 1, density: 0, antialias: false, fpsCap: 0 };
  }
}

CALM.addEventListener?.('change', () => {
  apply();
  listeners.forEach((fn) => fn({ ...state, tier: prefs.tier, reduced: prefs.reduced }, { motion: state.motion }));
});

detected = knownTier();
apply();
prefs.ready = detected || state.quality === 'off'
  ? Promise.resolve()
  : findOut().catch((e) => { console.warn('[prefs] the graphics card could not be asked', e); detected = detectTier(); });
