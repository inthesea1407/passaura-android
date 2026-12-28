// ==========================================================================
// GLOBAL ERROR VISIBILITY
// Nothing in this app should ever fail silently. Any uncaught exception or
// rejected promise anywhere (including inside library code, event handlers,
// or async functions whose errors weren't awaited) is logged here in full
// (message + stack) AND surfaced as a toast, so a blank screen always comes
// with a visible, readable cause — even on a device/preview with no devtools
// console open.
window.addEventListener('error', (e) => {
    console.error('[UNCAUGHT ERROR]', e.message, '\n', 'at', e.filename + ':' + e.lineno + ':' + e.colno, '\n', e.error?.stack || '(no stack available)');
    try { window.__passAuraShowFatal?.(`${typeof t === 'function' ? t('unexpectedErrorConsole') : 'Unexpected error'}: ${e.message}`); } catch (_) {}
});
window.addEventListener('unhandledrejection', (e) => {
    console.error('[UNHANDLED PROMISE REJECTION]', e.reason?.message || e.reason, '\n', e.reason?.stack || '(no stack available)');
    try { window.__passAuraShowFatal?.(`${typeof t === 'function' ? t('unexpectedErrorConsole') : 'Unexpected error'} (Promise): ${e.reason?.message || e.reason}`); } catch (_) {}
});

// Every dynamic HTML string in this app MUST be assigned through this helper,
// which sanitizes it with DOMPurify first. (Trusted Types enforcement was
// removed from the CSP — see index.html — because this preview environment
// throws "This document requires 'TrustedHTML' assignment" on every single
// innerHTML write no matter how the createPolicy fallback was structured.
// DOMPurify's sanitization is the actual XSS defense here; the Trusted Types
// wrapper was pure defense-in-depth that this environment can't reliably
// support, so it's no longer worth the fragility.)
// DOMPurify removes inline onerror handlers, so broken brand logos are handled here (capture phase, images do not bubble errors).
document.addEventListener('error', (ev) => {
    const img = ev.target;
    if (img && img.tagName === 'IMG' && img.classList && img.classList.contains('brand-logo-img')) {
        img.style.display = 'none';
        const fb = img.nextElementSibling;
        if (fb) fb.style.display = 'flex';
    }
}, true);

function setSafeHTML(el, html) {
    if (!el) { console.error('[setSafeHTML] target element is null/undefined — check the ID passed to getElementById.'); return; }
    try {
        el.innerHTML = DOMPurify.sanitize(html);
    } catch (err) {
        // Never let a sanitize/render failure disappear silently again — log
        // the full error AND paint it directly into the target element, so a
        // blank section always shows its own cause on screen.
        console.error('[setSafeHTML failed] element:', el.id || el, '\nerror:', err.message, '\nstack:', err.stack);
        try {
            el.innerText = `⚠️ خطأ في العرض (setSafeHTML): ${err.message}`;
        } catch (_) { /* nothing more we can do */ }
    }
}


// Android native device-unlock helper. The existing WebAuthn biometric flow
// remains available; this is an additional Android system-auth option when
// running inside the native shell.
async function requestPassAuraDeviceUnlock() {
    if (!window.PassAuraNative?.isAndroid) return false;
    if (!window.PassAuraNative.canUseDeviceUnlock()) return false;
    // The system lock screen covers the app while it is open; that must not
    // trigger the "app went to background" auto-lock in the middle of unlocking.
    window.__passAuraUnlocking = true;
    try {
        return await window.PassAuraNative.requestDeviceUnlock();
    } finally {
        setTimeout(() => { window.__passAuraUnlocking = false; }, 1500);
    }
}
function passAuraToHex(bytes) {
    return Array.from(bytes, b => (b & 255).toString(16).padStart(2, '0')).join('');
}
function passAuraFromHex(hex) {
    const out = [];
    for (let i = 0; i + 1 < hex.length; i += 2) out.push(parseInt(hex.substr(i, 2), 16));
    return out;
}
window.requestPassAuraDeviceUnlock = requestPassAuraDeviceUnlock;

class PassAuraApp {
    constructor() {
        this.worker = CryptoManager.worker;
        this.sessionKeys = null;
        this.decryptedAccounts = [];
        // The local link scanner compares links against the user's saved sites (read-only, never leaves the device).
        window.PassAuraKnownDomains = () => (this.isDecoyMode ? [] : (this.decryptedAccounts || []).map(a => a.url || a.importUrl || '').filter(Boolean));
        this.displayedAccounts = [];
        this.categoryFilter = 'الكل';
        this.lockTimer = null;
        this.currentEditId = null;
        this.searchTimeout = null;
        this.totpTimer = null;
        this.isDecoyMode = false;
        this.failedAttempts = 0;
        this.autoLockMinutes = 5;
        this.lastActivityAt = Date.now();
        try {
            this.initDOM();
            this.bindEvents();
        } catch (err) {
            console.error('[FATAL] App failed during initDOM/bindEvents — likely a missing element ID in index.html:', err.message, '\n', err.stack);
            this.showFatalError(`${typeof t === 'function' ? t('uiLoadFailed') || 'UI failed to load' : 'UI failed to load'}: ${err.message}`);
            return;
        }
        this.initStorageErrorNotice();
        this.checkAuthStatus();
    }

    // Last-resort visible error banner: used when something breaks badly
    // enough that normal toasts/renders can't be trusted to work either.
    // Exposed on window so the global error/unhandledrejection listeners
    // (registered before this class even loads) can reach it too.
    showFatalError(message) {
        // Errors caused by closing the session on purpose (auto-lock) are not failures.
        if (/SESSION_CLOSED/.test(String(message)) || (!this.sessionKeys && /No active session/.test(String(message)))) return;
        console.error('[FATAL]', message);
        let banner = document.getElementById('fatalErrorBanner');
        if (!banner) {
            banner = document.createElement('div');
            banner.id = 'fatalErrorBanner';
            banner.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99999;background:#7f1d1d;color:#fff;padding:12px;font-size:13px;white-space:pre-wrap;max-height:40vh;overflow:auto;';
            banner.style.direction = (typeof PassAuraI18n !== 'undefined' && PassAuraI18n.current === 'en') ? 'ltr' : 'rtl';
            banner.style.textAlign = 'start';
            document.body.prepend(banner);
        }
        const line = document.createElement('div');
        line.style.marginBottom = '6px';
        line.textContent = `⚠️ ${message}`;
        banner.appendChild(line);
    }

    // Storage could not be opened: an unreadable vault, no IndexedDB, or a
    // WebView that threw before the first screen finished. A red banner over a
    // dead screen is not an answer, and neither is closing the app. The user
    // gets a screen that says what happened, that their data was not touched,
    // and a retry button. Nothing in here writes to storage.
    showStorageFailure(err, detail) {
        const message = String((err && err.message) || err || '');
        console.error('[STORAGE FAILED]', message, detail ? '\n' + detail : '');
        const lang = (typeof PassAuraI18n !== 'undefined' && PassAuraI18n.current) ? PassAuraI18n.current : 'ar';
        const txt = (key, fallback) => {
            const value = (typeof t === 'function') ? t(key) : key;
            return value === key ? fallback : value;
        };
        const old = document.getElementById('storageFailureScreen');
        if (old && old.parentNode) old.parentNode.removeChild(old);

        const screen = document.createElement('div');
        screen.id = 'storageFailureScreen';
        screen.setAttribute('role', 'alertdialog');
        screen.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:100000;background:rgba(9,12,20,.97);color:#fff;' +
            'display:flex;flex-direction:column;justify-content:center;gap:14px;padding:26px;font-size:15px;line-height:1.6;overflow:auto;' +
            (lang === 'en' ? 'direction:ltr;text-align:left;' : 'direction:rtl;text-align:right;');

        const title = document.createElement('div');
        title.style.cssText = 'font-size:19px;font-weight:700;';
        title.textContent = '⚠️ ' + txt('storageFailTitle', 'تعذر فتح خزنة PassAura');

        const body = document.createElement('div');
        body.textContent = txt('storageFailBody', 'لم يتمكن التطبيق من الوصول إلى التخزين المحلي على هذا الجهاز، ولم يتم حذف بياناتك ولم تُستبدل. حدّث "عرض نظام أندرويد" (Android System WebView) من متجر Play، أو أغلق التطبيق وافتحه مرة أخرى، ثم أعد المحاولة.');

        const retry = document.createElement('button');
        retry.type = 'button';
        retry.style.cssText = 'padding:14px 18px;border-radius:12px;border:0;background:#245cc1;color:#fff;font-size:16px;font-weight:600;';
        retry.textContent = txt('storageFailRetry', 'إعادة المحاولة');
        retry.addEventListener('click', () => {
            if (screen.parentNode) screen.parentNode.removeChild(screen);
            if (this.authSubmitBtn) this.authSubmitBtn.disabled = false;
            this.checkAuthStatus();
        });

        const diag = document.createElement('div');
        diag.style.cssText = 'font-size:12px;opacity:.7;white-space:pre-wrap;word-break:break-word;';
        diag.textContent = txt('storageFailDiag', 'تفاصيل التشخيص: ') + (detail || message) +
            (window.PassAuraCompat ? '\n' + window.PassAuraCompat.report() : '');

        screen.appendChild(title);
        screen.appendChild(body);
        screen.appendChild(retry);
        screen.appendChild(diag);
        document.body.appendChild(screen);
        if (this.authSubmitBtn) this.authSubmitBtn.disabled = true;
    }

    initDOM() {
        this.authScreen = document.getElementById('authScreen');
        this.mainApp = document.getElementById('mainApp');
        this.masterInput = document.getElementById('masterPasswordInput');
        this.confirmInput = document.getElementById('confirmPasswordInput');
        this.confirmGroup = document.getElementById('confirmGroup');
        this.authTitle = document.getElementById('authTitle');
        this.authBtnText = document.getElementById('authBtnText');
        this.authSubmitBtn = document.getElementById('authSubmitBtn');
        this.biometricBtn = document.getElementById('biometricBtn');
        this.biometricGroup = document.getElementById('biometricGroup');
        this.autoDecoyToggle = document.getElementById('autoDecoyOnFailToggle');
        this.tabs = document.querySelectorAll('.nav-tab');
        this.tabContents = document.querySelectorAll('.tab-content');
        this.searchInput = document.getElementById('searchInput');
        this.sortSelect = document.getElementById('sortSelect');
        this.accountsContainer = document.getElementById('accountsContainer');
        this.statsGrid = document.getElementById('statsGrid');
        this.accountModal = document.getElementById('accountModal');
        this.generatorModal = document.getElementById('generatorModal');
        this.saveForm = document.getElementById('saveAccountForm');
        this.modalTitle = document.getElementById('modalTitle');
        this.platformName = document.getElementById('platformName');
        this.accountEmail = document.getElementById('accountEmail');
        this.accountPassword = document.getElementById('accountPassword');
        this.totpSecret = document.getElementById('totpSecret');
        this.isFavorite = document.getElementById('isFavorite');
        this.weakPasswordWarning = document.getElementById('weakPasswordWarning');
        this.passLength = document.getElementById('passLength');
        this.lengthVal = document.getElementById('lengthVal');
        this.incUpper = document.getElementById('incUpper');
        this.incLower = document.getElementById('incLower');
        this.incNumbers = document.getElementById('incNumbers');
        this.incSymbols = document.getElementById('incSymbols');
        this.generatedPassText = document.getElementById('generatedPassText');
        this.strengthBar = document.getElementById('strengthBar');
        this.strengthText = document.getElementById('strengthText');
    }

    setSettingsFullscreen(active) {
        document.body.classList.toggle('settings-fullscreen', !!active);
        if (active) {
            window.scrollTo({ top: 0, behavior: 'instant' });
            document.getElementById('settingsTab')?.scrollTo({ top: 0, behavior: 'instant' });
            this.refreshAutofillStatus();
            this.refreshAutofillPermissionUI();
        }
    }

