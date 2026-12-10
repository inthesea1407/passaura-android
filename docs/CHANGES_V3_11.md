# PassAura V3.11 - what changed

Done and tested (web layer on the packed + minified build, under the production CSP; Android code syntax-checked only):
- Full account page + password generator inside the add form (a strong password is suggested for new accounts)
- Decoy vault mirrors the real accounts with fixed fake passwords / 2FA secrets
- Notification centre (repeated passwords, long absence, admin messages) + Android notifications when the app is closed
- Auto-save of NEW logins through Autofill (setting), "saved from" recorded on every account
- 23 bundled brand icons with websites and Android package names
- Online transfer in its own Supabase project, only through a licence-checking Edge Function; Drive removed
- Signed update announcements (optional / mandatory); mandatory = export-only mode, never a lock-out
- Home-screen widget (numbers only) + vault-wide breach scan (k-anonymity)
- Strict CSP, tapjacking filter, clickjacking guard, security headers (see docs/SECURITY_TOP5_AUDIT.md)
- Dashboard: notifications to all / one code / chosen devices, add device, phone numbers, update announcements
- Contact links card, 7-day trial button on the activation screen

NOT done yet:
- Website cookies vault (open sites already logged in / clear cookies)
- Custom folders, structured payment cards, advanced TOTP options (digits/period/algorithm), haptics
- About & Build page, one-hand mode, Passkeys report, data-transparency report (from Notes_261022)
- On-device AI model runtime files (vendor/ort) and the real-device tests listed in LICENSING.md
