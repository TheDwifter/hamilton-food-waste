import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

export function rgb(c) {
  const h = typeof c === 'number' ? c : parseInt(String(c).replace('#', ''), 16);
  return [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
}

export function paint(geo, color, emit = 0, part = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (!g.attributes.normal) g.computeVertexNormals();
  const n = g.attributes.position.count;
  const [r, gg, b] = rgb(color);
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = r; col[i * 3 + 1] = gg; col[i * 3 + 2] = b; }
  g.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aEmit', new THREE.BufferAttribute(new Float32Array(n).fill(emit), 1));
  g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(n).fill(part), 1));
  return g;
}

export function place(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  if (rx) geo.rotateX(rx);
  if (ry) geo.rotateY(ry);
  if (rz) geo.rotateZ(rz);
  geo.translate(x, y, z);
  return geo;
}

const KEEP = ['position', 'normal', 'aCol', 'aEmit', 'aPart', 'aU'];
export function merge(list) {
  const geos = list.filter(Boolean).map((g0) => {
    const g = g0.index ? g0.toNonIndexed() : g0;
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.aCol) paint(g, 0xffffff);
    const n = g.attributes.position.count;
    if (!g.attributes.aU) g.setAttribute('aU', new THREE.BufferAttribute(new Float32Array(n), 1));
    for (const k of Object.keys(g.attributes)) if (!KEEP.includes(k)) g.deleteAttribute(k);
    return g;
  });
  return mergeGeometries(geos, false);
}

export function roundRect(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  r = Math.min(r, w / 2, h / 2);
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

export function roundedBox(w, h, d, r = 0.05, seg = 2) {
  r = Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3);
  const g = new THREE.ExtrudeGeometry(roundRect(w - 2 * r, h - 2 * r, r * 0.5), {
    depth: d - 2 * r, bevelEnabled: true, bevelSize: r, bevelThickness: r, bevelSegments: seg, curveSegments: 4,
  });
  g.translate(0, 0, -(d - 2 * r) / 2);
  return g;
}

export function extrudeX(shape, len, bevel = 0) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: len, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: 8 });
  g.rotateY(-Math.PI / 2);
  g.translate(len / 2, 0, 0);
  return g;
}

export function extrudeUp(shape, h, bevel = 0) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: 10 });
  g.rotateX(-Math.PI / 2);
  return g;
}

export function block(x0, y0, z0, x1, y1, z1) {
  const g = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return g;
}

export function gableRoof(len, span, rise, overhang = 0.6, thick = 0.25, gableOverhang = 0.5) {
  const hw = span / 2 + overhang;
  const slope = rise / (span / 2);
  const drop = overhang * slope;
  const s = new THREE.Shape();
  s.moveTo(-hw, -drop);
  s.lineTo(0, rise);
  s.lineTo(hw, -drop);
  s.lineTo(hw, -drop - thick);
  s.lineTo(0, rise - thick * Math.sqrt(1 + slope * slope));
  s.lineTo(-hw, -drop - thick);
  s.lineTo(-hw, -drop);
  return extrudeX(s, len + gableOverhang * 2);
}

export function loft(xs, profile, shapeFn) {
  const pos = [], nor = [];
  const rings = xs.map((x) => profile.map(([px, py]) => { const [y, z] = shapeFn ? shapeFn(x, px, py) : [py, px]; return new THREE.Vector3(x, y, z); }));
  const P = profile.length;
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < P; j++) {
      const a = rings[i][j], b = rings[i][(j + 1) % P], c = rings[i + 1][(j + 1) % P], d = rings[i + 1][j];
      pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const cap = (ring, flip) => {
    const pts2 = ring.map((p) => new THREE.Vector2(p.z, p.y));
    const tris = THREE.ShapeUtils.triangulateShape(pts2, []);
    const cp = [];
    tris.forEach(([a, b, c]) => { const A = ring[a], B = ring[b], C = ring[c]; if (flip) cp.push(A.x, A.y, A.z, C.x, C.y, C.z, B.x, B.y, B.z); else cp.push(A.x, A.y, A.z, B.x, B.y, B.z, C.x, C.y, C.z); });
    const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3)); cg.computeVertexNormals();
    return cg;
  };
  return mergeGeometries([g, cap(rings[0], false), cap(rings[rings.length - 1], true)], false);
}

