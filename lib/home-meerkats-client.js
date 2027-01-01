// The meerkat crew on the home page (UI-16): five meerkats arranged around an orbit ring, as on aidentify.site.
// The individual meerkats further down the page retain their own animation. Served at /home-meerkats.js and loaded by home.html with one script tag;
// it builds everything itself (markup + its own <style>), so home.css and home.js are not touched.
// HomeMeerkats.CAST is the one table (who, how big, where, which prop); .html(member) draws one; .blinkDelay / .lookDelay / .pickGaze
// / .rng are the pure scheduler; .cursorGaze turns a pointer position into a look; .mount() builds the ring into .hero.
// Browser-safe: no node: imports, ever. Transform/opacity only in keyframes, and no blur anywhere (the home page's own rule).
(function (root) {
  'use strict';

  // who is in the crew (every one is the team's reference meerkat; the ids are just names). w = width in % of the crew box, cx = centre in %, b = bottom in % of the crew height (negative = feet below the
  // fade), row 1 = front, 3 = back (darker fur, so the back ones read as further away without any filter), sm = kept on phones.
  var CAST = [
    { id: 'lead',     lead: true, prop: '',    w: 18,   cx: 50, b: 8.1,  row: 1, gaze: 'camera',  sm: 1 },
    { id: 'explorer', prop: 'hat', w: 11,   cx: 50, b: 42.3, row: 3, gaze: 'upRight', sm: 1 },
    { id: 'plain-a',  prop: '',    w: 10.6, cx: 35, b: 37.6, row: 3, gaze: 'left',    sm: 0, flip: 1 },
    { id: 'chin',     prop: '',    w: 11,   cx: 66, b: 36.3, row: 2, gaze: 'up',      sm: 1, flip: 1 },
    { id: 'cheek',    prop: '',    w: 11.8, cx: 17, b: 21.5, row: 2, gaze: 'right',   sm: 1 },
    { id: 'plain-b',  prop: '',    w: 11,   cx: 85, b: 14.3, row: 2, gaze: 'upLeft',  sm: 0, flip: 1 },
    { id: 'pencil',   prop: '',    w: 13.5, cx: 29, b: 2.7,  row: 1, gaze: 'camera',  sm: 1 }
  ];

  // the single meerkats that rise above later sections (whichever of these sections the page has). sm = kept on phones.
  var PEEK = [
    { host: '#one-place',   id: 'pencil',   side: 'r', sm: 0 },
    { host: '#pricing',     id: 'explorer', side: 'l', sm: 1 },
    { host: '#faq',         id: 'cheek',    side: 'r', sm: 0 },
    { host: '#get-started', id: 'chin',     side: 'l', sm: 1 }
  ];

  // where a meerkat can look: pupil offset (-1..1), head turn in degrees, head lift in px
  var GAZE = {
    camera:  { x: 0,    y: 0,    hr: 0,  hy: 0 },
    left:    { x: -1,   y: 0,    hr: -5, hy: 0 },
    right:   { x: 1,    y: 0,    hr: 5,  hy: 0 },
    up:      { x: 0.2,  y: -1,   hr: 0,  hy: -3 },
    down:    { x: 0,    y: 0.85, hr: 0,  hy: 2 },
    upLeft:  { x: -0.8, y: -0.8, hr: -5, hy: -2 },
    upRight: { x: 0.8,  y: -0.8, hr: 5,  hy: -2 }
  };
  var GAZE_NAMES = Object.keys(GAZE);

  // ---- the scheduler (pure: give it a random source, get bounded random times) ----
  function rng(seed) { // mulberry32: same seed, same sequence
    var a = seed >>> 0;
    return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function blinkDelay(r) { return 2200 + r() * 4300; }
  function lookDelay(r) { return 1800 + r() * 3200; }
  function pickGaze(r, prev) { var n; do { n = GAZE_NAMES[Math.floor(r() * GAZE_NAMES.length)]; } while (n === prev); return n; }
  function clamp(v) { return Math.max(-1, Math.min(1, v)); }
  // pointer position -> look, relative to a head centre; the whole viewport's 35 % is a full turn of the eyes
  function cursorGaze(center, pointer, vw, vh) {
    var x = clamp((pointer.x - center.x) / (vw * 0.35)), y = clamp((pointer.y - center.y) / (vh * 0.35));
    return { x: x, y: y, hr: x * 5, hy: y * 3 };
  }
  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); }

  // ---- the drawing: the team's reference meerkat itself, a painted picture cut out of its dark tile (assets/landing/meerkat-*.webp), in two layers so the
  // head can turn on the neck. Its eyes are closed and happy, so a "blink" is a small happy nod. Only the explorer gets a drawn extra: a safari hat.
  var IMG = '/assets/landing/meerkat-';
  var HAT = '<svg class="mk-prop mk-hat" viewBox="0 0 100 60" xmlns="http://www.w3.org/2000/svg" focusable="false"><ellipse cx="50" cy="46" rx="49" ry="10" fill="#9C7437"/><path d="M16 44C14 6 86 6 84 44Z" fill="#D8B069"/><path d="M24 36C28 14 58 8 70 12C52 14 36 22 32 38Z" fill="#EACB8D" opacity=".75"/><path d="M16 36H84L84 44Q50 54 16 44Z" fill="#6E4422"/><path d="M2 46C20 57 80 57 98 46C80 40 20 40 2 46Z" fill="#C49A55"/></svg>';
  function art(m) {
    return '<div class="mk-flip"><img class="mk-bodyimg" src="' + IMG + 'body.webp" alt="" draggable="false" decoding="async">' +
      '<div class="mk-head"><img class="mk-headimg" src="' + IMG + 'head.webp" alt="" draggable="false" decoding="async">' + (m.prop === 'hat' ? HAT : '') + '</div></div>';
  }

  function html(m, opt) {
    var crop = !!(opt && opt.crop), gz = (opt && opt.gaze) || m.gaze, h = hash(m.id), g = GAZE[gz] || GAZE.camera, i = CAST.indexOf(m);
    var pos = crop ? '' : 'left:' + m.cx + '%;bottom:' + m.b + '%;width:' + m.w + '%;';
    return '<div class="mk' + (crop ? ' mk-peeker' : '') + '" data-id="' + m.id + '" data-row="' + (crop ? 1 : m.row) + '" data-sm="' + (m.sm ? 1 : 0) + '"' + (m.lead ? ' data-lead="1"' : '') + ' data-gaze="' + gz + '" data-blinks="0"' +
      ' style="' + pos + '--i:' + (i < 0 ? 0 : i) + ';--bd:' + (4.2 + (h % 14) / 10).toFixed(1) + 's;--bw:-' + ((h >> 3) % 40 / 10).toFixed(1) + 's;--fx:' + (m.flip ? -1 : 1) + ';--gx:' + g.x + ';--gy:' + g.y + ';--hr:' + g.hr + ';--hy:' + g.hy + '" aria-hidden="true">' +
      '<div class="mk-in">' + art(m) + '</div></div>';
  }

  var CSS = [
    '.mk-crew { position: absolute; left: 50%; bottom: 0; width: var(--mk-w, min(660px, 94vw)); aspect-ratio: 760 / 290; transform: translateX(-50%); z-index: 0; pointer-events: none; user-select: none; -webkit-mask-image: linear-gradient(to bottom, #000 79%, transparent 100%); mask-image: linear-gradient(to bottom, #000 79%, transparent 100%); }',
    '.mk { position: absolute; transform: translateX(-50%); pointer-events: none; }',
    '.mk[data-row="1"] { z-index: 3; } .mk[data-row="2"] { z-index: 2; } .mk[data-row="3"] { z-index: 1; }',
    '.mk-in { position: relative; aspect-ratio: 290 / 380; animation: mk-rise .95s cubic-bezier(.34, 1.56, .64, 1) calc(var(--d0, 1.3s) + var(--i, 0) * 90ms) backwards; }',
    '.mk-flip { position: absolute; inset: 0; transform: scale(var(--fx, 1), 1); transform-origin: 50% 100%; animation: mk-breathe var(--bd, 4.6s) ease-in-out var(--bw, 0s) infinite; }',
    '.mk-bodyimg { position: absolute; left: 0; top: 42%; display: block; width: 100%; height: auto; -webkit-mask-image: linear-gradient(to bottom, #000 50%, transparent 92%); mask-image: linear-gradient(to bottom, #000 50%, transparent 92%); }',
    '.mk-head { position: absolute; left: 0; top: 0; width: 100%; transform-origin: 50% 90%; transform: translate(0, calc(var(--hy, 0) * 1px)) rotate(calc(var(--hr, 0) * 1deg)); transition: transform .55s cubic-bezier(.3, .7, .3, 1); }',
    '.mk-headimg { display: block; width: 100%; height: auto; }',
    '.mk[data-blink] .mk-head { transform: translate(0, calc(var(--hy, 0) * 1px + 3px)) rotate(calc(var(--hr, 0) * 1deg)); }',
    '.mk[data-follow] .mk-head { transition-duration: .16s; }',
    '.mk-hat { position: absolute; left: 15%; top: -20%; display: block; width: 70%; height: auto; overflow: visible; }',
    '.mk-off .mk-flip, .mk-off .mk-in { animation-play-state: paused; }',
    '.mk-host { position: relative; margin-top: .9rem; }',
    '.mk-peek { position: absolute; top: 0; width: 46px; transform: translateY(calc(-100% + 4px)); z-index: 1; pointer-events: none; user-select: none; }',
    '.mk-peek[data-side="r"] { right: 5%; } .mk-peek[data-side="l"] { left: 5%; }',
    '.mk-peeker { position: relative; left: auto; bottom: auto; width: 100%; transform: none; }',
    '.mk-peeker .mk-in { overflow: hidden; -webkit-mask-image: linear-gradient(to bottom, #000 72%, transparent 100%); mask-image: linear-gradient(to bottom, #000 72%, transparent 100%); }',
    '.mk-peek:not(.up) .mk-in { opacity: 0; }',
    '.mk-peek.up .mk-in { animation: mk-peek .85s cubic-bezier(.34, 1.56, .64, 1) backwards; }',
    '@keyframes mk-rise { from { opacity: 0; transform: translateY(40%); } }',
    '@keyframes mk-breathe { 0%, 100% { transform: scale(var(--fx, 1), 1); } 50% { transform: scale(var(--fx, 1), 1.012); } }',
    '@keyframes mk-peek { from { opacity: 0; transform: translateY(45%); } }',
    '@media (max-width: 600px) { .mk[data-sm="0"], .mk-peek[data-sm="0"] { display: none; } .mk-peek { width: 40px; transform: translateY(calc(-100% + 3px)); } }',
    '@media (prefers-reduced-motion: reduce) { .mk-in, .mk-flip { animation: none !important; } .mk-head { transition: none !important; } }',
    ".hero.mk-hero { padding-bottom: 12px; }\n",
    ".hero.mk-hero > .horizon { display: none; }\n",
    ".mk-crew.mk-ring-stage { --line2: rgba(255,255,255,.14); position: relative; left: auto; right: auto; bottom: auto; transform: none; flex: 0 0 auto; align-self: center; width: min(900px, 100%); max-width: 100%; aspect-ratio: 900 / 430; margin: 36px auto 0; overflow: hidden; z-index: 0; pointer-events: none; -webkit-mask-image: linear-gradient(#000 82%, transparent); mask-image: linear-gradient(#000 82%, transparent); }\n",
    ".mk-ring-stage .mk-ring { position: absolute; left: 50%; top: 56%; border: 1px solid var(--line2); border-radius: 50%; transform: translate(-50%, -50%); }\n",
    ".mk-ring-stage .mk-ring.mk-r1 { width: 46%; aspect-ratio: 1; animation: mk-ring-spin 18s linear infinite; }\n",
    ".mk-ring-stage .mk-ring.mk-r2 { width: 72%; aspect-ratio: 1; border-color: rgba(255,255,255,.06); }\n",
    ".mk-ring-stage .mk-ring.mk-r3 { width: 98%; aspect-ratio: 1; border-color: rgba(255,255,255,.035); }\n",
    ".mk-ring-stage .mk-ring.mk-r1::after { content: \"\"; position: absolute; top: -4px; left: 50%; width: 8px; height: 8px; margin-left: -4px; border-radius: 50%; background: #F97316; box-shadow: 0 0 14px #F97316; }\n",
    "@keyframes mk-ring-spin { from { transform: translate(-50%, -50%) rotate(0); } to { transform: translate(-50%, -50%) rotate(360deg); } }\n",
    ".mk-ring-stage .mk-ts { position: absolute; display: block; height: auto; max-width: 100%; aspect-ratio: 1; object-fit: contain; filter: drop-shadow(0 18px 24px rgba(249,115,22,.3)); transform-origin: 50% 100%; animation: mk-ring-jump 2.2s cubic-bezier(.33,0,.3,1) infinite; animation-delay: var(--mk-jd,0s); }\n",
    ".mk-ring-stage .mk-ts-chief { left: 36.7%; top: 17%; width: 26.6%; --mk-jd: -1.1s; }\n",
    ".mk-ring-stage .mk-ts-fd { left: 1.5%; top: 40%; width: 17%; }\n",
    ".mk-ring-stage .mk-ts-crm { left: 18.5%; top: 10%; width: 17%; --mk-jd: -.28s; }\n",
    ".mk-ring-stage .mk-ts-web { left: 64.5%; top: 10%; width: 17%; --mk-jd: -.55s; }\n",
    ".mk-ring-stage .mk-ts-soc { left: 81.5%; top: 40%; width: 17%; --mk-jd: -.83s; }\n",
    ".mk-ring-stage .mk-tl { position: absolute; z-index: 1; display: block; transform: translateX(-50%); font: 500 10.5px/1 ui-monospace, \"SF Mono\", \"JetBrains Mono\", Menlo, Consolas, monospace; letter-spacing: .1em; text-transform: uppercase; color: #A1A1AA; background: rgba(17,17,21,.88); border: 1px solid var(--line2); border-radius: 99px; padding: 5px 10px; white-space: nowrap; }\n",
    ".mk-ring-stage .mk-tl-chief { left: 50%; top: 83%; color: #F97316; }\n",
    ".mk-ring-stage .mk-tl-fd { left: 10%; top: 81%; }\n",
    ".mk-ring-stage .mk-tl-crm { left: 27%; top: 51%; }\n",
    ".mk-ring-stage .mk-tl-web { left: 73%; top: 51%; }\n",
    ".mk-ring-stage .mk-tl-soc { left: 90%; top: 81%; }\n",
    "@keyframes mk-ring-jump { 0%{transform:translateY(0) scale(1,1) rotate(0)} 7%{transform:translateY(0) scale(1.07,.91) rotate(0)} 20%{transform:translateY(-15%) scale(.96,1.06) rotate(-2.5deg)} 36%{transform:translateY(-22%) scale(1,1) rotate(0)} 52%{transform:translateY(0) scale(1.08,.9) rotate(2deg)} 62%{transform:translateY(-6%) scale(.98,1.03) rotate(-.5deg)} 72%{transform:translateY(0) scale(1.02,.98) rotate(0)} 82%,100%{transform:translateY(0) scale(1,1) rotate(0)} }\n",
    "@keyframes mk-ring-jump-sm { 0%{transform:translateY(0) scale(1,1) rotate(0)} 7%{transform:translateY(0) scale(1.06,.93) rotate(0)} 20%{transform:translateY(-8%) scale(.97,1.05) rotate(-2.5deg)} 36%{transform:translateY(-12%) scale(1,1) rotate(0)} 52%{transform:translateY(0) scale(1.07,.92) rotate(2deg)} 62%{transform:translateY(-3%) scale(.99,1.02) rotate(-.5deg)} 72%{transform:translateY(0) scale(1.02,.98) rotate(0)} 82%,100%{transform:translateY(0) scale(1,1) rotate(0)} }\n",
    ".mk-ring-stage.mk-off .mk-ts, .mk-ring-stage.mk-off .mk-ring { animation-play-state: paused; }\n",
    "@media (max-width: 600px) {\n",
    " .hero.mk-hero { padding-bottom: 8px; }\n",
    " .mk-crew.mk-ring-stage { width: 100%; aspect-ratio: 900 / 560; margin-top: 28px; }\n",
    " .mk-ring-stage .mk-ring { top: 54%; }\n",
    " .mk-ring-stage .mk-ts-chief { left: 32%; top: 12%; width: 36%; }\n",
    " .mk-ring-stage .mk-ts-fd { left: 0; top: 46%; width: 25%; }\n",
    " .mk-ring-stage .mk-ts-crm { left: 12%; top: 8%; width: 23%; }\n",
    " .mk-ring-stage .mk-ts-web { left: 65%; top: 8%; width: 23%; }\n",
    " .mk-ring-stage .mk-ts-soc { left: 75%; top: 46%; width: 25%; }\n",
    " .mk-ring-stage .mk-tl { display: none; }\n",
    " .mk-ring-stage .mk-ts { animation-name: mk-ring-jump-sm; }\n",
    "}\n",
    "@media (prefers-reduced-motion: reduce) {\n",
    " .mk-ring-stage .mk-ts, .mk-ring-stage .mk-ring.mk-r1 { animation: none !important; }\n",
    " .mk-ring-stage .mk-ts { transform: none !important; }\n",
    " .mk-ring-stage .mk-ring.mk-r1 { transform: translate(-50%, -50%); }\n",
    "}\n",
  ].join('\n');

  // ---- running it in a page ----
  var REDUCE = false, scenes = [], styled = false;
  function el(n) { return n; }
  function setGaze(m, g) { var s = m.style; s.setProperty('--gx', g.x); s.setProperty('--gy', g.y); s.setProperty('--hr', g.hr); s.setProperty('--hy', g.hy); }
  function look(m, name) { var g = GAZE[name]; if (!g) return; setGaze(m, g); m.setAttribute('data-gaze', name); }
  function blink(m) {
    m.setAttribute('data-blinks', String((+m.getAttribute('data-blinks') || 0) + 1));
    m.setAttribute('data-blink', '');
    setTimeout(function () { m.removeAttribute('data-blink'); }, 750); // the eyes are closed and happy at rest; a "blink" is them opening for a moment
  }
  function stopEl(m) { if (m._t) { clearTimeout(m._t.b); clearTimeout(m._t.l); } m._t = null; }
  function startEl(m, rand) {
    stopEl(m);
    var t = m._t = { b: 0, l: 0 };
    (function nextBlink() { t.b = setTimeout(function () { blink(m); nextBlink(); }, blinkDelay(rand)); })();
    (function nextLook() { t.l = setTimeout(function () { if (!(m._fAt && Date.now() - m._fAt < 2000)) look(m, pickGaze(rand, m.getAttribute('data-gaze'))); nextLook(); }, lookDelay(rand)); })();
  }
  function Scene(rootEl, rand) { this.root = rootEl; this.els = [].slice.call(rootEl.querySelectorAll('.mk')); this.rand = rand; this.vis = true; this.on = false; }
  Scene.prototype.update = function () {
    var hidden = typeof document !== 'undefined' && document.hidden;
    var should = this.vis && !hidden && !REDUCE;
    this.root.classList.toggle('mk-off', !this.vis || !!hidden);
    if (should === this.on) return;
    this.on = should;
    var self = this;
    this.els.forEach(function (m) { if (should) startEl(m, self.rand); else stopEl(m); });
  };
  function watch(scene) {
    scenes.push(scene);
    if ('IntersectionObserver' in root) new IntersectionObserver(function (es) { scene.vis = es[es.length - 1].isIntersecting; if (scene.vis && scene.onSeen) { var f = scene.onSeen; scene.onSeen = null; f(); } scene.update(); }).observe(scene.root);
    else if (scene.onSeen) { scene.onSeen(); scene.onSeen = null; }
    scene.update();
  }
  function style() { if (styled) return; styled = true; var s = document.createElement('style'); s.id = 'mk-css'; s.textContent = CSS; document.head.appendChild(s); }

  function mountPeekers(rand) {
    PEEK.forEach(function (p) {
      var host = document.querySelector(p.host), m = CAST.filter(function (c) { return c.id === p.id; })[0];
      if (!host || !m || host.querySelector('.mk-peek')) return;
      var w = document.createElement('div'); w.className = 'mk-peek'; w.setAttribute('data-side', p.side); w.setAttribute('data-sm', p.sm ? '1' : '0'); w.setAttribute('aria-hidden', 'true');
      w.innerHTML = html(m, { crop: true, gaze: p.side === 'r' ? 'left' : 'right' }); // each one looks towards the page
      host.classList.add('mk-host'); host.appendChild(w);
      var sc = new Scene(w, rand); sc.onSeen = function () { w.classList.add('up'); };
      if (REDUCE) w.classList.add('up');
      watch(sc);
    });
  }

  // The hero ring from aidentify.site, with the same pictures served by this app.
  var RING_IMG = '/brand/meerkat-';
  function ringHtml() {
    var team = [['fd', 'Front Desk'], ['crm', 'CRM'], ['web', 'Funnel'], ['soc', 'Social'], ['chief', 'Chief']];
    return '<span class="mk-ring mk-r3"></span><span class="mk-ring mk-r2"></span><span class="mk-ring mk-r1"></span>' +
      team.map(function (m) {
        var chief = m[0] === 'chief';
        return '<img class="mk-ts mk-ts-' + m[0] + '" src="' + RING_IMG + (chief ? 'chief' : 'team') + '-open.png" width="512" height="512" alt="" draggable="false" decoding="async"><span class="mk-tl mk-tl-' + m[0] + '">' + m[1] + '</span>';
      }).join('');
  }
  function RingScene(rootEl, rand) {
    this.root = rootEl; this.vis = true; this.on = false; this.preloaded = false;
    this.imgs = [].slice.call(rootEl.querySelectorAll('.mk-ts'));
    this.rand = rand;
    this.imgs.forEach(function (img) { img._ringOpen = img.getAttribute('src'); });
  }
  RingScene.prototype.schedule = function (img) {
    var self = this;
    img._ringTimer = setTimeout(function () {
      var open = img._ringOpen, closed = open.replace('-open.png', '-blink.png');
      img.setAttribute('src', closed);
      img._ringTimer = setTimeout(function () {
        img.setAttribute('src', open);
        img.dataset.blinks = String((+(img.dataset.blinks || 0)) + 1);
        if (self.rand() < 0.15) {
          img._ringTimer = setTimeout(function () {
            img.setAttribute('src', closed);
            img._ringTimer = setTimeout(function () { img.setAttribute('src', open); self.schedule(img); }, 140);
          }, 140);
        } else self.schedule(img);
      }, 140 + self.rand() * 50);
    }, 2000 + self.rand() * 4500);
  };
  RingScene.prototype.update = function () {
    var should = this.vis && !document.hidden && !REDUCE;
    this.root.classList.toggle('mk-off', !this.vis || document.hidden);
    if (should === this.on) return;
    this.on = should;
    var self = this;
    if (should && !this.preloaded) {
      this.preloaded = true;
      new Image().src = RING_IMG + 'team-blink.png';
      new Image().src = RING_IMG + 'chief-blink.png';
    }
    this.imgs.forEach(function (img) {
      clearTimeout(img._ringTimer);
      img.setAttribute('src', img._ringOpen);
      if (should) self.schedule(img);
    });
  };

  function mount() {
    if (typeof document === 'undefined') return null;
    var hero = document.querySelector('.hero'); if (!hero || hero.querySelector('.mk-crew')) return null;
    REDUCE = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var seed = root.__hmSeed, rand = seed != null ? rng(seed) : Math.random;
    style();
    var crew = document.createElement('div'); crew.className = 'mk-crew mk-ring-stage'; crew.setAttribute('aria-hidden', 'true');
    crew.innerHTML = ringHtml();
    hero.classList.add('mk-hero'); hero.appendChild(crew);
    var scene = new RingScene(crew, rand); watch(scene);
    mountPeekers(rand);
    document.addEventListener('visibilitychange', function () { scenes.forEach(function (s) { s.update(); }); });
    return scene;
  }

  root.HomeMeerkats = { CAST: CAST, GAZE: GAZE, CSS: CSS, html: html, rng: rng, blinkDelay: blinkDelay, lookDelay: lookDelay, pickGaze: pickGaze, cursorGaze: cursorGaze, blink: blink, look: look, mount: mount, scenes: scenes, PEEK: PEEK, el: el };
  if (typeof document !== 'undefined' && !root.__hmNoAuto) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  }
})(typeof window !== 'undefined' ? window : globalThis);
