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
    { id: 'lead',     lead: true, prop: 'chin',   w: 23,   cx: 50, b: -53, row: 1, gaze: 'camera',  sm: 1 },
    { id: 'explorer', prop: 'hat',    w: 14,   cx: 50, b: 5.3,  row: 3, gaze: 'upRight', sm: 1 },
    { id: 'plain-a',  prop: '',       w: 13.5, cx: 35, b: 1.9,  row: 3, gaze: 'left',    sm: 0 },
    { id: 'chin',     prop: 'chin',   w: 14, cx: 66, b: -0.8,  row: 2, gaze: 'up',      sm: 1 },
    { id: 'cheek',    prop: 'cheek',  w: 15, cx: 17, b: -18,  row: 2, gaze: 'right',   sm: 1 },
    { id: 'plain-b',  prop: '',       w: 14,   cx: 85, b: -22.8,  row: 2, gaze: 'upLeft',  sm: 0 },
    { id: 'pencil',   prop: 'pencil', w: 17,   cx: 29, b: -41.8, row: 1, gaze: 'camera',  sm: 1 }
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

  // ---- the drawing: a natural meerkat, painted with gradients (no filters); local box 200 x 300, shown through viewBox 30..170 ----
  // head pivot at the neck (100,138). Body shapes run far below the box so they sink into the horizon fade instead of ending.
  var P = {
    torso: 'M86 136C82 158 68 174 64 200L56 1300H144L136 200C132 174 118 158 114 136Z',
    belly: 'M85 148C82 190 80 240 80 1300H120C120 240 118 190 115 148C108 156 92 156 85 148Z',
    head: 'M100 14C128 14 143 34 143 62C143 84 128 104 112 118C108 122 104 126 100 128C96 126 92 122 88 118C72 104 57 84 57 62C57 34 72 14 100 14Z',
    face: 'M100 31C121 31 136 48 136 70C136 94 122 112 108 121L100 128L92 121C78 112 64 94 64 70C64 48 79 31 100 31Z',
    patchL: 'M70 70C70 56 84 52 94 60C99 66 96 78 88 82C78 86 70 80 70 70Z',
    patchR: 'M130 70C130 56 116 52 106 60C101 66 104 78 112 82C122 86 130 80 130 70Z'
  };
  // fur and face tones per depth row (front, middle, back): sand lit warm at the top, deepening to brown; the back rows sink into the page's dark
  var FUR = [['#CBA06A', '#A27848', '#5F412B'], ['#A47D52', '#7C5A38', '#43301F'], ['#6E5238', '#4E3926', '#2E2118']];
  var FACE = [['#EBDDC2', '#D6C19D'], ['#CDBA9C', '#AE9A7C'], ['#9C8B72', '#7F705C']];
  function grad(id, y1, y2, stops) {
    return '<linearGradient id="' + id + '" gradientUnits="userSpaceOnUse" x1="0" y1="' + y1 + '" x2="0" y2="' + y2 + '">' + stops.map(function (s) {
      return '<stop offset="' + s[0] + '" stop-color="' + s[1] + '"' + (s[2] != null ? ' stop-opacity="' + s[2] + '"' : '') + '/>';
    }).join('') + '</linearGradient>';
  }
  // ---- fur: real strands, generated once (fixed seed, so every load is the same) and shared by all meerkats through <use> ----
  // each strand is a short curved stroke; four tones per group: fh sunlit, fs shadow, fc / fd light and dark cream (face, belly), fr amber catching the horizon's glow
  function furDefs() {
    var r = rng(20260), HEAD = {}, TORSO = {}, EDGE_H = {}, EDGE_T = {}, i;
    function f1(n) { return Math.round(n * 10) / 10; }
    function add(g, cls, x, y, a, len, curl) { // a quadratic stroke from (x,y) in direction a
      var dx = len * Math.cos(a), dy = len * Math.sin(a), mx = dx / 2 - curl * Math.sin(a), my = dy / 2 + curl * Math.cos(a);
      g[cls] = (g[cls] || '') + 'M' + f1(x) + ' ' + f1(y) + 'q' + f1(mx) + ' ' + f1(my) + ' ' + f1(dx) + ' ' + f1(dy);
    }
    function pick(cream, y) { var u = r(); return cream ? (u < 0.5 ? 'fc' : 'fd') : (u < 0.4 ? 'fh' : (u < 0.88 ? 'fs' : (y > 80 ? 'fr' : 'fh'))); }
    // inside the head: hair flows out from the nose
    for (i = 0; i < 1150; i++) {
      var x = 57 + r() * 86, y = 14 + r() * 114, dxn = x - 100, dyn = y - 100;
      if (Math.pow(dxn / 43, 2) + Math.pow((y - 70) / 58, 2) > 1) continue;
      if ((Math.pow((x - 84) / 14, 2) + Math.pow((y - 69) / 13, 2) < 1 || Math.pow((x - 116) / 14, 2) + Math.pow((y - 69) / 13, 2) < 1) && r() < 0.85) continue; // keep the dark eye patches clean
      var e = Math.sqrt(Math.pow((x - 100) / 33, 2) + Math.pow((y - 80) / 47, 2)), face = r() < Math.max(0, Math.min(1, (1.15 - e) / 0.3)); // the cream thins out into the crown instead of stopping at a line
      add(HEAD, pick(face, y), x, y, Math.atan2(dyn, dxn) + (r() - 0.5) * 0.5, (face ? 2.6 : 3.4) + r() * 2.4, (r() - 0.5) * 2.6);
    }
    // inside the body: hair falls down and a little outward
    for (i = 0; i < 850; i++) {
      var tx = 62 + r() * 76, ty = 138 + r() * 195, belly = Math.abs(tx - 100) < 17 && ty > 150;
      if (tx < 62 + (ty < 200 ? (200 - ty) * 0.3 : 0) || tx > 138 - (ty < 200 ? (200 - ty) * 0.3 : 0)) continue;
      add(TORSO, pick(belly, ty), tx, ty, Math.PI / 2 + (tx > 100 ? 0.2 : -0.2) + (r() - 0.5) * 0.5, 4.5 + r() * 4, (r() - 0.5) * 3);
    }
    // the fuzzy outline: strands leave the edge outward and a little downward; the lower, outer ones catch the horizon's amber light
    function bez(p0, p1, p2, p3, t) { var u = 1 - t; return [u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]; }
    var head = [[[100, 14], [128, 14], [143, 34], [143, 62]], [[143, 62], [143, 84], [128, 104], [112, 118]], [[112, 118], [108, 122], [104, 126], [100, 128]], [[100, 128], [96, 126], [92, 122], [88, 118]], [[88, 118], [72, 104], [57, 84], [57, 62]], [[57, 62], [57, 34], [72, 14], [100, 14]]];
    head.forEach(function (sg, si) {
      for (var t = 0; t < 1; t += 0.03) {
        var p = bez(sg[0], sg[1], sg[2], sg[3], t), q = bez(sg[0], sg[1], sg[2], sg[3], Math.min(1, t + 0.02));
        var tx2 = q[0] - p[0], ty2 = q[1] - p[1], tl = Math.hypot(tx2, ty2) || 1, nx = ty2 / tl, ny = -tx2 / tl; // outward normal (the path runs clockwise)
        var ruff = si === 1 || si === 4 ? 1.5 : 1; // the cheeks are fluffier
        for (var k = 0; k < 2; k++) {
          var a = Math.atan2(ny + 0.25, nx) + (r() - 0.5) * 0.5, u = r();
          add(EDGE_H, u < 0.45 ? 'fh' : (u < 0.7 || p[1] < 70 ? 'fs' : 'fr'), p[0] - nx * 1.6, p[1] - ny * 1.6, a, (3 + r() * 2.6) * ruff, (r() - 0.5) * 3.2);
        }
      }
    });
    for (var side = -1; side <= 1; side += 2) { // the body's two edges, from the neck down
      for (var yy = 138; yy < 330; yy += 1.8) {
        var ex = yy < 200 ? 86 - 22 * Math.pow((yy - 136) / 64, 0.8) : 64 - (yy - 200) * 0.08;
        ex = side < 0 ? ex : 200 - ex;
        for (var k2 = 0; k2 < 2; k2++) {
          var u2 = r();
          add(EDGE_T, u2 < 0.4 ? 'fh' : (u2 < 0.65 ? 'fs' : (yy > 170 ? 'fr' : 'fh')), ex - side * 1.6, yy + r() * 2, Math.atan2(0.7, side) + (r() - 0.5) * 0.5, 3.2 + r() * 3, (r() - 0.5) * 3.2);
        }
      }
    }
    function grp(id, g) { return '<g id="' + id + '">' + ['fs', 'fh', 'fd', 'fc', 'fr'].map(function (c) { return g[c] ? '<path class="' + c + '" d="' + g[c] + '"/>' : ''; }).join('') + '</g>'; }
    return grp('mk-fur-head', HEAD) + grp('mk-fur-torso', TORSO) + grp('mk-fringe-head', EDGE_H) + grp('mk-fringe-torso', EDGE_T) +
      '<clipPath id="mk-clip-head"><path d="' + P.head + '"/></clipPath><clipPath id="mk-clip-torso"><path d="' + P.torso + '"/></clipPath>';
  }

  // one hidden block of paint for the whole page: every meerkat (hero and peekers) points at it with url(#mk-...)
  var DEFS = '<svg id="mk-defs" width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>' +
    FUR.map(function (f, i) { return grad('mk-fur' + (i + 1), 14, 300, [[0, f[0]], [0.45, f[1]], [1, f[2]]]); }).join('') +
    FACE.map(function (f, i) { return grad('mk-face' + (i + 1), 36, 126, [[0, f[0]], [1, f[1]]]); }).join('') +
    '<linearGradient id="mk-side" gradientUnits="userSpaceOnUse" x1="56" y1="0" x2="144" y2="0"><stop offset="0" stop-color="#000" stop-opacity=".4"/><stop offset=".3" stop-color="#000" stop-opacity="0"/><stop offset=".7" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".4"/></linearGradient>' +
    grad('mk-glow', 300, 130, [[0, '#F07818', 0.5], [1, '#F07818', 0]]) +
    grad('mk-glowh', 128, 60, [[0, '#F59A3C', 0.3], [1, '#F59A3C', 0]]) +
    grad('mk-rimg', 130, 300, [[0, '#F59A3C', 0], [1, '#F59A3C', 0.8]]) +
    grad('mk-rimh', 62, 127, [[0, '#F59A3C', 0], [1, '#F59A3C', 0.6]]) +
    furDefs() +
    '</defs></svg>';

  function eyeAt(cx) { // a dark glossy eye in its patch; the lid is a patch-coloured shape that closes from the top
    var cy = 69;
    return '<g class="mk-pupil"><circle class="mk-iris" cx="' + cx + '" cy="' + cy + '" r="6.4"/><circle class="mk-ink" cx="' + cx + '" cy="' + cy + '" r="3.9"/>' +
      '<circle class="mk-glint" cx="' + (cx + 2.2) + '" cy="' + (cy - 2.4) + '" r="1.7"/><path class="mk-wet" d="M' + (cx - 4.6) + ' ' + (cy + 3.6) + 'Q' + cx + ' ' + (cy + 7.4) + ' ' + (cx + 4.6) + ' ' + (cy + 3.6) + '"/></g>';
  }
  function lidAt(cx) { return '<path class="mk-lid" d="M' + (cx - 8.8) + ' 69a8.8 8.4 0 1 0 17.6 0a8.8 8.4 0 1 0 -17.6 0Z"/>'; }
  function shade(d) { // cylinder shading on the sides
    return '<path d="' + d + '" fill="url(#mk-side)"/>';
  }

  function art(m, crop) {
    var p = m.prop, r = crop ? 1 : m.row, fur = 'url(#mk-fur' + r + ')', face = 'url(#mk-face' + r + ')', o = '';
    o += '<g class="mk-body"><use href="#mk-fringe-torso"/><path d="' + P.torso + '" fill="' + fur + '"/><path d="' + P.belly + '" fill="' + face + '"/>' +
      '<g clip-path="url(#mk-clip-torso)"><use href="#mk-fur-torso"/></g><path class="mk-band" d="M66 214Q76 222 86 218M66 244Q76 252 86 248M134 214Q124 222 114 218M134 244Q124 252 114 248"/>' +
      '<path class="mk-chest" d="M92 158l-2 7M100 160v8M108 158l2 7M86 176l-1 7M114 176l1 7"/>' +
      shade(P.torso) + '<path d="' + P.torso + '" fill="url(#mk-glow)"/>' +
      '<g class="mk-rim"><path d="M86 136C82 158 68 174 64 200L58 300M114 136C118 158 132 174 136 200L142 300" stroke="url(#mk-rimg)"/><path d="M57 62C57 84 72 104 88 118C92 122 96 126 100 128C104 126 108 122 112 118C128 104 143 84 143 62" stroke="url(#mk-rimh)"/></g>';
    if (p === 'pencil') o += '<g class="mk-prop mk-pencil" transform="translate(126 208) rotate(16)"><rect x="-4.5" y="-44" width="9" height="62" rx="1.4" fill="#C99A3E"/><rect x="-4.5" y="-44" width="3.2" height="62" rx="1.2" fill="#E7BC5A"/><rect x="-4.5" y="-44" width="9" height="4" fill="#9C9A94"/><rect x="-4.5" y="-50" width="9" height="7" rx="2.2" fill="#B8645C"/><path d="M-4.5 18L0 31L4.5 18Z" fill="#E6CBA0"/><path d="M-1.6 26.6L0 31L1.6 26.6Z" fill="#1B1412"/></g>' +
      '<ellipse cx="127" cy="212" rx="10.5" ry="9" fill="' + fur + '"/><path class="mk-claw" d="M120 205l-2-6M127 203v-7M134 205l2-6"/>';
    o += '</g>';
    o += '<g class="mk-head"><use href="#mk-fringe-head"/><ellipse class="mk-ear" cx="54" cy="68" rx="9" ry="13"/><ellipse class="mk-ear2" cx="56.5" cy="68" rx="4.6" ry="8"/>' +
      '<ellipse class="mk-ear" cx="146" cy="68" rx="9" ry="13"/><ellipse class="mk-ear2" cx="143.5" cy="68" rx="4.6" ry="8"/>' +
      '<path d="' + P.head + '" fill="' + fur + '"/><path d="' + P.face + '" fill="' + face + '"/>' +
      '<path class="mk-patch" d="' + P.patchL + '"/><path class="mk-patch" d="' + P.patchR + '"/><g clip-path="url(#mk-clip-head)"><use href="#mk-fur-head"/></g>' +
            shade(P.head) + '<path d="' + P.head + '" fill="url(#mk-glowh)"/>' +
      eyeAt(85) + eyeAt(115) + lidAt(85) + lidAt(115) +
      '<path class="mk-ink" d="M93 111C95 105 105 105 107 111C106 118 103 122 100 123C97 122 94 118 93 111Z"/>' +
      '<path class="mk-mouth" d="M100 123V128M93 131Q100 136 107 131"/>' +
      '<g class="mk-wh"><path d="M88 114L64 108M88 118L62 120M89 122L66 131M112 114L136 108M112 118L138 120M111 122L134 131"/></g>';
    if (p === 'hat') o += '<g class="mk-prop mk-hat"><ellipse cx="100" cy="27" rx="58" ry="10" fill="#8F7650"/><path d="M62 26C60 -6 140 -6 138 26Z" fill="#B59B66"/><path d="M62 17H138L138 26Q100 32 62 26Z" fill="#5A432B"/><path d="M62 26C60 -6 140 -6 138 26Z" fill="url(#mk-side)"/></g>';
    o += '</g>';
    if (p === 'chin') o += '<g class="mk-prop mk-hand"><path d="M134 214C146 186 138 154 122 136L113 145C122 160 124 184 123 214Z" fill="' + fur + '"/><path d="M134 214C146 186 138 154 122 136L113 145C122 160 124 184 123 214Z" fill="url(#mk-side)"/><ellipse cx="116" cy="130" rx="11" ry="9.5" fill="' + fur + '"/><path class="mk-claw" d="M108 122l-3-5M115 119l-1-6M122 122l3-5"/></g>';
    if (p === 'cheek') o += '<g class="mk-prop mk-hand"><path d="M66 214C54 186 58 138 70 108L79 114C72 140 76 184 77 214Z" fill="' + fur + '"/><path d="M66 214C54 186 58 138 70 108L79 114C72 140 76 184 77 214Z" fill="url(#mk-side)"/><ellipse cx="73" cy="101" rx="11" ry="9.5" fill="' + fur + '"/><path class="mk-claw" d="M65 93l-3-5M72 90l-1-6M79 93l3-5"/></g>';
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
    '.mk { position: absolute; transform: translateX(-50%); pointer-events: none; --mk-patch: #241811; --mk-ear: #2A1B14; --mk-ear2: #55392B; --mk-nose: #15100E; --mk-iris: #6A4528; --mk-hl: #E3BE86; --mk-sh: #6B4A2D; --mk-cl: #FFF4DC; --mk-cd: #B79D74; --mk-ro: .75; }',
    '.mk[data-row="1"] { z-index: 3; } .mk[data-row="2"] { z-index: 2; --mk-patch: #1E140E; --mk-ear2: #43301F; --mk-iris: #53381F; --mk-hl: #BE9763; --mk-sh: #4A3320; --mk-cl: #E4D4B6; --mk-cd: #8D7A5C; --mk-ro: .6; } .mk[data-row="3"] { z-index: 1; --mk-patch: #17100B; --mk-ear: #1E130E; --mk-ear2: #33241A; --mk-iris: #3E2A19; --mk-hl: #86694A; --mk-sh: #2C1E14; --mk-cl: #B3A084; --mk-cd: #6B5C47; --mk-ro: .45; }',
    '.mk svg { display: block; width: 100%; height: auto; overflow: visible; }',
    '.mk-patch, .mk-lid { fill: var(--mk-patch); } .mk-ear { fill: var(--mk-ear); } .mk-ear2 { fill: var(--mk-ear2); } .mk-iris { fill: var(--mk-iris); } .mk-ink { fill: #0A0706; } .mk-glint { fill: #FFF3DE; opacity: .9; }',
    '.fh, .fs, .fc, .fd, .fr { fill: none; stroke-linecap: round; stroke-width: .5; } .fh { stroke: var(--mk-hl); stroke-opacity: .6; } .fs { stroke: var(--mk-sh); stroke-opacity: .5; } .fc { stroke: var(--mk-cl); stroke-opacity: .55; } .fd { stroke: var(--mk-cd); stroke-opacity: .45; } .fr { stroke: #F59A3C; stroke-opacity: var(--mk-ro, .7); stroke-width: .7; }',
    '.mk-wet, .mk-claw, .mk-mouth { fill: none; stroke-linecap: round; } .mk-wet { stroke: #FFE2B8; stroke-opacity: .3; stroke-width: 1.1; } .mk-claw { stroke: #1E140E; stroke-width: 1.8; } .mk-mouth { stroke: #3A2A20; stroke-opacity: .7; stroke-width: 1.5; }',
    '.mk-band, .mk-chest, .mk-wh path, .mk-rim path { fill: none; stroke-linecap: round; } .mk-band { stroke: #2A1B12; stroke-opacity: .4; stroke-width: 3; } .mk-chest { stroke: #8F7956; stroke-opacity: .5; stroke-width: 1.3; } .mk-wh path { stroke: #F1E4CA; stroke-opacity: .5; stroke-width: .7; } .mk-rim path { stroke-width: 2.2; }',
    '.mk-in { animation: mk-rise .95s cubic-bezier(.34, 1.56, .64, 1) calc(var(--d0, 1.3s) + var(--i, 0) * 90ms) backwards; }',
    '.mk-body { transform-box: view-box; transform-origin: 100px 300px; animation: mk-breathe var(--bd, 4.6s) ease-in-out var(--bw, 0s) infinite; }',
    '.mk-head { transform-box: view-box; transform-origin: 100px 138px; transform: translate(0, calc(var(--hy, 0) * 1px)) rotate(calc(var(--hr, 0) * 1deg)); transition: transform .55s cubic-bezier(.3, .7, .3, 1); }',
    '.mk-pupil { transform: translate(calc(var(--gx, 0) * 3.4px), calc(var(--gy, 0) * 2.6px)); transition: transform .42s cubic-bezier(.3, .7, .3, 1); }',
    '.mk-lid { transform-box: fill-box; transform-origin: 50% 0; transform: scaleY(0); transition: transform .07s ease-out; }',
    '.mk[data-blink] .mk-lid { transform: scaleY(1); }',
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
