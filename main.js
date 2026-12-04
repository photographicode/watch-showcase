import * as THREE from 'three';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger.js';
import { buildWatch, setTime, applyExplode } from './watch.js';

gsap.registerPlugin(ScrollTrigger);
ScrollTrigger.config({ ignoreMobileResize: true }); // mobile URL-bar show/hide must not re-layout the scroll
history.scrollRestoration = 'manual';

// Phones and portrait tablets get their own keyframes, lighter textures and a lower pixel ratio.
const isMobile = () => innerWidth < 820 || innerWidth / innerHeight < 0.9;
const MOBILE = isMobile();
// Keyframes are authored for a 16:10 desktop view; narrower views pull the camera back and scale offsets with it.
let distK = 1;
const updateDistK = () => { const a = innerWidth / innerHeight; distK = MOBILE ? Math.max(1, 0.72 / a) : Math.max(1, 1.45 / a); };
updateDistK();

// ---------- renderer / scene ----------
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, MOBILE ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(28, innerWidth / innerHeight, 1, 1000);

// Low-key studio: black room with a few softbox strips, baked to a PMREM environment.
function studioEnv() {
  const env = new THREE.Scene();
  env.add(new THREE.Mesh(new THREE.BoxGeometry(30, 30, 30), new THREE.MeshBasicMaterial({ color: 0x0c0c0f, side: THREE.BackSide })));
  const panel = (w, h, k, pos, tint = [1, 1, 1]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(k * tint[0], k * tint[1], k * tint[2]), side: THREE.DoubleSide }));
    m.position.set(...pos); m.lookAt(0, 0, 0); env.add(m);
  };
  panel(22, 16, 1.4, [0, 13, 0]);            // overhead softbox (same for any env rotation)
  panel(12, 1.6, 10, [-6, 8, 9]);            // long top-left strip (key)
  for (let i = 0; i < 10; i++) {              // tent of vertical strips around the horizon
    const a = i / 10 * Math.PI * 2;
    panel(0.9, 11, i % 2 ? 1.1 : 2.6, [Math.cos(a) * 14, 0.5, Math.sin(a) * 14], i % 3 ? [1, 1, 1] : [1, .95, .88]);
  }
  panel(18, 1.2, 2.5, [0, -11, 4]);           // floor bounce line
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(env, 0.015).texture;
  pm.dispose();
  return tex;
}
scene.environment = studioEnv();
const key = new THREE.DirectionalLight(0xfff3e6, 1.2);
key.position.set(-40, 60, 50);
scene.add(key);
const backFill = new THREE.DirectionalLight(0xe8eeff, 1.6); // lights the movement when the back turns to camera
backFill.position.set(30, 40, -60);
scene.add(backFill);

const W = buildWatch({ maxAnisotropy: renderer.capabilities.getMaxAnisotropy(), quality: MOBILE ? 0.5 : 1 });
scene.add(W.watch);

// ---------- animated state, driven by scroll ----------
// px / py are in "desktop units" and multiplied by distK at render time, so they stay fixed fractions of the screen.
const TAU = Math.PI * 2;
const K = MOBILE ? {
  hero: { rx: 0.3, ry: -0.55, rz: 0.06, px: 0, py: 18, dist: 170 },
  cap1: { px: 0, py: 13.5, rx: 0.2, ry: TAU + 0.45, rz: 0, dist: 150 },
  cap2: { px: 0, py: 13, ry: TAU + 0.1, rx: 0.05, dist: 108 },
  cap3: { px: 0, py: 14, ry: TAU * 1.5 + 0.3, rx: 0.15, dist: 150 },
  anat: { px: 0, py: 5, ry: TAU * 2 + 0.25, rx: -1.15, rz: 0, dist: 245 }, // lying back: parts stack vertically on a tall screen
  drift: { ry: TAU * 2 + 0.5 },
  specs: { px: 0, py: 22, ry: TAU * 2 + 0.55, rx: 0.28, rz: 0.06, dist: 175 },
} : {
  hero: { rx: 0.32, ry: -0.62, rz: 0.08, px: -21, py: 1, dist: 170 },
  cap1: { px: 15, py: 0, rx: 0.2, ry: TAU + 0.45, rz: 0, dist: 150 },
  cap2: { px: -17.5, py: 0, ry: TAU + 0.1, rx: 0.05, dist: 90 },
  cap3: { px: 14, py: 0, ry: TAU * 1.5 + 0.3, rx: 0.15, dist: 118 },
  anat: { px: 14, py: 3, ry: TAU * 2 + 1.2, rx: 0.3, rz: 0, dist: 245 },
  drift: { ry: TAU * 2 + 1.45 },
  specs: { px: -33, py: 0, ry: TAU * 2 + 0.55, rx: 0.28, rz: 0.06, dist: 175 },
};
const S = { ...K.hero, explode: 0, env: -0.4, envI: 1.0, keyI: 1.2, tags: 0, focus: 0 };
window.__dbg = { renderer, scene, camera, W, S };

