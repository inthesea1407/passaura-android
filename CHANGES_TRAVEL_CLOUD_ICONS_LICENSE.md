# PassAura V3.12 (234) — Travel Mode cloud archive, bundled brand icons, licence "used" record, new dashboard

## 1) Travel Mode ↔ encrypted cloud archive (Supabase)
* New choice when turning Travel Mode on: **☁️ cloud archive (recommended)** or 📱 local archive (old behaviour, unchanged).
* Cloud mode works like 1Password: the hidden accounts are encrypted ON THE DEVICE (Argon2id + AES-256-GCM, keyed by the master
  password), uploaded, **downloaded again and decrypted as a check**, and only then removed from the device. No ciphertext of the hidden
  accounts stays on the phone. Turning the mode off downloads the archive, writes every account back, verifies each one, then deletes the cloud copy.
* Optional encrypted recovery file (.pasync) can be saved at activation (extra backup, same ciphertext).
* "Restore the cloud archive to this device" button appears when a cloud archive exists but this device has no Travel Mode record (new phone / reinstall).
* Safety: failures never delete local data; an interrupted activation is finished by recovery; an interrupted restore can be resumed;
  an archive can't be overwritten by another one (409); the master password can't be changed while Travel Mode is on (the archive is sealed with it).
* Fully bilingual (Arabic / English), including the "safe for travel" checkbox and every message.
* **Server steps (once, in the TRANSFER project `qdjwtcvnixlhjchddeva`)**
  1. SQL Editor → run `supabase_travel_archive.sql`.
  2. Redeploy the Edge Function `transfer-api` from `supabase/functions/transfer-api/index.ts`
     (keep the real GATE secret value that your deployed version already uses — the file contains the placeholder).

## 2) Brand icons — all local
* Added 11 brands with icon + website + Android package names: Supabase, Netlify, Xiaomi (Mi), Etisalat, Vodafone, Samsung, Microsoft, X (Twitter), Fortnite, KineMaster, CapCut.
  Amazon and Pinterest icons were replaced with the supplied logos. (Samsung Wallet no longer steals every samsung.com account.)
* Icon lookup is 100 % local now: **no request to Google favicons or any server** (it used to leak the domains of your accounts on the web build).
  Order: Android package (also read from a Play Store link) → website (walks up sub-domains) → name/aliases (Arabic + English) → generated coloured tile with initials.

## 3) Licence code "used" record (server)
* Run `supabase_license_usage.sql` once in the LICENCING project (`oduuhfeqcthfkebyuyyi`). It does not replace any existing function.
* `first_used_at` is set at the first activation and never cleared (deleting a device from the dashboard does not make the code "unused").
* When a phone registered under code A activates code B, both codes get an event (`device_switched_away` / `device_switched_in`) and A keeps the device.
* The "change code" screen in the app now says that the old code stays registered.

## 4) New admin dashboard (`admin/license-dashboard.html`)
* Cleaner design, sections as tabs (Codes · Commands · Coins · Notifications · Releases), sticky header, login help.
* Each code shows **✔ used / not used**, first use, registrations count, "changed code ×n"; filters (used / unused / disabled / changed code); 🧾 Log button per code.
* Works before the SQL is applied too (the log button then tells you to run the SQL).
