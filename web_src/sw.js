const CACHE_NAME = 'passaura-enterprise-v6.3';
// Relative (not root-absolute) paths on purpose: every other reference in
// this project (index.html's own <script>/<link> tags) resolves relative to
// the app's own folder, not the domain root. Root-absolute paths like
// '/index.html' only work if PassAura is served at the domain root; deployed
// under any subpath (e.g. https://host/passaura/) they 404, which makes
// cache.addAll() reject and the whole service worker install fail silently.
const ASSETS = ['./src/js/page-analyzer.js', './src/js/import-1password.js', './src/js/read-more.js', './src/js/form-layout.js', './src/js/easter-link.js', './icons/easter-think.png', './src/js/nav-glide.js', './src/js/keyboard-guard.js', './src/js/privacy-page.js', './src/js/secure-send.js', './src/js/pa-lock-scene.js', './logo.svg', './', './index.html', './manifest.json', './logo.png', './src/css/style.css', './src/js/main.js', './src/js/phishing-check.js', './src/js/url-scanner.js', './src/js/license.js', './src/js/sync.js', './src/js/passkeys.js', './src/js/qr.js', './src/js/settings-screens.js', './src/js/crypto.js', './src/js/crypto-worker.js', './src/js/db.js', './src/js/audit.js', './src/js/generator.js', './src/js/passphrase.js', './src/js/totp.js', './src/js/webauthn.js', './src/js/clipboard.js', './src/js/android-bridge.js', './src/js/device-profile.js', './src/js/liquid-glass.js', './src/js/ios-glass.js', './src/js/i18n.js', './src/js/online.js', './src/js/extras.js', './src/js/extras2.js', './src/js/app-catalog.js', './src/libs/otpauth.min.js', './src/libs/argon2-bundled.min.js', './src/libs/dompurify.min.js', './src/js/authenticator.js'];

self.addEventListener('install', (e) => {
    e.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
    e.waitUntil(caches.keys().then((cacheNames) => Promise.all(cacheNames.map((cache) => cache !== CACHE_NAME ? caches.delete(cache) : null))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
    if (e.request.url.includes('api.pwnedpasswords.com')) return;
    if (e.request.method !== 'GET') return;
    // Network-first: always prefer the freshest code when online (critical for
    // a security-sensitive app — never silently keep running stale/patched-out
    // JS). Cache is only a fallback for offline use.
    e.respondWith(
        fetch(e.request)
            .then((response) => {
                const copy = response.clone();
                caches.open(CACHE_NAME).then((cache) => cache.put(e.request, copy));
                return response;
            })
            .catch(() => caches.match(e.request))
    );
});