function buildTimeline() {
  const vh = innerHeight;
  const top = el => el.getBoundingClientRect().top + scrollY; // absolute page offset (offsetTop is parent-relative)
  const Y = el => top(el) / vh;
  const total = (document.documentElement.scrollHeight - vh) / vh;
  // scroll position (in vh) at which each caption sits centred in the viewport
  const [k1, k2, k3] = [...document.querySelectorAll('.cap')].map(el => (top(el) + el.offsetHeight / 2) / vh - 0.5);
  const a = Y(document.getElementById('anatomy')), s = Y(document.getElementById('specs')), L = s - a;
  // ?debug: no scrub smoothing, so every scroll position maps to one exact frame (frame-by-frame audits)
  const debug = new URLSearchParams(location.search).has('debug');
  const scrub = debug ? true : (MOBILE ? 0.6 : 1.1);
  // Milestones (in vh): hero, three captions, exploded view in, last part, specs. A short scroll in either
  // direction glides to the next milestone; the part walk and the specs/footer text scroll freely.
  // On phones the hero (watch + buy panel) is taller than the screen: it scrolls freely until its end (hEnd).
  const aIn = a + 0.2 * L, aOut = a + 0.68 * L, sp = s - 0.12 * L, hero = document.getElementById('hero');
  const hEnd = Math.max(0, (top(hero) + hero.offsetHeight) / vh - 1), hz = hEnd > 0.05;
  const M = [0, k1, k2, k3, aIn, aOut, sp];
  const zone = x => (hz && x < hEnd - 0.02 ? 3 : x > aIn + 0.02 && x < aOut - 0.02 ? 1 : x > sp + 0.02 ? 2 : 0);
  let rest = scrollY / vh; // where the page last came to rest: "next milestone" is counted from there
  const pick = (cur, to, dir) => {
    const z = zone(cur);
    if (z && zone(to) === z) return to;
    // a long drag or a nav-link jump counts from where it landed, a short swipe from where it began
    const ref = Math.abs(cur - rest) > 0.6 ? cur : dir > 0 ? Math.min(rest, cur) : Math.max(rest, cur);
    const ahead = M.filter(m => (dir > 0 ? m > ref + 0.01 : m < ref - 0.01));
    if (!ahead.length) return to;
    return dir > 0 ? ahead[0] : ahead[ahead.length - 1]; // one milestone per gesture, even on a hard flick
  };
  const snapTo = (v, self) => { rest = pick(self.progress * total, v * total, self.direction); return rest / total; };
  const snap = debug ? undefined : { snapTo, duration: { min: 0.25, max: 0.8 }, delay: 0.06, ease: 'power2.inOut' };
  const tl = gsap.timeline({ defaults: { ease: 'power2.inOut' }, scrollTrigger: { start: 0, end: 'max', scrub, snap } });
  tl.to({}, { duration: total }, 0);
  const { px: px1, ...cap1 } = K.cap1;
  // hero -> caption 1: one full turn; the sideways slide waits until the buy panel has faded
  tl.to(S, { ...cap1, env: 1.6, duration: k1 }, 0);
  tl.to(S, { px: px1, ease: 'power1.inOut', duration: k1 * 0.5 }, k1 * 0.2);
  tl.to(S, { ...K.cap2, env: 2.6, duration: k2 - k1 }, k1);   // dial close-up
  tl.to(S, { ...K.cap3, env: 3.6, duration: k3 - k2 }, k2);   // exhibition back
  tl.to(S, { ...K.anat, env: 4.6, envI: 1.35, keyI: 2.2, duration: a - k3 }, k3);
  // anatomy: explode, walk the parts, reassemble — all relative to the section length L
  tl.to(S, { explode: 1, tags: 1, duration: 0.15 * L }, a + 0.03 * L);
  tl.fromTo(S, { focus: 0 }, { focus: W.parts.length - 1, ease: 'none', duration: 0.52 * L }, a + 0.16 * L);
  tl.to(S, { ...K.drift, ease: 'none', duration: 0.52 * L }, a + 0.15 * L);
  tl.to(S, { explode: 0, tags: 0, duration: 0.08 * L }, s - 0.3 * L);
  tl.to(S, { ...K.specs, env: 5.4, envI: 0.75, keyI: 0.7, duration: 0.14 * L }, s - 0.27 * L);
  return tl;
}

