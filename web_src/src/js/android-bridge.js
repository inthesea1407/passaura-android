(function () {
  'use strict';

  const native = !!window.PassAuraAndroid;
  let unlockWaiter = null;
  let saveWaiter = null;
  let driveUploadWaiter = null;
  const resumeHandlers = [];

  const pendingJobs = new Map();
  function settleJob(id, json) {
    const f = pendingJobs.get(id);
    if (!f) return;
    pendingJobs.delete(id);
    let data = null;
    try { data = JSON.parse(json); } catch (_) { data = { error: 'parse', hops: [], apps: [] }; }
    f(data);
  }

  window.PassAuraNative = {
    isAndroid: native,

    // ---- async native jobs: the answer comes back through onTraceDone / onAppScanDone
    traceRedirects(url) {
      return new Promise((resolve, reject) => {
        if (!native || !window.PassAuraAndroid.traceRedirects) { reject(new Error('unsupported')); return; }
        const id = 't' + Date.now() + Math.random().toString(36).slice(2, 7);
        const timer = setTimeout(() => { pendingJobs.delete(id); reject(new Error('timeout')); }, 40000);
        pendingJobs.set(id, j => { clearTimeout(timer); resolve(j); });
        try { if (!window.PassAuraAndroid.traceRedirects(id, String(url))) { pendingJobs.delete(id); clearTimeout(timer); reject(new Error('refused')); } }
        catch (e) { pendingJobs.delete(id); clearTimeout(timer); reject(e); }
      });
    },
    onTraceDone(id, json) { settleJob(id, json); },

    scanInstalledApps(hashApks) {
      return new Promise((resolve, reject) => {
        if (!native || !window.PassAuraAndroid.scanInstalledApps) { reject(new Error('unsupported')); return; }
        const id = 'a' + Date.now() + Math.random().toString(36).slice(2, 7);
        const timer = setTimeout(() => { pendingJobs.delete(id); reject(new Error('timeout')); }, 180000);
        pendingJobs.set(id, j => { clearTimeout(timer); resolve(j); });
        try { if (!window.PassAuraAndroid.scanInstalledApps(id, !!hashApks)) { pendingJobs.delete(id); clearTimeout(timer); reject(new Error('refused')); } }
        catch (e) { pendingJobs.delete(id); clearTimeout(timer); reject(e); }
      });
    },
    onAppScanDone(id, json) { settleJob(id, json); },
    resetAppSignerPins() { try { window.PassAuraAndroid.resetAppSignerPins(); } catch (_) {} },
    hasAsyncJobs: native && !!window.PassAuraAndroid.traceRedirects,

    openExternalUrl(url) {
      if (!native || !window.PassAuraAndroid.openExternalUrl) return false;
      try { return !!window.PassAuraAndroid.openExternalUrl(String(url || '')); } catch (_) { return false; }
    },

    storageInfo() {
      if (!native) return null;
      try {
        return JSON.parse(window.PassAuraAndroid.getStorageInfo());
      } catch (_) {
        return null;
      }
    },

    getVault() {
      return native ? (window.PassAuraAndroid.getVault() || '') : null;
    },

    saveVault(payload) {
      return native ? !!window.PassAuraAndroid.saveVault(payload) : false;
    },

    deleteVault() {
      return native ? !!window.PassAuraAndroid.deleteVault() : false;
    },

    /** Full erase: the vault, every copy of it, the Autofill mirror and its audit log, the cookie
     *  vault, the decoy shadow and the in-app backups. False when something is still on disk. */
    eraseAllData() {
      if (!native || typeof window.PassAuraAndroid.eraseAllData !== 'function') return false;
      return !!window.PassAuraAndroid.eraseAllData();
    },

    cacheStatus() {
      if (!native) return null;
      try {
        return JSON.parse(window.PassAuraAndroid.getCacheStatus());
      } catch (_) {
        return null;
      }
    },

    clearCache() {
      if (native) window.PassAuraAndroid.clearCache();
    },

    canUseDeviceUnlock() {
      return native && !!window.PassAuraAndroid.canUseDeviceUnlock();
    },

    // Fingerprint / device-lock login: the session keys are wrapped by an
    // Android Keystore key that needs a fresh device unlock.
    canUseBiometricLogin() {
      return native && typeof window.PassAuraAndroid.bioWrap === 'function' &&
        !!window.PassAuraAndroid.canUseDeviceUnlock();
    },

    bioWrap(secret) {
      if (!native || typeof window.PassAuraAndroid.bioWrap !== 'function') return '';
      try { return window.PassAuraAndroid.bioWrap(secret) || ''; } catch (_) { return ''; }
    },

    bioUnwrap(blob) {
      if (!native || typeof window.PassAuraAndroid.bioUnwrap !== 'function') return '';
      try { return window.PassAuraAndroid.bioUnwrap(blob) || ''; } catch (_) { return ''; }
    },

    bioClear() {
      try { if (native && window.PassAuraAndroid.bioClear) window.PassAuraAndroid.bioClear(); } catch (_) {}
    },

    isAutofillServiceEnabled() {
      return native && !!window.PassAuraAndroid.isAutofillServiceEnabled();
    },

    requestAutofillService() {
      if (native && window.PassAuraAndroid.requestAutofillService) {
        window.PassAuraAndroid.requestAutofillService();
      } else if (native) {
        window.PassAuraAndroid.openAutofillSettings();
      }
    },

    openAutofillSettings() {
      if (native) window.PassAuraAndroid.openAutofillSettings();
    },

    openQuickCopy() {
      if (!native || !window.PassAuraAndroid.openQuickCopy) return false;
      try { window.PassAuraAndroid.openQuickCopy(); return true; } catch (_) { return false; }
    },

    requestDeviceUnlock() {
      if (!native) return Promise.resolve(false);

      return new Promise((resolve) => {
        unlockWaiter = resolve;
        try {
          window.PassAuraAndroid.requestDeviceUnlock();
        } catch (_) {
          unlockWaiter = null;
          resolve(false);
        }
      });
    },

    onDeviceUnlock(success) {
      if (unlockWaiter) {
        const resolve = unlockWaiter;
        unlockWaiter = null;
        resolve(!!success);
      }
    },

    // ---- Files (system "save as" picker; WebView cannot download blob: URLs) ----
    saveFile(fileName, mime, text) {
      if (!native || !window.PassAuraAndroid.saveFile) return Promise.resolve(false);
      return new Promise((resolve) => {
        saveWaiter = resolve;
        try {
          window.PassAuraAndroid.saveFile(fileName, mime, text);
        } catch (_) {
          saveWaiter = null;
          resolve(false);
        }
      });
    },

    onFileSaved(success) {
      if (saveWaiter) {
        const resolve = saveWaiter;
        saveWaiter = null;
        resolve(!!success);
      }
    },

    hasDriveFolder() {
      return native && !!window.PassAuraAndroid.hasDriveFolder();
    },

    chooseDriveFolder() {
      if (native && window.PassAuraAndroid.chooseDriveFolder) window.PassAuraAndroid.chooseDriveFolder();
    },

    uploadSyncToDrive(fileName, mime, text) {
      if (!native || !window.PassAuraAndroid.uploadSyncToDrive) return Promise.resolve(false);
      return new Promise((resolve) => {
        driveUploadWaiter = resolve;
        try {
          window.PassAuraAndroid.uploadSyncToDrive(fileName, mime, text);
        } catch (_) {
          driveUploadWaiter = null;
          resolve(false);
        }
      });
    },

    onDriveUpload(success) {
      if (driveUploadWaiter) {
        const resolve = driveUploadWaiter;
        driveUploadWaiter = null;
        resolve(!!success);
      }
    },

    isCameraGranted() {
      return native && !!window.PassAuraAndroid.isCameraGranted();
    },

    requestCameraPermission() {
      if (native && window.PassAuraAndroid.requestCameraPermission) window.PassAuraAndroid.requestCameraPermission();
    },

    canDrawOverlays() {
      return native && !!window.PassAuraAndroid.canDrawOverlays();
    },

    requestOverlayPermission() {
      if (native && window.PassAuraAndroid.requestOverlayPermission) window.PassAuraAndroid.requestOverlayPermission();
    },

    requestAutofillAndSavePermission() {
      if (native && window.PassAuraAndroid.requestAutofillAndSavePermission) window.PassAuraAndroid.requestAutofillAndSavePermission();
      else if (native) this.requestAutofillService();
    },

    // ---- Autofill mirror ----
    setAutofillCredentials(list) {
      if (!native || !window.PassAuraAndroid.setAutofillCredentials) return -1;
      try { return window.PassAuraAndroid.setAutofillCredentials(JSON.stringify(list)); }
      catch (_) { return -1; }
    },

    getPendingAutofill() {
      if (!native || !window.PassAuraAndroid.getPendingAutofill) return [];
      try { return JSON.parse(window.PassAuraAndroid.getPendingAutofill() || '[]'); }
      catch (_) { return []; }
    },

    markAutofillSynced(ids) {
      if (!native || !window.PassAuraAndroid.markAutofillSynced) return false;
      try { return !!window.PassAuraAndroid.markAutofillSynced(JSON.stringify(ids)); }
      catch (_) { return false; }
    },

    openCredentialProviderSettings() {
      if (native && window.PassAuraAndroid.openCredentialProviderSettings) {
        try { window.PassAuraAndroid.openCredentialProviderSettings(); return true; } catch (_) {}
      }
      return false;
    },

    haptic() {
      try { if (native && window.PassAuraAndroid.haptic) window.PassAuraAndroid.haptic(); } catch (_) {}
    },

    onResume(handler) {
      if (typeof handler === 'function') { resumeHandlers.push(handler); return; }
      resumeHandlers.forEach((h) => { try { h(); } catch (_) {} });
    },

    openOtherApp(key) {
      if (!native || !window.PassAuraAndroid.openOtherApp) return 'unavailable';
      try { return String(window.PassAuraAndroid.openOtherApp(String(key || ''))); } catch (_) { return 'failed'; }
    },

    exportPax(password) {
      return native ? window.PassAuraAndroid.exportPax(password) : '';
    },

    listBackups() {
      if (!native) return [];
      try {
        return JSON.parse(window.PassAuraAndroid.listBackups());
      } catch (_) {
        return [];
      }
    },

    importPaxPreview(fileName, password) {
      if (!native) return null;
      const json = window.PassAuraAndroid.importPaxPreview(
        fileName, password);
      return json || null;
    },

    /** Checks a backup password without writing anything: ok | bad-file | wrong-password | not-a-vault. */
    checkBackup(fileName, password) {
      if (!native || typeof window.PassAuraAndroid.checkBackup !== 'function') return 'unsupported';
      return window.PassAuraAndroid.checkBackup(fileName, password) || 'bad-file';
    },

    /** Replaces the whole vault with a .pax backup. The native side takes a safety copy first and
     *  returns a status code; nothing is written on a wrong password or a damaged file. */
    restoreFromPax(fileName, password) {
      if (!native || typeof window.PassAuraAndroid.restoreFromPax !== 'function') return 'unsupported';
      return window.PassAuraAndroid.restoreFromPax(fileName, password) || 'write-failed';
    },

    listSafetyCopies() {
      if (!native || typeof window.PassAuraAndroid.listSafetyCopies !== 'function') return [];
      try {
        return JSON.parse(window.PassAuraAndroid.listSafetyCopies());
      } catch (_) {
        return [];
      }
    },

    restoreSafetyCopy(fileName) {
      if (!native || typeof window.PassAuraAndroid.restoreSafetyCopy !== 'function') return 'unsupported';
      return window.PassAuraAndroid.restoreSafetyCopy(fileName) || 'write-failed';
    }
  };
})();
