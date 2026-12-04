# Signature CS-1 38mm: 3D concept showcase

An unofficial concept demo for a project. There is no real checkout. It is built with Three.js 0.187 and GSAP 3.15 ScrollTrigger. There is no build step: both libraries are vendored in `vendor/`, so the folder runs on any static host, including GitHub Pages.

## Run

```powershell
cd F:\Claude\watch-showcase
node serve.mjs     # http://localhost:5240
```

URL flags:

- `?fps` shows an FPS counter.
- `?debug` turns off scrub smoothing, so each scroll position shows one exact frame. It also exposes `window.__audit()`, which reports frames where the case overlaps text.

## Layout

- **Desktop:** a hero shop panel, three cinematic captions, the exploded anatomy with labelled parts, then specs and the footer.
- **Phones and portrait screens** (width under 820px or aspect under 0.9) have their own layout:
  - The watch sits above the text, with separate camera keyframes.
  - The anatomy view stacks the parts vertically.
  - Pixel ratio is capped at 1.5 and texture resolution is halved.
- Total scroll is about 5.9 screen heights on desktop and 6.6 on a phone.
- **Milestone snapping:** a short scroll or swipe glides to the next milestone in that direction: hero, each caption, exploded view, last part, specs. Each gesture moves one milestone at most. The phone hero (watch plus buy panel), the walk through the parts and the specs/footer text scroll freely.

## Files

- `index.html`: the page and an import map pointing to `vendor/`.
- `main.js`: the renderer, a procedural low-key studio environment (PMREM), and one scroll-scrubbed GSAP timeline driving the state object `S`. It also draws the exploded-view labels and runs the cart/buy UI, which only shows toasts.
- `watch.js`: the procedural watch, built from 11 part groups. Each has an explode offset and a label anchor.
  - **Dial:** sunray/CD-cut anisotropy, fine grain normal map under a clearcoat. Faceted applied batons and hands, gold triple diamond, rehaut ring, framed date.
  - **Bracelet:** a closed loop of three-link rows. The outer links are staggered half a link against the brushed centres, and it closes at a double-push butterfly clasp.
  - **Steel:** polished, satin and brushed finishes.
  - **Sapphire:** transmission.
  - **Motion:** live time; the seconds hand sweeps at 8 beats per second.
- `style.css`: dark low-key theme with a phone/portrait breakpoint.
- `screenshots/`: verification captures.

Specs come from the reference product page. Case thickness and lug-to-lug are not listed there, so the page marks them as estimates.