    bindEvents() {
        this.authSubmitBtn.addEventListener('click', () => this.handleAuth());
        document.getElementById('openPassAuraTransferBtn')?.addEventListener('click', () => { if (window.PassAuraAndroid && typeof window.PassAuraAndroid.openTransferCenter === 'function') window.PassAuraAndroid.openTransferCenter(); else this.showToast('ℹ️', 'ميزة النقل متاحة في تطبيق أندرويد فقط.'); });
        document.getElementById('transferPasswordsEncBtn')?.addEventListener('click', () => this.transferPasswords(true));
        document.getElementById('transferPasswordsPlainBtn')?.addEventListener('click', () => this.transferPasswords(false));
        this.biometricBtn.addEventListener('click', () => this.handleBiometricAuth());
        document.getElementById('lockBtn').addEventListener('click', () => this.lockApp());
        document.addEventListener('click', () => this.lastActivityAt = Date.now(), {passive:true});
        this.tabs.forEach(tab => {
            tab.addEventListener('click', () => {
                const target = document.getElementById(tab.dataset.tab + 'Tab');
                if (!target) return;
                this.tabs.forEach(t => t.classList.remove('active'));
                this.tabContents.forEach(c => c.classList.remove('active'));
                tab.classList.add('active');
                target.classList.add('active');
                this.setSettingsFullscreen(tab.dataset.tab === 'settings');
                if (tab.dataset.tab === 'home') this.renderHomeDashboard();
                if (tab.dataset.tab === 'security') this.renderSecurityCenter();
                if (tab.dataset.tab === 'audit') this.renderAuditLog();
                if (tab.dataset.tab === 'settings') this.renderTrashBin();
                if (tab.dataset.tab === 'vault') this.performSearch(this.searchInput?.value || '');
            });
        });
        const globalSearch = document.getElementById('globalSearchInput');
        if (globalSearch) {
            globalSearch.addEventListener('input', e => {
                if (this.searchInput) this.searchInput.value = e.target.value;
                const vaultTab = document.querySelector('[data-tab="vault"]');
                const target = document.getElementById('vaultTab');
                if (vaultTab && target && e.target.value.trim()) {
                    this.tabs.forEach(t => t.classList.remove('active'));
                    this.tabContents.forEach(c => c.classList.remove('active'));
                    vaultTab.classList.add('active'); target.classList.add('active');
                    this.setSettingsFullscreen(false);
                }
                this.performSearch(e.target.value);
            });
            globalSearch.addEventListener('keydown', e => {
                if (e.key === 'Enter') { e.preventDefault(); document.querySelector('[data-tab="vault"]')?.click(); }
            });
        }
        const modeBtn = document.querySelector('.premium-mode-btn');
        if (modeBtn) modeBtn.addEventListener('click', () => {
            if (window.PassAuraTheme) { window.PassAuraTheme.toggle(); return; }
            document.documentElement.classList.toggle('dark');
            localStorage.setItem('passaura_premium_dark', document.documentElement.classList.contains('dark') ? '1' : '0');
        });
        const langBtn = document.querySelector('.premium-lang-btn');
        if (langBtn) langBtn.addEventListener('click', () => window.PassAuraI18n?.toggle?.());
        this.searchInput.addEventListener('input', (e) => {
            clearTimeout(this.searchTimeout);
            this.searchTimeout = setTimeout(() => this.performSearch(e.target.value), 300);
        });
        this.sortSelect.addEventListener('change', () => this.performSearch(this.searchInput.value));
        document.querySelectorAll('.vault-chip').forEach(chip => chip.addEventListener('click', () => {
            document.querySelectorAll('.vault-chip').forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
            this.categoryFilter = chip.dataset.category || 'الكل';
            this.performSearch(this.searchInput.value);
        }));
        document.getElementById('openAddModalBtn').addEventListener('click', () => this.openAccountModal());
        document.getElementById('closeModalBtn').addEventListener('click', () => this.closeAccountModal());
        this.saveForm.addEventListener('submit', (e) => this.saveAccount(e));
        this.accountPassword.addEventListener('input', () => this.checkPasswordStrength(this.accountPassword.value));
        document.getElementById('openGeneratorBtn').addEventListener('click', () => { this.generatorModal.classList.add('active'); this.generateNewPassword(); });
        const openGeneratorFromHome = () => { this.generatorModal.classList.add('active'); this.generateNewPassword(); };
        document.getElementById('openGeneratorTabBtn')?.addEventListener('click', openGeneratorFromHome);
        document.getElementById('homeGeneratorBtn')?.addEventListener('click', openGeneratorFromHome);
        document.getElementById('homeAddLoginBtn')?.addEventListener('click', () => this.openAccountModal());
        document.getElementById('homeAddCardBtn')?.addEventListener('click', () => { this.openAccountModal(); const c=document.getElementById('accountCategory'); if(c) c.value='المدفوعات'; });
        document.getElementById('homeAddIdentityBtn')?.addEventListener('click', () => { this.openAccountModal(); const c=document.getElementById('accountCategory'); if(c) c.value='أخرى'; this.platformName.value='هوية جديدة'; });
        document.getElementById('homeAddNoteBtn')?.addEventListener('click', () => { this.openAccountModal(); const c=document.getElementById('accountCategory'); if(c) c.value='أخرى'; this.platformName.value='ملاحظة آمنة'; });
        document.getElementById('homeOpenVaultBtn')?.addEventListener('click', () => document.querySelector('[data-tab="vault"]')?.click());
        document.getElementById('homeSecurityOrb')?.addEventListener('click', () => document.querySelector('[data-tab="security"]')?.click());
        document.getElementById('homeSecurityActions')?.addEventListener('click', e => { if (e.target.closest('[data-open-security]')) document.querySelector('[data-tab="security"]')?.click(); });
        document.getElementById('closeGeneratorBtn').addEventListener('click', () => this.generatorModal.classList.remove('active'));
        document.getElementById('generateNewPassBtn').addEventListener('click', () => this.generateNewPassword());
        document.getElementById('useThisPassBtn').addEventListener('click', () => {
            this.accountPassword.value = this.generatedPassText.textContent;
            this.checkPasswordStrength(this.generatedPassText.textContent);
            this.generatorModal.classList.remove('active');
        });
        document.getElementById('copyGeneratedBtn').addEventListener('click', () => { SecureClipboard.copy(this.generatedPassText.textContent); this.showToast('📋', t('copiedToast')); });
        this.passLength.addEventListener('input', (e) => { this.lengthVal.textContent = e.target.value; this.generateNewPassword(); });
        [this.incUpper, this.incLower, this.incNumbers, this.incSymbols].forEach(el => el.addEventListener('change', () => this.generateNewPassword()));
        const enableBiometricBtn = document.getElementById('enableBiometricBtn');
        if (enableBiometricBtn) enableBiometricBtn.addEventListener('click', () => this.enableBiometricUnlock());
        document.getElementById('changeMasterPassBtn').addEventListener('click', () => this.changeMasterPassword());
        document.getElementById('setupPanicModeBtn').addEventListener('click', () => this.setupPanicMode());
        if (this.autoDecoyToggle) this.autoDecoyToggle.addEventListener('change', async (e) => {
            if (this.isDecoyMode) { e.target.checked = !e.target.checked; return this.decoyBlocks('panicSetup'); }
            await DBManager.saveRecord('settings', { key: 'auto_decoy_on_fail', enabled: e.target.checked, threshold: 3 });
            this.showToast(e.target.checked ? '🚨' : '➖', e.target.checked ? t('autoDecoyEnabledToast') : t('optionDisabledToast'));
        });
        document.getElementById('exportBtn').addEventListener('click', () => this.exportBackup());
        document.getElementById('importBtnTrigger').addEventListener('click', () => document.getElementById('importFile').click());
        document.getElementById('importFile').addEventListener('change', (e) => this.importBackup(e));
        const csvImportBtn = document.getElementById('csvImportBtn');
        const csvPlainExportBtn = document.getElementById('csvPlainExportBtn');
        const csvEncryptedExportBtn = document.getElementById('csvEncryptedExportBtn');
        const csvImportFile = document.getElementById('csvImportFile');
        if (csvImportBtn && csvImportFile) csvImportBtn.addEventListener('click', () => csvImportFile.click());
        if (csvImportFile) csvImportFile.addEventListener('change', (e) => this.importCSV(e));
        const csvGuideOpenBtn = document.getElementById('csvGuideOpenBtn');
        const csvGuideScreen = document.getElementById('csvGuideScreen');
        const csvGuideBackBtn = document.getElementById('csvGuideBackBtn');
        const csvSourceApp = document.getElementById('csvSourceApp');
        const csvGuideInstructions = document.getElementById('csvGuideInstructions');
        const csvGuideChooseFileBtn = document.getElementById('csvGuideChooseFileBtn');
        const csvOpenAppBtn = document.getElementById('csvOpenAppBtn');
        if (csvGuideOpenBtn && csvGuideScreen) csvGuideOpenBtn.addEventListener('click', () => {
            csvGuideScreen.hidden = false;
            csvGuideOpenBtn.hidden = true;
            csvGuideScreen.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        if (csvGuideBackBtn && csvGuideScreen && csvGuideOpenBtn) csvGuideBackBtn.addEventListener('click', () => {
            csvGuideScreen.hidden = true;
            csvGuideOpenBtn.hidden = false;
            csvGuideOpenBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
        const csvGuides = {
            bitwarden: { title: 'Bitwarden', steps: ['افتح Bitwarden وسجّل الدخول إلى خزنتك.', 'من Tools / الأدوات اختر Export Vault / تصدير الخزنة.', 'اختر CSV ثم أكّد التصدير حسب طلب التطبيق.', 'ارجع إلى PassAura واضغط «اختر ملف CSV للاستيراد» وحدد الملف الذي صدرته.'], note: 'قد تختلف أسماء القوائم حسب إصدار Bitwarden. لا تختَر JSON المشفّر إذا كنت تستخدم مستورد CSV.' },
            '1password': { title: '1Password', steps: ['افتح تطبيق 1Password 8 على الكمبيوتر وسجّل الدخول.', 'من File ← Export اختر الحساب ثم الصيغة «1PUX» (الأفضل: تحتفظ بكل شيء) أو CSV.', 'احفظ الملف، ثم في PassAura اضغط «اختر ملف للاستيراد» وحدد ملف .1pux (أو .csv / .1pif).', 'راجع الملخص قبل التأكيد، ثم احذف الملف نهائيًا بعد نجاح النقل.'], note: 'صيغة 1PUX تنقل: تسجيلات الدخول، رموز 2FA، البطاقات، الهويات، الملاحظات، الحسابات البنكية، مفاتيح API وSSH، كل الحقول المخصصة والروابط والوسوم والمفضلة وتاريخ كلمات المرور، والمرفقات (حتى 8 م.ب للملف). المحذوف يُتخطى، والمؤرشف يُستورد بوسم «مؤرشف». الملفات المشفّرة مدعومة: ملف 1PUX المحمي بكلمة مرور (ZIP بتشفير AES أو ZipCrypto) وخزنة .opvault بكلمة المرور الرئيسية (اختر ملفاتها كلها معًا أو ضعها في ZIP). التصدير متاح من تطبيق الكمبيوتر.' },
            dashlane: { title: 'Dashlane', steps: ['افتح Dashlane وابحث في Settings / الإعدادات عن Export data / تصدير البيانات.', 'اختر CSV إذا كان متاحًا واتبع تأكيدات التصدير.', 'ارجع إلى PassAura واضغط «اختر ملف CSV للاستيراد».'], note: 'توفر التصدير يختلف حسب المنصة والإصدار؛ إذا لم يظهر على الهاتف جرّب تطبيق سطح المكتب أو صفحة المساعدة الرسمية.' },
            lastpass: { title: 'LastPass', steps: ['افتح خزنة LastPass وابحث عن Advanced Options / الخيارات المتقدمة أو Export.', 'نفّذ التصدير إلى CSV بالطريقة التي يتيحها إصدارك.', 'ارجع إلى PassAura وحدد ملف CSV الناتج.'], note: 'قد تختلف خطوات التصدير بين إضافة المتصفح وتطبيق الهاتف.' },
            proton: { title: 'Proton Pass', steps: ['افتح Proton Pass وابحث عن Settings / الإعدادات ثم Export / تصدير.', 'اختر CSV أو صيغة CSV المتاحة، وحدد العناصر المطلوب تصديرها.', 'في PassAura اضغط «اختر ملف CSV للاستيراد» وحدد الملف.'], note: 'قد يتوفر التصدير في تطبيق سطح المكتب أو الويب قبل توفره على بعض إصدارات الهاتف.' },
            nordpass: { title: 'NordPass', steps: ['افتح NordPass وانتقل إلى Settings / الإعدادات.', 'ابحث عن Import/Export أو Export items واختر CSV إن توفر.', 'ارجع إلى PassAura وحدد ملف CSV الذي تم تصديره.'], note: 'قد يتطلب التصدير تطبيق الكمبيوتر أو صلاحية مالك الخزنة.' },
            keepass: { title: 'KeePass / KeePassXC', steps: ['افتح قاعدة البيانات محليًا في KeePass أو KeePassXC.', 'استخدم File → Export ثم اختر CSV إذا كان مناسبًا لإصدارك.', 'احفظ الملف في مكان خاص، ثم اختره من شاشة استيراد PassAura.'], note: 'ملف CSV المُصدّر غير مشفّر عادةً، حتى لو كانت قاعدة KeePass الأصلية مشفّرة.' },
            chrome: { title: 'Google Chrome / Google Password Manager', steps: ['افتح مدير كلمات المرور في Chrome أو Google Password Manager.', 'من الإعدادات ابحث عن Export passwords / تصدير كلمات المرور.', 'أكّد هوية المستخدم إن طُلب ذلك واحفظ ملف CSV.', 'ارجع إلى PassAura واختر الملف للاستيراد.'], note: 'قد لا يسمح إصدار الهاتف بالتصدير؛ عندها استخدم Chrome على الكمبيوتر أو مسار التصدير الرسمي المتاح لحسابك.' },
            firefox: { title: 'Mozilla Firefox', steps: ['افتح Firefox على الكمبيوتر وانتقل إلى كلمات المرور المحفوظة (about:logins).', 'افتح قائمة الخيارات واختر Export Logins / تصدير تسجيلات الدخول إن كانت متاحة.', 'احفظ CSV ثم اختره من PassAura للاستيراد.'], note: 'التصدير قد يحتاج تأكيد نظام التشغيل، ولا يتوفر بالطريقة نفسها في كل إصدار هاتف.' },
            edge: { title: 'Microsoft Edge', steps: ['افتح Edge وانتقل إلى Settings → Profiles → Passwords أو مدير كلمات المرور.', 'ابحث عن Export passwords / تصدير كلمات المرور واتبع التأكيدات.', 'ارجع إلى PassAura وحدد ملف CSV الناتج.'], note: 'قد يكون التصدير متاحًا من نسخة الكمبيوتر فقط حسب إصدار Edge وسياسات الجهاز.' },
            other: { title: 'تطبيق آخر / ملف CSV عام', steps: ['افتح التطبيق المصدر وابحث عن Export / تصدير أو Download data / تنزيل البيانات.', 'إذا طلب صيغة، اختر CSV (ملف نصي جدولي) وليس PDF.', 'في PassAura اضغط «اختر ملف CSV للاستيراد» وحدد الملف.', 'راجع عدد الحسابات التي تم استيرادها، وتحقق من عينة من أسماء المستخدمين والمواقع وكلمات المرور.'], note: 'يدعم PassAura أعمدة شائعة مثل name, url/login_uri, username/login_username, password/login_password, totp/login_totp وnotes/extra. قد تحتاج بعض الملفات إلى تعديل الأعمدة أولًا.' }
        };
        if (csvSourceApp && csvGuideInstructions) csvSourceApp.addEventListener('change', () => {
            const guide = csvGuides[csvSourceApp.value];
            if (!guide) { setSafeHTML(csvGuideInstructions, '<div class="csv-guide-empty"><span>👆</span><strong>اختر التطبيق أولًا</strong><p>ستظهر هنا خطوات التصدير والاستيراد بالتسلسل.</p></div>'); return; }
            const steps = guide.steps.map(step => `<li>${step}</li>`).join('');
            setSafeHTML(csvGuideInstructions, `<h4>${guide.title} — خطوات النقل</h4><ol class="csv-guide-steps">${steps}</ol><div class="csv-guide-note">💡 ${guide.note}</div>`);
            if (csvOpenAppBtn) {
                const canOpen = csvSourceApp.value !== 'other' && window.PassAuraNative && window.PassAuraNative.isAndroid;
                csvOpenAppBtn.hidden = !canOpen;
                if (canOpen) csvOpenAppBtn.textContent = '🚀 افتح ' + guide.title.split(' / ')[0] + ' الآن';
            }
        });
        if (csvOpenAppBtn) csvOpenAppBtn.addEventListener('click', () => {
            const key = csvSourceApp ? csvSourceApp.value : '';
            if (!key || !window.PassAuraNative || !window.PassAuraNative.isAndroid) { this.showToast('ℹ️', 'فتح التطبيقات متاح في تطبيق أندرويد فقط.'); return; }
            // Do not auto-lock the vault just because we are switching apps to export the CSV; re-arm after a few minutes.
            window.__passAuraUnlocking = true;
            clearTimeout(window.__passAuraOtherAppTimer);
            window.__passAuraOtherAppTimer = setTimeout(() => { window.__passAuraUnlocking = false; }, 5 * 60 * 1000);
            const r = window.PassAuraNative.openOtherApp(key);
            if (r === 'store') this.showToast('ℹ️', 'التطبيق غير مثبّت على هذا الجهاز، فتحت صفحته في المتجر.');
            else if (r === 'opened') this.showToast('✅', 'صدّر ملف CSV من التطبيق ثم ارجع إلى PassAura واختر الملف.');
            else { window.__passAuraUnlocking = false; this.showToast('⚠️', 'تعذر فتح التطبيق. افتحه يدويًا من الشاشة الرئيسية.'); }
        });
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden && window.__passAuraOtherAppTimer) { clearTimeout(window.__passAuraOtherAppTimer); window.__passAuraOtherAppTimer = null; setTimeout(() => { window.__passAuraUnlocking = false; }, 1500); }
        });
        if (csvGuideChooseFileBtn && csvImportFile) csvGuideChooseFileBtn.addEventListener('click', () => csvImportFile.click());
        if (csvPlainExportBtn) csvPlainExportBtn.addEventListener('click', () => this.exportCSV(false));
        if (csvEncryptedExportBtn) csvEncryptedExportBtn.addEventListener('click', () => this.exportCSV(true));
        // Feedback forms open a prefilled WhatsApp message; nothing is sent automatically.
        const bugPanel = document.getElementById('bugReportPanel');
        const suggestionPanel = document.getElementById('featureSuggestionPanel');
        const openFeedbackPanel = (panelToOpen) => {
            [bugPanel, suggestionPanel].forEach(panel => { if (panel) panel.hidden = panel !== panelToOpen; });
            panelToOpen?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        };
        document.getElementById('openBugReportBtn')?.addEventListener('click', () => openFeedbackPanel(bugPanel));
        document.getElementById('openFeatureSuggestionBtn')?.addEventListener('click', () => openFeedbackPanel(suggestionPanel));
        document.querySelectorAll('[data-feedback-close]').forEach(btn => btn.addEventListener('click', () => {
            const panel = document.getElementById(btn.dataset.feedbackClose);
            if (panel) panel.hidden = true;
        }));
        const sendFeedbackToWhatsApp = (message) => {
            const url = 'https://wa.me/InTheSea1407?text=' + encodeURIComponent(message);
            if (window.PassAuraNative?.isAndroid && window.PassAuraNative.openExternalUrl(url)) return;
            const opened = window.open(url, '_blank', 'noopener,noreferrer');
            if (!opened) window.location.href = url;
        };
        document.querySelectorAll('#competitorPricingCard a[href]').forEach(link => link.addEventListener('click', (event) => {
            if (window.PassAuraNative?.isAndroid) { event.preventDefault(); window.PassAuraNative.openExternalUrl(link.href); }
        }));
        document.getElementById('bugReportForm')?.addEventListener('submit', (event) => {
            event.preventDefault();
            const brand = document.getElementById('bugDeviceBrand')?.value || '';
            const model = document.getElementById('bugDeviceModel')?.value.trim() || 'غير محدد';
            const android = document.getElementById('bugAndroidVersion')?.value.trim() || 'غير محدد';
            const category = document.getElementById('bugCategory')?.value || '';
            const description = document.getElementById('bugDescription')?.value.trim() || '';
            if (!brand || !category || !description) { this.showToast('⚠️', 'أكمل نوع الهاتف ونوع المشكلة ووصفها أولًا.'); return; }
            sendFeedbackToWhatsApp(`بلاغ مشكلة — PassAura\nنوع الهاتف: ${brand}\nالموديل: ${model}\nإصدار النظام: ${android}\nنوع المشكلة: ${category}\nتفاصيل المشكلة:\n${description}`);
        });
        document.getElementById('featureSuggestionForm')?.addEventListener('submit', (event) => {
            event.preventDefault();
            const title = document.getElementById('suggestionTitle')?.value.trim() || '';
            const details = document.getElementById('suggestionDetails')?.value.trim() || '';
            if (!title || !details) { this.showToast('⚠️', 'اكتب اسم الميزة واشرح اقتراحك أولًا.'); return; }
            sendFeedbackToWhatsApp(`اقتراح ميزة جديدة — PassAura\nاسم الميزة: ${title}\nتفاصيل الاقتراح:\n${details}`);
        });

        const autofillBtn = document.getElementById('autofillSettingsBtn');
        if (autofillBtn) {
            autofillBtn.addEventListener('click', () => {
                if (window.PassAuraNative?.isAndroid) {
                    window.PassAuraNative.openAutofillSettings();
                } else {
                    this.showToast('ℹ️', t('autofillAndroidOnly'));
                }
            });
        }

        if (window.PassAuraNative?.isAndroid) {
            window.PassAuraNative.onResume(() => {
                this.refreshAutofillStatus();
                this.pullPendingAutofill().then(() => this.sessionKeys && this.reloadAccounts()).catch(() => {});
            });
        }
        const sheetEnable = document.getElementById('autofillSheetEnable');
        const sheetLater = document.getElementById('autofillSheetLater');
        if (sheetEnable) sheetEnable.addEventListener('click', () => { this.closeAutofillSheet(); window.PassAuraNative?.requestAutofillService(); });
        if (sheetLater) sheetLater.addEventListener('click', () => this.closeAutofillSheet(true));

        const cameraBtn = document.getElementById('requestCameraBtn');
        const overlayBtn = document.getElementById('requestOverlayBtn');
        const autofillSaveBtn = document.getElementById('requestAutofillSaveBtn');
        if (cameraBtn) cameraBtn.addEventListener('click', () => {
            if (window.PassAuraNative?.isAndroid) window.PassAuraNative.requestCameraPermission();
            else this.showToast('ℹ️', 'الكاميرا هنا تُدار من نظام Android.');
        });
        if (overlayBtn) overlayBtn.addEventListener('click', () => {
            if (window.PassAuraNative?.isAndroid) window.PassAuraNative.requestOverlayPermission();
            else this.showToast('ℹ️', 'صلاحية الظهور فوق التطبيقات متاحة على Android فقط.');
        });
        if (autofillSaveBtn) autofillSaveBtn.addEventListener('click', () => {
            if (window.PassAuraNative?.isAndroid) window.PassAuraNative.requestAutofillAndSavePermission();
            else this.showToast('ℹ️', 'الملء والحفظ التلقائي متاحان على Android فقط.');
        });

        const enableAutofillBtn = document.getElementById('enableAutofillBtn');
        const manageAutofillBtn = document.getElementById('manageAutofillBtn');
        if (enableAutofillBtn) enableAutofillBtn.addEventListener('click', () => {
            if (window.PassAuraNative?.isAndroid) {
                window.PassAuraNative.requestAutofillService?.();
                this.showToast('📱', 'اختر PassAura كمزود الملء التلقائي في Android.');
            } else {
                this.showToast('ℹ️', 'هذه الصلاحية متاحة على Android فقط.');
            }
        });
        if (manageAutofillBtn) manageAutofillBtn.addEventListener('click', () => {
            if (window.PassAuraNative?.isAndroid) window.PassAuraNative.openAutofillSettings();
            else this.showToast('ℹ️', 'إعدادات الملء التلقائي متاحة على Android فقط.');
        });
        if (window.PassAuraNative && window.PassAuraNative.isAndroid) {
            const nativeCard = document.getElementById('nativeBackupCard');
            if (nativeCard) nativeCard.style.display = 'block';
            const exportPaxBtn = document.getElementById('exportPaxBtn');
            const importPaxBtn = document.getElementById('importPaxBtn');
            if (exportPaxBtn) exportPaxBtn.addEventListener('click', () => this.exportPaxBackup());
            if (importPaxBtn) importPaxBtn.addEventListener('click', () => this.importPaxBackup());
            const restorePaxBtn = document.getElementById('restorePaxBtn');
            if (restorePaxBtn) restorePaxBtn.addEventListener('click', () => this.restoreFromPaxBackup());
            const safetyCopiesBtn = document.getElementById('safetyCopiesBtn');
            if (safetyCopiesBtn) safetyCopiesBtn.addEventListener('click', () => this.pickSafetyCopy());
            this.refreshSafetyCopies();
            this.refreshAutofillStatus();
        } else {
            const statusText = document.getElementById('autofillStatusText');
            if (statusText) statusText.textContent = t('autofillAndroidOnly');
            if (autofillBtn) autofillBtn.disabled = true;
        }
        document.getElementById('clearAllBtn').addEventListener('click', () => this.clearAllData());
        document.getElementById('checkBreachedBtn').addEventListener('click', () => this.checkBreachedPassword());
        this.bindIdentityCenter();
        this.bindV3Features();
        this.bindV121Features();
        this.accountsContainer.addEventListener('click', async (e) => {
            const btn = e.target.closest('button');
            if (!btn) return;
            const item = e.target.closest('.account-item');
            if (!item) return;
            if (e.target.closest('.btn-more')) {
                item.classList.toggle('actions-open');
                return;
            }
            const id = item.dataset.id;
            const acc = this.displayedAccounts.find(a => a.id === id);
            if (btn.classList.contains('btn-copy')) { const ok = await SecureClipboard.copy(acc.pass); this.showToast(ok ? '📋' : '⚠️', ok ? t('copiedToast') : 'تعذر الوصول إلى الحافظة.'); }
            else if (btn.classList.contains('btn-copy-user')) { if (!acc.email) return this.showToast('ℹ️', 'لا يوجد اسم مستخدم محفوظ.'); const ok = await SecureClipboard.copy(acc.email); this.showToast(ok ? '👤' : '⚠️', ok ? 'تم نسخ اسم المستخدم.' : 'تعذر الوصول إلى الحافظة.'); }
            else if (btn.classList.contains('btn-copy-totp')) { const code = TOTPManager.generate(acc.totp); if (code) { const ok = await SecureClipboard.copy(code); this.showToast(ok ? '📋' : '⚠️', ok ? t('copiedTotpToast') : 'تعذر الوصول إلى الحافظة.'); } }
            else if (btn.classList.contains('btn-edit')) { this.openAccountModal(acc); } 
            else if (btn.classList.contains('btn-fav')) { this.toggleFavorite(id); } 
            else if (btn.classList.contains('btn-delete')) { this.deleteAccount(id); }
        });
        ['mousemove', 'keydown', 'touchstart', 'scroll'].forEach(evt => {
            document.addEventListener(evt, () => { if (this.sessionKeys) this.resetLockTimer(); }, { passive: true });
        });
        document.addEventListener('visibilitychange', () => { if (document.hidden && this.sessionKeys && !window.__passAuraUnlocking) this.lockApp(); });
    }

    initStorageErrorNotice() {
        let last = 0;
        window.addEventListener('passaura-storage-error', (ev) => {
            const now = Date.now();
            if (now - last < 4000) return;
            last = now;
            const d = ev && ev.detail ? ev.detail : {};
            this.showToast('❌', (d.kind === 'read' ? 'تعذر قراءة الخزنة من الجهاز. ' : 'تعذر حفظ بياناتك على الجهاز. ') + (d.detail ? '(' + d.detail + ')' : ''));
        });
    }

    async checkAuthStatus() {
        try {
            await DBManager.open();
            if (DBManager.backend && DBManager.backend.broken) {
                let detail = '';
                try { detail = window.PassAuraAndroid && window.PassAuraAndroid.getStorageError ? window.PassAuraAndroid.getStorageError() : ''; } catch (_) {}
                // Never create a new vault over an unreadable one; show it and let the user retry.
                this.showStorageFailure(new Error('native-vault-read-failed'), detail);
                return;
            }
            await DBManager.initMetadata();
            const authRecord = await DBManager.getRecord('settings', 'auth_record');
            this.isFirstTimeSetup = !authRecord;
            this.updateAuthScreenTexts();
            if (authRecord) {
                this.confirmGroup.style.display = 'none';
            } else {
                this.confirmGroup.style.display = 'block';
            }
            const biometricRecord = await DBManager.getRecord('settings', 'biometric_record');
            const nativeBio = !!(biometricRecord && biometricRecord.native && window.PassAuraNative?.canUseBiometricLogin?.());
            if (biometricRecord && (nativeBio || (!biometricRecord.native && await WebAuthnManager.isPlatformAuthenticatorAvailable()))) {
                this.biometricGroup.style.display = 'block';
                // Native Android: ask for the fingerprint right away, once per launch.
                if (nativeBio && !this._bioAutoTried) {
                    this._bioAutoTried = true;
                    setTimeout(() => { if (!this.sessionKeys) this.handleBiometricAuth(); }, 450);
                }
            }
            const autoDecoySetting = await DBManager.getRecord('settings', 'auto_decoy_on_fail');
            if (this.autoDecoyToggle) this.autoDecoyToggle.checked = !!(autoDecoySetting && autoDecoySetting.enabled);
        } catch (err) {
            console.error('[checkAuthStatus FAILED]', err.message, '\n', err.stack);
            if (err && err.code === 'PASSAURA_NATIVE_VAULT_READ_FAILED') {
                // DBManager.open() throws (instead of returning) when the native vault cannot be read.
                // Show the real reason; never create a new vault over the unreadable one.
                const why = String(err.message || '').replace('native-vault-read-failed', '').replace(/^:\s*/, '');
                this.showStorageFailure(err, why);
                return;
            }
            // Anything else (an old WebView missing an API, IndexedDB refused, quota, a bug in a
            // startup step) lands here: the app stays open, explains itself and offers a retry.
            this.showStorageFailure(err);
        }
    }

    // Re-applies the correct auth-screen title/button text for the current
    // language. Called on load and again whenever the language is switched,
    // since these two fields are set programmatically (not via data-i18n).
    updateAuthScreenTexts() {
        this.authTitle.textContent = this.isFirstTimeSetup ? t('authTitleFirstTime') : t('authTitleLogin');
        this.authBtnText.textContent = this.isFirstTimeSetup ? t('authBtnCreate') : t('authBtnLogin');
    }

    async handleAuth() {
        const password = this.masterInput.value;
        if (!password) return this.showToast('⚠️', t('enterPasswordPrompt'));
        this.authSubmitBtn.disabled = true;
        const originalBtnText = this.authBtnText.textContent;
        this.authBtnText.textContent = t('processingText');
        try {
            const authRecord = await DBManager.getRecord('settings', 'auth_record');
            if (!authRecord) {
                const confirmPass = this.confirmInput.value;
                if (password !== confirmPass) return this.showToast('❌', t('passwordsMismatch'));
                if (password.length < 14) return this.showToast('⚠️', t('passwordTooShort'));
                const newRecord = await CryptoManager.setupVault(password);
                const keysToStore = { algoVersion: newRecord.algoVersion, hkdfSalt: newRecord.hkdfSalt, authSalt: newRecord.authSalt, iv: newRecord.iv, proof: newRecord.proof };
                await DBManager.saveRecord('settings', { key: 'auth_record', ...keysToStore });
                this.sessionKeys = { encryptionKey: new Uint8Array(newRecord.encryptionKeyBackup), macKey: new Uint8Array(newRecord.macKeyBackup) };
                await AuditManager.log('VAULT_CREATED', {}, this.sessionKeys?.macKey);
                await this.startSession();
            } else {
                const panicRecord = await DBManager.getRecord('settings', 'panic_record');
                if (panicRecord && await CryptoManager.verifyPanicPassword(password, panicRecord)) {
                    this.failedAttempts = 0;
                    this.enterDecoyMode();
                    return;
                }
                this.sessionKeys = await CryptoManager.verifyPassword(password, authRecord);
                if (this.sessionKeys && !authRecord.kdf) {
                    const migratedKdf = this.sessionKeys.migratedKdf || await CryptoManager.getAdaptiveArgon2Params();
                    authRecord.kdf = migratedKdf;
                    await DBManager.saveRecord('settings', { key: 'auth_record', ...authRecord, kdf: migratedKdf });
                }
                if (this.sessionKeys) {
                    this.failedAttempts = 0;
                    await AuditManager.log('LOGIN_SUCCESS', {}, this.sessionKeys.macKey);
                    await this.startSession();
                } else {
                    this.failedAttempts++;
                    await AuditManager.log('LOGIN_FAILED', {}, null);
                    const autoDecoySetting = await DBManager.getRecord('settings', 'auto_decoy_on_fail');
                    if (autoDecoySetting?.enabled && panicRecord && this.failedAttempts >= (autoDecoySetting.threshold || 3)) {
                        // Wrong password entered too many times: silently drop the
                        // intruder into the decoy vault instead of revealing that
                        // the password was rejected — this is the "auto-decoy on
                        // failed attempts" option enabled from the real user's
                        // settings tab.
                        this.failedAttempts = 0;
                        this.enterDecoyMode();
                        return;
                    }
                    this.showToast('❌', t('wrongPassword'));
                    this.masterInput.value = '';
                }
            }
            this.masterInput.value = '';
            this.confirmInput.value = '';
        } catch (err) {
            console.error('handleAuth error:', err);
            this.showToast('❌', err.message || t('unexpectedErrorConsole'));
        } finally {
            this.authSubmitBtn.disabled = false;
            this.authBtnText.textContent = originalBtnText;
        }
    }

    // Enters the decoy vault. Deliberately does NOT touch this.sessionKeys or
    // the crypto worker's session — there is no real key material to unwrap
    // for a decoy login, and previously nothing here caught that: any add/edit
    // /delete while "in" the decoy vault silently threw (encryptWithSession had
    // no active session) and just did nothing, with no error shown. Every
    // mutating action now checks isDecoyMode first (see saveAccount,
    // deleteAccount, toggleFavorite, and the settings actions below) and shows
    // showDecoyPermissionPrompt() instead of attempting real crypto.
    async enterDecoyMode() {
        this.isDecoyMode = true;
        this.sessionKeys = null;
        let mirrored = null;
        try { this.decoyProfile = (window.PassAuraDecoy && window.PassAuraDecoy.getProfile()) || {}; } catch (_) { this.decoyProfile = {}; }
        try { mirrored = window.PassAuraDecoy ? await window.PassAuraDecoy.buildAccounts() : null; } catch (_) { mirrored = null; }
        // The emergency profile (Settings > Emergency system) decides which accounts appear: all real names with fake passwords,
        // only a selection, or none, plus your own fake accounts. A single fake entry is used only when nothing is configured.
        const emptyOk = !!(this.decoyProfile && (this.decoyProfile.accountsMode === 'none' || this.decoyProfile.accountsMode === 'selected'));
        this.decryptedAccounts = (Array.isArray(mirrored) && (mirrored.length || emptyOk)) ? mirrored : [{ id: 'decoy1', platform: 'Facebook', email: 'fake@example.com', pass: 'decoypassword123', isFavorite: false, createdAt: Date.now() }];
        this.performSearch('');
        this.renderHomeDashboard();
        this.authScreen.style.display = 'none';
        this.mainApp.style.display = 'block';
        document.getElementById('lockBtn').style.display = 'inline-flex';
        this.masterInput.value = '';
        this.confirmInput.value = '';
        this.showDecoyEntryMessage();
    }

    // The message shown on decoy-vault entry, and on every blocked action
    // inside it, is deliberately generic ("you must grant these permissions")
    // instead of anything that names the decoy/panic vault. A message like the
    // old "تم فتح الخزنة الوهمية" (decoy vault opened) defeats the entire
    // point of a duress vault the moment whoever is forcing you to unlock it
    // reads it on screen.
    showDecoyPermissionPrompt() { this.showDecoyMessage('default'); }

    // What the person sees when an action is blocked inside the emergency vault (customisable per action).
    showDecoyMessage(key) {
        const p = this.decoyProfile || {};
        const m = (p.messages && p.messages[key]) || p.defaultMessage || t('decoyPermissionPrompt');
        this.showToast('🔐', m);
    }
    showDecoyEntryMessage() {
        const p = this.decoyProfile || {};
        if (p.entryEnabled === false) return;                    // the owner chose to show no message at all
        this.showToast('🔐', p.entryMessage || t('decoyPermissionPrompt'));
    }
    // true = the action must stop (the configured message was shown). Only actions that are safe on in-memory fake data can ever be opened.
    decoyBlocks(key) {
        if (!this.isDecoyMode) return false;
        const p = this.decoyProfile || {};
        const OPENABLE = ['addAccount', 'editAccount', 'deleteAccount', 'favorite', 'exportCSV'];
        if (OPENABLE.indexOf(key) >= 0 && p.allow && p.allow[key] === true) return false;
        this.showDecoyMessage(key);
        return true;
    }
    // Add / edit inside the emergency vault: lives only in memory for this session, never touches the real vault.
    async _saveDecoyAccount() {
        const val = id => (document.getElementById(id)?.value || '').trim();
        const data = { platform: this.platformName.value.trim(), email: this.accountEmail.value.trim(), pass: this.accountPassword.value, totp: (window.TOTPManager && TOTPManager.normalize(this.totpSecret.value)) || this.totpSecret.value.trim(),
            isFavorite: !!this.isFavorite.checked, url: val('accountUrl'), packageName: val('accountPackage'), notes: document.getElementById('accountNotes')?.value || '',
            tags: val('accountTags').split(',').map(x => x.trim()).filter(Boolean), category: val('accountCategory'), customFields: {} };
        if (!data.platform) return this.showToast('⚠️', this.tv('اكتب اسم الحساب.', 'Enter an account name.'));
        const list = this.decryptedAccounts || [];
        const now = Date.now();
        if (this.currentEditId) {
            const i = list.findIndex(a => String(a.id) === String(this.currentEditId));
            if (i >= 0) list[i] = Object.assign({}, list[i], data, { updatedAt: now });
        } else {
            list.push(Object.assign({ id: 'dc' + now.toString(36) + Math.random().toString(36).slice(2, 6), createdAt: now, updatedAt: now, passwordChangedAt: now, passwordHistory: [] }, data));
        }
        this.decryptedAccounts = list;
        this.closeAccountModal();
        this.performSearch(this.searchInput.value);
        this.renderHomeDashboard();
    }

    async handleBiometricAuth() {
        try {
            const record = await DBManager.getRecord('settings', 'biometric_record');
            if (!record) return this.showToast('⚠️', t('biometricNotEnabled'));
            this.biometricBtn.disabled = true;
            let keys;
            if (record.native) {
                if (!(await requestPassAuraDeviceUnlock())) throw new Error('device unlock cancelled');
                const plain = window.PassAuraNative.bioUnwrap(record.blob);
                if (!plain || plain.startsWith('ERR:')) {
                    const why = plain ? plain.slice(4) : 'EMPTY';
                    // Key lost/invalidated (lock screen changed, etc.): the saved record is useless, ask to re-enable.
                    if (why === 'KEY_MISSING' || why === 'KEY_INVALID') { await DBManager.deleteRecord('settings', 'biometric_record'); this.biometricGroup.style.display = 'none'; }
                    throw new Error('native unwrap failed: ' + why);
                }
                const parts = plain.split(':');
                if (parts.length !== 2) throw new Error('native unwrap failed: BAD_FORMAT');
                keys = { encryptionKey: passAuraFromHex(parts[0]), macKey: passAuraFromHex(parts[1]) };
            } else {
                keys = await WebAuthnManager.authenticateAndUnwrap(record);
            }
            this.sessionKeys = { encryptionKey: new Uint8Array(keys.encryptionKey), macKey: new Uint8Array(keys.macKey) };
            await AuditManager.log('LOGIN_SUCCESS_BIOMETRIC', {}, this.sessionKeys.macKey);
            this.masterInput.value = '';
            this.confirmInput.value = '';
            await this.startSession();
        } catch (err) {
            console.error('[handleBiometricAuth FAILED]', err.message, '\n', err.stack);
            this.showToast('❌', t('biometricAuthFailed'));
        } finally {
            this.biometricBtn.disabled = false;
        }
    }

    // Requires re-entering the master password: the raw vault keys only exist
    // transiently right after a successful password verification (they're
    // wiped from the main thread once a session starts), so this is the one
    // safe moment to wrap them for biometric unlock.
    async enableBiometricUnlock() {
        if (this.decoyBlocks('biometric')) return;
        if (!this.sessionKeys) return this.showToast('⚠️', t('vaultMustBeOpen'));
        const useNative = !!window.PassAuraNative?.canUseBiometricLogin?.();
        if (!useNative && !await WebAuthnManager.isPlatformAuthenticatorAvailable()) return this.showToast('⚠️', WebAuthnManager.getUnavailableReason());
        const password = prompt(t('reenterPasswordForBiometric'));
        if (!password) return;
        const authRecord = await DBManager.getRecord('settings', 'auth_record');
        const keys = await CryptoManager.verifyPassword(password, authRecord);
        if (!keys) { this.showToast('❌', t('wrongPassword')); return; }
        try {
            let wrapped;
            if (useNative) {
                const secret = passAuraToHex(keys.encryptionKey) + ':' + passAuraToHex(keys.macKey);
                if (!(await requestPassAuraDeviceUnlock())) throw new Error(t('biometricAuthFailed'));
                const blob = window.PassAuraNative.bioWrap(secret);
                if (!blob || blob.startsWith('ERR:')) {
                    const why = blob ? blob.slice(4) : 'EMPTY';
                    throw new Error(t('biometricEnableFailed') + ' (' + why + ')');
                }
                wrapped = { native: true, blob };
            } else {
                wrapped = await WebAuthnManager.registerAndWrap(keys);
            }
            await DBManager.saveRecord('settings', { key: 'biometric_record', ...wrapped });
            this.biometricGroup.style.display = 'block';
            this.showToast('✅', t('biometricEnabledSuccess'));
        } catch (err) {
            console.error('[enableBiometricUnlock FAILED]', err.message, '\n', err.stack);
            this.showToast('❌', err.message || t('biometricEnableFailed'));
        } finally {
            SecureMemory.wipe(new Uint8Array(keys.encryptionKey));
            SecureMemory.wipe(new Uint8Array(keys.macKey));
        }
    }

    async startSession() {
        try { if (window.PassAuraMotion) window.PassAuraMotion.overlay('unlock', 1500); } catch (_) { }
        this.isDecoyMode = false;
        const tempKeyForWorker = new Uint8Array(this.sessionKeys.encryptionKey);
        await CryptoManager.sendToWorker('initSession', { rawKey: Array.from(tempKeyForWorker) });
        SecureMemory.wipe(tempKeyForWorker);
        this.sessionKeys.encryptionKey = null;
        try { await this.pullPendingAutofill(); } catch (e) { console.warn('[pull]', e.message); }
        await this.recoverTravelModeTransition();
        const loaded = await this._loadAllAccounts('startSession');
        this.decryptedAccounts = loaded.list;
        console.log('[startSession] decrypted accounts loaded:', this.decryptedAccounts.length, 'of', loaded.total);
        this.performSearch('');
        this.authScreen.style.display = 'none';
        this.mainApp.style.display = 'block';
        document.getElementById('lockBtn').style.display = 'inline-flex';
        this.warnIfDeviceTampered();
        try { window.PassAuraNotify && window.PassAuraNotify.onUnlock(); } catch (_) { }
        try { window.PassAuraUpdates && window.PassAuraUpdates.onUnlock(); } catch (_) { }
        this.showResourceProtection();
        this.resetLockTimer();
        this.startTotpRefresh();
        this.showToast('🔓', t('vaultUnlockedSuccess')); try { window.PassAuraVault3D && window.PassAuraVault3D.play('open'); } catch (_) { }
        try { this.syncAutofill(); } catch (e) { console.warn('[syncAutofill]', e.message); }
        setTimeout(() => this.maybeOfferAutofill(), 1200);
        if (window.__paSaveShortcutPending) {
            window.__paSaveShortcutPending = false;
            this.openAccountModal();
        }
        this.applyPendingGoto();
    }

    // Opens the screen requested by a home-screen widget (generator / security / vault / home) once the vault is unlocked.
    applyPendingGoto() {
        const g = window.__paGoto;
        if (!g || !this.sessionKeys || this.isDecoyMode) return;
        window.__paGoto = null;
        try {
            if (g === 'generator') {
                const tab = document.querySelector('[data-tab="generator"]'); if (tab) tab.click();
                setTimeout(() => { const b = document.getElementById('openGeneratorTabBtn'); if (b) b.click(); }, 150);
            } else {
                const tab = document.querySelector('[data-tab="' + String(g).replace(/[^a-z]/g, '') + '"]'); if (tab) tab.click();
            }
        } catch (_) { }
    }

    destroySession() {
        // Settle in-flight crypto requests first: terminating the worker would leave them hanging
        // until their timeout fired and showed a bogus "crypto worker" error.
        CryptoManager.cancelPending('SESSION_CLOSED');
        if (this.sessionKeys) {
            CryptoManager.sendToWorker('destroySession', {}).catch(() => {});
            if (this.sessionKeys.macKey) SecureMemory.wipe(this.sessionKeys.macKey);
        }
        if (CryptoManager.worker) CryptoManager.worker.terminate();
        CryptoManager.init();
        this.worker = CryptoManager.worker;
        clearInterval(this.totpTimer);
        this.totpTimer = null;
        this.sessionKeys = null;
        this.decryptedAccounts = [];
        this.displayedAccounts = [];
        this.isDecoyMode = false;
    }

    startTotpRefresh() {
        clearInterval(this.totpTimer);
        this.totpTimer = setInterval(() => {
            if (!this.sessionKeys) return;
            for (const acc of this.displayedAccounts) {
                if (!acc.totp) continue;
                const el = this.accountsContainer.querySelector(`.totp-value[data-acc-id="${CSS.escape(acc.id)}"]`);
                if (el) el.textContent = TOTPManager.format(TOTPManager.generate(acc.totp)) || '------';
            }
        }, 1000);
    }

    lockApp() {
        try { window.PassAuraAccountPage && window.PassAuraAccountPage.close(); } catch (_) { }
        this.destroySession();
        this.mainApp.style.display = 'none';
        this.authScreen.style.display = 'flex';
        document.getElementById('lockBtn').style.display = 'none';
        clearTimeout(this.lockTimer);
        this.showToast('🔒', t('lockedSessionWiped'));
    }

    performSearch(query) {
        try {
            console.log('[performSearch] query:', JSON.stringify(query), 'decryptedAccounts:', this.decryptedAccounts.length);
            const lowerQuery = query.toLowerCase();
            const sort = this.sortSelect.value;
            this.displayedAccounts = this.decryptedAccounts.filter(acc => {
                const haystack = [acc.platform, acc.email, acc.url, acc.notes, ...(acc.tags||[])].map(v=>String(v||'').toLowerCase()).join(' ');
                const matchesQuery = haystack.includes(lowerQuery);
                if (!matchesQuery) return false;
                if (this.categoryFilter === 'الكل') return true;
                return this.getPlatformMeta(acc).category === this.categoryFilter || acc.category === this.categoryFilter;
            });
            this.displayedAccounts.sort((a, b) => {
                if (sort === 'newest') return b.createdAt - a.createdAt;
                if (sort === 'oldest') return a.createdAt - b.createdAt;
                if (sort === 'name') return a.platform.localeCompare(b.platform, PassAuraI18n.locale());
                return 0;
            });
            this.renderAccounts();
            this.updateStats();
        } catch (err) {
            console.error('[performSearch FAILED]', err.message, '\n', err.stack);
            this.showFatalError(`performSearch: ${err.message}`);
        }
    }

    async saveAccount(e) {
        e.preventDefault();
        if (this._savingAccount) return;      // a double tap used to create the same account twice
        this._savingAccount = true;
        try { return await this._saveAccountInner(e); } finally { this._savingAccount = false; }
    }

    async _saveAccountInner(e) {
        if (window.PassAuraLicense && window.PassAuraLicense.blocks()) return window.PassAuraLicense.notifyBlocked();
        // Only the service name and a password (or a 2FA key) are needed: many platforms have no user name, so the e-mail/user name is optional.
        {
            const _tt = (this.totpSecret.value || '').trim();
            if (!this.platformName.value.trim()) return this.showToast('⚠️', this.tv('اكتب اسم الخدمة', 'Enter the service name'));
            if (!this.accountPassword.value && !_tt) return this.showToast('⚠️', this.tv('أدخل كلمة المرور أو مفتاح المصادقة الثنائية', 'Enter a password or a 2FA key'));
            if (_tt && window.TOTPManager && !TOTPManager.parse(_tt)) return this.showToast('⚠️', this.tv('مفتاح المصادقة الثنائية غير صالح', 'The 2FA key is not valid'));
        }
        if (this.isDecoyMode) {
            if (this.decoyBlocks(this.currentEditId ? 'editAccount' : 'addAccount')) { this.closeAccountModal(); return; }
            return this._saveDecoyAccount();
        }
        const accountData = { platform: this.platformName.value.trim(), email: this.accountEmail.value.trim(), pass: this.accountPassword.value, totp: (window.TOTPManager && TOTPManager.normalize(this.totpSecret.value)) || this.totpSecret.value.trim(), isFavorite: this.isFavorite.checked, url: document.getElementById('accountUrl')?.value.trim() || '', notes: document.getElementById('accountNotes')?.value || '', tags: (document.getElementById('accountTags')?.value || '').split(',').map(x=>x.trim()).filter(Boolean), category: document.getElementById('accountCategory')?.value || '', customFields: this.parseCustomFields(document.getElementById('accountCustomFields')?.value || ''), updatedAt: Date.now(), passwordChangedAt: Date.now() };
        accountData.safeForTravel = !!document.getElementById('accountSafeForTravel')?.checked;
        // Android package name (optional; an account may belong to an app and have no website)
        const pkgVal = (document.getElementById('accountPackage')?.value || '').trim();
        if (pkgVal && !/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(pkgVal)) return this.showToast('⚠️', this.tv('اسم الحزمة غير صالح. مثال: com.whatsapp', 'Invalid package name. Example: com.whatsapp'));
        if (pkgVal || this.currentEditId) accountData.packageName = pkgVal;
        const travelArchive = await DBManager.getRecord('settings', 'travel_mode_archive').catch(() => null);
        if (travelArchive && ['active', 'preparing', 'restoring'].includes(travelArchive.state) && !accountData.safeForTravel) {
            return this.showToast('✈️', this.tv('وضع السفر مفعّل: علّم الحساب «آمن للسفر» ليظهر، أو أوقف وضع السفر أولًا.', 'Travel Mode is on: mark the account "safe for travel" so it stays visible, or turn Travel Mode off first.'));
        }
        if (this.currentEditId) {
            const existing = await DBManager.getRecord('vault', this.currentEditId);
            let oldPlain = {};
            try { oldPlain = await CryptoManager.sendToWorker('decryptWithSession', { encrypted: existing }); } catch (_) {}
            // keep everything the form does not show (package name, where it was saved from, session cookies...)
            for (const k of Object.keys(oldPlain)) { if (!(k in accountData)) accountData[k] = oldPlain[k]; }
            try { window.PassAuraBrands && window.PassAuraBrands.enrich(accountData); } catch (_) { }
            const priorHistory = Array.isArray(oldPlain.passwordHistory) ? oldPlain.passwordHistory.slice(0, 5) : [];
            if (oldPlain.pass === accountData.pass) {
                accountData.passwordChangedAt = oldPlain.passwordChangedAt || oldPlain.updatedAt || existing.createdAt || Date.now();
            } else if (oldPlain.pass) {
                priorHistory.unshift({ password: String(oldPlain.pass), changedAt: Date.now() });
            }
            accountData.passwordHistory = priorHistory.slice(0, 5);
            const encrypted = await CryptoManager.sendToWorker('encryptWithSession', { data: accountData });
            await DBManager.saveRecord('vault', { ...existing, ...encrypted });
            await AuditManager.log('ACCOUNT_UPDATED', { id: this.currentEditId }, this.sessionKeys?.macKey);
        } else {
            const same = this.decryptedAccounts.find(a => String(a.platform || '').trim().toLowerCase() === String(accountData.platform || '').trim().toLowerCase()
                && String(a.email || '').trim().toLowerCase() === String(accountData.email || '').trim().toLowerCase() && a.pass === accountData.pass);
            if (same && !confirm('يوجد حساب مطابق تمامًا لهذا الحساب بالفعل. هل تريد حفظه مرة أخرى؟')) { this.closeAccountModal(); return; }
            const id = crypto.randomUUID();
            accountData.savedFrom = { type: 'manual', via: 'PassAura', at: Date.now() };
            accountData.passwordHistory = [];
            try { window.PassAuraBrands && window.PassAuraBrands.enrich(accountData); } catch (_) { }
            const encrypted = await CryptoManager.sendToWorker('encryptWithSession', { data: accountData });
            await DBManager.saveRecord('vault', { id, algoVersion: CryptoManager.currentAlgoVersion, ...encrypted, createdAt: Date.now() });
            await AuditManager.log('ACCOUNT_CREATED', { id }, this.sessionKeys?.macKey);
        }
        await this.reloadAccounts();
        this.closeAccountModal();
        this.showToast('💾', t('savedSecurely')); try { window.PassAuraVault3D && window.PassAuraVault3D.play('save', accountData.platform); } catch (_) { }
        try { window.PassAuraNotify && window.PassAuraNotify.afterSave(accountData, this.decryptedAccounts); } catch (_) { }
    }

    // ---- Android Autofill <-> encrypted vault bridge ----
    autofillDomain(url) {
        const raw = String(url || '').trim();
        if (!raw) return '';
        try { return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : 'https://' + raw).hostname.replace(/^www\./i, '').toLowerCase(); }
        catch (_) { return ''; }
    }

