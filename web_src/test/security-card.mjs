/*
 * PassAura — security card. Mohamed's acceptance list, checked without a phone.
 *
 *   node web_src/test/security-card.mjs
 *
 * What this checks
 *  1. the card draws exactly the three numbers it was given (score, accounts, duplicates);
 *  2. nothing else from the vault reaches the image: extra fields on the stats object are ignored,
 *     and no site name / username / password / URL ever appears in the drawn text;
 *  3. an empty vault produces a message, not an image;
 *  4. a canvas of 1080x1920 and the file name passaura-security.png;
 *  5. Arabic draws right-to-left with Arabic labels, English draws left-to-right with English ones;
 *  6. sharing goes through navigator.share with a File, and falls back to a download with the same name.
 *
 * The pixels themselves are checked separately by rendering the PNG in a real browser
 * (see the review notes: the image was opened and read, both languages).
 */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const __dirname = dirname(fileURLToPath(import.meta.url));
const code = readFileSync(resolve(__dirname, '../src/js/security-card.js'), 'utf8');

const LABELS = {
  ar: { securityScoreTitle: 'درجة أمان خزنتك', securityMetricAccounts: 'حسابات', securityMetricDuplicates: 'باسورد مكرر', securityCardEyebrow: 'بطاقة الأمان', securityCardFooter: 'خزنتك على جهازك، مشفرة، من غير سحابة' },
  en: { securityScoreTitle: 'Your vault security score', securityMetricAccounts: 'Accounts', securityMetricDuplicates: 'Reused passwords', securityCardEyebrow: 'Security card', securityCardFooter: 'Your vault stays on your device, encrypted, no cloud' }
};

function makeCanvasRecorder() {
  const drawn = [];
  const ctx = new Proxy({
    direction: 'ltr', textAlign: 'start', font: '', fillStyle: '', strokeStyle: '', lineWidth: 0,
    lineCap: '', lineJoin: '',
    fillText(text) { drawn.push(String(text)); },
    measureText(t) { return { width: String(t).length * 10 }; },
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
    fillRect() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arcTo() {}, arc() {},
    bezierCurveTo() {}, fill() {}, stroke() {}, save() {}, restore() {}, translate() {}, scale() {},
    clip() {}, drawImage() {}
  }, {
    get(target, prop) { return prop in target ? target[prop] : (() => {}); },
    set(target, prop, value) { target[prop] = value; return true; }
  });
  return { drawn, ctx };
}

function boot({ lang = 'ar', share = false } = {}) {
  const recorders = [];
  const downloads = [];
  const shares = [];
  const canvas = {
    width: 0, height: 0,
    getContext() { const r = makeCanvasRecorder(); recorders.push(r); return r.ctx; },
    toBlob(cb, type) { cb({ type, size: 1234, _fake: true }); }
  };
  const doc = {
    createElement(tag) {
      if (tag === 'canvas') return canvas;
      const el = { href: '', download: '', click() { downloads.push({ href: el.href, download: el.download }); }, remove() {} };
      return el;
    },
    body: { appendChild() {}, removeChild() {} },
    documentElement: { lang }
  };
  const win = {
    document: doc,
    navigator: share ? { canShare: () => true, share: o => { shares.push(o); return Promise.resolve(); } } : {},
    URL: { createObjectURL: () => 'blob:fake', revokeObjectURL() {} },
    setTimeout, clearTimeout, Promise, Object, Number, String, Math, Array, Error, isFinite,
    File: class File { constructor(parts, name, opts) { this.name = name; this.type = opts && opts.type; this.parts = parts; } },
    PassAuraI18n: { current: lang, t: k => (LABELS[lang][k] || k) }
  };
  win.window = win;
  const ctx = vm.createContext(win);
  vm.runInContext(code, ctx);
  return { win, recorders, downloads, shares, canvas };
}

const results = [];
async function test(name, fn) {
  try { await fn(); results.push([true, name]); }
  catch (e) { results.push([false, name, e && e.message]); }
}

