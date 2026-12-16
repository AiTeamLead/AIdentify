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
    { id: 'lead',     lead: true, prop: 'chin',   w: 18,   cx: 50, b: -26.3, row: 1, gaze: 'camera',  sm: 1 },
    { id: 'explorer', prop: 'hat',    w: 11,   cx: 50, b: 21.2,  row: 3, gaze: 'upRight', sm: 1 },
    { id: 'plain-a',  prop: '',       w: 10.6, cx: 35, b: 17.4,  row: 3, gaze: 'left',    sm: 0 },
    { id: 'chin',     prop: 'chin',   w: 11, cx: 66, b: 15.3,  row: 2, gaze: 'up',      sm: 1 },
    { id: 'cheek',    prop: 'cheek',  w: 11.8, cx: 17, b: -1,  row: 2, gaze: 'right',   sm: 1 },
    { id: 'plain-b',  prop: '',       w: 11,   cx: 85, b: -6.7,  row: 2, gaze: 'upLeft',  sm: 0 },
    { id: 'pencil',   prop: 'pencil', w: 13.5,   cx: 29, b: -23.1, row: 1, gaze: 'camera',  sm: 1 }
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

  // ---- the drawing: the team's reference meerkat — soft peach-orange fur with a fluffy outline, rust patches round happy closed eyes,
  // a cream brow band and fluffy cream cheeks, dark brown ears with an orange rim, brown nose, gentle smile, a fluffy cream chest.
  // Local box 200 x 300, shown through viewBox 30..170. Head pivot at the neck (100,112). Body shapes run far below the box so they sink into the horizon fade.
  function r1(n) { return Math.round(n * 10) / 10; }
  function bez(s, t) { var u = 1 - t; return [u * u * u * s[0][0] + 3 * u * u * t * s[1][0] + 3 * u * t * t * s[2][0] + t * t * t * s[3][0], u * u * u * s[0][1] + 3 * u * u * t * s[1][1] + 3 * u * t * t * s[2][1] + t * t * t * s[3][1]]; }
  // a closed outline of cubic segments (clockwise) drawn as little fur scallops; amps[i] = how fluffy segment i is (0 = smooth)
  function fluffy(segs, amps, step) {
    var d = '';
    segs.forEach(function (sg, si) {
      var n = Math.max(1, Math.round(Math.hypot(sg[3][0] - sg[0][0], sg[3][1] - sg[0][1]) / step)), prev = sg[0];
      if (si === 0) d += 'M' + prev[0] + ' ' + prev[1];
      for (var k = 1; k <= n; k++) {
        var p = bez(sg, k / n), tx = p[0] - prev[0], ty = p[1] - prev[1], tl = Math.hypot(tx, ty) || 1, a = amps[si];
        d += (a ? 'Q' + r1((prev[0] + p[0]) / 2 + (ty / tl) * a) + ' ' + r1((prev[1] + p[1]) / 2 - (tx / tl) * a) + ' ' : 'L') + r1(p[0]) + ' ' + r1(p[1]);
        prev = p;
      }
    });
    return d + 'Z';
  }
  // fluffy tufts hugging the body's two edges (the body colour, so they just roughen the outline)
  function sideFur(side) {
    var pts = [], d, x, y;
    for (y = 128; y <= 340; y += 9) { x = y < 205 ? 62 - 20 * Math.pow((y - 108) / 97, 0.85) : 42 - (y - 205) * 0.045; pts.push([side < 0 ? x : 200 - x, y]); }
    d = 'M' + (pts[0][0] - side * 9) + ' ' + pts[0][1] + 'L' + r1(pts[0][0]) + ' ' + pts[0][1];
    for (var i = 0; i < pts.length; i++) { var q = pts[i], n = pts[i + 1] || [q[0], q[1] + 9]; d += 'Q' + r1(q[0] + side * 7) + ' ' + r1((q[1] + n[1]) / 2 - 1) + ' ' + r1(n[0]) + ' ' + r1(n[1]); }
    return d + 'L' + (pts[pts.length - 1][0] - side * 9) + ' 349Z';
  }
  var P = {
    head: fluffy([[[100, 14], [124, 14], [150, 26], [158, 52]], [[158, 52], [164, 66], [166, 82], [160, 96]], [[160, 96], [154, 108], [130, 118], [112, 118]], [[112, 118], [106, 119], [103, 119], [100, 119]], [[100, 119], [97, 119], [94, 119], [88, 118]], [[88, 118], [70, 118], [46, 108], [40, 96]], [[40, 96], [34, 82], [36, 66], [42, 52]], [[42, 52], [50, 26], [76, 14], [100, 14]]], [3, 4.5, 4.5, 2, 2, 4.5, 4.5, 3], 8),
    face: fluffy([[[100, 40], [112, 40], [124, 34], [138, 38]], [[138, 38], [150, 42], [158, 56], [158, 72]], [[158, 72], [160, 86], [156, 100], [146, 108]], [[146, 108], [136, 116], [120, 120], [100, 120]], [[100, 120], [80, 120], [64, 116], [54, 108]], [[54, 108], [44, 100], [40, 86], [42, 72]], [[42, 72], [42, 56], [50, 42], [62, 38]], [[62, 38], [76, 34], [88, 40], [100, 40]]], [2, 2, 4.5, 3, 3, 4.5, 2, 2], 8),
    torso: 'M62 108C58 136 48 172 42 205L36 1300H164L158 205C152 172 142 136 138 108Z',
    chest: 'M82 108C82 140 74 175 68 205L63 1300H137L132 205C126 175 118 140 118 108Z'
  };
  P.furL = sideFur(-1); P.furR = sideFur(1);
  // the palette, from the reference. Back rows are mixed toward a warm dark brown (keeps the orange) so they sit further away (no blur, no filter).
  var PAL = { fur: '#EC8A55', furL: '#F6AA79', furD: '#D56A3E', patch: '#C2512E', cream: '#FBF1E2', creamD: '#E9D2B8', ear: '#3A2519', ink: '#3A241D', line: '#B5532F', hat: '#E2B35E', brim: '#C28E3E', band: '#7A4A22', pen: '#EBB347', rub: '#D9695A' };
  function mix(a, b, t) {
    var p = function (h) { return [1, 3, 5].map(function (i) { return parseInt(h.substr(i, 2), 16); }); }, x = p(a), y = p(b);
    return '#' + x.map(function (v, i) { return ('0' + Math.round(v + (y[i] - v) * t).toString(16)).slice(-2); }).join('');
  }
  function rowVars(t) { return Object.keys(PAL).map(function (k) { return '--mk-' + k + ': ' + (t ? mix(PAL[k], '#5A2410', t) : PAL[k]) + ';'; }).join(' '); }
  function grad(id, y1, y2, stops) {
    return '<linearGradient id="' + id + '" gradientUnits="userSpaceOnUse" x1="0" y1="' + y1 + '" x2="0" y2="' + y2 + '">' + stops.map(function (s) {
      return '<stop offset="' + s[0] + '" stop-color="' + s[1] + '" stop-opacity="' + s[2] + '"/>';
    }).join('') + '</linearGradient>';
  }
  // the page's own ember glow, warming the lower parts of every meerkat; defined once, used by all
  var DEFS = '<svg id="mk-defs" width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>' +
    grad('mk-glow', 300, 130, [[0, '#F07818', 0.4], [1, '#F07818', 0]]) + grad('mk-glowh', 119, 60, [[0, '#F59A3C', 0.22], [1, '#F59A3C', 0]]) + '</defs></svg>';

  // eyes: closed happy arcs at rest (as in the reference); a "blink" is the eyes opening for a moment
  function eyeAt(cx) { return '<g class="mk-pupil"><circle class="k-ink" cx="' + cx + '" cy="65" r="6.2"/><circle class="mk-glint" cx="' + (cx + 2.2) + '" cy="62.8" r="2.2"/></g>'; }
  function lidAt(cx) { return '<path class="mk-lid" d="M' + (cx - 8.8) + ' 67.5Q' + cx + ' 56.5 ' + (cx + 8.8) + ' 67.5"/>'; }

  function art(m, crop) {
    var p = m.prop, o = '';
    o += '<g class="mk-body"><path class="k-fur" d="' + P.torso + '"/><path class="k-fur" d="' + P.furL + '"/><path class="k-fur" d="' + P.furR + '"/><path class="k-cream" d="' + P.chest + '"/>' +
      '<path class="k-flank" d="M52 150l5 9M47 176l5 9M44 204l5 9M42 236l5 9M148 150l-5 9M153 176l-5 9M156 204l-5 9M158 236l-5 9M58 270l4 8M142 270l-4 8"/>' +
      '<path class="k-chestfur" d="M92 126l-2 8M100 124v9M108 126l2 8M88 150l-2 8M96 148l-1 8M104 148l1 8M112 150l2 8M84 178l-2 8M94 176l-1 8M106 176l1 8M116 178l2 8M90 206l-1 8M100 204v8M110 206l1 8"/>' +
      '<path d="' + P.torso + '" fill="url(#mk-glow)"/>';
    if (p === 'pencil') o += '<g class="mk-prop mk-pencil" transform="translate(132 200) rotate(16)"><rect x="-4.5" y="-44" width="9" height="62" rx="1.4" class="k-pen"/><rect x="-4.5" y="-50" width="9" height="7" rx="2.2" class="k-rub"/><rect x="-4.5" y="-44" width="9" height="3.5" fill="#B9B0A0"/><path d="M-4.5 18L0 31L4.5 18Z" fill="#F2D9A6"/><path d="M-1.6 26.6L0 31L1.6 26.6Z" class="k-ink"/></g>' +
      '<ellipse class="k-paw" cx="133" cy="206" rx="11.5" ry="10"/><path class="k-line" d="M126 200l-1-4M133 198v-5M140 200l1-4"/>';
    o += '</g>';
    o += '<g class="mk-head">' +
      '<ellipse class="k-fur" cx="36" cy="58" rx="11.5" ry="15.5"/><ellipse class="k-ear" cx="39.5" cy="60" rx="6.3" ry="10"/>' +
      '<ellipse class="k-fur" cx="164" cy="58" rx="11.5" ry="15.5"/><ellipse class="k-ear" cx="160.5" cy="60" rx="6.3" ry="10"/>' +
      '<path class="k-fur" d="' + P.head + '"/><path class="k-cream" d="' + P.face + '"/>' +
      '<path class="k-tuft" d="M70 24l-3 7M84 19l-2 7M100 17v7M116 19l2 7M130 24l3 7M58 33l-4 6M142 33l4 6M76 36l-1 5M124 36l1 5"/>' +
      '<ellipse class="mk-patch" cx="72" cy="66" rx="18" ry="11.5" transform="rotate(-9 72 66)"/><ellipse class="mk-patch" cx="128" cy="66" rx="18" ry="11.5" transform="rotate(9 128 66)"/>' +
      '<path class="k-cheekfur" d="M48 96l6 3M52 104l6 2M152 96l-6 3M148 104l-6 2M66 108l3 6M134 108l-3 6M80 112l2 5M120 112l-2 5"/>' +
      '<path d="' + P.head + '" fill="url(#mk-glowh)"/>' +
      eyeAt(72) + eyeAt(128) + lidAt(72) + lidAt(128) +
      '<path class="k-ink" d="M90 81C90 75 110 75 110 81C110 88 105 92 100 92C95 92 90 88 90 81Z"/><ellipse class="k-nosehi" cx="95" cy="79" rx="4" ry="1.8"/>' +
      '<path class="mk-smile" d="M100 92V96M80 94Q100 108 120 94"/>' +
      '<g class="mk-wh"><path d="M44 90L22 85M44 96L20 98M46 102L26 110M156 90L178 85M156 96L180 98M154 102L174 110"/></g>';
    if (p === 'hat') o += '<g class="mk-prop mk-hat"><ellipse class="k-brim" cx="100" cy="26" rx="70" ry="11"/><path class="k-hat" d="M52 25C50 -10 148 -10 148 25Z"/><path class="k-band" d="M52 16H148L148 25Q100 32 52 25Z"/></g>';
    o += '</g>';
    if (p === 'chin') o += '<g class="mk-prop mk-hand"><path class="k-fur k-edge" d="M140 214C156 186 146 146 126 124L114 134C126 150 130 186 128 214Z"/><ellipse class="k-paw" cx="120" cy="118" rx="12.5" ry="10.5"/><path class="k-line" d="M112 112l-2-5M119 110l-1-6M127 113l3-4"/></g>';
    if (p === 'cheek') o += '<g class="mk-prop mk-hand"><path class="k-fur k-edge" d="M60 214C42 190 36 136 46 106L58 112C54 142 64 186 72 214Z"/><ellipse class="k-paw" cx="50" cy="98" rx="11.5" ry="10.5"/><path class="k-line" d="M43 91l-3-4M50 89l-1-6M57 92l3-3"/></g>';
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
    '.mk[data-row="1"] { z-index: 3; } .mk[data-row="2"] { z-index: 2; ' + rowVars(0.12) + ' } .mk[data-row="3"] { z-index: 1; ' + rowVars(0.26) + ' }',
    '.mk svg { display: block; width: 100%; height: auto; overflow: visible; }',
    '.k-fur { fill: var(--mk-fur); } .k-cream { fill: var(--mk-cream); } .mk-patch { fill: var(--mk-patch); } .k-ear { fill: var(--mk-ear); } .k-ink { fill: var(--mk-ink); } .mk-glint { fill: #FFF3E0; } .k-nosehi { fill: #8A6A5E; opacity: .55; }',
    '.k-hat { fill: var(--mk-hat); } .k-brim { fill: var(--mk-brim); } .k-band { fill: var(--mk-band); } .k-pen { fill: var(--mk-pen); } .k-rub { fill: var(--mk-rub); } .k-paw { fill: var(--mk-fur); stroke: var(--mk-line); stroke-width: 1.6; } .k-edge { stroke: var(--mk-line); stroke-width: 1.4; }',
    '.k-tuft, .k-flank, .k-chestfur, .k-cheekfur, .k-line, .mk-smile, .mk-lid, .mk-wh path { fill: none; stroke-linecap: round; } .k-tuft { stroke: var(--mk-furL); stroke-opacity: .75; stroke-width: 1.8; } .k-flank { stroke: var(--mk-furD); stroke-opacity: .7; stroke-width: 2.2; } .k-chestfur { stroke: var(--mk-creamD); stroke-width: 1.6; } .k-cheekfur { stroke: var(--mk-creamD); stroke-width: 1.8; } .k-line { stroke: var(--mk-line); stroke-width: 2; } .mk-smile { stroke: var(--mk-ink); stroke-width: 2.6; } .mk-lid { stroke: var(--mk-ink); stroke-width: 3.2; } .mk-wh path { stroke: #F6E7D4; stroke-opacity: .55; stroke-width: .8; }',
    '.mk-in { animation: mk-rise .95s cubic-bezier(.34, 1.56, .64, 1) calc(var(--d0, 1.3s) + var(--i, 0) * 90ms) backwards; }',
    '.mk-body { transform-box: view-box; transform-origin: 100px 300px; animation: mk-breathe var(--bd, 4.6s) ease-in-out var(--bw, 0s) infinite; }',
    '.mk-head { transform-box: view-box; transform-origin: 100px 112px; transform: translate(0, calc(var(--hy, 0) * 1px)) rotate(calc(var(--hr, 0) * 1deg)); transition: transform .55s cubic-bezier(.3, .7, .3, 1); }',
    '.mk-pupil { opacity: 0; transform: translate(calc(var(--gx, 0) * 3px), calc(var(--gy, 0) * 2px)); transition: transform .42s cubic-bezier(.3, .7, .3, 1), opacity .2s; }',
    '.mk-lid { opacity: 1; transition: opacity .2s; }',
    '.mk[data-blink] .mk-lid, .mk[data-follow] .mk-lid { opacity: 0; } .mk[data-blink] .mk-pupil, .mk[data-follow] .mk-pupil { opacity: 1; }',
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
