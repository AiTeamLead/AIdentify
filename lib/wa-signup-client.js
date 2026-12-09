// Browser side of WhatsApp Embedded Signup (served at /wa-signup.js, loaded by clinic.html and index.html).
// WASignup.run({ app_id, config_id }) opens Meta's popup and resolves { code, phone_number_id, waba_id, coexistence }.
// The page then posts that to /api/channels/whatsapp/embedded. No id or token is ever typed by the owner.
(function () {
  var fbReady = null;
  function loadFb(appId) {
    if (fbReady) return fbReady;
    fbReady = new Promise(function (resolve, reject) {
      window.fbAsyncInit = function () { window.FB.init({ appId: appId, autoLogAppEvents: true, xfbml: false, version: 'v21.0' }); resolve(); };
      var s = document.createElement('script');
      s.src = 'https://connect.facebook.net/en_US/sdk.js'; s.async = true; s.defer = true; s.crossOrigin = 'anonymous';
      s.onerror = function () { fbReady = null; reject(new Error('Could not load Facebook. Check your connection or ad blocker, then try again.')); };
      document.head.appendChild(s);
    });
    return fbReady;
  }
  function fromFacebook(origin) { try { return /(^|\.)facebook\.com$/.test(new URL(origin).hostname); } catch (e) { return false; } }
  function run(emb) {
    if (!emb || !emb.enabled || !emb.app_id || !emb.config_id) return Promise.reject(new Error('WhatsApp sign-up is not set up on this server.'));
    return loadFb(emb.app_id).then(function () {
      return new Promise(function (resolve, reject) {
        var info = null, code = '', done = false;
        function stop() { done = true; window.removeEventListener('message', onMsg); }
        function finish() { if (done || !info || !code) return; stop(); resolve({ code: code, phone_number_id: info.phone_number_id, waba_id: info.waba_id, coexistence: !!info.coexistence }); }
        function onMsg(ev) {
          if (!fromFacebook(ev.origin)) return;
          var d = ev.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { return; } }
          if (!d || d.type !== 'WA_EMBEDDED_SIGNUP') return;
          if (d.event === 'FINISH' || d.event === 'FINISH_ONLY_WABA' || d.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING') { info = Object.assign({}, d.data, { coexistence: d.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING' }); finish(); }
          else if (d.event === 'CANCEL' && !done) { stop(); reject(new Error('WhatsApp sign-up was cancelled.')); }
        }
        window.addEventListener('message', onMsg);
        window.FB.login(function (r) {
          if (r && r.authResponse && r.authResponse.code) { code = r.authResponse.code; finish(); }
          else if (!done) { stop(); reject(new Error('WhatsApp sign-up was cancelled.')); }
        }, { config_id: emb.config_id, response_type: 'code', override_default_response_type: true, extras: { setup: {}, featureType: '', sessionInfoVersion: '3' } });
      });
    });
  }
  window.WASignup = { run: run };
})();