await test('1. draws exactly the three numbers it was given', async () => {
  const b = boot();
  const blob = await b.win.PassAuraSecurityCard.render({ score: 73, accounts: 42, duplicates: 5 });
  assert.ok(blob, 'a blob came back');
  const text = b.recorders[0].drawn;
  assert.ok(text.includes('73'), 'score drawn');
  assert.ok(text.includes('42'), 'accounts drawn');
  assert.ok(text.includes('5'), 'duplicates drawn');
});

await test('2. no vault data can reach the image', async () => {
  const b = boot();
  const stats = {
    score: 73, accounts: 42, duplicates: 5,
    platform: 'Netflix', email: 'mohamed@example.com', pass: 'P@ssw0rd-secret', url: 'https://netflix.com', notes: 'family'
  };
  await b.win.PassAuraSecurityCard.render(stats);
  const text = b.recorders[0].drawn.join(' | ');
  ['Netflix', 'mohamed@example.com', 'P@ssw0rd-secret', 'netflix.com', 'family'].forEach(v => {
    assert.ok(!text.includes(v), 'image must not contain ' + v);
  });
});

await test('3. an empty vault gives a message, not an image', async () => {
  const b = boot();
  await assert.rejects(() => b.win.PassAuraSecurityCard.render({ score: 0, accounts: 0, duplicates: 0 }), /empty-vault/);
  assert.equal(b.recorders.length, 0, 'nothing was drawn');
});

await test('4. 1080x1920 and the fixed file name', async () => {
  const b = boot();
  await b.win.PassAuraSecurityCard.render({ score: 50, accounts: 10, duplicates: 2 });
  assert.equal(b.canvas.width, 1080);
  assert.equal(b.canvas.height, 1920);
  assert.equal(b.win.PassAuraSecurityCard.FILE_NAME, 'passaura-security.png');
});

await test('5. Arabic is RTL with Arabic labels, English is LTR', async () => {
  const ar = boot({ lang: 'ar' });
  await ar.win.PassAuraSecurityCard.render({ score: 60, accounts: 12, duplicates: 3 });
  assert.equal(ar.recorders[0].ctx.direction, 'rtl');
  assert.ok(ar.recorders[0].drawn.includes(LABELS.ar.securityMetricAccounts));

  const en = boot({ lang: 'en' });
  await en.win.PassAuraSecurityCard.render({ score: 60, accounts: 12, duplicates: 3 });
  assert.equal(en.recorders[0].ctx.direction, 'ltr');
  assert.ok(en.recorders[0].drawn.includes(LABELS.en.securityMetricAccounts));
  assert.ok(!en.recorders[0].drawn.includes(LABELS.ar.securityMetricAccounts));
});

await test('6. share sheet when available, download with the same name otherwise', async () => {
  const withShare = boot({ share: true });
  await withShare.win.PassAuraSecurityCard.save({ score: 60, accounts: 12, duplicates: 3 });
  assert.equal(withShare.shares.length, 1, 'navigator.share was used');
  assert.equal(withShare.shares[0].files[0].name, 'passaura-security.png');
  assert.equal(withShare.shares[0].files[0].type, 'image/png');

  const noShare = boot({ share: false });
  await noShare.win.PassAuraSecurityCard.save({ score: 60, accounts: 12, duplicates: 3 });
  assert.equal(noShare.downloads.length, 1, 'fell back to a download');
  assert.equal(noShare.downloads[0].download, 'passaura-security.png');
});

await test('7. garbage in gives an error, not a broken image', async () => {
  const b = boot();
  await assert.rejects(() => b.win.PassAuraSecurityCard.render({ score: 'x', accounts: 1, duplicates: 0 }), /bad-stats/);
  await assert.rejects(() => b.win.PassAuraSecurityCard.render({}), /bad-stats/);
});

let failed = 0;
for (const [ok, name, msg] of results) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (ok ? '' : ' — ' + msg));
  if (!ok) failed++;
}
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) process.exit(1);
