import * as THREE from 'three';
import { paint, merge, block, gableRoof, extrudeX, extrudeUp } from '../core/geo.js';
import { createPace } from '../core/pace.js';

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => x * x * (3 - 2 * x);
const sstep = (a, b, x) => smooth(clamp01((x - a) / (b - a)));

export const PLACES = {
  mcmaster: new THREE.Vector3(-165, 14, -40),
  downtown: new THREE.Vector3(-5, 40, -45),
  stores: new THREE.Vector3(70, 10, 0),
  homes: new THREE.Vector3(150, 8, -20),
  foodbank: new THREE.Vector3(-55, 12, 78),
  landfill: new THREE.Vector3(175, 14, 95),
  compost: new THREE.Vector3(200, 12, -78),
  harbour: new THREE.Vector3(-170, 2, 70),
  mountain: new THREE.Vector3(0, 46, -122),
  mills: new THREE.Vector3(-118, 30, 22),
  bridge: new THREE.Vector3(10, 34, 50),
  cityhall: new THREE.Vector3(-30, 20, 22),
  wholesale: new THREE.Vector3(66, 12, 68),
};

const C = {
  walnut: 0x3a281c, brass: 0xb89a62, ground: 0x474a50, paved: 0x585b61, park: 0x3d5a3a, road: 0x1c1d21, lane: 0xc0bfb8, walk: 0x686b70,
  rock: 0x8c7f6b, rockDark: 0x6c604f, grass: 0x6f8a4a, brick: 0x9a5340, brickDark: 0x7d4434, stone: 0xaaa290, slate: 0x4b4c55,
  concrete: 0xcac5b8, glass: 0x56697f, glassLight: 0x8aa2b8, rust: 0x7b5a45, millGrey: 0x8b8680, red: 0xb0473a, white: 0xeeeae2,
  storeWall: 0xe2dacb, cart: 0x2e9a4a, cartLid: 0x1f6e33, foodbank: 0xd9cba8, fbSign: 0xa9d65e, soil: 0x7a6a4c, cover: 0x75804e,
  windrow: 0x5a4430, plant: 0xaaae9c, tyre: 0x232323, window: 0x3a4552,
};
const SIDING = [0xe8dcc4, 0xb7c3c7, 0xd9c09a, 0xc9a48a, 0xe2e0d6, 0xa9b49a];
const ROOFS = [0x5a4a42, 0x4a4f58, 0x6e3e34, 0x5b5850];
const SIGNS = [0xc8473a, 0x3f8f5a, 0xe0a93a, 0x3a6fb0];

