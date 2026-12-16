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
    { id: 'lead',     lead: true, prop: 'chin',   w: 18,   cx: 50, b: 11.2, row: 1, gaze: 'camera',  sm: 1 },
    { id: 'explorer', prop: 'hat',    w: 11,   cx: 50, b: 51.7,  row: 3, gaze: 'upRight', sm: 1 },
    { id: 'plain-a',  prop: '',       w: 10.5, cx: 35, b: 40.2,  row: 3, gaze: 'left',    sm: 0 },
    { id: 'chin',     prop: 'chin',   w: 11, cx: 66, b: 38.6,  row: 2, gaze: 'up',      sm: 1 },
    { id: 'cheek',    prop: 'cheek',  w: 12, cx: 17, b: 23.3,  row: 2, gaze: 'right',   sm: 1 },
    { id: 'plain-b',  prop: '',       w: 11,   cx: 85, b: 16,  row: 2, gaze: 'upLeft',  sm: 0 },
    { id: 'pencil',   prop: 'pencil', w: 14,   cx: 29, b: 3.7, row: 1, gaze: 'camera',  sm: 1 }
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
    left:    { x: -1,   y: 0,    hr: -4, hy: 0 },
    right:   { x: 1,    y: 0,    hr: 4,  hy: 0 },
    up:      { x: 0.2,  y: -1,   hr: 0,  hy: -3 },
    down:    { x: 0,    y: 0.85, hr: 0,  hy: 2 },
    upLeft:  { x: -0.8, y: -0.8, hr: -4, hy: -2 },
    upRight: { x: 0.8,  y: -0.8, hr: 4,  hy: -2 }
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
    return { x: x, y: y, hr: x * 4, hy: y * 3 };
  }
  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); }

  // ---- the drawing: the Chief icon's own traced shapes (280 x 348 box), repeated; head pivot at the neck (140,270) ----
  // D is copied from lib/chief-mascot-client.js (a test keeps the two identical)
  var D = {
    dome: 'M140 4.5C129.3 4.5 116.5 6.4 108 8C99.5 9.6 94.2 12 89 14C83.8 16 80.5 18 77 20C73.5 22 70.7 24 68 26C65.3 28 63.2 30 61 32C58.8 34 56.8 36 55 38C53.2 40 51.8 41.7 50 44C48.2 46.3 45.7 50 44 52C42.3 54 40.7 50 40 56C39.3 62 40 82.7 40 88L240 88C240 82.7 240.7 62 240 56C239.3 50 237.7 54 236 52C234.3 50 231.8 46.3 230 44C228.2 41.7 226.8 40 225 38C223.2 36 221.2 34 219 32C216.8 30 214.7 28 212 26C209.3 24 206.5 22 203 20C199.5 18 196.2 16 191 14C185.8 12 180.5 9.6 172 8C163.5 6.4 150.7 4.5 140 4.5Z',
    face: 'M140 63.5C136.5 61.6 125 55.1 119 52C113 48.9 108.7 46.5 104 45C99.3 43.5 95.3 43 91 43C86.7 43 82 43.8 78 45C74 46.2 71.2 46.8 67 50C62.8 53.2 57.3 57.5 53 64C48.7 70.5 44.7 80.7 41 89C37.3 97.3 33 107.3 31 114C29 120.7 28.2 122.3 29 129C29.8 135.7 32.3 147 36 154C39.7 161 44.2 165.5 51 171C57.8 176.5 70.2 181.7 77 187C83.8 192.3 89 197.7 92 203C95 208.3 94.5 207.8 95 219C95.5 230.2 95 261.5 95 270L185 270C185 261.5 184.5 230.2 185 219C185.5 207.8 185 208.3 188 203C191 197.7 196.2 192.3 203 187C209.8 181.7 222.2 176.5 229 171C235.8 165.5 240.3 161 244 154C247.7 147 250.2 135.7 251 129C251.8 122.3 251 120.7 249 114C247 107.3 242.7 97.3 239 89C235.3 80.7 231.3 70.5 227 64C222.7 57.5 217.2 53.2 213 50C208.8 46.8 206 46.2 202 45C198 43.8 193.3 43 189 43C184.7 43 180.7 43.5 176 45C171.3 46.5 167 48.9 161 52C155 55.1 143.5 61.6 140 63.5Z',
    body: 'M65 164C65 173.7 66.7 205.3 65 222C63.3 238.7 59.2 250.3 55 264C50.8 277.7 44.3 290 40 304C35.7 318 30.8 340.7 29 348L251 348C249.2 340.7 244.3 318 240 304C235.7 290 229.2 277.7 225 264C220.8 250.3 216.7 238.7 215 222C213.3 205.3 215 173.7 215 164Z',
    nose: 'M140 119.3C135.5 119.3 129.8 120.5 126.5 122C123.2 123.5 121.3 126.5 120.3 128.5C119.3 130.5 119.8 132.1 120.5 134C121.2 135.9 122.6 138.1 124.5 140C126.4 142 129.4 144.4 132 145.7C134.6 147 137.3 148 140 148C142.7 148 145.4 147 148 145.7C150.6 144.4 153.6 142 155.5 140C157.4 138.1 158.8 135.9 159.5 134C160.2 132.1 160.7 130.5 159.7 128.5C158.7 126.5 156.8 123.5 153.5 122C150.2 120.5 144.5 119.3 140 119.3Z',
    whiskers: ['M65 124.5Q86 125 100 130.5', 'M63 142Q78 138.5 99 137.5', 'M74 156Q84 147.5 100 144.5', 'M215 124.5Q194 125 180 130.5', 'M217 142Q202 138.5 181 137.5', 'M206 156Q196 147.5 180 144.5']
  };
  function art(m, crop) {
    var p = m.prop, o = '';
    o += '<g class="mk-body"><path class="mk-fur" d="' + D.body + '"/><path class="mk-fur" d="M29 340H251V1300H29Z"/><path class="mk-face" d="M95 190h90v1110H95z"/></g>';
    o += '<g class="mk-head"><path class="mk-fur" d="' + D.dome + '"/>' +
      '<circle class="mk-fur" cx="42" cy="87" r="34.8"/><circle class="mk-fur" cx="238.2" cy="87" r="34.8"/>' +
      '<path class="mk-face" d="' + D.face + '"/>' +
      // open dot eyes; a blink swaps them for the Chief's smiling arcs
      '<g class="mk-eyes"><g class="mk-pupil"><circle class="mk-ink" cx="88.5" cy="92" r="8.5"/></g><g class="mk-pupil"><circle class="mk-ink" cx="191.5" cy="92" r="8.5"/></g>' +
      '<path class="mk-lid" d="M74 96.5A14.5 13.5 0 0 1 103 96.5"/><path class="mk-lid" d="M177 96.5A14.5 13.5 0 0 1 206 96.5"/></g>' +
      '<path class="mk-ink" d="' + D.nose + '"/>' +
      '<g class="mk-wh">' + D.whiskers.map(function (w) { return '<path d="' + w + '"/>'; }).join('') + '</g>';
    if (p === 'hat') o += '<g class="mk-prop mk-hat"><ellipse cx="140" cy="40" rx="108" ry="19" fill="#A98C5E"/><path d="M76 38C72 -24 208 -24 204 38Z" fill="#BFA06C"/><path d="M76 24H204V38Q140 50 76 38Z" fill="#6E4B2C"/></g>';
    o += '</g>';
    // raised paws and the pencil sit in front of the head
    if (p === 'chin') o += '<g class="mk-prop mk-hand"><path class="mk-arm" d="M226 348C246 290 222 238 176 216L164 240C196 254 198 296 188 348Z"/><circle class="mk-paw" cx="172" cy="212" r="22"/><path class="mk-fing" d="M160 198L155 188M172 195L172 184M184 198L189 188"/></g>';
    if (p === 'cheek') o += '<g class="mk-prop mk-hand"><path class="mk-arm" d="M54 348C34 290 18 214 46 158L74 172C66 214 82 290 92 348Z"/><circle class="mk-paw" cx="62" cy="168" r="22"/><path class="mk-fing" d="M50 154L45 144M62 151L62 140M74 154L79 144"/></g>';
    if (p === 'pencil') o += '<g class="mk-prop mk-pencil" transform="translate(206 262) rotate(18) scale(1.5)"><rect x="-5" y="-46" width="10" height="64" rx="1.5" fill="#F2B84B"/><rect x="-5" y="-46" width="10" height="4" fill="#B9B6B0"/><rect x="-5" y="-52" width="10" height="7" rx="2.4" fill="#E58B8B"/><path d="M-5 18L0 33L5 18Z" fill="#F4DDB5"/><path d="M-1.8 28.8L0 33L1.8 28.8Z" fill="#18171C"/></g><circle class="mk-paw" cx="206" cy="266" r="19"/><path class="mk-fing" d="M196 254L192 245M206 251L206 241M216 254L220 245"/>';
    return '<svg viewBox="' + (crop ? '20 0 240 215' : '0 0 280 348') + '" xmlns="http://www.w3.org/2000/svg" focusable="false">' + o + '</svg>';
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
    '.mk { position: absolute; transform: translateX(-50%); pointer-events: none; --mk-fur: #DD6942; --mk-fur-d: #B8512D; --mk-face: #F9F8F3; --mk-ink: #18171C; }',
    '.mk[data-row="1"] { z-index: 3; } .mk[data-row="2"] { z-index: 2; --mk-fur: #C95C35; --mk-fur-d: #A24627; --mk-face: #EADFCF; } .mk[data-row="3"] { z-index: 1; --mk-fur: #A94A2B; --mk-fur-d: #873A21; --mk-face: #E4D2BB; }',
    '.mk svg { display: block; width: 100%; height: auto; overflow: visible; }',
    '.mk-fur { fill: var(--mk-fur); } .mk-face { fill: var(--mk-face); } .mk-ink { fill: var(--mk-ink); }',
    '.mk-arm { fill: var(--mk-fur-d); } .mk-paw { fill: var(--mk-fur); stroke: var(--mk-fur-d); stroke-width: 2.4; } .mk-fing { fill: none; stroke: var(--mk-fur-d); stroke-width: 2.6; stroke-linecap: round; }',
    '.mk-lid, .mk-wh path { fill: none; stroke: var(--mk-ink); stroke-linecap: round; } .mk-lid { stroke-width: 8.5; } .mk-wh path { stroke-width: 2.9; }',
    '.mk-in { animation: mk-rise .95s cubic-bezier(.34, 1.56, .64, 1) calc(var(--d0, 1.3s) + var(--i, 0) * 90ms) backwards; }',
    '.mk-body { transform-box: view-box; transform-origin: 140px 348px; animation: mk-breathe var(--bd, 4.6s) ease-in-out var(--bw, 0s) infinite; }',
    '.mk-head { transform-box: view-box; transform-origin: 140px 270px; transform: translate(0, calc(var(--hy, 0) * 1px)) rotate(calc(var(--hr, 0) * 1deg)); transition: transform .55s cubic-bezier(.3, .7, .3, 1); }',
    '.mk-pupil { transform: translate(calc(var(--gx, 0) * 7px), calc(var(--gy, 0) * 5px)); transition: transform .42s cubic-bezier(.3, .7, .3, 1); }',
    '.mk-lid { opacity: 0; transition: opacity .06s; }',
    '.mk[data-blink] .mk-lid { opacity: 1; } .mk[data-blink] .mk-pupil { opacity: 0; }',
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