export function sweep(curve, profile, { closed = false, segLen = 4, u0 = 0, u1 = 1, colors = null, emits = null } = {}) {
  const L = curve.getLength() * (u1 - u0);
  const n = Math.max(2, Math.round(L / segLen));
  const frames = framesAlong(curve, n, closed, u0, u1);
  const P = profile.length;
  const tris = closed ? [] : THREE.ShapeUtils.triangulateShape(profile.map(([x, y]) => new THREE.Vector2(x, y)), []);
  const total = P * n * 6 + tris.length * 6;
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3);
  const emi = new Float32Array(total), au = new Float32Array(total);
  let v = 0;
  const put = (f, q, nx, ny, nz, c, e) => {
    const k = v * 3;
    pos[k] = f.p.x + f.side.x * q[0] + f.up.x * q[1]; pos[k + 1] = f.p.y + f.side.y * q[0] + f.up.y * q[1]; pos[k + 2] = f.p.z + f.side.z * q[0] + f.up.z * q[1];
    nor[k] = nx; nor[k + 1] = ny; nor[k + 2] = nz;
    col[k] = c[0]; col[k + 1] = c[1]; col[k + 2] = c[2];
    emi[v] = e; au[v] = f.u;
    v++;
  };
  for (let j = 0; j < P; j++) {
    const a = profile[j], b = profile[(j + 1) % P];
    const ex = b[0] - a[0], ey = b[1] - a[1], el = Math.hypot(ex, ey) || 1;
    const e0 = ey / el, e1 = -ex / el;
    const c = colors ? rgb(colors[j] ?? colors[0]) : [1, 1, 1];
    const e = emits ? (emits[j] ?? 0) : 0;
    let f0 = frames[0], x0 = f0.side.x * e0 + f0.up.x * e1, y0 = f0.side.y * e0 + f0.up.y * e1, z0 = f0.side.z * e0 + f0.up.z * e1;
    for (let i = 0; i < n; i++) {
      const f1 = frames[i + 1];
      const x1 = f1.side.x * e0 + f1.up.x * e1, y1 = f1.side.y * e0 + f1.up.y * e1, z1 = f1.side.z * e0 + f1.up.z * e1;
      put(f0, a, x0, y0, z0, c, e); put(f1, b, x1, y1, z1, c, e); put(f0, b, x0, y0, z0, c, e);
      put(f0, a, x0, y0, z0, c, e); put(f1, a, x1, y1, z1, c, e); put(f1, b, x1, y1, z1, c, e);
      f0 = f1; x0 = x1; y0 = y1; z0 = z1;
    }
  }
  if (!closed) {
    const c = colors ? rgb(colors[0]) : [1, 1, 1];
    [[frames[0], -1], [frames[n], 1]].forEach(([f, s]) => {
      const t = new THREE.Vector3().crossVectors(f.up, f.side).multiplyScalar(-1).normalize().multiplyScalar(s);
      tris.forEach(([i0, i1, i2]) => {
        put(f, profile[i0], t.x, t.y, t.z, c, 0);
        put(f, profile[s > 0 ? i1 : i2], t.x, t.y, t.z, c, 0);
        put(f, profile[s > 0 ? i2 : i1], t.x, t.y, t.z, c, 0);
      });
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aEmit', new THREE.BufferAttribute(emi, 1));
  g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(total), 1));
  g.setAttribute('aU', new THREE.BufferAttribute(au, 1));
  return g;
}

const FRAMES = new WeakMap();
function framesAlong(curve, n, closed, u0, u1) {
  if (!FRAMES.has(curve)) FRAMES.set(curve, new Map());
  const known = FRAMES.get(curve), key = `${n}|${closed}|${u0}|${u1}`;
  if (known.has(key)) return known.get(key);
  const UP = new THREE.Vector3(0, 1, 0);
  const frames = [];
  known.set(key, frames);
  for (let i = 0; i <= n; i++) {
    let u = u0 + (u1 - u0) * (i / n);
    if (closed) u = ((u % 1) + 1) % 1; else u = Math.min(1, Math.max(0, u));
    const p = curve.getPointAt(u), t = curve.getTangentAt(u).normalize();
    const side = new THREE.Vector3().crossVectors(t, UP).normalize();
    const up = new THREE.Vector3().crossVectors(side, t).normalize();
    frames.push({ p, side, up, u: u0 + (u1 - u0) * (i / n) });
  }
  return frames;
}

export function litMaterial(u, { draw = false, side = THREE.FrontSide, shine = 0 } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: u.uSunDir, uSunColor: u.uSunColor, uAmbient: u.uAmbient, uFogColor: u.uFogColor, uFogDensity: u.uFogDensity,
      uLights: u.uLights || { value: 0 }, uDraw: u.uDraw || { value: 1 }, uSky: u.uZenith || { value: new THREE.Color(0.5, 0.6, 0.8) },
    },
    vertexShader: `
      attribute vec3 aCol; attribute float aEmit; attribute float aU;
      varying vec3 vC; varying float vE; varying vec3 vN; varying vec3 vW; varying float vU;
      void main(){
        #ifdef USE_INSTANCING
          mat4 m = modelMatrix * instanceMatrix;
        #else
          mat4 m = modelMatrix;
        #endif
        vec4 w = m * vec4(position, 1.0); vW = w.xyz;
        vN = normalize(mat3(m) * normal);
        vC = aCol; vE = aEmit; vU = aU;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uAmbient; uniform vec3 uFogColor; uniform float uFogDensity;
      uniform float uLights; uniform float uDraw; uniform vec3 uSky;
      varying vec3 vC; varying float vE; varying vec3 vN; varying vec3 vW; varying float vU;
      void main(){
        ${draw ? 'if (vU > uDraw) discard;' : ''}
        vec3 n = normalize(vN);
        if (!gl_FrontFacing) n = -n;
        float diff = max(dot(n, uSunDir), 0.0);
        float hemi = 0.62 + 0.38 * n.y;
        vec3 col = vC * (uAmbient * hemi * 1.15 + uSunColor * diff * 0.95);
        ${shine ? `vec3 v = normalize(cameraPosition - vW); vec3 h = normalize(v + uSunDir);
        col += uSunColor * pow(max(dot(n, h), 0.0), 60.0) * ${shine.toFixed(2)};
        col += uSky * pow(1.0 - max(dot(n, v), 0.0), 4.0) * ${(shine * 0.6).toFixed(2)};` : ''}
        col += vC * vE * (0.2 + 1.0 * uLights);
        float f = uFogDensity * length(vW - cameraPosition);
        col = mix(col, uFogColor, 1.0 - exp(-f * f));
        gl_FragColor = vec4(col, 1.0);
      }`,
    side,
  });
}

export function canvasTexture(w, h, draw, { srgb = false } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