    // Single flight: two overlapping imports used to process the same pending login twice.
    pullPendingAutofill() {
        if (this._pullPromise) return this._pullPromise;
        this._pullPromise = this._pullPendingAutofillInner().finally(() => { this._pullPromise = null; });
        return this._pullPromise;
    }

    async _pullPendingAutofillInner() {
        const N = window.PassAuraNative;
        if (!N?.isAndroid || !this.sessionKeys || this.isDecoyMode) return;
        const pending = N.getPendingAutofill();
        if (!pending.length) return;
        const done = [];
        for (const p of pending) {
            try {
                // already saved by hand? update that entry instead of creating a duplicate
                const dom = this.autofillDomain(p.domain || p.url || '');
                const twin = this.decryptedAccounts.find(a => a.id !== p.id
                    && String(a.email || '').trim().toLowerCase() === String(p.username || '').trim().toLowerCase()
                    && ((dom && this.autofillDomain(a.url || a.importUrl || '') === dom)
                        || String(a.platform || '').trim().toLowerCase() === String(p.name || p.domain || '').trim().toLowerCase()));
                if (twin) {
                    if (twin.pass !== p.password) {
                        const rec = await DBManager.getRecord('vault', twin.id);
                        const plain = await CryptoManager.sendToWorker('decryptWithSession', { encrypted: rec });
                        const history = Array.isArray(plain.passwordHistory) ? plain.passwordHistory.slice(0, 5) : [];
                        if (plain.pass) history.unshift({ password: String(plain.pass), changedAt: Date.now() });
                        const enc = await CryptoManager.sendToWorker('encryptWithSession', { data: { ...plain, passwordHistory: history.slice(0, 5), pass: p.password, updatedAt: Date.now(), passwordChangedAt: Date.now() } });
                        await DBManager.saveRecord('vault', { ...rec, ...enc });
                    }
                    done.push(p.id);
                    continue;
                }
                const existing = await DBManager.getRecord('vault', p.id);
                let plain = {};
                if (existing) plain = await CryptoManager.sendToWorker('decryptWithSession', { encrypted: existing });
                const data = {
                    ...plain,
                    passwordHistory: existing && plain.pass && plain.pass !== p.password
                        ? [{ password: String(plain.pass), changedAt: Date.now() }, ...(Array.isArray(plain.passwordHistory) ? plain.passwordHistory : [])].slice(0, 5)
                        : (Array.isArray(plain.passwordHistory) ? plain.passwordHistory : []),
                    platform: plain.platform || p.name || p.domain || p.username || 'Autofill',
                    email: p.username || plain.email || '',
                    pass: p.password,
                    url: plain.url || p.domain || p.url || '',
                    packageName: p.packageName || plain.packageName || '',
                    updatedAt: Date.now(),
                    passwordChangedAt: Date.now(),
                    savedFrom: plain.savedFrom || { type: 'autofill', via: p.packageName || dom || p.domain || '', label: p.name || '', at: Date.now() }
                };
                try { window.PassAuraBrands && window.PassAuraBrands.enrich(data); } catch (_) { }
                const encrypted = await CryptoManager.sendToWorker('encryptWithSession', { data });
                await DBManager.saveRecord('vault', existing
                    ? { ...existing, ...encrypted }
                    : { id: p.id, algoVersion: CryptoManager.currentAlgoVersion, ...encrypted, createdAt: Date.now() });
                done.push(p.id);
            } catch (err) { console.warn('[pullPendingAutofill]', err.message); }
        }
        if (done.length) {
            N.markAutofillSynced(done);
            try { await AuditManager.log('AUTOFILL_IMPORTED', { count: done.length }, this.sessionKeys?.macKey); } catch (_) {}
            this.showToast('🔑', `تم حفظ ${done.length} تسجيل دخول جديد من الملء التلقائي في الخزنة.`);
        }
    }

