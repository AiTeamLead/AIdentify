// Chief's face (UI-15): the mascot as inline SVG, its poses, and the rule "what Chief is doing -> which pose". Served at
// /chief-mascot.js and loaded by clinic.html (owner app) and index.html (the Chief chat), so both draw the same Chief.
// ChiefMascot.html(state, { size, variant, still, label, chief }) returns markup; .set(el, state) flips the pose; .stateForSteps(steps)
// is the ONE place a server step kind becomes a pose; .broadcast(state) tells the owner app (the parent frame) what Chief is doing.
// Browser-safe: no node: imports, ever. Artwork traced from the supplied PNG by measurement (ears, mask, eyes, nose, whiskers).
(function (root) {
  'use strict';
  var STATES = ['idle', 'greeting', 'thinking', 'reading', 'searching', 'working', 'waiting', 'success', 'error'];
  var STATE_TEXT = { idle: 'ready', greeting: 'saying hello', thinking: 'thinking', reading: 'reading your data', searching: 'searching', working: 'working on it', waiting: 'waiting for you', success: 'done', error: 'ran into a problem' };
  var ONESHOT = { greeting: 1, success: 1, error: 1 };
  var OPEN_EYES = ['thinking', 'reading', 'searching', 'working', 'waiting', 'error']; // ink-dot eyes; the others keep the smiling arcs
  var BADGE = ['thinking', 'reading', 'searching', 'working', 'waiting', 'success', 'error'];

  // The step kinds the server puts on a run (lib/**: steps.push({ k })) -> the pose that shows it. test/chief-mascot.test.mjs
  // scans lib/ and fails if a kind is emitted that is not listed here.
  var KIND_STATE = {
    kb: 'reading', mem: 'reading', file: 'reading', activity: 'reading',
    web: 'searching', search: 'searching', browser: 'searching',
    app: 'working', inbox: 'working', desk: 'working', crm: 'working', outreach: 'working', ops: 'working', cmd: 'working',
    agent: 'working', lead: 'working', image: 'working', routine: 'working', record: 'working', ran: 'working',
    approval: 'waiting', signin: 'waiting'
  };

  // Colours are literal on purpose: the owner app and the Chief chat use different variable names, and the contrast test needs numbers.
  // The face sits on a dark tile in both themes (the supplied art is cream on dark; cream on the cream light theme would vanish).
  var TOKENS = {
    dark: { fur: '#DD6942', face: '#F9F8F3', ink: '#18171C', tile: '#272019', ok: '#15803D', err: '#B42318' },
    light: { fur: '#DD6942', face: '#F9F8F3', ink: '#18171C', tile: '#2E2C2A', ok: '#15803D', err: '#B42318' }
  };

  // ---- artwork (coordinates: 280 wide, centre line x=140; measured from the supplied PNG) ----
  var D = {
    dome: 'M140 4.5C129.3 4.5 116.5 6.4 108 8C99.5 9.6 94.2 12 89 14C83.8 16 80.5 18 77 20C73.5 22 70.7 24 68 26C65.3 28 63.2 30 61 32C58.8 34 56.8 36 55 38C53.2 40 51.8 41.7 50 44C48.2 46.3 45.7 50 44 52C42.3 54 40.7 50 40 56C39.3 62 40 82.7 40 88L240 88C240 82.7 240.7 62 240 56C239.3 50 237.7 54 236 52C234.3 50 231.8 46.3 230 44C228.2 41.7 226.8 40 225 38C223.2 36 221.2 34 219 32C216.8 30 214.7 28 212 26C209.3 24 206.5 22 203 20C199.5 18 196.2 16 191 14C185.8 12 180.5 9.6 172 8C163.5 6.4 150.7 4.5 140 4.5Z',
    face: 'M140 63.5C136.5 61.6 125 55.1 119 52C113 48.9 108.7 46.5 104 45C99.3 43.5 95.3 43 91 43C86.7 43 82 43.8 78 45C74 46.2 71.2 46.8 67 50C62.8 53.2 57.3 57.5 53 64C48.7 70.5 44.7 80.7 41 89C37.3 97.3 33 107.3 31 114C29 120.7 28.2 122.3 29 129C29.8 135.7 32.3 147 36 154C39.7 161 44.2 165.5 51 171C57.8 176.5 70.2 181.7 77 187C83.8 192.3 89 197.7 92 203C95 208.3 94.5 207.8 95 219C95.5 230.2 95 261.5 95 270L185 270C185 261.5 184.5 230.2 185 219C185.5 207.8 185 208.3 188 203C191 197.7 196.2 192.3 203 187C209.8 181.7 222.2 176.5 229 171C235.8 165.5 240.3 161 244 154C247.7 147 250.2 135.7 251 129C251.8 122.3 251 120.7 249 114C247 107.3 242.7 97.3 239 89C235.3 80.7 231.3 70.5 227 64C222.7 57.5 217.2 53.2 213 50C208.8 46.8 206 46.2 202 45C198 43.8 193.3 43 189 43C184.7 43 180.7 43.5 176 45C171.3 46.5 167 48.9 161 52C155 55.1 143.5 61.6 140 63.5Z',
    body: 'M65 164C65 173.7 66.7 205.3 65 222C63.3 238.7 59.2 250.3 55 264C50.8 277.7 44.3 290 40 304C35.7 318 30.8 340.7 29 348L251 348C249.2 340.7 244.3 318 240 304C235.7 290 229.2 277.7 225 264C220.8 250.3 216.7 238.7 215 222C213.3 205.3 215 173.7 215 164Z',
    nose: 'M140 119.3C135.5 119.3 129.8 120.5 126.5 122C123.2 123.5 121.3 126.5 120.3 128.5C119.3 130.5 119.8 132.1 120.5 134C121.2 135.9 122.6 138.1 124.5 140C126.4 142 129.4 144.4 132 145.7C134.6 147 137.3 148 140 148C142.7 148 145.4 147 148 145.7C150.6 144.4 153.6 142 155.5 140C157.4 138.1 158.8 135.9 159.5 134C160.2 132.1 160.7 130.5 159.7 128.5C158.7 126.5 156.8 123.5 153.5 122C150.2 120.5 144.5 119.3 140 119.3Z',
    whiskers: ['M65 124.5Q86 125 100 130.5', 'M63 142Q78 138.5 99 137.5', 'M74 156Q84 147.5 100 144.5', 'M215 124.5Q194 125 180 130.5', 'M217 142Q202 138.5 181 137.5', 'M206 156Q196 147.5 180 144.5']
  };
  var STAR = 'M0-9L2.4-2.4 9 0 2.4 2.4 0 9-2.4 2.4-9 0-2.4-2.4Z';
  // sm = 24px and under: no whiskers, thicker eyes, bigger dots, so it still reads at the size of a menu icon
  function art(sm) {
    var dot = sm ? 10.5 : 8.5;
    return '<g class="cm-body"><path class="cm-fur" d="' + D.body + '"/><path class="cm-cream" d="M95 190h90v170H95z"/></g>' +
      '<g class="cm-head"><path class="cm-fur" d="' + D.dome + '"/>' +
      '<g class="cm-ears"><circle class="cm-fur cm-ear-l" cx="42" cy="87" r="34.8"/><circle class="cm-fur cm-ear-r" cx="238.2" cy="87" r="34.8"/></g>' +
      '<path class="cm-cream" d="' + D.face + '"/>' +
      '<g class="cm-eh"' + (sm ? ' style="stroke-width:11"' : '') + '><path d="M74 96.5A14.5 13.5 0 0 1 103 96.5"/><path d="M177 96.5A14.5 13.5 0 0 1 206 96.5"/></g>' +
      '<g class="cm-eo"><g class="cm-eb"><circle cx="88.5" cy="92" r="' + dot + '"/><circle cx="191.5" cy="92" r="' + dot + '"/></g></g>' +
      '<path class="cm-nose" d="' + D.nose + '"/>' +
      (sm ? '' : '<g class="cm-wh">' + D.whiskers.map(function (w) { return '<path d="' + w + '"/>'; }).join('') + '</g>') +
      '</g>' +
      '<g class="cm-spk"><g class="cm-t0" transform="translate(34 30)"><path class="cm-sp cm-sp1" d="' + STAR + '"/></g><g class="cm-t0" transform="translate(250 26) scale(.8)"><path class="cm-sp cm-sp2" d="' + STAR + '"/></g></g>';
  }
  var ART = art(false), ART_SM = art(true);
  // the little badge on the corner: what Chief is doing, in a shape (so colour and motion are never the only signal)
  var BADGE_SVG = '<svg class="cm-badge" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle class="cm-bd" cx="12" cy="12" r="10.6"/>' +
    '<g class="cm-t0" transform="translate(12 12) scale(.62) translate(-12 -12)">' +
    '<g class="cm-g cm-g-thinking cm-gf"><circle class="cm-d cm-d1" cx="5.5" cy="12" r="2"/><circle class="cm-d cm-d2" cx="12" cy="12" r="2"/><circle class="cm-d cm-d3" cx="18.5" cy="12" r="2"/></g>' +
    '<g class="cm-g cm-g-reading cm-gs"><path d="M3.5 6.5c3-1.4 6-1 8.5 1v12c-2.5-2-5.5-2.4-8.5-1zM20.5 6.5c-3-1.4-6-1-8.5 1v12c2.5-2 5.5-2.4 8.5-1z"/></g>' +
    '<g class="cm-g cm-g-searching cm-gs"><circle cx="10" cy="10" r="6"/><path d="M14.6 14.6L20 20"/></g>' +
    '<g class="cm-g cm-g-working cm-gf"><path d="M12 2.5l2.4 7.1 7.1 2.4-7.1 2.4L12 21.5l-2.4-7.1L2.5 12l7.1-2.4z"/></g>' +
    '<g class="cm-g cm-g-waiting"><path class="cm-gs" d="M8.5 9a3.6 3.6 0 1 1 5.6 3c-1.3.9-2.1 1.5-2.1 3"/><circle class="cm-gf" cx="12" cy="19.2" r="1.7"/></g>' +
    '<g class="cm-g cm-g-success"><path class="cm-gs cm-c-ok" d="M5 12.5l4.5 4.5L19.5 7"/></g>' +
    '<g class="cm-g cm-g-error"><path class="cm-gs cm-c-err" d="M12 4.5v9.5"/><circle class="cm-gf cm-c-errf" cx="12" cy="19" r="1.9"/></g>' +
    '</g></svg>';

  // ---- CSS: tokens, poses (static, so a still / reduced-motion avatar still shows the right pose), then motion ----
  function sel(states, tail) { return states.map(function (s) { return '.cm[data-state="' + s + '"] ' + tail; }).join(','); }
  function tok(t) { return '--cm-fur:' + t.fur + ';--cm-face:' + t.face + ';--cm-ink:' + t.ink + ';--cm-tile:' + t.tile + ';--cm-ok:' + t.ok + ';--cm-err:' + t.err; }
  var EASE_POP = 'cubic-bezier(.34,1.56,.64,1)';
  var CSS = [
    ':root{' + tok(TOKENS.dark) + '}',
    ':root[data-theme="light"]{' + tok(TOKENS.light) + '}',
    '.cm{position:relative;display:inline-block;flex:none;line-height:0;vertical-align:middle}',
    '.cm-tile{display:block;box-sizing:border-box;width:100%;height:100%;padding:5% 5% 0;border-radius:calc(var(--cm-w,32px)*.28);background:var(--cm-tile);overflow:hidden}',
    '.cm-svg{display:block;width:100%;height:auto;overflow:visible}',
    '.cm *{transform-box:fill-box;transform-origin:center}',
    '.cm .cm-head{transform-box:view-box;transform-origin:140px 270px}',
    '.cm .cm-t0{transform-box:view-box;transform-origin:0 0}', // groups that only place things with a transform attribute keep the default origin
    '.cm-fur{fill:var(--cm-fur)}.cm-cream{fill:var(--cm-face)}.cm-nose,.cm-eo circle{fill:var(--cm-ink)}',
    '.cm-eh path,.cm-wh path{fill:none;stroke:var(--cm-ink);stroke-linecap:round}.cm-eh path{stroke-width:8.5}.cm-wh path{stroke-width:2.9}',
    '.cm-eh,.cm-eo{transition:opacity .16s ease}.cm-eo{opacity:0}.cm-sp{fill:var(--cm-face);opacity:0}',
    // eyes: smiling arcs at rest and on success, ink dots whenever Chief is busy, waiting or in trouble
    sel(OPEN_EYES, '.cm-eh') + '{opacity:0}', sel(OPEN_EYES, '.cm-eo') + '{opacity:1}',
    // badge
    '.cm-badge{position:absolute;right:-9%;bottom:-9%;width:46%;height:46%;opacity:0;transform:scale(.3);transition:opacity .15s ease,transform .3s ' + EASE_POP + ';pointer-events:none;overflow:visible}',
    '.cm[data-sm] .cm-badge{width:58%;height:58%;right:-14%;bottom:-14%}',
    sel(BADGE, '.cm-badge') + '{opacity:1;transform:scale(1)}',
    '.cm-bd{fill:var(--cm-face);stroke:var(--cm-tile);stroke-width:1.8}',
    '.cm-g{opacity:0}' + BADGE.map(function (s) { return '.cm[data-state="' + s + '"] .cm-g-' + s; }).join(',') + '{opacity:1}',
    '.cm-gs{fill:none;stroke:var(--cm-ink);stroke-width:2.8;stroke-linecap:round;stroke-linejoin:round}.cm-gf{fill:var(--cm-ink)}',
    '.cm-gs.cm-c-ok{stroke:var(--cm-ok)}.cm-gs.cm-c-err{stroke:var(--cm-err)}.cm-gf.cm-c-errf{fill:var(--cm-err)}',
    // static poses (the end of each animation below, so reduced motion and `still` look right)
    '.cm[data-state="thinking"] .cm-head{transform:rotate(-3deg)}.cm[data-state="thinking"] .cm-eo{transform:translate(5px,-5px)}',
    '.cm[data-state="reading"] .cm-eo{transform:translate(0,3px)}',
    '.cm[data-state="waiting"] .cm-head{transform:rotate(6deg)}.cm[data-state="waiting"] .cm-eo{transform:translate(0,-2px)}',
    sel(['waiting'], '.cm-ear-l') + ',' + sel(['waiting'], '.cm-ear-r') + '{transform:translate(0,-5px) scale(1.06)}',
    '.cm[data-state="error"] .cm-ear-l{transform:translate(-4px,7px)}.cm[data-state="error"] .cm-ear-r{transform:translate(4px,7px)}.cm[data-state="error"] .cm-eo{transform:translateY(3px) scale(.88)}',
    // motion
    '.cm[data-state="idle"] .cm-head{animation:cm-breathe 4.2s ease-in-out infinite}',
    '.cm[data-state="idle"] .cm-wh{animation:cm-twitch 7s ease-in-out infinite}',
    '.cm[data-state="greeting"] .cm-svg{animation:cm-pop .6s ' + EASE_POP + ' both}',
    '.cm[data-state="greeting"] .cm-head{animation:cm-wave 1.2s ease-in-out .35s both,cm-breathe 4.2s ease-in-out 1.6s infinite}',
    '.cm[data-state="thinking"] .cm-head{animation:cm-think 2.6s ease-in-out infinite alternate}',
    '.cm[data-state="thinking"] .cm-eo{animation:cm-look 3.2s ease-in-out infinite}',
    '.cm[data-state="thinking"] .cm-d{animation:cm-dot 1.1s ease-in-out infinite}.cm[data-state="thinking"] .cm-d2{animation-delay:.15s}.cm[data-state="thinking"] .cm-d3{animation-delay:.3s}',
    '.cm[data-state="reading"] .cm-eo{animation:cm-read 2.6s ease-in-out infinite}',
    '.cm[data-state="reading"] .cm-g-reading{animation:cm-flip 1.3s ease-in-out infinite}',
    '.cm[data-state="searching"] .cm-eo{animation:cm-scan 1.3s ease-in-out infinite}',
    '.cm[data-state="searching"] .cm-g-searching{animation:cm-swing 1.3s ease-in-out infinite}',
    '.cm[data-state="working"] .cm-head{animation:cm-bob .85s ease-in-out infinite}',
    '.cm[data-state="working"] .cm-g-working{animation:cm-spin 2.4s linear infinite}',
    '.cm[data-state="waiting"] .cm-head{animation:cm-tilt .6s ' + EASE_POP + ' both,cm-sway 3.2s ease-in-out .6s infinite}',
    sel(['waiting'], '.cm-ear-l') + ',' + sel(['waiting'], '.cm-ear-r') + '{animation:cm-perk .5s ' + EASE_POP + ' both}',
    '.cm[data-state="waiting"] .cm-badge{animation:cm-ask 1.5s ease-in-out infinite}',
    sel(['thinking', 'reading', 'searching', 'working', 'waiting'], '.cm-eb') + '{animation:cm-blink 4.6s ease-in-out infinite}',
    '.cm[data-state="success"] .cm-head{animation:cm-nod .9s ease-out both}',
    '.cm[data-state="success"] .cm-sp{animation:cm-spark 1s ease-out both}.cm[data-state="success"] .cm-sp2{animation-delay:.12s}',
    '.cm[data-state="error"] .cm-head{animation:cm-shake .5s ease-in-out both}',
    '.cm[data-state="error"] .cm-ear-l{animation:cm-droopl .5s ease-out both}.cm[data-state="error"] .cm-ear-r{animation:cm-droopr .5s ease-out both}',
    '@keyframes cm-breathe{0%,100%{transform:translateY(0) scale(1)}50%{transform:translateY(-1.5px) scale(1.012)}}',
    '@keyframes cm-twitch{0%,86%,100%{transform:rotate(0)}90%{transform:rotate(-3deg)}94%{transform:rotate(2.5deg)}}',
    '@keyframes cm-pop{0%{transform:scale(.7);opacity:0}60%{transform:scale(1.07);opacity:1}100%{transform:scale(1);opacity:1}}',
    '@keyframes cm-wave{0%,100%{transform:rotate(0)}20%{transform:rotate(-6deg)}45%{transform:rotate(5deg)}70%{transform:rotate(-3deg)}}',
    '@keyframes cm-think{0%{transform:rotate(-3.5deg)}100%{transform:rotate(3.5deg)}}',
    '@keyframes cm-look{0%,100%{transform:translate(5px,-5px)}50%{transform:translate(8px,-6px)}}',
    '@keyframes cm-dot{0%,100%{transform:translateY(0);opacity:.45}40%{transform:translateY(-3px);opacity:1}}',
    '@keyframes cm-read{0%{transform:translate(-5px,-3px)}38%{transform:translate(5px,-3px)}46%{transform:translate(-5px,3px)}84%{transform:translate(5px,3px)}92%,100%{transform:translate(-5px,-3px)}}',
    '@keyframes cm-flip{0%,100%{transform:scaleX(1)}45%{transform:scaleX(.6)}}',
    '@keyframes cm-scan{0%,100%{transform:translateX(-6px)}50%{transform:translateX(6px)}}',
    '@keyframes cm-swing{0%,100%{transform:rotate(-14deg)}50%{transform:rotate(14deg)}}',
    '@keyframes cm-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}',
    '@keyframes cm-spin{to{transform:rotate(360deg)}}',
    '@keyframes cm-tilt{from{transform:rotate(0)}to{transform:rotate(6deg)}}',
    '@keyframes cm-sway{0%,100%{transform:rotate(5deg)}50%{transform:rotate(7deg)}}',
    '@keyframes cm-perk{from{transform:translate(0,0) scale(1)}to{transform:translate(0,-5px) scale(1.06)}}',
    '@keyframes cm-ask{0%,100%{transform:scale(1)}50%{transform:scale(1.14)}}',
    '@keyframes cm-blink{0%,92%,100%{transform:scaleY(1)}95%{transform:scaleY(.08)}}',
    '@keyframes cm-nod{0%{transform:translateY(0) scaleY(1)}30%{transform:translateY(5px) scaleY(.97)}62%{transform:translateY(-2px) scaleY(1.01)}100%{transform:translateY(0) scaleY(1)}}',
    '@keyframes cm-spark{0%{opacity:0;transform:scale(.2) rotate(0)}35%{opacity:1;transform:scale(1.15) rotate(20deg)}100%{opacity:0;transform:scale(.7) rotate(60deg)}}',
    '@keyframes cm-shake{0%,100%{transform:translateX(0)}18%{transform:translateX(-3px)}36%{transform:translateX(3px)}54%{transform:translateX(-2px)}72%{transform:translateX(2px)}}',
    '@keyframes cm-droopl{from{transform:translate(0,0)}to{transform:translate(-4px,7px)}}',
    '@keyframes cm-droopr{from{transform:translate(0,0)}to{transform:translate(4px,7px)}}',
    // still avatars (chat history) never loop; reduced motion removes all motion but the pose and badge above still say what Chief is doing
    '.cm[data-still],.cm[data-still] *{animation:none!important;transition:none!important}',
    '@media (prefers-reduced-motion:reduce){.cm,.cm *{animation:none!important;transition:none!important}}',
    '.cm-paused .cm,.cm-paused .cm *{animation-play-state:paused!important}'
  ].join('\n');

  // ---- API ----
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function known(state) { return STATES.indexOf(state) < 0 ? 'idle' : state; }
  function html(state, o) {
    o = o || {}; state = known(state);
    var size = +o.size > 0 ? +o.size : 32, full = o.variant === 'full', sm = size <= 24;
    var h = full ? Math.round(size * (0.05 + 0.9 * 340 / 280) * 100) / 100 : size;
    var name = o.label === false ? null : (o.label == null ? 'Chief' : String(o.label));
    return '<span class="cm' + (o.cls ? ' ' + esc(o.cls) : '') + '" data-state="' + state + '"' + (o.still ? ' data-still' : '') + (sm ? ' data-sm' : '') + (o.chief ? ' data-chief' : '') +
      (full ? ' data-variant="full"' : '') + ' style="--cm-w:' + size + 'px;width:' + size + 'px;height:' + h + 'px"' +
      (name === null ? ' aria-hidden="true"' : ' role="img" data-name="' + esc(name) + '" aria-label="' + esc(name + ', ' + STATE_TEXT[state]) + '"') + '>' +
      '<span class="cm-tile"><svg class="cm-svg" viewBox="0 0 280 ' + (full ? 340 : 280) + '" aria-hidden="true" focusable="false">' + (sm ? ART_SM : ART) + '</svg></span>' + BADGE_SVG + '</span>';
  }
  // Flip the pose of one rendered mascot. Attribute only: the DOM node (and so a running animation) is never rebuilt.
  function set(el, state, o) {
    if (!el || !el.setAttribute) return;
    state = known(state);
    if (el._cmT) { clearTimeout(el._cmT); el._cmT = 0; }
    if (el.getAttribute('data-state') === state && ONESHOT[state]) { el.removeAttribute('data-state'); void el.offsetWidth; } // play a one-shot again
    el.setAttribute('data-state', state);
    if (el.getAttribute('role') === 'img') el.setAttribute('aria-label', (el.getAttribute('data-name') || 'Chief') + ', ' + STATE_TEXT[state]);
    if (o && o.decay > 0 && ONESHOT[state]) el._cmT = setTimeout(function () { el._cmT = 0; set(el, 'idle'); }, o.decay);
  }
  // Every live (data-chief) mascot on the page: header, hero, the answer being written, the buttons.
  function setAll(state, o) {
    if (typeof document === 'undefined') return;
    var all = document.querySelectorAll('.cm[data-chief]');
    for (var i = 0; i < all.length; i++) set(all[i], state, o);
  }
  function settle(el) { set(el, 'idle'); if (el && el.setAttribute) el.setAttribute('data-still', ''); }
  function stateForSteps(steps) {
    steps = steps || [];
    for (var i = steps.length - 1; i >= 0; i--) { var k = steps[i] && steps[i].k; if (k && Object.prototype.hasOwnProperty.call(KIND_STATE, k)) return KIND_STATE[k]; }
    return steps.length ? 'working' : 'thinking';
  }
  function stateForMessage(m) {
    if (!m) return 'idle';
    if (m.st === 'error') return 'error';
    if (m.st === 'thinking') return stateForSteps(m.live && m.live.length ? m.live : m.steps);
    if ((m.appr || []).some(function (a) { return a && a.status === 'pending'; })) return 'waiting'; // an approval is waiting for the owner
    if (m.q && !m.qDone) return 'waiting';
    if (m.cx && !m.cx.done) return 'waiting';
    return 'idle';
  }
  // Tell the owner app (the frame around the Chief chat) what Chief is doing. Same origin only; never "*".
  function broadcast(state) {
    try { if (typeof window !== 'undefined' && window.parent && window.parent !== window) window.parent.postMessage({ type: 'chief-state', state: known(state) }, window.location.origin); } catch (e) { /* a sandboxed frame has no usable origin: nothing to tell */ }
  }

  var api = { version: 1, STATES: STATES, STATE_TEXT: STATE_TEXT, KIND_STATE: KIND_STATE, TOKENS: TOKENS, CSS: CSS, html: html, set: set, setAll: setAll, settle: settle, stateForSteps: stateForSteps, stateForMessage: stateForMessage, broadcast: broadcast };
  root.ChiefMascot = api;
  if (typeof document !== 'undefined' && document.head) {
    if (!document.getElementById('cm-css')) { var st = document.createElement('style'); st.id = 'cm-css'; st.textContent = CSS; document.head.appendChild(st); }
    document.addEventListener('visibilitychange', function () { document.documentElement.classList.toggle('cm-paused', document.hidden); }); // loops pause with the tab
  }
})(typeof window !== 'undefined' ? window : globalThis);
