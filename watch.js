// Procedural 38 mm three-hand date automatic. Units: 1 = 1 mm. Watch face points +Z.
// All surface detail is generated here as high-resolution normal / roughness / anisotropy maps (no downloads).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const TAU = Math.PI * 2;
const DIAL_R = 15.5;
let MAX_ANISO = 8;
let Q = 1; // texture resolution scale (0.5 on phones)
const px2 = n => Math.max(256, Math.round(n * Q));

// ---------- seeded noise ----------
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function noise1D(n, smooth = 2) { // smoothed white noise, wraps around, normalised to [0,1]
  let a = Float32Array.from({ length: n }, rnd);
  for (let p = 0; p < smooth; p++) {
    const b = new Float32Array(n);
    for (let i = 0; i < n; i++) b[i] = (a[(i - 1 + n) % n] + 2 * a[i] + a[(i + 1) % n]) / 4;
    a = b;
  }
  let lo = Infinity, hi = -Infinity;
  for (const v of a) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  return a.map(v => (v - lo) / (hi - lo));
}

// ---------- texture builders ----------
function dataTex(data, size, { repeat = 1, wrap = true } = {}) {
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.repeat.set(repeat, repeat);
  t.magFilter = THREE.LinearFilter; // DataTexture defaults to Nearest + no mips: blocky artifacts
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = MAX_ANISO;
  t.needsUpdate = true;
  return t;
}
// height field -> tangent-space normal map (DataTexture rows run along +v)
function normalFromHeight(h, size, strength, wrap = true) {
  const d = new Uint8Array(size * size * 4);
  const at = (i, j) => {
    if (wrap) { i = (i + size) % size; j = (j + size) % size; }
    else { i = Math.min(size - 1, Math.max(0, i)); j = Math.min(size - 1, Math.max(0, j)); }
    return h[j * size + i];
  };
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const nx = -(at(i + 1, j) - at(i - 1, j)) * strength, ny = -(at(i, j + 1) - at(i, j - 1)) * strength;
    const l = Math.hypot(nx, ny, 1), k = (j * size + i) * 4;
    d[k] = (nx / l * 0.5 + 0.5) * 255; d[k + 1] = (ny / l * 0.5 + 0.5) * 255; d[k + 2] = (1 / l * 0.5 + 0.5) * 255; d[k + 3] = 255;
  }
  return d;
}
// grey map from a [0,1] field mapped to [lo,hi] (roughness reads G)
function greyFrom(h, size, lo, hi) {
  const d = new Uint8Array(size * size * 4);
  for (let p = 0; p < size * size; p++) { const v = (lo + (hi - lo) * h[p]) * 255; d[p * 4] = d[p * 4 + 1] = d[p * 4 + 2] = v; d[p * 4 + 3] = 255; }
  return d;
}

// Linear brushing: fine grooves running along v.
function brushedLinear(size = 2048) {
  const a = noise1D(size, 1), b = noise1D(size, 3), c = noise1D(size / 8, 2);
  const h = new Float32Array(size * size);
  for (let j = 0; j < size; j++) {
    const shift = Math.floor(c[(j >> 4) % c.length] * 9);
    for (let i = 0; i < size; i++) h[j * size + i] = 0.65 * a[i] + 0.35 * b[(i + shift) % size];
  }
  return { normal: normalFromHeight(h, size, 0.9), rough: greyFrom(h, size, 0.7, 1.0), size };
}
// Circular (concentric) brushing around the texture centre, with matching anisotropy directions.
function brushedCircular(size = 2048) {
  const ring = noise1D(size, 1), ring2 = noise1D(size, 3);
  const h = new Float32Array(size * size), an = new Uint8Array(size * size * 4), c = size / 2;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const dx = i - c + 0.5, dy = j - c + 0.5, r = Math.hypot(dx, dy) || 1, p = j * size + i;
    h[p] = 0.6 * ring[Math.floor(r * 1.6) % size] + 0.4 * ring2[Math.floor(r * 0.7) % size];
    an[p * 4] = (-dy / r * 0.5 + 0.5) * 255; an[p * 4 + 1] = (dx / r * 0.5 + 0.5) * 255; an[p * 4 + 2] = 255; an[p * 4 + 3] = 255;
  }
  return { normal: normalFromHeight(h, size, 0.7, false), rough: greyFrom(h, size, 0.7, 1.0), aniso: an, size };
}
// Côtes de Genève: parallel rounded bands with a slight arc.
function cotes(size = 1024, bands = 4) {
  const h = new Float32Array(size * size), w = size / bands;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const off = 0.18 * w * Math.cos(j / size * TAU);
    const f = (((i + off) % w) + w) % w / w;
    h[j * size + i] = Math.sqrt(Math.max(0, 1 - (2 * f - 1) ** 2));
  }
  return { normal: normalFromHeight(h, size, 6), rough: greyFrom(h, size, 1.0, 0.6), size };
}
// Perlage: overlapping spots, each with fine concentric graining.
function perlage(size = 1024, per = 8) {
  const h = new Float32Array(size * size).fill(0.5), g = size / per, R = g * 0.62;
  for (let row = 0; row < per; row++) for (let col = 0; col < per; col++) {
    const cx = col * g + (row % 2) * g / 2, cy = row * g;
    for (let y = Math.floor(cy - R); y <= cy + R; y++) for (let x = Math.floor(cx - R); x <= cx + R; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d > R) continue;
      const xi = (x + size) % size, yi = (y + size) % size;
      h[yi * size + xi] = 0.5 + 0.35 * Math.cos(d * 0.9) * (1 - d / R) + 0.15 * (1 - d / R);
    }
  }
  return { normal: normalFromHeight(h, size, 1.6), rough: greyFrom(h, size, 1.0, 0.7), size };
}
// Polished steel micro-variation: gentle roughness noise, no visible pattern.
function microNoise(size = 512) {
  const h = new Float32Array(size * size);
  for (let p = 0; p < h.length; p++) h[p] = rnd();
  return { rough: greyFrom(h, size, 0.75, 1.0), size };
}