    syncAutofill() {
        const N = window.PassAuraNative;
        if (!N?.isAndroid || !this.sessionKeys || this.isDecoyMode) return;
        const list = [];
        for (const a of this.decryptedAccounts) {
            if (!(a.pass && (a.email || a.url || a.packageName))) continue;
            const entry = {
                id: a.id,
                name: a.platform || '',
                username: a.email || '',
                password: a.pass || '',
                url: a.url || a.importUrl || '',
                domain: this.autofillDomain(a.url || a.importUrl || ''),
                packageName: a.packageName || '',
                category: a.category || '',
                // 2FA secret for the native OTP autofill; stays inside the Keystore-encrypted native store. Off switch: Settings > 2FA.
                totp: (a.totp && !(window.PassAuraAuthenticator && window.PassAuraAuthenticator.otpAutofillOn() === false)) ? a.totp : ''
            };
            list.push(entry);
            // other builds of the same app (for example Facebook Lite) match by package only, so websites get no duplicate suggestions
            const brand = window.PassAuraBrands ? window.PassAuraBrands.match(a) : null;
            if (brand) {
                for (const pkg of brand.packages) {
                    if (pkg && pkg !== entry.packageName) list.push({ ...entry, id: a.id + '~' + pkg, domain: '', packageName: pkg });
                }
            }
        }
        N.setAutofillCredentials(list);
        const el = document.getElementById('autofillSyncCount');
        if (el) el.textContent = String(this.decryptedAccounts.filter(a => a.pass && (a.email || a.url || a.packageName)).length);
    }

    // Decrypts the whole vault into a LOCAL array and returns it. The old code pushed into this.decryptedAccounts
    // while awaiting, so two overlapping reloads (resume + save + star...) wrote into the same array and every
    // account showed up twice until the next reload - which is why the "second copy" vanished after tapping the star.
    async _loadAllAccounts(tag) {
        const encryptedAccounts = await DBManager.getAllRecords('vault');
        const seen = new Set();
        const list = [];
        for (const encAcc of encryptedAccounts) {
            if (!encAcc || seen.has(encAcc.id)) continue;
            seen.add(encAcc.id);
            try {
                const decrypted = await CryptoManager.sendToWorker('decryptWithSession', { encrypted: encAcc });
                list.push({ id: encAcc.id, ...decrypted, createdAt: encAcc.createdAt });
            } catch (err) { console.error('[' + (tag || 'loadAccounts') + '] فشل فك تشفير سجل:', encAcc.id, '\n', err.message, '\n', err.stack); }
        }
        return { list, total: encryptedAccounts.length };
    }

    // Reloads never overlap: a call made while one is running schedules exactly one more pass afterwards,
    // so the screen always reflects the latest saved data (star, edit, delete...).
    reloadAccounts() {
        if (this._reloadPromise) { this._reloadAgain = true; return this._reloadPromise; }
        const run = async () => {
            try {
                do { this._reloadAgain = false; await this._reloadAccountsOnce(); } while (this._reloadAgain);
            } finally { this._reloadPromise = null; }
        };
        this._reloadPromise = run();
        return this._reloadPromise;
    }

    async _reloadAccountsOnce() {
        try { await this.pullPendingAutofill(); } catch (e) { console.warn('[pull]', e.message); }
        await this.recoverTravelModeTransition();
        const loaded = await this._loadAllAccounts('reloadAccounts');
        this.decryptedAccounts = loaded.list;
        console.log('[reloadAccounts] decrypted accounts loaded:', this.decryptedAccounts.length, 'of', loaded.total);
        this.performSearch(this.searchInput.value);
        try { this.syncAutofill(); } catch (e) { console.warn('[syncAutofill]', e.message); }
        try { window.PassAuraNotify && window.PassAuraNotify.refresh(this.decryptedAccounts); } catch (_) { }
        try { if (!this.isDecoyMode && window.PassAuraDecoy) window.PassAuraDecoy.sync(this.decryptedAccounts); } catch (_) { }
        try { if (!this.isDecoyMode && window.PassAuraBreach) window.PassAuraBreach.pushWidget(); } catch (_) { }
    }

    tv(ar, en) { return (window.PassAuraI18n && window.PassAuraI18n.current === 'en') ? en : ar; }

    // ---------------- Travel Mode (100% local) ----------------
    // Accounts not marked "safe for travel" are removed from the vault and kept in an encrypted archive that lives ONLY inside
    // PassAura's data on this device (sealed with the vault session key). Nothing is ever uploaded. Turning the mode off puts them back.
    async getTravelArchivePayload(record) {
        if (!record || !record.iv || !record.data) return { records: [] };
        return await CryptoManager.sendToWorker('decryptWithSession', { encrypted: record });
    }

    async recoverTravelModeTransition() {
        const rec = await DBManager.getRecord('settings', 'travel_mode_archive');
        if (!rec || !['preparing', 'restoring'].includes(rec.state)) return;
        const payload = await this.getTravelArchivePayload(rec);
        const records = Array.isArray(payload.records) ? payload.records : [];
        if (rec.state === 'preparing') {
            // finish hiding after an interrupted activation (repeating deletes is safe)
            for (const item of records) if (item && item.id) await DBManager.deleteRecord('vault', item.id);
            await DBManager.saveRecord('settings', { ...rec, state: 'active', recoveredAt: Date.now() });
        } else {
            // finish restoring after an interrupted deactivation (put is idempotent by id)
            for (const item of records) if (item && item.id && !(await DBManager.getRecord('vault', item.id))) await DBManager.saveRecord('vault', item);
            await DBManager.deleteRecord('settings', 'travel_mode_archive');
        }
    }

    async refreshTravelModeUI() {
        const btn = document.getElementById('travelModeToggleBtn'), status = document.getElementById('travelModeStatus');
        if (!btn || !status) return;
        let rec = null;
        try { rec = await DBManager.getRecord('settings', 'travel_mode_archive'); } catch (_) { }
        const on = !!(rec && ['active', 'preparing', 'restoring'].includes(rec.state));
        btn.textContent = on ? this.tv('إيقاف وضع السفر واستعادة الحسابات', 'Turn off Travel Mode and restore accounts') : this.tv('تفعيل وضع السفر', 'Turn on Travel Mode');
        status.textContent = on
            ? this.tv('وضع السفر مفعّل: ' + Number(rec.hiddenCount || 0) + ' حساب مخفي ومحفوظ مشفّرًا على هذا الجهاز فقط.', 'Travel Mode is ON: ' + Number(rec.hiddenCount || 0) + ' account(s) hidden and stored encrypted on this device only.')
            : this.tv('وضع السفر متوقف. علّم الحسابات المسموح بظهورها أثناء السفر من شاشة تعديل الحساب.', 'Travel Mode is off. Mark the accounts allowed to stay visible while travelling in the edit-account screen.');
    }

    // Turn Travel Mode on (hide the accounts that are not marked safe) or off (bring them back).
    async toggleTravelMode() {
        if (this.isDecoyMode || !this.sessionKeys) return this.showToast('🔒', this.tv('افتح الخزنة أولًا.', 'Unlock the vault first.'));
        if (window.PassAuraLicense && window.PassAuraLicense.blocks()) return window.PassAuraLicense.notifyBlocked();
        if (window.PassAuraEdition && !window.PassAuraEdition.can('travelMode')) {
            return this.showToast('🔒', this.tv('وضع السفر متاح في نسخة بريميوم فقط.', 'Travel Mode is available in Premium only.'));
        }
        if (this._travelBusy) return;
        this._travelBusy = true;
        try {
            const existing = await DBManager.getRecord('settings', 'travel_mode_archive');
            if (existing && ['active', 'preparing', 'restoring'].includes(existing.state)) await this.disableTravelMode(existing);
            else await this.enableTravelMode();
        } finally {
            this._travelBusy = false;
            await this.refreshTravelModeUI().catch(() => {});
        }
    }

    async enableTravelMode() {
        const all = await DBManager.getAllRecords('vault');
        const hidden = [];
        try {
            for (const record of all) {
                const plain = await CryptoManager.sendToWorker('decryptWithSession', { encrypted: record });
                if (!plain.safeForTravel) hidden.push(record);
            }
        } catch (e) {
            console.error('[TravelMode scan]', e);
            return this.showToast('❌', this.tv('تعذر تفعيل وضع السفر. لم يُحذف شيء.', 'Travel Mode could not be turned on. Nothing was deleted.'));
        }
        const msg = hidden.length
            ? this.tv('سيتم إخفاء ' + hidden.length + ' حساب غير آمن للسفر من الخزنة والملء التلقائي، وحفظها مشفّرة على هذا الجهاز فقط. تأكد من أخذ نسخة احتياطية قبل المتابعة. متابعة؟',
                      hidden.length + ' account(s) not marked safe will be hidden from the vault and Autofill and kept encrypted on this device only. Make a backup first. Continue?')
            : this.tv('كل حساباتك معلّمة «آمنة للسفر»؛ لن يُخفى شيء. تفعيل الوضع؟', 'All accounts are marked safe for travel; nothing will be hidden. Turn it on?');
        if (!confirm(msg)) return;
        try {
            const encrypted = await CryptoManager.sendToWorker('encryptWithSession', { data: { records: hidden } });
            const archive = { key: 'travel_mode_archive', ...encrypted, storage: 'local', state: 'preparing', hiddenCount: hidden.length, createdAt: Date.now() };
            await DBManager.saveRecord('settings', archive);
            // verify the archive BEFORE removing any original record
            const check = await this.getTravelArchivePayload(archive);
            if (!Array.isArray(check.records) || check.records.length !== hidden.length) throw new Error('travel archive verification failed');
            for (const record of hidden) await DBManager.deleteRecord('vault', record.id);
            await DBManager.saveRecord('settings', { ...archive, state: 'active' });
            await AuditManager.log('TRAVEL_MODE_ENABLED', { hidden: hidden.length, storage: 'local' }, this.sessionKeys?.macKey);
            await this.reloadAccounts();
            this.showToast('✈️', this.tv('تم تفعيل وضع السفر. أُخفي ' + hidden.length + ' حساب.', 'Travel Mode on. ' + hidden.length + ' account(s) hidden.'));
        } catch (e) {
            console.error('[TravelMode activation]', e);
            try { await this.recoverTravelModeTransition(); } catch (re) { console.error('[TravelMode recovery]', re); }
            await this.reloadAccounts().catch(() => {});
            const after = await DBManager.getRecord('settings', 'travel_mode_archive').catch(() => null);
            if (after && after.state === 'active') return this.showToast('✈️', this.tv('تم تفعيل وضع السفر.', 'Travel Mode on.'));
            this.showToast('❌', this.tv('تعذر تفعيل وضع السفر. لم يُحذف شيء.', 'Travel Mode could not be turned on. Nothing was deleted.'));
        }
    }

    async disableTravelMode(existing) {
        if (!(await this.requireSensitiveAuth())) return;
        if (!confirm(this.tv('سيتم إرجاع ' + Number(existing.hiddenCount || 0) + ' حساب مخفي إلى الخزنة. متابعة؟', Number(existing.hiddenCount || 0) + ' hidden account(s) will be restored to the vault. Continue?'))) return;
        try {
            await DBManager.saveRecord('settings', { ...existing, state: 'restoring' });
            await this.recoverTravelModeTransition();
            await AuditManager.log('TRAVEL_MODE_DISABLED', { restored: Number(existing.hiddenCount || 0), storage: 'local' }, this.sessionKeys?.macKey);
            await this.reloadAccounts();
            this.showToast('✅', this.tv('تم إيقاف وضع السفر وإرجاع الحسابات.', 'Travel Mode off. Accounts restored.'));
        } catch (e) {
            console.error('[TravelMode restore]', e);
            await this.reloadAccounts().catch(() => {});
            this.showToast('❌', this.tv('تعذر استعادة الحسابات. حاول مرة أخرى.', 'Could not restore the accounts. Try again.'));
        }
    }

    // Removes accounts that are identical in name, user, password and link. Keeps the oldest of each group.
    async removeExactDuplicates() {
        if (window.PassAuraLicense && window.PassAuraLicense.blocks()) return window.PassAuraLicense.notifyBlocked();
        const key = a => [a.platform, a.email, a.pass, a.url || a.importUrl].map(x => String(x || '').trim().toLowerCase()).join('|');
        const groups = new Map();
        for (const a of this.decryptedAccounts) { const k = key(a); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(a); }
        const doomed = [];
        groups.forEach(list => { if (list.length > 1) { list.sort((x, y) => Number(x.createdAt || 0) - Number(y.createdAt || 0)); doomed.push(...list.slice(1)); } });
        if (!doomed.length) return this.showToast('✅', 'لا توجد حسابات مكررة.');
        if (!confirm('سيتم حذف ' + doomed.length + ' نسخة مكررة والإبقاء على الأقدم. متابعة؟')) return;
        let movedCount = 0;
        for (const a of doomed) { try { if (await this.moveAccountToTrash(a.id, 'duplicate-cleanup')) movedCount++; } catch (e) { console.warn('[dedupe]', e.message); } }
        await this.reloadAccounts();
        await this.renderTrashBin();
        this.showToast(movedCount ? '✅' : '⚠️', movedCount ? 'تم نقل ' + movedCount + ' نسخة مكررة إلى سلة المحذوفات.' : 'لم يتم نقل أي حساب؛ لم يتم حذف أي نسخة.');
    }

    async getTrashItems() {
        const saved = await DBManager.getRecord('settings', 'deleted_vault_items');
        const now = Date.now();
        const live = (Array.isArray(saved?.items) ? saved.items : []).filter(item => item && item.record && Number(item.expiresAt || 0) > now);
        if (live.length !== (Array.isArray(saved?.items) ? saved.items.length : 0)) {
            await DBManager.saveRecord('settings', { key: 'deleted_vault_items', items: live.slice(-50) });
        }
        return live.slice(-50);
    }

    async moveAccountToTrash(id, reason = 'manual') {
        const record = await DBManager.getRecord('vault', id);
        if (!record) return false;
        const items = await this.getTrashItems();
        const now = Date.now();
        const next = items.filter(item => item.id !== id);
        next.push({ id, record, reason, deletedAt: now, expiresAt: now + 30 * 24 * 60 * 60 * 1000 });
        await DBManager.saveRecord('settings', { key: 'deleted_vault_items', items: next.slice(-50) });
        try {
            await PassAuraSync.addTombstone(id);
        } catch (err) {
            await DBManager.saveRecord('settings', { key: 'deleted_vault_items', items: items });
            throw err;
        }
        await DBManager.deleteRecord('vault', id);
        return true;
    }

    async deleteAccount(id) {
        if (this.isDecoyMode) {
            if (this.decoyBlocks('deleteAccount')) return;
            if (!confirm(this.tv('حذف هذا الحساب؟', 'Delete this account?'))) return;
            this.decryptedAccounts = (this.decryptedAccounts || []).filter(a => String(a.id) !== String(id));
            this.performSearch(this.searchInput.value); this.renderHomeDashboard();
            return;
        }
        if (window.PassAuraLicense && window.PassAuraLicense.blocks()) return window.PassAuraLicense.notifyBlocked();
        if (confirm('سيُنقل الحساب إلى سلة المحذوفات لمدة 30 يومًا، ويمكنك استعادته خلالها. متابعة؟')) {
            try {
                const moved = await this.moveAccountToTrash(id, 'manual');
                if (!moved) return this.showToast('⚠️', 'لم يتم العثور على الحساب.');
                await AuditManager.log('ACCOUNT_MOVED_TO_TRASH', { id }, this.sessionKeys?.macKey);
                await this.reloadAccounts();
                await this.renderTrashBin();
                this.showToast('🗑️', 'تم نقل الحساب إلى سلة المحذوفات لمدة 30 يومًا.');
            } catch (err) {
                console.error('[deleteAccount]', err);
                this.showToast('❌', 'تعذر نقل الحساب إلى سلة المحذوفات. لم يتم تأكيد الحذف.');
            }
        }
    }

    async renderTrashBin() {
        const host = document.getElementById('trashBinList');
        const count = document.getElementById('trashBinCount');
        if (!host || !this.sessionKeys || this.isDecoyMode) return;
        try {
            const items = await this.getTrashItems();
            if (count) count.textContent = String(items.length);
            if (!items.length) { setSafeHTML(host, '<p class="permission-note">سلة المحذوفات فارغة.</p>'); return; }
            const rows = [];
            for (const item of [...items].reverse()) {
                let title = 'حساب محذوف';
                let subtitle = 'بيانات مشفرة';
                try {
                    const plain = await CryptoManager.sendToWorker('decryptWithSession', { encrypted: item.record });
                    title = String(plain.platform || title);
                    subtitle = String(plain.email || plain.url || 'بدون اسم مستخدم');
                } catch (_) {}
                const days = Math.max(0, Math.ceil((Number(item.expiresAt) - Date.now()) / 86400000));
                rows.push(`<div class="trash-row"><div class="trash-copy"><strong>${this.escapeHTML(title)}</strong><small>${this.escapeHTML(subtitle)} · متبقي ${days} يوم</small></div><div class="trash-actions"><button type="button" class="settings-btn" data-trash-restore="${this.escapeHTML(item.id)}">استعادة</button><button type="button" class="settings-btn" data-trash-delete="${this.escapeHTML(item.id)}">حذف نهائي</button></div></div>`);
            }
            setSafeHTML(host, rows.join(''));
        } catch (err) {
            console.error('[renderTrashBin]', err);
            setSafeHTML(host, '<p class="permission-note">تعذر تحميل سلة المحذوفات.</p>');
        }
    }

    async restoreTrashItem(id) {
        if (!this.sessionKeys || this.isDecoyMode) return;
        try {
            const items = await this.getTrashItems();
            const item = items.find(x => x.id === id);
            if (!item || Number(item.expiresAt) <= Date.now()) return this.showToast('⚠️', 'انتهت مدة الاحتفاظ بهذا الحساب.');
            const alreadyActive = await DBManager.getRecord('vault', id);
            if (alreadyActive) return this.showToast('⚠️', 'يوجد حساب نشط بنفس المعرّف بالفعل. احتفظنا بنسخة السلة دون تغيير.');
            const plain = await CryptoManager.sendToWorker('decryptWithSession', { encrypted: item.record });
            plain.updatedAt = Date.now();
            plain.restoredAt = Date.now();
            const encrypted = await CryptoManager.sendToWorker('encryptWithSession', { data: plain });
            await DBManager.saveRecord('vault', { ...item.record, ...encrypted, id: item.id, createdAt: item.record.createdAt || Date.now() });
            try {
                await DBManager.saveRecord('settings', { key: 'deleted_vault_items', items: items.filter(x => x.id !== id) });
            } catch (storageError) {
                await DBManager.deleteRecord('vault', id);
                throw storageError;
            }
            try { await PassAuraSync.removeTombstone(id); } catch (syncError) { console.warn('[restore tombstone]', syncError.message); }
            await AuditManager.log('ACCOUNT_RESTORED_FROM_TRASH', { id }, this.sessionKeys?.macKey);
            await this.reloadAccounts();
            await this.renderTrashBin();
            this.showToast('♻️', 'تمت استعادة الحساب إلى الخزنة.');
        } catch (err) {
            console.error('[restoreTrashItem]', err);
            this.showToast('❌', 'فشلت الاستعادة؛ لم يتم حذف النسخة من سلة المحذوفات.');
        }
    }

    async permanentlyDeleteTrashItem(id) {
        if (this.decoyBlocks('trash')) return;
        if (!this.sessionKeys) return this.showToast('🔒', 'افتح الخزنة أولًا.');
        if (!confirm('حذف نهائي؟ لن يمكن استعادة هذا الحساب بعد ذلك.')) return;
        const items = await this.getTrashItems();
        const next = items.filter(x => x.id !== id);
        await DBManager.saveRecord('settings', { key: 'deleted_vault_items', items: next });
        await AuditManager.log('TRASH_ITEM_PURGED', { id }, this.sessionKeys?.macKey);
        await this.renderTrashBin();
        this.showToast('🗑️', 'تم الحذف النهائي.');
    }

    async emptyTrashBin() {
        if (this.decoyBlocks('trash')) return;
        if (!this.sessionKeys) return this.showToast('🔒', 'افتح الخزنة أولًا.');
        const items = await this.getTrashItems();
        if (!items.length) return this.showToast('ℹ️', 'سلة المحذوفات فارغة بالفعل.');
        if (!confirm(`سيتم حذف ${items.length} عنصر نهائيًا. لا يمكن التراجع. متابعة؟`)) return;
        await DBManager.saveRecord('settings', { key: 'deleted_vault_items', items: [] });
        await AuditManager.log('TRASH_EMPTIED', { count: items.length }, this.sessionKeys?.macKey);
        await this.renderTrashBin();
        this.showToast('🗑️', 'تم إفراغ سلة المحذوفات نهائيًا.');
    }

    async toggleFavorite(id) {
        if (this.isDecoyMode) {
            if (this.decoyBlocks('favorite')) return;
            const fa = (this.decryptedAccounts || []).find(x => String(x.id) === String(id));
            if (fa) { fa.isFavorite = !fa.isFavorite; this.performSearch(this.searchInput.value); this.renderHomeDashboard(); }
            return;
        }
        if (window.PassAuraLicense && window.PassAuraLicense.blocks()) return window.PassAuraLicense.notifyBlocked();
        const acc = await DBManager.getRecord('vault', id);
        if (acc) {
            const decrypted = await CryptoManager.sendToWorker('decryptWithSession', { encrypted: acc });
            decrypted.isFavorite = !decrypted.isFavorite;
            const encrypted = await CryptoManager.sendToWorker('encryptWithSession', { data: decrypted });
            await DBManager.saveRecord('vault', { ...acc, ...encrypted });
            await this.reloadAccounts();
        }
    }

