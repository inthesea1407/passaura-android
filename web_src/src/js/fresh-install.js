/**
 * Which first screen a launch gets: create the vault, unlock it, or say the vault is unreadable.
 *
 * Why this file exists (3.12.16 regression, seen on a fresh install on Android 14, versionCode 342):
 * the app decides "there is a vault on this device" from the vault FILE existing. But the app writes
 * its own bootstrap record (db_metadata, written by DBManager.initMetadata() on every first launch)
 * into that same file, so on a brand-new install the file exists within the first second, before any
 * password was ever set. The 3.12.16 rule read that file as "a vault is already here", hid the confirm
 * field, and refused to create a vault - a new user could never get in.
 *
 * The file is therefore not the question. The questions are:
 *   - is there an auth record?      -> this device has a vault: ask for the password.
 *   - is there an account on disk?  -> the file holds data but no auth record: damaged or foreign
 *                                      vault. Never create over it.
 *   - neither?                      -> first install, even if a bootstrap-only file exists: create.
 * A read failure is not evidence of emptiness either: it stays "unreadable" and creation stays closed.
 *
 * Kept readable (the packed build minifies it) so the rule can be tested on node without a phone:
 * see web_src/test/fresh-install.mjs.
 */
(function () {
  'use strict';

  var CREATE = 'create';
  var LOGIN = 'login';
  var UNREADABLE = 'unreadable';

  function decision(mode, showConfirm, allowCreate) {
    return { mode: mode, showConfirm: !!showConfirm, allowCreate: !!allowCreate };
  }

  /**
   * @param {{readFailed?: boolean, hasAuthRecord?: boolean, vaultFileExists?: boolean,
   *          accountsOnDisk?: boolean}} input
   * @returns {{mode: string, showConfirm: boolean, allowCreate: boolean}}
   */
  function decide(input) {
    var s = input || {};
    // A failed read says nothing about what the file holds. Creating over it would destroy it.
    if (s.readFailed) return decision(UNREADABLE, false, false);
    if (s.hasAuthRecord) return decision(LOGIN, false, false);
    if (s.vaultFileExists && s.accountsOnDisk) return decision(UNREADABLE, false, false);
    // No auth record and no accounts: a first install. A vault file may already exist because the app
    // wrote its own bootstrap settings into it - that is not a vault, and the create screen must stay.
    return decision(CREATE, true, true);
  }

  var api = { decide: decide, CREATE: CREATE, LOGIN: LOGIN, UNREADABLE: UNREADABLE };
  if (typeof window !== 'undefined') window.PassAuraFreshInstall = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
