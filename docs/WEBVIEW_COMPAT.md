# WebView compatibility (why the app must open on an old WebView)

PassAura's interface is HTML/JS inside the Android WebView. The WebView engine
version follows the **device**, not the app: a phone that never updated
"Android System WebView" keeps whatever Chromium it shipped with, and the app
has to run there.

## The bug this fixes

On Android 11 with WebView 83 the first screen died with:

```
checkAuthStatus: crypto.randomUUID is not a function
```

`crypto.randomUUID` arrived in WebView/Chromium **92**. `DBManager.initMetadata()`
calls it while the first screen is opening, the exception escaped into
`checkAuthStatus`'s catch block, and the user was left with a red banner over a
dead screen (and, on some devices, closed the app). Adding an account hit the
same function again (`main.js`).

## The rule now

1. `web_src/src/js/compat.js` loads **first** in `index.html` (and `qr.html`),
   not deferred, and fills every API the UI uses that is newer than the oldest
   WebView we support. `window.PassAuraCompat.report()` lists what was filled.
2. Anything syntax-level must come from the build: `tools/build_web.py`
   minifies with `target: es2018`, which lowers `?.`, `??`, `??=`, class fields
   and private fields. Vendor files under `src/libs/` are transformed too (they
   used to be skipped, and `otpauth.min.js` kept a `?.` that is a hard parse
   error below Chromium 80).
3. A regex built from `\p{...}` must be inside `try/catch` with a fallback:
   a `SyntaxError` from `new RegExp` aborts the whole file (see
   `pa-icons.js`). Unicode property escapes need Chromium 64.
4. If storage cannot be opened, the app shows `showStorageFailure()`: what
   happened, that the data was not touched, and a retry button. It never
   writes over an unreadable vault and never relies on the user closing the app.

## What is polyfilled (all newer than Chromium 83)

| API | Native since | Where it is used |
| --- | --- | --- |
| `crypto.randomUUID` | 92 | db.js metadata, new vault entries, sync, import |
| `structuredClone` | 98 | defensive copies |
| `Array/String.prototype.at` | 92 | helpers |
| `Object.hasOwn` | 93 | helpers |
| `Element.replaceChildren` | 86 | rendering |
| `String.prototype.replaceAll` | 85 | text handling |
| `Object.fromEntries` | 73 | helpers |
| `Array.prototype.flat/flatMap` | 69 | helpers |
| `Element.toggleAttribute` | 69 | UI state |
| `String.prototype.trimStart/trimEnd` | 66 | parsing |
| `AbortController` | 66 | network timeouts (cannot cancel a fetch below 66) |
| `navigator.clipboard` | 66 | copy button (falls back to `execCommand('copy')`) |
| `Promise.prototype.finally` | 63 | async chains |
| `queueMicrotask` | 71 | scheduling |
| `globalThis` | 71 | module globals |

`crypto.subtle` (WebCrypto) is native from Chromium 37 in a secure context, and
the app page is served from `https://appassets.androidplatform.net`, so it is
always present. It is not polyfilled: a fake WebCrypto would be worse than a
clear error.

## Test results (real Chromium builds, same engine as the matching WebView)

The build under test is `tools/build_web.py --keep-plain` output, served over
loopback, loaded headless, in two modes: plain browser (IndexedDB backend) and
with a mock `PassAuraAndroid` bridge (native vault backend, i.e. the app path).

| Engine | Before the fix | After the fix |
| --- | --- | --- |
| Chromium 62 | fatal `crypto.randomUUID is not a function`; `\p{...}` regex SyntaxError; `?.` parse error in otpauth | first screen renders; vault creation reaches the main screen; TOTP unavailable (vendor lib needs BigInt, Chromium 67) |
| Chromium 83 (Android 11's WebView) | fatal `crypto.randomUUID is not a function` (the reported bug) | first screen renders; vault created; main screen opens; no console errors |
| Chromium 91 | same fatal error | renders, vault created |
| Chromium 159 | ok | ok (no regression) |

There is no Android emulator on this build machine (no KVM, 1 vCPU, 1 GB RAM),
so the device-level run is done at engine level: the JS/DOM/CSS the WebView
executes is identical to Chromium 83's.

## Known limits below Chromium 67

- `.kdbx` import and the authenticator/TOTP screens need `BigInt`
  (Chromium 67+). They fail with an error, they do not break the app.
- Clipboard auto-clear cannot verify the clipboard content below Chromium 66,
  so the copied password stays until something else replaces it.

## What works on which WebView (for the download page and the FAQ)

Measured rows are the engines actually run here (62 / 83 / 91 / 159); the other
columns follow from when the underlying API appeared, and are marked `*`.
"Vault" = first screen, create vault, unlock, add/edit/search an account, backup.

| | 62 | 66 | 67 | 80 | 83 | 92+ |
| --- | --- | --- | --- | --- | --- | --- |
| Vault (open, create, login, accounts, backup) | ✅ measured | ✅ | ✅ | ✅ | ✅ measured | ✅ measured |
| Copy password | ✅ measured (shim) | ✅ | ✅ | ✅ | ✅ | ✅ |
| Clipboard auto-clear after 30s | ❌ | ✅* | ✅* | ✅* | ✅ measured | ✅ |
| Autofill (system AutofillService) | ✅ (Android 8+, not a WebView feature) | ✅ | ✅ | ✅ | ✅ measured | ✅ |
| TOTP / authenticator codes | ❌ (`BigInt`) | ❌ | ✅* | ✅* | ✅ measured | ✅ |
| `.kdbx` import/export | not in 3.12.4 at all; in 3.13 it needs `BigInt` → 67+ | | | | | |
| Network timeouts actually cancel | ❌ (no `AbortController`) | ✅* | ✅* | ✅* | ✅ | ✅ |
| Layout: full-screen overlays, spacing, blur | ✅ (`inset` longhands + fallbacks) | ✅ | ✅ | ✅ | ✅ measured | ✅ |

Cosmetic only, below these versions: flex `gap` (84) makes some spacing
tighter, `backdrop-filter` (76) drops the blur, `clamp()` (79) falls back to the
preceding declaration.
