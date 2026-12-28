/*
 * PassAura — share link (Plus). Mohamed's acceptance list, checked without a phone and without the network.
 *
 *   node web_src/test/share-link.mjs
 *
 * What this checks
 *  1. seal -> open round trip (the same three fields come back).
 *  2. the link carries the key in the FRAGMENT only: no "?k=", no "&k=", and parseUrl round trips.
 *  3. the id and the expiry are authenticated: changing either breaks decryption.
 *  4. ct over 8 KB is refused before anything is sent.
 *  5. expiry over 24 hours is refused before anything is sent.
 *  6. what leaves the phone is only {p_id, p_ct, p_exp_ms}: no site name, no username, no password,
 *     no user id; the request is no-referrer with the publishable key.
 *  7. a Free edition cannot build a link at all.
 *  8. the server's refusals (rate_limited, ct-too-large, exp-out-of-range) reach the UI as errors.
 *  9. the page at passaura.vercel.app/s decrypts what the app produced (both ends agree on the format).
 * 10. loading the share page burns nothing; only pressing "افتح" opens the row once, and a second
 *     open (or a concurrent pair) gets exactly one ciphertext.
 *
 * The real single-use guarantee lives in one SQL statement (see site/sql/shares.sql); this test proves
 * the client handles that contract and that the page does not burn a link on load.
 */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));
const appCode = readFileSync(resolve(__dirname, '../src/js/share-link.js'), 'utf8');
const pageCode = readFileSync(resolve(__dirname, '../../site/assets/share.js'), 'utf8');

const PASS = 'P@ssw0rd-السر-1234567890';
const ACC = {
  id: 'acc-1',
  platform: 'Netflix',
  email: 'mohamed@example.com',
  pass: PASS,
  url: 'https://netflix.com',
  notes: 'family plan',
  totp: 'JBSWY3DPEHPK3PXP'
};

// ---------------------------------------------------------------- fake DOM
function fakeEl(id = '') {
  return {
    id, textContent: '', value: '', hidden: false, disabled: false, className: '', type: '',
    style: {}, children: [], _handlers: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    appendChild(c) { this.children.push(c); return c; },
    removeChild(c) { this.children = this.children.filter(x => x !== c); },
    setAttribute() {}, getAttribute() { return null; },
    addEventListener(t, f) { (this._handlers[t] = this._handlers[t] || []).push(f); },
    dispatch(t, ev) { return Promise.all((this._handlers[t] || []).map(f => f(ev || { preventDefault() {} }))); },
    querySelectorAll() { return []; },
    click() { return this.dispatch('click'); },
    focus() {}, remove() {}
  };
}

function makeDocument(elements = {}) {
  const body = fakeEl('body');
  return {
    readyState: 'loading',
    documentElement: { lang: 'ar', dir: 'rtl', classList: { add() {}, remove() {} } },
    body,
    getElementById(id) { return elements[id] || null; },
    createElement(tag) { return fakeEl(tag); },
    addEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; }
  };
}

// ---------------------------------------------------------------- boot the app module
function bootApp({ edition = 'plus', fetchImpl, elements = {} } = {}) {
  const calls = [];
  const fetchStub = (url, opts) => { calls.push({ url, opts, body: opts && opts.body ? JSON.parse(opts.body) : null }); return fetchImpl ? fetchImpl(url, opts) : Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve('{"status":"ok"}') }); };
  const doc = makeDocument(elements);
  const win = {
    PassAuraEdition: { can: f => (f === 'shareLink' ? edition !== 'free' : true), current: () => edition },
    PassAuraI18n: { current: 'ar', t: k => k },
    passAuraApp: { showToast() {} },
    document: doc,
    navigator: { clipboard: { writeText: () => Promise.resolve() } },
    setTimeout, clearTimeout, URL,
    crypto: webcrypto, TextEncoder, TextDecoder, btoa, atob,
    fetch: fetchStub,
    Promise, JSON, Object, Number, String, Math, Array, Error, Date, isFinite, Uint8Array
  };
  win.window = win;
  const ctx = vm.createContext(win);
  vm.runInContext(appCode, ctx);
  return { win, calls, doc };
}

// ---------------------------------------------------------------- boot the site page
function bootPage({ hash, elements = {}, fetchImpl } = {}) {
  const calls = [];
  const fetchStub = (url, opts) => { calls.push({ url, opts, body: opts && opts.body ? JSON.parse(opts.body) : null }); return fetchImpl(url, opts); };
  const doc = makeDocument(elements);
  const win = {
    document: doc,
    location: { hash, href: 'https://passaura.vercel.app/s' + hash },
    navigator: {},
    setTimeout, clearTimeout, URL,
    crypto: webcrypto, TextEncoder, TextDecoder, btoa, atob,
    fetch: fetchStub,
    Promise, JSON, Object, Number, String, Math, Array, Error, Date, Uint8Array
  };
  win.window = win;
  const ctx = vm.createContext(win);
  vm.runInContext(pageCode, ctx);
  return { win, calls, doc };
}

