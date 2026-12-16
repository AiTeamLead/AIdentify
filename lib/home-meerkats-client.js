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
    { id: 'lead',     lead: true, prop: 'chin',   w: 20,   cx: 50, b: -38.6, row: 1, gaze: 'camera',  sm: 1 },
    { id: 'explorer', prop: 'hat',    w: 12.2,   cx: 50, b: 14,  row: 3, gaze: 'upRight', sm: 1 },
    { id: 'plain-a',  prop: '',       w: 11.7, cx: 35, b: 10.6,  row: 3, gaze: 'left',    sm: 0 },
    { id: 'chin',     prop: 'chin',   w: 12.2, cx: 66, b: 8,  row: 2, gaze: 'up',      sm: 1 },
    { id: 'cheek',    prop: 'cheek',  w: 13, cx: 17, b: -8.5,  row: 2, gaze: 'right',   sm: 1 },
    { id: 'plain-b',  prop: '',       w: 12.2,   cx: 85, b: -14,  row: 2, gaze: 'upLeft',  sm: 0 },
    { id: 'pencil',   prop: 'pencil', w: 14.8,   cx: 29, b: -31, row: 1, gaze: 'camera',  sm: 1 }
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

  // ---- the drawing: the friendly meerkat of the team's design (orange patches round happy eyes, cream face and neck, dark-centred ears)
  // in the warm flat palette of the second reference (golden head, deep-orange body, soft cream, brown lines).
  // Local box 200 x 300, shown through viewBox 30..170. Head pivot at the neck (100,132). Body shapes run far below the box so they sink into the horizon fade.
  var P = {
    torso: 'M80 128C78 150 70 170 62 200L50 1300H150L138 200C130 170 122 150 120 128Z',
    chest: 'M86 130C84 160 78 210 72 1300H128C122 210 116 160 114 130Z',
    head: 'M100 10C132 10 152 34 154 66C155 90 146 112 128 126L100 132L72 126C54 112 45 90 46 66C48 34 68 10 100 10Z',
    face: 'M100 46C110 41 122 37 134 42C145 48 148 62 146 78C144 96 130 112 118 124C112 130 106 136 100 136C94 136 88 130 82 124C70 112 56 96 54 78C52 62 55 48 66 42C78 37 90 41 100 46Z'
  };
  // the palette, from the reference: golden head, deep-orange body, soft cream, brown-orange lines, dark brown nose and eyes.
  // Back rows are mixed toward a warm dark brown (keeps the orange) so they sit further away (no blur, no filter).
  var PAL = { crown: '#F5A82F', body: '#DB7414', cream: '#FFD98B', patch: '#E98A22', ink: '#4A2012', line: '#B5560F', ear: '#A24F12', tongue: '#EE7B22', fleck: '#E58A20', chest: '#EDB766', hat: '#E2B35E', brim: '#C28E3E', band: '#7A4A22', pen: '#EBB347', rub: '#D9695A' };
  function mix(a, b, t) {
    var p = function (h) { return [1, 3, 5].map(function (i) { return parseInt(h.substr(i, 2), 16); }); }, x = p(a), y = p(b);
    return '#' + x.map(function (v, i) { return ('0' + Math.round(v + (y[i] - v) * t).toString(16)).slice(-2); }).join('');
  }
  function rowVars(t) { return Object.keys(PAL).map(function (k) { return '--mk-' + k + ': ' + (t ? mix(PAL[k], '#2B1409', t) : PAL[k]) + ';'; }).join(' '); }
  function grad(id, y1, y2, stops) {
    return '<linearGradient id="' + id + '" gradientUnits="userSpaceOnUse" x1="0" y1="' + y1 + '" x2="0" y2="' + y2 + '">' + stops.map(function (s) {
      return '<stop offset="' + s[0] + '" stop-color="' + s[1] + '" stop-opacity="' + s[2] + '"/>';
    }).join('') + '</linearGradient>';
  }
  // the page's own ember glow, warming the lower parts of every meerkat; defined once, used by all
  var DEFS = '<svg id="mk-defs" width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>' +
    grad('mk-glow', 300, 130, [[0, '#F07818', 0.42], [1, '#F07818', 0]]) + grad('mk-glowh', 136, 70, [[0, '#F59A3C', 0.26], [1, '#F59A3C', 0]]) + '</defs></svg>';

  function eyeAt(cx) { // an open eye (a blink swaps it for the happy arc)
    return '<g class="mk-pupil"><circle class="k-ink" cx="' + cx + '" cy="77" r="5.4"/><circle class="mk-glint" cx="' + (cx + 1.8) + '" cy="75" r="1.7"/></g>';
  }
  function lidAt(cx) { return '<path class="mk-lid" d="M' + (cx - 9) + ' 80Q' + cx + ' 68 ' + (cx + 9) + ' 80"/>'; }

  function art(m, crop) {
    var p = m.prop, o = '';
    o += '<g class="mk-body"><path class="k-body" d="' + P.torso + '"/><path class="k-cream" d="' + P.chest + '"/>' +
      '<path class="k-bdash" d="M66 236l1 7M72 262l1 7M134 244l-1 7M128 270l-1 7"/><path class="k-chestdot" d="M96 162l1 5M104 174l1 5M99 190l1 5"/>' +
      '<path d="' + P.torso + '" fill="url(#mk-glow)"/>';
    if (p === 'pencil') o += '<g class="mk-prop mk-pencil" transform="translate(126 208) rotate(16)"><rect x="-4.5" y="-44" width="9" height="62" rx="1.4" class="k-pen"/><rect x="-4.5" y="-50" width="9" height="7" rx="2.2" class="k-rub"/><rect x="-4.5" y="-44" width="9" height="3.5" fill="#B9B0A0"/><path d="M-4.5 18L0 31L4.5 18Z" fill="#F2D9A6"/><path d="M-1.6 26.6L0 31L1.6 26.6Z" class="k-ink"/></g>' +
      '<ellipse class="k-paw" cx="127" cy="213" rx="10.5" ry="9"/><path class="k-line" d="M121 208l-1-4M127 206v-5M133 208l1-4"/>';
    o += '</g>';
    o += '<g class="mk-head"><ellipse class="k-crown" cx="44" cy="70" rx="12" ry="17"/><ellipse class="k-ear" cx="46.5" cy="71" rx="6.8" ry="11"/>' +
      '<ellipse class="k-crown" cx="156" cy="70" rx="12" ry="17"/><ellipse class="k-ear" cx="153.5" cy="71" rx="6.8" ry="11"/>' +
      '<path class="k-crown" d="' + P.head + '"/><path class="k-cream" d="' + P.face + '"/>' +
      '<ellipse class="mk-patch" cx="76" cy="77" rx="17" ry="12.5" transform="rotate(-12 76 77)"/><ellipse class="mk-patch" cx="124" cy="77" rx="17" ry="12.5" transform="rotate(12 124 77)"/>' +
      '<path class="k-fleck" d="M92 22l1 5M108 20l1 5M100 31l1 4M80 30l1 4M120 29l1 4"/>' +
      '<path d="' + P.head + '" fill="url(#mk-glowh)"/>' +
      eyeAt(76) + eyeAt(124) + lidAt(76) + lidAt(124) +
      '<path class="k-ink" d="M93 101C93 96 107 96 107 101C107 107 103 110 100 110C97 110 93 107 93 101Z"/>' +
      '<path class="k-tongue" d="M91 122C95 133 105 133 109 122Q100 127 91 122Z"/>' +
      '<path class="mk-smile" d="M100 110V115M83 114Q100 129 117 114"/>' +
      '<g class="mk-wh"><path d="M62 100L30 94M62 107L28 109M64 114L34 124M138 100L170 94M138 107L172 109M136 114L166 124"/></g>';
    if (p === 'hat') o += '<g class="mk-prop mk-hat"><ellipse class="k-brim" cx="100" cy="28" rx="60" ry="10"/><path class="k-hat" d="M60 27C58 -6 142 -6 140 27Z"/><path class="k-band" d="M60 18H140L140 27Q100 33 60 27Z"/></g>';
    o += '</g>';
    if (p === 'chin') o += '<g class="mk-prop mk-hand"><path class="k-body k-edge" d="M128 214C146 188 138 158 120 142L110 152C120 166 122 188 120 214Z"/><ellipse class="k-paw" cx="113" cy="136" rx="12" ry="10"/><path class="k-line" d="M105 130l-2-5M112 128l-1-6M120 131l3-4"/></g>';
    if (p === 'cheek') o += '<g class="mk-prop mk-hand"><path class="k-body k-edge" d="M72 214C52 190 46 140 58 114L70 120C64 146 74 188 80 214Z"/><ellipse class="k-paw" cx="61" cy="106" rx="11" ry="10"/><path class="k-line" d="M54 99l-3-4M61 97l-1-6M68 100l3-3"/></g>';
    return '<svg viewBox="' + (crop ? '30 4 140 190' : '30 0 140 300') + '" xmlns="http://www.w3.org/2000/svg" focusable="false">' + o + '</svg>';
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
    '.mk { position: absolute; transform: translateX(-50%); pointer-events: none; ' + rowVars(0) + ' }',
    '.mk[data-row="1"] { z-index: 3; } .mk[data-row="2"] { z-index: 2; ' + rowVars(0.16) + ' } .mk[data-row="3"] { z-index: 1; ' + rowVars(0.34) + ' }',
    '.mk svg { display: block; width: 100%; height: auto; overflow: visible; }',
    '.k-crown { fill: var(--mk-crown); } .k-body { fill: var(--mk-body); } .k-cream { fill: var(--mk-cream); } .mk-patch, .k-paw { fill: var(--mk-patch); } .k-ear { fill: var(--mk-ear); } .k-ink { fill: var(--mk-ink); } .k-tongue { fill: var(--mk-tongue); } .mk-glint { fill: #FFF3D6; }',
    '.k-hat { fill: var(--mk-hat); } .k-brim { fill: var(--mk-brim); } .k-band { fill: var(--mk-band); } .k-pen { fill: var(--mk-pen); } .k-rub { fill: var(--mk-rub); } .k-paw { stroke: var(--mk-line); stroke-width: 1.6; } .k-edge { stroke: var(--mk-line); stroke-width: 1.6; }',
    '.k-fleck, .k-bdash, .k-chestdot, .k-line, .mk-smile, .mk-lid, .mk-wh path { fill: none; stroke-linecap: round; } .k-fleck { stroke: var(--mk-fleck); stroke-width: 2.2; } .k-bdash { stroke: var(--mk-line); stroke-opacity: .7; stroke-width: 2.2; } .k-chestdot { stroke: var(--mk-chest); stroke-width: 2.2; } .k-line { stroke: var(--mk-line); stroke-width: 2; } .mk-smile { stroke: var(--mk-ink); stroke-width: 3.2; } .mk-lid { stroke: var(--mk-ink); stroke-width: 3.4; } .mk-wh path { stroke: var(--mk-line); stroke-width: 1.8; }',
    '.mk-in { animation: mk-rise .95s cubic-bezier(.34, 1.56, .64, 1) calc(var(--d0, 1.3s) + var(--i, 0) * 90ms) backwards; }',
    '.mk-body { transform-box: view-box; transform-origin: 100px 300px; animation: mk-breathe var(--bd, 4.6s) ease-in-out var(--bw, 0s) infinite; }',
    '.mk-head { transform-box: view-box; transform-origin: 100px 132px; transform: translate(0, calc(var(--hy, 0) * 1px)) rotate(calc(var(--hr, 0) * 1deg)); transition: transform .55s cubic-bezier(.3, .7, .3, 1); }',
    '.mk-pupil { transform: translate(calc(var(--gx, 0) * 3.2px), calc(var(--gy, 0) * 2.2px)); transition: transform .42s cubic-bezier(.3, .7, .3, 1); }',
    '.mk-lid { opacity: 0; transition: opacity .06s; }',
    '.mk[data-blink] .mk-lid { opacity: 1; } .mk[data-blink] .mk-pupil { opacity: 0; }',
    '.mk[data-follow] .mk-head, .mk[data-follow] .mk-pupil { transition-duration: .16s; }',
    '.mk-off .mk-body, .mk-off .mk-in { animation-play-state: paused; }',
    '.hero.mk-hero { --mk-w: min(660px, 94vw); padding-bottom: calc(var(--mk-w) * 230 / 760 + 52px); }',
    '@media (min-width: 1024px) { .hero.mk-hero { --mk-w: min(760px, 94vw); } }',
    '.mk-host { position: relative; margin-top: .9rem; }',
    '.mk-peek { position: absolute; top: 0; width: 46px; transform: translateY(calc(-100% + 4px)); z-index: 1; pointer-events: none; user-select: none; }',
    '.mk-peek[data-side="r"] { right: 5%; } .mk-peek[data-side="l"] { left: 5%; }',
    '.mk-peeker { position: relative; left: auto; bottom: auto; width: 100%; transform: none; }',
    '.mk-peeker .mk-in { -webkit-mask-image: linear-gradient(to bottom, #000 72%, transparent 100%); mask-image: linear-gradient(to bottom, #000 72%, transparent 100%); }',
    '.mk-peek:not(.up) .mk-in { opacity: 0; }',
    '.mk-peek.up .mk-in { animation: mk-peek .85s cubic-bezier(.34, 1.56, .64, 1) backwards; }',
    '@keyframes mk-rise { from { opacity: 0; transform: translateY(40%); } }',
    '@keyframes mk-breathe { 50% { transform: scaleY(1.012); } }',
    '@keyframes mk-peek { from { opacity: 0; transform: translateY(45%); } }',
    '@media (max-width: 600px) { .hero.mk-hero { --mk-w: 150vw; } .mk[data-sm="0"], .mk-peek[data-sm="0"] { display: none; } .mk-peek { width: 40px; transform: translateY(calc(-100% + 3px)); } }',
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
    crew.innerHTML = DEFS + CAST.map(function (m) { return html(m); }).join('');
    crew.style.setProperty('--d0', hero.getBoundingClientRect().bottom - 120 < window.innerHeight ? '1.3s' : '.15s'); // follow the horizon's fade-up on first paint; if the crew starts below the screen, rise as soon as it is seen
    hero.classList.add('mk-hero'); hero.appendChild(crew); // the hero gets the bottom room the crew stands in
    var scene = new Scene(crew, rand); watch(scene);
    followCursor(crew.querySelector('.mk[data-lead]'));
    mountPeekers(rand);
    document.addEventListener('visibilitychange', function () { scenes.forEach(function (s) { s.update(); }); });
    return scene;
  }

  root.HomeMeerkats = { DEFS: DEFS, CAST: CAST, GAZE: GAZE, CSS: CSS, html: html, rng: rng, blinkDelay: blinkDelay, lookDelay: lookDelay, pickGaze: pickGaze, cursorGaze: cursorGaze, blink: blink, look: look, mount: mount, scenes: scenes, PEEK: PEEK, el: el };
  if (typeof document !== 'undefined' && !root.__hmNoAuto) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  }
})(typeof window !== 'undefined' ? window : globalThis);
