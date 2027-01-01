// AIdentify landing (v2.15.11): chat composer, agent chips, "/" menu, sign-up sheet and pricing.
// Sign-up stays on this site: Google opens /api/auth/google/start, email opens the create-account screen at /Aesthetic#signup
// with the email filled in (passed through sessionStorage, never sent anywhere from this page).
(() => {
  // Plans: the four on the pricing card. Prices are per month, excluding GST; the GST price is shown under each. The same numbers are
  // in lib/pricing.js (SAAS_PLANS, which the app enforces) and test/plans-landing.test.mjs fails if the two drift apart.
  const PLANS = [
    { id: 'free', name: 'Free trial', tagline: 'Try it on your own business first.', price: '₹0', period: '', gst: 'No card needed', credits: '150 free AI credits to start',
      features: ['Your AI team, set up from your description', 'Lead funnel pages', 'AI chat widget', 'Lead CRM'], cta: 'Start free' },
    { id: 'standard', name: 'Standard', tagline: 'For one business that wants steady leads.', price: '₹1,499', period: '/ month', gst: '₹1,769 with 18% GST', credits: '2,000 AI credits / month', popular: true,
      features: ['Funnel on your own domain', 'AI chat widget + Front Desk', 'Lead CRM with follow-ups', 'WhatsApp + email follow-ups', 'Invoices with UPI QR'], cta: 'Choose Standard' },
    { id: 'pro', name: 'Premium', tagline: '3x the credits for growing teams.', price: '₹3,999', period: '/ month', gst: '₹4,719 with 18% GST', credits: '6,000 AI credits / month',
      features: ['Everything in Standard', '3x the AI credits', 'Social posts and replies', 'Priority WhatsApp support'], cta: 'Choose Premium' },
    { id: 'enterprise', name: 'Agency', tagline: 'Run it for your clients.', price: '₹9,999', period: '/ month', gst: '₹11,799 with 18% GST', credits: '18,000 AI credits / month · 5 workspaces',
      features: ['5 client workspaces', 'Credits pooled across workspaces', 'Your brand on client pages', 'Client usage reports', 'Everything in Premium'], cta: 'Choose Agency' },
  ];
  // Agent starters: chips under the box and the "/" menu.
  const AGENTS = [
    { icon: 'i-msg', label: 'Front desk agent', prefix: '/frontdesk', text: 'Create a front desk agent that replies to WhatsApp enquiries, shares my prices and books appointments for my ' },
    { icon: 'i-repeat', label: 'Follow-up agent', prefix: '/followup', text: 'Create a follow-up agent that reminds customers who haven\'t come back in 3 months, for my ' },
    { icon: 'i-mega', label: 'Social media agent', prefix: '/social', text: 'Create a social media agent that drafts 3 Instagram and LinkedIn posts a week, with pictures, for my ' },
    { icon: 'i-receipt', label: 'Invoice agent', prefix: '/invoice', text: 'Create an invoice agent that sends invoices with a UPI link and reminds customers when payment is due, for my ' },
  ];
  // Example prompts. They type themselves into the box as a live hint (decorative, the real box stays empty), and the
  // first five are the chips under the box: clicking one fills the box with that example. Plain sentences, at most 80
  // characters so they fit two lines on a phone.
  const EXAMPLES = [
    { chip: 'Clinic: bookings + follow-ups', text: 'I run a dental clinic. Reply to WhatsApp enquiries, book visits, follow up.' },
    { chip: 'Salon: appointments + offers', text: 'I own a salon in Pune. Book appointments and send my festive offers.' },
    { chip: 'Coach: calls + LinkedIn', text: 'I am a business coach. Qualify leads, book calls and post on LinkedIn.' },
    { chip: 'Broker: leads + site visits', text: 'I am a real estate broker. Follow up every lead and set site visits.' },
    { chip: 'Agency: leads + social', text: 'I run a marketing agency. Reply to new leads and draft social posts.' },
    { text: 'I run a gym. Remind members to renew and share my class timings.' },
    { text: 'I run a tuition centre. Answer parents\' questions and share fee details.' },
    { text: 'I do home repairs. Quote customers on WhatsApp and send invoices.' },
  ];
  const SIGNUP_URL = '/Aesthetic#signup';

  const $ = (id) => document.getElementById(id);
  const ta = $('prompt'), send = $('send'), card = $('card'), palette = $('palette'), cmdBtn = $('cmd-btn');
  if (!ta) return;
  let files = [], active = -1;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function fit(reset) { ta.style.height = '60px'; if (!reset) ta.style.height = Math.max(60, Math.min(ta.scrollHeight, 200)) + 'px'; ta.style.overflowY = ta.scrollHeight > 200 ? 'auto' : 'hidden'; }
  function sync() { const ok = !!ta.value.trim(); send.disabled = !ok; send.classList.toggle('ready', ok); card.classList.toggle('typed', !!ta.value); }
  fit(true);
  const icon = (id) => '<svg class="i"><use href="#' + id + '"/></svg>';

  function useAgent(a) { ta.value = a.text; sync(); fit(); closePalette(); ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length); }
  for (const a of AGENTS) {
    const c = document.createElement('button'); c.type = 'button'; c.className = 'cmd'; c.setAttribute('role', 'option');
    c.innerHTML = '<span class="ci">' + icon(a.icon) + '</span><b></b><small></small>';
    c.querySelector('b').textContent = a.label; c.querySelector('small').textContent = a.prefix;
    c.addEventListener('mousedown', (e) => e.preventDefault());
    c.addEventListener('click', () => useAgent(a)); palette.appendChild(c);
  }
  // Example chips (text only). The chip whose example is being typed right now is highlighted.
  const chipEls = [];
  EXAMPLES.filter((e) => e.chip).forEach((e) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = e.chip;
    b.addEventListener('click', () => useAgent(e)); $('chips').appendChild(b); chipEls.push({ el: b, ex: e });
  });

  // Live hint: a typewriter in the decorative #ghost-text. One timer chain; it pauses while the box has text, the tab is
  // hidden or the hero is off screen, and never touches the real textarea. Reduced motion: no typing, the line swaps.
  const ghost = $('ghost-text');
  let gi = Math.floor(Math.random() * EXAMPLES.length), gTimer = 0, gOn = true, gs = { phase: 'type', n: 0 };
  const gWanted = () => !ta.value && !document.hidden && gOn;
  function setLive(i) { chipEls.forEach((c) => c.el.classList.toggle('live', c.ex === EXAMPLES[i])); }
  function tick() {
    gTimer = 0;
    if (!gWanted()) return;
    const t = EXAMPLES[gi].text; let wait;
    if (reduce) { ghost.textContent = t; setLive(gi); gi = (gi + 1) % EXAMPLES.length; wait = 4500; }
    else if (gs.phase === 'type') {
      if (gs.n === 0) setLive(gi);
      gs.n++; ghost.textContent = t.slice(0, gs.n);
      if (gs.n >= t.length) { gs.phase = 'erase'; wait = 2400; } else wait = 38;
    } else {
      gs.n--; ghost.textContent = t.slice(0, Math.max(gs.n, 0));
      if (gs.n <= 0) { gs.phase = 'type'; gs.n = 0; gi = (gi + 1) % EXAMPLES.length; wait = 350; } else wait = 18;
    }
    gTimer = setTimeout(tick, wait);
  }
  function kick() { if (!gTimer && gWanted()) gTimer = setTimeout(tick, 0); }
  card.classList.add('has-ghost'); card.classList.toggle('typed', !!ta.value);
  document.addEventListener('visibilitychange', kick);
  if ('IntersectionObserver' in window) new IntersectionObserver((es) => { gOn = es.some((e) => e.isIntersecting); kick(); }).observe($('start'));
  ta.addEventListener('input', () => { if (!ta.value) { gs = { phase: 'type', n: 0 }; ghost.textContent = ''; gi = (gi + 1) % EXAMPLES.length; } kick(); });
  kick();

  function paint() { [...palette.children].forEach((c, i) => c.classList.toggle('active', i === active)); }
  function openPalette() { palette.hidden = false; cmdBtn.classList.add('on'); cmdBtn.setAttribute('aria-expanded', 'true'); paint(); }
  function closePalette() { palette.hidden = true; cmdBtn.classList.remove('on'); cmdBtn.setAttribute('aria-expanded', 'false'); active = -1; }
  cmdBtn.addEventListener('click', (e) => { e.stopPropagation(); if (palette.hidden) openPalette(); else closePalette(); });
  document.addEventListener('mousedown', (e) => { if (!palette.hidden && !palette.contains(e.target) && !cmdBtn.contains(e.target)) closePalette(); });

  ta.addEventListener('input', () => {
    sync(); fit();
    const v = ta.value;
    if (v.startsWith('/') && !v.includes(' ')) { active = AGENTS.findIndex((a) => a.prefix.startsWith(v)); openPalette(); }
    else if (!palette.hidden) closePalette();
  });
  ta.addEventListener('keydown', (e) => {
    if (!palette.hidden) {
      if (e.key === 'ArrowDown') { e.preventDefault(); active = active < AGENTS.length - 1 ? active + 1 : 0; paint(); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); active = active > 0 ? active - 1 : AGENTS.length - 1; paint(); return; }
      if ((e.key === 'Enter' || e.key === 'Tab') && active >= 0) { e.preventDefault(); useAgent(AGENTS[active]); return; }
      if (e.key === 'Escape') { e.preventDefault(); closePalette(); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (ta.value.trim()) $('start').requestSubmit(); }
  });

  // Cursor glow: desktop only, at most one style write per frame, only while the box is focused.
  const follow = $('follow');
  ta.addEventListener('focus', () => { card.classList.add('focus'); follow.classList.add('on'); });
  ta.addEventListener('blur', () => { card.classList.remove('focus'); follow.classList.remove('on'); });
  let mx = 0, my = 0, raf = 0;
  if (window.matchMedia('(hover:hover) and (pointer:fine)').matches) window.addEventListener('mousemove', (e) => {
    mx = e.clientX; my = e.clientY;
    if (raf || !follow.classList.contains('on')) return;
    raf = requestAnimationFrame(() => { raf = 0; follow.style.transform = 'translate3d(' + (mx - 320) + 'px,' + (my - 320) + 'px,0)'; });
  }, { passive: true });

  const atts = $('atts');
  function drawFiles() {
    atts.textContent = '';
    files.forEach((f, i) => {
      const c = document.createElement('span'); c.className = 'att';
      const n = document.createElement('span'); n.textContent = f.name;
      const x = document.createElement('button'); x.type = 'button'; x.setAttribute('aria-label', 'Remove ' + f.name);
      x.innerHTML = '<svg class="i" style="width:12px;height:12px"><use href="#i-x"/></svg>';
      x.addEventListener('click', () => { files.splice(i, 1); drawFiles(); });
      c.append(n, x); atts.appendChild(c);
    });
  }
  $('file-in').addEventListener('change', (e) => { files = files.concat([...e.target.files]).slice(0, 10); e.target.value = ''; drawFiles(); });

  const thinking = $('thinking'), sheet = $('sheet'), yp = $('your-prompt'), sendIc = $('send-ic');
  $('start').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!ta.value.trim()) { goToStart(); return; }
    send.disabled = true; sendIc.innerHTML = '<use href="#i-load"/>'; sendIc.classList.add('spin'); thinking.hidden = false;
    setTimeout(() => { thinking.hidden = true; sendIc.innerHTML = '<use href="#i-send"/>'; sendIc.classList.remove('spin'); sync(); openSheet(); }, reduce ? 0 : 900);
  });
  function openSheet() {
    yp.textContent = ta.value.trim();
    if (files.length) { const s = document.createElement('small'); s.textContent = '+ ' + files.length + ' file' + (files.length > 1 ? 's' : '') + ' attached'; yp.appendChild(s); }
    sheet.hidden = false; document.body.style.overflow = 'hidden';
    setTimeout(() => $('s-email').focus({ preventScroll: true }), 60);
  }
  function closeSheet() { sheet.hidden = true; document.body.style.overflow = ''; ta.focus({ preventScroll: true }); }
  $('close').addEventListener('click', closeSheet);
  sheet.addEventListener('click', (e) => { if (e.target === sheet) closeSheet(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheet.hidden) closeSheet(); });

  // "Get started" links scroll the page to the prompt box (the href is the no-JS fallback to the sign-up screen).
  // Never use the browser's anchor jump or a plain focus(): both can scroll the clipped hero box itself.
  const heroEl = document.querySelector('.hero');
  function goToStart() {
    const y = Math.max(0, $('start').getBoundingClientRect().top + window.scrollY - 140);
    window.scrollTo({ top: y, behavior: reduce ? 'auto' : 'smooth' });
    setTimeout(() => ta.focus({ preventScroll: true }), reduce ? 0 : 420);
  }
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[data-start]');
    if (!a) return;
    e.preventDefault(); goToStart();
  });
  heroEl.addEventListener('scroll', () => { if (heroEl.scrollTop || heroEl.scrollLeft) { heroEl.scrollTop = 0; heroEl.scrollLeft = 0; } });

  // name@domain.tld, no spaces, one @ (linear scan, no backtracking regex).
  function looksLikeEmail(v) {
    const at = v.indexOf('@'), dot = v.lastIndexOf('.');
    return v.length <= 200 && at > 0 && at === v.lastIndexOf('@') && dot > at + 1 && dot < v.length - 1 && !/\s/.test(v);
  }
  function remember(email) {
    try { sessionStorage.setItem('aidentify_intent', JSON.stringify({ prompt: ta.value.trim().slice(0, 2000), email: email || '', at: Date.now() })); } catch { /* private mode: nothing to keep */ }
  }
  $('signup').addEventListener('submit', (e) => {
    e.preventDefault();
    const msg = $('s-msg'), email = $('s-email').value.trim();
    if (!looksLikeEmail(email)) { msg.textContent = 'Enter a valid email to create your account.'; return; }
    remember(email); msg.textContent = 'Opening AIdentify…';
    location.href = SIGNUP_URL;
  });
  $('google').addEventListener('click', () => remember(''));

  // Pricing cards. The first number in a price is wrapped for the count-up; its final value is in the DOM from the start.
  const plansEl = $('plans');
  function putNum(el, text) {
    const t = String(text), start = t.search(/\d/);
    if (start < 0) { el.append(t); return; }
    let end = start;
    while (end < t.length && /[\d,]/.test(t[end])) end++;
    const digits = t.slice(start, end);
    const n = document.createElement('span'); n.className = 'num'; n.dataset.to = digits.replaceAll(',', ''); n.textContent = digits;
    el.append(t.slice(0, start), n, t.slice(end));
  }
  PLANS.forEach((p, i) => {
    const d = document.createElement('div'); d.className = 'plan' + (p.popular ? ' pop' : ''); d.style.setProperty('--i', i);
    d.innerHTML = (p.popular ? '<span class="ring" aria-hidden="true"></span><span class="tag">Most popular</span>' : '') + '<h3></h3><p class="tagline"></p><div class="price"></div><p class="gst"></p><p class="cred"></p><a class="go" href="/Aesthetic#signup" data-start></a><ul></ul>';
    d.querySelector('h3').textContent = p.name; d.querySelector('.tagline').textContent = p.tagline; d.querySelector('.gst').textContent = p.gst;
    const pr = d.querySelector('.price');
    if (p.from) { const f = document.createElement('span'); f.className = 'from'; f.textContent = p.from; pr.appendChild(f); }
    putNum(pr, p.price); pr.append(' ');
    if (p.period) { const s = document.createElement('small'); s.textContent = p.period; pr.appendChild(s); }
    const cr = document.createElement('span'); putNum(cr, p.credits); d.querySelector('.cred').appendChild(cr);
    const ul = d.querySelector('ul');
    for (const t of p.features) { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); }
    d.querySelector('a').textContent = p.cta;
    plansEl.appendChild(d);
  });

  // LAND-2 story sections. Everything here reads PLANS / EXAMPLES above, so a price or an example changed there shows up here too.
  // This file makes no network calls.
  const rs = (n) => '₹' + Math.round(n).toLocaleString('en-IN');
  const withGst = (p) => { const m = /₹([\d,]+)/.exec(p.gst || ''); return m ? Number(m[1].replace(/,/g, '')) : 0; };
  const paid = PLANS.filter((p) => p.id !== 'free');

  // Do the math: the visitor's own rough numbers against a plan (price with GST, like for like). 
  const TOOLS = [
    { id: 'funnel', name: 'Funnel builder', amt: 1000, need: 'standard' },
    { id: 'chat', name: 'Chat widget', amt: 800, need: 'standard' },
    { id: 'crm', name: 'CRM', amt: 1200, need: 'standard' },
    { id: 'wa', name: 'WhatsApp + email follow-ups', amt: 1500, need: 'standard' },
    { id: 'inv', name: 'Invoicing with UPI', amt: 500, need: 'standard' },
    { id: 'soc', name: 'Social media scheduler', amt: 700, need: 'pro' },
  ];
  const RANK = { standard: 1, pro: 2, enterprise: 3 };
  const PLAN_HINTS = {
    standard: 'Standard covers Funnels, chat widget, CRM, WhatsApp + email follow-ups and UPI invoices.',
    pro: 'Premium adds social posts and replies and 3x the AI credits.',
    enterprise: 'Agency runs 5 client workspaces under your own brand, with credits pooled.',
  };
  const rowsEl = $('calc-rows'), pickEl = $('plan-pick');
  if (rowsEl && pickEl) {
    const state = TOOLS.map((t) => ({ ...t, on: !t.soon }));
    const neededPlan = () => state.filter((t) => t.on && !t.soon).reduce((m, t) => (RANK[t.need] > RANK[m] ? t.need : m), 'standard');
    let planId = neededPlan(), manual = false, customNote = '';
    const syncPick = () => { [...pickEl.children].forEach((c, i) => c.setAttribute('aria-checked', String(paid[i].id === planId))); };
    function calc() {
      const need = neededPlan();
      if (!manual || RANK[planId] < RANK[need]) planId = need;
      syncPick();
      const live = state.filter((t) => t.on && !t.soon);
      const total = live.reduce((s, t) => s + (Number(t.amt) || 0), 0);
      const p = paid.find((x) => x.id === planId), g = withGst(p);
      $('c-tools-l').textContent = 'Separate tools (' + live.length + ')';
      $('c-tools').textContent = rs(total) + ' / month';
      $('c-plan-l').textContent = 'AIdentify ' + p.name + ', with 18% GST';
      $('c-plan').textContent = rs(g) + ' / month';
      const save = (total - g) * 12;
      $('c-save').textContent = !total ? '—' : save > 0 ? rs(save) : 'About the same';
      const noteEl = $('c-note');
      if (noteEl) noteEl.textContent = customNote || PLAN_HINTS[planId] || '';
      customNote = '';
    }
    state.forEach((t) => {
      const row = document.createElement('div'); row.className = 'crow' + (t.soon ? ' off' : '');
      const lab = document.createElement('label'); lab.className = 'nm';
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = t.on; cb.disabled = !!t.soon;
      const nm = document.createElement('span'); nm.textContent = t.name;
      lab.append(cb, nm);
      if (t.soon) { const s = document.createElement('span'); s.className = 'tag-m soon'; s.textContent = 'Coming soon'; lab.append(s); }
      const amt = document.createElement('span'); amt.className = 'amt'; amt.append('₹');
      const inp = document.createElement('input'); inp.type = 'number'; inp.min = '0'; inp.step = '100'; inp.inputMode = 'numeric'; inp.value = String(t.amt);
      inp.setAttribute('aria-label', t.name + ' monthly cost'); inp.disabled = !!t.soon; amt.append(inp);
      cb.addEventListener('change', () => { t.on = cb.checked; row.classList.toggle('off', !t.on); manual = false; calc(); });
      inp.addEventListener('input', () => { t.amt = Math.max(0, Number(inp.value) || 0); calc(); });
      row.append(lab, amt); rowsEl.appendChild(row);
    });
    paid.forEach((p) => {
      const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'radio'); b.textContent = p.name;
      b.setAttribute('aria-checked', String(p.id === planId));
      b.addEventListener('click', () => {
        if (RANK[p.id] < RANK[neededPlan()]) {
          customNote = 'Social posts and replies require Premium, so Premium stays selected.';
          calc();
          return;
        }
        planId = p.id; manual = true; calc();
      });
      pickEl.appendChild(b);
    });
    calc();
  }

  // Capabilities: filter tabs over the cards already in the page (no JS = every card shows).
  const tabEls = [...document.querySelectorAll('.tabs [role="tab"]')], capEls = [...document.querySelectorAll('#caps-grid .cap')];
  tabEls.forEach((t) => t.addEventListener('click', () => {
    tabEls.forEach((x) => x.setAttribute('aria-selected', String(x === t)));
    capEls.forEach((c) => { c.hidden = t.dataset.cat !== 'all' && c.dataset.cat !== t.dataset.cat; });
  }));

  // Who it's for: one tile per industry chip above; "Use this" fills the hero box with that example, like the chip does.
  const whoEl = $('who-tiles');
  if (whoEl) {
    const TITLES = { Clinic: 'Clinics', Salon: 'Salons & studios', Coach: 'Coaches', Broker: 'Real estate', Agency: 'Agencies' };
    EXAMPLES.filter((e) => e.chip).forEach((e) => {
      const [kind, ...rest] = e.chip.split(': '), detail = rest.join(': ');
      const b = document.createElement('button'); b.type = 'button'; b.className = 'tile';
      const h = document.createElement('b'); h.textContent = TITLES[kind] || kind;
      const d = document.createElement('span'); d.textContent = detail.charAt(0).toUpperCase() + detail.slice(1);
      const u = document.createElement('i'); u.textContent = 'Use this →';
      b.append(h, d, u);
      b.addEventListener('click', () => { useAgent(e); goToStart(); });
      whoEl.appendChild(b);
    });
  }

  // FAQ cost answer, built from the plans so it cannot drift.
  const faqPrice = $('faq-price');
  if (faqPrice) faqPrice.textContent = 'Free to start, no card needed. ' + paid.map((p) => p.name + ' is ' + p.price + ' a month').join(', ') + '. Prices do not include 18% GST. Each plan above lists its monthly AI credits.';

  // Plans animation: cards rise in when the section scrolls into view, then numbers count up. Transform/opacity only.
  const sec = $('pricing');
  if (reduce || !('IntersectionObserver' in window) || sec.getBoundingClientRect().top < window.innerHeight) return;
  sec.classList.add('anim');
  const fmt = (n) => n.toLocaleString('en-US');
  const countUp = () => {
    const nums = [...sec.querySelectorAll('.num')].map((el) => ({ el, to: Number(el.dataset.to) }));
    nums.forEach((o) => { o.el.style.minWidth = o.el.offsetWidth + 'px'; });
    const t0 = performance.now(), dur = 1100;
    const step = (now) => {
      const k = Math.min(1, (now - t0 - 250) / dur), ease = k <= 0 ? 0 : 1 - Math.pow(1 - k, 3);
      nums.forEach((o) => { o.el.textContent = fmt(Math.round(o.to * ease)); });
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  let io = null;
  const reveal = () => { if (sec.classList.contains('in')) return; if (io) io.disconnect(); sec.classList.add('in'); countUp(); setTimeout(() => sec.classList.add('done'), 1700); };
  const failSafe = setTimeout(reveal, 4000);
  io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { clearTimeout(failSafe); reveal(); } }, { threshold: 0.15 });
  io.observe(sec);
})();