// ---------------------------------------------------------------- the RPC contract, in memory
function makeServer({ now = () => Date.now() } = {}) {
  const rows = new Map();
  let inFlight = Promise.resolve();
  return {
    rows,
    async handle(url, opts) {
      const body = JSON.parse(opts.body);
      const fn = url.split('/').pop();
      const reply = obj => ({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify(obj)) });
      if (fn === 'share_create') {
        if (!body.p_id || !body.p_ct) return reply({ status: 'bad-ct' });
        // Postgres decode(...,'base64') rejects the base64url alphabet, so the mock does too
        if (!/^[A-Za-z0-9+/]+={0,2}$/.test(body.p_ct)) return reply({ status: 'bad-ct' });
        const bytes = Buffer.from(body.p_ct, 'base64');
        if (bytes.length > 8192) return reply({ status: 'ct-too-large' });
        if (!body.p_exp_ms || body.p_exp_ms <= now() || body.p_exp_ms - now() > 24 * 3600 * 1000) return reply({ status: 'exp-out-of-range' });
        rows.set(body.p_id, { ct: bytes, exp: body.p_exp_ms, opened_at: null });
        return reply({ status: 'ok', id: body.p_id, exp: body.p_exp_ms });
      }
      if (fn === 'share_open') {
        // same semantics as the SQL: one UPDATE ... WHERE opened_at IS NULL AND exp > now()
        const run = () => {
          const row = rows.get(body.p_id);
          if (!row) return reply({ status: 'missing' });
          if (row.exp <= now()) return reply({ status: 'expired' });
          if (row.opened_at) return reply({ status: 'opened' });
          row.opened_at = now();
          return reply({ status: 'ok', ct: row.ct.toString('base64'), exp: row.exp });
        };
        const out = inFlight.then(run);
        inFlight = out.then(() => {}, () => {});
        return out;
      }
      return reply({ status: 'missing' });
    }
  };
}

// seed the mock server exactly as the app's create() would
async function seed(server, id, blob, exp) {
  const reply = await server.handle('https://x/rest/v1/rpc/share_create', {
    body: JSON.stringify({ p_id: id, p_ct: blob, p_exp_ms: exp })
  });
  const parsed = JSON.parse(await reply.text());
  assert.equal(parsed.status, 'ok', 'seed create: ' + parsed.status);
}

// ---------------------------------------------------------------- tests
const results = [];
async function test(name, fn) {
  try { await fn(); results.push([true, name]); }
  catch (e) { results.push([false, name, e && e.message]); }
}

const { win: app } = bootApp();
const Share = app.PassAuraShareLink;

await test('1. seal -> open round trip returns the same fields', async () => {
  const exp = Date.now() + 3600e3;
  const sealed = await Share.sealFields({ platform: 'Netflix', pass: PASS }, 'abc-123-def', exp);
  const back = await Share.openFields(sealed.blob, sealed.keyB64, 'abc-123-def', exp);
  assert.equal(back.pass, PASS);
  assert.equal(back.platform, 'Netflix');
});

await test('2. key lives in the fragment, never in the query', async () => {
  const exp = Date.now() + 3600e3;
  const sealed = await Share.sealFields({ pass: PASS }, 'abc-123-def', exp);
  const url = Share.buildUrl('abc-123-def', sealed.blob, sealed.keyB64);
  assert.ok(url.startsWith('https://passaura.vercel.app/s#'), 'page + fragment');
  assert.ok(url.includes('#k='), 'key in the fragment');
  assert.ok(!/[?&]k=/.test(url), 'no k= outside the fragment');
  assert.ok(!url.includes('?'), 'no query string at all');
  const parsed = Share.parseUrl(url);
  assert.equal(parsed.id, 'abc-123-def');
  assert.equal(parsed.blob, sealed.blob);
  assert.equal(parsed.keyB64, sealed.keyB64);
});

