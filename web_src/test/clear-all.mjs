/*
 * PassAura 3.12.4 - "delete all data" has to leave nothing behind.
 *
 *   node web_src/test/clear-all.mjs                 # the code in this tree
 *   node web_src/test/clear-all.mjs --ref v3.12.3   # the same test against an older tag
 *
 * The defect this test exists for (live in 3.12.3, versionCode 329):
 *   clearAllData() -> DBManager.clearDatabase() -> an EMPTY WRITE through the normal writer.
 *   That writer is not a wipe. PassAuraStorage.save() reads the vault from disk and puts the "autofill"
 *   array back (it is the native copy of the logins the Autofill service reads, and the web layer never
 *   sees it), and commit() copies the previous vault to .bak. So after "delete all data" the app still
 *   held every username, password and 2FA secret, plus a full previous copy, plus the .unreadable copy
 *   and the Autofill audit log. The user could sell the phone and the credentials stayed.
 *
 * How it runs: db.js is loaded in node:vm with a fake window.PassAuraAndroid that models the Java layer
 * file by file (save/commit/deleteVault in PassAuraStorage.java). The fake keeps a real file map, so the
 * assertions are about what would be left on the device, not about which function was called.
 *
 * --ref <tag> runs the same assertions against that git revision. On v3.12.3 this test must FAIL: a test
 * that passes on the broken code is not testing anything.
 */
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '../..');

const refIndex = process.argv.indexOf('--ref');
const REF = refIndex > 0 ? process.argv[refIndex + 1] : null;

function source(relPath) {
  if (!REF) return readFileSync(resolve(repoRoot, relPath), 'utf8');
  return execFileSync('git', ['show', `${REF}:${relPath}`], { cwd: repoRoot, encoding: 'utf8' });
}

const dbSource = source('web_src/src/js/db.js');
const mainSource = source('web_src/src/js/main.js');

// The files the app writes, with the same names as StorageFiles.java.
const F = {
  vault: 'passaura.vault.enc',
  tmp: 'passaura.vault.enc.tmp',
  bak: 'passaura.vault.enc.bak',
  unreadable: 'passaura.vault.enc.unreadable',
  audit: 'passaura.autofill.audit.enc',
  auditTmp: 'passaura.autofill.audit.enc.tmp',
  cookies: 'passaura.cookies.enc',
  cookiesTmp: 'passaura.cookies.enc.tmp',
  decoy: 'decoy.shadow'
};
const DATA_FILES = Object.values(F);

const SECRET_PASSWORD = 'hunter2-not-a-real-password';
const SECRET_USER = 'someone@example.com';
const MIRROR_ID = 'mirror-1';

const seedVault = JSON.stringify({
  vault: [{ id: 'acct-1', data: 'encrypted-blob' }],
  settings: [{ key: 'auth_record', proof: 'x' }],
  security: [],
  audit: [],
  _auditSeq: 2,
  // The native Autofill list. This is the part an empty write used to keep.
  autofill: [{ id: MIRROR_ID, username: SECRET_USER, password: SECRET_PASSWORD, totp: 'JBSWY3DP' }]
});

/** A device that already holds data, the way the app writes it. */
function seededDisk() {
  return new Map([
    [F.vault, seedVault],
    [F.bak, seedVault],
    [F.unreadable, 'PAURA2\u0000older-copy'],
    [F.audit, JSON.stringify([{ action: 'AUTOFILL', domain: 'bank.example' }])],
    [F.cookies, 'cookie-blob'],
    [F.decoy, 'shadow-blob']
  ]);
}

/**
 * window.PassAuraAndroid, modelled on the Java layer:
 *  - saveVault/saveVaultAllowEmpty -> PassAuraStorage.save() + commit(): the Autofill array on disk is
 *    carried into the new payload, and the previous file is copied to .bak;
 *  - eraseAllData -> StorageFiles.eraseAll(): deletes every data file;
 *  - deleteVault (3.12.3) -> deletes the vault and its .tmp only.
 */
function fakeBridge(disk, opts = {}) {
  const eraseSupported = opts.eraseSupported !== false;
  const eraseSucceeds = opts.eraseSucceeds !== false;
  const api = {
    getVault() { return disk.has(F.vault) ? disk.get(F.vault) : ''; },
    getStorageError() { return ''; },
    saveVault(json) { return writeVault(json); },
    saveVaultAllowEmpty(json) { return writeVault(json); },
    deleteVault() {
      // 3.12.3: the main file and its .tmp, nothing else.
      let ok = true;
      for (const name of [F.vault, F.tmp]) {
        if (disk.has(name) && !disk.delete(name)) ok = false;
      }
      return ok;
    }
  };
  if (eraseSupported) {
    api.eraseAllData = function () {
      if (!eraseSucceeds) return false;
      for (const name of DATA_FILES) disk.delete(name);
      return DATA_FILES.every(n => !disk.has(n));
    };
  }
  function writeVault(json) {
    let parsed;
    try { parsed = JSON.parse(json); } catch (_) { return false; }
    let keep = null;
    try { keep = disk.has(F.vault) ? (JSON.parse(disk.get(F.vault)).autofill || null) : null; } catch (_) { keep = null; }
    delete parsed.autofill;
    if (keep) parsed.autofill = keep;
    if (disk.has(F.vault)) disk.set(F.bak, disk.get(F.vault));   // commit(): keep the previous good file
    disk.set(F.vault, JSON.stringify(parsed));
    return true;
  }
  return api;
}