function canvasTex(size, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = MAX_ANISO;
  return t;
}

// Dial print (brand, script, minute track).
function drawDialPrint(g, s, ink, base, red) {
  const px = s / (DIAL_R * 2), c = s / 2;
  if (base) { g.fillStyle = base; g.fillRect(0, 0, s, s); }
  const P = (x, y) => [c + x * px, c - y * px];
  g.strokeStyle = ink; g.fillStyle = ink;
  for (let i = 0; i < 60; i++) {
    const a = i / 60 * TAU, hour = i % 5 === 0;
    const r1 = hour ? 14.35 : 14.7, r2 = 15.2;
    g.lineWidth = (hour ? 0.22 : 0.11) * px;
    g.beginPath();
    g.moveTo(...P(Math.sin(a) * r1, Math.cos(a) * r1));
    g.lineTo(...P(Math.sin(a) * r2, Math.cos(a) * r2));
    g.stroke();
  }
  g.lineWidth = 0.06 * px; g.globalAlpha = 0.35;
  g.beginPath(); g.arc(c, c, 8.6 * px, 0, TAU); g.stroke(); g.globalAlpha = 1;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `600 ${1.25 * px}px "Segoe UI", Arial, sans-serif`;
  g.letterSpacing = `${0.32 * px}px`;
  g.fillText('FOSSIL', ...P(0.16, 7.0));
  g.letterSpacing = '0px';
  g.font = `italic 400 ${1.9 * px}px "Segoe Script", "Brush Script MT", "Palatino Linotype", serif`;
  g.fillText('Signature', ...P(0, 4.8));
  g.fillStyle = red;
  g.font = `600 ${0.7 * px}px "Segoe UI", Arial, sans-serif`;
  g.letterSpacing = `${0.2 * px}px`;
  g.fillText('AUTOMATIC', ...P(0.1, -6.4));
  g.letterSpacing = '0px';
}

// Dial anisotropy: sunray outside (tangential), CD-cut inside (radial).
function dialAniso(size = 1024) {
  const d = new Uint8Array(size * size * 4), c = size / 2, inner = 8.6 / DIAL_R * c;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const dx = i - c + 0.5, dy = j - c + 0.5, r = Math.hypot(dx, dy) || 1;
    let x = dx / r, y = dy / r;
    if (r > inner) [x, y] = [-y, x];
    const k = (j * size + i) * 4;
    d[k] = (x * 0.5 + 0.5) * 255; d[k + 1] = (y * 0.5 + 0.5) * 255; d[k + 2] = 255; d[k + 3] = 255;
  }
  return dataTex(d, size, { wrap: false });
}

function dateWheelTex(day) {
  return canvasTex(px2(2048), (g, s) => {
    const c = s / 2, px = s / (14.2 * 2);
    g.fillStyle = '#0d0e10'; g.fillRect(0, 0, s, s);
    g.fillStyle = '#ecebe6'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `500 ${1.75 * px}px "Segoe UI", Arial, sans-serif`;
    for (let n = 1; n <= 31; n++) {
      const th = -Math.PI / 2 - (n - day) * TAU / 31;
      g.save();
      g.translate(c + Math.cos(th) * 12.45 * px, c - Math.sin(th) * 12.45 * px);
      g.rotate(-(th + Math.PI / 2));
      g.fillText(String(n), 0, 0);
      g.restore();
    }
  });
}

