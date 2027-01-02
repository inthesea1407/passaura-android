/**
 * The first launch, end to end on node: the real db.js against a stub bridge.
 *
 *   node web_src/test/fresh-install-boot.mjs
 *
 * This is the regression as it happened (3.12.16, versionCode 342, fresh install on Android 14):
 * the app writes its own bootstrap record on the very first launch, that write creates
 * passaura.vault.enc, and the "is there a vault?" check asked the file. So a brand-new install
 * reported "a vault is already here" before any password existed, and the create screen was gone.
 *
 * The shipping db.js is loaded into a vm context with an in-memory bridge; only the Keystore file
 * is replaced by a string. Everything that decides the first screen - initMetadata(), the auth-record
 * read, hasAccounts(), the file question - is the real code.
 */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { webcrypto } from 'node:crypto';

const ROOT = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const JS = path.join(ROOT, 'src', 'js');

let checks = 0;
let failures = 0;
function check(name, ok, detail) {
  checks += 1;
  if (ok) {
    console.log('ok    ' + name);
  } else {
    failures += 1;
    console.log('FAIL  ' + name + (detail ? '  [' + detail + ']' : ''));
  }
}

/** One simulated device: `file` is passaura.vault.enc, null before anything is written. */
function makeDevice() {
  const device = { file: null, writes: 0 };
  const bridge = {
    getStorageInfo() {
      return JSON.stringify({ hasVault: device.file !== null });
    },
    getVault() {
      return device.file === null ? '' : device.file;
    },
    getStorageError() { return ''; },
    saveVault(json) { device.file = String(json); device.writes += 1; return true; },
    saveVaultAllowEmpty(json) { device.file = String(json); device.writes += 1; return true; },
    deleteVault() { device.file = null; return true; }
  };
  const window = {
    PassAuraAndroid: bridge,
    dispatchEvent() { return true; }
  };
  const context = {
    window,
    crypto: webcrypto,
    console,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(JS, 'db.js'), 'utf8'), context, { filename: 'db.js' });
  // db.js declares DBManager with `const` at the top level of a classic script: that binding lives in
  // the script's global lexical scope, not on `window`, so it is read back through the context.
  const DB = vm.runInContext('typeof DBManager !== "undefined" ? DBManager : null', context);
  return { device, bridge, context, DB };
}

function loadRule() {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(JS, 'fresh-install.js'), 'utf8'), context, { filename: 'fresh-install.js' });
  return context.window.PassAuraFreshInstall;
}

const rule = loadRule();
check('the fresh-install rule is available', !!rule && typeof rule.decide === 'function');

// --- scenario 1: a brand-new install --------------------------------------------------
{
  const { device, bridge, DB } = makeDevice();
  check('db.js exposes DBManager on the page', !!DB && typeof DB.initMetadata === 'function');

  if (DB) {
    await DB.open();
    check('a fresh install starts with no vault file', device.file === null);

    // main.js calls this before it decides which screen to show.
    await DB.initMetadata();
    check('the first launch writes its own bootstrap record', device.writes > 0, 'writes=' + device.writes);
    check('  ...and that write is what creates passaura.vault.enc', device.file !== null);
    check('  ...so the native side reports a vault file on a brand-new install',
          JSON.parse(bridge.getStorageInfo()).hasVault === true);

    const auth = await DB.getRecord('settings', 'auth_record');
    check('  ...with no auth record in it', !auth);
    check('  ...and no account in it', DB.hasAccounts() === false);

    // Negative control: the 3.12.16 rule, exactly as it shipped.
    const oldVaultOnDisk = JSON.parse(bridge.getStorageInfo()).hasVault;
    const oldUnreadable = !auth && oldVaultOnDisk;
    check('the old rule called this launch "vault exists, unreadable" (the regression)', oldUnreadable === true);

    // The shipping rule.
    const screen = rule.decide({
      readFailed: false,
      hasAuthRecord: !!auth,
      vaultFileExists: oldVaultOnDisk,
      accountsOnDisk: DB.hasAccounts()
    });
    check('the new rule gives a brand-new install the create screen', screen.mode === 'create', screen.mode);
    check('  ...with the confirm field shown', screen.showConfirm === true);
    check('  ...and creating allowed', screen.allowCreate === true);

    // And the write the create screen performs must be accepted by the native emptiness guard:
    // the file it replaces holds settings but no accounts.
    const created = await DB.saveRecord('settings', { key: 'auth_record', proof: 'x' });
    void created;
    check('creating the vault on top of the bootstrap file is written, not refused',
          device.file !== null && device.file.indexOf('auth_record') >= 0);
  }
}

// --- scenario 2: a device that already has a vault ------------------------------------
{
  const { device, bridge, DB } = makeDevice();
  device.file = JSON.stringify({
    vault: [{ id: 'a1', platform: 'GitHub' }],
    settings: [{ key: 'auth_record', proof: 'x' }],
    security: [], audit: [], _auditSeq: 1
  });
  await DB.open();
  await DB.initMetadata();
  const auth = await DB.getRecord('settings', 'auth_record');
  const screen = rule.decide({
    readFailed: false,
    hasAuthRecord: !!auth,
    vaultFileExists: JSON.parse(bridge.getStorageInfo()).hasVault,
    accountsOnDisk: DB.hasAccounts()
  });
  check('an existing vault gets the login screen', screen.mode === 'login', screen.mode);
  check('  ...the confirm field is hidden', screen.showConfirm === false);
  check('  ...and creating is closed', screen.allowCreate === false);
  check('  ...the account is still there afterwards', device.file.indexOf('GitHub') >= 0);
}

// --- scenario 3: accounts but no auth record (damaged or foreign vault) --------------
{
  const { device, bridge, DB } = makeDevice();
  device.file = JSON.stringify({
    vault: [{ id: 'a1', platform: 'GitHub' }],
    settings: [], security: [], audit: [], _auditSeq: 1
  });
  await DB.open();
  await DB.initMetadata();
  const auth = await DB.getRecord('settings', 'auth_record');
  const screen = rule.decide({
    readFailed: false,
    hasAuthRecord: !!auth,
    vaultFileExists: JSON.parse(bridge.getStorageInfo()).hasVault,
    accountsOnDisk: DB.hasAccounts()
  });
  check('accounts without an auth record are unreadable, never a fresh install', screen.mode === 'unreadable', screen.mode);
  check('  ...and the create screen stays closed over them', screen.allowCreate === false);
}

console.log('');
console.log(checks + ' checks, ' + failures + ' failure(s)');
process.exit(failures ? 1 : 0);
