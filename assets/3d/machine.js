// The AIdentify machine: six coloured modules (one per tool) that stack under a deck with a screen and one big Yes key.
// Scroll picks an act (0..5); every part has a target pose for each act and springs to it.
import * as T from 'three';
const $ = i => document.getElementById(i), stage = $('stage'), pin = $('pin'), track = $('track'), acts = [...document.querySelectorAll('.act')];
const calm = matchMedia('(prefers-reduced-motion: reduce)'), clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), smooth = x => { x = clamp(x); return x * x * (3 - 2 * x); };
const F = 'Archivo,system-ui,sans-serif';
let act = 0, kick = () => {}, onAct = () => {}, send = () => {}, skip = () => {}, paint = () => {};
const scroll = () => { const r = track.getBoundingClientRect(), n = clamp(Math.floor(-r.top / (r.height - innerHeight) * acts.length), 0, acts.length - 1);
  document.querySelector('header').dataset.tone = r.bottom < 70 ? 'page' : acts[n].dataset.tone;
  if (n !== act) { acts[act].classList.remove('on'); acts[act = n].classList.add('on'); pin.style.background = acts[n].dataset.bg; onAct(); } kick(); };

// ---------- the approval demo (works without WebGL too) ----------
const DRAFTS = [['Meera', 'Hi Meera, your check-up is due. Want a slot this week?'], ['Arjun', 'Hi Arjun, you asked about monthly plans. Shall we talk tomorrow?'], ['Farah', 'Hi Farah, your invoice is due on Friday. The UPI QR is attached.']];
let di = 0, approved = 0, busy = false;
const load = () => { $('who').textContent = 'Follow-up to ' + DRAFTS[di][0]; $('draft').value = DRAFTS[di][1]; paint(); };
const decide = ok => { if (busy) return; busy = true; setTimeout(() => busy = false, 750); const who = DRAFTS[di][0]; ok ? send() : skip(); if (ok) approved++;
  $('said').textContent = ok ? `Approved. In the app, this goes to ${who} now.` : `Skipped. ${who} gets nothing.`; setTimeout(() => { di = (di + 1) % DRAFTS.length; load(); }, calm.matches ? 0 : 650); };
$('yes').onclick = () => decide(true); $('no').onclick = () => decide(false); $('draft').addEventListener('input', () => paint());

// ---------- geometry ----------
// A slab with rounded corners (R) and a soft edge (b), with exact normals so highlights roll smoothly. Centred, height along y.
const slabs = {}; const slab = (w, h, d, R = .2, b = .05, n = 10) => slabs[[w, h, d, R, b, n]] ??= (() => { const P = [], N = [], U = [], I = [], C = []; R = Math.min(R, w / 2, d / 2); b = Math.min(b, h / 2, R);
  for (const [sx, sz, a0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let i = 0; i <= n; i++) { const a = (a0 + i / n) * Math.PI / 2; C.push([sx * (w / 2 - R), sz * (d / 2 - R), Math.cos(a), Math.sin(a)]); }
  const rows = []; for (let i = 0; i <= 6; i++) { const a = -Math.PI / 2 + i / 6 * Math.PI / 2; rows.push([-h / 2 + b + Math.sin(a) * b, R - b + Math.cos(a) * b, Math.cos(a), Math.sin(a)]); } for (let i = 0; i <= 6; i++) { const a = i / 6 * Math.PI / 2; rows.push([h / 2 - b + Math.sin(a) * b, R - b + Math.cos(a) * b, Math.cos(a), Math.sin(a)]); }
  const m = C.length; for (const [y, r, c, s] of rows) for (const [x, z, p, q] of C) { const X = x + p * r, Z = z + q * r; P.push(X, y, Z); N.push(p * c, s, q * c); U.push(X / w + .5, .5 - Z / d); }
  for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < m; i++) { const a = j * m + i, e = j * m + (i + 1) % m; I.push(a, a + m, e, e, a + m, e + m); }
  for (const [y, s, j] of [[-h / 2, -1, 0], [h / 2, 1, rows.length - 1]]) { const c = P.length / 3; P.push(0, y, 0); N.push(0, s, 0); U.push(.5, .5); for (let i = 0; i < m; i++) { const a = j * m + i, e = j * m + (i + 1) % m; s > 0 ? I.push(c, e, a) : I.push(c, a, e); } }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(U, 2)); g.setIndex(I); return g; })();