    openAccountModal(account = null) {
        this.accountModal.classList.add('active');
        if (account) {
            this.currentEditId = account.id;
            this.modalTitle.textContent = t('editAccountTitle');
            this.platformName.value = account.platform;
            this.accountEmail.value = account.email;
            this.accountPassword.value = account.pass;
            this.totpSecret.value = account.totp || '';
            this.isFavorite.checked = account.isFavorite || false;
            const set = (id,val) => { const el=document.getElementById(id); if(el) el.value=val||''; };
            set('accountUrl', account.url || account.importUrl); set('accountPackage', account.packageName); set('accountNotes', account.notes); set('accountTags', (account.tags||[]).join(', ')); set('accountCategory', account.category);
            set('accountCustomFields', Object.entries(account.customFields||{}).map(([k,v])=>`${k}=${v}`).join('\n'));
            const safeTravel = document.getElementById('accountSafeForTravel'); if (safeTravel) safeTravel.checked = !!account.safeForTravel;
            const historyBtn = document.getElementById('passwordHistoryBtn');
            if (historyBtn) historyBtn.hidden = !(Array.isArray(account.passwordHistory) && account.passwordHistory.length);
            this.checkPasswordStrength(account.pass);
        } else {
            this.currentEditId = null;
            this.modalTitle.textContent = t('addAccountTitle');
            this.saveForm.reset();
            const historyBtn = document.getElementById('passwordHistoryBtn');
            if (historyBtn) historyBtn.hidden = true;
            ['accountUrl','accountPackage','accountNotes','accountTags','accountCategory','accountCustomFields'].forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});
            const safeTravel = document.getElementById('accountSafeForTravel'); if (safeTravel) safeTravel.checked = false;
            this.weakPasswordWarning.style.display = 'none';
            try { window.PassAuraAccountPage && window.PassAuraAccountPage.suggestForNew(); } catch (_) { }
        }
    }

    closeAccountModal() { this.accountModal.classList.remove('active'); this.currentEditId = null; }

    // Resolve a brand logo without storing or transmitting credentials.
    // Priority: bundled catalog -> saved URL domain -> initials fallback.
    getPlatformMeta(account) {
        const name = String(account?.platform || '').trim();
        const lower = name.toLowerCase();
        const catalog = Array.isArray(window.PASSAURA_APP_CATALOG) ? window.PASSAURA_APP_CATALOG : [];
        const direct = catalog.find(x => String(x.name || '').toLowerCase() === lower);
        const loose = direct || catalog.find(x => {
            const n = String(x.name || '').toLowerCase();
            return n && (lower.includes(n) || n.includes(lower));
        });
        const brand = window.PassAuraBrands ? window.PassAuraBrands.match(account) : null;
        let domain = brand ? brand.domains[0] : (loose?.domain || '');
        if (!domain) {
            const raw = account?.url || account?.importUrl || '';
            try {
                const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
                domain = u.hostname.replace(/^www\./i, '');
            } catch (_) {}
        }
        // Fully local: bundled brand icon, otherwise a generated tile. No icon request ever leaves the device.
        const favicon = brand ? window.PassAuraBrands.iconUrl(brand) : '';
        const av = window.PassAuraBrands && window.PassAuraBrands.avatar ? window.PassAuraBrands.avatar(name, domain) : null;
        return {
            name,
            domain,
            category: loose?.category || (brand && brand.category) || 'أخرى',
            favicon,
            pkg: account?.packageName || (brand && brand.packages && brand.packages[0]) || '',
            fallback: this.getInitials(name),
            fallbackStyle: av ? `background:${av.bg};color:${av.fg}` : ''
        };
    }

    // One place that builds the icon markup (bundled logo, with the generated tile as fallback).
    platformIconHTML(meta) {
        const style = meta.fallbackStyle ? ` style="${meta.fallbackStyle}"` : '';
        // data-ic-*: icons.js swaps this tile for the installed app's icon / the site's favicon when one exists
        const ic = (meta.domain || meta.pkg) ? ` data-ic-d="${this.escapeHTML(meta.domain || '')}" data-ic-p="${this.escapeHTML(meta.pkg || '')}"` : '';
        const tile = `<span class="brand-fallback"${style}${ic}>${this.escapeHTML(meta.fallback)}</span>`;
        if (!meta.favicon) return tile;
        const hidden = meta.fallbackStyle ? ` style="display:none;${meta.fallbackStyle}"` : ' style="display:none"';
        return `<img class="brand-logo-img" src="${meta.favicon}" alt="" loading="lazy" referrerpolicy="no-referrer"><span class="brand-fallback"${hidden}>${this.escapeHTML(meta.fallback)}</span>`;
    }

    getInitials(name) {
        const clean = String(name || '؟').trim();
        const parts = clean.split(/\s+/).filter(Boolean);
        if (parts.length > 1) return (parts[0][0] || '') + (parts[1][0] || '');
        return Array.from(clean).slice(0, 2).join('').toUpperCase() || '؟';
    }

    getPlatformIcon(name) {
        return this.platformIconHTML(this.getPlatformMeta({ platform: name }));
    }

    renderAccounts() {
        try {
            console.log('[renderAccounts] displayedAccounts:', this.displayedAccounts.length);
            if (this.displayedAccounts.length === 0) {
                setSafeHTML(this.accountsContainer, `<p class="empty-state">${this.escapeHTML(t('noMatchingResults'))}</p>`);
                return;
            }
            setSafeHTML(this.accountsContainer, this.displayedAccounts.map(acc => {
                const meta = this.getPlatformMeta(acc);
                const icon = this.platformIconHTML(meta);
                return `
            <div class="account-item" data-id="${acc.id}">
                <div class="account-info">
                    <div class="account-header">
                        <span class="platform-icon">${icon}</span>
                        <div class="platform-copy"><span class="platform-name">${this.escapeHTML(acc.platform)}</span><span class="platform-category">${this.escapeHTML(meta.category)}</span></div>
                        ${acc.isFavorite ? '<span class="fav-star">★</span>' : ''}
                        ${acc.safeForTravel ? `<span class="fav-star" title="${this.escapeHTML(this.tv('آمن للسفر','Safe for travel'))}">✈️</span>` : ''}
                    </div>
                    <div class="account-detail"><span class="detail-dot">●</span>${this.escapeHTML(acc.email || 'بدون اسم مستخدم')}</div>
                    <div class="account-detail"><span class="detail-pass">••••••••</span><button type="button" class="mini-eye" aria-label="عرض كلمة المرور">◉</button></div>
                    ${acc.totp ? `<div class="account-detail totp-row">🛡️ <span class="totp-value" data-acc-id="${acc.id}">${this.escapeHTML(TOTPManager.format(TOTPManager.generate(acc.totp)) || '------')}</span> <button type="button" class="action-btn btn-copy-totp" aria-label="${t('copyTotpAria')}" title="${t('copyAria')}">📋</button></div>` : ''}
                </div>
                <div class="account-actions">
                    <span class="account-chevron">‹</span>
                    <button class="action-btn btn-more" aria-label="المزيد" title="المزيد">⋮</button>
                    <div class="account-actions-hidden">
                        <button class="action-btn btn-copy" aria-label="${t('copyPasswordAria')}" title="نسخ كلمة المرور">🔑</button>
                        <button class="action-btn btn-copy-user" aria-label="نسخ اسم المستخدم" title="نسخ اسم المستخدم">👤</button>
                        <button class="action-btn btn-edit" aria-label="${t('editAccountAria')}" title="${t('editTitle')}">✏️</button>
                        <button class="action-btn btn-fav ${acc.isFavorite ? 'active' : ''}" aria-label="${t('favAria')}" title="${t('favTitle')}">⭐</button>
                        <button class="action-btn btn-delete delete" aria-label="${t('deleteAccountAria')}" title="${t('deleteTitle')}">🗑️</button>
                    </div>
                </div>
            </div>`;
            }).join(''));
        } catch (err) {
            console.error('[renderAccounts FAILED]', err.message, '\n', err.stack);
            if (this.accountsContainer) this.accountsContainer.innerText = `⚠️ ${t('uiLoadFailed')}: ${err.message}`;
            this.showFatalError(`renderAccounts: ${err.message}`);
        }
    }

    bindV3Features() {
        document.getElementById('exportSyncBtn')?.addEventListener('click', () => this.exportV3Sync());
        document.getElementById('importSyncBtn')?.addEventListener('click', () => document.getElementById('syncFileInput')?.click());
        document.getElementById('syncFileInput')?.addEventListener('change', async e => {
            const file = e.target.files?.[0]; e.target.value = '';
            if (file) await this.importV3Sync(file);
        });
        document.getElementById('secureTransferExportBtn')?.addEventListener('click', () => this.exportSecureTransfer());
        document.getElementById('secureTransferImportBtn')?.addEventListener('click', () => this.importSecureTransfer());
    }

    async exportSecureTransfer() {
        if (this.decoyBlocks('transfer')) return;
        if (!this.sessionKeys) return this.showDecoyPermissionPrompt();
        try {
            const password = prompt('أنشئ رمزًا سريًا للنقل (8 أحرف على الأقل):');
            if (!password) return;
            if (password.length < 8) return this.showToast('❌', 'رمز النقل يجب أن يكون 8 أحرف على الأقل');
            const confirmPassword = prompt('أعد إدخال رمز النقل:');
            if (password !== confirmPassword) return this.showToast('❌', 'رمزا النقل غير متطابقين');
            const result = await PassAuraSync.createSecureTransfer(this.decryptedAccounts, password);
            try { await SecureClipboard.copy(result.token); } catch (_) {}
            const attachmentText = result.attachmentCount ? ` / ${result.attachmentCount} مرفق` : '';
            document.getElementById('secureTransferStatus').textContent = `✅ تم إنشاء نقل مشفّر لـ ${result.accountCount} حساب${attachmentText}. رمز النقل نُسخ للحافظة.`;
            await AuditManager.log('SECURE_TRANSFER_CREATED', { count: result.accountCount, attachments: result.attachmentCount }, this.sessionKeys.macKey);
            this.showToast('🔐', 'تم إنشاء رمز النقل الآمن ونسخه');
            alert('رمز النقل الآمن:\n\n' + result.token + '\n\nاستخدمه على الجهاز الآخر داخل PassAura مع رمز التشفير، ولا تشاركهما معًا في نفس الرسالة. الرمز صالح لمدة ساعة فقط.');
        } catch (err) {
            console.error('[exportSecureTransfer]', err);
            this.showToast('❌', err.message || 'فشل إنشاء النقل الآمن');
        }
    }

    async importSecureTransfer() {
        if (this.decoyBlocks('transfer')) return;
        if (!this.sessionKeys) return this.showDecoyPermissionPrompt();
        if (window.PassAuraLicense && window.PassAuraLicense.blocks()) return window.PassAuraLicense.notifyBlocked();
        try {
            const input = prompt('الصق رابط النقل أو رمز النقل:');
            if (!input) return;
            const password = prompt('أدخل رمز التشفير الذي أنشأه المرسل:');
            if (!password) return;
            const recovered = await PassAuraSync.recoverSecureTransfer(input, password);
            const result = await PassAuraSync.mergeIntoCurrentVault(this, recovered.data);
            await PassAuraSync.consumeSecureTransfer(recovered.token);
            const attachmentCount = (recovered.data.accounts || []).reduce((n, a) => n + (Array.isArray(a.attachments) ? a.attachments.length : 0), 0);
            let message = `تم الاسترداد: ${result.added} جديد / ${result.updated} محدث`;
            if (attachmentCount) message += ` / ${attachmentCount} مرفق`;
            document.getElementById('secureTransferStatus').textContent = `✅ ${message}. تم حذف النقل من الخادم بعد الاسترداد.`;
            await AuditManager.log('SECURE_TRANSFER_RECOVERED', { added: result.added, updated: result.updated, attachments: attachmentCount }, this.sessionKeys.macKey);
            this.showToast('🔄', message);
        } catch (err) {
            console.error('[importSecureTransfer]', err);
            this.showToast('❌', err.message || 'فشل استرداد النقل الآمن');
        }
    }

    async confirmCurrentMasterPassword() {
        const password = prompt('أدخل كلمة المرور الرئيسية للتأكيد');
        if (!password) return null;
        const authRecord = await DBManager.getRecord('settings', 'auth_record');
        if (!authRecord || !await CryptoManager.verifyPassword(password, authRecord)) {
            this.showToast('❌', 'كلمة المرور الرئيسية غير صحيحة');
            return null;
        }
        return password;
    }

    async exportV3Sync() {
        if (this.decoyBlocks('transfer')) return;
        if (!this.sessionKeys) return this.showDecoyPermissionPrompt();
        try {
            const password = await this.confirmCurrentMasterPassword();
            if (!password) return;
            await PassAuraSync.exportFile(this.decryptedAccounts, password);
            await AuditManager.log('SYNC_EXPORT', { count: this.decryptedAccounts.length }, this.sessionKeys.macKey);
            document.getElementById('syncStatus').textContent = '✅ تم إنشاء ملف .pasync مشفّر. يمكنك وضعه في النقل الآمن أو أي مكان تختاره؛ محتواه لا يُقرأ بدون كلمة المرور الرئيسية.';
            this.showToast('🔐', 'تم تصدير مزامنة Zero-Knowledge');
        } catch (err) {
            console.error('[exportV3Sync]', err);
            this.showToast('❌', err.message || 'فشل تصدير المزامنة');
        }
    }

    async importV3Sync(file) {
        if (this.decoyBlocks('transfer')) return;
        if (!this.sessionKeys) return this.showDecoyPermissionPrompt();
        if (window.PassAuraLicense && window.PassAuraLicense.blocks()) return window.PassAuraLicense.notifyBlocked();
        try {
            const password = await this.confirmCurrentMasterPassword();
            if (!password) return;
            const data = await PassAuraSync.importFile(file, password);
            const result = await PassAuraSync.mergeIntoCurrentVault(this, data);
            let message = `تمت المزامنة: ${result.added} جديد / ${result.updated} محدث`;
            if (result.conflicts?.length) {
                message += ` / ${result.conflicts.length} تعارض لم يُدمج تلقائيًا`;
                document.getElementById('syncStatus').textContent = `⚠️ ${message}. النسخة المحلية لم تُستبدل تلقائيًا عند التعارض؛ راجع العناصر المتعارضة قبل الدمج.`;
                this.showToast('⚠️', message);
            } else {
                document.getElementById('syncStatus').textContent = `✅ ${message}. لم يتم نقل مفاتيح المصادقة أو إعدادات الجهاز.`;
                this.showToast('🔄', message);
            }
        } catch (err) {
            console.error('[importV3Sync]', err);
            this.showToast('❌', 'فشل الاستيراد: الملف تالف أو كلمة المرور غير صحيحة');
        }
    }

    bindIdentityCenter() {
        const note = document.getElementById('identityStatusNote');
        const report = (label, detail, ok) => {
            if (note) note.textContent = label + ': ' + detail;
            this.showToast(ok ? '✓' : 'ℹ️', detail);
        };
        document.querySelectorAll('.identity-action').forEach(btn => btn.addEventListener('click', async () => {
            const action = btn.dataset.identityAction;
            btn.disabled = true;
            const oldText = btn.textContent;
            btn.textContent = '...';
            try {
                const native = window.PassAuraNative;
                if (action === 'transfer') {
                    try { if (window.PassAuraAndroid && typeof window.PassAuraAndroid.openTransferCenter === 'function') { window.PassAuraAndroid.openTransferCenter(); return; } } catch (_) { }
                    report('النقل الآمن', 'الفحص اكتمل: لا توجد جلسة نقل نشطة. ابدأ النقل من قسم النقل الآمن عند توفر جهاز آخر.', false);
                    return;
                }
                if (action === 'passkeys') {
                    const supported = typeof PassAuraPasskeys !== 'undefined' && PassAuraPasskeys.supported();
                    report('Passkeys', supported ? 'الجهاز يدعم إنشاء Passkey من داخل PassAura.' : 'إنشاء Passkey غير متاح حاليًا على هذا الجهاز أو المتصفح.', supported);
                    return;
                }
                if (action === 'webauthn') {
                    const supported = typeof WebAuthnManager !== 'undefined' && await WebAuthnManager.isPlatformAuthenticatorAvailable();
                    report('WebAuthn', supported ? 'تم العثور على وسيلة مصادقة محلية متاحة.' : (typeof WebAuthnManager !== 'undefined' ? WebAuthnManager.getUnavailableReason() : 'مكوّن WebAuthn غير محمّل.'), supported);
                    return;
                }
                if (action === 'credential' || action === 'autofill') {
                    if (!native?.isAndroid) {
                        report('الملء التلقائي', 'يتطلب تطبيق Android وخدمة الملء التلقائي في النظام.', false);
                        return;
                    }
                    const enabled = !!native.isAutofillServiceEnabled();
                    report('الملء التلقائي', enabled ? 'PassAura مفعّل كخدمة الملء التلقائي.' : 'PassAura غير محدد كخدمة الملء التلقائي. افتح إعدادات Android من زر الإعدادات الرئيسي.', enabled);
                    return;
                }
                if (action === 'device') {
                    if (native?.isAndroid && native.canUseDeviceUnlock()) {
                        const ok = await requestPassAuraDeviceUnlock();
                        report('قفل الجهاز', ok ? 'نجحت المصادقة المحلية.' : 'لم تكتمل المصادقة المحلية.', ok);
                        return;
                    }
                    if (typeof WebAuthnManager !== 'undefined' && await WebAuthnManager.isPlatformAuthenticatorAvailable()) {
                        report('قفل الجهاز', 'وسيلة مصادقة محلية متاحة.', true);
                    } else {
                        report('قفل الجهاز', typeof WebAuthnManager !== 'undefined' ? WebAuthnManager.getUnavailableReason() : 'لا توجد وسيلة مصادقة محلية متاحة.', false);
                    }
                    return;
                }
                if (action === 'recovery') {
                    await this.checkRecoveryReadiness();
                    return;
                }
                if (action === 'compatibility') {
                    const android = native?.isAndroid ? 'Android' : 'Web/PWA';
                    const secure = window.isSecureContext ? 'سياق آمن' : 'السياق غير آمن';
                    const autofill = native?.isAndroid ? (native.isAutofillServiceEnabled() ? 'الملء التلقائي مفعّل' : 'الملء التلقائي غير مفعّل') : 'الملء التلقائي يحتاج Android';
                    const passkeys = typeof PassAuraPasskeys !== 'undefined' && PassAuraPasskeys.supported() ? 'Passkeys متاحة' : 'Passkeys غير متاحة';
                    report('فحص التوافق', [android, secure, autofill, passkeys].join(' — '), !!window.isSecureContext);
                }
            } catch (err) {
                console.error('[identity check failed]', action, err);
                report('تعذر الفحص', err.message || 'حدث خطأ أثناء الفحص.', false);
            } finally {
                btn.disabled = false;
                btn.textContent = oldText;
            }
        }));
    }

    async checkRecoveryReadiness() {
        try {
            const auth = await DBManager.getRecord('settings', 'auth_record');
            if (!auth) return this.showToast('⚠️', t('identityRecoveryNoVault'));
            if (window.PassAuraNative?.isAndroid) {
                const backups = window.PassAuraNative.listBackups();
                if (backups && backups.length) {
                    return this.showToast('✅', t('identityRecoveryReady', backups.length));
                }
                this.showToast('⚠️', t('identityRecoveryMissing'));
                const btn = document.getElementById('exportPaxBtn');
                if (btn) btn.focus();
                return;
            }
            this.showToast('ℹ️', t('identityRecoveryWeb')); 
        } catch (err) {
            this.showToast('❌', t('identityRecoveryFailed'));
        }
    }

    async checkBreachedPassword() {
        if (!window.PassAuraOnline?.requireInternet('HIBP')) return;
        if (window.PassAuraOnline?.checkConnection && !await window.PassAuraOnline.checkConnection()) {
            return this.showToast('🌐', t('internetRequired', 'HIBP'));
        }
        const pass = this.accountPassword.value;
        if (!pass) return this.showToast('⚠️', t('enterPasswordFirst'));
        const btn = document.getElementById('checkBreachedBtn');
        btn.textContent = t('checkBreachBtnChecking'); btn.disabled = true;
        try {
            const msgBuffer = new TextEncoder().encode(pass);
            const hashBuffer = await crypto.subtle.digest('SHA-1', msgBuffer);
            const hashArray = Array.from(new Uint8Array(hashBuffer));
            const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
            const prefix = hashHex.substring(0, 5);
            const suffix = hashHex.substring(5);
            const response = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`);
            const text = await response.text();
            const breaches = text.split('\n');
            const match = breaches.find(line => line.startsWith(suffix));
            if (match) {
                const count = match.split(':')[1].trim();
                this.showToast('🚨', t('breachedToast', count));
                this.weakPasswordWarning.style.display = 'flex';
                setSafeHTML(this.weakPasswordWarning, `🚨 ${this.escapeHTML(t('breachedWarningText', count))} <button type="button" class="btn-link" id="autoFixWeakBtn">${this.escapeHTML(t('changeNowBtn'))}</button>`);
                document.getElementById('autoFixWeakBtn').addEventListener('click', () => {
                    const strongPass = PasswordGenerator.generate({ length: 16, upper: true, lower: true, numbers: true, symbols: true });
                    this.accountPassword.value = strongPass;
                    this.checkPasswordStrength(strongPass);
                });
            } else {
                this.showToast('✅', t('passwordSafeNoBreach'));
                this.weakPasswordWarning.style.display = 'none';
            }
        } catch (err) { console.error('[checkBreachedPassword FAILED]', err.message, '\n', err.stack); this.showToast('❌', t('breachCheckConnFailed')); } 
        finally { btn.textContent = t('checkBreachBtn'); btn.disabled = false; }
    }

    renderHomeDashboard() {
        try {
            const accounts = this.decryptedAccounts || [];
            const total = accounts.length;
            const weak = accounts.filter(a => this.passwordHealth(a).weak).length;
            const old = accounts.filter(a => this.passwordHealth(a).old).length;
            const passes = accounts.map(a => String(a.pass || '')).filter(Boolean);
            const counts = new Map();
            passes.forEach(p => counts.set(p, (counts.get(p) || 0) + 1));
            const duplicatePasswords = [...counts.values()].filter(n => n > 1).reduce((n, v) => n + v - 1, 0);
            const noTotp = accounts.filter(a => !a.totp).length;
            const noDomain = accounts.filter(a => !a.url).length;
            let score = total ? 100 : 0;
            if (total) {
                score -= Math.round((weak / total) * 35);
                score -= Math.round((old / total) * 15);
                score -= Math.min(30, Math.round((duplicatePasswords / total) * 30));
                score -= Math.round((noTotp / total) * 15);
                score -= Math.round((noDomain / total) * 5);
                score = Math.max(0, Math.min(100, score));
            }
            const weakClass = score >= 85 ? 'good' : score >= 60 ? 'medium' : 'low';
            const scoreCard = document.getElementById('homeScoreCard');
            if (scoreCard) setSafeHTML(scoreCard, `
                <div class="score-ring-large ${weakClass}" style="--score:${score}"><span>${score}</span><small>/100</small></div>
                <div class="score-card-copy"><span class="section-eyebrow">SECURITY SCORE</span><h2>${score >= 85 ? 'الخزنة بحالة ممتازة' : score >= 60 ? 'هناك تحسينات مقترحة' : 'الخزنة تحتاج إلى انتباه'}</h2><p>تم احتساب النتيجة محليًا من حالة كلمات المرور وعمرها والتكرار وإعدادات الأمان.</p><button id="homeFixSecurityBtn" class="primary-btn compact-btn" type="button">تحسين أمانك <span>→</span></button></div>
                <div class="score-mini-grid"><div><strong>${total}</strong><span>حساب</span></div><div><strong>${Math.max(0,total-weak)}</strong><span>قوي</span></div><div><strong>${weak}</strong><span>ضعيف</span></div><div><strong>${duplicatePasswords}</strong><span>مكرر</span></div></div>`);
            document.getElementById('homeFixSecurityBtn')?.addEventListener('click', () => document.querySelector('[data-tab="security"]')?.click());
            const orb = document.getElementById('homeScoreOrb'); if (orb) orb.textContent = String(score);
            const recent = document.getElementById('homeRecentAccounts');
            if (recent) {
                const list = [...accounts].sort((a,b) => Number(b.updatedAt || b.createdAt || 0) - Number(a.updatedAt || a.createdAt || 0)).slice(0, 5);
                setSafeHTML(recent, list.length ? list.map(acc => {
                    const meta=this.getPlatformMeta(acc);
                    return `<button class="home-recent-item" type="button" data-open-account="${this.escapeHTML(acc.id)}"><span class="home-recent-icon">${this.getPlatformIcon(acc.platform)}</span><span class="home-recent-copy"><strong>${this.escapeHTML(acc.platform || 'حساب')}</strong><small>${this.escapeHTML(acc.email || acc.url || 'بدون اسم مستخدم')}</small></span><span class="home-recent-arrow">‹</span></button>`;
                }).join('') : '<div class="home-empty">لا توجد حسابات بعد — أضف أول حساب لتبدأ.</div>');
                recent.querySelectorAll('[data-open-account]').forEach(btn => btn.addEventListener('click', () => {
                    const acc=this.decryptedAccounts.find(a=>a.id===btn.dataset.openAccount); if(acc) this.openAccountModal(acc);
                }));
            }
            const actions = document.getElementById('homeSecurityActions');
            if (actions) {
                const rows=[];
                if (weak) rows.push(`<button type="button" class="home-action-row danger" data-open-security><span>🔴</span><span><strong>${weak} كلمات مرور ضعيفة</strong><small>راجعها وحسّنها الآن</small></span><b>→</b></button>`);
                if (duplicatePasswords) rows.push(`<button type="button" class="home-action-row warning" data-open-security><span>🟠</span><span><strong>${duplicatePasswords} كلمات مرور مكررة</strong><small>استخدم كلمات مختلفة لكل خدمة</small></span><b>→</b></button>`);
                if (old) rows.push(`<button type="button" class="home-action-row warning" data-open-security><span>🟡</span><span><strong>${old} كلمات مرور قديمة</strong><small>مر عليها أكثر من 180 يومًا</small></span><b>→</b></button>`);
                if (!rows.length) rows.push('<div class="home-action-row success"><span>✓</span><span><strong>لا توجد مشاكل حرجة</strong><small>استمر في الحفاظ على مستوى الأمان.</small></span></div>');
                setSafeHTML(actions, rows.join(''));
            }
        } catch (err) {
            console.error('[renderHomeDashboard FAILED]', err.message, err.stack);
        }
    }

    updateStats() {
        try {
            const total = this.decryptedAccounts.length;
            const withPass = this.decryptedAccounts.filter(a => a.pass);   // 2FA-only entries have no password: they are neither weak nor reused
            const weak = withPass.filter(a => a.pass.length < 12).length;
            const reused = withPass.length - new Set(withPass.map(a => a.pass)).size;
            const old = this.decryptedAccounts.filter(a => this.passwordHealth(a).old).length;
            console.log('[updateStats] total:', total, 'weak:', weak, 'reused:', reused);
            setSafeHTML(this.statsGrid, `
                <div class="stat-card"><div class="stat-icon">🔐</div><div><div class="stat-value">${total}</div><div class="stat-label">${this.escapeHTML(t('totalAccountsLabel'))}</div></div></div>
                <div class="stat-card ${weak > 0 || reused > 0 || old > 0 ? 'warning' : ''}"><div class="stat-icon">${weak > 0 || old > 0 ? '⚠️' : '🛡️'}</div><div><div class="stat-value">${weak + reused + old}</div><div class="stat-label">مشكلات الأمان</div></div></div>
            `);
        } catch (err) {
            console.error('[updateStats FAILED]', err.message, '\n', err.stack);
            if (this.statsGrid) this.statsGrid.innerText = `⚠️ ${t('uiLoadFailed')}: ${err.message}`;
            this.showFatalError(`updateStats: ${err.message}`);
        }
    }

    checkPasswordStrength(pass) {
        let score = 0;
        if (pass.length >= 12) score += 25; if (pass.length >= 16) score += 25;
        if (/[A-Z]/.test(pass)) score += 15; if (/[a-z]/.test(pass)) score += 15;
        if (/[0-9]/.test(pass)) score += 10; if (/[^A-Za-z0-9]/.test(pass)) score += 10;
        this.strengthBar.style.width = `${Math.min(score, 100)}%`;
        if (score < 40) { this.strengthBar.style.background = 'var(--danger)'; this.strengthText.textContent = t('strengthVeryWeak'); this.weakPasswordWarning.style.display = 'flex'; } 
        else if (score < 75) { this.strengthBar.style.background = 'var(--warning)'; this.strengthText.textContent = t('strengthMedium'); this.weakPasswordWarning.style.display = 'none'; } 
        else { this.strengthBar.style.background = 'var(--success)'; this.strengthText.textContent = t('strengthStrong'); this.weakPasswordWarning.style.display = 'none'; }
    }

    generateNewPassword() {
        const length = parseInt(this.passLength.value);
        const options = { upper: this.incUpper.checked, lower: this.incLower.checked, numbers: this.incNumbers.checked, symbols: this.incSymbols.checked };
        const pass = PasswordGenerator.generate({ length, ...options });
        this.generatedPassText.textContent = pass;
        this.checkPasswordStrength(pass);
    }

    // CSV interoperability: accepts common password-manager CSV schemas and
    // exports a stable PassAura CSV. Plain CSV is deliberately opt-in because
    // it contains secrets. Encrypted CSV is a password-protected AES-GCM file
    // with a PBKDF2-derived key and is intended for PassAura-to-PassAura moves.
    csvEscape(value) {
        const s = value == null ? '' : String(value);
        return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }

    // Bytes -> text: UTF-8 (with/without BOM), UTF-16 (Excel "Unicode text"), or Windows-1256 (Arabic Windows exports)
    decodeCsvBytes(buf) {
        const u8 = new Uint8Array(buf);
        if (u8[0] === 0xFF && u8[1] === 0xFE) return new TextDecoder('utf-16le').decode(u8.subarray(2));
        if (u8[0] === 0xFE && u8[1] === 0xFF) return new TextDecoder('utf-16be').decode(u8.subarray(2));
        let nul = 0; for (let i = 0; i < Math.min(u8.length, 200); i++) if (u8[i] === 0) nul++;
        if (nul > 20) return new TextDecoder(u8[0] === 0 ? 'utf-16be' : 'utf-16le').decode(u8);
        try { return new TextDecoder('utf-8', { fatal: true }).decode(u8).replace(/^\uFEFF/, ''); }
        catch (_) { try { return new TextDecoder('windows-1256').decode(u8); } catch (__) { return new TextDecoder('utf-8').decode(u8); } }
    }

    // comma, semicolon (Excel in Arabic/European locales), tab or pipe: pick the one that splits the first lines consistently
    detectCsvDelimiter(text) {
        const lines = String(text).split(/\r\n|\n|\r/).filter(l => l.trim() !== '').slice(0, 6);
        let best = ',', bestScore = -1;
        for (const d of [',', ';', '\t', '|']) {
            const counts = lines.map(l => { let q = false, n = 0; for (const c of l) { if (c === '"') q = !q; else if (c === d && !q) n++; } return n; });
            if (!counts.length || counts[0] === 0) continue;
            const consistent = counts.filter(n => n === counts[0]).length;
            const score = counts[0] * 10 + consistent;
            if (score > bestScore) { best = d; bestScore = score; }
        }
        return best;
    }

    parseCSV(text, delimiter) {
        const d = delimiter || this.detectCsvDelimiter(text);
        const rows = [];
        let row = [], cell = '', quoted = false;
        for (let i = 0; i < text.length; i++) {
            const c = text[i];
            if (quoted) {
                if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
                else if (c === '"') quoted = false;
                else cell += c;
            } else if (c === '"') quoted = true;
            else if (c === d) { row.push(cell); cell = ''; }
            else if (c === '\n' || c === '\r') {                   // \r\n, \n, or a lone \r (old Mac / some exporters)
                if (c === '\r' && text[i + 1] === '\n') continue;
                row.push(cell); rows.push(row); row = []; cell = '';
            } else cell += c;
        }
        if (cell.length || row.length) { row.push(cell); rows.push(row); }
        return rows.filter(r => r.some(v => String(v).trim() !== ''));
    }

    csvNorm(value) {
        return String(value || '').trim().toLowerCase().replace(/[\s_\-./]+/g, '');
    }

    csvHeaderMap(headers) {
        const h = headers.map(x => this.csvNorm(x));
        const lev = (a, b) => { const d = []; for (let i = 0; i <= a.length; i++) { d[i] = [i]; } for (let j = 1; j <= b.length; j++) d[0][j] = j;
            for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) { d[i][j] = Math.min(d[i-1][j] + 1, d[i][j-1] + 1, d[i-1][j-1] + (a[i-1] === b[j-1] ? 0 : 1)); if (i > 1 && j > 1 && a[i-1] === b[j-2] && a[i-2] === b[j-1]) d[i][j] = Math.min(d[i][j], d[i-2][j-2] + 1); } return d[a.length][b.length]; };
        // exact match first; then tolerate small typos / odd spellings (up to 1 edit for short names, 2 for longer ones)
        const find = (...names) => {
            for (const n of names) { const i = h.indexOf(this.csvNorm(n)); if (i >= 0) return i; }
            let best = -1, bestD = 99;
            for (const n of names) { const t = this.csvNorm(n); if (t.length < 3) continue; const tol = t.length >= 6 ? 2 : 1;
                h.forEach((x, i) => { if (!x) return; const d = lev(x, t); if (d <= tol && d < bestD) { best = i; bestD = d; } }); }
            return best;
        };
        return {
            platform: find('platform','name','title','loginname','itemname','website name'),
            email: find('email','username','login_username','loginusername','user','login'),
            pass: find('password','login_password','loginpassword','pass'),
            url: find('url','website','login_uri','loginuri','uri','hostname','origin'),
            totp: find('totp','one-time password','onetimepassword','otp','otpauth','otpauthurl','otpauthuri','totpsecret','totpkey','logintotp'),
            notes: find('notes','note','extra','comments','secure notes'),
            favorite: find('favorite','fav','favourite'),
            group: find('grouping','group','folder','collection','collections','category','tags')
        };
    }

    csvValue(row, index) { return index >= 0 && index < row.length ? String(row[index] ?? '').trim() : ''; }

    normalizeImportedAccount(row, map) {
        let platform = this.csvValue(row, map.platform);
        let email = this.csvValue(row, map.email);
        let pass = this.csvValue(row, map.pass);
        const url = this.csvValue(row, map.url);
        const notes = this.csvValue(row, map.notes);
        const group = this.csvValue(row, map.group);
        const totp = this.csvValue(row, map.totp);
        if (!platform) platform = url || 'Imported Login';
        if (!email && map.email < 0) email = '';
        if (!pass && map.pass < 0) return null;
        if (!pass && !email && !url) return null;
        const extras = [group && `Group: ${group}`, notes].filter(Boolean).join('\n');
        // Google Password Manager lists app logins as android://<signature>@<package>/ : keep the package, not a fake URL
        const am = /^android:\/\/[^@]*@([A-Za-z0-9._]+)\/?/i.exec(url);
        return {
            platform: platform || 'Imported Login',
            packageName: am ? am[1] : '',
            email,
            pass,
            totp,
            isFavorite: /^(1|true|yes|y|favorite|fav)$/i.test(this.csvValue(row, map.favorite)),
            importUrl: am ? '' : url,
            importNotes: extras,
            savedFrom: { type: 'import', via: 'ملف استيراد', at: Date.now() }
        };
    }

    async deriveCSVKey(password, salt) {
        const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
        return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 250000, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt','decrypt']);
    }

    b64FromBytes(bytes) { let s=''; const a=new Uint8Array(bytes); for(let i=0;i<a.length;i+=0x8000) s+=String.fromCharCode(...a.subarray(i,i+0x8000)); return btoa(s); }
    bytesFromB64(s) { const bin=atob(s); const a=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) a[i]=bin.charCodeAt(i); return a; }

    async encryptCSVText(csvText, password) {
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const key = await this.deriveCSVKey(password, salt);
        const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(csvText));
        return JSON.stringify({ format:'PassAura-Encrypted-CSV', version:1, kdf:'PBKDF2-SHA256', iterations:250000, cipher:'AES-256-GCM', salt:this.b64FromBytes(salt), iv:this.b64FromBytes(iv), data:this.b64FromBytes(cipher) });
    }

    async decryptCSVText(payload, password) {
        const obj = JSON.parse(payload);
        if (obj.format !== 'PassAura-Encrypted-CSV' || obj.version !== 1) throw new Error('Unsupported encrypted CSV');
        const salt = this.bytesFromB64(obj.salt), iv = this.bytesFromB64(obj.iv), data = this.bytesFromB64(obj.data);
        const key = await this.deriveCSVKey(password, salt);
        const plain = await crypto.subtle.decrypt({ name:'AES-GCM', iv }, key, data);
        return new TextDecoder().decode(plain);
    }

    async downloadTextFile(filename, mime, text) {
        const N = window.PassAuraNative;
        if (N?.isAndroid && N.saveFile) return await N.saveFile(filename, mime, text);
        const blob = new Blob([text], { type: mime });
        const url = URL.createObjectURL(blob); const a = document.createElement('a');
        a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return true;
    }

    // Shows whether the UI files were served from the encrypted resource pack (see tools/build_web.py).
    showResourceProtection() {
        try {
            const el = document.getElementById('resourceProtectionStatus');
            const b = window.PassAuraAndroid;
            if (!el || !b || typeof b.getResourceProtection !== 'function') return;
            const r = JSON.parse(b.getResourceProtection() || '{}');
            el.textContent = r.vault
                ? '🔒 ملفات الواجهة محمية: تُقدَّم من حزمة مشفّرة (' + (r.served || 0) + ' ملف).'
                : (r.packPresent ? '⚠️ الحزمة المشفّرة موجودة لكن لم تُستخدم (تحقق من التوقيع).' : 'ℹ️ ملفات الواجهة غير مشفّرة في هذه النسخة.');
        } catch (_) { }
    }

    // Wall 10: the native side already STOPS the app for active attacks (debugger / hooking / forged APK). Everything else is a warning here.
    warnIfDeviceTampered() {
        try {
            if (this._integrityWarned || !window.PassAuraAndroid || typeof window.PassAuraAndroid.getIntegritySignals !== 'function') return;
            const s = JSON.parse(window.PassAuraAndroid.getIntegritySignals() || '[]');
            if (!s.length) return;
            this._integrityWarned = true;
            const msg = [];
            if (s.includes('hooking_tools')) msg.push(this.tv('أدوات حقن/تعديل مثبّتة على الجهاز', 'injection / hooking tools are installed'));
            if (s.includes('root_suspected')) msg.push(this.tv('الجهاز يبدو مكسور الحماية (Root)', 'the device looks rooted'));
            if (s.includes('emulator_suspected')) msg.push(this.tv('التطبيق يعمل على محاكي', 'the app runs on an emulator'));
            if (s.includes('accessibility_service')) msg.push(this.tv('خدمة وصول تستطيع قراءة الشاشة مفعّلة', 'an accessibility service that can read the screen is on'));
            if (!msg.length) return;
            this.showToast('⚠️', this.tv('تحذير أمني: ', 'Security warning: ') + msg.join(this.tv('، ', ', ')) + this.tv('. تجنّب عرض أو تصدير كلمات المرور على هذا الجهاز.', '. Avoid showing or exporting passwords on this device.'));
        } catch (_) { }
    }

    buildCSVText(fmt) {
        fmt = fmt || (document.getElementById('csvExportFormat') || {}).value || 'google';
        const catalog = Array.isArray(window.PASSAURA_APP_CATALOG) ? window.PASSAURA_APP_CATALOG : [];
        const urlFor = acc => {
            const u = acc.url || acc.importUrl || '';
            if (u || fmt !== 'google') return u;
            const hit = catalog.find(c => String(c.name || '').toLowerCase() === String(acc.platform || '').toLowerCase());
            return hit && hit.domain ? 'https://' + hit.domain : '';
        };
        const note = acc => acc.notes || acc.importNotes || '';
        let header, row;
        if (fmt === 'google') {
            // exactly what Google Password Manager / Chrome exports and imports
            header = ['name', 'url', 'username', 'password', 'note'];
            row = acc => [acc.platform, urlFor(acc), acc.email, acc.pass, note(acc)];
        } else {
            header = ['name','url','username','password','totp','favorite','notes'];
            row = acc => [acc.platform, urlFor(acc), acc.email, acc.pass, acc.totp || '', acc.isFavorite ? 'true' : 'false', note(acc)];
        }
        const lines = [header.join(',')];
        for (const acc of this.decryptedAccounts) lines.push(row(acc).map(v => this.csvEscape(v)).join(','));
        return '\uFEFF' + lines.join('\r\n') + '\r\n';
    }

    // Transfer needs a fresh confirmation: biometric / device lock first, or the PassAura master password instead.
    async requireTransferAuth() {
        if (!this.sessionKeys) return false;
        try {
            if (window.PassAuraNative?.isAndroid && window.PassAuraNative.canUseDeviceUnlock?.()) {
                if (await requestPassAuraDeviceUnlock()) return true;
                if (!confirm('لم يتم التحقق بالبصمة أو قفل الجهاز.\nهل تريد إدخال كلمة مرور PassAura الرئيسية بدلًا من ذلك؟')) return false;
            }
            const p = prompt('أدخل كلمة مرور PassAura الرئيسية لتأكيد نقل كلمات المرور:');
            if (!p) return false;
            const auth = await DBManager.getRecord('settings', 'auth_record');
            const keys = auth ? await CryptoManager.verifyPassword(p, auth) : null;
            if (!keys) { this.showToast('❌', 'كلمة المرور غير صحيحة'); return false; }
            SecureMemory.wipe(new Uint8Array(keys.encryptionKey)); SecureMemory.wipe(new Uint8Array(keys.macKey));
            return true;
        } catch (e) { console.error('[transfer auth]', e); return false; }
    }

    async transferPasswords(encrypted) {
        if (this.decoyBlocks('transfer')) return;
        if (!this.sessionKeys || !this.decryptedAccounts.length) return this.showToast('⚠️', 'لا توجد حسابات لنقلها.');
        const bridge = window.PassAuraAndroid;
        if (!bridge || typeof bridge.transferSendPasswords !== 'function') return this.showToast('⚠️', 'نقل كلمات المرور متاح داخل تطبيق أندرويد فقط.');
        // 1) identity check BEFORE anything is prepared or sent
        if (!(await this.requireTransferAuth())) return;
        // 2) encrypted file needs its own password; plain needs an explicit warning
        let password = '';
        if (encrypted) {
            password = prompt('أنشئ كلمة مرور لتشفير ملف النقل (8 أحرف على الأقل). ستحتاجها على الهاتف الآخر:');
            if (!password || password.length < 8) return this.showToast('⚠️', 'كلمة مرور التشفير قصيرة جدًا.');
            const again = prompt('أعد إدخال كلمة مرور التشفير:');
            if (password !== again) return this.showToast('❌', 'كلمتا المرور غير متطابقتين.');
        } else if (!confirm('⚠️ سيتم إرسال كلمات المرور كنص واضح (CSV غير مشفّر).\nسيُحفظ الملف على الهاتف الآخر دون تشفير حتى تحذفه.\n\nمتابعة؟')) {
            return;
        }
        try {
            const csv = this.buildCSVText(encrypted ? 'passaura' : undefined);
            const day = new Date().toISOString().split('T')[0];
            const payload = encrypted ? await this.encryptCSVText(csv, password) : csv;
            const filename = encrypted ? `PassAura_Encrypted_CSV_${day}.passcsv` : `PassAura_Credentials_${day}.csv`;
            if (!bridge.transferSendPasswords(filename, payload, !!encrypted)) return this.showToast('❌', 'تعذر بدء النقل.');
            try { await AuditManager.log(encrypted ? 'TRANSFER_PASSWORDS_ENCRYPTED' : 'TRANSFER_PASSWORDS_PLAIN', { count: this.decryptedAccounts.length }, this.sessionKeys?.macKey); } catch (_) {}
            this.showToast('📡', 'امسح كود الاستقبال من الهاتف الآخر لبدء النقل.');
        } catch (err) { console.error('[transferPasswords]', err); this.showToast('❌', 'فشل تجهيز كلمات المرور للنقل.'); }
    }

    async exportCSV(encrypted) {
        if (this.decoyBlocks('exportCSV')) return;
        if ((!this.sessionKeys && !this.isDecoyMode) || !this.decryptedAccounts.length) return this.showToast('⚠️', 'لا توجد حسابات لتصديرها.');
        if (!this.isDecoyMode && !encrypted && !(await this.requireSensitiveAuth())) return;
        if (!encrypted && !confirm('⚠️ ملف CSV غير مشفّر وسيحتوي على كلمات المرور كنص واضح.\nلا ترسله بالبريد أو ترفعه للسحابة، واحذفه بعد الانتهاء.\n\nمتابعة التصدير؟')) return;
        let password = '';
        if (encrypted) {
            password = prompt('أنشئ كلمة مرور لملف CSV المشفّر (8 أحرف على الأقل):');
            if (!password || password.length < 8) return this.showToast('⚠️', 'كلمة مرور التصدير قصيرة جدًا.');
            const confirmPassword = prompt('أعد إدخال كلمة مرور ملف CSV المشفّر:');
            if (password !== confirmPassword) return this.showToast('❌', 'كلمتا المرور غير متطابقتين.');
        }
        try {
            const csv = this.buildCSVText(encrypted ? 'passaura' : undefined);
            let payload, filename, mime;
            if (encrypted) {
                payload = await this.encryptCSVText(csv, password);
                filename = `PassAura_Encrypted_CSV_${new Date().toISOString().split('T')[0]}.passcsv`;
                mime = 'application/octet-stream';
            } else {
                payload = csv;
                filename = `PassAura_Credentials_${new Date().toISOString().split('T')[0]}.csv`;
                mime = 'text/csv';
            }
            const saved = await this.downloadTextFile(filename, mime, payload);
            if (!saved) return this.showToast('⚠️', 'لم يتم حفظ الملف.');
            this.showToast('📤', `تم تصدير ${this.decryptedAccounts.length} حساب — ${filename}`);
            try { if (!this.isDecoyMode) await AuditManager.log(encrypted ? 'CSV_EXPORTED_ENCRYPTED' : 'CSV_EXPORTED_PLAIN', { count:this.decryptedAccounts.length }, this.sessionKeys?.macKey); } catch (_) {}
        } catch (err) { console.error('[exportCSV]', err); this.showToast('❌', 'فشل تصدير CSV.'); }
    }

    async importCSV(e) {
        if (this.decoyBlocks('import')) return;
        if (window.PassAuraLicense && window.PassAuraLicense.blocks()) return window.PassAuraLicense.notifyBlocked();
        const pickedFiles = Array.from(e.target.files || []); const file = pickedFiles[0]; e.target.value=''; if (!file) return;
        try {
            let imported = null, oneP = null;
            if (window.PassAuraImport1P) {
                try { oneP = await window.PassAuraImport1P.tryFile(file, this, pickedFiles); }
                catch (err1) { if (err1 && err1.userMessage) return this.showToast('❌', err1.userMessage); oneP = null; }
                if (oneP) { imported = oneP.accounts; if (!imported.length) throw new Error('No items'); }
            }
            if (!imported) {
                let text = this.decodeCsvBytes(await file.arrayBuffer());
                if (text.trimStart().startsWith('{"format":"PassAura-Encrypted-CSV"')) {
                    const password = prompt('أدخل كلمة مرور ملف CSV المشفّر:');
                    if (!password) return;
                    try { text = await this.decryptCSVText(text, password); }
                    catch (_) { return this.showToast('❌', 'كلمة المرور خاطئة أو الملف تالف.'); }
                }
                text = text.replace(/^\uFEFF/, '');
                const rows = this.parseCSV(text);
                if (rows.length < 2) throw Object.assign(new Error('CSV empty'), { userMessage: 'الملف فارغ أو فيه صف عناوين فقط، لا توجد حسابات.' });
                let map = this.csvHeaderMap(rows[0]);
                if (map.pass < 0 && map.email < 0) {
                    // headers unreadable even with typo tolerance: assume Google's column order (name,url,username,password,note)
                    if (rows[0].length < 4) throw Object.assign(new Error('Unsupported CSV headers'), { userMessage: 'لم أتعرف على أعمدة الملف. الأعمدة الموجودة: ' + rows[0].slice(0, 8).join(' | ') });
                    map = { platform: 0, url: 1, email: 2, pass: 3, notes: 4, totp: -1, favorite: -1, group: -1 };
                }
                imported = rows.slice(1).map(r => this.normalizeImportedAccount(r, map)).filter(Boolean);
                if (!imported.length) throw Object.assign(new Error('No credentials'), { userMessage: 'لم أجد في الملف حسابات تحتوي كلمة مرور.' });
            }
            const detail = oneP && window.PassAuraImport1P ? '\n\n' + window.PassAuraImport1P.summary(oneP) : '';
            const proceed = confirm(`تم التعرف على ${imported.length} عنصرًا من الملف.${detail}\n\nسيتم تخطي المكرر (نفس الاسم + اسم المستخدم).\n\nاستيراد الآن؟`);
            if (!proceed) return;
            const keyOf = a => { const base = `${(a.platform||'').toLowerCase()}|${(a.email||'').toLowerCase()}`; return (!a.email && !a.pass) ? `${base}|${String(a.notes||a.importNotes||'').slice(0, 40).toLowerCase()}` : base; };
            const existingKeys = new Set(this.decryptedAccounts.map(keyOf));
            let added=0, skipped=0;
            for (const acc of imported) {
                const key = keyOf(acc);
                if (existingKeys.has(key)) { skipped++; continue; }
                const clean = { platform:acc.platform, email:acc.email, pass:acc.pass, totp:acc.totp||'', isFavorite:!!acc.isFavorite, updatedAt:acc.updatedAt||Date.now(), url:acc.url||acc.importUrl||'', notes:acc.notes||acc.importNotes||'' };
                if (Array.isArray(acc.tags) && acc.tags.length) clean.tags = acc.tags;
                if (acc.category) clean.category = acc.category;
                if (acc.customFields && Object.keys(acc.customFields).length) clean.customFields = acc.customFields;
                if (Array.isArray(acc.passwordHistory) && acc.passwordHistory.length) clean.passwordHistory = acc.passwordHistory;
                if (acc.passwordChangedAt) clean.passwordChangedAt = acc.passwordChangedAt;
                if (acc.savedFrom) clean.savedFrom = acc.savedFrom;
                if (acc.packageName) clean.packageName = acc.packageName;
                if (Array.isArray(acc.attachments) && acc.attachments.length) clean.attachments = acc.attachments;
                const encrypted = await CryptoManager.sendToWorker('encryptWithSession', { data: clean });
                await DBManager.saveRecord('vault', { id:crypto.randomUUID(), algoVersion:CryptoManager.currentAlgoVersion, ...encrypted, createdAt:Date.now() });
                existingKeys.add(key); added++;
            }
            await this.reloadAccounts();
            await AuditManager.log('CSV_IMPORTED', { added, skipped, source:file.name, from: oneP ? '1password' : 'csv' }, this.sessionKeys?.macKey);
            this.showToast('📥', `تم استيراد ${added} حساب${skipped ? ` وتخطي ${skipped} مكرر` : ''}.`);
        } catch (err) { console.error('[importCSV]', err); this.showToast('❌', (err && err.userMessage) || 'تعذّرت قراءة الملف: ليس CSV صالحًا لمدير كلمات مرور.'); }
    }

    async exportBackup() {
        if (this.decoyBlocks('export')) return;
        try {
            const password = prompt('أنشئ كلمة مرور للنسخة الاحتياطية المشفّرة:');
            if (!password || password.length < 8) return this.showToast('⚠️','كلمة مرور النسخة يجب أن تكون 8 أحرف على الأقل.');
            const confirmPass = prompt('أعد إدخال كلمة مرور النسخة:');
            if (password !== confirmPass) return this.showToast('❌','كلمتا المرور غير متطابقتين.');
            const vault = await DBManager.getAllRecords('vault');
            const settings = await DBManager.getAllRecords('settings');
            const audit = await DBManager.getAllRecords('audit');
            const payload = JSON.stringify({ app:'PassAura Enterprise', version:'2.20', timestamp:Date.now(), data:{vault,settings,audit} });
            const salt=crypto.getRandomValues(new Uint8Array(16)); const iv=crypto.getRandomValues(new Uint8Array(12));
            const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);
            const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:250000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt']);
            const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(payload));
            const container={format:'PassAura-Encrypted-Backup',version:1,kdf:'PBKDF2-SHA256',iterations:250000,cipher:'AES-256-GCM',salt:Array.from(salt),iv:Array.from(iv),data:Array.from(new Uint8Array(encrypted))};
            const filename=`PassAura_Encrypted_Backup_${new Date().toISOString().split('T')[0]}.pabackup`;
            if (!(await this.downloadTextFile(filename,'application/octet-stream',JSON.stringify(container)))) return this.showToast('⚠️','لم يتم حفظ الملف.');
            this.showToast('🔐',`تم تصدير النسخة المشفّرة (${filename})`);
            try { await AuditManager.log('BACKUP_EXPORTED_ENCRYPTED',{count:vault.length},this.sessionKeys?.macKey); } catch(_) {}
        } catch(err) { console.error('[exportBackup FAILED]',err); this.showToast('❌',`فشل التصدير: ${err.message}`); }
    }

    async importBackup(e) {
        if (this.decoyBlocks('import')) return;
        if (window.PassAuraLicense && window.PassAuraLicense.blocks()) return window.PassAuraLicense.notifyBlocked();
        if (!this.sessionKeys) { try { e.target.value = ''; } catch (_) { } if (!(await this._ensureUnlockedForImport())) return; }
        const file=e.target.files?.[0]; e.target.value=''; if(!file) return;
        try {
            const raw=await file.text(); let backup;
            if (raw.trimStart().startsWith('{"format":"PassAura-Encrypted-Backup"')) {
                const password=prompt('أدخل كلمة مرور النسخة الاحتياطية:'); if(!password) return;
                const c=JSON.parse(raw); const salt=new Uint8Array(c.salt), iv=new Uint8Array(c.iv), data=new Uint8Array(c.data);
                const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);
                const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:Number(c.iterations)||250000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['decrypt']);
                const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv},key,data); backup=JSON.parse(new TextDecoder().decode(plain));
            } else {
                // Legacy plaintext backups remain importable for migration only.
                backup=JSON.parse(raw);
                if(!confirm('هذه نسخة قديمة غير مشفّرة. هل تريد استيرادها الآن؟')) return;
            }
            if (backup.app !== 'PassAura Enterprise' || !backup.data || !Array.isArray(backup.data.vault) || !Array.isArray(backup.data.settings)) throw new Error('invalid');
            const guard = await this._importableBackup(backup.data);
            if (guard.total > 0 && guard.payload.vault.length === 0) return this.showToast('❌', t('importWrongMaster'));
            if (!confirm(`هيتم دمج ${guard.payload.vault.length} حسابًا من الملف مع حساباتك. الحسابات المكررة مش هتتضاعف. متابعة؟`)) return;
            await DBManager.mergeAll(JSON.stringify(guard.payload));
            if (guard.skipped > 0) alert(`${guard.skipped} ${t('importSkippedSuffix')}`);
            this.showToast('📥','تم استيراد النسخة الاحتياطية المشفّرة.');
            setTimeout(()=>window.location.reload(),1200);
        } catch(err) { console.error('[importBackup FAILED]',err); this.showToast('❌','كلمة المرور خاطئة أو النسخة تالفة.'); }
    }

    // V10: encrypted .pax export/import via the native Android vault, stored
    // under Android/data/.../files/PassAura on the device. The vault the
    // native side exports is the SAME opaque, already-encrypted blob DBManager
    // (NativeBackend) writes on every save — .pax adds a second, portable
    // layer of encryption keyed to a password the person chooses here.
    async exportPaxBackup() {
        if (this.decoyBlocks('export')) return;
        const password = prompt(t('enterExportPassword'));
        if (!password || password.length < 6) return this.showToast('⚠️', t('exportPassTooShort'));
        const confirmPassword = prompt(t('confirmNewPassPrompt'));
        if (password !== confirmPassword) return this.showToast('❌', t('exportPassMismatch'));
        try {
            const fileName = window.PassAuraNative.exportPax(password);
            if (!fileName) throw new Error('native export returned empty');
            this.showToast('📤', `${t('exportSuccess')} (${fileName})`);
            try { await AuditManager.log('BACKUP_EXPORTED_PAX', {}, this.sessionKeys?.macKey); }
            catch (logErr) { console.warn('[exportPaxBackup] audit log failed:', logErr.message); }
        } catch (err) {
            console.error('[exportPaxBackup FAILED]', err.message, '\n', err.stack);
            this.showToast('❌', `${t('exportFailed')}: ${err.message}`);
        }
    }

    /** Import needs the session key to decrypt the incoming records, but the vault locks as soon as the
     *  user leaves the vault tab - and import lives in Settings. So ask for the master password here,
     *  derive the session keys for this operation only, and let the caller carry on. A wrong password
     *  writes nothing. */
    async _ensureUnlockedForImport() {
        if (this.sessionKeys) return true;
        const pass = prompt(t('importUnlockPrompt'));
        if (!pass) return false;
        try {
            const authRecord = await DBManager.getRecord('settings', 'auth_record');
            if (!authRecord) return false;
            const keys = await CryptoManager.verifyPassword(pass, authRecord);
            if (!keys || !keys.encryptionKey) { this.showToast('❌', t('wrongPassword')); return false; }
            const raw = new Uint8Array(keys.encryptionKey);
            await CryptoManager.sendToWorker('initSession', { rawKey: Array.from(raw) });
            try { SecureMemory.wipe(raw); } catch (_) { }
            keys.encryptionKey = null;
            this.sessionKeys = keys;
            return true;
        } catch (err) {
            console.error('[import unlock]', err && err.message);
            this.showToast('❌', t('wrongPassword'));
            return false;
        }
    }

    /** Import guard: keeps only the records this vault can decrypt with the current session key.
     *  A backup made under another master password decrypts to nothing here; adding those records would
     *  put unreadable entries in the vault and make it look broken, so they are dropped and counted.
     *  When anything is dropped the backup is treated as a foreign key: no settings/security records either. */
    async _importableBackup(parsed) {
        const vault = Array.isArray(parsed && parsed.vault) ? parsed.vault : [];
        // CryptoManager is a top-level const in crypto.js, not a window property: window.CryptoManager was
        // always undefined, so this threw 'vault-locked' even with a live session. Check the session only.
        if (!this.sessionKeys) throw new Error(t('importVaultLocked'));
        const ok = [];
        for (const rec of vault) {
            try { await CryptoManager.sendToWorker('decryptWithSession', { encrypted: rec }); ok.push(rec); }
            catch (_) { /* different master password */ }
        }
        const skipped = vault.length - ok.length;
        const payload = Object.assign({}, parsed, { vault: ok });
        if (skipped > 0) { payload.settings = []; payload.security = []; }
        return { payload, skipped, total: vault.length };
    }

    /** Turns the raw storage codes thrown by the write/merge path into Arabic the user can act on. */
    _importErrorText(err) {
        const code = err && err.message;
        const map = {
            'storage-write-failed': t('importErrStorageWrite'),
            'storage-read-failed': t('importErrStorageRead'),
            'storage-reloaded-retry': t('importErrReloaded'),
            'invalid-vault-json': t('importErrInvalidVault'),
        };
        return map[code] || code || t('unexpectedErrorConsole');
    }

    /** True when the native side can restore a .pax over the current vault. */
    _canRestore() {
        return !!(window.PassAuraNative && typeof window.PassAuraNative.restoreFromPax === 'function'
            && typeof window.PassAuraAndroid !== 'undefined' && window.PassAuraAndroid
            && typeof window.PassAuraAndroid.restoreFromPax === 'function');
    }

    /** Shows the safety-copy row and the lock-screen link only when a copy actually exists. */
    refreshSafetyCopies() {
        let names = [];
        try { names = (window.PassAuraNative && window.PassAuraNative.listSafetyCopies()) || []; } catch (_) { names = []; }
        const btn = document.getElementById('safetyCopiesBtn');
        const count = document.getElementById('safetyCopiesCount');
        if (count) count.textContent = String(names.length);
        if (btn) btn.hidden = names.length === 0;
        const link = document.getElementById('safetyCopyLink');
        if (link) {
            const show = names.length > 0;
            link.hidden = !show;
            if (show && !link.dataset.wired) {
                link.dataset.wired = '1';
                link.addEventListener('click', () => this.pickSafetyCopy());
            }
        }
        return names;
    }

    _restoreErrorText(status) {
        const map = {
            'bad-file': t('restoreErrBadFile'),
            'wrong-password': t('restoreErrWrongPassword'),
            'not-a-vault': t('restoreErrNotAVault'),
            'safety-failed': t('restoreErrSafetyFailed'),
            'write-failed': t('restoreErrWriteFailed'),
            'verify-failed': t('restoreErrVerifyFailed'),
            'unsupported': t('restoreErrUnsupported'),
        };
        return map[status] || t('restoreErrWriteFailed');
    }

    /** Accepts a typed confirmation word in either language: trimmed, case-insensitive, and never
     *  tied to the keyboard the app happens to be showing. */
    _typedConfirmationOk(typed, words) {
        const value = String(typed == null ? '' : typed).trim().toLowerCase();
        if (!value) return false;
        return (words || []).some(w => String(w == null ? '' : w).trim().toLowerCase() === value);
    }

    /** Replaces the whole vault with a .pax backup. Nothing is written unless the native side
     *  decrypted it, validated it and took a safety copy first. */
    async restoreFromPaxBackup() {
        if (this.decoyBlocks('restore')) return;
        if (window.PassAuraLicense && window.PassAuraLicense.blocks()) return window.PassAuraLicense.notifyBlocked();
        if (!this._canRestore()) return this.showToast('ℹ️', t('restoreErrUnsupported'));
        try {
            const backups = window.PassAuraNative.listBackups();
            if (!backups || backups.length === 0) return this.showToast('⚠️', t('restoreNoBackups'));
            let chosen = backups[0].name;
            if (backups.length > 1) {
                const list = backups.map((b, i) => `${i + 1}) ${b.name}`).join('\n');
                const pick = prompt(`${list}\n\n${t('restorePickPrompt')}`, '1');
                const idx = parseInt(pick, 10) - 1;
                if (isNaN(idx) || !backups[idx]) return;
                chosen = backups[idx].name;
            }
            const password = prompt(t('enterBackupPassword'));
            if (!password) return;
            // Check the password here, not after the confirmation: telling the user "wrong password"
            // only after they typed the confirmation word reads like the restore failed.
            const check = (window.PassAuraNative && typeof window.PassAuraNative.checkBackup === 'function')
                ? window.PassAuraNative.checkBackup(chosen, password) : 'ok';
            if (check !== 'ok' && check !== 'unsupported') return this.showToast('❌', this._restoreErrorText(check));
            const hasAccounts = (this.decryptedAccounts || []).length > 0;
            if (hasAccounts) {
                const typed = prompt(t('restoreTypeConfirm'));
                if (!this._typedConfirmationOk(typed, [t('restoreConfirmWord'), 'استعادة', 'restore'])) return this.showToast('ℹ️', t('restoreCancelled'));
            }
            // Log the intent BEFORE the swap: an audit write persists the whole in-memory state, so
            // doing it afterwards would put the old vault back over the restored one.
            try { await AuditManager.log('VAULT_RESTORE_REQUESTED', { file: chosen }, this.sessionKeys && this.sessionKeys.macKey); } catch (_) { }
            const status = String(window.PassAuraNative.restoreFromPax(chosen, password));
            if (status !== 'ok' && status.indexOf('ok:') !== 0) return this.showToast('❌', this._restoreErrorText(status));
            const expected = status.indexOf(':') > 0 ? Number(status.split(':')[1]) : -1;
            // The file is replaced: load it into memory too, or the next write undoes the restore.
            const actual = await DBManager.reloadFromStorage();
            if (expected >= 0 && actual !== expected) return this.showToast('❌', t('restoreErrVerifyFailed'));
            alert(t('restoreDone'));
            window.location.reload();
        } catch (err) {
            console.error('[restoreFromPaxBackup]', err);
            this.showToast('❌', t('restoreErrWriteFailed'));
        }
    }

    /** Puts a pre-restore safety copy back. Reachable from settings and from the lock screen. */
    async pickSafetyCopy() {
        let names = [];
        try { names = window.PassAuraNative.listSafetyCopies() || []; } catch (_) { names = []; }
        if (!names.length) return this.showToast('ℹ️', t('restoreNoSafetyCopies'));
        let chosen = names[0];
        if (names.length > 1) {
            const list = names.map((n, i) => `${i + 1}) ${n}`).join('\n');
            const pick = prompt(`${list}\n\n${t('restorePickPrompt')}`, '1');
            const idx = parseInt(pick, 10) - 1;
            if (isNaN(idx) || !names[idx]) return;
            chosen = names[idx];
        }
        const typed = prompt(t('restoreSafetyConfirm'));
        if (!this._typedConfirmationOk(typed, [t('restoreConfirmWord'), 'استعادة', 'restore'])) return this.showToast('ℹ️', t('restoreCancelled'));
        const status = String(window.PassAuraNative.restoreSafetyCopy(chosen));
        if (status !== 'ok' && status.indexOf('ok:') !== 0) return this.showToast('❌', this._restoreErrorText(status));
        const expected = status.indexOf(':') > 0 ? Number(status.split(':')[1]) : -1;
        const actual = await DBManager.reloadFromStorage();
        if (expected >= 0 && actual !== expected) return this.showToast('❌', t('restoreErrVerifyFailed'));
        alert(t('restoreDone'));
        window.location.reload();
    }

    async importPaxBackup() {
        if (this.decoyBlocks('import')) return;
        if (window.PassAuraLicense && window.PassAuraLicense.blocks()) return window.PassAuraLicense.notifyBlocked();
        // Importing merges into the vault and decrypts every incoming record, so it needs the session key.
        // The vault locks when the user leaves the vault tab, so unlock here rather than refusing.
        if (!(await this._ensureUnlockedForImport())) return;
        try {
            const backups = window.PassAuraNative.listBackups();
            if (!backups || backups.length === 0) return this.showToast('⚠️', t('invalidBackupFile'));

            let chosen = backups[0].name;
            if (backups.length > 1) {
                const list = backups.map((b, i) => `${i + 1}) ${b.name}`).join('\n');
                const pick = prompt(`${list}\n\nاكتب الرقم لاختيار النسخة:`, '1');
                const idx = parseInt(pick, 10) - 1;
                if (isNaN(idx) || !backups[idx]) return;
                chosen = backups[idx].name;
            }

            const password = prompt(t('enterBackupPassword'));
            if (!password) return;

            const json = window.PassAuraNative.importPaxPreview(chosen, password);
            if (!json) {
                // An empty preview means either a wrong password or a damaged file; say which.
                const st = (window.PassAuraNative && typeof window.PassAuraNative.checkBackup === 'function')
                    ? window.PassAuraNative.checkBackup(chosen, password) : 'bad-file';
                this.showToast('❌', st === 'wrong-password' ? t('importErrWrongPassword') : t('invalidBackupFile'));
                return;
            }

            let parsed = null;
            try { parsed = JSON.parse(json); } catch (_) { /* opaque blob, count unknown */ }
            const guard = await this._importableBackup(parsed || {});
            if (guard.total > 0 && guard.payload.vault.length === 0) { this.showToast('❌', t('importWrongMaster')); return; }
            const accountCount = guard.payload.vault.length;

            const proceed = confirm(`${t('confirmImportOverwrite')}\n(${accountCount} ${t('totalAccountsLabel')})\n\n${t('importConfirmOk')}`);
            if (!proceed) return;

            // Merge through DBManager, not with a bare saveVault(): the in-memory state has to change with the
            // file, otherwise the next write (the lock audit entry fired on reload) puts the old vault back.
            await DBManager.mergeAll(JSON.stringify(guard.payload));
            if (guard.skipped > 0) alert(`${guard.skipped} ${t('importSkippedSuffix')}`);
            this.showToast('📥', t('importSuccessReload'));
            setTimeout(() => window.location.reload(), 600);
        } catch (err) {
            console.error('[importPaxBackup FAILED]', err && err.message, '\n', err && err.stack);
            this.showToast('❌', `${t('importFailed')}: ${this._importErrorText(err)}`);
        }
    }

    async clearAllData() {
        if (this.decoyBlocks('clearAll')) return;
        if (!confirm(t('confirmClearAllWarning'))) return;
        const confirmText = prompt(t('typeDeleteConfirm'));
        if (!this._typedConfirmationOk(confirmText, [t('deleteConfirmWord'), 'DELETE', 'delete', 'حذف'])) return;
        try {
            // A wipe, not an empty write. clearDatabase() wrote an empty vault through the normal writer,
            // which keeps the native Autofill list (every username and password the Autofill service
            // reads) and leaves the previous vault as .bak.
            await DBManager.eraseEverything();
        } catch (err) {
            console.error('[clearAllData FAILED]', err && err.message);
            this.showToast('❌', t('clearAllFailed'));
            return;
        }
        this.showToast('🗑️', t('allDataDestroyed'));
        setTimeout(() => window.location.reload(), 1500);
    }

    async setupPanicMode() {
        if (this.decoyBlocks('panicSetup')) return;
        const newPanicPass = prompt(t('enterPanicPassword'));
        if (!newPanicPass || newPanicPass.length < 4) return;
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const hashResult = await CryptoManager.sendToWorker('hashPassword', { password: Array.from(new TextEncoder().encode(newPanicPass)), salt: Array.from(salt) });
        await DBManager.saveRecord('settings', { key: 'panic_record', salt: Array.from(salt), hash: hashResult });
        try { window.PassAuraDecoy && window.PassAuraDecoy.sync(this.decryptedAccounts); } catch (_) { }
        this.showToast('🚨', t('panicModeEnabled'));
    }

    async changeMasterPassword() {
        if (this.decoyBlocks('changeMaster')) return;
        if (window.PassAuraLicense && window.PassAuraLicense.blocks()) return window.PassAuraLicense.notifyBlocked();
        if (!this.sessionKeys) return this.showToast('⚠️', t('vaultMustBeOpen'));
        // The Travel Mode archive is sealed with the current session key: changing the master password now would strand the hidden accounts.
        const travelRec = await DBManager.getRecord('settings', 'travel_mode_archive').catch(() => null);
        if (travelRec && ['active', 'preparing', 'restoring'].includes(travelRec.state)) return this.showToast('✈️', this.tv('أوقف وضع السفر أولًا قبل تغيير كلمة المرور الرئيسية، وإلا ستضيع الحسابات المخفية.', 'Turn Travel Mode off before changing the master password, or the hidden accounts would be lost.'));
        const newPass = prompt(t('enterNewMasterPass'));
        if (!newPass || newPass.length < 14) return this.showToast('⚠️', t('tooShortToast'));
        const confirmPass = prompt(t('confirmNewPassPrompt'));
        if (newPass !== confirmPass) return this.showToast('❌', t('notMatchingToast'));

        // Decrypt every account under the CURRENT (old) session key before we
        // switch keys — otherwise they'd be permanently unreadable afterwards.
        const encryptedAccounts = await DBManager.getAllRecords('vault');
        const plainAccounts = [];
        for (const encAcc of encryptedAccounts) {
            try {
                const decrypted = await CryptoManager.sendToWorker('decryptWithSession', { encrypted: encAcc });
                plainAccounts.push({ id: encAcc.id, createdAt: encAcc.createdAt, data: decrypted });
            } catch (err) { console.warn('تعذر قراءة سجل أثناء إعادة التشفير:', encAcc.id); }
        }

        const newRecord = await CryptoManager.setupVault(newPass);
        const keysToStore = { algoVersion: newRecord.algoVersion, hkdfSalt: newRecord.hkdfSalt, authSalt: newRecord.authSalt, iv: newRecord.iv, proof: newRecord.proof };

        // Switch the worker's active session to the NEW key, then re-encrypt
        // every account under it.
        const tempKey = new Uint8Array(newRecord.encryptionKeyBackup);
        await CryptoManager.sendToWorker('initSession', { rawKey: Array.from(tempKey) });
        SecureMemory.wipe(tempKey);
        for (const acc of plainAccounts) {
            const encrypted = await CryptoManager.sendToWorker('encryptWithSession', { data: acc.data });
            await DBManager.saveRecord('vault', { id: acc.id, algoVersion: newRecord.algoVersion, ...encrypted, createdAt: acc.createdAt });
        }

        await DBManager.saveRecord('settings', { key: 'auth_record', ...keysToStore });
        // Any previously-registered biometric unlock wrapped the OLD keys — invalidate it.
        const hadBiometric = await DBManager.getRecord('settings', 'biometric_record');
        if (hadBiometric) {
            await DBManager.deleteRecord('settings', 'biometric_record');
            this.biometricGroup.style.display = 'none';
            window.PassAuraNative?.bioClear?.();
        }

        this.sessionKeys = { encryptionKey: new Uint8Array(newRecord.encryptionKeyBackup), macKey: new Uint8Array(newRecord.macKeyBackup) };
        this.sessionKeys.encryptionKey = null;
        await AuditManager.log('MASTER_PASSWORD_CHANGED', {}, this.sessionKeys.macKey);
        await this.reloadAccounts();
        this.showToast('✅', hadBiometric ? t('passChangedReenableBiometric') : t('passChangedReencrypted'));
    }

    async renderSecurityCenter() {
        const container = document.getElementById('securityAlerts');
        const overview = document.getElementById('securityOverview');
        try {
            console.log('[renderSecurityCenter] accounts:', this.decryptedAccounts.length);
            const accounts = this.decryptedAccounts;
            const total = accounts.length;
            const weak = accounts.filter(a => this.passwordHealth(a).weak).length;
            const old = accounts.filter(a => this.passwordHealth(a).old).length;
            const passes = accounts.map(a => a.pass || '');
            const duplicateValues = new Set();
            passes.forEach((p, i) => { if (p && passes.indexOf(p) !== i) duplicateValues.add(p); });
            const duplicates = duplicateValues.size;
            const noTotp = accounts.filter(a => !a.totp).length;
            const noDomain = accounts.filter(a => !a.url).length;
            const passkeyCount = (typeof PassAuraPasskeys !== 'undefined' && PassAuraPasskeys.count) ? await PassAuraPasskeys.count() : 0;
            const strong = Math.max(0, total - weak);
            let score = total === 0 ? 0 : 100;
            if (total > 0) {
                score -= Math.round((weak / total) * 35);
                score -= Math.round((old / total) * 15);
                score -= Math.min(30, Math.round((duplicates / total) * 30));
                score -= Math.round((noTotp / total) * 15);
                score -= Math.round((noDomain / total) * 5);
                score = Math.max(0, Math.min(100, score));
            }
            const scoreLabel = score >= 80 ? t('securityScoreStrong') : score >= 50 ? t('securityScoreMedium') : t('securityScoreNeedsWork');
            const scoreClass = score >= 80 ? 'good' : score >= 50 ? 'medium' : 'low';

            setSafeHTML(overview, `
                <div class="security-score-card">
                    <div class="security-score-ring ${scoreClass}"><span>${score}</span><small>/100</small></div>
                    <div class="security-score-copy">
                        <span class="section-eyebrow">${this.escapeHTML(t('securityScoreEyebrow'))}</span>
                        <h3>${this.escapeHTML(t('securityScoreTitle'))}</h3>
                        <p>${this.escapeHTML(scoreLabel)}</p>
                    </div>
                </div>
                <div class="security-metrics">
                    <div class="security-metric"><strong>${total}</strong><span>${this.escapeHTML(t('securityMetricAccounts'))}</span></div>
                    <div class="security-metric ${weak ? 'warn' : ''}"><strong>${weak}</strong><span>${this.escapeHTML(t('securityMetricWeak'))}</span></div>
                    <div class="security-metric ${duplicates ? 'warn' : ''}"><strong>${duplicates}</strong><span>${this.escapeHTML(t('securityMetricDuplicates'))}</span></div>
                    <div class="security-metric ${noTotp ? 'warn' : ''}"><strong>${noTotp}</strong><span>${this.escapeHTML(t('securityMetricNoTotp'))}</span></div><div class="security-metric ${old ? 'warn' : ''}"><strong>${old}</strong><span>كلمات قديمة</span></div><div class="security-metric"><strong>${passkeyCount}</strong><span>Passkeys</span></div><div class="security-metric ${noDomain ? 'warn' : ''}"><strong>${noDomain}</strong><span>بدون نطاق</span></div>
                </div>`);

            let alerts = [];
            if (weak > 0) alerts.push(`<div class="security-alert">${this.escapeHTML(t('weakAccountsAlert', weak))}</div>`);
            if (duplicates > 0) alerts.push(`<div class="security-alert warn">${this.escapeHTML(t('duplicatePasswordsAlert', duplicates))}</div>`);
            if (noTotp > 0) alerts.push(`<div class="security-alert warn">${this.escapeHTML(t('noTotpAlert', noTotp))}</div>`);
            if (old > 0) alerts.push(`<div class="security-alert warn">⏰ ${old} حساب/حسابات لم تتغير كلمة مرورها منذ أكثر من 180 يومًا</div>`);
            if (alerts.length === 0) alerts.push(`<div class="security-alert success">${this.escapeHTML(t('noSecurityIssues'))}</div>`);
            setSafeHTML(container, alerts.join(''));
        } catch (err) {
            console.error('[renderSecurityCenter FAILED]', err.message, '\n', err.stack);
            if (container) container.innerText = `⚠️ ${t('uiLoadFailed')}: ${err.message}`;
            this.showFatalError(`renderSecurityCenter: ${err.message}`);
        }
    }

    maybeOfferAutofill() {
        const N = window.PassAuraNative;
        if (!N?.isAndroid || this.isDecoyMode) return;
        let dismissed = false;
        try { dismissed = localStorage.getItem('passaura_autofill_offer_dismissed') === '1'; } catch (_) {}
        if (dismissed || N.isAutofillServiceEnabled()) return;
        document.getElementById('autofillSheet')?.classList.add('active');
    }

    closeAutofillSheet(remember) {
        document.getElementById('autofillSheet')?.classList.remove('active');
        if (remember) { try { localStorage.setItem('passaura_autofill_offer_dismissed', '1'); } catch (_) {} }
    }

    refreshAutofillStatus() {
        const statusText = document.getElementById('autofillStatusText');
        if (!window.PassAuraNative?.isAndroid) {
            if (statusText) statusText.textContent = t('autofillAndroidOnly');
            this.refreshAutofillPermissionUI(false);
            return;
        }
        try {
            const enabled = window.PassAuraNative.isAutofillServiceEnabled();
            if (statusText) {
                statusText.textContent = enabled ? t('autofillEnabled') : t('autofillDisabled');
                statusText.classList.toggle('enabled', enabled);
            }
            this.refreshAutofillPermissionUI(enabled);
        } catch (err) {
            if (statusText) statusText.textContent = t('autofillStatusUnavailable');
            this.refreshAutofillPermissionUI(false);
        }
    }

    refreshAutofillPermissionUI(enabledOverride = null) {
        const state = document.getElementById('autofillPermissionState');
        const title = document.getElementById('autofillPermissionTitle');
        const desc = document.getElementById('autofillPermissionDescription');
        const enable = document.getElementById('enableAutofillBtn');
        if (!state || !title || !desc) return;
        const enabled = enabledOverride === null
            ? !!window.PassAuraNative?.isAndroid && !!window.PassAuraNative.isAutofillServiceEnabled()
            : !!enabledOverride;
        state.classList.toggle('enabled', enabled);
        title.textContent = enabled ? 'PassAura مفعّل للملء والحفظ ✓' : 'PassAura غير مفعّل بعد';
        desc.textContent = enabled
            ? 'يمكن لـ PassAura الآن اقتراح الحسابات وحفظ بيانات تسجيل الدخول من التطبيقات والمواقع المدعومة.'
            : 'اضغط «تفعيل PassAura» ثم اختر PassAura كمزود Autofill من شاشة Android.';
        if (enable) enable.innerHTML = enabled
            ? '<span>✓</span><span>PassAura مفعّل — فتح الإعدادات</span><span>›</span>'
            : '<span>⚡</span><span>تفعيل PassAura للملء والحفظ</span><span>›</span>';
    }

    async renderAuditLog() {
        const container = document.getElementById('auditLog');
        try {
            // Never read the real audit trail while in the decoy vault — it would
            // hand over a log of the real account's actual activity to whoever
            // forced the decoy password out of you, which defeats the vault's
            // purpose entirely.
            if (this.isDecoyMode) { setSafeHTML(container, `<p class="empty-state">${this.escapeHTML(t('noAuditLogs'))}</p>`); return; }
            const entries = await AuditManager.getAll();
            console.log('[renderAuditLog] entries:', entries.length);
            if (entries.length === 0) { setSafeHTML(container, `<p class="empty-state">${this.escapeHTML(t('noAuditLogs'))}</p>`); return; }
            setSafeHTML(container, entries.reverse().map(entry => {
                const payload = JSON.parse(entry.payload);
                return `<div class="audit-entry"><div class="audit-time">${this.escapeHTML(new Date(payload.timestamp).toLocaleString(PassAuraI18n.locale()))}</div><div class="audit-action">${this.escapeHTML(payload.action)}</div>${payload.details?.id ? `<div class="audit-details">ID: ${this.escapeHTML(payload.details.id)}</div>` : ''}</div>`;
            }).join(''));
        } catch (err) {
            console.error('[renderAuditLog FAILED]', err.message, '\n', err.stack);
            if (container) container.innerText = `⚠️ ${t('uiLoadFailed')}: ${err.message}`;
            this.showFatalError(`renderAuditLog: ${err.message}`);
        }
    }


    parseCustomFields(text) {
        const out = {};
        String(text || '').split(/\r?\n/).forEach(line => {
            const i = line.indexOf('=');
            if (i > 0) { const k=line.slice(0,i).trim(); const v=line.slice(i+1).trim(); if(k) out[k]=v; }
        });
        return out;
    }

    passwordHealth(account) {
        const pass=String(account?.pass||'');
        const age=Date.now()-(Number(account?.passwordChangedAt||account?.updatedAt||account?.createdAt||Date.now()));
        return { weak: !!pass && (pass.length < 12 || !/[A-Z]/.test(pass) || !/[a-z]/.test(pass) || !/[0-9]/.test(pass)), old: age > 180*24*60*60*1000 };
    }

    async showPasswordHistory() {
        if (!this.currentEditId || !await this.requireSensitiveAuth()) return;
        try {
            const record = await DBManager.getRecord('vault', this.currentEditId);
            if (!record) return this.showToast('⚠️', 'الحساب غير موجود.');
            const plain = await CryptoManager.sendToWorker('decryptWithSession', { encrypted: record });
            const history = Array.isArray(plain.passwordHistory) ? plain.passwordHistory.slice(0, 5) : [];
            if (!history.length) return this.showToast('ℹ️', 'لا يوجد سجل كلمات مرور سابق لهذا الحساب.');
            const text = history.map((item, index) => `${index + 1}) ${new Date(Number(item.changedAt || 0)).toLocaleString()}\n${String(item.password || '')}`).join('\n\n');
            alert('سجل كلمات المرور السابقة — لا تشارك هذه الشاشة مع أحد:\n\n' + text);
            await AuditManager.log('PASSWORD_HISTORY_VIEWED', { id: this.currentEditId, count: history.length }, this.sessionKeys?.macKey);
        } catch (err) {
            console.error('[showPasswordHistory]', err);
            this.showToast('❌', 'تعذر قراءة سجل كلمات المرور.');
        }
    }

    async exportSecurityReport() {
        if (this.decoyBlocks('export')) return;
        if (!this.sessionKeys) return this.showToast('🔒', 'افتح الخزنة أولًا لتصدير التقرير.');
        const accounts = this.decryptedAccounts || [];
        const total = accounts.length;
        const weak = accounts.filter(a => this.passwordHealth(a).weak).length;
        const old = accounts.filter(a => this.passwordHealth(a).old).length;
        const noTotp = accounts.filter(a => !a.totp).length;
        const noDomain = accounts.filter(a => !a.url && !a.importUrl).length;
        const passwords = accounts.map(a => String(a.pass || '')).filter(Boolean);
        const counts = new Map();
        passwords.forEach(pass => counts.set(pass, (counts.get(pass) || 0) + 1));
        const reused = [...counts.values()].filter(count => count > 1).reduce((sum, count) => sum + count - 1, 0);
        const financial = accounts.filter(a => a.category === 'البنوك والمحافظ').length;
        let score = total ? 100 : 0;
        if (total) {
            score -= Math.round((weak / total) * 35);
            score -= Math.round((old / total) * 15);
            score -= Math.min(30, Math.round((reused / total) * 30));
            score -= Math.round((noTotp / total) * 15);
            score -= Math.round((noDomain / total) * 5);
            score = Math.max(0, Math.min(100, score));
        }
        const lines = [
            'PassAura — تقرير أمان الخزنة',
            `تاريخ الإنشاء: ${new Date().toLocaleString()}`,
            '',
            `درجة الأمان التقديرية: ${score}/100`,
            `إجمالي الحسابات: ${total}`,
            `كلمات مرور ضعيفة: ${weak}`,
            `كلمات مرور مكررة: ${reused}`,
            `كلمات مرور أقدم من 180 يومًا: ${old}`,
            `حسابات بدون 2FA: ${noTotp}`,
            `حسابات بدون نطاق محفوظ: ${noDomain}`,
            `حسابات مالية مصنفة: ${financial}`,
            '',
            'توصيات:',
            ...(weak ? ['- غيّر كلمات المرور الضعيفة إلى كلمات طويلة وفريدة.'] : []),
            ...(reused ? ['- لا تستخدم كلمة المرور نفسها في أكثر من خدمة.'] : []),
            ...(old ? ['- راجع كلمات المرور القديمة وغيّر ما يلزم، خصوصًا للحسابات الحساسة.'] : []),
            ...(noTotp ? ['- فعّل المصادقة الثنائية للحسابات التي تدعمها.'] : []),
            ...(noDomain ? ['- أضف الموقع الصحيح للحسابات التي تحتاج إلى Autofill.'] : []),
            '',
            'الخصوصية: هذا التقرير لا يحتوي على أسماء الحسابات أو أسماء المستخدمين أو كلمات المرور أو مفاتيح 2FA أو روابط الحسابات.',
            'ملاحظة: درجة الأمان تقديرية ومحسوبة محليًا من بيانات الخزنة، وليست شهادة تدقيق أمني.'
        ];
        const date = new Date().toISOString().slice(0, 10);
        const saved = await this.downloadTextFile(`PassAura_Security_Report_${date}.txt`, 'text/plain;charset=utf-8', lines.join('\n'));
        if (saved) {
            await AuditManager.log('SECURITY_REPORT_EXPORTED', { total, weak, reused, old, noTotp, noDomain, score }, this.sessionKeys?.macKey);
            this.showToast('📄', 'تم تصدير تقرير الأمان دون تضمين أي أسرار.');
        } else this.showToast('⚠️', 'لم يتم حفظ تقرير الأمان.');
    }

    async requireSensitiveAuth() {
        if (!this.sessionKeys) return false;
        try {
            if (window.PassAuraNative?.isAndroid && window.PassAuraNative.canUseDeviceUnlock?.()) {
                return await requestPassAuraDeviceUnlock();
            }
            const p=prompt('أعد إدخال كلمة مرور الخزنة لإظهار السر:');
            if (!p) return false;
            const auth=await DBManager.getRecord('settings','auth_record');
            const keys=await CryptoManager.verifyPassword(p,auth);
            if (!keys) { this.showToast('❌','كلمة المرور غير صحيحة'); return false; }
            SecureMemory.wipe(new Uint8Array(keys.encryptionKey)); SecureMemory.wipe(new Uint8Array(keys.macKey));
            return true;
        } catch(e) { console.error('[sensitive auth]',e); return false; }
    }

    async bindV121Features() {
        document.getElementById('travelModeToggleBtn')?.addEventListener('click', () => this.toggleTravelMode());
        await this.refreshTravelModeUI().catch(() => {});
        const historyBtn = document.getElementById('passwordHistoryBtn');
        if (historyBtn) historyBtn.addEventListener('click', () => this.showPasswordHistory());

        const trashHost = document.getElementById('trashBinList');
        if (trashHost) trashHost.addEventListener('click', event => {
            const restore = event.target.closest('[data-trash-restore]');
            const remove = event.target.closest('[data-trash-delete]');
            if (restore) this.restoreTrashItem(restore.dataset.trashRestore);
            else if (remove) this.permanentlyDeleteTrashItem(remove.dataset.trashDelete);
        });
        document.getElementById('refreshTrashBinBtn')?.addEventListener('click', () => this.renderTrashBin());
        document.getElementById('emptyTrashBinBtn')?.addEventListener('click', () => this.emptyTrashBin());
        document.getElementById('exportSecurityReportBtn')?.addEventListener('click', () => this.exportSecurityReport());
        const clipboardSelect = document.getElementById('clipboardClearSelect');
        if (clipboardSelect) {
            const savedClipboard = await DBManager.getRecord('settings', 'clipboard_clear_seconds').catch(() => null);
            const seconds = Number(savedClipboard?.value ?? 30);
            clipboardSelect.value = ['15', '30', '60'].includes(String(seconds)) ? String(seconds) : '30';
            SecureClipboard.setClearAfter(Number(clipboardSelect.value) * 1000);
            clipboardSelect.addEventListener('change', async () => {
                const value = Number(clipboardSelect.value);
                if (![15, 30, 60].includes(value)) { clipboardSelect.value = '30'; return; }
                await DBManager.saveRecord('settings', { key: 'clipboard_clear_seconds', value });
                SecureClipboard.setClearAfter(value * 1000);
                this.showToast('📋', `سيتم مسح الحافظة بعد ${value} ثانية من النسخ.`);
            });
        }

        const auto = document.getElementById('autoLockSelect');
        if (auto) {
            const saved=await DBManager.getRecord('settings','auto_lock_minutes').catch(()=>null);
            this.autoLockMinutes=Number(saved?.value ?? 5); auto.value=String(this.autoLockMinutes);
            auto.addEventListener('change',async()=>{this.autoLockMinutes=Number(auto.value);await DBManager.saveRecord('settings',{key:'auto_lock_minutes',value:this.autoLockMinutes});this.resetLockTimer();this.showToast('🔒','تم تحديث القفل التلقائي');});
        }
        const passphraseBtn=document.getElementById('generatePassphraseBtn');
        if(passphraseBtn) passphraseBtn.addEventListener('click',()=>this.generatePassphrase());
        const passphraseModalBtn=document.getElementById('generatePassphraseModalBtn');
        if(passphraseModalBtn) passphraseModalBtn.addEventListener('click',()=>this.generatePassphrase());
        const emergency=document.getElementById('emergencyLockBtn'); if(emergency) emergency.addEventListener('click',()=>this.lockApp());
        const health=document.getElementById('openHealthBtn'); if(health) health.addEventListener('click',()=>{this.tabs.forEach(t=>t.classList.remove('active'));this.tabContents.forEach(c=>c.classList.remove('active'));document.querySelector('[data-tab="security"]')?.classList.add('active');document.getElementById('securityTab')?.classList.add('active');this.setSettingsFullscreen(false);this.renderSecurityCenter();});
        this.accountsContainer.addEventListener('click',async e=>{
            const eye=e.target.closest('.mini-eye'); if(!eye) return;
            const item=eye.closest('.account-item'); const acc=this.displayedAccounts.find(a=>a.id===item?.dataset.id); if(!acc) return;
            if(!await this.requireSensitiveAuth()) return;
            eye.textContent='◉'; eye.dataset.revealed='1';
            const holder=item.querySelector('.detail-pass'); if(holder) holder.textContent=acc.pass;
            setTimeout(()=>{if(holder){holder.textContent='••••••••';eye.textContent='◉';eye.dataset.revealed='0';}},10000);
            await AuditManager.log('SECRET_REVEALED',{id:acc.id},this.sessionKeys?.macKey);
        });
        this.accountsContainer.addEventListener('click',e=>{
            const link=e.target.closest('.account-url'); if(link) { e.preventDefault(); this.showToast('🌐','فتح المواقع من خارج الخزنة غير متاح في الوضع المحلي.'); }
        });
    }

    resetLockTimer() {
        clearTimeout(this.lockTimer);
        if (!this.sessionKeys) return;
        const minutes=Number(this.autoLockMinutes ?? 5);
        if (minutes <= 0) return;
        this.lastActivityAt=Date.now();
        this.lockTimer=setTimeout(()=>this.lockApp(),minutes*60*1000);
    }

    generatePassphrase() {
        const n = Number(document.getElementById('passphraseWords')?.value || 6);
        const gen = window.PassAuraPassphrase;
        if (!gen) return this.showToast('⚠️', 'مولّد Passphrase غير محمّل. أعد تشغيل التطبيق.');
        const mode = document.getElementById('passphraseSeparator')?.value || 'hyphen';
        const phrase = gen.generate({ words: n, separatorMode: mode, capitalize: true, number: true });
        const accountOpen = this.accountModal && this.accountModal.classList.contains('active');
        if (accountOpen) {
            // the button lives inside the add/edit account form: put the phrase in its password field
            this.accountPassword.value = phrase;
            this.checkPasswordStrength(phrase);
        } else {
            const out = document.getElementById('generatedPassText');
            if (out) out.textContent = phrase;
            this.checkPasswordStrength(phrase);
        }
        this.showToast('🧠', `تم توليد Passphrase من ${n} كلمات (قوة تقريبية ${gen.bits(n, mode)} بت)`);
    }

    showToast(icon, message) {
        if (/SESSION_CLOSED/.test(String(message))) return;
        const toast = document.getElementById('toast');
        document.getElementById('toastIcon').textContent = icon;
        document.getElementById('toastMessage').textContent = message;
        toast.classList.add('show');
        setTimeout(() => toast.classList.remove('show'), 3000);
    }

    escapeHTML(str) {
        // Plain HTML-entity escaping for embedding untrusted text as a fragment
        // inside a larger markup string (which is itself sanitized+trusted via
        // setSafeHTML before it ever reaches innerHTML). Using textContent to
        // escape (instead of returning TrustedHTML here) keeps this safe to
        // interpolate directly inside template literals.
        if (!str) return '';
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }
}

const app = new PassAuraApp();
window.passAuraApp = app;
window.__passAuraShowFatal = (msg) => app.showFatalError(msg);
window.addEventListener('passaura:internet-required', (e) => { try { app.showToast('🌐', e.detail?.message || t('internetRequired')); } catch (_) {} });

// Re-render everything that was painted with JS-generated text (not covered
// by the static data-i18n pass in i18n.js) whenever the language toggles.
document.addEventListener('passaura:langchange', () => {
    try {
        app.updateAuthScreenTexts?.();
        app.refreshTravelModeUI?.().catch(() => {});
        if (app.searchInput) app.performSearch(app.searchInput.value);
        const securityTab = document.getElementById('securityTab');
        if (securityTab && securityTab.classList.contains('active')) app.renderSecurityCenter();
        const auditTab = document.getElementById('auditTab');
        if (auditTab && auditTab.classList.contains('active')) app.renderAuditLog();
        if (app.accountModal && app.accountModal.classList.contains('active')) {
            app.modalTitle.textContent = app.currentEditId ? t('editAccountTitle') : t('addAccountTitle');
        }
    } catch (err) {
        console.error('[langchange re-render FAILED]', err.message, '\n', err.stack);
    }
});