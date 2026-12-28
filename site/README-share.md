# Share links — what the site needs

The app builds the link; this repository holds the page that opens it and the SQL that makes
"opens once" real.

## Files

| File | Goes to | Why |
| --- | --- | --- |
| `site/s.html` | site root as `s.html` | serves `/s` (the site already serves `/download` without `.html`, so `cleanUrls` is on) |
| `site/assets/share.js` | `assets/share.js` | the page's logic. It must be an external file: the site's CSP has `script-src 'self'` with no `unsafe-inline` |
| `site/sql/shares.sql` | Supabase → SQL Editor | table, the two functions, cleanup job |

## Order

1. Run `site/sql/shares.sql` in the Supabase project `oduuhfeqcthfkebyuyyi`.
2. Deploy `s.html` and `assets/share.js`.
3. Only then is the app's "share" button useful. Deploying the page first is harmless: it just
   answers "اللينك مش موجود" until the table exists.

## Constraints the page already respects

- Talks only to `https://oduuhfeqcthfkebyuyyi.supabase.co` — already allowed by the site's CSP
  `connect-src`, so no header change is needed.
- No inline script and no inline event handlers (`script-src-attr 'none'`).
- No analytics, no external fonts, no CDN. Do not add the Vercel insights script to this page.
- `Referrer-Policy: no-referrer` via `<meta name="referrer">`; the key never leaves the fragment, so
  no referrer or server log can contain it.
- `noindex` — these links are not content.

## If `/s` 404s

`cleanUrls` turns `/s` into `s.html`. If the project has it off, add a rewrite in `vercel.json`:

```json
{ "rewrites": [{ "source": "/s", "destination": "/s.html" }] }
```

## Privacy page

One sentence to add to `privacy.html` and `en/privacy.html`:

> **روابط المشاركة:** لو اخترت مشاركة عنصر بلينك، الجهاز بيشفّر الحقول المختارة بمفتاح عشوائي، والمفتاح بيتحط فى جزء اللينك اللي المتصفح ما بيبعتهوش للسيرفر. سيرفرنا بيخزّن الشيفرة المشفّرة ووقت الانتهاء ومعرّف عشوائي، ووقت أول فتح. ما بنخزّنش المفتاح ولا أى نص صرى ولا معرّف مستخدم ولا عنوان IP.

> **Share links:** if you share an item as a link, the device encrypts the chosen fields with a random key, and the key sits in the part of the link a browser never sends to a server. Our server stores the ciphertext, the expiry, a random id and the time it was first opened. We store no key, no plaintext, no user id and no IP address.

## After deploying, check these four things live

```bash
# 1. the page exists and is static (200, no analytics script in the body)
curl -sS -o /dev/null -w '%{http_code}\n' https://passaura.vercel.app/s
curl -sS https://passaura.vercel.app/s | grep -c insights   # expect 0

# 2. creating and opening works (replace the values with a real link from the app)
#    open the link twice: the second time must say "اتفتح قبل كده"

# 3. a preview does not burn the link: paste it in a WhatsApp chat with yourself,
#    let the preview appear, then open it — it must still open, and opened_at must
#    still be null before you press the button.

# 4. the row holds ciphertext only
#    select id, octet_length(ct), exp, opened_at from public.shares order by created_at desc limit 3;
```

The two that cannot be checked without the live server are the WhatsApp preview and two devices
opening at the same instant. Everything else is covered by `node web_src/test/share-link.mjs`.