let R; try { R = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' }); } catch { /* poster.webp stays */ }
if (R) {
  R.shadowMap.enabled = true; R.shadowMap.type = T.PCFShadowMap; R.toneMapping = T.NeutralToneMapping; R.toneMappingExposure = 1.02;
  const S = new T.Scene(), cam = new T.PerspectiveCamera(24, 1, .5, 80);
  // studio: soft boxes reflected by the plastic
  { const E = new T.Scene(); E.background = new T.Color('#6b625b'); const lamp = (w, h, x, y, z, k, c = '#fff') => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k), side: T.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); E.add(m); };
    lamp(7, 5, -3, 8, 2, 7); lamp(2, 8, -9, 2, 3, 6, '#fff1e0'); lamp(2.4, 8, 9, 3, 1, 4, '#ffe3cc'); lamp(9, 2, 0, 3, 10, 1.6); const p = new T.PMREMGenerator(R); S.environment = p.fromScene(E, .03).texture; S.environmentIntensity = .62; }
  const sun = new T.DirectionalLight('#fff3e4', 2.5); sun.position.set(-5, 10, 6); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 30 }); sun.shadow.radius = 5; sun.shadow.bias = -.0004; sun.shadow.normalBias = .025; S.add(sun, sun.target);
  const fill = new T.DirectionalLight('#fff0e2', 1.25); fill.position.set(2.5, 2.5, 10); S.add(fill);
  const floor = new T.Mesh(new T.PlaneGeometry(60, 60), new T.ShadowMaterial({ color: '#2a0d05', opacity: .34, depthWrite: false })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; S.add(floor);

  const tex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; const go = (...a) => { const x = c.getContext('2d'); x.clearRect(0, 0, w, h); draw(x, w, h, ...a); t.needsUpdate = true; }; go(); all.push(go); return { t, go }; }, all = [];
  const grain = (() => { const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'), d = x.createImageData(256, 256); for (let i = 0; i < d.data.length; i += 4) { const v = 118 + Math.random() * 20; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; } x.putImageData(d, 0, 0); const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(5, 4); return t; })();
  const plastic = (c, o) => new T.MeshPhysicalMaterial({ color: c, roughness: .42, clearcoat: .35, clearcoatRoughness: .35, bumpMap: grain, bumpScale: .35, ...o });
  const add = (to, g, m, x = 0, y = 0, z = 0, sh = true) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = sh; to.add(o); return o; };
  const decal = (to, w, h, px, draw, x, y, z, flat) => { const t = tex(Math.round(w * px), Math.round(h * px), draw), o = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshStandardMaterial({ map: t.t, transparent: true, roughness: .6, polygonOffset: true, polygonOffsetFactor: -2 })); o.position.set(x, y, z); if (flat) o.rotation.x = -Math.PI / 2; o.receiveShadow = true; to.add(o); return t; };
  const IVORY = plastic('#f7ecdc'), INK = plastic('#24130d', { roughness: .35 }), EMBER = plastic('#f4641a', { roughness: .28, clearcoat: .8, clearcoatRoughness: .15 }), METAL = new T.MeshStandardMaterial({ color: '#d9d2ca', metalness: 1, roughness: .28 });

  // ---------- six modules ----------
  const W = 3.5, D = 2.6, H = .4, GAP = .035, cap = new T.CapsuleGeometry(.05, .2, 6, 14), rod = new T.CylinderGeometry(1, 1, 1, 40);
  const TOOLS = [['Funnel builder', '#1f8a7e', '#fff6ea', 1000], ['Chat widget', '#f2b233', '#24130d', 800], ['CRM', '#d93f26', '#fff6ea', 1200], ['Social scheduler', '#f3a79b', '#24130d', 700], ['Follow-ups', '#7c1f17', '#fff6ea', 1500], ['Invoices', '#f7ecdc', '#24130d', 500]];
  const icons = [
    g => { const m = plastic('#fff6ea'); const c = add(g, new T.CylinderGeometry(.62, .12, .6, 48, 1, true), plastic('#fff6ea', { side: T.DoubleSide }), 0, .78, 0); c.castShadow = true; add(g, new T.TorusGeometry(.62, .05, 16, 56), m, 0, 1.08, 0).rotation.x = Math.PI / 2; add(g, new T.CylinderGeometry(.12, .12, .36, 32), m, 0, .32, 0); for (const [x, y, z] of [[.1, 1.3, 0], [-.22, 1.52, .1], [.25, 1.72, -.1]]) add(g, new T.SphereGeometry(.12, 28, 20), EMBER, x, y, z); },
    g => { const b = add(g, slab(1.5, .34, 1, .3, .12), INK, 0, .75, 0); b.rotation.x = 1.15; add(b, new T.ConeGeometry(.16, .34, 4), INK, -.42, -.02, .56).rotation.set(Math.PI / 2, .78, 0); for (const x of [-.34, 0, .34]) add(b, new T.SphereGeometry(.105, 24, 18), plastic('#fff6ea'), x, .17, 0); },
    g => { ['#f2b233', '#fff6ea', '#1f8a7e', '#f3a79b'].forEach((c, i) => { const k = add(g, slab(1.5, .05, .95, .09, .02), plastic(c), 0, .55, .45 - i * .3); k.rotation.x = 1.25; add(k, slab(.42, .05, .2, .06, .02), plastic(c), -.48 + i * .32, 0, -.53); }); },
    g => { const f = add(g, slab(1.25, .1, 1.25, .16, .04), plastic('#fff6ea'), 0, .8, 0); f.rotation.x = 1.2; add(f, slab(1.02, .04, .82, .08, .02), plastic('#1f8a7e'), 0, .045, -.1); add(f, new T.SphereGeometry(.17, 28, 20), plastic('#f2b233'), .22, .07, -.25).scale.y = .35; const h = new T.Shape(); h.moveTo(0, -.15); h.bezierCurveTo(-.28, .04, -.16, .24, 0, .1); h.bezierCurveTo(.16, .24, .28, .04, 0, -.15); add(f, new T.ExtrudeGeometry(h, { depth: .05, bevelSize: .02, bevelThickness: .02, curveSegments: 20 }), plastic('#d93f26'), -.4, .05, .47).rotation.x = -Math.PI / 2; },
    g => { const p = new T.BufferGeometry(); p.setAttribute('position', new T.Float32BufferAttribute([0, 0, .95, -.68, .12, -.6, -.07, 0, -.6, 0, 0, .95, .07, 0, -.6, .68, .12, -.6, 0, 0, .95, -.07, 0, -.6, 0, -.34, -.6, 0, 0, .95, 0, -.34, -.6, .07, 0, -.6], 3)); p.computeVertexNormals(); const o = add(g, p, plastic('#fff6ea', { side: T.DoubleSide, bumpScale: 0 }), 0, 1, 0); o.rotation.set(-.5, -.7, .25); },
    g => { const r = add(g, rod, plastic('#fffdf8'), 0, .72, 0); r.scale.set(.42, 1.1, .42); r.rotation.z = Math.PI / 2; const e = add(g, rod, INK, 0, .72, 0); e.scale.set(.13, 1.13, .13); e.rotation.z = Math.PI / 2; }];
  const mods = TOOLS.map(([name, c, ink, price], i) => { const g = new T.Group(), m = plastic(c); S.add(g); add(g, slab(W, H, D, .34, .07), m);
    decal(g, 1.7, .26, 300, (x, w, h) => { x.fillStyle = ink; x.font = `700 50px ${F}`; x.textBaseline = 'middle'; x.fillText(name, 4, h / 2 + 3); }, -.62, 0, D / 2 + .003);
    const led = add(g, new T.SphereGeometry(.045, 20, 14), new T.MeshStandardMaterial({ color: '#35110a', emissive: '#ff4a1c', emissiveIntensity: 1 }), 1.32, .0, D / 2, false);
    if (i === 1) for (let a = 0; a < 7; a++) for (let b = 0; b < 2; b++) add(g, new T.CircleGeometry(.022, 14), INK, .5 + a * .09, -.045 + b * .09, D / 2 + .003, false);
    if (i === 2) for (const x of [.55, .95]) { const h = add(g, cap, METAL, x, 0, D / 2 + .03); h.rotation.z = Math.PI / 2; }
    if (i === 3) { const l = add(g, rod, INK, .85, 0, D / 2 + .01); l.scale.set(.12, .05, .12); l.rotation.x = Math.PI / 2; const q = add(g, rod, METAL, .85, 0, D / 2); q.scale.set(.145, .05, .145); q.rotation.x = Math.PI / 2; }
    if (i === 4) for (let a = 0; a < 7; a++) { const h = add(g, cap, INK, .5 + a * .1, 0, D / 2 - .035, false); h.scale.set(.5, .7, .5); }
    if (i === 0) add(g, slab(.8, .06, .05, .025, .02), INK, .75, 0, D / 2 - .01, false);
    if (i === 5) add(g, slab(1.62, .07, .06, .03, .02), INK, .3, -.02, D / 2 - .008, false);
    const ic = new T.Group(); ic.position.y = H / 2 - .02; g.add(ic); icons[i](ic);
    const tag = new T.Group(); tag.position.set(1.12, .1, D / 2 + .1); g.add(tag); const tc = add(tag, slab(1.25, .04, .62, .12, .015), plastic('#fffdf8', { roughness: .8, clearcoat: 0 }), 0, -.35, .02); tc.rotation.x = Math.PI / 2;
    decal(tag, 1.2, .58, 300, (x, w) => { x.fillStyle = '#24130d'; x.textAlign = 'center'; x.font = `800 84px ${F}`; x.fillText('₹' + price.toLocaleString('en-IN'), w / 2, 92); x.font = `500 38px ${F}`; x.fillText('every month', w / 2, 142); }, 0, -.35, .06);
    return { g, led, ic, tag, i, pos: new T.Vector3(), vel: new T.Vector3(), rot: new T.Vector3(), rv: new T.Vector3(), s: 1, open: 0, wait: 0 }; });

  // ---------- deck: screen, Yes key, message slot ----------
  const deck = new T.Group(); S.add(deck); const DH = .5; add(deck, slab(W, DH, D, .34, .09), IVORY);
  const dk = { g: deck, i: 6, pos: new T.Vector3(), vel: new T.Vector3(), rot: new T.Vector3(), rv: new T.Vector3(), s: 1, wait: 0 };
  decal(deck, 1.5, .3, 300, (x, w, h) => { x.fillStyle = '#24130d'; x.font = `800 62px ${F}`; x.textBaseline = 'middle'; x.fillText('AIdentify', 4, h / 2 + 3); }, -.72, 0, D / 2 + .003);
  add(deck, slab(1.46, .1, 1.46, .36, .04), INK, .92, DH / 2 + .01, .42); // key well
  const key = new T.Group(); deck.add(key); const KY = DH / 2 + .24; key.position.set(.92, KY, .42); const keyTop = add(key, slab(1.24, .46, 1.24, .3, .13, 14), EMBER); keyTop.userData.key = 1;
  decal(key, 1.1, .6, 360, (x, w, h) => { x.fillStyle = '#fff8ef'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `800 190px ${F}`; x.fillText('Yes', w / 2, h / 2 + 8); }, 0, .233, 0, true).t;
  const glow = new T.PointLight('#ff6a1f', 0, 5, 1.6); glow.position.set(.92, .9, .5); deck.add(glow);
  const scr = new T.Group(); scr.position.set(-.78, DH / 2 + .36, -.32); scr.rotation.x = .78; deck.add(scr); add(scr, slab(1.72, .2, 1.24, .2, .07), INK); const neck = add(deck, slab(1.3, .5, .5, .2, .08), IVORY, -.78, DH / 2 + .1, -.55);
  let shown = 0; const SC = [['Ready', 'Press Yes to send', 'the reply to Asha'], ['6 logins', '6 bills', 'Leads slipping'], ['1 login', 'All six tools', 'in one place'], ['Asha', 'Any slot this week?', 'Saturday 11 am, booked'], ['3 waiting', 'Nothing goes out', 'until you press Yes'], ['₹2,400', 'Kiran paid', 'Meera: still unpaid']];
  const scrT = tex(840, 590, (x, w, h, k = 1) => { x.fillStyle = '#1a0a05'; x.fillRect(0, 0, w, h); const [a, b, c] = SC[shown]; x.fillStyle = '#ff8a3c'; x.font = `800 138px ${F}`; x.fillText(a.slice(0, Math.ceil(a.length * clamp(k * 2.4))), 48, 200); x.font = `600 62px ${F}`; x.fillStyle = '#ffd9b5'; x.fillText(b.slice(0, Math.ceil(b.length * clamp(k * 2.4 - .7))), 50, 345); x.fillText(c.slice(0, Math.ceil(c.length * clamp(k * 2.4 - 1.4))), 50, 440); x.fillStyle = 'rgba(0,0,0,.16)'; for (let y = 0; y < h; y += 6) x.fillRect(0, y, w, 2); });
  const face = add(scr, new T.PlaneGeometry(1.52, 1.06), new T.MeshPhysicalMaterial({ color: '#000', emissive: '#fff', emissiveMap: scrT.t, emissiveIntensity: 1.15, roughness: .3, envMapIntensity: .22, specularIntensity: .1 }), 0, .102, 0, false); face.rotation.x = -Math.PI / 2;
  for (const [x, a] of [[-1.34, .6], [-.9, -.5]]) { const k = add(deck, rod, INK, x, DH / 2 + .1, .78); k.scale.set(.155, .2, .155); const t = add(deck, slab(.035, .02, .14, .015, .008), EMBER, x + Math.sin(a) * .07, DH / 2 + .205, .78 - Math.cos(a) * .07, false); t.rotation.y = -a; }
  for (let a = 0; a < 5; a++) for (let b = 0; b < 4; b++) add(deck, new T.CircleGeometry(.024, 14), INK, -.56 + a * .09, DH / 2 + .002, .64 + b * .09, false).rotation.x = -Math.PI / 2;
  add(deck, slab(1.5, .05, .12, .05, .02), INK, .92, DH / 2 + .002, -.72, false);
  // the message standing in the slot
  const wrap = (x, s, l, y, w, lh, max) => { let line = '', n = 1; for (const q of s.split(/\s+/)) { if (line && x.measureText(line + ' ' + q).width > w) { if (n++ >= max) { x.fillText(line + '…', l, y); return; } x.fillText(line, l, y); y += lh; line = q; } else line = line ? line + ' ' + q : q; } x.fillText(line, l, y); };
  const note = new T.Group(); deck.add(note); const nb = add(note, slab(1.38, .035, 1.1, .11, .014), plastic('#fffdf8', { roughness: .7, clearcoat: 0 })); nb.rotation.x = Math.PI / 2;
  const nt = decal(note, 1.34, 1.06, 480, (x, w, h) => { const hero = act < 3; x.fillStyle = '#d4480f'; x.font = `800 58px ${F}`; x.fillText(hero ? 'To Asha' : 'To ' + DRAFTS[di][0], 42, 92); x.fillStyle = '#24130d'; x.font = `500 50px ${F}`; wrap(x, hero ? 'Hi Asha, yes, Saturday at 11 am is open. Shall I book it?' : $('draft').value, 42, 172, w - 80, 60, 5); }, 0, 0, .021);
  paint = () => { nt.go(); kick(); };
  // the receipt: a strip that leaves the Invoices module, falls and curls along the floor
  const RL = 4.1, RW = 1.5, RN = 90, rg = new T.PlaneGeometry(RW, 1, 1, RN);
  const rt = tex(620, Math.round(620 * RL / RW), (x, w, h) => { x.fillStyle = '#fffdf8'; x.fillRect(0, 0, w, h); x.fillStyle = '#24130d'; x.font = `800 74px ${F}`; x.fillText('Invoice', 50, 300); x.font = `500 36px ${F}`; x.fillText('Kiran, sample customer', 50, 355); x.font = `800 104px ${F}`; x.fillText('₹2,400', 50, 490);
    const n = 21, s = 20, ox = 100, oy = 545; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const e = (a, b) => i >= a && i < a + 7 && j >= b && j < b + 7 ? (Math.max(Math.abs(i - a - 3), Math.abs(j - b - 3)) !== 2 ? 1 : -1) : 0, q = e(0, 0) || e(14, 0) || e(0, 14); if (q > 0 || (!q && (i * i * 7 + j * 13 + i * j * 5) % 11 < 5)) x.fillRect(ox + i * s, oy + j * s, s + .5, s + .5); }
    x.font = `600 40px ${F}`; x.fillText('Scan to pay by UPI', 128, 1030); x.fillStyle = '#1f8a7e'; x.beginPath(); x.roundRect(50, 1085, 520, 130, 30); x.fill(); x.fillStyle = '#fff'; x.font = `800 74px ${F}`; x.fillText('Paid', 230, 1177); x.fillStyle = '#24130d'; x.font = `500 34px ${F}`; for (let i = 0; i < 6; i++) x.fillText(['Haircut and styling', 'Saturday, 11 am', 'Approved by you', 'Sent on WhatsApp', 'Thank you', 'aidentify.site'][i], 50, 1300 + i * 56); });
  const paper = new T.Mesh(rg, new T.MeshStandardMaterial({ map: rt.t, side: T.DoubleSide, roughness: .85 })); paper.position.x = .3; paper.castShadow = paper.receiveShadow = true; paper.frustumCulled = false; S.add(paper);
  const roll = (L, y0, z0) => { const p = rg.attributes.position, uv = rg.attributes.uv; let y = y0, z = z0, a = 0, s = 0; const ds = L / RN; for (let j = 0; j <= RN; j++) { for (let k = 0; k < 2; k++) { p.setXYZ(j * 2 + k, (k - .5) * RW, y, z); uv.setXY(j * 2 + k, k, clamp((L - s) / RL)); } if (s > .14) a += y > .42 ? (Math.PI / 2 - .02 - a) * Math.min(1, ds * 5.5) : (-.04 - a) * Math.min(1, ds * 5); z += Math.cos(a) * ds; y = Math.max(.012, y - Math.sin(a) * ds); s += ds; } p.needsUpdate = uv.needsUpdate = true; rg.computeVertexNormals(); };

  // ---------- poses ----------
  const base = H / 2 + .02, restY = i => base + i * (H + GAP), DY = restY(6) - H / 2 + DH / 2;
  const SCAT = [[-1.75, .62, .3], [1.6, .35, .5], [-1.55, 2.2, -.2], [1.75, 1.95, 0], [-1.35, 3.75, -.5], [1.6, 3.55, -.4]];
  const target = (o, t) => { const i = o.i, P = new T.Vector3(), Q = new T.Vector3(); let s = 1, open = 0;
    if (act === 1) { if (i === 6) { P.set(.2, phone ? 13 : 7.9, -3); Q.set(.5, .6, .2); } else { const [x, y, z] = SCAT[i]; P.set(phone ? x * .78 : x, y * (phone ? 1.12 : 1) + .2 + Math.sin(t * .9 + i * 1.9) * .07, z); Q.set(.34 + Math.sin(t * .7 + i) * .05, (i % 2 ? -.35 : .35) + Math.sin(t * .5 + i * 2) * .07, (i % 3 - 1) * .09); s = phone ? .56 : .62; open = 1; } }
    else if (act === 2) { const g = .3; P.set(0, base + i * (H + g) + (i === 6 ? DH / 2 - H / 2 : 0), 0); Q.set(0, Math.sin(t * .6 + i * .5) * .05, 0); }
    else P.set(0, i === 6 ? DY : restY(i), 0);
    return [P, Q, s, open]; };
  // camera: [angle around, height, distance, look x/y/z]; second row is for phones
  const CAM = [[[-.46, 6.9, 14.3, 0, 1.95, 0], [-.42, 8.2, 17.4, 0, 1.95, 0]], [[0, 4.2, 15.8, 0, 2.3, 0], [0, 4.6, 19, 0, 2.3, 0]], [[-.5, 5.2, 17.2, 0, 2.45, 0], [-.45, 6.4, 20, 0, 2.5, 0]], [[-.2, 7, 10, .12, 3.0, 0], [-.16, 8.4, 12.4, 0, 2.6, 0]], [[.24, 7, 10.8, .1, 2.95, 0], [.2, 8.2, 12, 0, 2.75, 0]], [[-.38, 4.4, 14.6, 0, 1.75, .6], [-.3, 5, 17, 0, 1.6, .6]]];
  const cur = [...CAM[0][0]]; let Wd, Ht, phone, time = 0, last = 0, on = true, run = false, press = 0, hold = false, flash = 0, fly = -1, sink = -1, rise = 1, print = 0, typed = 1, px = 0, py = 0, yaw = 0, drag = null, level = 0, slow = 0, count = 0, hover = false;
  const size = () => { Wd = stage.clientWidth; Ht = stage.clientHeight; if (!Wd || !Ht) return; phone = Wd < 861; R.setPixelRatio(Math.min(devicePixelRatio, [2, 1.5, 1.1, .8][level])); R.setSize(Wd, Ht, false); cam.aspect = Wd / Ht; kick(); };
  onAct = () => { [...mods, dk].forEach((o, n) => { o.wait = calm.matches ? 0 : act === 2 || act === 0 || act === 3 ? n * .07 : n * .03; }); shown = act; typed = 0; nt.go(); };
  send = () => { press = 1; flash = 1; if (act !== 1 && act !== 2) fly = 0; kick(); }; skip = () => { sink = 0; kick(); };
  const draw = dt => {
    const still = calm.matches; if (!still) time += dt; const k = still ? 1 : 1 - Math.exp(-dt * 3.4);
    for (const o of [...mods, dk]) { if (o.wait > 0) { o.wait -= dt; } const go = o.wait <= 0, [P, Q, s, open] = target(o, time);
      if (still) { o.pos.copy(P); o.rot.copy(Q); o.s = s; o.open = open; } else if (go) for (const [a, b, c] of [[o.pos, o.vel, P], [o.rot, o.rv, Q]]) for (const q of ['x', 'y', 'z']) { b[q] += ((c[q] - a[q]) * 70 - b[q] * 12.5) * dt; a[q] += b[q] * dt; }
      if (go) { o.s += (s - o.s) * k * 1.6; if (o.led) o.open += (open - o.open) * Math.min(1, k * 2); } o.g.position.copy(o.pos); o.g.rotation.set(o.rot.x, o.rot.y, o.rot.z); o.g.scale.setScalar(o.s);
      if (o.led) { const v = Math.max(.001, o.open); o.ic.scale.setScalar(v); o.tag.scale.setScalar(v); o.ic.visible = o.tag.visible = o.open > .02; o.tag.rotation.z = Math.sin(time * 1.4 + o.i) * .06; o.led.material.emissiveIntensity = o.open > .5 ? (Math.sin(time * 6 + o.i * 2) > 0 ? 2 : .1) : .7; } }
    // key
    if (!hold) press = Math.max(0, press - dt * 3.2); flash = Math.max(0, flash - dt * 1.3); const down = hold ? 1 : Math.sin(Math.min(1, press) * Math.PI) ; key.position.y = KY - .15 * down - (hover && !hold ? -.02 : 0); EMBER.emissive.set('#ff5a12'); EMBER.emissiveIntensity = .12 + flash * .9 + (act === 0 || act === 4 ? .1 + Math.sin(time * 2.6) * .07 : 0); glow.intensity = flash * 9;
    // note: in the slot, flying away after a yes, or sinking back after a skip
    const has = act === 0 || act === 3 || act === 4 || act === 5; if (fly >= 0) { fly += dt / .95; if (fly > 1 || still) { fly = -1; rise = still ? 1 : 0; } } if (sink >= 0) { sink += dt / .5; if (sink > 1 || still) { sink = -1; rise = still ? 1 : 0; } } rise += ((has && act !== 5 ? 1 : 0) - rise) * Math.min(1, k * 1.7);
    const u = fly < 0 ? 0 : fly * fly, v = sink < 0 ? rise : 1 - sink; note.position.set(.92 + u * 3.4, DH / 2 - .6 + v * 1.13 + u * 7, -.72 - Math.sin(Math.min(1, u * 1.2) * Math.PI) * .3 + u * 1.5); note.rotation.set(-.16 - u * .9, -u * 1.5, -u * .7); note.visible = v > .02 && act !== 1 && act !== 2;
    // screen types, paper prints
    if (typed < 1) { typed = still ? 1 : Math.min(1, typed + dt / 1.5); scrT.go(typed); }
    print += ((act === 5 ? 1 : 0) - print) * (still ? 1 : act === 5 ? Math.min(1, dt * 1.25) : Math.min(1, dt * 7)); paper.visible = print > .02; if (paper.visible) roll(.1 + print * (RL - .12), mods[5].pos.y - .02, mods[5].pos.z + D / 2 + .01);
    // camera
    const C = CAM[act][phone ? 1 : 0]; for (let i = 0; i < 6; i++) cur[i] += (C[i] - cur[i]) * k; if (!drag) yaw *= Math.exp(-dt * 1.6); const side = still ? 0 : Math.sin(time * .35) * .04 + (phone ? 0 : px * .1), a = cur[0] + yaw + side, far = phone ? Math.max(1.42, .69 / cam.aspect, 1.42 * 780 / Ht) : Math.max(1, 1.55 / cam.aspect);
    const dy = (cur[1] - cur[4]) * far, r = Math.sqrt(Math.max(1, (cur[2] * far) ** 2 - dy * dy)); cam.position.set(cur[3] + Math.sin(a) * r, cur[4] + dy - py * .25, cur[5] + Math.cos(a) * r); cam.lookAt(cur[3], cur[4], cur[5]);
    cam.setViewOffset(Wd, Ht, phone ? 0 : -Wd * .23, phone ? -Ht * .245 : -Ht * .02, Wd, Ht); cam.updateProjectionMatrix(); floor.material.opacity += ((act === 1 ? .0 : .34) - floor.material.opacity) * k; R.render(S, cam); };
  const loop = now => { const ms = now - last, dt = clamp(ms / 1000, 0, .034); last = now; draw(dt);
    if (++count > 4 && ms < 4000) { slow = slow ? slow + (ms - slow) * .08 : ms; if (slow > 26 && level < 3 && count > (slow > 80 ? 9 : 60)) { level++; count = 0; slow = 0; size(); } }
    if (on && !document.hidden && !(calm.matches && !drag && typed >= 1)) requestAnimationFrame(loop); else run = false; };
  kick = () => { if (!run && on && !document.hidden) { run = true; last = performance.now(); requestAnimationFrame(loop); } };
  // press the key itself, or drag to turn the machine
  const ray = new T.Raycaster(), m2 = new T.Vector2(), hit = e => { const b = stage.getBoundingClientRect(); m2.set((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2); ray.setFromCamera(m2, cam); return ray.intersectObject(keyTop).length > 0; };
  addEventListener('pointermove', e => { px = e.clientX / innerWidth * 2 - 1; py = e.clientY / innerHeight * 2 - 1; if (drag) { yaw = clamp(yaw - (e.clientX - drag) * .006, -1.3, 1.3); drag = e.clientX; } }, { passive: true });
  stage.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { hover = hit(e); stage.style.cursor = hover ? 'pointer' : drag ? 'grabbing' : 'grab'; } });
  stage.addEventListener('pointerdown', e => { if (hit(e)) { hold = true; press = 1; } else drag = e.clientX || 1; kick(); });
  addEventListener('pointerup', e => { if (hold) { hold = false; press = .5; if (act >= 3) decide(true); else { send(); if (act === 0) { $('hint').textContent = 'Sent. That is the whole job: they write, you say yes.'; } } } drag = null; }); addEventListener('pointercancel', () => { hold = false; drag = null; });
  for (const o of [...mods, dk]) { const [P, Q] = target(o, 0); o.pos.copy(P); if (!calm.matches) o.pos.y += 3.5 + o.i * 1.3; o.rot.copy(Q); o.wait = calm.matches ? 0 : o.i * .1; } // the machine drops together on arrival
  rise = 0; typed = 0; size(); draw(0); stage.append(R.domElement); stage.classList.add('on');
  new ResizeObserver(size).observe(stage); new IntersectionObserver(e => { on = e.at(-1).isIntersecting; kick(); }).observe(stage); document.addEventListener('visibilitychange', () => kick()); calm.addEventListener('change', () => kick()); R.domElement.addEventListener('webglcontextlost', e => e.preventDefault());
  Promise.all(['800 60px Archivo', '700 60px Archivo', '600 60px Archivo', '500 60px Archivo'].map(f => document.fonts.load(f, 'A₹'))).finally(() => { for (const g of all) g(); scrT.go(typed); kick(); }); kick();
}
load(); addEventListener('scroll', scroll, { passive: true }); scroll();
