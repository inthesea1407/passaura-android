# PassAura Secure Transfer

Implemented in this build:

- Local vault remains the source of truth.
- Secure transfer package is encrypted locally with a user-selected transfer password.
- Argon2id + HKDF-SHA256 + AES-256-GCM.
- Transfer password is never sent to Supabase.
- Supabase receives only the encrypted package and a random 32-byte URL-safe token.
- Transfer link: `https://passaura.vercel.app/?transfer=<token>`.
- Recovery accepts the full link or the token.
- The package is decrypted locally before it is consumed/deleted.
- After successful local merge, `consume_secure_transfer()` deletes it from Supabase.
- Expired transfers are automatically deleted by pg_cron after one hour (cleanup runs every 5 minutes).
- Wrong transfer password does not delete the server copy.
- Existing `attachments` arrays are serialized into the encrypted package when their data/dataUrl/blob is available.
- Fixed sync package version mismatch (export/import both use version 2).

Run `supabase_secure_transfer.sql` in Supabase SQL Editor before using the online transfer buttons.