function finish(geo) {
  const a = geo.getAttribute('aCol'), out = new Float32Array(a.count * 3), c = new THREE.Color();
  for (let i = 0; i < a.count; i++) { c.setRGB(a.getX(i), a.getY(i), a.getZ(i), THREE.SRGBColorSpace); out[i * 3] = c.r; out[i * 3 + 1] = c.g; out[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(out, 3));
  return geo;
}

function mergeLights(list) {
  const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
  const pos = new Float32Array(parts.reduce((n, g) => n + g.attributes.position.count, 0) * 3);
  let o = 0;
  for (const g of parts) { pos.set(g.attributes.position.array, o); o += g.attributes.position.array.length; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  return out;
}

export async function createHamiltonWorld({ density = 1, pace = createPace() } = {}) {
  const scene = new THREE.Scene();
  let dotT = null;
  const dotTex = () => {
    if (dotT) return dotT;
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const g = c.getContext('2d'), gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
    return (dotT = new THREE.CanvasTexture(c));
  };
  const U = { uTime: { value: 0 }, uState: { value: 0 }, uProp: { value: 0 }, uLow: { value: 1 } };
  scene.fog = new THREE.Fog(0x0a0e16, 600, 1400);
  const hemi = new THREE.HemisphereLight(0x8c9cc8, 0x14161c, 1.15);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xc4d2f0, 1.7);
  sun.position.set(-330, 240, 110);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -290, right: 290, top: 250, bottom: -250, near: 60, far: 900 });
  sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.5;
  scene.add(sun, sun.target);

  const MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0 });
  MAT.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; varying vec3 vWn;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz; vWn = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vWp; varying vec3 vWn;
      float wHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        vec3 wn = normalize(vWn);
        float onPlan = step(abs(vWp.x), 232.0) * step(-101.0, vWp.z) * step(vWp.z, 152.0);
        #define INB(x0, z0, x1, z1) (vWp.x > x0 && vWp.x < x1 && vWp.z > z0 && vWp.z < z1)
        bool shed = INB(40.0, -54.0, 80.0, -30.0) || INB(46.0, 19.0, 82.0, 37.0) || INB(45.0, 60.0, 87.0, 84.0) || INB(-71.0, 60.0, -39.0, 80.0);
        bool civic = INB(-42.0, 17.5, -18.0, 26.5) && vWp.y > 5.8 && vWp.y < 30.0;
        if (wn.y > 0.9) {
          vec2 q = vWp.xz * 0.9, iq = floor(q), fq = fract(q); fq = fq * fq * (3.0 - 2.0 * fq);
          float n = mix(mix(wHash(iq), wHash(iq + vec2(1.0, 0.0)), fq.x), mix(wHash(iq + vec2(0.0, 1.0)), wHash(iq + vec2(1.0, 1.0)), fq.x), fq.y);
          vec2 p2 = vWp.xz * 0.08, ip = floor(p2), fp = fract(p2); fp = fp * fp * (3.0 - 2.0 * fp);
          float m = mix(mix(wHash(ip + 9.0), wHash(ip + vec2(10.0, 9.0)), fp.x), mix(wHash(ip + vec2(9.0, 10.0)), wHash(ip + vec2(10.0, 10.0)), fp.x), fp.y);
          diffuseColor.rgb *= 0.88 + 0.18 * n + 0.32 * (m - 0.5);
          roughnessFactor = clamp(roughnessFactor + (n - 0.5) * 0.2, 0.3, 1.0);
        }
        if (wn.y > 0.3 && vWp.x > 122.0 && vWp.x < 230.0 && vWp.z > 48.0 && vWp.z < 130.0) {
          float pl = 0.0;
          pl += 0.95 * pow(1.0 - smoothstep(0.0, 11.0, distance(vWp.xz, vec2(139.5, 73.0))), 1.4);
          pl += 0.9 * pow(1.0 - smoothstep(0.0, 9.0, distance(vWp.xz, vec2(160.0, 92.0))), 1.5);
          pl += pow(1.0 - smoothstep(0.0, 11.0, distance(vWp.xz, vec2(166.25, 96.0))), 2.0);
          pl += pow(1.0 - smoothstep(0.0, 11.0, distance(vWp.xz, vec2(183.75, 94.5))), 2.0);
          pl += pow(1.0 - smoothstep(0.0, 11.0, distance(vWp.xz, vec2(180.75, 105.5))), 2.0);
          pl += pow(1.0 - smoothstep(0.0, 11.0, distance(vWp.xz, vec2(168.75, 105.0))), 2.0);
          float tracks = step(0.82, fract((vWp.x * 0.7 + vWp.z * 0.35) * 0.9)) * 0.35 * step(67.0, vWp.z) * step(146.0, vWp.x);
          bool compost = vWp.x > 133.0 && vWp.x < 146.0 && vWp.z > 67.5 && vWp.z < 80.5 && vWp.y < 2.2;
          if (vWp.y > 0.6 && vWp.x < 210.0 && vWp.z > 67.0 && !compost) diffuseColor.rgb *= 0.68 + 0.32 * step(0.5, fract(vWp.y / 3.0));
          diffuseColor.rgb *= 1.0 - 0.55 * (1.0 - smoothstep(5.0, 10.0, distance(vWp.xz, vec2(160.0, 92.0))));
          totalEmissiveRadiance += vec3(1.0, 0.85, 0.62) * min(pl, 1.2) * 0.42 * (1.0 - tracks);
          diffuseColor.rgb *= 1.0 - tracks * 0.5;
        }
        if (civic && abs(wn.y) < 0.25) {
          vec2 t = normalize(vec2(-wn.z, wn.x));
          vec2 cell = vec2(dot(vWp.xz, t) / 2.0, (vWp.y - 5.8) / 3.0);
          vec2 id = floor(cell), f = fract(cell);
          float pane = smoothstep(0.1, 0.16, f.x) * (1.0 - smoothstep(0.84, 0.9, f.x)) * smoothstep(0.18, 0.26, f.y) * (1.0 - smoothstep(0.8, 0.88, f.y));
          float on = step(0.16, wHash(id + 41.0)) * (0.85 + 0.15 * step(0.5, fract(id.y * 0.5)));
          totalEmissiveRadiance += vec3(0.86, 0.92, 1.0) * pane * on * 0.95 + vec3(0.07, 0.075, 0.085);
        }
        if (!shed && !civic && abs(wn.y) < 0.25 && onPlan > 0.0 && vWp.y > 2.2) {
          vec2 t = normalize(vec2(-wn.z, wn.x));
          vec2 cell = vec2(dot(vWp.xz, t) / 2.4, (vWp.y - 0.6) / 3.2);
          vec2 id = floor(cell), f = fract(cell);
          float pane = smoothstep(0.16, 0.24, f.x) * (1.0 - smoothstep(0.76, 0.84, f.x)) * smoothstep(0.22, 0.3, f.y) * (1.0 - smoothstep(0.78, 0.86, f.y));
          float r = wHash(id + floor(vWp.xz * 0.02) * 7.1);
          float on = step(0.48, r);
          vec3 wc = mix(vec3(1.0, 0.72, 0.42), vec3(0.75, 0.85, 1.0), step(0.82, r)) * (0.35 + 0.65 * wHash(id + 3.7));
          float fw = fwidth(cell.y);
          totalEmissiveRadiance += wc * pane * on * (1.0 - smoothstep(0.35, 0.9, fw)) * 1.15;
        }
        if (abs(wn.y) < 0.25 && vWp.x > -112.0 && vWp.x < 44.0 && vWp.z > -100.0 && vWp.z < 40.0 && vWp.y > 2.9 && vWp.y < 3.9) {
          vec2 bid = floor((vWp.xz + wn.xz * 2.0) / 9.0);
          float hb = wHash(bid + 17.3);
          if (hb > 0.58) {
            float strip = smoothstep(3.0, 3.12, vWp.y) * (1.0 - smoothstep(3.62, 3.74, vWp.y));
            vec3 nc = hb > 0.86 ? vec3(0.4, 0.88, 1.0) : hb > 0.72 ? vec3(1.0, 0.32, 0.22) : vec3(1.0, 0.82, 0.55);
            totalEmissiveRadiance += nc * strip * 1.7;
          }
        }
        if (wn.y > 0.9 && onPlan > 0.0 && vWp.y < 1.4) {
          vec3 v = normalize(vWp - cameraPosition);
          float fres = pow(1.0 - abs(v.y), 4.0);
          diffuseColor.rgb *= 1.0 - 0.3 * fres;
          roughnessFactor = 0.42;
          vec2 tc = normalize(cameraPosition.xz - vWp.xz + 1e-4);
          float across = dot(vWp.xz, vec2(-tc.y, tc.x)), along = dot(vWp.xz, tc);
          float id = floor(across / 3.2), lit = step(0.5, wHash(vec2(id, 1.7)));
          float band = 1.0 - smoothstep(0.05, 0.42, abs(fract(across / 3.2) - 0.5));
          float shimmer = 0.55 + 0.45 * sin(along * 1.3 + id * 2.1);
          float near = 1.0 - smoothstep(25.0, 90.0, distance(vWp, cameraPosition));
          vec3 rc = mix(vec3(1.0, 0.66, 0.36), vec3(1.0, 0.9, 0.78), step(0.62, wHash(vec2(id, 5.3))));
          rc = mix(rc, vec3(0.45, 0.8, 1.0), step(0.9, wHash(vec2(id, 9.1))));
          totalEmissiveRadiance += (rc * band * lit * shimmer * 0.32 + vec3(0.1, 0.13, 0.2) * 0.35) * fres * near;
        }
      }`);
  };
  let s = 3; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const statics = [];
  const foot = [];
  const reserve = (x0, z0, x1, z1) => foot.push([Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1)]);
  const free = (x, z, r = 3) => !foot.some(([a, b, c, d]) => x > a - r && x < c + r && z > b - r && z < d + r);
  const add = (geo, color) => { statics.push(paint(geo, color)); return geo; };
  const box = (x0, y0, z0, x1, y1, z1, color) => { if (y1 - y0 > 1.5) reserve(x0, z0, x1, z1); return add(block(x0, y0, z0, x1, y1, z1), color); };
  const boxC = (cx, cz, w, d, y0, h, color) => box(cx - w / 2, y0, cz - d / 2, cx + w / 2, y0 + h, cz + d / 2, color);
  const placeAll = (list, x, z, ry = 0) => {
    const g = merge(list); if (ry) g.rotateY(ry); g.translate(x, 0, z); statics.push(g);
    g.computeBoundingBox(); const bb = g.boundingBox; reserve(bb.min.x, bb.min.z, bb.max.x, bb.max.z);
  };
  const glow = [];
  const lit = (x0, y0, z0, x1, y1, z1) => glow.push(block(x0, y0, z0, x1, y1, z1));
  const litAll = (list, x, z, ry = 0) => list.forEach((g) => { if (ry) g.rotateY(ry); glow.push(g.translate(x, 0, z)); });
  const rrect = (w, d, r) => {
    const s = new THREE.Shape(), x = w / 2, z = d / 2; r = Math.max(0.05, Math.min(r, x - 0.05, z - 0.05));
    s.moveTo(-x + r, -z); s.lineTo(x - r, -z); s.quadraticCurveTo(x, -z, x, -z + r); s.lineTo(x, z - r); s.quadraticCurveTo(x, z, x - r, z);
    s.lineTo(-x + r, z); s.quadraticCurveTo(-x, z, -x, z - r); s.lineTo(-x, -z + r); s.quadraticCurveTo(-x, -z, -x + r, -z);
    return s;
  };
  const slab = (cx, cz, w, d, y0, h, color, r = 1.3) => add(extrudeUp(rrect(w, d, r), h).translate(cx, y0, cz), color);

  await pace();
  box(-236, -16, -156, 236, -0.6, 156, C.walnut);
  box(-236.6, -1.4, -156.6, 236.6, -0.4, 156.6, C.brass);
  box(-234, -0.6, -154, 234, 0, 154, C.ground);
  [[-196, -88, -112, -50, C.park], [-58, -40, -40, -24, C.park], [36, -30, 92, -6, C.paved], [36, 2, 96, 6, C.walk]].forEach(([x0, z0, x1, z1, c]) => box(x0, 0, z0, x1, 0.12, z1, c));
  const lamps = [];
  const road = (x0, z0, x1, z1, w, dashes = true) => {
    const horiz = Math.abs(z1 - z0) < 1e-3;
    { const L = horiz ? x1 - x0 : z1 - z0; for (let d = 6; d < L - 4; d += 15) for (const s of [-1, 1]) lamps.push(horiz ? [x0 + d + (s > 0 ? 7 : 0), z0 + s * (w / 2 + 1.4)] : [x0 + s * (w / 2 + 1.4), z0 + d + (s > 0 ? 7 : 0)]); }
    if (horiz) { box(x0, 0, z0 - w / 2, x1, 0.2, z0 + w / 2, C.road); reserve(x0, z0 - w / 2, x1, z0 + w / 2); } else { box(x0 - w / 2, 0, z0, x0 + w / 2, 0.2, z1, C.road); reserve(x0 - w / 2, z0, x0 + w / 2, z1); }
    if (!dashes) return;
    const L = horiz ? x1 - x0 : z1 - z0;
    for (let d = 3; d < L - 3; d += 9) horiz ? box(x0 + d, 0.2, z0 - 0.25, x0 + d + 4, 0.28, z0 + 0.25, C.lane) : box(x0 - 0.25, 0.2, z0 + d, x0 + 0.25, 0.28, z0 + d + 4, C.lane);
  };
  road(-232, 0, 232, 0, 7); road(-90, 40, 232, 40, 7); road(-232, -98, 232, -98, 6);
  road(-90, -98, -90, 40, 7); road(30, -98, 30, 128, 7); road(100, -98, 100, 128, 7); road(182, -98, 182, 64, 6);
  for (const x of [121, 139, 157]) road(x, -98, x, 40, 4, false);
  road(-90, -48, 30, -48, 4, false); road(-196, -48, -90, -48, 4, false); road(150, 64, 182, 64, 6, false);
  for (const [cx, cz] of [[30, 0], [100, 0], [-90, 0], [30, 40], [100, 40], [-90, 40], [182, 0], [182, 40]]) {
    for (const s of [-1, 1]) {
      const zc = cz + s * 6.2, xc = cx + s * 6.2;
      for (let sx = cx - 3.1; sx < cx + 3.1; sx += 1.15) box(sx, 0.2, zc - 1.4, sx + 0.6, 0.27, zc + 1.4, C.lane);
      for (let sz = cz - 3.1; sz < cz + 3.1; sz += 1.15) box(xc - 1.4, 0.2, sz, xc + 1.4, 0.27, sz + 0.6, C.lane);
    }
  }
  const qPath = new THREE.CatmullRomCurve3([new THREE.Vector3(-55, 0, 92), new THREE.Vector3(-30, 0, 100), new THREE.Vector3(10, 0, 104), new THREE.Vector3(40, 0, 112), new THREE.Vector3(70, 0, 122)]);
  qPath.getSpacedPoints(40).forEach((p) => box(p.x - 2.6, 0, p.z - 2.6, p.x + 2.6, 0.16, p.z + 2.6, C.walk));

  await pace();
  const shore = new THREE.Shape();
  [[-234, 46], [-160, 50], [-122, 56], [-100, 66], [-92, 86], [-86, 112], [-96, 154], [-234, 154]].forEach(([x, z], i) => (i ? shore.lineTo(x, -z) : shore.moveTo(x, -z)));
  shore.closePath();
  const waterGeo = new THREE.ShapeGeometry(shore, 8).rotateX(-Math.PI / 2).translate(0, 0.22, 0);
  const water = new THREE.Mesh(waterGeo, new THREE.MeshStandardMaterial({ color: new THREE.Color(0x2a3f66).convertSRGBToLinear(), roughness: 0.12, metalness: 0.3, emissive: new THREE.Color(0x0c1830) }));
  water.receiveShadow = true;
  scene.add(water);
  await pace();
  {
    const sp = [], pts = [[-234, 46], [-160, 50], [-122, 56], [-100, 66], [-92, 86], [-86, 112], [-96, 154]];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az);
      for (let d = 0; d < L; d += 3.2) { const u = d / L; sp.push(ax + (bx - ax) * u + (i >= 3 ? 1.2 : 0), 0.9, az + (bz - az) * u - (i < 3 ? 1.2 : 0)); }
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffd9a0, size: 1.8, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, map: dotTex() })));
  }
  await pace();
  {
    const SH = [[-234, 46], [-160, 50], [-122, 56], [-100, 66], [-92, 86], [-86, 112], [-96, 154], [-234, 154]];
    const inside = (x, z) => { let c = false; for (let i = 0, j = SH.length - 1; i < SH.length; j = i++) { const [xi, zi] = SH[i], [xj, zj] = SH[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };
    const toShore = (x, z) => {
      let best = 1e9;
      for (let i = 0; i < 6; i++) {
        const [ax, az] = SH[i], [bx, bz] = SH[i + 1], dx = bx - ax, dz = bz - az, t = clamp01(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz));
        best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
      }
      return best;
    };
    const g = new THREE.PlaneGeometry(148, 108, 30, 22).rotateX(-Math.PI / 2).translate(-160, 0.27, 100);
    const pos = g.attributes.position, col = new Float32Array(pos.count * 4), deep = new THREE.Color(0x101a36).convertSRGBToLinear();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      col.set([deep.r, deep.g, deep.b, inside(x, z) ? smooth(clamp01((toShore(x, z) - 3) / 26)) * 0.92 : 0], i * 4);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 4));
    const deepWater = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 0.2, metalness: 0, depthWrite: false }));
    deepWater.receiveShadow = true;
    scene.add(deepWater);
  }
  await pace();
  {
    const g = [];
    const hull = new THREE.Shape(); hull.moveTo(-31, 0); hull.lineTo(27, 0); hull.quadraticCurveTo(33, 0, 34, 3.5); hull.lineTo(34, 5.2); hull.lineTo(-31, 5.2); hull.closePath();
    const hullGeo = new THREE.ExtrudeGeometry(hull, { depth: 8, bevelEnabled: false }); hullGeo.translate(0, -1.2, -4);
    g.push(paint(hullGeo, 0x6e2a24));
    g.push(paint(block(-31, 3.4, -4.02, 34, 4.1, 4.02), 0x23211f));
    for (let i = 0; i < 9; i++) g.push(paint(block(-18 + i * 5, 4, -2.6, -15 + i * 5, 4.7, 2.6), 0x9a958b));
    g.push(paint(block(-30, 4, -3.6, -21, 9, 3.6), C.white), paint(block(-29, 9, -3, -23, 11.2, 3), C.white), paint(block(-29.2, 10.2, -3.05, -22.8, 10.9, 3.05), C.window));
    g.push(paint(block(-27.5, 9, -1, -25.5, 13.5, 1), 0x2b2b2b), paint(block(31, 4, -0.5, 32, 7, 0.5), C.white));
    placeAll(g, -164, 62, -0.1);
  }
  for (const [x, z, r] of [[-200, 100, 0.4], [-170, 128, 2.2], [-130, 112, 1.1], [-210, 70, 2.8]]) {
    const sail = new THREE.Shape(); sail.moveTo(0, 0); sail.lineTo(0, 8.5); sail.lineTo(3.6, 0.4); sail.closePath();
    placeAll([paint(block(-3, 0, -0.9, 3, 1.2, 0.9), C.white), paint(block(-0.15, 1.2, -0.15, 0.15, 10, 0.15), 0x6a6a6a), paint(new THREE.ShapeGeometry(sail).translate(0.2, 1.4, 0), 0xf3efe6)], x, z, r);
  }

  await pace();
  let hAt = null;
  await pace();
  {
    const W = 468, D = 56, NX = 156, NZ = 22;
    const g = new THREE.PlaneGeometry(W, D, NX, NZ).rotateX(-Math.PI / 2).translate(0, 0, -126);
    const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
    hAt = (x, z) => 36 * sstep(-103, -117, z + Math.sin(x * 0.045) * 2.2) + Math.sin(x * 0.11) * 1.4 * sstep(-110, -125, z) + (Math.sin(x * 0.37 + z) * 0.6);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), y = Math.max(0.05, hAt(x, z));
      p.setY(i, y);
      const face = sstep(-102, -106, z) * (1 - sstep(-115, -119, z));
      c.setHex(face > 0.5 ? (Math.sin(y * 1.7 + x * 0.05) > 0.2 ? C.rock : C.rockDark) : y > 20 ? C.grass : C.park, THREE.SRGBColorSpace);
      col.set([c.r, c.g, c.b], i * 3);
    }
    g.computeVertexNormals();
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const ridge = new THREE.Mesh(g, MAT); ridge.castShadow = ridge.receiveShadow = true;
    scene.add(ridge);
    for (const x of [-62, 128]) {
      const fall = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 38).rotateX(-Math.atan2(14, 36)).translate(x, 18, -110.5), new THREE.MeshStandardMaterial({ color: 0xdfeef5, roughness: 0.3, emissive: 0x223038, side: THREE.DoubleSide }));
      scene.add(fall);
      box(x - 4, 0.1, -104, x + 4, 0.3, -99.6, 0x6f9fb2);
    }
  }

  await pace();
  await pace();
  {
    const g = [];
    g.push(paint(block(-22, 0, -6, 22, 9, 6), C.stone));
    g.push(paint(gableRoof(44, 12, 6.5, 0.5, 0.4, 0.4).translate(0, 9, 0), C.slate));
    for (const x of [-22, 22]) { g.push(paint(block(x - 5, 0, -9, x + 5, 10, 9), C.stone)); g.push(paint(gableRoof(18, 10, 6, 0.5, 0.4, 0.3).rotateY(Math.PI / 2).translate(x, 10, 0), C.slate)); }
    g.push(paint(block(-4.5, 0, -10, 4.5, 24, -1), C.stone));
    g.push(paint(block(-5, 22, -10.5, 5, 23.2, -0.5), 0x948c7c));
    for (const [x, z] of [[-4.5, -10], [4.5, -10], [-4.5, -1], [4.5, -1]]) g.push(paint(block(x - 0.9, 24, z - 0.9, x + 0.9, 28.5, z + 0.9), C.stone), paint(new THREE.ConeGeometry(0.9, 2.4, 4).rotateY(Math.PI / 4).translate(x, 29.7, z), C.slate));
    for (let i = 0; i < 4; i++) g.push(paint(block(-3.5 + i * 2.1, 24, -10.2, -2.4 + i * 2.1, 25.6, -9.8), C.stone), paint(block(-3.5 + i * 2.1, 24, -1.2, -2.4 + i * 2.1, 25.6, -0.8), C.stone));
    g.push(paint(new THREE.CylinderGeometry(1.5, 1.5, 0.3, 20).rotateX(Math.PI / 2).translate(0, 19, -10.1), 0xe9e2cf));
    for (let i = 0; i < 8; i++) for (const z of [6.05, -6.05]) g.push(paint(block(-19 + i * 5.2, 2.5, z - 0.08, -17.4 + i * 5.2, 7, z + 0.08), C.window));
    placeAll(g, -165, -36, Math.PI);
    boxC(-200, -66, 26, 14, 0, 11, C.brick); boxC(-200, -66, 27, 15, 11, 1, C.brickDark);
    boxC(-128, -70, 20, 18, 0, 14, C.concrete);
    for (let f = 0; f < 4; f++) boxC(-128, -70, 20.4, 18.4, 2 + f * 3.2, 1.3, C.glass);
    boxC(-130, -18, 30, 12, 0, 8, C.brick); boxC(-130, -18, 31, 13, 8, 0.8, C.brickDark);
    boxC(-205, -22, 14, 22, 0, 16, C.glassLight); boxC(-205, -22, 14.4, 22.4, 16, 0.8, C.concrete);
    box(-168, 0.12, -62, -164, 0.2, -46, C.walk); box(-190, 0.12, -56, -140, 0.2, -52, C.walk);
  }

  await pace();
  await pace();
  {
    const lots = [[-76, -80], [-62, -80], [-44, -82], [-24, -82], [-6, -80], [12, -80], [-76, -62], [-26, -64], [-8, -62], [12, -62], [-74, -30], [-44, -16], [-24, -30], [-6, -28], [14, -30], [-76, -14], [12, -12]];
    lots.forEach(([x, z], i) => {
      const w = 10 + rnd() * 5, d = 10 + rnd() * 5, tall = i === 8 || i === 13 || i === 3, h = tall ? 30 + rnd() * 10 : 9 + rnd() * 16;
      const kind = i % 4, body = kind === 0 ? C.concrete : kind === 1 ? C.glassLight : kind === 2 ? 0xb6a58e : 0xd2cdc2;
      const round = i % 5 === 2, r = round ? Math.min(w, d) * 0.42 : 1.4;
      reserve(x - w / 2 - 0.8, z - d / 2 - 0.8, x + w / 2 + 0.8, z + d / 2 + 0.8);
      slab(x, z, w + 1.6, d + 1.6, 0, 3.4, 0xb7b0a0, r + 0.6);
      slab(x, z, w + 2.0, d + 2.0, 3.4, 0.35, 0x8f897b, r + 0.8);
      slab(x, z, w, d, 3.4, h - 3.4, body, r);
      for (let y = 5.0; y < h - 1.5; y += 3.1) {
        slab(x, z, w + 0.24, d + 0.24, y, 1.25, kind === 1 ? C.glass : C.window, r + 0.1);
        for (const [fx, fz, len, alongX] of [[0, 1, w, true], [0, -1, w, true], [1, 0, d, false], [-1, 0, d, false]]) {
          for (let u = -len / 2 + r + 0.4; u < len / 2 - r - 1.6; u += 2.2) {
            if (rnd() > 0.42) continue;
            const px = alongX ? x + u + 0.9 : x + fx * (w / 2 + 0.2), pz = alongX ? z + fz * (d / 2 + 0.2) : z + u + 0.9;
            lit(px - (alongX ? 0.85 : 0.06), y + 0.15, pz - (alongX ? 0.06 : 0.85), px + (alongX ? 0.85 : 0.06), y + 1.1, pz + (alongX ? 0.06 : 0.85));
          }
        }
      }
      slab(x, z, w + 0.5, d + 0.5, h, 0.5, 0x8f897b, r + 0.2);
      const roof = i % 4;
      if (tall) {
        slab(x, z, w * 0.72, d * 0.72, h + 0.5, 4, body, r * 0.7); slab(x, z, w * 0.44, d * 0.44, h + 4.5, 3, 0x9a968c, r * 0.5);
        add(new THREE.CylinderGeometry(0.16, 0.24, 9, 6).translate(x, h + 12, z), 0x6a6a68);
      } else if (roof === 0) {
        add(new THREE.CylinderGeometry(0.4, Math.min(w, d) * 0.62, 3.6, 4).rotateY(Math.PI / 4).scale(w / Math.min(w, d), 1, d / Math.min(w, d)).translate(x, h + 2.3, z), C.glass);
      } else if (roof === 1) {
        add(new THREE.CylinderGeometry(Math.min(w, d) * 0.3, Math.min(w, d) * 0.3, 2.6, 18).translate(x, h + 1.8, z), 0x9a968c);
        add(new THREE.SphereGeometry(Math.min(w, d) * 0.3, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, h + 3.1, z), 0xaaa69b);
      } else {
        slab(x, z, w * 0.5, d * 0.45, h + 0.5, 1.6 + rnd() * 1.4, 0x9a968c, 0.5);
        add(new THREE.CylinderGeometry(1.1, 1.1, 2.4, 12).translate(x + w * 0.3, h + 1.7, z - d * 0.28), 0x7a6a58);
        add(new THREE.ConeGeometry(1.2, 0.9, 12).translate(x + w * 0.3, h + 3.35, z - d * 0.28), 0x6a5a4a);
      }
    });
    add(new THREE.CylinderGeometry(3, 3.2, 0.8, 20).translate(-49, 0.1, -32), C.walk);
    add(new THREE.CylinderGeometry(2.4, 2.4, 0.3, 20).translate(-49, 0.8, -32), 0x6f9fb2);
  }

  await pace();
  const stacks = [];
  await pace();
  {
    for (const [x, z, L, w] of [[-128, 14, 40, 14], [-140, 36, 20, 10], [-110, 36, 18, 9]]) {
      boxC(x, z, L, w, 0, 9, C.millGrey);
      add(gableRoof(L, w, 3, 0.4, 0.3, 0.3).translate(x, 9, z), C.rust);
      for (let i = 0; i < L / 4; i++) add(block(x - L / 2 + i * 4 + 1, 9.2, z - w / 2 - 0.2, x - L / 2 + i * 4 + 1.6, 11.6, z + w / 2 + 0.2), 0x6b4c3a);
    }
    add(new THREE.CylinderGeometry(3.2, 4.2, 24, 16).translate(-104, 12, 16), 0x6a5a4c);
    add(new THREE.ConeGeometry(3.2, 5, 16).translate(-104, 26.5, 16), 0x5a4a3e);
    for (const z of [10, 16, 22]) { add(new THREE.CylinderGeometry(2.2, 2.2, 20, 14).translate(-97, 10, z), C.millGrey); add(new THREE.SphereGeometry(2.2, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(-97, 20, z), C.millGrey); }
    add(new THREE.CylinderGeometry(0.9, 0.9, 7, 8).rotateZ(Math.PI / 2).translate(-100.5, 22, 16), 0x5a4a3e);
    add(block(-0.9, 0, -0.9, 0.9, 30, 0.9).rotateZ(-0.62).translate(-121, 0, 16), 0x5c5248);
    reserve(-109, 11, -94, 25);
    for (const [x, z, h] of [[-146, 26, 36], [-138, 26, 34], [-130, 26, 36], [-118, 26, 30]]) {
      add(new THREE.CylinderGeometry(1.3, 2, h, 12).translate(x, h / 2, z), 0x8a7f74);
      add(new THREE.CylinderGeometry(1.36, 1.4, 2, 12).translate(x, h - 3, z), C.red);
      add(new THREE.CylinderGeometry(1.36, 1.38, 1.4, 12).translate(x, h - 0.7, z), C.white);
      stacks.push(new THREE.Vector3(x, h, z));
    }
    add(new THREE.ConeGeometry(9, 7, 14).translate(-168, 3.5, 30), 0x8a4a34);
    add(new THREE.ConeGeometry(7, 5, 14).translate(-188, 2.5, 26), 0x2e2b28);
    reserve(-196, 18, -158, 40);
    for (const x of [-176, -162]) add(block(-0.7, 0, -0.7, 0.7, 16, 0.7).translate(x, 0, 44), 0xc7a43a);
    add(block(-180, 15, 42.5, -158, 17, 45.5), 0xc7a43a); add(block(-172, 12, 42, -168, 15, 46), 0x8a7a50);
  }

  await pace();
  await pace();
  {
    const store = (x, z, w, d, sign, ry) => {
      const g = [paint(block(-w / 2, 0, -d / 2, w / 2, 9, d / 2), C.storeWall), paint(block(-w / 2 - 0.3, 7, d / 2 - 0.4, w / 2 + 0.3, 10.2, d / 2 + 0.3), sign)];
      g.push(paint(block(-6, 0, d / 2, 6, 5.5, d / 2 + 4), C.glassLight), paint(block(-7, 5.5, d / 2, 7, 6.2, d / 2 + 5), C.concrete));
      for (let i = 0; i < 4; i++) g.push(paint(block(-w / 2 + 4 + i * (w - 8) / 3 - 1.6, 9, -d / 4 - 1.4, -w / 2 + 4 + i * (w - 8) / 3 + 1.6, 10.6, -d / 4 + 1.4), 0x9a968c));
      g.push(paint(block(-w / 2 - 0.05, 0, d / 2, w / 2 + 0.05, 0.7, d / 2 + 0.12), 0x8d877b));
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
        const x0 = s * (8.2 + i * ((w / 2 - 9.5) / 3)), x1 = x0 + s * ((w / 2 - 9.5) / 3 - 0.7), a = Math.min(x0, x1), b = Math.max(x0, x1);
        g.push(paint(block(a, 1.0, d / 2, b, 4.4, d / 2 + 0.1), C.window), paint(block(a - 0.12, 0.9, d / 2 + 0.02, b + 0.12, 1.0, d / 2 + 0.22), 0xd9d3c4));
        for (let k = 0; k < 5; k++) { const u0 = a + ((b - a) * k) / 5, u1 = a + ((b - a) * (k + 1)) / 5; g.push(paint(block(u0, 4.5, d / 2, u1, 4.72, d / 2 + 1.5 - 0.0), k % 2 ? 0xf3ece0 : sign)); }
      }
      for (let i = 0; i < 6; i++) g.push(paint(block(-w / 2 + 2.2 + i * 0.5, 0, d / 2 + 0.6, -w / 2 + 2.6 + i * 0.5, 0.9, d / 2 + 1.5), 0xaeb3ba), paint(block(-w / 2 + 2.2 + i * 0.5, 0.9, d / 2 + 0.55, -w / 2 + 2.62 + i * 0.5, 1.0, d / 2 + 0.7), 0xc2372d));
      for (let x = -w / 2 + 1.5; x <= w / 2 - 1.5; x += 3.4) if (Math.abs(x) > 6.5) g.push(paint(block(x - 0.14, 0, d / 2 + 5.2, x + 0.14, 1.05, d / 2 + 5.48), 0xe0b52c));
      placeAll(g, x, z, ry);
      litAll([block(-5.6, 0.4, d / 2 + 4.02, 5.6, 5.1, d / 2 + 4.1), block(-w / 2 + 1, 7.4, d / 2 + 0.32, w / 2 - 1, 9.8, d / 2 + 0.38)], x, z, ry);
      const shopWin = [];
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
        const x0 = s * (8.2 + i * ((w / 2 - 9.5) / 3)), x1 = x0 + s * ((w / 2 - 9.5) / 3 - 0.7);
        shopWin.push(block(Math.min(x0, x1), 1.0, d / 2 + 0.11, Math.max(x0, x1), 4.4, d / 2 + 0.16));
      }
      litAll(shopWin, x, z, ry);
    };
    store(60, -42, 38, 22, SIGNS[0], 0);
    store(64, 28, 34, 16, SIGNS[1], Math.PI);
    for (let i = 0; i < 12; i++) box(40 + i * 3.6, 0.12, -28, 40.3 + i * 3.6, 0.2, -22, C.lane), box(40 + i * 3.6, 0.12, -14, 40.3 + i * 3.6, 0.2, -8, C.lane);
    for (const x of [48, 72]) add(block(-0.3, 0, -0.3, 0.3, 9, 0.3).translate(x, 0, -18), 0x6a6a68);
    [[42, 14], [55, 14], [68, 14], [84, 14]].forEach(([x, z], i) => {
      const g = [paint(block(-5, 0, -4, 5, 7.5, 4), pick([0xd9c7a8, 0xc9b49a, 0xe6dccb])), paint(block(-5.2, 7.5, -4.2, 5.2, 8.2, 4.2), 0x6e6458)];
      g.push(paint(block(-4.6, 3.6, -6.6, 4.6, 4.1, -4), SIGNS[(i + 2) % 4]), paint(block(-4, 0.8, -4.05, 4, 3.2, -3.95), C.window));
      for (const ux of [-2.5, 2.5]) g.push(paint(new THREE.ConeGeometry(1.8, 1, 8).translate(ux, 3.2, -8.5), SIGNS[(i + 3) % 4]), paint(block(-0.1, 0, -0.1, 0.1, 2.8, 0.1).translate(ux, 0, -8.5), 0x6a6a68));
      placeAll(g, x, z, 0);
    });
  }

  await pace();
  await pace();
  {
    const g = [paint(block(-15, 0, -9, 15, 5.2, 9), 0xe4e0d6), paint(block(-15.3, 5.2, -9.3, 15.3, 5.8, 9.3), 0xb9b4a8)];
    g.push(paint(block(-11, 5.8, -3.8, 11, 30, 3.8), 0xebe8e0), paint(block(-11.3, 30, -4.1, 11.3, 31, 4.1), 0xb9b4a8), paint(block(-3, 31, -2, 3, 33, 2), 0xcfcabe));
    for (let i = 0; i <= 11; i++) { const x = -11 + i * 2; g.push(paint(block(x - 0.22, 5.8, -4.5, x + 0.22, 30, -3.8), 0xf6f4ee), paint(block(x - 0.22, 5.8, 3.8, x + 0.22, 30, 4.5), 0xf6f4ee)); }
    g.push(paint(block(-7, 3.4, -13, 7, 3.9, -9), 0xd6d2c6));
    for (const x of [-6.4, 6.4]) g.push(paint(block(x - 0.2, 0, -12.8, x + 0.2, 3.4, -12.4), 0x8a8780));
    g.push(paint(block(-5, 0.2, -9.06, 5, 3.2, -9), C.window));
    g.push(paint(block(-13.1, 0, -16.1, -12.9, 12, -15.9), 0x6a6a68), paint(block(-12.9, 10, -16.05, -10, 11.6, -15.95), 0xb0473a));
    placeAll(g, -30, 22, 0);
    litAll([block(-14.4, 0.5, -9.14, 14.4, 3.1, -9.08)], -30, 22, 0);
    box(-36, 0.12, 2, -24, 0.2, 12, C.walk);
    const w = [paint(block(-20, 0, -11, 20, 10, 11), 0xc9c4b6), paint(block(-20.4, 10, -11.4, 20.4, 10.8, 11.4), 0x8f8a7c), paint(block(-20.2, 6.6, -11.2, 20.2, 8, -11.05), 0x3a6fb0)];
    for (let i = 0; i < 5; i++) w.push(paint(block(-16 + i * 7, 1.2, -11.3, -11.5 + i * 7, 5.4, -11.05), 0x4b4c55), paint(block(-16.4 + i * 7, 0, -13.4, -11.1 + i * 7, 1.2, -11), 0x9a968c));
    for (const x of [-13.8, 0.2]) w.push(paint(block(x - 1.9, 1.3, -24, x + 1.9, 5.6, -13.4), 0xeeeae2), paint(block(x - 1.7, 0.9, -27.4, x + 1.7, 4.4, -24.2), 0xb0473a), ...[-25.6, -21, -15.5].map((z) => paint(new THREE.CylinderGeometry(0.85, 0.85, 4, 10).rotateZ(Math.PI / 2).translate(x, 0.85, z), C.tyre)));
    placeAll(w, 66, 72, 0);
    box(46, 0.12, 44, 86, 0.2, 61, 0xb0ab9e);
    box(40, 0.1, -66, 100, 0.18, -59.6, 0x8f8b80); reserve(40, -66, 100, -59.6);
    for (const x of [46, 52.5, 59]) placeAll([paint(block(-2.4, 0, -1.4, 2.4, 2.6, 1.4), 0x2f5d3a), paint(block(-2.5, 2.6, -1.5, 2.5, 3.0, 1.5), 0x23462c), paint(block(-2.0, 3.0, -1.0, 1.2, 3.5, 0.9), 0xc9a36a)], x, -57, 0);
  }

  await pace();
  const cartSpots = [];
  await pace();
  {
    for (const x of [112, 130, 148, 166]) for (const z of [-64, -46, -28, -10, 12]) {
      if (rnd() < 0.08) continue;
      const w = 8 + rnd() * 1.5, d = 7.5 + rnd(), h = 5 + rnd() * 1.6, face = x < 139 ? 1 : -1;
      const wall = pick(SIDING), roof = pick(ROOFS), g = [];
      g.push(paint(block(-w / 2, 0, -d / 2, w / 2, h, d / 2), wall));
      g.push(paint(gableRoof(d, w, w * 0.36, 0.6, 0.35, 0.45).rotateY(Math.PI / 2).translate(0, h, 0), roof));
      g.push(paint(block(-1.8, h - 0.5, -d * 0.22, -0.8, h + w * 0.36 + 0.9, -d * 0.22 + 1), 0x8a5a48));
      g.push(paint(block(w / 2, 0, -d * 0.3, w / 2 + 2.2, 0.45, d * 0.3), 0xb8b0a0), paint(block(w / 2, 2.6, -d * 0.32, w / 2 + 2.4, 2.9, d * 0.32), roof));
      for (const wz of [-d * 0.28, d * 0.28]) g.push(paint(block(w / 2 - 0.05, 1.3, wz - 0.7, w / 2 + 0.06, 2.4, wz + 0.7), C.window), paint(block(w / 2 - 0.05, h - 1.9, wz - 0.6, w / 2 + 0.06, h - 0.9, wz + 0.6), C.window));
      placeAll(g, x, z, face > 0 ? 0 : Math.PI);
      const panes = [];
      for (const wz of [-d * 0.28, d * 0.28]) {
        if (rnd() < 0.6) panes.push(block(w / 2 + 0.07, 1.35, wz - 0.62, w / 2 + 0.12, 2.35, wz + 0.62));
        if (rnd() < 0.35) panes.push(block(w / 2 + 0.07, h - 1.85, wz - 0.52, w / 2 + 0.12, h - 0.95, wz + 0.52));
      }
      litAll(panes, x, z, face > 0 ? 0 : Math.PI);
      cartSpots.push(new THREE.Vector3(x + face * (w / 2 + 3.4), 0, z + d * 0.3));
      box(x - face * (w / 2 + 0.6) - 0.15, 0, z - d / 2 - 1, x - face * (w / 2 + 0.6) + 0.15, 1.6, z + d / 2 + 1, 0x8a7a64);
    }
  }

  await pace();
  await pace();
  {
    const g = [paint(block(-15, 0, -9, 15, 10, 9), C.foodbank), paint(block(-15.3, 10, -9.3, 15.3, 10.8, 9.3), 0x8a7f6a)];
    g.push(paint(block(-8, 11, 8.5, 8, 15, 9.3), C.fbSign), paint(block(-7.2, 11.8, 9.2, 7.2, 14.2, 9.45), 0xf2f0e6));
    g.push(paint(block(-6, 0, 9, 6, 4.6, 9.3), C.glassLight), paint(block(-8, 4.6, 9, 8, 5.2, 13.5), 0x6e8a3a));
    for (const x of [-12, 12]) g.push(paint(block(x - 0.25, 0, 13.2, x + 0.25, 4.6, 13.7), 0x6a6a68));
    g.push(paint(block(15, 0, -6, 17, 3.2, 2), 0x6a6a68), paint(block(17, 0, -5, 25, 4.6, 1), C.white), paint(block(23, 0, -5, 25.5, 3.6, 1), C.white));
    placeAll(g, -55, 70, 0);
    litAll([block(-5.6, 0.4, 9.32, 5.6, 4.3, 9.4), block(-7, 12, 9.47, 7, 14, 9.52)], -55, 70, 0);
    litAll([block(-14, 6.6, 9.02, -7, 8.4, 9.08), block(7, 6.6, 9.02, 14, 8.4, 9.08), block(15.02, 6.6, -7.5, 15.08, 8.4, 7.5)], -55, 70, 0);
    const spill = new THREE.Mesh(new THREE.PlaneGeometry(18, 12).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 vU; void main(){ vec2 d = (vU - vec2(0.5, 1.0)) * vec2(1.0, 1.4); float a = pow(max(0.0, 1.0 - length(d) * 1.5), 2.0); gl_FragColor = vec4(vec3(1.0, 0.85, 0.6) * a * 0.55, 1.0); }',
    }));
    spill.position.set(-55, 0.34, 70 + 9.3 + 6); spill.renderOrder = 2; scene.add(spill);
  }

  await pace();
  await pace();
  {
    const g = [paint(block(-16, 0, -8, 16, 7, 8), C.plant), paint(new THREE.CylinderGeometry(8.4, 8.4, 33, 24, 1, false, -Math.PI / 2, Math.PI).rotateZ(Math.PI / 2).translate(0, 7, 0), 0x8c9488)];
    g.push(paint(block(16, 0, -5, 24, 6, 5), C.concrete), paint(block(-5, 0, 8, 5, 6, 8.3), 0x5a5f58));
    placeAll(g, 208, -84, 0);
    const row = new THREE.Shape(); row.moveTo(-1.8, 0); row.lineTo(0, 2.6); row.lineTo(1.8, 0); row.closePath();
    for (let i = 0; i < 6; i++) add(extrudeX(row, 30).translate(206, 0.1, -66 + i * 4.4), C.windrow);
    reserve(190, -68, 222, -40);
  }

  await pace();
  const treeSpots = [];
  reserve(-53, -36, -45, -28);
  const tryTree = (x, z, kind, r = 2.6) => { if (free(x, z, r)) treeSpots.push([x, z, kind]); };
  for (let i = 0; i < Math.round(170 * Math.max(0.6, density)); i++) treeSpots.push([-226 + rnd() * 452, -150 + rnd() * 30, 'top']);
  for (let i = 0; i < 60; i++) tryTree(-194 + rnd() * 82, -86 + rnd() * 34, 'park');
  for (let i = 0; i < 24; i++) tryTree(-57 + rnd() * 16, -39 + rnd() * 14, 'park', 1.5);
  for (let i = 0; i < 70; i++) tryTree(104 + rnd() * 76, -94 + rnd() * 130, 'street', 3.4);
  for (let x = -84; x < 228; x += 14) tryTree(x + rnd() * 4, 5.2 * (rnd() < 0.5 ? 1 : -1), 'street', 1.2);
  for (let i = 0; i < 30; i++) tryTree(-232 + rnd() * 120, -94 + rnd() * 90, 'park');
  const deciduous = finish(merge([paint(new THREE.CylinderGeometry(0.35, 0.5, 3.2, 6).translate(0, 1.6, 0), 0x5a4636), paint(new THREE.IcosahedronGeometry(2.9, 1).scale(1, 1.15, 1).translate(0, 5.2, 0), 0xffffff)]));
  const conifer = finish(merge([paint(new THREE.CylinderGeometry(0.3, 0.4, 2, 6).translate(0, 1, 0), 0x5a4636), paint(new THREE.ConeGeometry(2.6, 4.4, 8).translate(0, 3.6, 0), 0xffffff), paint(new THREE.ConeGeometry(1.9, 3.6, 8).translate(0, 5.6, 0), 0xffffff)]));
  await pace();
  {
    const greens = [0x5f8a3e, 0x6f9446, 0x4f7a3a, 0x7a9a4a, 0x86964a];
    const fall = [0xc8833a, 0xb5562e, 0xd2a03c];
    const types = [[], []];
    treeSpots.forEach(([x, z, kind]) => types[kind === 'top' && rnd() < 0.35 ? 1 : 0].push([x, z, kind]));
    types.forEach((list, ti) => {
      const mesh = new THREE.InstancedMesh(ti ? conifer : deciduous, MAT, list.length);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
      list.forEach(([x, z, kind], i) => {
        const y = kind === 'top' ? 36 + Math.sin(x * 0.11) * 1.4 * sstep(-110, -125, z) : 0.1;
        const sc = (kind === 'top' ? 1.0 : 0.8) * (0.8 + rnd() * 0.4);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6);
        m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sc, sc * (0.9 + rnd() * 0.3), sc));
        mesh.setMatrixAt(i, m);
        c.setHex(rnd() < (ti ? 0 : 0.18) ? pick(fall) : pick(greens), THREE.SRGBColorSpace);
        mesh.setColorAt(i, c);
      });
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
    });
  }

  await pace();
  const model = new THREE.Mesh(finish(merge(statics)), MAT);
  model.castShadow = model.receiveShadow = true;
  scene.add(model);
  await pace();
  {
    const pts = [];
    for (let x = -226; x <= 226; x += 3.2) for (const z0 of [-117, -121]) {
      const px = x + (z0 === -121 ? 1.6 : 0), pz = z0 + Math.sin(x * 0.07) * 1.5, y = hAt(px, pz);
      if (y > 20) pts.push(px, y + 0.9, pz);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const brow = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffe2b8, size: 2.4, sizeAttenuation: true, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending, map: dotTex() }));
    scene.add(brow);
  }
  await pace();
  {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,170,90,0.6)'); gr.addColorStop(0.45, 'rgba(200,120,70,0.2)'); gr.addColorStop(1, 'rgba(120,70,40,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const haze = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    haze.position.set(-30, 34, -30); haze.scale.set(230, 110, 1); haze.renderOrder = 1;
    scene.add(haze);
  }
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffd596, transparent: true, opacity: 0 });
  const glowMesh = new THREE.Mesh(mergeLights(glow), glowMat);
  glowMesh.visible = false;
  scene.add(glowMesh);

  await pace();
  const signText = (text, x, y, z, ry, w, h, ink = '#2a1a10', bg = null) => {
    const c = document.createElement('canvas'); c.width = 512; c.height = Math.max(64, Math.round(512 * h / w));
    const g = c.getContext('2d');
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); }
    g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `800 ${Math.round(c.height * 0.62)}px "Archivo", "Arial Narrow", Arial, sans-serif`;
    const tw = g.measureText(text).width; if (tw > c.width * 0.92) { g.save(); g.translate(c.width / 2, c.height / 2); g.scale((c.width * 0.92) / tw, 1); g.fillText(text, 0, 2); g.restore(); } else g.fillText(text, c.width / 2, c.height / 2 + 2);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    m.position.set(x, y, z); m.rotation.y = ry; m.renderOrder = 3; scene.add(m);
  };
  await pace();
  {
    const c = document.createElement('canvas'); c.width = 512; c.height = 216;
    const g = c.getContext('2d'), W = 512, H = 216;
    let gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#efe8d6'); gr.addColorStop(0.45, '#d8cfba'); gr.addColorStop(1, '#a89e88'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,250,0.9)'; for (let x = 18; x < W; x += 52) g.fillRect(x, 14, 30, 4);
    const SH = ['#b5675c', '#c7a25e', '#7d9a6a', '#6c86a4', '#c2b273', '#8f7090'];
    for (let row = 0; row < 3; row++) {
      const y = 70 + row * 26, h = 26 - row * 6, a = 0.75 - row * 0.2;
      for (let x = -20 + row * 18; x < W; x += 96 - row * 14) {
        g.globalAlpha = a; g.fillStyle = '#e9e2d0'; g.fillRect(x, y - 3, 70 - row * 12, h + 4);
        for (let s = 0; s < 3; s++) { g.fillStyle = SH[(row * 3 + s + Math.floor(x / 96)) % SH.length]; g.fillRect(x + 3, y + s * (h / 3), 64 - row * 12, h / 3 - 2); }
      }
    }
    g.globalAlpha = 1;
    gr = g.createLinearGradient(0, 40, 0, 150); gr.addColorStop(0, 'rgba(240,232,214,0)'); gr.addColorStop(1, 'rgba(240,232,214,0.35)'); g.fillStyle = gr; g.fillRect(0, 40, W, 110);
    g.fillStyle = '#4a4648'; for (const x of [60, 190, 322, 452]) g.fillRect(x - 30, H - 46, 60, 26);
    g.fillStyle = '#9fd8cf'; for (const x of [60, 190, 322, 452]) g.fillRect(x - 5, H - 56, 10, 7);
    g.fillStyle = 'rgba(46,40,46,0.85)'; for (const [x, s] of [[128, 1], [388, 0.92]]) { g.beginPath(); g.arc(x, H - 98 * s, 7 * s, 0, 7); g.fill(); g.fillRect(x - 9 * s, H - 90 * s, 18 * s, 48 * s); }
    gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, 'rgba(160,190,230,0.22)'); gr.addColorStop(0.45, 'rgba(160,190,230,0.04)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.12)'); gr.addColorStop(1, 'rgba(160,190,230,0.18)');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.fillStyle = '#2a2b30'; g.fillRect(0, 0, W, 10); g.fillRect(0, 40, W, 5);
    for (const x of [0, 128, 252, 260, 384, 506]) g.fillRect(x, 0, 6, H);
    g.fillStyle = '#9a9ca2'; for (const x of [236, 270]) g.fillRect(x, 120, 4, 40);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const mat = new THREE.MeshBasicMaterial({ map: tex, color: 0x8e8c88 });
    for (const [x, z, ry] of [[60, -26.85, 0], [64, 15.85, Math.PI]]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(11.2, 4.7), mat); m.position.set(x, 2.75, z); m.rotation.y = ry; scene.add(m); }
  }
  signText('GROCERY', 60, 8.6, -42 + 11 + 0.45, 0, 30, 2.2);
  signText('SUPERMARKET', 64, 8.6, 28 - 8 - 0.45, Math.PI, 28, 2.2);
  signText('FOOD BANK', -55, 13, 70 + 9.56, 0, 13, 1.9, '#24310c');
  signText('CITY HALL', -30, 4.55, 22 - 13.1, Math.PI, 11, 0.9, '#c9f6ff', '#0d1a26');

  await pace();
  await pace();
  {
    const spots = lamps.filter(([x, z]) => free(x, z, 0.6) || true);
    const pool = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const poolMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vU; void main(){ vU = uv - 0.5; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 vU; void main(){ float d = length(vU * vec2(1.0, 1.0)) * 2.0; float a = pow(max(0.0, 1.0 - d), 2.2); gl_FragColor = vec4(vec3(1.0, 0.72, 0.42) * a * 0.55, 1.0); }',
    });
    const pools = new THREE.InstancedMesh(pool, poolMat, spots.length);
    const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.34, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffe2b0 }), spots.length);
    const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14, 0.18, 4.2, 6).translate(0, 2.1, 0), new THREE.MeshStandardMaterial({ color: 0x2a2633, roughness: 0.6 }), spots.length);
    const m = new THREE.Matrix4();
    spots.forEach(([x, z], i) => {
      m.makeScale(14, 1, 14).setPosition(x, 0.32, z); pools.setMatrixAt(i, m);
      m.makeTranslation(x, 4.4, z); bulbs.setMatrixAt(i, m);
      m.makeTranslation(x, 0, z); posts.setMatrixAt(i, m);
    });
    pools.renderOrder = 2;
    scene.add(pools, bulbs, posts);
  }

  await pace();
  const mound = (() => {
    const g = new THREE.PlaneGeometry(76, 56, 60, 44).rotateX(-Math.PI / 2);
    const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), a = Math.atan2(z, x);
      const r = Math.hypot(x / 34, z / 25) * (1 + 0.08 * Math.sin(a * 3 + 1) + 0.05 * Math.sin(a * 7));
      const h0 = 18 * Math.pow(clamp01(1 - r), 0.75);
      const step = 4.5, k = Math.floor(h0 / step), f = h0 / step - k;
      const y = Math.max(0, k * step + step * sstep(0.55, 1, f));
      p.setY(i, y);
      c.setHex(y < 0.2 ? C.cover : f > 0.55 ? C.soil : k < 2 ? C.cover : 0x8a7a58, THREE.SRGBColorSpace);
      const n = 0.9 + 0.2 * Math.abs(Math.sin(x * 1.7 + z * 2.3));
      col.set([c.r * n, c.g * n, c.b * n], i * 3);
    }
    g.computeVertexNormals();
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = new THREE.Mesh(g, MAT); m.castShadow = m.receiveShadow = true;
    m.position.set(175, 0.05, 98);
    scene.add(m);
    const gate = new THREE.Mesh(finish(merge([paint(block(-3, 0, -2.5, 3, 3.4, 2.5), C.white), paint(block(-3.3, 3.4, -2.8, 3.3, 3.8, 2.8), 0x5a5f58), paint(block(4, 0, -2, 14, 0.5, 2), 0x8a8780)])), MAT);
    gate.position.set(150, 0, 70); gate.castShadow = true; scene.add(gate);
    const add3 = (o) => { scene.add(o); return o; };
    const beamMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: 'varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = uv.y; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying float vY; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(abs(dot(normalize(vN), normalize(vV))), 2.5); gl_FragColor = vec4(vec3(1.0, 0.86, 0.66) * pow(vY, 1.8) * f * 0.3, 1.0); }',
    });
    const headMat = new THREE.MeshBasicMaterial({ color: 0xfff1d6 });
    const mastGeo = finish(merge([paint(block(-0.22, 0, -0.22, 0.22, 13, 0.22), 0x3a3640), paint(block(-1.3, 13, -0.4, 1.3, 13.5, 0.4), 0x3a3640)]));
    const target = new THREE.Vector3(), dir = new THREE.Vector3(), DOWN = new THREE.Vector3(0, -1, 0);
    [[140, 90], [210, 84], [198, 128], [150, 126]].forEach(([x, z]) => {
      const mast = add3(new THREE.Mesh(mastGeo, MAT)); mast.position.set(x, 0, z); mast.castShadow = true;
      const head = add3(new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.7, 0.7), headMat)); head.position.set(x, 12.7, z);
      target.set(175 + (x - 175) * 0.25, 4, 98 + (z - 98) * 0.25);
      dir.subVectors(target, head.position); const len = dir.length(); dir.normalize();
      const beam = add3(new THREE.Mesh(new THREE.ConeGeometry(len * 0.24, len, 24, 1, true).translate(0, -len / 2, 0), beamMat));
      beam.position.copy(head.position); beam.quaternion.setFromUnitVectors(DOWN, dir); beam.renderOrder = 2;
      head.lookAt(target);
    });
    const gantry = add3(new THREE.Mesh(finish(merge([paint(block(-0.3, 0, -6.4, 0.3, 8.6, -5.8), 0x3a3640), paint(block(-0.3, 0, 5.8, 0.3, 8.6, 6.4), 0x3a3640), paint(block(-0.45, 7, -6.4, 0.45, 8.9, 6.4), 0x241a2c)])), MAT));
    gantry.position.set(168, 0, 64);
    signText('LANDFILL · SCALE', 167.5, 7.95, 64, -Math.PI / 2, 11, 1.5, '#ffe7b0', '#2a1a08');
    {
      const rows = [];
      for (const z of [70.4, 73.8, 77.2]) {
        const gw = new THREE.CylinderGeometry(1.55, 1.55, 12, 14, 12, false, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).rotateY(Math.PI / 2).scale(1, 1.15, 1);
        const pa = gw.attributes.position;
        for (let i = 0; i < pa.count; i++) {
          const x = pa.getX(i), y = pa.getY(i), taper = 1 - Math.pow(Math.min(1, Math.abs(x) / 6), 6);
          pa.setY(i, y * taper + (y > 0.15 ? (Math.sin(x * 2.7 + z) * 0.5 + Math.sin(x * 7.1 + z * 3.0) * 0.5) * 0.16 * taper : 0));
        }
        gw.computeVertexNormals();
        rows.push(paint(gw.translate(139.5, 0.05, z), 0x5c3e24));
      }
      const wr = add3(new THREE.Mesh(finish(merge(rows)), MAT)); wr.castShadow = wr.receiveShadow = true;
      const m2 = add3(new THREE.Mesh(mastGeo, MAT)); m2.position.set(129, 0, 78); m2.scale.set(1, 0.7, 1);
      const h2 = add3(new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.7, 0.7), headMat)); h2.position.set(129, 9.1, 78); h2.lookAt(139.5, 0, 74);
      const N = 16, sp = new Float32Array(N * 3), sd = new Float32Array(N);
      for (let i = 0; i < N; i++) { sp.set([134.5 + (i % 6) * 2, 2.0, [70.4, 73.8, 77.2][i % 3]], i * 3); sd[i] = Math.random(); }
      const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sg.setAttribute('aSeed', new THREE.BufferAttribute(sd, 1));
      const st = add3(new THREE.Points(sg, new THREE.ShaderMaterial({
        uniforms: { uTime: U.uTime }, transparent: true, depthWrite: false,
        vertexShader: 'attribute float aSeed; uniform float uTime; varying float vA; void main(){ float t = fract(aSeed + uTime * 0.08); vec3 p = position + vec3(sin(aSeed * 30.0 + t * 3.0) * 0.6, t * 6.0, 0.0); vA = smoothstep(0.0, 0.25, t) * (1.0 - t) * 0.26; vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = (3.0 + t * 7.0) * 300.0 / -mv.z; }',
        fragmentShader: 'varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(vec3(1.0, 0.9, 0.78), vA * (1.0 - d * 2.0)); }',
      })));
      st.frustumCulled = false;
    }
    {
      const loader = add3(new THREE.Mesh(finish(merge([
        paint(block(-3.2, 1.2, -1.6, 2.2, 3.0, 1.6), 0xc9a32a), paint(block(-1.6, 3.0, -1.3, 0.8, 5.0, 1.3), 0x2a2a2e), paint(block(-1.5, 3.1, -1.32, 0.7, 4.8, 1.32), C.window),
        paint(block(2.2, 0.4, -1.9, 3.4, 2.2, 1.9), 0x8a8780),
        ...[-2.2, 1.0].map((x) => paint(new THREE.CylinderGeometry(1.1, 1.1, 3.6, 12).rotateX(Math.PI / 2).translate(x, 1.1, 0), 0x3a3a3a)),
      ])), MAT));
      loader.position.set(145, 0, 86); loader.rotation.y = 0.5; loader.castShadow = true;
      const beacon = add3(new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffa02a })));
      beacon.position.set(145 - 0.2, 5.4, 86 + 0.1);
      const halo = add3(new THREE.Mesh(new THREE.SphereGeometry(1.4, 12, 10), new THREE.MeshBasicMaterial({ color: 0xff8a20, transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending })));
      halo.position.copy(beacon.position);
    }
    for (const zz of [-1.1, 1.1]) { const h = add3(new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 6), headMat)); h.position.set(158 - 5.3, 2, 58.5 - zz); }
    const lamp = add3(new THREE.Mesh(new THREE.PlaneGeometry(16, 7).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 vU; void main(){ float a = vU.x * (1.0 - abs(vU.y - 0.5) * 2.0); gl_FragColor = vec4(vec3(1.0, 0.9, 0.72) * pow(max(a, 0.0), 1.4) * 0.6, 1.0); }',
    })));
    lamp.position.set(158 - 13.5, 0.35, 58.5); lamp.renderOrder = 2;
    {
      const N = 26, pos = new Float32Array(N * 3), seed = new Float32Array(N);
      for (let i = 0; i < N; i++) { const a = i * 2.4, r = 6 + (i % 5) * 4; pos.set([175 + Math.cos(a) * r, 10 + (i % 3) * 3, 98 + Math.sin(a) * r * 0.7], i * 3); seed[i] = Math.random(); }
      const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g2.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
      const steam = add3(new THREE.Points(g2, new THREE.ShaderMaterial({
        uniforms: { uTime: U.uTime }, transparent: true, depthWrite: false,
        vertexShader: 'attribute float aSeed; uniform float uTime; varying float vA; void main(){ float t = fract(aSeed + uTime * 0.05); vec3 p = position + vec3(sin(aSeed * 20.0 + t * 3.0) * 2.0, t * 16.0, t * 3.0); vA = smoothstep(0.0, 0.2, t) * (1.0 - t) * 0.09; vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = (5.0 + t * 14.0) * 300.0 / -mv.z; }',
        fragmentShader: 'varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(vec3(1.0, 0.78, 0.86), vA * (1.0 - d * 2.0)); }',
      })));
      steam.frustumCulled = false;
    }
    return m;
  })();

  await pace();
  const cartGeo = finish(merge([paint(block(-0.75, 0, -0.75, 0.75, 2.1, 0.75), C.cart), paint(block(-0.82, 2.1, -0.82, 0.82, 2.35, 0.82), C.cartLid), paint(new THREE.CylinderGeometry(0.3, 0.3, 1.7, 8).rotateZ(Math.PI / 2).translate(0, 0.3, -0.7), C.tyre)]));
  const carts = new THREE.InstancedMesh(cartGeo, MAT, cartSpots.length);
  await pace();
  {
    const m = new THREE.Matrix4();
    cartSpots.forEach((p, i) => { m.makeTranslation(p.x, 0.1, p.z); carts.setMatrixAt(i, m); carts.setColorAt(i, new THREE.Color(1, 1, 1)); });
    carts.castShadow = true; scene.add(carts);
  }

  await pace();
  const truckGeo = finish(merge([
    paint(block(-4.2, 1.1, -1.7, 2.2, 5.2, 1.7), C.cart), paint(block(-4.4, 4.6, -1.75, 2.2, 5.4, 1.75), C.cartLid),
    paint(block(2.2, 1.1, -1.6, 5.2, 4.4, 1.6), C.white), paint(block(4.2, 2.8, -1.62, 5.22, 4.1, 1.62), C.window),
    paint(block(-4.6, 0.9, -1.6, 5.2, 1.3, 1.6), 0x3a3a3a),
    ...[-3, -1, 3.8].flatMap((x) => [paint(new THREE.CylinderGeometry(0.9, 0.9, 3.6, 10).rotateX(Math.PI / 2).translate(x, 0.9, 0), C.tyre)]),
  ]));
  const ROUTES = [
    [[139, 0, -20], [139, 0, 0], [182, 0, 0], [182, 0, -78], [190, 0, -78]],
    [[121, 0, 20], [121, 0, 40], [182, 0, 40], [182, 0, 64], [156, 0, 64]],
    [[157, 0, -40], [157, 0, 0], [182, 0, 0], [182, 0, -78], [190, 0, -78]],
    [[104, 0, 0], [182, 0, 0], [182, 0, 64], [156, 0, 64]],
  ].map((pts) => { const cp = new THREE.CurvePath(); for (let i = 0; i < pts.length - 1; i++) cp.add(new THREE.LineCurve3(new THREE.Vector3(...pts[i]), new THREE.Vector3(...pts[i + 1]))); return cp; });
  const trucks = new THREE.InstancedMesh(truckGeo, MAT, ROUTES.length + 1);
  trucks.castShadow = true; scene.add(trucks);
  trucks.setMatrixAt(ROUTES.length, new THREE.Matrix4().makeScale(0.0001, 0.0001, 0.0001));
  { const parked = new THREE.Mesh(truckGeo, MAT); parked.position.set(158, 0, 58.5); parked.rotation.y = Math.PI; parked.castShadow = true; scene.add(parked); }
  const haul = new THREE.CurvePath();
  [[52, 0, -62], [100, 0, -62], [100, 0, 0], [182, 0, 0], [182, 0, 64], [158, 0, 64]].forEach((p, i, a) => { if (i) haul.add(new THREE.LineCurve3(new THREE.Vector3(...a[i - 1]), new THREE.Vector3(...p))); });
  const carGeo = (() => {
    const side = (pts, depth, bevel) => { const s = new THREE.Shape(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); s.closePath(); const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 4 }); g.translate(0, 0, -depth / 2); return g; };
    const body = side([[-2.1, 0.5], [-2.1, 1.2], [-1.95, 1.36], [-1.3, 1.42], [-0.86, 2.14], [-0.6, 2.28], [0.55, 2.28], [0.82, 2.14], [1.42, 1.42], [1.98, 1.26], [2.12, 1.05], [2.12, 0.5]], 1.78, 0.08);
    const glass = side([[-1.2, 1.5], [-0.82, 2.12], [0.56, 2.12], [1.3, 1.5]], 1.98, 0);
    const parts = [paint(body, 0xffffff), paint(glass, 0x1d232b), paint(block(-0.14, 1.5, -1.0, -0.06, 2.12, 1.0), 0xffffff),
      paint(block(2.1, 0.95, -0.86, 2.2, 1.18, -0.4), 0xfff4d2), paint(block(2.1, 0.95, 0.4, 2.2, 1.18, 0.86), 0xfff4d2),
      paint(block(-2.19, 1.0, -0.86, -2.09, 1.2, -0.42), 0xd0261c), paint(block(-2.19, 1.0, 0.42, -2.09, 1.2, 0.86), 0xd0261c),
      paint(block(-2.2, 0.5, -0.9, -2.08, 0.72, 0.9), 0x2b2c30), paint(block(2.08, 0.5, -0.9, 2.2, 0.72, 0.9), 0x2b2c30)];
    for (const x of [-1.32, 1.34]) for (const z of [-0.86, 0.86]) parts.push(paint(new THREE.CylinderGeometry(0.5, 0.5, 0.36, 14).rotateX(Math.PI / 2).translate(x, 0.5, z), C.tyre), paint(new THREE.CylinderGeometry(0.26, 0.26, 0.4, 10).rotateX(Math.PI / 2).translate(x, 0.5, z), 0xb9bcc2));
    return finish(merge(parts));
  })();
  const PAINT = [0x5e2420, 0x23344d, 0x9a978f, 0x1f1f22, 0x4c5056, 0x2b3f33, 0x2b2b2e, 0x6b6e73];
  const parked = [];
  for (let i = 0; i < 12; i++) for (const z of [-25, -11]) if (rnd() < 0.7) parked.push([41.8 + i * 3.6, z, Math.PI / 2]);
  const movers = [];
  for (let i = 0; i < 14; i++) movers.push({ z: i % 2 ? 0 : 40, dir: i % 4 < 2 ? 1 : -1, off: rnd(), speed: 0.025 + rnd() * 0.02 });
  const cars = new THREE.InstancedMesh(carGeo, MAT, parked.length + movers.length);
  await pace();
  {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    parked.forEach(([x, z, r], i) => { q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r); m.compose(new THREE.Vector3(x, 0.1, z), q, new THREE.Vector3(0.8, 0.8, 0.8)); cars.setMatrixAt(i, m); });
    for (let i = 0; i < parked.length + movers.length; i++) { c.setHex(pick(PAINT), THREE.SRGBColorSpace); cars.setColorAt(i, c); }
    cars.castShadow = true; scene.add(cars);
  }

  await pace();
  const maxPeople = 34;
  const bodyGeo = finish(merge([
    paint(block(-0.75, 0, -0.35, -0.12, 2.5, 0.35), 0x3b3f4a), paint(block(0.12, 0, -0.35, 0.75, 2.5, 0.35), 0x3b3f4a),
    paint(block(-0.85, 2.4, -0.5, 0.85, 4.45, 0.5), 0xffffff), paint(block(-0.68, 4.45, -0.42, 0.68, 4.75, 0.42), 0xffffff),
    paint(block(-0.3, 4.75, -0.3, 0.3, 4.95, 0.3), 0xd8c4a8),
    paint(block(-1.25, 2.6, -0.32, -0.85, 4.5, 0.32), 0xffffff), paint(block(0.85, 2.6, -0.32, 1.25, 4.5, 0.32), 0xffffff),
  ]));
  const headGeo = finish(merge([paint(new THREE.SphereGeometry(0.62, 10, 8).translate(0, 5.3, 0), 0xffffff)]));
  const people = new THREE.InstancedMesh(bodyGeo, MAT, maxPeople), heads = new THREE.InstancedMesh(headGeo, MAT, maxPeople);
  const capGeo = finish(merge([paint(new THREE.SphereGeometry(0.67, 12, 8, Math.PI, Math.PI, 0, Math.PI * 0.62).translate(0, 5.32, -0.02), 0xffffff),
    paint(new THREE.SphereGeometry(0.67, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.26).translate(0, 5.33, 0), 0xffffff)]));
  const caps = new THREE.InstancedMesh(capGeo, MAT, maxPeople), capCols = [];
  const CAP_TAIL = [0x2a1e16, 0x3a2a20, 0xc8392e].map((h) => new THREE.Color().setHex(h, THREE.SRGBColorSpace));
  const headCols = [], TAIL = [0xd9ae88, 0xb07a52, 0xe0b894].map((h) => new THREE.Color().setHex(h, THREE.SRGBColorSpace)), CAM_FB = [-6, 120];
  await pace();
  {
    const coats = [0x7a4440, 0x3a5a7e, 0x66664a, 0x5e4e6a, 0x8a7048, 0x3c6458, 0x60606a, 0x8a4e3c], skins = [0xc8a07e, 0x3a2e26, 0xc8392e, 0x9a6a4a, 0x34508a, 0xe0b894, 0x8a8a90, 0x6e4a32], c = new THREE.Color();
    const faces = [0xd9ae88, 0xb07a52, 0xe0b894, 0x8a5a3a, 0xc8a07e, 0x6e4a32], hair = [0x2a1e16, 0x3a2a20, 0x1a1614, 0x5a4030, 0xc8392e, 0x34508a, 0x8a8a90, 0x2a1e16];
    for (let i = 0; i < maxPeople; i++) {
      c.setHex(pick(coats), THREE.SRGBColorSpace); people.setColorAt(i, c);
      c.setHex(pick(faces), THREE.SRGBColorSpace); heads.setColorAt(i, c); headCols.push(c.clone());
      c.setHex(pick(hair), THREE.SRGBColorSpace); caps.setColorAt(i, c); capCols.push(c.clone());
    }
    void skins;
    people.castShadow = heads.castShadow = caps.castShadow = true;
    scene.add(caps);
    scene.add(people, heads);
  }
  const umbs = new THREE.InstancedMesh(finish(merge([
    paint(new THREE.ConeGeometry(1.75, 0.75, 10).translate(0, 7.05, 0), 0xffffff),
    paint(block(-0.05, 4.2, -0.05, 0.05, 6.8, 0.05).translate(0.55, 0, 0), 0x2a2a2e),
  ])), MAT, maxPeople);
  await pace();
  {
    const cols = [0x18161f, 0x18161f, 0x22283c, 0xb8287a, 0x1d8fae, 0x3a2350, 0x18161f, 0x8a2050], c = new THREE.Color();
    for (let i = 0; i < maxPeople; i++) { c.setHex(cols[(i * 5 + 3) % cols.length], THREE.SRGBColorSpace); umbs.setColorAt(i, c); }
    umbs.castShadow = true;
  }
  const SLIM = new THREE.Vector3(0.78, 1, 0.82);

  await pace();
  await pace();
  {
    const N = stacks.length * 18, pos = new Float32Array(N * 3), seed = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) { const st = stacks[i % stacks.length]; pos.set([st.x, st.y, st.z], i * 3); seed.set([Math.random(), Math.random()], i * 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 2));
    const smoke = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime },
      vertexShader: `attribute vec2 aSeed; uniform float uTime; varying float vA;
        void main(){ float t = fract(aSeed.x + uTime * 0.06);
          vec3 p = position + vec3(t * 26.0 + sin(aSeed.y * 30.0 + t * 4.0) * 2.0, t * 22.0, t * 8.0 + cos(aSeed.y * 20.0) * 2.0);
          vA = smoothstep(0.0, 0.12, t) * (1.0 - t) * 0.3;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vA *= smoothstep(150.0, 260.0, -mv.z);
          gl_Position = projectionMatrix * mv; gl_PointSize = (5.0 + t * 26.0) * 300.0 / -mv.z; }`,
      fragmentShader: 'varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(vec3(0.82, 0.8, 0.76), vA * (1.0 - d * 2.0)); }',
      transparent: true, depthWrite: false,
    }));
    smoke.frustumCulled = false;
    scene.add(smoke);
  }

  await pace();
  const flowsToLandfill = [
    [PLACES.stores, new THREE.Vector3(120, 30, 40), PLACES.landfill],
    [PLACES.mcmaster, new THREE.Vector3(0, 50, 30), PLACES.landfill],
    [PLACES.homes, new THREE.Vector3(170, 26, 40), PLACES.landfill],
    [PLACES.wholesale, new THREE.Vector3(120, 34, 96), PLACES.landfill],
  ].map((pts) => new THREE.QuadraticBezierCurve3(...pts.map((p) => p.clone())));
  const flowToBank = new THREE.QuadraticBezierCurve3(PLACES.stores.clone(), new THREE.Vector3(10, 60, 50), PLACES.foodbank.clone());
  function flowPoints(curves, n, color, uniformName) {
    const seed = [];
    const per = Math.floor(n / curves.length);
    curves.forEach((c, ci) => { for (let i = 0; i < per; i++) seed.push(Math.random(), ci, Math.random(), 0); });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((seed.length / 4) * 3), 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(new Float32Array(seed), 4));
    const ctrl = []; curves.forEach((c) => ctrl.push(c.v0, c.v1, c.v2)); while (ctrl.length < 12) ctrl.push(new THREE.Vector3());
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, uOn: U[uniformName], uLow: U.uLow, uCtrl: { value: ctrl }, uColor: { value: new THREE.Color(color) } },
      vertexShader: `attribute vec4 aSeed; uniform float uTime; uniform float uOn; uniform float uLow; uniform vec3 uCtrl[12]; varying float vA;
        void main(){ int ci = int(aSeed.y);
          vec3 a = uCtrl[ci * 3], b = uCtrl[ci * 3 + 1], c = uCtrl[ci * 3 + 2];
          float t = fract(aSeed.x + uTime * (0.08 + aSeed.z * 0.05));
          vec3 p = mix(mix(a, b, t), mix(b, c, t), t) + vec3(sin(aSeed.z * 40.0 + t * 6.0), cos(aSeed.x * 30.0 + t * 5.0), 0.0) * 1.6;
          vA = uOn * smoothstep(0.0, 0.08, t) * smoothstep(1.0, 0.85, t);
          vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = 6.5 * 300.0 / -mv.z;
          vA *= mix(smoothstep(150.0, 230.0, -mv.z), 1.0, uLow); }`,
      fragmentShader: 'uniform vec3 uColor; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(uColor, vA * (1.0 - d * 1.6)); }',
      transparent: true, depthWrite: false,
    });
    const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; scene.add(pts); return pts;
  }
  U.uWaste = { value: 0 }; U.uRescue = { value: 0 };
  flowPoints(flowsToLandfill, Math.round(520 * Math.max(0.5, density)), '#f0a24a', 'uWaste');
  const ribbonMat = new THREE.MeshBasicMaterial({ color: 0xf0a24a, transparent: true, opacity: 0, depthWrite: false });
  await pace();
  flowsToLandfill.forEach((c) => { const m = new THREE.Mesh(new THREE.TubeGeometry(c, 48, 1.1, 6, false), ribbonMat); m.frustumCulled = false; scene.add(m); });
  flowPoints([flowToBank], Math.round(160 * Math.max(0.5, density)), '#b8e26b', 'uRescue');

  const arcGeo = new THREE.BufferGeometry().setFromPoints(flowToBank.getPoints(60));
  const dashed = new THREE.Line(arcGeo, new THREE.LineDashedMaterial({ color: 0xb8e26b, dashSize: 4, gapSize: 4, transparent: true, opacity: 0 }));
  dashed.computeLineDistances(); scene.add(dashed);
  const solid = new THREE.Mesh(new THREE.TubeGeometry(flowToBank, 80, 1.7, 8, false), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: U.uTime, opacity: { value: 0 } },
    vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime; uniform float opacity; varying vec2 vU;
      void main(){ float pulse = pow(fract(vU.x * 4.0 - uTime * 0.5), 6.0); float edge = 0.55 + 0.45 * sin(vU.y * 6.2832);
        gl_FragColor = vec4(vec3(0.72, 1.0, 0.42) * (0.55 + 1.6 * pulse) * edge * opacity, 1.0); }`,
  }));
  scene.add(solid);
  const halo = new THREE.Mesh(new THREE.TubeGeometry(flowToBank, 80, 4.2, 8, false), new THREE.MeshBasicMaterial({ color: 0x9ee05a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  scene.add(halo);
  solid.material.__halo = halo;

  const arrowMatWaste = new THREE.MeshBasicMaterial({ color: 0xf0a24a, transparent: true, opacity: 0.6, depthWrite: false });
  const arrowMatBank = new THREE.MeshBasicMaterial({ color: 0xb8e26b, transparent: true, opacity: 0, depthWrite: false });
  const arrowsOn = (curve, mat, group) => {
    const up = new THREE.Vector3(0, 1, 0), tan = new THREE.Vector3();
    [[0.34, 3.2, 6.5], [0.66, 3.2, 6.5], [0.985, 5, 11]].forEach(([u, r, len]) => {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(r, len, 12), mat);
      curve.getPoint(u, cone.position); curve.getTangent(u, tan);
      cone.quaternion.setFromUnitVectors(up, tan.normalize());
      cone.frustumCulled = false; group.add(cone);
    });
  };
  const arrows = new THREE.Group(), bankArrows = new THREE.Group();
  flowsToLandfill.forEach((c) => arrowsOn(c, arrowMatWaste, arrows));
  arrowsOn(flowToBank, arrowMatBank, bankArrows);
  scene.add(arrows, bankArrows);

  const bag = new THREE.Group();
  await pace();
  {
    const body = new THREE.Mesh(new THREE.BoxGeometry(3.2, 4, 2.4).translate(0, 2, 0), new THREE.MeshBasicMaterial({ color: 0xf2dcae }));
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(1.5, 10, 8).scale(1, 0.8, 0.8).translate(0.2, 4.4, 0), new THREE.MeshBasicMaterial({ color: 0x7cc24a }));
    const loaf = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 2.6, 8).rotateZ(0.5).translate(-0.9, 4.6, 0.2), new THREE.MeshBasicMaterial({ color: 0xd9a05a }));
    const halo = new THREE.Mesh(new THREE.SphereGeometry(4.4, 20, 14).translate(0, 2.6, 0), new THREE.MeshBasicMaterial({ color: 0xffe2a8, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending }));
    bag.add(halo, body, leaf, loaf);
    bag.userData.halo = halo;
    bag.visible = false;
    scene.add(bag);
  }

  await pace();
  let state = 0, cur = 0, propCur = 0, propTarget = 0, low = 1;
  const tmpM = new THREE.Matrix4(), tmpP = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpT = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), ZERO = new THREE.Vector3(0.0001, 0.0001, 0.0001);
  const Y = new THREE.Vector3(0, 1, 0);
  function apply(k, p) {
    mound.scale.set(lerp(1, 1.45, k) * lerp(1, 0.9, p), lerp(0.6, 1.25, k) * lerp(1, 0.85, p), lerp(1, 1.3, k) * lerp(1, 0.92, p));
    U.uWaste.value = lerp(0.5, 1, k) * lerp(1, 0.4, p);
    ribbonMat.opacity = lerp(0.3, 0.42, k) * lerp(1, 0.4, p) * low; ribbonMat.visible = low > 0.02;
    arrowMatWaste.opacity = lerp(0.62, 0.95, k) * lerp(1, 0.38, p);
    U.uRescue.value = p;
    dashed.material.opacity = (1 - p) * lerp(0.6, 0.95, k) * low; dashed.visible = low > 0.02;
    solid.material.uniforms.opacity.value = p * low; halo.material.opacity = p * 0.16 * low;
    solid.visible = halo.visible = p > 0.01;
    arrowMatBank.opacity = p; bankArrows.visible = p > 0.01 && !bankArrows.userData.quiet;
    const dusk = k * (1 - 0.8 * p);
    sun.intensity = lerp(2.7, 2.3, dusk); hemi.intensity = lerp(0.5, 0.42, dusk);
    glowMat.opacity = 1; glowMesh.visible = true;
    glowMat.color.setRGB(1, lerp(0.86, 0.74, dusk), lerp(0.6, 0.42, dusk), THREE.SRGBColorSpace);
    const n = Math.round(lerp(24, maxPeople, k) - p * 14);
    for (let i = 0; i < maxPeople; i++) {
      const u = Math.min(1, i / (maxPeople - 1));
      qPath.getPointAt(u, tmpP); qPath.getTangentAt(u, tmpT);
      tmpQ.setFromAxisAngle(Y, Math.atan2(-tmpT.x, -tmpT.z) + (i % 3 - 1) * 0.25 + (i % 4 === 1 ? 1.35 : 0));
      const tail = i < n && i >= 8 && i <= 10;
      if (tail) tmpQ.setFromAxisAngle(Y, Math.atan2(CAM_FB[0] - tmpP.x, CAM_FB[1] - tmpP.z) + (i - 9) * 0.45);
      heads.setColorAt(i, tail ? TAIL[i - 8] : headCols[i]);
      caps.setColorAt(i, tail ? CAP_TAIL[i - 8] : capCols[i]);
      tmpP.x += Math.sin(i * 2.3) * 0.8; tmpP.y = 0.2;
      const kid = i % 7 === 3, sk = kid ? 0.7 : 0.94 + (i % 5) * 0.03;
      tmpM.compose(tmpP, tmpQ, i < n ? tmpT.set(sk, sk, sk) : ZERO);
      heads.setMatrixAt(i, tmpM); caps.setMatrixAt(i, tmpM);
      umbs.setMatrixAt(i, i < n && i % 4 !== 2 && !kid ? tmpM : tmpM.compose(tmpP, tmpQ, ZERO));
      tmpM.compose(tmpP, tmpQ, i < n ? tmpT.set(SLIM.x * sk, sk, SLIM.z * sk) : ZERO);
      people.setMatrixAt(i, tmpM);
    }
    people.instanceMatrix.needsUpdate = heads.instanceMatrix.needsUpdate = caps.instanceMatrix.needsUpdate = umbs.instanceMatrix.needsUpdate = true;
    if (heads.instanceColor) heads.instanceColor.needsUpdate = true;
    if (caps.instanceColor) caps.instanceColor.needsUpdate = true;
    cartSpots.forEach((c, i) => { tmpM.compose(tmpP.set(c.x, 0.1, c.z), tmpQ.identity(), tmpT.set(1, 1 + k * (i % 2) * 0.35, 1)); carts.setMatrixAt(i, tmpM); });
    carts.instanceMatrix.needsUpdate = true;
  }
  apply(0, 0);

  return {
    scene, uniforms: U,
    get state() { return state; },
    setState(v, instant = false) { state = v; if (instant) { cur = v >= 1 ? 1 : 0; apply(cur, propCur); } },
    setProposal(v, instant = false) { propTarget = v ? 1 : 0; if (instant) { propCur = propTarget; apply(cur, propCur); } },
    paths: { haul, toBank: flowToBank, toLandfill: flowsToLandfill[0] },
    setBag(p, scale = 1) { bag.visible = !!p; if (p) { bag.position.copy(p); bag.scale.setScalar(scale); } },
    setExplainer(on) { arrows.visible = !on; bankArrows.userData.quiet = on; bankArrows.visible = !on && arrowMatBank.opacity > 0.01; },
    setTourTruck(f) {
      if (f == null) { tmpM.makeScale(0.0001, 0.0001, 0.0001); trucks.setMatrixAt(ROUTES.length, tmpM); trucks.instanceMatrix.needsUpdate = true; return null; }
      haul.getPointAt(clamp01(f), tmpP); haul.getTangentAt(clamp01(f), tmpT);
      tmpQ.setFromAxisAngle(Y, Math.atan2(-tmpT.z, tmpT.x));
      tmpP.y = 0.2;
      tmpM.compose(tmpP, tmpQ, ONE);
      trucks.setMatrixAt(ROUTES.length, tmpM); trucks.instanceMatrix.needsUpdate = true;
      return tmpP.clone();
    },
    setCameraHeight(y) { const l = clamp01((y - 70) / 80); if (Math.abs(l - low) > 0.01) { low = l; U.uLow.value = l; apply(smooth(clamp01(cur)), smooth(clamp01(propCur))); } },
    update(dt, t, reduced) {
      U.uTime.value = reduced ? 3 : t;
      if (bag.visible && !reduced) bag.userData.halo.scale.setScalar(1 + 0.12 * Math.sin(t * 5));
      const tgt = state >= 1 ? 1 : 0;
      if (Math.abs(cur - tgt) > 0.001 || Math.abs(propCur - propTarget) > 0.001) {
        const k = 1 - Math.exp(-dt * 1.6);
        cur += (tgt - cur) * k; propCur += (propTarget - propCur) * k;
        apply(smooth(clamp01(cur)), smooth(clamp01(propCur)));
      }
      ROUTES.forEach((route, i) => {
        const ph = ((reduced ? 0.3 : t * 0.04) + i * 0.27) % 2, f = ph < 1 ? ph : 2 - ph;
        route.getPointAt(f, tmpP); route.getTangentAt(f, tmpT);
        if (ph >= 1) tmpT.negate();
        tmpQ.setFromAxisAngle(Y, Math.atan2(-tmpT.z, tmpT.x));
        tmpP.y = 0.2; tmpP.addScaledVector(tmpT.set(-tmpT.z, 0, tmpT.x).normalize(), 1.6);
        tmpM.compose(tmpP, tmpQ, ONE);
        trucks.setMatrixAt(i, tmpM);
      });
      trucks.instanceMatrix.needsUpdate = true;
      movers.forEach((c, i) => {
        const f = ((reduced ? c.off : c.off + t * c.speed) % 1 + 1) % 1, x = c.dir > 0 ? lerp(-86, 228, f) : lerp(228, -86, f);
        tmpQ.setFromAxisAngle(Y, c.dir > 0 ? 0 : Math.PI);
        tmpM.compose(tmpP.set(x, 0.2, c.z + c.dir * 1.8), tmpQ, tmpT.set(0.8, 0.8, 0.8));
        cars.setMatrixAt(parked.length + i, tmpM);
      });
      cars.instanceMatrix.needsUpdate = true;
    },
  };
}
