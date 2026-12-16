// The meerkat crew on the home page (UI-16): seven vector meerkats that sit together on the hero's horizon, blink at random and look
// around at random, while only the lead follows the cursor. Served at /home-meerkats.js and loaded by home.html with one script tag;
// it builds everything itself (markup + its own <style>), so home.css and home.js are not touched.
// HomeMeerkats.CAST is the one table (who, how big, where, which prop); .html(member) draws one; .blinkDelay / .lookDelay / .pickGaze
// / .rng are the pure scheduler; .cursorGaze turns a pointer position into a look; .mount() builds the crew into .hero.
// Browser-safe: no node: imports, ever. Transform/opacity only in keyframes, and no blur anywhere (the home page's own rule).
(function (root) {
  'use strict';

  // who is in the crew. w = width in % of the crew box, cx = centre in %, b = bottom in % of the crew height (negative = feet below the
  // fade), row 1 = front, 3 = back (darker fur, so the back ones read as further away without any filter), sm = kept on phones.
  var CAST = [
    { id: 'lead',     lead: true, prop: 'chin',   w: 25,   cx: 50, b: -28.5, row: 1, gaze: 'camera',  sm: 1 },
    { id: 'explorer', prop: 'hat',    w: 15,   cx: 50, b: 28.5,  row: 3, gaze: 'upRight', sm: 1 },
    { id: 'plain-a',  prop: '',       w: 14.5, cx: 35, b: 17.4,  row: 3, gaze: 'left',    sm: 0 },
    { id: 'chin',     prop: 'chin',   w: 15.5, cx: 66, b: 13.5,  row: 2, gaze: 'up',      sm: 1 },
    { id: 'cheek',    prop: 'cheek',  w: 16.5, cx: 17, b: -2.4,  row: 2, gaze: 'right',   sm: 1 },
    { id: 'plain-b',  prop: '',       w: 15,   cx: 85, b: -7.1,  row: 2, gaze: 'upLeft',  sm: 0 },
    { id: 'pencil',   prop: 'pencil', w: 19,   cx: 29, b: -25.4, row: 1, gaze: 'camera',  sm: 1 }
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
    upLeft:  { x: -0.8, y: -0.8, hr: -6, hy: -2 },
    upRight: { x: 0.8,  y: -0.8, hr: 6,  hy: -2 }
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
    return { x: x, y: y, hr: x * 6, hy: y * 3 };
  }
  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); }

  // ---- the drawing: one meerkat, 200 x 300 box, head pivot at (100,142); every moving part is its own group ----
  function eye(cx, cy) {
    return '<g><circle class="mk-fur" cx="' + cx + '" cy="' + cy + '" r="19"/><circle class="mk-white" cx="' + cx + '" cy="' + cy + '" r="12.6"/>' +
      '<g transform="translate(' + cx + ' ' + cy + ')"><g class="mk-pupil"><circle class="mk-ink" r="7.4"/><circle class="mk-white" cx="2.4" cy="-2.6" r="2.2"/></g></g>' +
      '<g class="mk-lid"><circle class="mk-fur" cx="' + cx + '" cy="' + cy + '" r="19.6"/><path class="mk-lash" d="M' + (cx - 13) + ' ' + (cy + 9) + 'Q' + cx + ' ' + (cy + 15) + ' ' + (cx + 13) + ' ' + (cy + 9) + '"/></g></g>';
  }
  function art(m, crop) {
    var p = m.prop, o = '';
    // body: torso, belly, two arms (the pencil is held at the right hand)
    o += '<g class="mk-body"><path class="mk-fur" d="M40 300C40 214 46 160 78 138L122 138C154 160 160 214 160 300Z"/>' +
      '<path class="mk-belly" d="M70 300C70 224 76 168 100 152C124 168 130 224 130 300Z"/>' +
      '<path class="mk-arm" d="M46 176C36 216 42 252 58 276C68 252 70 210 74 172Z"/>' +
      '<path class="mk-arm" d="M154 176C164 216 158 252 142 276C132 252 130 210 126 172Z"/>';
    if (p === 'pencil') o += '<g class="mk-prop mk-pencil" transform="translate(146 258) rotate(16)"><rect x="-5" y="-46" width="10" height="64" rx="1.5" fill="#F2B84B"/><rect x="-5" y="-46" width="10" height="4" fill="#B9B6B0"/><rect x="-5" y="-52" width="10" height="7" rx="2.4" fill="#E58B8B"/><path d="M-5 18L0 33L5 18Z" fill="#F4DDB5"/><path d="M-1.8 28.8L0 33L1.8 28.8Z" fill="#18171C"/></g><circle class="mk-paw" cx="147" cy="262" r="9"/><path class="mk-fing" d="M143 257L141 253M148 255L148 250M152 258L154 254"/>';
    o += '</g>';
    // head
    o += '<g class="mk-head">' +
      '<g class="mk-ears"><circle class="mk-ear" cx="46" cy="84" r="17"/><circle class="mk-ear2" cx="49" cy="84" r="9"/><circle class="mk-ear" cx="154" cy="84" r="17"/><circle class="mk-ear2" cx="151" cy="84" r="9"/></g>' +
      '<ellipse class="mk-fur" cx="100" cy="84" rx="52" ry="54"/>' +
      '<path class="mk-face" d="M100 44C128 44 146 66 144 92C142 116 124 142 100 146C76 142 58 116 56 92C54 66 72 44 100 44Z"/>' +
      '<g class="mk-eyes">' + eye(76, 88) + eye(124, 88) + '</g>' +
      '<path class="mk-ink" d="M91 112Q100 107 109 112Q106 123 100 124Q94 123 91 112Z"/>' +
      '<path class="mk-line" d="' + (m.lead ? 'M100 124V129M90 136Q100 129 110 136' : 'M100 124V129M92 133Q100 138 108 133') + '"/>' +
      '<g class="mk-wh"><path d="M84 116L50 108M84 121L48 122M85 126L52 136M116 116L150 108M116 121L152 122M115 126L148 136"/></g>';
    if (m.lead) o += '<g class="mk-brows"><path d="M58 62Q70 53 90 64"/><path d="M110 63Q132 50 146 62"/></g>';
    if (p === 'hat') o += '<g class="mk-prop mk-hat"><ellipse cx="100" cy="42" rx="63" ry="13" fill="#A98C5E"/><path d="M64 40C62 6 138 6 136 40Z" fill="#BFA06C"/><path d="M64 31H136V40Q100 46 64 40Z" fill="#6E4B2C"/></g>';
    o += '</g>';
    // a raised paw over the face (after the head, so it stays in front)
    if (p === 'chin') o += '<g class="mk-prop mk-hand"><path class="mk-arm" d="M150 214C166 176 150 150 122 146L116 160C134 164 138 184 128 214Z"/><circle class="mk-paw" cx="113" cy="151" r="10.5"/><path class="mk-fing" d="M107 145L105 140M113 143L113 138M119 145L121 140"/></g>';
    if (p === 'cheek') o += '<g class="mk-prop mk-hand"><path class="mk-arm" d="M50 214C26 180 30 140 56 120L70 132C56 150 60 178 72 214Z"/><circle class="mk-paw" cx="62" cy="123" r="10.5"/><path class="mk-fing" d="M56 117L54 112M62 115L62 110M68 117L70 112"/></g>';
    return '<svg viewBox="' + (crop ? '24 6 152 170' : '0 0 200 300') + '" xmlns="http://www.w3.org/2000/svg" focusable="false">' + o + '</svg>';
  }
  function html(m, opt) {
    var crop = !!(opt && opt.crop), gz = (opt && opt.gaze) || m.gaze, h = hash(m.id), g = GAZE[gz] || GAZE.camera, i = CAST.indexOf(m);
    var pos = crop ? '' : 'left:' + m.cx + '%;bottom:' + m.b + '%;width:' + m.w + '%;';
    return '<div class="mk' + (crop ? ' mk-peeker' : '') + '" data-id="' + m.id + '" data-row="' + (crop ? 1 : m.row) + '" data-sm="' + (m.sm ? 1 : 0) + '"' + (m.lead ? ' data-lead="1"' : '') + ' data-gaze="' + gz + '" data-blinks="0"' +
      ' style="' + pos + '--i:' + (i < 0 ? 0 : i) + ';--bd:' + (4.2 + (h % 14) / 10).toFixed(1) + 's;--bw:-' + ((h >> 3) % 40 / 10).toFixed(1) + 's;--gx:' + g.x + ';--gy:' + g.y + ';--hr:' + g.hr + ';--hy:' + g.hy + '" aria-hidden="true">' +
      '<div class="mk-in">' + art(m, crop) + '</div></div>';
  }

  var CSS = [
    '.mk-crew { position: absolute; left: 50%; bottom: 0; width: var(--mk-w, min(660px, 94vw)); aspect-ratio: 760 / 290; transform: translateX(-50%); z-index: 0; pointer-events: none; user-select: none; -webkit-mask-image: linear-gradient(to bottom, #000 79%, transparent 100%); mask-image: linear-gradient(to bottom, #000 79%, transparent 100%); }',
    '.mk { position: absolute; transform: translateX(-50%); pointer-events: none; --mk-fur: #E0693F; --mk-fur-d: #B8512D; --mk-face: #F9F8F3; --mk-ink: #18171C; --mk-ear: #5E382A; --mk-ear2: #82503A; }',
    '.mk[data-row="1"] { z-index: 3; } .mk[data-row="2"] { z-index: 2; --mk-fur: #C95C35; --mk-fur-d: #A24627; --mk-face: #EADFCF; } .mk[data-row="3"] { z-index: 1; --mk-fur: #A94A2B; --mk-fur-d: #873A21; --mk-face: #E4D2BB; }',
    '.mk svg { display: block; width: 100%; height: auto; overflow: visible; }',
    '.mk-fur { fill: var(--mk-fur); } .mk-face, .mk-belly { fill: var(--mk-face); } .mk-white { fill: #FFFFFF; } .mk-ink { fill: var(--mk-ink); } .mk-ear { fill: var(--mk-ear); } .mk-ear2 { fill: var(--mk-ear2); }',
    '.mk-arm { fill: var(--mk-fur-d); } .mk-paw { fill: var(--mk-fur); stroke: var(--mk-fur-d); stroke-width: 1.6; } .mk-fing { fill: none; stroke: var(--mk-fur-d); stroke-width: 1.8; stroke-linecap: round; }',
    '.mk-line, .mk-lash, .mk-brows path { fill: none; stroke: var(--mk-ink); stroke-linecap: round; } .mk-line { stroke-width: 2.4; } .mk-lash { stroke-width: 2.8; } .mk-brows path { stroke-width: 3.6; }',
    '.mk-wh path { fill: none; stroke: var(--mk-ink); stroke-width: 1.6; stroke-linecap: round; opacity: .8; }',
    '.mk-in { animation: mk-rise .95s cubic-bezier(.34, 1.56, .64, 1) calc(var(--d0, 1.3s) + var(--i, 0) * 90ms) backwards; }',
    '.mk-body { transform-box: view-box; transform-origin: 100px 300px; animation: mk-breathe var(--bd, 4.6s) ease-in-out var(--bw, 0s) infinite; }',
    '.mk-head { transform-box: view-box; transform-origin: 100px 142px; transform: translate(0, calc(var(--hy, 0) * 1px)) rotate(calc(var(--hr, 0) * 1deg)); transition: transform .55s cubic-bezier(.3, .7, .3, 1); }',
    '.mk-pupil { transform: translate(calc(var(--gx, 0) * 4.8px), calc(var(--gy, 0) * 4.4px)); transition: transform .42s cubic-bezier(.3, .7, .3, 1); }',
    '.mk-lid { transform-box: fill-box; transform-origin: 50% 0; transform: scaleY(0); transition: transform .07s ease-out; }',
    '.mk[data-blink] .mk-lid { transform: scaleY(1); }',
    '.mk[data-follow] .mk-head, .mk[data-follow] .mk-pupil { transition-duration: .16s; }',
    '.mk-off .mk-body, .mk-off .mk-in { animation-play-state: paused; }',
    '.hero.mk-hero { --mk-w: min(660px, 94vw); padding-bottom: calc(var(--mk-w) * 230 / 760 + 52px); }',
    '@media (min-width: 1024px) { .hero.mk-hero { --mk-w: min(760px, 94vw); } }',
    '.mk-host { position: relative; }',
    '.mk-peek { position: absolute; top: 0; width: 52px; transform: translateY(calc(-100% + 4px)); z-index: 1; pointer-events: none; user-select: none; }',
    '.mk-peek[data-side="r"] { right: 5%; } .mk-peek[data-side="l"] { left: 5%; }',
    '.mk-peeker { position: relative; left: auto; bottom: auto; width: 100%; transform: none; }',
    '.mk-peeker .mk-in { -webkit-mask-image: linear-gradient(to bottom, #000 60%, transparent 100%); mask-image: linear-gradient(to bottom, #000 60%, transparent 100%); }',
    '.mk-peek:not(.up) .mk-in { opacity: 0; }',
    '.mk-peek.up .mk-in { animation: mk-peek .85s cubic-bezier(.34, 1.56, .64, 1) backwards; }',
    '@keyframes mk-rise { from { opacity: 0; transform: translateY(40%); } }',
    '@keyframes mk-breathe { 50% { transform: scaleY(1.012); } }',
    '@keyframes mk-peek { from { opacity: 0; transform: translateY(45%); } }',
    '@media (max-width: 600px) { .hero.mk-hero { --mk-w: 150vw; } .mk[data-sm="0"], .mk-peek[data-sm="0"] { display: none; } .mk-peek { width: 44px; transform: translateY(calc(-100% + 3px)); } }',
    '@media (prefers-reduced-motion: reduce) { .mk-in, .mk-body { animation: none !important; } .mk-head, .mk-pupil, .mk-lid { transition: none !important; } }'
  ].join('\n');

  // ---- running it in a page ----
  var REDUCE = false, FINE = false, scenes = [], styled = false;
  function el(n) { return n; }
  function setGaze(m, g) { var s = m.style; s.setProperty('--gx', g.x); s.setProperty('--gy', g.y); s.setProperty('--hr', g.hr); s.setProperty('--hy', g.hy); }
  function look(m, name) { var g = GAZE[name]; if (!g) return; setGaze(m, g); m.setAttribute('data-gaze', name); }
  function blink(m) {
    m.setAttribute('data-blinks', String((+m.getAttribute('data-blinks') || 0) + 1));
    m.setAttribute('data-blink', '');
    setTimeout(function () { m.removeAttribute('data-blink'); }, 110);
  }
  function stopEl(m) { if (m._t) { clearTimeout(m._t.b); clearTimeout(m._t.l); } m._t = null; }
  function startEl(m, rand) {
    stopEl(m);
    var t = m._t = { b: 0, l: 0 };
    (function nextBlink() { t.b = setTimeout(function () { blink(m); if (rand() < 0.15) setTimeout(function () { if (m._t === t) blink(m); }, 240); nextBlink(); }, blinkDelay(rand)); })();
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

  // the lead's eyes follow the pointer (desktop only); after 2 s without movement it goes back to looking around by itself
  function followCursor(lead) {
    if (!FINE || REDUCE || !lead) return;
    var pending = null, raf = 0, idle = 0;
    function apply() {
      raf = 0; if (!pending) return;
      var r = lead.getBoundingClientRect(), g = cursorGaze({ x: r.left + r.width / 2, y: r.top + r.height * 0.3 }, pending, window.innerWidth, window.innerHeight);
      pending = null; setGaze(lead, g); lead.setAttribute('data-follow', ''); lead.setAttribute('data-gaze', 'cursor'); lead._fAt = Date.now();
      clearTimeout(idle); idle = setTimeout(function () { lead.removeAttribute('data-follow'); lead._fAt = 0; look(lead, 'camera'); }, 2000);
    }
    window.addEventListener('pointermove', function (e) {
      var s = scenes[0]; if (!s || !s.vis) return;
      pending = { x: e.clientX, y: e.clientY }; if (!raf) raf = requestAnimationFrame(apply);
    }, { passive: true });
  }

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

  function mount() {
    if (typeof document === 'undefined') return null;
    var hero = document.querySelector('.hero'); if (!hero || hero.querySelector('.mk-crew')) return null;
    REDUCE = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    FINE = !!(window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches);
    var seed = root.__hmSeed, rand = seed != null ? rng(seed) : Math.random;
    style();
    var crew = document.createElement('div'); crew.className = 'mk-crew'; crew.setAttribute('aria-hidden', 'true');
    crew.innerHTML = CAST.map(function (m) { return html(m); }).join('');
    crew.style.setProperty('--d0', hero.getBoundingClientRect().bottom - 120 < window.innerHeight ? '1.3s' : '.15s'); // follow the horizon's fade-up on first paint; if the crew starts below the screen, rise as soon as it is seen
    hero.classList.add('mk-hero'); hero.appendChild(crew); // the hero gets the bottom room the crew stands in
    var scene = new Scene(crew, rand); watch(scene);
    followCursor(crew.querySelector('.mk[data-lead]'));
    mountPeekers(rand);
    document.addEventListener('visibilitychange', function () { scenes.forEach(function (s) { s.update(); }); });
    return scene;
  }

  root.HomeMeerkats = { CAST: CAST, GAZE: GAZE, CSS: CSS, html: html, rng: rng, blinkDelay: blinkDelay, lookDelay: lookDelay, pickGaze: pickGaze, cursorGaze: cursorGaze, blink: blink, look: look, mount: mount, scenes: scenes, PEEK: PEEK, el: el };
  if (typeof document !== 'undefined' && !root.__hmNoAuto) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  }
})(typeof window !== 'undefined' ? window : globalThis);