/** Loads db.js with the fake bridge and returns DBManager. */
function boot(disk, opts = {}) {
  const sandbox = {
    console,
    JSON, Date, Math, Promise, Object, Array, String, Number, Error, Map, Set,
    setTimeout: () => 0,
    clearTimeout: () => { },
    crypto: { randomUUID: () => 'uuid-test' },
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = (init || {}).detail; } },
    indexedDB: { open() { throw new Error('indexedDB is not used on Android'); } },
    localStorage: { getItem: () => null, setItem: () => { }, removeItem: () => { } }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  sandbox.dispatchEvent = () => true;
  sandbox.PassAuraAndroid = fakeBridge(disk, opts);

  const context = vm.createContext(sandbox);
  vm.runInContext(dbSource + '\n;globalThis.__DBManager = DBManager;', context, { filename: 'db.js' });
  return sandbox.__DBManager;
}

/** The wipe exactly as the app performs it in the tree under test. */
async function wipe(DBManager) {
  if (typeof DBManager.eraseEverything === 'function') return DBManager.eraseEverything();
  return DBManager.clearDatabase();      // 3.12.3 and earlier
}

function leftovers(disk) {
  return DATA_FILES.filter(name => disk.has(name));
}

function assertNothingLeft(disk, label) {
  const left = leftovers(disk);
  if (left.length) throw new Error(`${label}: still on disk after the wipe: ${left.join(', ')}`);
  for (const [name, content] of disk) {
    if (String(content).includes(SECRET_PASSWORD)) throw new Error(`${label}: a password is still in ${name}`);
    if (String(content).includes(SECRET_USER)) throw new Error(`${label}: a username is still in ${name}`);
    if (String(content).includes(MIRROR_ID)) throw new Error(`${label}: the Autofill mirror is still in ${name}`);
  }
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('the wipe deletes the vault file itself, not just its contents', async () => {
  const disk = seededDisk();
  const DB = boot(disk);
  await wipe(DB);
  if (disk.has(F.vault)) throw new Error('passaura.vault.enc is still on disk');
});

test('the wipe deletes the .bak copy of the previous vault', async () => {
  const disk = seededDisk();
  const DB = boot(disk);
  await wipe(DB);
  if (disk.has(F.bak)) throw new Error('.bak is still on disk: it holds the previous vault, Autofill list included');
});

test('the wipe deletes the .unreadable copy', async () => {
  const disk = seededDisk();
  const DB = boot(disk);
  await wipe(DB);
  if (disk.has(F.unreadable)) throw new Error('.unreadable is still on disk');
});

test('the wipe deletes the Autofill audit log and the cookie vault', async () => {
  const disk = seededDisk();
  const DB = boot(disk);
  await wipe(DB);
  if (disk.has(F.audit)) throw new Error('the Autofill audit log is still on disk');
  if (disk.has(F.cookies)) throw new Error('the cookie vault is still on disk');
});

test('nothing at all is left on the disk, and no credential survives anywhere', async () => {
  const disk = seededDisk();
  const DB = boot(disk);
  await wipe(DB);
  assertNothingLeft(disk, 'full wipe');
});

test('an empty write is not a wipe: the Autofill list would come back (this is the old behaviour)', async () => {
  // Documents the defect the fix exists for, so a future "simplification" back to clearDatabase() is caught.
  const disk = seededDisk();
  const DB = boot(disk);
  await DB.clearDatabase();
  if (!disk.has(F.vault)) throw new Error('the empty write did not produce a vault file: the model is wrong');
  const stored = JSON.parse(disk.get(F.vault));
  if (!Array.isArray(stored.autofill) || stored.autofill.length === 0) {
    throw new Error('the model says the Autofill list is gone: it is not modelling PassAuraStorage.save()');
  }
  if (!disk.has(F.bak)) throw new Error('the model says .bak is gone: it is not modelling commit()');
});

test('clearAllData() in main.js calls the wipe, not an empty write', async () => {
  const fn = mainSource.slice(mainSource.indexOf('async clearAllData()'));
  const body = fn.slice(0, fn.indexOf('\n    async setupPanicMode') > 0 ? fn.indexOf('\n    async setupPanicMode') : 600);
  if (!/DBManager\.eraseEverything\s*\(/.test(body)) throw new Error('clearAllData() does not call DBManager.eraseEverything()');
  if (/DBManager\.clearDatabase\s*\(/.test(body)) throw new Error('clearAllData() still calls DBManager.clearDatabase() (an empty write)');
});

test('the wipe reports failure instead of claiming success', async () => {
  const disk = seededDisk();
  const DB = boot(disk, { eraseSucceeds: false });
  if (typeof DB.eraseEverything !== 'function') throw new Error('DBManager.eraseEverything() does not exist');
  let threw = false;
  try { await DB.eraseEverything(); } catch (_) { threw = true; }
  if (!threw) throw new Error('eraseEverything() resolved even though the native erase said it failed');
});

test('a shell without eraseAllData is refused, not silently emptied', async () => {
  const disk = seededDisk();
  const DB = boot(disk, { eraseSupported: false });
  if (typeof DB.eraseEverything !== 'function') throw new Error('DBManager.eraseEverything() does not exist');
  let threw = false;
  try { await DB.eraseEverything(); } catch (_) { threw = true; }
  if (!threw) throw new Error('eraseEverything() fell back to an empty write on a shell that cannot erase files');
  if (!disk.has(F.vault) && !disk.has(F.bak)) throw new Error('the disk changed even though the erase was refused');
});

// ---------------------------------------------------------------- run
let failed = 0;
console.log(REF ? `clear-all: running against ${REF}\n` : 'clear-all: running against the working tree\n');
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