// ---------- geometry helpers ----------
// Round every corner of a closed (r,z) profile so lathe normals stay clean on the edges.
function fillet(pts, rad = 0.22, steps = 5) {
  const out = [], n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[(i - 1 + n) % n], c = pts[i], q = pts[(i + 1) % n];
    const l1 = Math.hypot(c[0] - p[0], c[1] - p[1]), l2 = Math.hypot(q[0] - c[0], q[1] - c[1]);
    const t = Math.min(rad, l1 / 2.2, l2 / 2.2);
    const a = [c[0] + (p[0] - c[0]) / l1 * t, c[1] + (p[1] - c[1]) / l1 * t];
    const b = [c[0] + (q[0] - c[0]) / l2 * t, c[1] + (q[1] - c[1]) / l2 * t];
    for (let s = 0; s <= steps; s++) {
      const u = s / steps, k0 = (1 - u) ** 2, k1 = 2 * u * (1 - u), k2 = u * u;
      out.push([k0 * a[0] + k1 * c[0] + k2 * b[0], k0 * a[1] + k1 * c[1] + k2 * b[1]]);
    }
  }
  out.push(out[0]);
  return out;
}
const lathe = (pts, seg = 160) => {
  const g = new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(Math.max(r, 0), z)), seg);
  g.rotateX(Math.PI / 2); // lathe axis Y -> Z
  return g;
};
const cylZ = (r, h, seg = 64) => new THREE.CylinderGeometry(r, r, h, seg).rotateX(Math.PI / 2);
const scaleUV = (geo, k) => { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * k, uv.getY(i) * k); return geo; };
const planarUV = (geo, R) => {
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / (2 * R) + 0.5, p.getY(i) / (2 * R) + 0.5);
  return geo;
};
function gearShape(r, teeth, hole) {
  const s = new THREE.Shape();
  for (let i = 0; i <= teeth * 4; i++) {
    const a = i / (teeth * 4) * TAU, rr = (i % 4 < 2) ? r : r * 0.9;
    i ? s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : s.moveTo(rr, 0);
  }
  const h = new THREE.Path(); h.absarc(0, 0, hole, 0, TAU, true); s.holes.push(h);
  return s;
}
const extrude = (shape, depth, bevel = 0, segs = 3) => new THREE.ExtrudeGeometry(shape, {
  depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: segs, curveSegments: 64,
});
// Flat-shaded triangle soup from [[x,y,z]x3] faces (each face keeps its own normal: polished facets).
function facets(tris) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(2), 3));
  g.computeVertexNormals();
  return g;
}
// Dauphine/lance hand: knife edges, raised centre ridge, so each half catches light differently.
function facetedHand(halfW, shoulderY, tipY, tailY, ridge) {
  const BL = [-halfW * 0.72, tailY, 0], BR = [halfW * 0.72, tailY, 0], SL = [-halfW, shoulderY, 0], SR = [halfW, shoulderY, 0];
  const T = [0, tipY, 0], C0 = [0, tailY, ridge], CS = [0, shoulderY, ridge];
  return facets([[BL, C0, CS], [BL, CS, SL], [SL, CS, T], [C0, BR, SR], [C0, SR, CS], [CS, SR, T], [BL, BR, C0],
    [BL, SL, T], [BL, T, SR], [BL, SR, BR]]); // last three: flat underside, facing -z
}
// Applied index: a thin plinth with a roofed, faceted top.
function facetedBaton(w, l, base, ridge) {
  const x = w / 2, y = l / 2, z0 = base, z1 = base + ridge, e = l * 0.12;
  const BL = [-x, -y, z0], BR = [x, -y, z0], TR = [x, y, z0], TL = [-x, y, z0], C0 = [0, -y + e, z1], C1 = [0, y - e, z1];
  const bl = [-x, -y, 0], br = [x, -y, 0], tr = [x, y, 0], tl = [-x, y, 0];
  return facets([[BL, C0, C1], [BL, C1, TL], [C0, BR, TR], [C0, TR, C1], [BL, BR, C0], [C1, TR, TL],
    [bl, br, BR], [bl, BR, BL], [br, tr, TR], [br, TR, BR], [tr, tl, TL], [tr, TL, TR], [tl, bl, BL], [tl, BL, TL]]);
}
// Micro-relief under the dial lacquer: radial sunray lines outside, concentric CD grooves inside.
function dialGrain(size) {
  const ang = noise1D(4096, 0), rings = noise1D(size, 0), h = new Float32Array(size * size), c = size / 2, inner = 8.6 / DIAL_R * c;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const dx = i - c + 0.5, dy = j - c + 0.5, r = Math.hypot(dx, dy);
    h[j * size + i] = r > inner ? ang[Math.floor((Math.atan2(dy, dx) / TAU + 0.5) * 4096) % 4096] : rings[Math.floor(r * 2.2) % size];
  }
  return dataTex(normalFromHeight(h, size, 0.35, false), size, { wrap: false });
}
const poly = pts => { const s = new THREE.Shape(); pts.forEach(([x, y], i) => i ? s.lineTo(x, y) : s.moveTo(x, y)); return s; };

