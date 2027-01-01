# WebView bridge audit (P1) - 1 Jan 2027

Scope: the `PassAuraAndroid` bridge (`bridge/PassAuraBridge.java`, 90 `@JavascriptInterface`
methods) and the WebView that hosts it (`MainActivity`). Written before changing anything, so the
next step is a list of facts with file and line, not a plan invented from memory.

## What is already hardened (checked, not assumed)

| Control | Where | State |
| --- | --- | --- |
| UI served from a fixed local origin (`https://appassets.androidplatform.net`) | `MainActivity:314` | ok |
| Main-frame navigation to anything else refused | `MainActivity:174-178` | ok |
| Every subresource served from the packed UI; one allowlisted HTTPS transfer call | `MainActivity:117-121`, `isAllowedTransferRequest` at 396 | ok (host + exact path + https + port 443) |
| File and content access off, universal access off | `MainActivity:106-109` | ok |
| Mixed content never; safe browsing on; WebView debugging off | `MainActivity:112-114` | ok |
| CSP on every asset (not only the site) | `loadAsset` -> `WebHeaders.secure()` at `MainActivity:427` | ok: `script-src 'self' 'wasm-unsafe-eval'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`, `frame-ancestors 'none'` |
| Screenshots blocked; taps under overlays ignored | `MainActivity:95,99` | ok |
| Backup file names cannot escape their directory | `resolveBackup` canonical-parent check, `PassAuraBridge:760-774` | ok |
| Vault handed to JS only as the master-encrypted container | `getVault` -> `readVaultForWebStrict` | ok |

## Gaps found (the P1 work)

1. **The bridge trusts whoever calls it.** `addJavascriptInterface` exposes all 90 methods to every
   frame of the WebView, and no method checks who is calling. Today the only thing between a script
   and `getVault` / `saveVault` / `exportPax` / `transferSendPasswords` is the fact that the page is
   local. One XSS in rendered account data, one regression that loads remote content, and the bridge
   is the whole vault. Fix: hold the `WebView` in the bridge and add one guard (app origin, expected
   path) used by every method, plus an "unlocked" requirement on the credential-bearing ones.
2. **`frame-src` is not set explicitly.** It falls back to `default-src 'self'`, so same-origin
   frames only - but the bridge is inherited by frames. Set `frame-src 'none'` so a frame can never
   exist in the first place.
3. **`setAutofillMirrorKey` (added today) accepts a 32-byte key from JS.** It only works when the
   mirror can be opened right now (device authentication), which is the important part, but it
   should also require an open Autofill session, so a stray script cannot attach a wrap it knows.
4. **`openUpdateUrl` accepts any HTTPS host that contains a dot.** The update flow only needs the
   project's own hosts; an allowlist would stop a script from opening a browser at an attacker URL.
5. **`transferSendPasswords` writes a plaintext CSV into the cache** before handing it to
   `TransferActivity` (`PassAuraBridge:262-272`). It is deleted after sending and "delete all data"
   clears the cache, but a crash between the two leaves plaintext behind. Fix: sweep
   `pa_send_pw_*.tmp` at startup and on transfer cancel.
6. **Clipboard**: two methods write secrets to the clipboard (`PassAuraBridge:634,647`); confirm
   the auto-clear timer covers both and that nothing reads the clipboard back into JS.

## Order of work

1. Bridge caller guard + `frame-src 'none'` (biggest reduction for the least code).
2. Gate `setAutofillMirrorKey` on an open Autofill session.
3. Update-host allowlist, transfer temp sweep.
4. Tests: a JVM test for the URL predicate of the guard (pure function), and a device checklist for
   the rest (the bridge itself cannot be exercised without a WebView).

Nothing in this document has been changed yet; items 1-4 are the P1 batch.
