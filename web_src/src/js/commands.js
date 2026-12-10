/* Signed admin commands. The dashboard signs each command with a private ECDSA P-256 key; this file only accepts
 * commands whose signature verifies against PUBLIC_KEY, that have not expired, were not run before, and match this
 * device's edition. Only the actions listed in HANDLERS exist: there is NO way to run arbitrary code from a command.
 */
(function () {
  'use strict';
  var PUBLIC_KEY = {"key_ops":["verify"],"ext":true,"kty":"EC","x":"EKuMmRqmBqFXFNKerQ26ZVvdLRR5otqBiLjN1L8ryb0","y":"OhaRhffO2ZEjU9GvqVJxlxrB57B8o2uKM9_1IB_ziDE","crv":"P-256"};
  var SEEN_KEY = 'passaura_cmd_seen';
  var HANDLERS = {
    message: function (p) { showMessage(String(p.title || '').slice(0, 80), String(p.body || '').slice(0, 600)); },
    lock: function () { location.reload(); },
    reload: function () { location.reload(); },
    clear_clipboard: function () { try { navigator.clipboard.writeText(''); } catch (_) { } }
  };
  function b64u(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; var b = atob(s), a = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
  var keyP = null;
  function key() { return keyP || (keyP = crypto.subtle.importKey('jwk', PUBLIC_KEY, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])); }
  async function verify(payload, sig) {
    try { return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await key(), b64u(sig), new TextEncoder().encode(payload)); } catch (_) { return false; }
  }
  function seen() { try { return JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); } catch (_) { return []; } }
  function markSeen(id) { var s = seen(); s.push(id); try { localStorage.setItem(SEEN_KEY, JSON.stringify(s.slice(-200))); } catch (_) { } }
  function showMessage(title, body) {
    var o = document.createElement('div');
    o.style.cssText = 'position:fixed;inset:0;z-index:99998;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:24px';
    var c = document.createElement('div'); c.style.cssText = 'background:#fff;color:#111;border-radius:20px;padding:20px;max-width:420px;width:100%;text-align:center;font-family:inherit';
    var h = document.createElement('h3'); h.textContent = title || 'PassAura'; var p = document.createElement('p'); p.textContent = body; p.style.whiteSpace = 'pre-wrap';
    var b = document.createElement('button'); b.type = 'button'; b.textContent = 'حسنًا'; b.style.cssText = 'padding:10px 28px;border-radius:12px;border:0;background:#1F51AE;color:#fff;font-size:16px';
    b.addEventListener('click', function () { o.remove(); }); c.append(h, p, b); o.appendChild(c); document.body.appendChild(o);
  }
  async function poll() {
    var L = window.PassAuraLicense; if (!L || !L.credentials) return; var c = L.credentials(); if (!c) return;
    var list; try { list = await L.rpc('app_pull_commands', { p_code: c.code, p_device_id: c.deviceId }); } catch (_) { return; }
    if (!Array.isArray(list)) return;
    for (var i = 0; i < list.length; i++) {
      var row = list[i], ok = false;
      try {
        if (seen().indexOf(row.id) < 0 && await verify(row.payload, row.signature)) {
          var p = JSON.parse(row.payload), ed = window.PassAuraEdition && PassAuraEdition.current();
          if (p.id === row.id && p.exp > Date.now() && (!p.ed || p.ed === ed) && HANDLERS.hasOwnProperty(p.type)) { markSeen(row.id); ok = true; HANDLERS[p.type](p.params || {}); }
        }
      } catch (_) { }
      try { if (ok || seen().indexOf(row.id) >= 0) await L.rpc('app_ack_command', { p_code: c.code, p_device_id: c.deviceId, p_id: row.id }); } catch (_) { }
    }
  }
  function init() { setTimeout(poll, 4000); setInterval(poll, 3 * 60 * 1000); document.addEventListener('visibilitychange', function () { if (!document.hidden) poll(); }); }
  window.PassAuraCommands = { poll: poll };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