// ---------- labels for the exploded view ----------
const labels = document.getElementById('labels');
const tagsEl = document.getElementById('tags');
const line = document.querySelector('#leader line'), dot = document.querySelector('#leader circle');
const card = document.getElementById('card');
const tagEls = W.parts.map((p, i) => {
  const t = document.createElement('div');
  t.className = 'tag'; t.textContent = i + 1; t.title = p.name;
  tagsEl.appendChild(t); return t;
});
document.getElementById('card-n').textContent = String(W.parts.length).padStart(2, '0');
let activeIdx = -1, cardRect = null;
const v = new THREE.Vector3();
function updateLabels() {
  labels.style.opacity = S.tags;
  if (S.tags < 0.01) return;
  const idx = Math.round(S.focus);
  if (idx !== activeIdx) {
    activeIdx = idx;
    const p = W.parts[idx];
    document.getElementById('card-i').textContent = String(idx + 1).padStart(2, '0');
    document.getElementById('card-name').textContent = p.name;
    document.getElementById('card-desc').textContent = p.desc;
    tagEls.forEach((t, i) => t.classList.toggle('on', i === idx));
  }
  W.parts.forEach((p, i) => {
    p.anchor.getWorldPosition(v).project(camera);
    const x = (v.x * 0.5 + 0.5) * innerWidth, y = (-v.y * 0.5 + 0.5) * innerHeight;
    tagEls[i].style.transform = `translate(${x}px, ${y}px)`;
    if (i === activeIdx) {
      const r = cardRect || (cardRect = card.getBoundingClientRect());
      line.setAttribute('x1', r.right); line.setAttribute('y1', r.top);
      line.setAttribute('x2', x); line.setAttribute('y2', y);
      dot.setAttribute('cx', r.right); dot.setAttribute('cy', r.top);
    }
  });
}

// ---------- UI: cart buttons (UI only, no checkout) ----------
const toast = document.getElementById('toast');
let toastTimer;
function say(msg) { toast.textContent = msg; toast.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('on'), 2600); }
let bag = 0;
document.getElementById('add').addEventListener('click', () => {
  document.getElementById('bag-count').textContent = ++bag;
  const b = document.querySelector('.bag'); b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
  say('Added to cart. Concept demo: nothing is charged.');
});
document.getElementById('buy').addEventListener('click', () => say('Checkout is disabled in this concept demo.'));
// phones: the buy panel sits below the watch and must stay readable while scrolled to, so it only fades on desktop
if (!MOBILE) gsap.to('.buy', { opacity: 0, y: -40, ease: 'none', scrollTrigger: { start: 0, end: () => innerHeight * 0.45, scrub: true } });
document.querySelectorAll('.cap').forEach(el => ScrollTrigger.create({ trigger: el, start: 'top 25%', end: 'bottom 60%', toggleClass: 'on' }));