// ---------- materials ----------
function makeMaterials() {
  const lin = brushedLinear(px2(2048)), circ = brushedCircular(px2(2048)), cg = cotes(px2(1024)), pl = perlage(px2(1024)), micro = microNoise(512);
  const T = {
    linN: dataTex(lin.normal, lin.size), linR: dataTex(lin.rough, lin.size),
    circN: dataTex(circ.normal, circ.size, { wrap: false }), circR: dataTex(circ.rough, circ.size, { wrap: false }), circA: dataTex(circ.aniso, circ.size, { wrap: false }),
    cgN: dataTex(cg.normal, cg.size), cgR: dataTex(cg.rough, cg.size),
    plN: dataTex(pl.normal, pl.size, { repeat: 5 }), plR: dataTex(pl.rough, pl.size, { repeat: 5 }),
    micro: dataTex(micro.rough, micro.size, { repeat: 6 }),
  };
  const M = {};
  M.polished = new THREE.MeshPhysicalMaterial({ color: 0xeef0f3, metalness: 1, roughness: 0.075, roughnessMap: T.micro });
  M.satin = new THREE.MeshPhysicalMaterial({ color: 0xe6e8eb, metalness: 1, roughness: 0.17, roughnessMap: T.micro });
  M.brushed = new THREE.MeshPhysicalMaterial({
    color: 0xdcdfe3, metalness: 1, roughness: 0.42, roughnessMap: T.linR,
    normalMap: T.linN, normalScale: new THREE.Vector2(0.35, 0.35), anisotropy: 0.75,
  });
  M.brushedCirc = new THREE.MeshPhysicalMaterial({
    color: 0xe4e7eb, metalness: 1, roughness: 0.44, roughnessMap: T.circR,
    normalMap: T.circN, normalScale: new THREE.Vector2(0.3, 0.3), anisotropy: 0.8, anisotropyMap: T.circA,
  });
  M.crystal = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, metalness: 0, roughness: 0, transmission: 1, thickness: 1.2, ior: 1.77,
    specularIntensity: 1, attenuationColor: 0xeef3ff, attenuationDistance: 60,
    iridescence: 0.35, iridescenceIOR: 1.38, iridescenceThicknessRange: [180, 320], // AR-coating tint
  });
  M.handSteel = new THREE.MeshPhysicalMaterial({ color: 0xf4f5f7, metalness: 1, roughness: 0.05 });
  M.gold = new THREE.MeshPhysicalMaterial({ color: 0xe0b872, metalness: 1, roughness: 0.16, roughnessMap: T.micro });
  M.goldBrushed = new THREE.MeshPhysicalMaterial({
    color: 0xd9b26a, metalness: 1, roughness: 0.36, roughnessMap: T.linR, normalMap: T.linN, normalScale: new THREE.Vector2(0.3, 0.3), anisotropy: 0.7,
  });
  M.brass = new THREE.MeshPhysicalMaterial({ color: 0xcfa862, metalness: 1, roughness: 0.28, roughnessMap: T.circR, normalMap: T.circN, normalScale: new THREE.Vector2(0.4, 0.4) });
  M.ruby = new THREE.MeshPhysicalMaterial({ color: 0xa10d26, metalness: 0, roughness: 0.04, clearcoat: 1, emissive: 0x2a0006 });
  M.blued = new THREE.MeshPhysicalMaterial({ color: 0x2547a8, metalness: 1, roughness: 0.2 });
  M.plate = new THREE.MeshPhysicalMaterial({ color: 0xa4a8ae, metalness: 1, roughness: 0.42, roughnessMap: T.plR, normalMap: T.plN, normalScale: new THREE.Vector2(0.5, 0.5) });
  M.bridge = new THREE.MeshPhysicalMaterial({
    color: 0xd8dbdf, metalness: 1, roughness: 0.46, roughnessMap: T.cgR, normalMap: T.cgN, normalScale: new THREE.Vector2(0.45, 0.45),
  });
  return M;
}

