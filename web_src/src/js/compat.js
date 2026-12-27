/* ==========================================================================
   PassAura compatibility layer.

   WHY THIS FILE EXISTS
   The Android app renders its whole interface inside the device's WebView, and
   a WebView's engine version follows the phone, not the app: a device that
   never updated "Android System WebView" can sit on Chromium 62, 83 or 91 for
   years. Every modern API used by the UI has to be present or the first screen
   dies (that is exactly how `checkAuthStatus: crypto.randomUUID is not a
   function` locked people out on Android 11).

   RULES
   - Loaded FIRST, before every other script, and never deferred.
   - Written in ES5 on purpose: it must parse on the oldest engine we support.
   - Only fills gaps; it never replaces a working native implementation.
   - window.PassAuraCompat.installed lists what was filled in, so support can
     read it from a bug report ("الإصدار: ...").

   Tested on Chromium 62 / 83 / 91 / 159 (see docs/WEBVIEW_COMPAT.md).
   ========================================================================== */
(function () {
  'use strict';

  var installed = {};

  function define(obj, name, value) {
    try {
      Object.defineProperty(obj, name, { value: value, configurable: true, writable: true, enumerable: false });
    } catch (e) {
      try { obj[name] = value; } catch (e2) { /* frozen host object: nothing else to try */ }
    }
  }

  // ---- globalThis (Chromium 71) ------------------------------------------
  if (typeof globalThis === 'undefined') {
    installed.globalThis = true;
    define(window, 'globalThis', window);
  }

  var c = window.crypto || null;

  // ---- crypto.randomUUID (Chromium 92) -----------------------------------
  // RFC 4122 version 4, built from getRandomValues (Chromium 11+), so it is
  // the same quality of randomness the native function would give.
  function uuidV4() {
    var bytes = new Uint8Array(16);
    if (c && c.getRandomValues) {
      c.getRandomValues(bytes);
    } else {
      // Last resort: no WebCrypto at all (should not happen on any WebView).
      for (var j = 0; j < 16; j++) bytes[j] = Math.floor(Math.random() * 256);
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40;   // version 4
    bytes[8] = (bytes[8] & 0x3f) | 0x80;   // variant 10xx
    var hex = [];
    for (var i = 0; i < 16; i++) hex.push((bytes[i] + 0x100).toString(16).slice(1));
    return hex.slice(0, 4).join('') + '-' + hex.slice(4, 6).join('') + '-' +
           hex.slice(6, 8).join('') + '-' + hex.slice(8, 10).join('') + '-' +
           hex.slice(10, 16).join('');
  }
  if (c && typeof c.randomUUID !== 'function') {
    installed.randomUUID = true;
    define(c, 'randomUUID', uuidV4);
  }

  // ---- String.prototype.replaceAll (Chromium 85) -------------------------
  if (typeof String.prototype.replaceAll !== 'function') {
    installed.replaceAll = true;
    define(String.prototype, 'replaceAll', function (search, replacement) {
      if (Object.prototype.toString.call(search) === '[object RegExp]') {
        if (!search.global) throw new TypeError('replaceAll must be called with a global RegExp');
        return this.replace(search, replacement);
      }
      var escaped = String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return this.replace(new RegExp(escaped, 'g'), replacement);
    });
  }

  // ---- String.prototype.trimStart / trimEnd (Chromium 66) ----------------
  if (typeof String.prototype.trimStart !== 'function') {
    installed.trimStart = true;
    define(String.prototype, 'trimStart', function () { return this.replace(/^\s+/, ''); });
  }
  if (typeof String.prototype.trimEnd !== 'function') {
    installed.trimEnd = true;
    define(String.prototype, 'trimEnd', function () { return this.replace(/\s+$/, ''); });
  }

  // ---- String.prototype.at / Array.prototype.at (Chromium 92) ------------
  if (typeof String.prototype.at !== 'function') {
    installed.stringAt = true;
    define(String.prototype, 'at', function (n) {
      var i = Math.trunc(Number(n)) || 0;
      if (i < 0) i += this.length;
      return (i < 0 || i >= this.length) ? undefined : this.charAt(i);
    });
  }
  if (typeof Array.prototype.at !== 'function') {
    installed.arrayAt = true;
    define(Array.prototype, 'at', function (n) {
      var i = Math.trunc(Number(n)) || 0;
      if (i < 0) i += this.length;
      return (i < 0 || i >= this.length) ? undefined : this[i];
    });
  }

  // ---- Object.hasOwn (Chromium 93) --------------------------------------
  if (typeof Object.hasOwn !== 'function') {
    installed.objectHasOwn = true;
    define(Object, 'hasOwn', function (obj, prop) {
      return Object.prototype.hasOwnProperty.call(Object(obj), prop);
    });
  }

  // ---- Object.fromEntries (Chromium 73) ---------------------------------
  if (typeof Object.fromEntries !== 'function') {
    installed.objectFromEntries = true;
    define(Object, 'fromEntries', function (entries) {
      var out = {};
      var list = entries || [];
      for (var i = 0; i < list.length; i++) out[list[i][0]] = list[i][1];
      return out;
    });
  }

  // ---- Array.prototype.flat / flatMap (Chromium 69) ---------------------
  if (typeof Array.prototype.flat !== 'function') {
    installed.arrayFlat = true;
    define(Array.prototype, 'flat', function (depth) {
      var d = depth === undefined ? 1 : Math.trunc(Number(depth)) || 0;
      var out = [];
      (function walk(arr, level) {
        for (var i = 0; i < arr.length; i++) {
          var v = arr[i];
          if (Array.isArray(v) && level > 0) walk(v, level - 1); else out.push(v);
        }
      })(this, d);
      return out;
    });
  }
  if (typeof Array.prototype.flatMap !== 'function') {
    installed.arrayFlatMap = true;
    define(Array.prototype, 'flatMap', function (fn, thisArg) {
      return Array.prototype.concat.apply([], Array.prototype.map.call(this, fn, thisArg));
    });
  }

  // ---- Promise.prototype.finally (Chromium 63) --------------------------
  if (window.Promise && typeof Promise.prototype.finally !== 'function') {
    installed.promiseFinally = true;
    define(Promise.prototype, 'finally', function (onFinally) {
      var P = this.constructor || Promise;
      return this.then(
        function (v) { return P.resolve(onFinally && onFinally()).then(function () { return v; }); },
        function (e) { return P.resolve(onFinally && onFinally()).then(function () { throw e; }); }
      );
    });
  }

  // ---- queueMicrotask (Chromium 71) ------------------------------------
  if (typeof window.queueMicrotask !== 'function') {
    installed.queueMicrotask = true;
    window.queueMicrotask = function (fn) {
      Promise.resolve().then(fn);
    };
  }

  // ---- Element.prototype.toggleAttribute (Chromium 69) -----------------
  if (window.Element && typeof Element.prototype.toggleAttribute !== 'function') {
    installed.toggleAttribute = true;
    define(Element.prototype, 'toggleAttribute', function (name, force) {
      var has = this.hasAttribute(name);
      var want = force === undefined ? !has : !!force;
      if (want && !has) this.setAttribute(name, '');
      else if (!want && has) this.removeAttribute(name);
      return want;
    });
  }

  // ---- Element.prototype.replaceChildren (Chromium 86) -----------------
  if (window.Element && typeof Element.prototype.replaceChildren !== 'function') {
    installed.replaceChildren = true;
    define(Element.prototype, 'replaceChildren', function () {
      while (this.firstChild) this.removeChild(this.firstChild);
      for (var i = 0; i < arguments.length; i++) {
        var n = arguments[i];
        this.appendChild(typeof n === 'object' ? n : document.createTextNode(String(n)));
      }
    });
  }

  // ---- structuredClone (Chromium 98) -----------------------------------
  // The app only clones plain JSON data today; Date/Map/Set are carried over
  // so a future caller is not silently corrupted.
  if (typeof window.structuredClone !== 'function') {
    installed.structuredClone = true;
    window.structuredClone = function (value) {
      if (value === undefined || value === null || typeof value !== 'object') return value;
      if (value instanceof Date) return new Date(value.getTime());
      if (typeof Map !== 'undefined' && value instanceof Map) {
        var m = new Map();
        value.forEach(function (v, k) { m.set(window.structuredClone(k), window.structuredClone(v)); });
        return m;
      }
      if (typeof Set !== 'undefined' && value instanceof Set) {
        var s = new Set();
        value.forEach(function (v) { s.add(window.structuredClone(v)); });
        return s;
      }
      if (Array.isArray(value)) {
        var arr = [];
        for (var i = 0; i < value.length; i++) arr[i] = window.structuredClone(value[i]);
        return arr;
      }
      var obj = {};
      for (var k in value) if (Object.prototype.hasOwnProperty.call(value, k)) obj[k] = window.structuredClone(value[k]);
      return obj;
    };
  }

  // ---- AbortController / AbortSignal (Chromium 66) ---------------------
  // Used for network timeouts. Old engines cannot cancel a running fetch, so
  // the timeout simply stops being enforced there instead of throwing.
  if (typeof window.AbortController !== 'function') {
    installed.abortController = true;
    var AbortSignalShim = function () {
      this.aborted = false;
      this.onabort = null;
      this._listeners = [];
    };
    AbortSignalShim.prototype.addEventListener = function (type, fn) {
      if (type === 'abort' && typeof fn === 'function') this._listeners.push(fn);
    };
    AbortSignalShim.prototype.removeEventListener = function (type, fn) {
      if (type !== 'abort') return;
      var i = this._listeners.indexOf(fn);
      if (i >= 0) this._listeners.splice(i, 1);
    };
    var AbortControllerShim = function () { this.signal = new AbortSignalShim(); };
    AbortControllerShim.prototype.abort = function () {
      var sig = this.signal;
      if (sig.aborted) return;
      sig.aborted = true;
      var ev = { type: 'abort', target: sig };
      if (typeof sig.onabort === 'function') { try { sig.onabort(ev); } catch (e) {} }
      for (var i = 0; i < sig._listeners.length; i++) { try { sig._listeners[i](ev); } catch (e2) {} }
    };
    window.AbortSignal = window.AbortSignal || AbortSignalShim;
    window.AbortController = AbortControllerShim;
  }

  // ---- navigator.clipboard (Chromium 66) --------------------------------
  // Copying a password is a core feature. Without this, the copy button did
  // nothing at all on an old WebView.
  if (navigator && !navigator.clipboard) {
    installed.clipboard = true;
    var legacyCopy = function (text) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:-1000px;left:-1000px;opacity:0';
      document.body.appendChild(ta);
      var ok = false;
      try {
        ta.select();
        if (ta.setSelectionRange) ta.setSelectionRange(0, ta.value.length);
        ok = document.execCommand('copy');
      } catch (e) {
        ok = false;
      }
      document.body.removeChild(ta);
      return ok;
    };
    var clipboardShim = {
      writeText: function (text) {
        return new Promise(function (resolve, reject) {
          if (legacyCopy(String(text == null ? '' : text))) resolve(); else reject(new Error('clipboard-unavailable'));
        });
      },
      readText: function () {
        // No way to read the clipboard back on these engines. SecureClipboard
        // treats a failed read as "cannot verify, do not touch it".
        return Promise.reject(new Error('clipboard-read-unsupported'));
      }
    };
    try {
      Object.defineProperty(navigator, 'clipboard', { value: clipboardShim, configurable: true });
    } catch (e) {
      try { navigator.clipboard = clipboardShim; } catch (e2) {}
    }
  }

  // ---- visible for support ---------------------------------------------
  window.PassAuraCompat = {
    version: 1,
    installed: installed,
    report: function () {
      var names = [];
      for (var k in installed) if (Object.prototype.hasOwnProperty.call(installed, k)) names.push(k);
      return 'compat=' + (names.length ? names.join(',') : 'none') + ' ua=' + navigator.userAgent;
    }
  };
})();
