# PassAura 3.12.1 (versionCode 240)

- **No ads.** The Google Mobile Ads SDK (`play-services-ads`), `AdManager`, `AdConfig`, the banner strip in
  `MainActivity`, the interstitial and the rewarded format are removed, together with the
  `com.google.android.gms.permission.AD_ID` permission and the AdMob application-id meta-data.
- **No coins.** The coin system (`coins.js`, the coin sheet, the coin card in Settings, the server-side
  `coin_earn` / `coin_spend` / `coin_request` / `coin_gift` calls and the anonymous `free_register` call) is gone.
  Nothing is unlocked by watching an ad any more.
- **Coins became editions.** Cookie browser, developer tools, change icon, the vault-wide breach scan and
  50 link checks a month are part of **Plus**; cloud sync, the AI generator, the 3D vault, travel mode and
  unlimited link checks stay **Premium**. **Free** keeps autofill, 100 items and **2 link checks a day**.
- **Link-check allowance** is counted on the device (`link-quota.js`), so the checker still works offline.
- The privacy page, the edition picker and the in-app strings no longer mention ads, coins or an advertising ID.
- Dependencies are now `androidx.autofill:autofill` only. No Play services, Firebase, Crashlytics or analytics.

`app/src/main/assets/pa.dat` was rebuilt with `python3 tools/build_web.py --no-minify --keep-plain`, so the
encrypted UI pack matches `web_src/`.
