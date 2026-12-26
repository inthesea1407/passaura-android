/*
 * PassAura 3.12.3 - activation tests for web_src/src/js/license.js
 *
 *   node web_src/test/license.mjs
 *
 * What this checks (the point of 3.12.3): Plus needs an activation code exactly like Premium.
 *  - a device that was on the free-for-now Plus is moved to Free once, and told so
 *  - edition() is Free whenever there is no code, whatever `state.choice` says
 *  - setChoice() accepts Free only
 *  - the request the app sends for a code is license_activate with p_code + p_device_id
 *    (shape of what leaves the phone, not the shape of the reply)
 *  - a Plus code entered from the Premium screen is activated and named "Plus", not refused
 *  - going back to Free releases this device on the server (license_release) before the code is dropped
 *
 * The script runs inside node:vm with a small fake DOM, like header.mjs does for vault-header.js.
 */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const __dirname = dirname(fileURLToPath(import.meta.url));
const code = readFileSync(resolve(__dirname, '../src/js/license.js'), 'utf8');

const DEVICE_ID = 'dev-test-0001';

function makeEl(id) {
  return {
    id, textContent: '', hidden: true, className: '', value: '', disabled: false,
    style: {}, _handlers: {},
    classList: { add() { }, remove() { }, toggle() { }, contains() { return false; } },
    addEventListener(t, f) { (this._handlers[t] = this._handlers[t] || []).push(f); },
    dispatch(t, ev) { return Promise.all((this._handlers[t] || []).map(f => f(ev || {}))); },
    focus() { }, appendChild() { }, remove() { }, scrollIntoView() { }
  };
}

