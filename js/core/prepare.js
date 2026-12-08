import * as THREE from 'three';
import { nextTask, afterFrame, milestone, note, whenStill, probe } from './pace.js';
import { gpuQuiet, gpuCaughtUp } from './gpu.js';

const LAYER = 31;
const BATCH = 24, BATCH_VERTS = 160000;

const kindOf = (o) => `${o.isInstancedMesh ? `i${o.instanceColor ? 'c' : ''}` : o.isSkinnedMesh ? 's' : o.isPoints ? 'p' : o.isLine ? 'l' : o.isSprite ? 'x' : 'm'}${o.receiveShadow ? 'r' : ''}`;

export function singlePass(root) {
  root.traverse((o) => {
    for (const m of [].concat(o.material || [])) if (m.transparent && !m.depthWrite && m.side === THREE.DoubleSide && m.blending === THREE.AdditiveBlending && !m.alphaTest) m.forceSinglePass = true;
  });
}

function drawablesOf(root) {
  const list = [];
  root.traverse((o) => { if ((o.isMesh || o.isLine || o.isPoints || o.isSprite) && o.material) list.push(o); });
  return list;
}

const handed = new WeakMap();

async function handOver(renderer, scene, camera, list, pace, oneAtATime = false, still = null, check = null) {
  const context = renderer.properties;
  if (!handed.has(context)) handed.set(context, new WeakMap());
  const seen = handed.get(context);
  for (const o of list) {
    let fresh = false;
    const kind = kindOf(o);
    for (const m of [].concat(o.material)) {
      if (!seen.has(m)) seen.set(m, new Set());
      if (!seen.get(m).has(kind)) { seen.get(m).add(kind); fresh = true; }
    }
    if (!fresh) continue;
    if (pace.due()) await pace();
    if (renderer.getContext().isContextLost()) { handed.delete(context); return; }
    if (check) check();
    if (still) { await still(); pace.reset(); }
    const had = renderer.info.programs.length, t0 = performance.now();
    probe('idle');
    renderer.compile(o, camera, scene);
    probe('handover');
    if (performance.now() - t0 > 30) note(`handing over ${o.name || o.material.type}`, performance.now() - t0);
    if (oneAtATime && renderer.info.programs.length > had) {
      const fresh = renderer.info.programs.slice(had), t1 = performance.now();
      while (fresh.some((p) => p.program && !p.isReady()) && performance.now() - t1 < 8000) {
        await new Promise((r) => setTimeout(r, 10));
        if (renderer.getContext().isContextLost()) { handed.delete(context); return; }
      }
      if (performance.now() - t1 > 60) note(`compiling ${o.name || o.material.type}`, performance.now() - t1);
      await afterFrame();
      pace.reset();
    }
  }
}

export async function precompile({ renderer, scene, camera, pace, root = scene }) {
  singlePass(root);
  try { await handOver(renderer, scene, camera, drawablesOf(root), pace); }
  catch (e) { if (!renderer.getContext().isContextLost()) throw e; }
}

async function compile(renderer, scene, camera, list, pace, oneAtATime, still = null, check = null) {
  await handOver(renderer, scene, camera, list, pace, oneAtATime, still, check);
  const t0 = performance.now();
  let left = renderer.info.programs.slice();
  while (left.length && performance.now() - t0 < 10000) {
    left = left.filter((p) => p.program && !p.isReady());
    if (renderer.getContext().isContextLost()) return;
    if (check) check();
    if (left.length) { await new Promise((r) => setTimeout(r, 12)); pace.reset(); }
  }
  milestone('linked');
  await upload(renderer, list, pace, check);
  milestone('textures');
  let since = -1;
  for (const p of renderer.info.programs.slice()) {
    if (p.__asked || !p.program) continue;
    if (check) check();
    if (since < 0 || performance.now() - since > 6) {
      await nextTask();
      await gpuQuiet(250);
      pace.reset(); since = performance.now();
    }
    const gl = renderer.getContext();
    if (gl.isContextLost()) return;
    const checks = renderer.debug.checkShaderErrors;
    renderer.debug.checkShaderErrors = checks && gl.getProgramParameter(p.program, gl.LINK_STATUS) === false;
    probe('idle');
    try { p.getUniforms(); p.getAttributes(); } finally { renderer.debug.checkShaderErrors = checks; }
    probe('ask');
    p.__asked = true;
  }
}

