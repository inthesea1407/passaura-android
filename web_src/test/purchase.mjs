/*
 * PassAura 3.12 - in-app purchase sheet tests for web_src/src/js/purchase.js
 *
 *   node web_src/test/purchase.mjs
 *
 * What this checks (the point of the buy button): the app turns "edition + duration" into one
 * ready WhatsApp order and never into a payment.
 *  - the prices are the published EGP prices, per device (the site's order form is the reference)
 *  - the message carries the edition, the duration, the price and an order code
 *  - the link is the official WhatsApp account with that message encoded, nothing else
 *  - no wallet number, no card and no long digit run ever reaches the message
 *  - choosing another duration or edition updates the shown total
 *  - sending opens the link once and moves on to a fresh order code
 *
 * Runs inside node:vm with a small fake DOM, like license.mjs does.
 */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const __dirname = dirname(fileURLToPath(import.meta.url));
const code = readFileSync(resolve(__dirname, '../src/js/purchase.js'), 'utf8');

const WALLET_DIGITS = '01126362593';

function makeEl(id, attrs = {}) {
  const el = {
    id: id || '', textContent: '', hidden: true, value: '', className: '', attrs,
    style: {}, _handlers: {}, parent: null, _classes: new Set(),
    classList: {
      toggle(c, on) { if (on === undefined) on = !el._classes.has(c); on ? el._classes.add(c) : el._classes.delete(c); },
      add(c) { el._classes.add(c); }, remove(c) { el._classes.delete(c); }, contains(c) { return el._classes.has(c); }
    },
    addEventListener(t, f) { (el._handlers[t] = el._handlers[t] || []).push(f); },
    dispatch(t, ev) { return Promise.all((el._handlers[t] || []).map(f => f(ev || { target: el }))); },
    getAttribute(n) { return n in el.attrs ? el.attrs[n] : null; },
    setAttribute(n, v) { el.attrs[n] = v; },
    hasAttribute(n) { return n in el.attrs; },
    closest(sel) {
      const want = sel.split(',').map(s => s.trim());
      let node = el;
      while (node) {
        for (const w of want) {
          if (w.startsWith('[') && w.endsWith(']') && node.hasAttribute(w.slice(1, -1))) return node;
          if (!w.startsWith('[') && node.id === w.replace('#', '')) return node;
        }
        node = node.parent;
      }
      return null;
    },
    focus() { }, scrollIntoView() { }, appendChild() { }, remove() { }
  };
  return el;
}

