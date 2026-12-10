# PassAura licensing - setup (3 steps)

What it does
- You create activation codes from a dashboard. Each code has: max devices, offline grace days (0 = no limit), optional expiry.
- The app asks for the code once, binds it to the device, then keeps working offline (until the grace period you set).
- Disable a code / block a device / code expires  ->  the app switches to EXPORT-ONLY mode
  (the user can still open, view and export; add / edit / delete / import / change master password are blocked).
- Codes are stored hashed on the server. The plain code is shown once, when you create it.

1) Database  -  DONE. Project "PassAura" (ref oduuhfeqcthfkebyuyyi, org "Passaura", free plan, eu-central-1)
   already has: secure transfer + hardening + licensing, tested on the real database, security advisors reviewed.
   The app, the license client and the dashboard all point to this project now.
   The SQL files in this folder are the same ones that were applied (kept for reference / re-creating the project).

2) Admin account  -  the only manual step left
   - Supabase Dashboard > Authentication > Users > Add user (your e-mail + strong password, auto-confirm).
   - Authentication > Providers > Email > turn OFF "Allow new users to sign up".
   - Register yourself as admin (SQL Editor), or send the e-mail to Claude to do it:
       insert into public.license_admins (user_id) select id from auth.users where email = 'you@example.com';

3) Dashboard  -  open `admin/license-dashboard.html` (a single file; works from your phone or PC) and log in.
   Host it privately if you want a link (Netlify / Vercel with password protection). It is NOT part of the APK.

App build
- `web_src/src/js/license.js`: `ENFORCED = true`. Set it to false for builds that must not ask for activation
  (e.g. a buyer's own copy of the source). Then: `python3 tools/build_web.py` and rebuild the APK.
- Existing users see the activation screen on first launch; "Open in export-only mode" lets them reach their data.

Limits (be aware)
- The device id is random per install: after uninstalling, the old device still holds a slot until you delete it in the dashboard.
- The offline grace uses the phone clock; moving the clock back is detected and forces an online check.
- Native Autofill "save login" is not blocked in export-only mode (only the app screens are).
- The SQL was tested on the real project (rolled-back test run). The app <-> Supabase HTTP calls were tested against a fake server only.
- Keys: the app uses the project's publishable key (public by design). Never put a secret / service_role key in the app or dashboard.