async function upload(renderer, list, pace, check = null) {
  const textures = new Set();
  for (const o of list) {
    for (const m of [].concat(o.material)) {
      for (const k of ['map', 'emissiveMap', 'alphaMap']) if (m[k]?.isTexture && !m[k].isRenderTargetTexture) textures.add(m[k]);
      for (const u of Object.values(m.uniforms || {})) {
        const v = u?.value;
        if (v?.isTexture && !v.isRenderTargetTexture && !v.isFramebufferTexture) textures.add(v);
      }
    }
  }
  if (!textures.size) return;
  const gl = renderer.getContext();
  await gpuQuiet(250); pace.reset();
  for (const t of textures) {
    if (gl.isContextLost()) return;
    if (check) check();
    if (t.image && !(t.image.complete === false)) {
      const t0 = performance.now();
      probe('idle');
      try { renderer.initTexture(t); } catch {  }
      probe('texture');
      if (performance.now() - t0 > 30) note(`texture ${t.image.width}x${t.image.height} to the card`, performance.now() - t0);
    }
    if (pace.due()) { gl.flush(); await pace(); }
  }
}

const scissor = new THREE.Vector4();
function drawOnce(renderer, scene, camera, batch, lights, { clear }) {
  const undo = [], shown = [], empty = [];
  for (const o of batch) {
    undo.push(o, o.frustumCulled);
    o.frustumCulled = false; o.layers.enable(LAYER);
    const g = o.geometry;
    if (g?.isInstancedBufferGeometry && g.instanceCount === 0) { g.instanceCount = 1; empty.push(g); }
    for (let p = o; p; p = p.parent) if (!p.visible) { p.visible = true; shown.push(p); }
  }
  for (const l of lights) l.layers.enable(LAYER);
  const mask = camera.layers.mask, test = renderer.getScissorTest(), auto = renderer.autoClear;
  renderer.getScissor(scissor);
  if (renderer.shadowMap.enabled) renderer.shadowMap.needsUpdate = true;
  camera.layers.set(LAYER);
  renderer.setScissorTest(true); renderer.setScissor(0, 0, 2, 2);
  try { renderer.render(scene, camera); }
  finally {
    camera.layers.mask = mask;
    renderer.setScissor(scissor); renderer.setScissorTest(test);
    renderer.autoClear = auto;
    for (const l of lights) l.layers.disable(LAYER);
    for (let i = 0; i < undo.length; i += 2) { undo[i].frustumCulled = undo[i + 1]; undo[i].layers.disable(LAYER); }
    for (const o of shown) o.visible = false;
    for (const g of empty) g.instanceCount = 0;
    if (clear) renderer.clear();
  }
}

export async function prepare({ renderer, scene, camera, root = scene, pace, inFrame = null, only = null, patient = false, still = null, few = false, check = null }) {
  if (patient) {
    const waitStill = () => whenStill(900, 2500);
    return prepare({ renderer, scene, camera, root, pace, inFrame: inFrame && (async (fn) => { await waitStill(); return inFrame(fn); }), only, still: waitStill, few: true, check });
  }
  const gl = renderer.getContext();
  let list = drawablesOf(root);
  if (only) list = list.filter(only);
  singlePass(root);
  const began = performance.now();
  await compile(renderer, scene, camera, list, pace, !!inFrame, still, check);
  note(`made ready: ${root.name || 'scene'}, ${list.length} things, shaders`, performance.now() - began);
  milestone('programs');
  for (const o of list) {
    if (o.isInstancedMesh && !o.boundingSphere) o.computeBoundingSphere();
    else if (o.geometry && !o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    if (pace.due()) await pace();
  }
  const lights = [];
  scene.traverse((o) => { if (o.isLight) lights.push(o); });
  for (let i = 0; i < list.length;) {
    if (gl.isContextLost()) return;
    if (check) check();
    const batch = [];
    let verts = 0;
    const most = few ? 6 : BATCH;
    while (i < list.length && batch.length < most && (!batch.length || verts < BATCH_VERTS)) {
      const o = list[i++];
      batch.push(o);
      verts += o.geometry?.attributes.position?.count || 0;
    }
    const t0 = performance.now();
    if (inFrame) await inFrame(() => drawOnce(renderer, scene, camera, batch, lights, { clear: false }));
    else drawOnce(renderer, scene, camera, batch, lights, { clear: true });
    await gpuCaughtUp(gl, window.__dcDoor && !document.documentElement.classList.contains('world-ready') ? 60 : 900);
    if (performance.now() - t0 > 80) note(`first draws of ${batch.length} from ${batch[0].name || batch[0].material.type}`, performance.now() - t0);
    pace.reset();
  }
  await nextTask();
}