function boot(initialState, replies = {}) {
  const els = new Map();
  const docHandlers = {};
  const calls = [];
  const store = { state: initialState ? JSON.stringify(initialState) : '', ls: {} };

  const document = {
    readyState: 'complete',
    visibilityState: 'visible',
    body: makeEl('body'),
    getElementById: id => { if (!els.has(id)) els.set(id, makeEl(id)); return els.get(id); },
    createElement: () => makeEl('created'),
    addEventListener(t, f) { (docHandlers[t] = docHandlers[t] || []).push(f); },
    documentElement: makeEl('html')
  };

  const sandbox = {
    console,
    document,
    JSON, Date, Math, Promise, Object, Array, String, Number, Error,
    AbortController,
    setTimeout: () => 0,
    clearTimeout: () => { },
    setInterval: () => 1,
    clearInterval: () => { },
    alert: () => { },
    confirm: () => true,
    localStorage: {
      getItem: k => (k in store.ls ? store.ls[k] : null),
      setItem: (k, v) => { store.ls[k] = String(v); },
      removeItem: k => { delete store.ls[k]; }
    },
    fetch: async (url, opts) => {
      const name = String(url).split('/rpc/')[1];
      calls.push({ url: String(url), name, method: opts && opts.method, headers: (opts && opts.headers) || {}, body: JSON.parse((opts && opts.body) || '{}') });
      const r = replies[name] !== undefined ? replies[name] : { status: 'ok' };
      return { ok: true, status: 200, json: async () => r };
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.window.PassAuraAndroid = {
    licenseGetState: () => store.state,
    licenseSetState: s => { store.state = s; },
    licenseDeviceId: () => DEVICE_ID,
    licenseDeviceName: () => 'Test Phone'
  };

  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  const L = sandbox.window.PassAuraLicense;
  assert.ok(L, 'license.js must expose window.PassAuraLicense');
  const el = id => document.getElementById(id);
  return { L, els, el, calls, store, sandbox, docHandlers };
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

// ---------------------------------------------------------------- 1. migration
test('a device on the free-for-now Plus is moved to Free once and told so', async () => {
  const t = boot({ choice: 'plus', vault: 'keep-me' });
  const st = t.L._test.load();
  assert.equal(st.choice, 'free', 'choice must be Free after migration');
  assert.equal(st.plusFreeEnded, 1, 'plusFreeEnded must be set');
  assert.equal(st.vault, 'keep-me', 'nothing else in the state is touched');
  assert.equal(t.L.edition(), 'free');
  assert.equal(JSON.parse(t.store.state).choice, 'free', 'the migration is persisted');
  assert.equal(t.el('plusEndedNote').hidden, false, 'the notice is shown');
  // dismissing it is remembered
  await t.el('plusEndedOk').dispatch('click');
  assert.equal(t.el('plusEndedNote').hidden, true);
  assert.equal(JSON.parse(t.store.state).plusEndedSeen, 1);
});

test('a device with a code keeps its code and is not migrated', async () => {
  const t = boot({ choice: 'free', code: 'PA-AAAAA-BBBBB-CCCCC-DDDDD', edition: 'plus', status: 'ok' }, { license_check: { status: 'ok', label: '[ed:plus] Plus', max_devices: 1 } });
  const st = t.L._test.load();
  assert.equal(st.choice, 'free');
  assert.equal(st.code, 'PA-AAAAA-BBBBB-CCCCC-DDDDD');
  assert.ok(!st.plusFreeEnded, 'a paying device gets no downgrade notice');
  assert.equal(t.el('plusEndedNote').hidden, true, 'no notice is shown to a paying device');
  assert.equal(t.L.edition(), 'plus');
});

// ---------------------------------------------------------------- 2. edition()
test('edition() is Free without a code, whatever state.choice says', async () => {
  const t = boot({ choice: 'free' });
  const st = t.L._test.load();
  st.choice = 'plus';                       // forced, as an old build could have stored it
  assert.equal(t.L.edition(), 'free');
  st.code = 'PA-AAAAA-BBBBB-CCCCC-DDDDD';
  st.edition = 'premium';
  assert.equal(t.L.edition(), 'premium', 'a code still decides the edition');
  delete st.edition;
  assert.equal(t.L.edition(), 'premium', 'untagged (older) codes stay Premium');
});

// ---------------------------------------------------------------- 3. setChoice
test('setChoice accepts Free only', async () => {
  const t = boot({ choice: 'free' });
  assert.equal(t.L.setChoice('plus'), false, 'Plus can no longer be chosen for free');
  assert.equal(t.L.setChoice('premium'), false);
  assert.equal(t.L._test.load().choice, 'free');
});

// ---------------------------------------------------------------- 4. request shape
test('activating a code sends license_activate with p_code and p_device_id', async () => {
  const t = boot({ choice: 'free' }, {
    license_activate: { status: 'ok', label: '[ed:plus] Plus yearly', offline_grace_days: 5, max_devices: 1, expires_at: '2027-12-26T00:00:00Z' }
  });
  const r = await t.L._test.activate('  pa-aaaaa-bbbbb  ');
  assert.equal(r.ok, true);
  assert.equal(r.status, 'ok');

  const call = t.calls.find(c => c.name === 'license_activate');
  assert.ok(call, 'license_activate must be called');
  assert.equal(call.method, 'POST');
  assert.match(call.url, /\/rest\/v1\/rpc\/license_activate$/);
  assert.deepEqual(Object.keys(call.body).sort(), ['p_code', 'p_device_id', 'p_device_name']);
  assert.equal(call.body.p_code, 'PA-AAAAA-BBBBB', 'the code is trimmed and upper-cased');
  assert.equal(call.body.p_device_id, DEVICE_ID, 'the device id travels with the code');
  assert.equal(call.body.p_device_name, 'Test Phone');
  assert.ok(call.headers.apikey, 'the publishable key is sent');

  assert.equal(t.L.edition(), 'plus');
  assert.equal(t.L.hasCode(), true);
  assert.equal(t.L.credentials().code, 'PA-AAAAA-BBBBB');
});

test('a short code is refused without calling the server', async () => {
  const t = boot({ choice: 'free' });
  const r = await t.L._test.activate('PA-1');
  assert.equal(r.ok, false);
  assert.equal(r.status, 'invalid');
  assert.equal(t.calls.length, 0);
});

// ---------------------------------------------------------------- 5. gate
test('the activation screen asks for the edition it was opened for', async () => {
  const t = boot({ choice: 'free' });
  t.L.openGate('plus');
  assert.equal(t.el('licenseGate').hidden, false);
  assert.equal(t.el('licenseGateTitle').textContent, 'تفعيل PassAura Plus');
  t.L.openGate('premium');
  assert.equal(t.el('licenseGateTitle').textContent, 'تفعيل PassAura Premium');
  t.L.openGate();                              // no target = Premium
  assert.equal(t.el('licenseGateTitle').textContent, 'تفعيل PassAura Premium');
});

test('a Plus code entered from the Premium screen is activated and named Plus', async () => {
  const t = boot({ choice: 'free' }, {
    license_activate: { status: 'ok', label: '[ed:plus] Plus yearly', offline_grace_days: 5, max_devices: 1 }
  });
  t.L.openGate('premium');
  t.el('licenseCodeInput').value = 'pa-aaaaa-bbbbb';
  await t.el('licenseActivateBtn').dispatch('click');

  assert.equal(t.L.edition(), 'plus', 'the code is not refused');
  assert.equal(t.el('licenseGate').hidden, true, 'the screen closes');
  const toast = t.el('licenseToast');
  assert.match(toast.textContent, /الكود ده Plus/, 'the user is told the code is Plus');
});

// ---------------------------------------------------------------- 6. back to Free
test('going back to Free releases this device on the server first', async () => {
  const t = boot({ choice: 'free', code: 'PA-AAAAA-BBBBB-CCCCC-DDDDD', edition: 'plus', status: 'ok' },
    { license_check: { status: 'ok', label: '[ed:plus] Plus', max_devices: 1 }, license_release: { status: 'released' } });
  assert.equal(t.L.setChoice('free'), true);
  const rel = t.calls.find(c => c.name === 'license_release');
  assert.ok(rel, 'license_release must be called');
  assert.deepEqual(rel.body, { p_code: 'PA-AAAAA-BBBBB-CCCCC-DDDDD', p_device_id: DEVICE_ID });
  assert.equal(t.L.hasCode(), false);
  assert.equal(t.L.edition(), 'free');
});

test('a release that cannot go out is queued and retried', async () => {
  const t = boot({ choice: 'free', code: 'PA-AAAAA-BBBBB-CCCCC-DDDDD', edition: 'plus', status: 'ok' }, {
    license_check: { status: 'ok', label: '[ed:plus] Plus', max_devices: 1 }
  });
  // make license_release fail once
  const realFetch = t.sandbox.fetch;
  let failed = 0;
  t.sandbox.fetch = async (url, opts) => {
    if (String(url).includes('license_release') && failed === 0) { failed++; throw new Error('offline'); }
    return realFetch(url, opts);
  };
  t.L.setChoice('free');
  await new Promise(r => setImmediate(r));
  const q = JSON.parse(t.store.ls['pa_lic_release_q'] || '[]');
  assert.deepEqual(q, ['PA-AAAAA-BBBBB-CCCCC-DDDDD'], 'the code is queued for a later release');
});

// ---------------------------------------------------------------- 7. picker
test('the first screen still asks once, and Plus now goes to the activation screen', async () => {
  const fresh = boot({});
  assert.equal(fresh.L.needsChoice(), true);
  const chosen = boot({ choice: 'free' });
  assert.equal(chosen.L.needsChoice(), false);
  const migrated = boot({ choice: 'plus' });
  assert.equal(migrated.L.needsChoice(), false, 'the picker does not come back after the migration');
});

// ---------------------------------------------------------------- run
let failed = 0;
for (const { name, fn } of tests) {
  try {
    await fn();
    console.log('ok   -', name);
  } catch (e) {
    failed++;
    console.log('FAIL -', name);
    console.log('       ', e && e.message);
  }
}
console.log(`\n${tests.length - failed}/${tests.length} passed`);
if (failed) process.exit(1);