// ---------- build ----------
export function buildWatch({ maxAnisotropy = 8, quality = 1 } = {}) {
  MAX_ANISO = maxAnisotropy; Q = quality;
  const M = makeMaterials();
  const watch = new THREE.Group();
  const parts = [];
  const addPart = (key, name, desc, offset, anchor) => {
    const g = new THREE.Group(); g.name = key;
    const a = new THREE.Object3D(); a.position.set(...anchor); g.add(a);
    watch.add(g);
    parts.push({ key, name, desc, obj: g, anchor: a, offset: new THREE.Vector3(...offset) });
    return g;
  };
  const o = new THREE.Object3D();

  // 1 crystal — domed sapphire shell
  const crystal = addPart('crystal', 'Sapphire crystal', 'Domed sapphire with an anti-reflective inner coating. At 9 on the Mohs scale, everyday wear will not scratch it.', [0, 0, 54], [0, 15, 5.4]);
  {
    const top = [], bot = [];
    for (let i = 0; i <= 24; i++) { const r = i / 24 * 15.9; top.push([r, 5.95 - 0.0042 * r * r]); }
    for (let i = 24; i >= 0; i--) { const r = i / 24 * 15.9; bot.push([r, 5.15 - 0.0042 * r * r]); }
    crystal.add(new THREE.Mesh(lathe([...top, ...bot], 128), M.crystal));
  }

  // 2 bezel — polished, softly domed
  const bezel = addPart('bezel', 'Polished bezel', 'A thick, mirror-polished bezel with a soft dome. It frames the crystal and catches the light around the dial.', [0, 0, 42], [0, 17.6, 4.6]);
  bezel.add(new THREE.Mesh(lathe(fillet([[15.55, 3.0], [18.55, 3.0], [18.95, 3.35], [18.9, 3.9], [18.3, 4.6], [17.2, 5.05], [16.1, 5.15], [15.55, 4.95]], 0.18)), M.polished));

  // 3 hands
  const hands = addPart('hands', 'Lance hands', 'Faceted, diamond-polished hour and minute hands. The central seconds hand sweeps at 8 beats per second.', [0, 0, 31], [0, 12.5, 2.4]);
    const hourH = new THREE.Mesh(facetedHand(0.95, 5.6, 8.7, -1.8, 0.32), M.handSteel);
  const minH = new THREE.Mesh(facetedHand(0.75, 9.8, 13.4, -2.2, 0.28), M.handSteel);
  const secH = new THREE.Group();
  secH.add(new THREE.Mesh(extrude(poly([[-0.13, -3.6], [0.13, -3.6], [0.08, 14.3], [-0.08, 14.3]]), 0.06, 0.04, 1), M.handSteel));
  const cw = new THREE.Mesh(cylZ(0.7, 0.18, 48), M.handSteel); cw.position.set(0, -2.7, 0.05); secH.add(cw);
  hourH.position.z = 1.55; minH.position.z = 1.9; secH.position.z = 2.25;
  const cap = new THREE.Mesh(lathe([[0.01, 2.1], [0.6, 2.1], [0.6, 2.35], [0.45, 2.55], [0.01, 2.62]], 48), M.handSteel);
  hands.add(hourH, minH, secH, cap);

  // 4 dial
  const dial = addPart('dial', 'Sunray dial', 'Jet-black lacquer: a sunray finish on the outer ring and a concentric CD-cut centre. Applied, faceted indices and a framed date window.', [0, 0, 21], [-12.5, 6, 1.2]);
  {
    const shape = new THREE.Shape(); shape.absarc(0, 0, DIAL_R, 0, TAU, false);
    shape.holes.push(poly([[-1.5, -13.7], [-1.5, -11.3], [1.5, -11.3], [1.5, -13.7]]));
    const geo = planarUV(extrude(shape, 0.4), DIAL_R);
    const map = canvasTex(px2(4096), (g, s) => drawDialPrint(g, s, '#e9e7e2', '#2e3036', '#d0263a'));
    const metal = canvasTex(px2(2048), (g, s) => drawDialPrint(g, s, '#000', '#fff', '#000'), false);
    const glow = canvasTex(px2(2048), (g, s) => drawDialPrint(g, s, '#fff', '#000', '#c0303a')); // keeps print legible in low light
    const mat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff, map, metalness: 1, metalnessMap: metal, roughness: 0.3,
      anisotropy: 1, anisotropyMap: dialAniso(px2(1024)), clearcoat: 1, clearcoatRoughness: 0.03,
      normalMap: dialGrain(px2(2048)), normalScale: new THREE.Vector2(0.22, 0.22),
      emissive: 0xffffff, emissiveMap: glow, emissiveIntensity: 0.12,
    });
    const plate = new THREE.Mesh(geo, mat); plate.position.z = 0.8; dial.add(plate);
    // applied indices, instanced (one draw call)
    const baton = facetedBaton(0.9, 2.7, 0.18, 0.32);
    const hrs = [1, 2, 3, 4, 5, 7, 8, 9, 10, 11];
    const im = new THREE.InstancedMesh(baton, M.polished, hrs.length);
    hrs.forEach((h, k) => { const a = h / 12 * TAU; o.position.set(Math.sin(a) * 12.4, Math.cos(a) * 12.4, 1.2); o.rotation.set(0, 0, -a); o.updateMatrix(); im.setMatrixAt(k, o.matrix); });
    dial.add(im);
    const dia = new THREE.ConeGeometry(0.62, 0.5, 4, 1).rotateX(Math.PI / 2).scale(1, 1.3, 1).translate(0, 0, 0.25).toNonIndexed(); dia.computeVertexNormals(); // faceted pyramid
    const dm = new THREE.InstancedMesh(dia, M.gold, 3);
    [[-0.95, 12.6], [0.95, 12.6], [0, 13.75]].forEach(([x, y], k) => { o.position.set(x, y, 1.2); o.rotation.set(0, 0, 0); o.updateMatrix(); dm.setMatrixAt(k, o.matrix); });
    dial.add(dm);
    // rehaut: the sloped flange between dial edge and bezel, satin dark steel
    const rehaut = new THREE.Mesh(lathe(fillet([[15.25, 1.2], [15.45, 1.2], [15.75, 2.95], [15.58, 2.95]], 0.05), 160),
      new THREE.MeshPhysicalMaterial({ color: 0x24262a, metalness: 0.8, roughness: 0.32 }));
    dial.add(rehaut);
    const frame = poly([[-1.85, -14.05], [1.85, -14.05], [1.85, -10.95], [-1.85, -10.95]]);
    frame.holes.push(poly([[-1.5, -13.7], [1.5, -13.7], [1.5, -11.3], [-1.5, -11.3]]));
    const fm = new THREE.Mesh(extrude(frame, 0.1, 0.1, 2), M.polished); fm.position.z = 1.25; dial.add(fm);
  }

  // 5 date wheel
  const date = addPart('date', 'Date wheel', 'A 31-position ring that advances at midnight. You read it through the framed window at 6 o\'clock.', [0, 0, 11], [0, -14.2, 0.5]);
  {
    const ring = new THREE.Mesh(new THREE.RingGeometry(10.8, 14.2, 160), new THREE.MeshPhysicalMaterial({ map: dateWheelTex(new Date().getDate()), roughness: 0.45, side: THREE.DoubleSide }));
    ring.position.z = 0.55; date.add(ring);
  }

  // 6 case — polished middle case with sloping lugs
  const caseG = addPart('case', 'Steel case', '38 mm case in 316L stainless steel, polished all round, with lugs that slope down to sit close to the wrist.', [0, 0, 0], [18.6, -8, 1]);
  {
    caseG.add(new THREE.Mesh(lathe(fillet([[15.6, -4.2], [17.3, -4.2], [18.5, -3.7], [19.1, -2.6], [19.3, -1.0], [19.3, 1.4], [19.0, 2.6], [18.5, 3.05], [15.6, 3.05]], 0.3)), M.polished));
    const lugShape = poly([[14.5, -3.4], [16.8, -3.6], [21.5, -2.6], [24.2, -1.7], [24.4, -0.2], [23.8, 0.6], [20.5, 1.9], [16.5, 2.8], [14.5, 2.9]]);
    const lugGeo = extrude(lugShape, 2.0, 0.35, 4);
    lugGeo.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1)); // shape (x,y)->(y,z), depth->x
    for (const sy of [1, -1]) for (const sx of [1, -1]) {
      const m = new THREE.Mesh(lugGeo, M.polished);
      m.position.x = sx > 0 ? 10.45 : -12.45;
      m.scale.y = sy; // renderer flips face winding for negative scale
      caseG.add(m);
    }
  }

  // 7 crown — rounded flutes, brushed signed cap
  const crown = addPart('crown', 'Fluted crown', 'Signed, fluted push-pull crown. Pull to the first position for a quick date change, to the second to set the time.', [11, 0, 0], [23, 2.5, 0]);
  {
    const geo = new THREE.CylinderGeometry(2.5, 2.5, 2.6, 192, 1, true);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), a = Math.atan2(z, x);
      const k = 1 - 0.045 * Math.pow(0.5 + 0.5 * Math.cos(a * 24), 3);
      p.setX(i, x * k); p.setZ(i, z * k);
    }
    geo.computeVertexNormals();
    geo.rotateZ(-Math.PI / 2);
    const head = new THREE.Mesh(geo, M.polished); head.position.x = 21.8;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(2.36, 0.14, 12, 96).rotateY(Math.PI / 2), M.polished); rim.position.x = 23.1;
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 1.6, 48).rotateZ(Math.PI / 2), M.polished); tube.position.x = 19.9;
    const capC = new THREE.Mesh(new THREE.CircleGeometry(2.3, 96).rotateY(Math.PI / 2), M.brushedCirc); capC.position.x = 23.15;
    const backC = new THREE.Mesh(new THREE.CircleGeometry(2.4, 96).rotateY(-Math.PI / 2), M.polished); backC.position.x = 20.5;
    crown.add(head, rim, tube, capC, backC);
  }

  // 8 movement
  const movement = addPart('movement', 'Automatic movement', 'Swiss Sellita SW200-1 self-winding calibre: 26 jewels, 28,800 vibrations per hour, 38-hour power reserve, hacking seconds.', [0, 0, -15], [-13, -2, -1]);
  const spinners = [];
  let balance;
  {
    const plate = new THREE.Mesh(cylZ(13.6, 1.3, 128), M.plate); plate.position.z = -0.9; movement.add(plate);
    const bShape = poly([[-12.8, 2.0], [-4.0, 3.6], [2.0, 11.6], [6.5, 11.4], [4.5, 2.5], [12.6, -1.5], [12.6, -4.0], [3.0, -1.0], [-2.0, -6.0], [-12.0, -4.5]]);
    const br = new THREE.Mesh(scaleUV(extrude(bShape, 0.8, 0.15, 2), 1 / 9), M.bridge); br.position.z = -2.55; movement.add(br);
    const barrel = new THREE.Mesh(cylZ(5.2, 1.0, 96), M.brushedCirc); barrel.position.set(-5.5, 7.5, -2.0); movement.add(barrel);
    for (const [r, t, [x, y]] of [[3.0, 24, [5.5, 5.0]], [2.2, 18, [8.5, 2.2]], [1.8, 15, [-8.2, -7.5]], [2.6, 20, [0.5, -9.8]]]) {
      const g = new THREE.Mesh(planarUV(extrude(gearShape(r, t, 0.35), 0.25, 0.03, 1), r), M.brass);
      g.position.set(x, y, -2.1); movement.add(g); spinners.push([g, 1.6 / r]);
    }
    balance = new THREE.Group(); balance.position.set(7.0, -6.6, -2.9);
    balance.add(new THREE.Mesh(new THREE.TorusGeometry(3.1, 0.3, 16, 96), M.gold));
    for (let i = 0; i < 3; i++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.35, 0.2), M.gold); sp.rotation.z = i / 3 * Math.PI; balance.add(sp); }
    const spring = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 60 }, (_, i) => { const a = i * 0.45, r = 0.5 + i * 0.03; return new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, -0.3); })), 160, 0.04, 6), M.blued);
    balance.add(spring); movement.add(balance);
    const cock = new THREE.Mesh(scaleUV(extrude(poly([[4.0, -10.5], [11.5, -7.5], [10.5, -4.5], [5.0, -5.6]]), 0.6, 0.12, 2), 1 / 9), M.bridge); cock.position.z = -3.6; movement.add(cock);
    const jewelPos = [[7.0, -6.6, -4.3], [5.5, 5.0, -3.45], [8.5, 2.2, -3.45], [-8.2, -7.5, -3.45], [0.5, -9.8, -3.45], [-1, 1, -3.45]];
    const jm = new THREE.InstancedMesh(cylZ(0.42, 0.2, 32), M.ruby, jewelPos.length);
    jewelPos.forEach((p, k) => { o.position.set(...p); o.rotation.set(0, 0, 0); o.updateMatrix(); jm.setMatrixAt(k, o.matrix); });
    movement.add(jm);
    const screwPos = [[-10.5, -2.5], [9.8, -2.6], [3.4, 10.2], [-7.5, 1.8], [9.6, -6.0]];
    const sm = new THREE.InstancedMesh(cylZ(0.6, 0.35, 32), M.blued, screwPos.length);
    screwPos.forEach(([x, y], k) => { o.position.set(x, y, -3.6); o.updateMatrix(); sm.setMatrixAt(k, o.matrix); });
    movement.add(sm);
  }

  // 9 rotor
  const rotorPart = addPart('rotor', 'Winding rotor', 'Skeletonised half-moon rotor on a ball bearing. Every movement of the wrist swings it and winds the mainspring, in both directions.', [0, 0, -26], [0, -12.5, -3.8]);
  const rotor = new THREE.Group(); rotor.position.z = -4.3; rotorPart.add(rotor);
  {
    const s = new THREE.Shape(); s.absarc(0, 0, 12.9, Math.PI, TAU, false); s.absarc(0, 0, 2.6, TAU, Math.PI, true);
    for (const [a0, a1] of [[0.35, 1.45], [1.7, 2.8]]) {
      const h = new THREE.Path(); h.absarc(0, 0, 9.8, Math.PI + a0, Math.PI + a1, false); h.absarc(0, 0, 4.4, Math.PI + a1, Math.PI + a0, true); s.holes.push(h);
    }
    rotor.add(new THREE.Mesh(scaleUV(extrude(s, 0.5, 0.12, 2), 1 / 9), M.bridge));
    const rim = new THREE.Shape(); rim.absarc(0, 0, 13.0, Math.PI, TAU, false); rim.absarc(0, 0, 10.6, TAU, Math.PI, true);
    const rm = new THREE.Mesh(scaleUV(extrude(rim, 0.9, 0.15, 2), 1 / 13), M.goldBrushed); rm.position.z = -0.4; rotor.add(rm);
    const hub = new THREE.Mesh(cylZ(2.3, 1.0, 64), M.polished); hub.position.z = 0.3; rotor.add(hub);
    const hs = new THREE.Mesh(cylZ(0.9, 1.2, 48), M.blued); hs.position.z = 0.2; rotor.add(hs);
  }

  // 10 caseback — circular-brushed ring, sapphire window, six screws
  const back = addPart('caseback', 'Exhibition caseback', 'Sapphire display window held by six screws, with a gasket that keeps the case water-resistant to 10 ATM.', [0, 0, -38], [0, -16.5, -5]);
  {
    const ringGeo = planarUV(lathe(fillet([[9.6, -4.2], [16.9, -4.2], [17.2, -4.6], [16.7, -5.5], [10.6, -5.75], [9.6, -5.5]], 0.2)), 17.2);
    back.add(new THREE.Mesh(ringGeo, M.brushedCirc));
    const glass = new THREE.Mesh(cylZ(9.8, 0.8, 96), M.crystal); glass.position.z = -5.0; back.add(glass);
    const screw = lathe(fillet([[0.01, -5.45], [0.78, -5.45], [0.78, -5.75], [0.6, -5.95], [0.01, -5.98]], 0.08), 48);
    const scm = new THREE.InstancedMesh(screw, M.polished, 6);
    for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + 0.3; o.position.set(Math.cos(a) * 13.5, Math.sin(a) * 13.5, 0); o.updateMatrix(); scm.setMatrixAt(i, o.matrix); }
    back.add(scm);
  }

  // 11 bracelet — instanced links: brushed centre, polished outers
  const bracelet = addPart('bracelet', 'Three-link bracelet', 'Solid 316L steel, 20 mm at the lugs: brushed centre links between polished outer links, closed by a double-push butterfly clasp.', [0, 0, 0], [12, 30, -4]);
  const upper = new THREE.Group(), lower = new THREE.Group();
  bracelet.add(upper, lower);
  {
    const centreGeo = new RoundedBoxGeometry(6.6, 5.75, 2.7, 4, 0.8);
    const outerGeo = new RoundedBoxGeometry(6.2, 5.75, 2.4, 4, 0.9);
    // Closed loop: a wrist-sized circle in the y-z plane through both lug ends; halves meet at a butterfly clasp.
    const yL = 22.8, zL = -0.9, R = 31, zc = zL - Math.sqrt(R * R - yL * yL), th0 = Math.asin(yL / R), N = 12;
    const step = (Math.PI - th0) / N, row = new THREE.Object3D(), m = new THREE.Matrix4();
    for (const [grp, sgn] of [[upper, 1], [lower, -1]]) {
      const ic = new THREE.InstancedMesh(centreGeo, M.brushed, N), io = new THREE.InstancedMesh(outerGeo, M.satin, (N + 1) * 2);
      const place = (u) => { // u = position along the half in link units
        const th = sgn * (th0 + u * step);
        row.position.set(0, R * Math.sin(th), zc + R * Math.cos(th));
        row.rotation.set(-th, 0, 0); row.updateMatrix();
        return 1 - 0.1 * Math.min(u, N - 1) / (N - 1);
      };
      o.rotation.set(0, 0, 0);
      for (let k = 0; k < N; k++) {
        const taper = place(k + 0.5);
        o.position.set(0, 0, 0); o.scale.set(taper, 1, 1); o.updateMatrix();
        ic.setMatrixAt(k, m.multiplyMatrices(row.matrix, o.matrix));
      }
      // outer links are staggered half a link against the centres, with half-length end links, as on a real three-link bracelet
      for (let k = 0; k <= N; k++) {
        const end = k === 0 || k === N, taper = place(end ? (k ? N - 0.25 : 0.25) : k);
        [1, -1].forEach((sx, q) => {
          o.position.set(sx * 6.5 * taper, 0, 0); o.scale.set(taper, end ? 0.48 : 1, 1); o.updateMatrix();
          io.setMatrixAt(k * 2 + q, m.multiplyMatrices(row.matrix, o.matrix));
        });
      }
      grp.add(ic, io);
    }
    // double-push butterfly clasp on the inside of the loop, with its two push buttons
    const clasp = new THREE.Group(); clasp.position.set(0, 0, zc - R + 1.9); clasp.rotation.x = Math.PI;
    clasp.add(new THREE.Mesh(new RoundedBoxGeometry(16.4, 30, 1.1, 3, 0.45), M.polished));
    for (const sx of [1, -1]) { const b = new THREE.Mesh(new RoundedBoxGeometry(1.6, 3.4, 2.2, 3, 0.5), M.polished); b.position.set(sx * 9.1, 0, -0.6); clasp.add(b); }
    lower.add(clasp);
    o.scale.set(1, 1, 1);
  }

  parts.forEach(p => { p.base = p.obj.position.clone(); });
  parts.find(p => p.key === 'bracelet').split = { upper, lower };
  return { watch, parts, hands: { hourH, minH, secH }, rotor, balance, spinners };
}

export function setTime(h, now) {
  const ms = now.getMilliseconds(), s = now.getSeconds(), m = now.getMinutes(), hr = now.getHours() % 12;
  const sec = s + Math.floor(ms / 125) / 8; // 8 beats per second (28,800 vph)
  h.secH.rotation.z = -sec / 60 * TAU;
  h.minH.rotation.z = -(m + sec / 60) / 60 * TAU;
  h.hourH.rotation.z = -(hr + m / 60) / 12 * TAU;
}

export function applyExplode(parts, e) {
  parts.forEach((p, i) => {
    const k = THREE.MathUtils.smoothstep(e * 1.25 - i * 0.022, 0, 1);
    if (p.split) {
      p.split.upper.position.y = k * 16; p.split.lower.position.y = -k * 16;
      p.split.upper.position.z = p.split.lower.position.z = -k * 4;
    } else {
      p.obj.position.copy(p.base).addScaledVector(p.offset, k);
    }
  });
}
