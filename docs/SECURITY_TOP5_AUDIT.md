# Web-security top 5 - audit of PassAura (what was checked, what was fixed, how it was tested)

| # | Attack | Where it could hit PassAura | Result |
|---|--------|-----------------------------|--------|
| 1 | XSS | account fields, imported files, messages from the server, update notes | Only 2 `innerHTML` sites exist: one is DOMPurify-sanitized, one is a constant. Server text is rendered with `textContent`. No `eval`, `new Function`, `document.write`. **Added a strict CSP** (no inline scripts, `connect-src` = our 2 Supabase projects). Inline scripts / `onerror` / `onclick` removed. Test: whole app run under the production CSP = 0 violations. |
| 2 | SQL injection | IndexedDB / native vault (no SQL); Supabase functions | No SQL strings are built from input. All Postgres functions take typed parameters, no dynamic `EXECUTE`. Edge functions only call RPC with JSON. |
| 3 | CSRF | dashboard, Edge Functions, app | No cookie sessions anywhere: tokens travel in the `Authorization` header only, so a foreign page cannot ride a session. `publish-update` requires the admin's bearer token. |
| 4 | Clickjacking / tapjacking | dashboard page; Android screens | Dashboard refuses to run inside a frame. App pages are served with `frame-ancestors 'none'` + `X-Frame-Options: DENY`. WebView uses `setFilterTouchesWhenObscured(true)` (Android's tapjacking defence). `FLAG_SECURE` was already on. |
| 5 | IDOR | licences, devices, notifications, transfers | Every app RPC checks (code + device). A device never receives another device's / code's messages (tested), unknown devices get nothing, transfer needs a valid licence AND the 256-bit token. Admin functions check `is_license_admin()`. All tables: RLS on, no policies, no grants to `anon`/`authenticated`. |

## Extra protections added in the same pass
- Update announcements are **signed on the server** (ECDSA P-256); the app rejects unsigned/tampered ones and any link outside `passaura.vercel.app` / `inthesea.vercel.app`; it never downloads or installs by itself.
- Online transfer moved to its own project; a patched app without a valid code cannot upload or download.
- Old unlicensed transfer functions and tables were removed from the licensing project.
- Trial tables (created by the website) no longer have direct `anon`/`authenticated` table grants.

## What still depends on you
- Host the dashboard / website with these headers (Vercel `vercel.json`): `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, HSTS. A local file cannot set headers (the dashboard has its own frame guard instead).
- Turn on Supabase Auth: "Leaked password protection" and disable public sign-ups.
- Keep the signing private key and the transfer gate secret ONLY inside the deployed Edge Functions (the copies in this folder have placeholders).