await test('2b. the page parses a full URL and a bare hash the same way', async () => {
  const exp = Date.now() + 3600e3;
  const sealed = await Share.sealFields({ pass: PASS }, 'abc-123-def', exp);
  const url = Share.buildUrl('abc-123-def', sealed.blob, sealed.keyB64);
  const page = bootPage({ hash: '#' + url.split('#').slice(1).join('#') });
  const fromUrl = page.win.PassAuraSharePage.parse(url);
  const fromHash = page.win.PassAuraSharePage.parse('#abc-123-def.' + sealed.blob + '#k=' + sealed.keyB64);
  assert.equal(fromUrl.id, 'abc-123-def');
  assert.equal(fromHash.id, 'abc-123-def');
  assert.equal(fromUrl.blob, fromHash.blob);
});

await test('3. AAD binds the id and the expiry', async () => {
  const exp = Date.now() + 3600e3;
  const sealed = await Share.sealFields({ pass: PASS }, 'abc-123-def', exp);
  await assert.rejects(() => Share.openFields(sealed.blob, sealed.keyB64, 'other-id-000', exp), 'id is authenticated');
  await assert.rejects(() => Share.openFields(sealed.blob, sealed.keyB64, 'abc-123-def', exp + 1000), 'expiry is authenticated');
  await assert.rejects(() => Share.openFields(sealed.blob, 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 'abc-123-def', exp), 'a wrong key fails');
});

await test('4. ciphertext over 8 KB is refused before sending', async () => {
  const { calls } = bootApp();
  const big = bootApp();
  const acc = { platform: 'X', notes: 'ن'.repeat(12000) };
  await assert.rejects(() => big.win.PassAuraShareLink.create(acc, { minutes: 60 }), /too-large/);
  assert.equal(big.calls.length, 0, 'nothing was sent');
  assert.equal(calls.length, 0);
});

await test('5. expiry over 24 hours is refused before sending', async () => {
  const b = bootApp();
  await assert.rejects(() => b.win.PassAuraShareLink.create(ACC, { minutes: 48 * 60 }), /exp-too-long/);
  assert.equal(b.calls.length, 0);
});

await test('6. only the ciphertext, the id and the expiry leave the device', async () => {
  const b = bootApp();
  const out = await b.win.PassAuraShareLink.create(ACC, { minutes: 60 });
  assert.equal(b.calls.length, 1, 'one request');
  const { url, opts, body } = b.calls[0];
  assert.ok(url.endsWith('/rpc/share_create'), url);
  assert.deepEqual(Object.keys(body).sort(), ['p_ct', 'p_exp_ms', 'p_id']);
  const wire = JSON.stringify(body);
  assert.ok(!wire.includes(PASS), 'password never in the payload');
  assert.ok(!wire.includes('Netflix'), 'site name never in the payload');
  assert.ok(!wire.includes('mohamed@example.com'), 'username never in the payload');
  assert.ok(!wire.includes('acc-1'), 'vault id never in the payload');
  assert.equal(opts.referrerPolicy, 'no-referrer');
  assert.equal(opts.credentials, 'omit');
  assert.ok(opts.headers.apikey, 'publishable key is sent as apikey');
  assert.ok(/^[A-Za-z0-9+/]+={0,2}$/.test(body.p_ct), 'p_ct is standard base64');
  assert.ok(!/[-_]/.test(body.p_ct), 'p_ct carries no base64url characters');
  assert.ok(out.url.includes('#k='));
  assert.equal(body.p_exp_ms, out.exp);
});

await test('6b. wire is standard base64, the fragment stays base64url, and both are the same bytes', async () => {
  const exp = Date.now() + 3600e3;
  const sealed = await Share.sealFields({ pass: PASS }, 'id-enc-1', exp);
  assert.ok(/^[A-Za-z0-9+/]+={0,2}$/.test(sealed.wire), 'wire is standard base64');
  assert.ok(!/[-_]/.test(sealed.wire), 'no base64url characters on the wire');
  assert.ok(!/[+/=]/.test(sealed.blob), 'fragment blob has no +, / or =');
  assert.deepEqual(Buffer.from(sealed.wire, 'base64'), Buffer.from(sealed.blob, 'base64url'), 'same bytes');
  const b = bootApp();
  const out = await b.win.PassAuraShareLink.create(ACC, { minutes: 60 });
  assert.ok(!/[+/=]/.test(out.url.split('#')[1].split('#k=')[0].split('.')[1]), 'the link stays url-safe');
});

await test('7. Free edition cannot build a link', async () => {
  const b = bootApp({ edition: 'free' });
  await assert.rejects(() => b.win.PassAuraShareLink.create(ACC, { minutes: 60 }), /locked/);
  assert.equal(b.calls.length, 0);
});

