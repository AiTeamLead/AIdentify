// FUN-1: the one line an owner pastes on their own website (served at /funnel.js):
//   <script src="https://<app>/funnel.js" data-funnel="<code>" data-mode="popup|button|inline"></script>
// Optional: data-delay="5" (popup, seconds), data-exit="1" (also open when the visitor is leaving), data-label="Text".
// The form itself runs in an iframe on our origin; this file only shows and hides it.
(function () {
  var me = document.currentScript;
  if (!me) return;
  var code = me.getAttribute('data-funnel') || '';
  if (!/^[a-f0-9]{10}$/.test(code)) return;
  var origin = new URL(me.src).origin, mode = me.getAttribute('data-mode') || 'popup';
  var store = function (k, v) { try { if (v === undefined) return localStorage.getItem('aidf_' + code + k); localStorage.setItem('aidf_' + code + k, v); } catch (e) { return null; } };
  var variant = store('v');
  if (variant !== 'A' && variant !== 'B') { variant = Math.random() < 0.5 ? 'A' : 'B'; store('v', variant); }
  var campaign = new URLSearchParams(location.search).get('utm_campaign') || '';
  var src = origin + '/f/' + code + '?embed=1&v=' + variant + (campaign ? '&utm_campaign=' + encodeURIComponent(campaign) : '');
  var frames = [], overlay = null;

  // the iframe is made only when the form is shown, so a view means somebody could see it
  function frame(css) {
    var f = document.createElement('iframe');
    f.src = src; f.title = 'Sign-up form'; f.style.cssText = 'border:0;width:100%;background:#f7f5f2;' + css;
    frames.push(f);
    return f;
  }
  function close() { if (overlay) { overlay.remove(); overlay = null; store('closed', String(Date.now())); } }
  function open() {
    if (overlay) return;
    overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgba(10,10,12,.6);display:flex;align-items:center;justify-content:center;padding:12px';
    var box = document.createElement('div');
    box.style.cssText = 'position:relative;width:100%;max-width:520px;height:min(680px,92vh);border-radius:16px;overflow:hidden';
    var x = document.createElement('button');
    x.type = 'button'; x.textContent = '×'; x.setAttribute('aria-label', 'Close');
    x.style.cssText = 'position:absolute;top:8px;right:8px;width:34px;height:34px;border:0;border-radius:50%;background:#161514;color:#fff;font-size:20px;line-height:1;cursor:pointer';
    x.onclick = close;
    overlay.onclick = function (e) { if (e.target === overlay) close(); };
    box.appendChild(frame('height:100%')); box.appendChild(x); overlay.appendChild(box); document.body.appendChild(overlay);
  }
  window.addEventListener('message', function (e) {
    var d = e.data;
    if (e.origin !== origin || !d || d.code !== code || !frames.some(function (f) { return f.contentWindow === e.source; })) return;
    if (d.aidentifyFunnel === 'done') store('done', '1');
    if (d.aidentifyFunnel === 'close') close();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });

  function start() {
    if (mode === 'inline') { me.parentNode.insertBefore(frame('height:720px;border-radius:16px'), me); return; }
    if (mode === 'button') {
      var b = document.createElement('button');
      b.type = 'button'; b.textContent = me.getAttribute('data-label') || 'Contact us';
      b.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483646;border:0;border-radius:999px;background:#c2540a;color:#fff;font:600 15px system-ui,sans-serif;padding:14px 20px;box-shadow:0 6px 20px rgba(0,0,0,.25);cursor:pointer';
      b.onclick = open;
      document.body.appendChild(b);
      return;
    }
    if (store('done')) return;
    var day = 864e5, shown = Date.now() - Number(store('closed') || 0) < day;
    var once = function () { if (!shown && !store('done')) { shown = true; open(); } };
    if (me.getAttribute('data-exit') === '1') {
      // desktop: the pointer leaves through the top. Phones have no pointer, so: scrolled far down, or 30 seconds.
      document.addEventListener('mouseout', function (e) { if (!e.relatedTarget && e.clientY <= 0) once(); });
      if (window.matchMedia('(pointer: coarse)').matches) {
        setTimeout(once, 30000);
        window.addEventListener('scroll', function () { if (window.scrollY + window.innerHeight > document.body.scrollHeight * 0.7) once(); }, { passive: true });
      }
    } else setTimeout(once, Math.max(0, Number(me.getAttribute('data-delay') || 5)) * 1000);
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