// ---------- loop ----------
const fpsEl = document.getElementById('fps');
const showFps = new URLSearchParams(location.search).has('fps');
fpsEl.hidden = !showFps;
let frames = 0, fpsT = performance.now();
window.__fps = 0;
function frame(ms) {
  const t = ms / 1000;
  const idle = Math.max(0, 1 - scrollY / innerHeight); // gentle float only in the hero
  W.watch.rotation.set(S.rx + Math.sin(t * 0.5) * 0.03 * idle, S.ry + Math.sin(t * 0.37) * 0.05 * idle, S.rz);
  W.watch.position.set(S.px * distK, (S.py + Math.sin(t * 0.8) * 0.4 * idle) * distK, 0);
  camera.position.set(0, 0, S.dist * distK); camera.lookAt(0, 0, 0);
  scene.environmentRotation.y = S.env;
  scene.environmentIntensity = S.envI;
  key.intensity = S.keyI;
  applyExplode(W.parts, S.explode);
  setTime(W.hands, new Date());
  W.rotor.rotation.z = Math.sin(t * 0.6) * 0.5 + scrollY * 0.004;
  W.balance.rotation.z = Math.sin(t * TAU * 4) * 2.2;
  W.spinners.forEach(([g, k], i) => { g.rotation.z = t * k * (i % 2 ? -0.4 : 0.4); });
  renderer.render(scene, camera);
  updateLabels();
  frames++;
  const now = performance.now();
  if (now - fpsT > 1000) { window.__fps = Math.round(frames * 1000 / (now - fpsT)); if (showFps) fpsEl.textContent = window.__fps + ' fps'; frames = 0; fpsT = now; }
}

let lastW = innerWidth;
addEventListener('resize', () => {
  if (isMobile() !== MOBILE) { location.reload(); return; } // crossed the phone/desktop breakpoint: rebuild everything
  updateDistK();
  if (innerWidth !== lastW) { lastW = innerWidth; ScrollTrigger.refresh(); }
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight, false);
  cardRect = null;
});

// Compile every shader variant up front (parallel where the driver allows) so scrolling never hitches.
// compileAsync polls on rAF, which a background tab pauses: never let it hold the page back more than 1.5 s.
await Promise.race([renderer.compileAsync(scene, camera), new Promise(r => setTimeout(r, 1500))]);
buildTimeline();
renderer.setAnimationLoop(frame);
window.__dbg.frame = () => frame(performance.now()); // render one frame on demand (pane throttles rAF when unfocused)
requestAnimationFrame(() => document.getElementById('loader').classList.add('done'));

// ?debug only: step through the page and report frames where the case overlaps visible text.
if (new URLSearchParams(location.search).has('debug')) window.__audit = async (step = 0.125) => {
  const vh = innerHeight, total = (document.documentElement.scrollHeight - vh) / vh, v = new THREE.Vector3();
  const caseParts = ['case', 'bezel', 'crystal', 'caseback', 'crown'].map(k => W.parts.find(p => p.key === k).obj);
  const caseRect = () => {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const g of caseParts) g.traverse(m => {
      if (!m.geometry) return;
      m.geometry.computeBoundingBox(); const b = m.geometry.boundingBox;
      for (let i = 0; i < 8; i++) {
        v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(m.matrixWorld).project(camera);
        const X = (v.x * .5 + .5) * innerWidth, Y = (-v.y * .5 + .5) * innerHeight;
        x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y);
      }
    });
    return { x0, y0, x1, y1 };
  };
  const sel = ['.buy', '.cap.on', '.anatomy-head h2', '#card', '.spec-grid', '.specs-inner h2'], rows = [];
  for (let p = 0; p <= total + 0.01; p += step) {
    scrollTo(0, p * vh); await new Promise(r => setTimeout(r, 380));
    ScrollTrigger.update(); frame(performance.now()); // render this step even if rAF is throttled
    const c = caseRect(), hits = [];
    for (const s of sel) document.querySelectorAll(s).forEach(el => {
      const r = el.getBoundingClientRect();
      let op = 1; for (let e = el; e && e !== document.body; e = e.parentElement) op *= +getComputedStyle(e).opacity;
      if (op < 0.3 || r.bottom < 0 || r.top > vh) return;
      const ox = Math.min(r.right, c.x1) - Math.max(r.left, c.x0), oy = Math.min(r.bottom, c.y1) - Math.max(r.top, c.y0);
      if (ox > 0 && oy > 0) hits.push(`${s} ${Math.round(ox)}x${Math.round(oy)}`);
    });
    if (hits.length) rows.push(`${p.toFixed(3)} case[${[c.x0, c.y0, c.x1, c.y1].map(Math.round)}] ${hits.join('; ')}`);
  }
  return (rows.join('\n') || 'clean') + ` | total ${total.toFixed(2)}vh`;
};