function boot() {
  const els = new Map();
  const opened = [];
  const docHandlers = {};
  const planChips = ['plus', 'premium'].map(p => makeEl('', { 'data-buy-plan': p }));
  const durChips = ['month', 'year', 'life'].map(d => makeEl('buyDur-' + d, { 'data-buy-dur': d }));
  const all = planChips.concat(durChips);
  const byAttr = { '[data-buy-plan]': planChips, '[data-buy-dur]': durChips };

  const document = {
    readyState: 'complete',
    getElementById: id => { if (!els.has(id)) els.set(id, makeEl(id)); return els.get(id); },
    createElement: () => makeEl('created'),
    querySelectorAll: sel => byAttr[sel] || [],
    addEventListener(t, f) { (docHandlers[t] = docHandlers[t] || []).push(f); },
    documentElement: makeEl('html'),
    body: makeEl('body')
  };

  const sandbox = {
    console, document, JSON, Date, Math, Object, Array, String, Number, Error, encodeURIComponent,
    setTimeout: () => 0, clearTimeout: () => { },
    navigator: { deviceMemory: 8, hardwareConcurrency: 8 },
    alert: () => { },
    open: u => { opened.push(u); return {}; },
    localStorage: { getItem: () => null, setItem: () => { }, removeItem: () => { } }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.PassAuraAndroid = {
    getAppVersion: () => JSON.stringify({ versionName: '3.12.5', versionCode: 331 }),
    openExternalUrl: u => { opened.push(u); return true; }
  };

  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  const P = sandbox.PassAuraPurchase;
  assert.ok(P, 'purchase.js must expose window.PassAuraPurchase');
  const el = id => document.getElementById(id);
  return { P, el, opened, all, sandbox, docHandlers };
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

// ---------------------------------------------------------------- 1. prices
test('prices are the published EGP prices, per device', () => {
  const t = boot();
  assert.deepEqual(JSON.parse(JSON.stringify(t.P.prices)), {
    plus: { name: 'Plus', price: { month: 15, year: 150, life: 450 } },
    premium: { name: 'Premium', price: { month: 90, year: 900, life: 2700 } }
  });
});

// ---------------------------------------------------------------- 2. message shape
test('the order message carries edition, duration, price and an order code', () => {
  const t = boot();
  const msg = t.P.message('plus', 'year');
  assert.match(msg, /PassAura Plus/);
  assert.match(msg, /جهاز واحد/);
  assert.match(msg, /سنة واحدة/);
  assert.match(msg, /150 ج\.م/);
  assert.match(msg, /إصدار 3\.12\.5/, 'the app version travels with the order');
  assert.match(msg, /كود الطلب: PA-\d{6}-[A-Z0-9]{4}/);
  assert.equal(msg.split('\n').length, 3);
});

test('a lifetime Premium order says 2,700 and "مدى الحياة"', () => {
  const t = boot();
  const msg = t.P.message('premium', 'life');
  assert.match(msg, /PassAura Premium/);
  assert.match(msg, /مدى الحياة/);
  assert.match(msg, /2,700 ج\.م/);
});

// ---------------------------------------------------------------- 3. the link
test('the link is the official WhatsApp account with that message encoded', () => {
  const t = boot();
  const u = t.P.url('premium', 'month');
  assert.ok(u.startsWith('https://wa.me/InTheSea1407?text='), u);
  const text = decodeURIComponent(u.split('?text=')[1]);
  assert.equal(text, t.P.message('premium', 'month'));
  assert.equal(u.split('?text=').length, 2, 'exactly one query parameter');
});

// ---------------------------------------------------------------- 4. nothing payable in the app
test('no wallet number, card or digit run reaches the message or the link', () => {
  const t = boot();
  for (const plan of ['plus', 'premium']) {
    for (const dur of ['month', 'year', 'life']) {
      const msg = t.P.message(plan, dur);
      const u = t.P.url(plan, dur);
      for (const text of [msg, u, decodeURIComponent(u)]) {
        assert.ok(!text.includes(WALLET_DIGITS), 'the wallet number must never appear');
        assert.ok(!/\d{11}/.test(text), 'no phone-length digit run: ' + text);
        assert.ok(!/\d{16}/.test(text), 'no card-length digit run');
        assert.ok(!/card|visa|mastercard|محفظة|wallet/i.test(text), 'no payment instrument is mentioned');
      }
    }
  }
});

// ---------------------------------------------------------------- 5. the sheet
test('opening on an edition shows its yearly price and marks the chips', () => {
  const t = boot();
  t.P.open('premium');
  assert.equal(t.el('buySheet').hidden, false, 'the sheet is shown');
  assert.equal(t.el('buyPrice').textContent, '900 ج.م', 'yearly Premium is the default duration');
  const premium = t.all.find(e => e.getAttribute('data-buy-plan') === 'premium');
  const plus = t.all.find(e => e.getAttribute('data-buy-plan') === 'plus');
  assert.ok(premium.classList.contains('is-on'));
  assert.ok(!plus.classList.contains('is-on'));
  assert.equal(t.el('buyCode').textContent, t.P.orderCode());
});

test('choosing a duration or edition updates the total', () => {
  const t = boot();
  t.P.open('plus');
  t.P.select('plus', 'life');
  assert.equal(t.el('buyPrice').textContent, '450 ج.م');
  t.P.select('premium', 'life');
  assert.equal(t.el('buyPrice').textContent, '2,700 ج.م');
  t.P.select('premium', 'month');
  assert.equal(t.el('buyPrice').textContent, '90 ج.م');
});

test('a click on a chip goes through the sheet, not a direct handler', async () => {
  const t = boot();
  t.P.open('plus');
  const monthChip = t.all.find(e => e.getAttribute('data-buy-dur') === 'month');
  await t.el('buySheet').dispatch('click', { target: monthChip });
  assert.equal(t.P._state.dur, 'month');
  assert.equal(t.el('buyPrice').textContent, '15 ج.م');
  const premiumChip = t.all.find(e => e.getAttribute('data-buy-plan') === 'premium');
  await t.el('buySheet').dispatch('click', { target: premiumChip });
  assert.equal(t.P._state.plan, 'premium');
  assert.equal(t.el('buyPrice').textContent, '90 ج.م');
});

// ---------------------------------------------------------------- 6. sending
test('sending opens the order once and moves on to a fresh order code', async () => {
  const t = boot();
  t.P.open('plus');
  t.P.select('plus', 'year');
  const first = t.P.orderCode();
  await t.el('buySendBtn').dispatch('click');
  assert.equal(t.opened.length, 1, 'one link, opened once');
  assert.ok(t.opened[0].startsWith('https://wa.me/InTheSea1407?text='));
  assert.ok(decodeURIComponent(t.opened[0]).includes(first), 'the sent order carries the code that was on screen');
  const second = t.P.orderCode();
  assert.notEqual(second, first, 'the next order gets its own code');
  assert.equal(t.el('buyCode').textContent, second);
});

// ---------------------------------------------------------------- 7. entry points
test('the activation screen and Settings both open the buy sheet', async () => {
  const t = boot();
  await t.el('licenseBuyBtn').dispatch('click');
  assert.equal(t.el('buySheet').hidden, false);
  t.P.close();
  assert.equal(t.el('buySheet').hidden, true);
  await t.el('licenseBuySettingsBtn').dispatch('click');
  assert.equal(t.el('buySheet').hidden, false);
});

test('"I have a code" closes the sheet and opens the activation screen for that edition', async () => {
  const t = boot();
  const gates = [];
  t.sandbox.window.PassAuraLicense = { openGate: p => gates.push(p) };
  t.P.open('plus');
  await t.el('buyHaveCodeBtn').dispatch('click');
  assert.equal(t.el('buySheet').hidden, true);
  assert.deepEqual(gates, ['plus']);
});

// ---------------------------------------------------------------- 8. English
test('English devices get an English order', () => {
  const t = boot();
  t.sandbox.window.PassAuraI18n = { current: 'en' };
  const msg = t.P.message('premium', 'life');
  assert.match(msg, /I would like to buy PassAura Premium/);
  assert.match(msg, /single device, Lifetime/);
  assert.match(msg, /2,700 EGP/);
  assert.match(msg, /Order code: PA-\d{6}-[A-Z0-9]{4}/);
});

// ---------------------------------------------------------------- run
let failed = 0;
for (const { name, fn } of tests) {
  try {
    await fn();
    console.log('ok   - ' + name);
  } catch (err) {
    failed++;
    console.log('FAIL - ' + name + '\n       ' + (err && err.message ? err.message : err));
  }
}
console.log('\n' + (tests.length - failed) + '/' + tests.length + ' passed');
process.exit(failed ? 1 : 0);