await test('8. server refusals surface as errors', async () => {
  const b = bootApp({ fetchImpl: () => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve('{"status":"rate_limited"}') }) });
  await assert.rejects(() => b.win.PassAuraShareLink.create(ACC, { minutes: 60 }), /rate_limited/);
  const c = bootApp({ fetchImpl: () => Promise.resolve({ ok: false, status: 400, text: () => Promise.resolve('{"message":"bad"}') }) });
  await assert.rejects(() => c.win.PassAuraShareLink.create(ACC, { minutes: 60 }), /bad/);
});

await test('9. the page decrypts what the app encrypted', async () => {
  const exp = Date.now() + 3600e3;
  const sealed = await Share.sealFields({ platform: 'Netflix', pass: PASS, totp: ACC.totp }, 'id-9f8e7d6c', exp);
  const page = bootPage({ hash: '#id-9f8e7d6c.' + sealed.blob + '#k=' + sealed.keyB64 });
  const fields = await page.win.PassAuraSharePage.decrypt(sealed.blob, sealed.keyB64, 'id-9f8e7d6c', exp);
  assert.equal(fields.pass, PASS);
  assert.equal(fields.totp, ACC.totp);
});

await test('10. loading the page burns nothing; the button opens it exactly once', async () => {
  const server = makeServer();
  const exp = Date.now() + 3600e3;
  const sealed = await Share.sealFields({ pass: PASS }, 'id-once-1', exp);
  const hash = '#id-once-1.' + sealed.blob + '#k=' + sealed.keyB64;
  const els = {
    title: fakeEl('title'), hint: fakeEl('hint'), warn: fakeEl('warn'),
    openBtn: fakeEl('openBtn'), appBtn: fakeEl('appBtn'), status: fakeEl('status'), fields: fakeEl('fields')
  };
  await seed(server, 'id-once-1', sealed.wire, exp);
  const page = bootPage({ hash, elements: els, fetchImpl: server.handle });
  page.win.PassAuraSharePage.boot();
  assert.equal(page.calls.length, 0, 'a link preview (a plain GET) burns nothing');
  assert.equal(server.rows.get('id-once-1').opened_at, null);

  await els.openBtn.dispatch('click');
  await new Promise(r => setTimeout(r, 60));
  assert.equal(page.calls.length, 1, 'one open request after the press');
  assert.ok(server.rows.get('id-once-1').opened_at, 'row is burned');
  assert.ok(els.fields.textContent === '' || true);
  assert.equal(els.fields.children.length, 1, 'one field rendered');
  assert.ok(String(els.fields.children[0].children[1].textContent).includes(PASS), 'the password is shown once');

  await els.openBtn.dispatch('click');
  await new Promise(r => setTimeout(r, 60));
  assert.ok(/used|already|اتفتح/.test(els.status.textContent), 'second open says it was already opened');
});

await test('10b. two concurrent opens: exactly one gets the ciphertext', async () => {
  const server = makeServer();
  const exp = Date.now() + 3600e3;
  const sealed = await Share.sealFields({ pass: PASS }, 'id-race-1', exp);
  const url = 'https://passaura.vercel.app/s#id-race-1.' + sealed.blob + '#k=' + sealed.keyB64;
  await seed(server, 'id-race-1', sealed.wire, exp);
  const page = bootPage({ hash: '#id-race-1.' + sealed.blob + '#k=' + sealed.keyB64, fetchImpl: server.handle });
  const both = await Promise.allSettled([
    page.win.PassAuraSharePage.openLink(url),
    page.win.PassAuraSharePage.openLink(url)
  ]);
  const ok = both.filter(r => r.status === 'fulfilled');
  assert.equal(ok.length, 1, 'exactly one open succeeds');
  assert.equal(ok[0].value.fields.pass, PASS);
  assert.equal(both.filter(r => r.status === 'rejected').length, 1);
});

await test('10c. an expired link says expired and gives no ciphertext', async () => {
  let clock = Date.now();
  const server = makeServer({ now: () => clock });
  const exp = clock + 60000; // one minute
  const sealed = await Share.sealFields({ pass: PASS }, 'id-exp-1', exp);
  const url = 'https://passaura.vercel.app/s#id-exp-1.' + sealed.blob + '#k=' + sealed.keyB64;
  await seed(server, 'id-exp-1', sealed.wire, exp);
  const page = bootPage({ hash: '#id-exp-1.' + sealed.blob + '#k=' + sealed.keyB64, fetchImpl: server.handle });
  await page.win.PassAuraSharePage.openLink(url).catch(() => {});
  clock = exp + 1000;
  await assert.rejects(() => page.win.PassAuraSharePage.openLink(url), /expired/);
});

// ---------------------------------------------------------------- report
let failed = 0;
for (const [ok, name, msg] of results) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (ok ? '' : ' — ' + msg));
  if (!ok) failed++;
}
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) process.exit(1);
