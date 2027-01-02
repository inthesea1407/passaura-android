/**
 * The first-screen rule, on node (no phone, no WebView).
 *
 *   node web_src/test/fresh-install.mjs
 *
 * What is being proven (3.12.16 regression): a brand-new install must reach the create screen even
 * though the app has already written its own bootstrap settings into the vault file, and an install
 * that holds accounts (or an unreadable file) must never offer to create over it.
 *
 * The real fresh-install.js is loaded into a vm context with a `window` stub, so the code under test
 * is the shipping code, not a copy of the rule.
 */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';

const ROOT = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const SRC = path.join(ROOT, 'src', 'js', 'fresh-install.js');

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

const context = { window: {} };
vm.createContext(context);
vm.runInContext(fs.readFileSync(SRC, 'utf8'), context, { filename: SRC });
const rule = context.window.PassAuraFreshInstall;

check('the module is loaded and exposes decide()', !!rule && typeof rule.decide === 'function');

if (rule) {
  // --- the regression: a bootstrap-only file on a brand-new install ---------------------
  const fresh = rule.decide({ readFailed: false, hasAuthRecord: false, vaultFileExists: true, accountsOnDisk: false });
  check('a fresh install with a bootstrap-only vault file gets the create screen', fresh.mode === 'create', fresh.mode);
  check('  ...the confirm field is shown', fresh.showConfirm === true);
  check('  ...and creating is allowed', fresh.allowCreate === true);

  const noFile = rule.decide({ readFailed: false, hasAuthRecord: false, vaultFileExists: false, accountsOnDisk: false });
  check('a fresh install with no file at all also gets the create screen', noFile.mode === 'create', noFile.mode);

  // --- an existing vault: never the create screen -------------------------------------
  const existing = rule.decide({ readFailed: false, hasAuthRecord: true, vaultFileExists: true, accountsOnDisk: true });
  check('an existing vault gets the login screen', existing.mode === 'login', existing.mode);
  check('  ...with no confirm field', existing.showConfirm === false);
  check('  ...and creation closed', existing.allowCreate === false);

  const authOnly = rule.decide({ readFailed: false, hasAuthRecord: true, vaultFileExists: false, accountsOnDisk: false });
  check('an auth record without a file still gets the login screen', authOnly.mode === 'login', authOnly.mode);

  // --- accounts but no auth record: damaged / foreign vault ----------------------------
  const accountsNoAuth = rule.decide({ readFailed: false, hasAuthRecord: false, vaultFileExists: true, accountsOnDisk: true });
  check('accounts with no auth record are unreadable, not a fresh install', accountsNoAuth.mode === 'unreadable', accountsNoAuth.mode);
  check('  ...creation stays closed over them', accountsNoAuth.allowCreate === false);
  check('  ...and the confirm field is hidden', accountsNoAuth.showConfirm === false);

  // --- a failed read is never an empty vault ------------------------------------------
  const broken = rule.decide({ readFailed: true, hasAuthRecord: false, vaultFileExists: true, accountsOnDisk: false });
  check('a failed read stays unreadable', broken.mode === 'unreadable', broken.mode);
  check('  ...even when no auth record was found', broken.allowCreate === false);

  // --- negative controls: the two shapes this file exists to reject --------------------
  const oldRule = rule.decide({ readFailed: false, hasAuthRecord: false, vaultFileExists: true, accountsOnDisk: false });
  check('the file existing alone is not "a vault is here"', oldRule.mode !== 'login' && oldRule.mode !== 'unreadable');
  check('the rule never returns an unknown mode', [rule.CREATE, rule.LOGIN, rule.UNREADABLE].includes(fresh.mode));

  // Missing input must not crash the first paint: every field defaults to "no evidence".
  let survived = true;
  try {
    rule.decide();
    rule.decide({});
    rule.decide({ hasAuthRecord: null, vaultFileExists: null, accountsOnDisk: null });
  } catch (e) {
    survived = false;
  }
  check('missing input does not throw', survived);
  check('missing input falls back to the create screen', rule.decide().mode === 'create');
}

console.log('');
console.log(checks + ' checks, ' + failures + ' failure(s)');
process.exit(failures ? 1 : 0);
