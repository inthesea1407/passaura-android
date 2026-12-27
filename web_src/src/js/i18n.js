// ==========================================================================
// i18n + Theme manager for PassAura.
// - Two languages: ar (default, RTL) and en (LTR), switchable at runtime.
// - Two themes: dark ("royal black") and light, switchable at runtime.
// - Both preferences persist in localStorage and are re-applied instantly
//   on load via the blocking inline script in index.html (avoids FOUC).
// ==========================================================================

const I18N = {
    ar: {
        lockNowAria: 'قفل فوري',
        authTitleDefault: 'مرحباً بك',
        authSubtitleFirstTime: 'أنشئ كلمة مرور رئيسية لتبدأ باستخدام خزنتك المحلية.',
        authSubtitle: 'خزنة كلمات مرور محلية بتقنية Zero-Knowledge.',
        masterPasswordLabel: 'كلمة المرور الرئيسية',
        confirmPasswordLabel: 'تأكيد كلمة المرور الرئيسية',
        biometricLoginBtn: '👆 فتح بالبصمة / Face ID',
        authBtnLogin: 'دخول آمن',
        authBtnCreate: 'إنشاء وتشفير البيانات',
        authTitleLogin: 'تسجيل الدخول',
        authTitleFirstTime: 'إعداد PassAura لأول مرة',
        processingText: 'جاري المعالجة...',
        navDashboard: '🏠 الرئيسية',
        navSecurity: '🛡️ الأمان',
        navAudit: '📊 السجل',
        navSettings: '⚙️ الإعدادات',
        searchPlaceholder: '🔍 بحث...',
        sortNewest: 'الأحدث',
        sortOldest: 'الأقدم',
        sortName: 'الاسم',
        addAccountBtn: '➕ إضافة حساب جديد',
        addAccountTitle: 'إضافة حساب جديد',
        editAccountTitle: 'تعديل الحساب',
        emptyAccounts: 'لا توجد حسابات محفوظة بعد.',
        noMatchingResults: 'لا توجد نتائج مطابقة.',
        securityCenterTitle: '🛡️ مركز الأمان',
        auditLogTitle: '📊 سجل التدقيق',
        settingsTitle: '⚙️ الإعدادات',
        enableBiometricBtn: '👆 تفعيل الدخول بالبصمة / Face ID',
        changeMasterPassBtn: '🔑 تغيير كلمة المرور الرئيسية',
        setupPanicModeBtn: '🚨 إعداد وضع الطوارئ (Decoy Vault)',
        autoDecoyLabel: '🎭 فتح الخزنة الوهمية تلقائياً بعد 3 محاولات كلمة مرور خاطئة',
        exportBtn: '📤 تصدير نسخة احتياطية',
        importBtn: '📥 استيراد نسخة احتياطية',
        clearAllBtn: '🗑️ حذف جميع البيانات',
        appInfoVersion: 'الإصدار: v1.2.9',
        appInfoEncryption: 'التشفير: Argon2id + HKDF + AES-256-GCM',
        appInfoStorage: 'التخزين: IndexedDB (Local-First)',
        platformLabel: 'اسم المنصة',
        emailLabel: 'الإيميل / اسم المستخدم',
        passwordLabel: 'كلمة المرور',
        generatePasswordAria: 'توليد كلمة مرور',
        weakPasswordText: 'كلمة المرور ضعيفة.',
        replaceStrongBtn: 'استبدال بكلمة قوية',
        checkBreachBtn: '🔍 فحص إذا كانت مسربة (HIBP)',
        checkBreachBtnChecking: '⏳ جاري الفحص...',
        totpLabel: 'TOTP (اختياري)',
        totpPlaceholder: 'أدخل مفتاح TOTP',
        favoriteLabel: 'إضافة إلى المفضلة ⭐',
        saveSecureBtn: '💾 حفظ آمن',
        generatorTitle: 'مولد كلمات المرور',
        copyAria: 'نسخ',
        strengthDefaultText: 'قوة كلمة المرور',
        lengthLabel: 'الطول: ',
        upperLabel: 'حروف كبيرة',
        lowerLabel: 'حروف صغيرة',
        numbersLabel: 'أرقام',
        symbolsLabel: 'رموز',
        regenerateBtn: '🔄 توليد جديد',
        useThisBtn: '✅ استخدام',
        toastDefaultSuccess: 'تم بنجاح',
        // Toasts / prompts / confirms
        enterPasswordPrompt: 'الرجاء إدخال كلمة المرور',
        passwordsMismatch: 'كلمات المرور غير متطابقة',
        passwordTooShort: 'كلمة المرور لازم ١٤ حرف على الأقل',
        wrongPassword: 'كلمة المرور غير صحيحة',
        unexpectedErrorConsole: 'حدث خطأ غير متوقع. راجع console للتفاصيل.',
        decoyPermissionPrompt: 'يجب منح هذه الأذونات للمتابعة',
        biometricNotEnabled: 'الدخول بالبصمة غير مفعل على هذا الجهاز',
        biometricAuthFailed: 'فشلت المصادقة بالبصمة',
        vaultMustBeOpen: 'يجب فتح الخزنة أولاً',
        reenterPasswordForBiometric: 'لتفعيل الدخول بالبصمة، أعد إدخال كلمة المرور الرئيسية:',
        biometricEnabledSuccess: 'تم تفعيل الدخول بالبصمة بنجاح',
        biometricEnableFailed: 'فشل تفعيل الدخول بالبصمة',
        vaultUnlockedSuccess: 'تم فك التشفير بنجاح',
        lockedSessionWiped: 'تم القفل ومسح مفاتيح الجلسة',
        savedSecurely: 'تم الحفظ بأمان',
        confirmDeleteAccount: 'هل أنت متأكد من حذف هذا الحساب؟',
        deletedSuccess: 'تم الحذف',
        copiedToast: 'تم النسخ',
        copiedTotpToast: 'تم نسخ رمز TOTP',
        autoDecoyEnabledToast: 'تم تفعيل الدخول التلقائي للخزنة الوهمية عند كلمة مرور خاطئة',
        optionDisabledToast: 'تم إيقاف الخيار',
        enterPasswordFirst: 'أدخل كلمة مرور أولاً',
        breachedToast: (count) => `احذر! هذه الكلمة مسربة ${count} مرة.`,
        breachedWarningText: (count) => `🚨 كلمة مرور مخترقة! تم تسريبها ${count} مرة.`,
        changeNowBtn: 'تغيير فوراً',
        passwordSafeNoBreach: 'كلمة المرور آمنة ولم تظهر في أي تسريب.',
        breachCheckConnFailed: 'فشل الاتصال بخدمة الفحص.',
        totalAccountsLabel: 'إجمالي الحسابات',
        accountsNeedAttentionLabel: 'حسابات تحتاج انتباه',
        strengthVeryWeak: 'قوة كلمة المرور: ضعيفة جداً',
        strengthMedium: 'قوة كلمة المرور: متوسطة',
        strengthStrong: 'قوة كلمة المرور: قوية 🛡️',
        exportSuccess: 'تم تصدير النسخة الاحتياطية بنجاح',
        exportFailed: 'فشل تصدير النسخة الاحتياطية',
        confirmImportOverwrite: 'هيتم دمج حسابات الملف مع حساباتك. الحسابات المكررة مش هتتضاعف.',
        importConfirmOk: 'اضغط «موافق» للاستيراد، أو «إلغاء» للرجوع.',
        importWrongMaster: 'النسخة دي من خزنة تانية، فحساباتها مش بتتفك بكلمة المرور الرئيسية بتاعتك. مفيش حاجة اتستوردت.',
        importUnlockFirst: 'افتح الخزنة الأول عشان نقدر ندمج الحسابات.',
        importUnlockPrompt: 'الخزنة مقفولة — اكتب كلمة المرور الرئيسية عشان نستورد.',
        importVaultLocked: 'الخزنة مقفولة. اكتب كلمة المرور الرئيسية عشان نستورد.',
        restoreNoBackups: 'مفيش نسخ احتياطية على الجهاز.',
        restorePickPrompt: 'اكتب الرقم لاختيار النسخة:',
        restoreTypeConfirm: 'الاستعادة هتمسح حساباتك الحالية. اكتب كلمة «استعادة» للتأكيد:',
        restoreConfirmWord: 'استعادة',
        deleteConfirmWord: 'حذف',
        restoreCancelled: 'اتلغت — مفيش حاجة اتغيّرت.',
        restoreDone: 'تمت الاستعادة. التطبيق هيفتح من جديد — افتح بكلمة المرور الرئيسية الأصلية.',
        restoreNoSafetyCopies: 'مفيش نسخ أمان محفوظة.',
        restoreSafetyConfirm: 'ترجّع الخزنة لحالتها قبل الاستعادة؟ اكتب «استعادة» للتأكيد:',
        restoreErrBadFile: 'الملف مش موجود أو مش مقروء — مفيش حاجة اتغيّرت.',
        restoreErrWrongPassword: 'كلمة المرور غلط — مفيش حاجة اتغيّرت.',
        restoreErrNotAVault: 'الملف مش نسخة خزنة صالحة — مفيش حاجة اتغيّرت.',
        restoreErrSafetyFailed: 'مش قادرين نعمل نسخة أمان — مفيش حاجة اتغيّرت.',
        restoreErrWriteFailed: 'الكتابة فشلت — الخزنة زي ما هي.',
        restoreErrVerifyFailed: 'الاستعادة فشلت: عدد الحسابات بعد الكتابة مش مطابق للملف. رجّعنا نسخة الأمان — خزنتك زي ما كانت.',
        restoreErrUnsupported: 'الاستعادة متاحة على تطبيق أندرويد بس.',
        importErrWrongPassword: 'كلمة مرور النسخة غير صحيحة — الملف سليم. مفيش حاجة اتغيّرت.',
        exportPassMismatch: 'كلمتا المرور غير متطابقتين — مفيش ملف اتصدّر.',
        safetyCopiesLabel: 'نسخ الأمان',
        importErrStorageWrite: 'الخزنة مش بتتحفظ على الجهاز. اتأكد من المساحة وحاول تاني.',
        importErrStorageRead: 'مش قادرين نقرأ الخزنة من الجهاز.',
        importErrReloaded: 'الخزنة اتقفلت وفتحت من جديد. جرّب الاستيراد تاني.',
        importErrInvalidVault: 'ملف النسخة مش مقروء أو تالف.',
        importSkippedSuffix: 'حساب لم يتم استيراده لأن النسخة من خزنة تانية ومفتاحها مختلف.',
        enterExportPassword: 'اختر كلمة مرور لهذه النسخة الاحتياطية:',
        enterBackupPassword: 'اكتب كلمة مرور النسخة الاحتياطية:',
        importSuccessReload: 'تم الاستيراد بنجاح! سيتم إعادة تحميل التطبيق.',
        invalidBackupFile: 'ملف النسخة الاحتياطية غير صالح أو تالف',
        confirmClearAllWarning: '⚠️ تحذير خطير! هل أنت متأكد من حذف جميع بياناتك؟ لا يمكن التراجع عن هذا الإجراء!',
        typeDeleteConfirm: 'اكتب "DELETE" لتأكيد الحذف:',
        allDataDestroyed: 'تم تدمير جميع البيانات بنجاح.',
        clearAllFailed: 'تعذر مسح كل البيانات: لسه فيه ملفات على الجهاز. اقفل التطبيق وجرب تاني، ولو فضلت المشكلة امسح بيانات التطبيق من إعدادات أندرويد.',
        enterPanicPassword: 'أدخل كلمة مرور الطوارئ (لفتح الخزنة الوهمية):',
        panicModeEnabled: 'تم تفعيل وضع الطوارئ بأمان',
        enterNewMasterPass: 'أدخل كلمة المرور الرئيسية الجديدة:',
        tooShortToast: 'كلمة المرور قصيرة — لازم ١٤ حرف على الأقل',
        importFailed: 'فشل الاستيراد',
        exportPassTooShort: 'كلمة مرور النسخة قصيرة — لازم ٦ أحرف على الأقل',
        confirmNewPassPrompt: 'تأكيد كلمة المرور:',
        notMatchingToast: 'غير متطابقة',
        passChangedReenableBiometric: 'تم تغيير كلمة المرور. أعد تفعيل الدخول بالبصمة من الإعدادات.',
        passChangedReencrypted: 'تم تغيير كلمة المرور وإعادة تشفير البيانات بنجاح',
        weakAccountsAlert: (n) => `⚠️ يوجد ${n} حساب بكلمة مرور ضعيفة (أقل من 12 حرف).`,
        duplicatePasswordsAlert: (n) => `🔄 يوجد ${n} كلمة مرور مكررة.`,
        noTotpAlert: (n) => `🛡️ يوجد ${n} حساب بدون TOTP.`,
        noSecurityIssues: '✅ لا توجد مشاكل أمنية مكتشفة.',
        noAuditLogs: 'لا توجد سجلات.',
        dbAccessError: 'تعذر الوصول إلى قاعدة البيانات المحلية (IndexedDB). هذه الميزة غير متوفرة حاليًا على هذا الجهاز.',
        storageFailTitle: 'تعذر فتح خزنة PassAura',
        storageFailBody: 'لم يتمكن التطبيق من الوصول إلى التخزين المحلي على هذا الجهاز، ولم يتم حذف بياناتك ولم تُستبدل. حدّث "عرض نظام أندرويد" (Android System WebView) من متجر Play، أو أغلق التطبيق وافتحه مرة أخرى، ثم أعد المحاولة.',
        storageFailRetry: 'إعادة المحاولة',
        storageFailDiag: 'تفاصيل التشخيص: ',
        copyTotpAria: 'نسخ رمز TOTP',
        editAccountAria: 'تعديل الحساب',
        editTitle: 'تعديل',
        favAria: 'إضافة للمفضلة',
        favTitle: 'مفضلة',
        deleteAccountAria: 'حذف الحساب',
        deleteTitle: 'حذف',
        copyPasswordAria: 'نسخ كلمة المرور',
        securityScoreEyebrow: 'SECURITY HEALTH',
        securityScoreTitle: 'درجة أمان الخزنة',
        securityScoreStrong: 'حالة أمان جيدة — استمر في المراجعة الدورية.',
        securityScoreMedium: 'حالة أمان متوسطة — توجد عناصر تستحق المراجعة.',
        securityScoreNeedsWork: 'توجد عناصر أمنية تحتاج إلى تحسين.',
        securityMetricAccounts: 'إجمالي الحسابات',
        securityMetricWeak: 'كلمات مرور ضعيفة',
        securityMetricDuplicates: 'كلمات مرور مكررة',
        securityMetricNoTotp: 'بدون TOTP',
        identityCenterTitle: 'مركز الهوية والنقل الآمن',
        identityCenterSubtitle: 'Credential Manager وPasskeys والنقل الآمن والاسترداد في مكان واحد.',
        identityTransferTitle: 'النقل الآمن', identityTransferDesc: 'معاينة وموافقة قبل نقل البيانات؛ وCXP عندما يدعمه Android والتطبيق الآخر.',
        identityPasskeyTitle: 'Passkeys قابلة للنقل', identityPasskeyDesc: 'إدارة Passkeys للمواقع تحتاج اتصالًا وخادم WebAuthn متوافقًا.',
        identityCredentialTitle: 'Android Credential Manager', identityCredentialDesc: 'تكامل Android للتعبئة التلقائية ومزود الاعتماد.',
        identityWebauthnTitle: 'WebAuthn Level 3', identityWebauthnDesc: 'المعيار مستقر؛ استخدام Passkeys للمواقع يحتاج اتصالًا وخادمًا موثوقًا.',
        identityDomainTitle: 'حارس النطاق', identityDomainDesc: 'التعبئة التلقائية الأصلية تطابق النطاق قبل تقديم الاعتماد.',
        identityAutofillTitle: 'ملء تلقائي منخفض الاحتكاك', identityAutofillDesc: 'اختبره على النماذج الديناميكية وWebView وصفحات الدفع.',
        identityVaultTitle: 'خزنة أسرار متعددة الأنواع', identityVaultDesc: 'كلمات مرور + TOTP الآن، وبنية قابلة لإضافة Passkeys والملاحظات والهويات.',
        identityDeviceTitle: 'فتح سريع بالجهاز', identityDeviceDesc: 'البصمة/قفل الجهاز متاحة محليًا عند دعم الجهاز.',
        identityRecoveryTitle: 'الاسترداد القابل للاختبار', identityRecoveryDesc: 'النسخ الاحتياطية المشفرة ومسار الاستعادة يجب اختباره قبل الاعتماد على الخزنة.',
        identityCompatibilityTitle: 'فحص التوافق', identityCompatibilityDesc: 'فحص Android والتكاملات المحلية ومسار البديل عند غياب الدعم.',
        identityAction: 'فحص', identityLocalBadge: 'محلي', identityOfflineBadge: 'يعمل دون إنترنت',
        identityStatusReady: 'جاهزية الهوية: الميزات المحلية تعمل دون إنترنت، والميزات الشبكية تطلب الاتصال قبل التنفيذ.',
        identityTransferNative: 'تم فتح إعدادات Android. النقل المباشر عبر CXP يتطلب أن يدعم النظام والتطبيق الآخر المعيار.',
        identityTransferAndroidOnly: 'النقل المباشر بين مديري كلمات المرور يحتاج Android Credential Manager/تطبيقًا متوافقًا.',
        identityOnlineReady: 'الاتصال متاح. يمكن بدء تدفق Passkey عبر خادم WebAuthn متوافق؛ لا توجد خدمة سحابية مضمنة تلقائيًا داخل PassAura.',
        identityCredentialOpened: 'تم فتح إعدادات Android لمزود الاعتماد/التعبئة التلقائية.',
        identityDeviceReady: 'المصادقة المحلية للجهاز متاحة.',
        identityRecoveryNoVault: 'أنشئ الخزنة أولًا قبل اختبار الاسترداد.',
        identityRecoveryReady: (count) => `جاهزية الاسترداد جيدة: توجد ${count} نسخة احتياطية مشفرة محلية. اختبر الاستعادة فعليًا قبل الاعتماد عليها.`,
        identityRecoveryMissing: 'لا توجد نسخة PAX مشفرة محفوظة بعد. أنشئ نسخة احتياطية واختبر استعادتها.',
        identityRecoveryWeb: 'على Web/PWA: استخدم النسخة الاحتياطية المشفرة عند توفر مسارها؛ لا تعتمد على CSV غير مشفر.',
        identityRecoveryFailed: 'تعذر فحص جاهزية الاسترداد.',
        identitySecureContextYes: 'سياق آمن', identitySecureContextNo: 'سياق غير آمن',
        identityAutofillEnabled: 'التعبئة التلقائية مفعلة', identityAutofillDisabled: 'التعبئة التلقائية غير مفعلة',
        identityCompatibilityResult: 'نتيجة التوافق', identityCompatibilityChecked: 'تم فحص التوافق.',
        internetConnected: 'متصل بالإنترنت',
        internetOffline: 'غير متصل بالإنترنت',
        internetRequired: (feature) => `يجب الاتصال بالإنترنت لاستخدام هذه الميزة${feature ? ` (${feature})` : ''}.`,
        integrationsTitle: 'التكاملات',
        integrationsSubtitle: 'اجعل PassAura جزءًا من طريقة تسجيل دخولك اليومية.',
        autofillTitle: 'التعبئة التلقائية على Android',
        autofillChecking: 'جاري التحقق...',
        autofillEnabled: 'مفعّلة — PassAura جاهز للتعبئة التلقائية.',
        autofillDisabled: 'غير مفعّلة — فعّل PassAura من إعدادات Android.',
        autofillStatusUnavailable: 'تعذر التحقق من الحالة.',
        autofillOpenSettings: 'الإعدادات',
        autofillAndroidOnly: 'التعبئة التلقائية متاحة داخل تطبيق Android.',
        localFirstBadge: '🔒 محلي أولًا',
        zeroKnowledgeBadge: '🛡️ Zero-Knowledge',
        encryptedBackupBadge: '💾 نسخ مشفرة',
        uiLoadFailed: 'فشل تحميل الواجهة',

    },
    en: {
        lockNowAria: 'Lock now',
        authTitleDefault: 'Welcome',
        authSubtitleFirstTime: 'Create a master password to start using your local vault.',
        authSubtitle: 'A local, Zero-Knowledge password vault.',
        masterPasswordLabel: 'Master Password',
        confirmPasswordLabel: 'Confirm Master Password',
        biometricLoginBtn: '👆 Unlock with Fingerprint / Face ID',
        authBtnLogin: 'Secure Login',
        authBtnCreate: 'Create & Encrypt Data',
        authTitleLogin: 'Sign In',
        authTitleFirstTime: 'First-time PassAura Setup',
        processingText: 'Processing...',
        navDashboard: '🏠 Dashboard',
        navSecurity: '🛡️ Security',
        navAudit: '📊 Log',
        navSettings: '⚙️ Settings',
        searchPlaceholder: '🔍 Search...',
        sortNewest: 'Newest',
        sortOldest: 'Oldest',
        sortName: 'Name',
        addAccountBtn: '➕ Add New Account',
        addAccountTitle: 'Add New Account',
        editAccountTitle: 'Edit Account',
        emptyAccounts: 'No accounts saved yet.',
        noMatchingResults: 'No matching results.',
        securityCenterTitle: '🛡️ Security Center',
        auditLogTitle: '📊 Audit Log',
        settingsTitle: '⚙️ Settings',
        enableBiometricBtn: '👆 Enable Fingerprint / Face ID Login',
        changeMasterPassBtn: '🔑 Change Master Password',
        setupPanicModeBtn: '🚨 Set Up Panic Mode (Decoy Vault)',
        autoDecoyLabel: '🎭 Auto-open decoy vault after 3 failed password attempts',
        exportBtn: '📤 Export Backup',
        importBtn: '📥 Import Backup',
        clearAllBtn: '🗑️ Delete All Data',
        appInfoVersion: 'Version: v1.2.9',
        appInfoEncryption: 'Encryption: Argon2id + HKDF + AES-256-GCM',
        appInfoStorage: 'Storage: IndexedDB (Local-First)',
        platformLabel: 'Platform Name',
        emailLabel: 'Email / Username',
        passwordLabel: 'Password',
        generatePasswordAria: 'Generate password',
        weakPasswordText: 'This password is weak.',
        replaceStrongBtn: 'Replace with a strong one',
        checkBreachBtn: '🔍 Check if Breached (HIBP)',
        checkBreachBtnChecking: '⏳ Checking...',
        totpLabel: 'TOTP (optional)',
        totpPlaceholder: 'Enter TOTP secret',
        favoriteLabel: 'Add to favorites ⭐',
        saveSecureBtn: '💾 Save Securely',
        generatorTitle: 'Password Generator',
        copyAria: 'Copy',
        strengthDefaultText: 'Password strength',
        lengthLabel: 'Length: ',
        upperLabel: 'Uppercase',
        lowerLabel: 'Lowercase',
        numbersLabel: 'Numbers',
        symbolsLabel: 'Symbols',
        regenerateBtn: '🔄 Regenerate',
        useThisBtn: '✅ Use this',
        toastDefaultSuccess: 'Success',
        enterPasswordPrompt: 'Please enter your password',
        passwordsMismatch: 'Passwords do not match',
        passwordTooShort: 'The master password must be at least 14 characters',
        wrongPassword: 'Incorrect password',
        unexpectedErrorConsole: 'An unexpected error occurred. Check the console for details.',
        decoyPermissionPrompt: 'These permissions must be granted to continue',
        biometricNotEnabled: 'Fingerprint login is not enabled on this device',
        biometricAuthFailed: 'Biometric authentication failed',
        vaultMustBeOpen: 'The vault must be unlocked first',
        reenterPasswordForBiometric: 'To enable fingerprint login, re-enter your master password:',
        biometricEnabledSuccess: 'Fingerprint login enabled successfully',
        biometricEnableFailed: 'Failed to enable fingerprint login',
        vaultUnlockedSuccess: 'Vault decrypted successfully',
        lockedSessionWiped: 'Locked and session keys wiped',
        savedSecurely: 'Saved securely',
        confirmDeleteAccount: 'Are you sure you want to delete this account?',
        deletedSuccess: 'Deleted',
        copiedToast: 'Copied',
        copiedTotpToast: 'TOTP code copied',
        autoDecoyEnabledToast: 'Auto decoy-vault on wrong password enabled',
        optionDisabledToast: 'Option disabled',
        enterPasswordFirst: 'Enter a password first',
        breachedToast: (count) => `Warning! This password has been breached ${count} times.`,
        breachedWarningText: (count) => `🚨 Compromised password! Leaked ${count} times.`,
        changeNowBtn: 'Change now',
        passwordSafeNoBreach: 'This password is safe and was not found in any breach.',
        breachCheckConnFailed: 'Failed to connect to the check service.',
        totalAccountsLabel: 'Total accounts',
        accountsNeedAttentionLabel: 'Accounts needing attention',
        strengthVeryWeak: 'Password strength: Very weak',
        strengthMedium: 'Password strength: Medium',
        strengthStrong: 'Password strength: Strong 🛡️',
        exportSuccess: 'Backup exported successfully',
        exportFailed: 'Failed to export backup',
        confirmImportOverwrite: 'The accounts in this file will be merged with yours. Duplicates will not be added twice.',
        importConfirmOk: 'Press OK to import, or Cancel to go back.',
        importWrongMaster: 'This backup comes from a different vault, so its accounts cannot be decrypted with your master password. Nothing was imported.',
        importUnlockFirst: 'Unlock your vault first so we can merge the accounts.',
        importUnlockPrompt: 'Your vault is locked - enter the master password to import.',
        importVaultLocked: 'Your vault is locked. Enter the master password to import.',
        restoreNoBackups: 'No backups on this device.',
        restorePickPrompt: 'Type the number of the backup:',
        restoreTypeConfirm: 'Restoring will erase your current accounts. Type "restore" to confirm:',
        restoreConfirmWord: 'restore',
        deleteConfirmWord: 'delete',
        restoreCancelled: 'Cancelled - nothing changed.',
        restoreDone: 'Restored. The app will reload - unlock with the original master password.',
        restoreNoSafetyCopies: 'No safety copies saved.',
        restoreSafetyConfirm: 'Roll the vault back to before the restore? Type "restore" to confirm:',
        restoreErrBadFile: 'The file is missing or unreadable - nothing changed.',
        restoreErrWrongPassword: 'Wrong password - nothing changed.',
        restoreErrNotAVault: 'That file is not a valid vault backup - nothing changed.',
        restoreErrSafetyFailed: 'Could not write a safety copy - nothing changed.',
        restoreErrWriteFailed: 'The write failed - the vault is unchanged.',
        restoreErrVerifyFailed: 'Restore failed: the account count after writing does not match the file. The safety copy was put back - your vault is unchanged.',
        restoreErrUnsupported: 'Restore is available in the Android app only.',
        importErrWrongPassword: 'The backup password is wrong - the file is fine. Nothing changed.',
        exportPassMismatch: 'The two passwords do not match - nothing was exported.',
        safetyCopiesLabel: 'Safety copies',
        importErrStorageWrite: 'The vault could not be saved on this device. Check storage space and try again.',
        importErrStorageRead: 'The vault could not be read from this device.',
        importErrReloaded: 'The vault reloaded. Try the import again.',
        importErrInvalidVault: 'The backup file is unreadable or damaged.',
        importSkippedSuffix: 'accounts were skipped because the backup comes from a different vault with a different key.',
        enterExportPassword: 'Choose a password for this backup:',
        enterBackupPassword: 'Enter the backup password:',
        importSuccessReload: 'Imported successfully! The app will reload.',
        invalidBackupFile: 'The backup file is invalid or corrupted',
        confirmClearAllWarning: '⚠️ Serious warning! Are you sure you want to delete all your data? This cannot be undone!',
        typeDeleteConfirm: 'Type "DELETE" to confirm:',
        allDataDestroyed: 'All data destroyed successfully.',
        clearAllFailed: 'Could not erase all data: some files are still on the device. Close the app and try again; if it keeps failing, clear the app data from Android settings.',
        enterPanicPassword: 'Enter the panic password (to open the decoy vault):',
        panicModeEnabled: 'Panic mode enabled securely',
        enterNewMasterPass: 'Enter the new master password:',
        tooShortToast: 'Password is too short — at least 14 characters',
        importFailed: 'Import failed',
        exportPassTooShort: 'Backup password is too short — at least 6 characters',
        confirmNewPassPrompt: 'Confirm password:',
        notMatchingToast: "Doesn't match",
        passChangedReenableBiometric: 'Password changed. Re-enable fingerprint login from Settings.',
        passChangedReencrypted: 'Password changed and data re-encrypted successfully',
        weakAccountsAlert: (n) => `⚠️ ${n} account(s) have a weak password (under 12 characters).`,
        duplicatePasswordsAlert: (n) => `🔄 ${n} duplicate password(s) found.`,
        noTotpAlert: (n) => `🛡️ ${n} account(s) have no TOTP.`,
        noSecurityIssues: '✅ No security issues detected.',
        noAuditLogs: 'No log entries.',
        dbAccessError: 'Could not access the local database (IndexedDB). This feature is not available on this device right now.',
        storageFailTitle: 'PassAura could not open its vault',
        storageFailBody: 'The app could not reach the local storage on this device. Your data was not deleted and was not replaced. Update "Android System WebView" from the Play Store, or close the app and open it again, then retry.',
        storageFailRetry: 'Try again',
        storageFailDiag: 'Diagnostic detail: ',
        copyTotpAria: 'Copy TOTP code',
        editAccountAria: 'Edit account',
        editTitle: 'Edit',
        favAria: 'Add to favorites',
        favTitle: 'Favorite',
        deleteAccountAria: 'Delete account',
        deleteTitle: 'Delete',
        copyPasswordAria: 'Copy password',
        securityScoreEyebrow: 'SECURITY HEALTH',
        securityScoreTitle: 'Vault security score',
        securityScoreStrong: 'Good security posture — keep reviewing regularly.',
        securityScoreMedium: 'Medium security posture — some items need attention.',
        securityScoreNeedsWork: 'Some security items need improvement.',
        securityMetricAccounts: 'Total accounts',
        securityMetricWeak: 'Weak passwords',
        securityMetricDuplicates: 'Duplicate passwords',
        securityMetricNoTotp: 'Without TOTP',
        identityCenterTitle: 'Identity & Secure Transfer Center',
        identityCenterSubtitle: 'Credential Manager, Passkeys, secure transfer and recovery in one place.',
        identityTransferTitle: 'Secure transfer', identityTransferDesc: 'Review and approve transfers; CXP works when Android and the other provider support it.',
        identityPasskeyTitle: 'Portable Passkeys', identityPasskeyDesc: 'Website Passkeys need connectivity and a compatible WebAuthn server.',
        identityCredentialTitle: 'Android Credential Manager', identityCredentialDesc: 'Android integration for autofill and credential-provider settings.',
        identityWebauthnTitle: 'WebAuthn Level 3', identityWebauthnDesc: 'The standard is stable; website Passkeys need connectivity and a trusted RP server.',
        identityDomainTitle: 'Domain Guard', identityDomainDesc: 'Native autofill matches the domain before releasing a credential.',
        identityAutofillTitle: 'Low-friction autofill', identityAutofillDesc: 'Test dynamic forms, WebView and payment pages.',
        identityVaultTitle: 'Multi-type secrets vault', identityVaultDesc: 'Passwords + TOTP now, with a flexible model for Passkeys, notes and identities.',
        identityDeviceTitle: 'Fast device unlock', identityDeviceDesc: 'Biometric/device unlock is local when the device supports it.',
        identityRecoveryTitle: 'Testable recovery', identityRecoveryDesc: 'Encrypted backups and a recovery path should be tested before relying on the vault.',
        identityCompatibilityTitle: 'Compatibility check', identityCompatibilityDesc: 'Check Android readiness and provide a fallback when a feature is unavailable.',
        identityAction: 'Check', identityLocalBadge: 'Local', identityOfflineBadge: 'Works offline',
        identityStatusReady: 'Identity readiness: local features work offline; network features require connectivity before execution.',
        identityTransferNative: 'Android settings opened. Direct CXP transfer requires Android and the other provider to support the standard.',
        identityTransferAndroidOnly: 'Direct manager-to-manager transfer needs Android Credential Manager and a compatible provider.',
        identityOnlineReady: 'You are online. A Passkey flow can use a compatible WebAuthn server; PassAura does not include a cloud service automatically.',
        identityCredentialOpened: 'Android credential-provider/autofill settings opened.',
        identityDeviceReady: 'Local device authentication is available.',
        identityRecoveryNoVault: 'Create the vault before testing recovery.',
        identityRecoveryReady: (count) => `Recovery readiness: ${count} encrypted local backup(s) found. Test restoration before relying on them.`,
        identityRecoveryMissing: 'No encrypted PAX backup exists yet. Create one and test restoration.',
        identityRecoveryWeb: 'On Web/PWA, use an encrypted backup path when available; do not rely on plaintext CSV.',
        identityRecoveryFailed: 'Could not check recovery readiness.',
        identitySecureContextYes: 'Secure context', identitySecureContextNo: 'Insecure context',
        identityAutofillEnabled: 'Autofill enabled', identityAutofillDisabled: 'Autofill disabled',
        identityCompatibilityResult: 'Compatibility result', identityCompatibilityChecked: 'Compatibility check complete.',
        internetConnected: 'Connected to the internet',
        internetOffline: 'Offline',
        internetRequired: (feature) => `An internet connection is required to use this feature${feature ? ` (${feature})` : ''}.`,
        integrationsTitle: 'Integrations',
        integrationsSubtitle: 'Make PassAura part of your everyday sign-in flow.',
        autofillTitle: 'Android Autofill',
        autofillChecking: 'Checking...',
        autofillEnabled: 'Enabled — PassAura is ready for autofill.',
        autofillDisabled: 'Disabled — enable PassAura in Android settings.',
        autofillStatusUnavailable: 'Could not check the status.',
        autofillOpenSettings: 'Settings',
        autofillAndroidOnly: 'Autofill is available inside the Android app.',
        localFirstBadge: '🔒 Local-first',
        zeroKnowledgeBadge: '🛡️ Zero-Knowledge',
        encryptedBackupBadge: '💾 Encrypted backups',
        uiLoadFailed: 'UI failed to load',

    }
};

// The English interface is not finished: the dictionary covers JS messages, not the static text in
// index.html (about 8% of it is tagged with data-i18n). Until that coverage is real, the language
// switch stays off behind this flag, the interface stays Arabic/RTL, and a preference saved by an
// earlier build is dropped instead of leaving a flipped layout with no way back.
const LANG_UI_ENABLED = false;

const PassAuraI18n = {
    current: (function () {
        if (!LANG_UI_ENABLED) {
            try { localStorage.removeItem('passaura_lang'); } catch (e) { }
            return 'ar';
        }
        try { return localStorage.getItem('passaura_lang') || 'ar'; } catch (e) { return 'ar'; }
    })(),

    t(key, ...args) {
        const entry = (I18N[this.current] && I18N[this.current][key]) ?? I18N.ar[key] ?? key;
        return typeof entry === 'function' ? entry(...args) : entry;
    },

    // Locale string for Date/localeCompare calls elsewhere in the app.
    locale() {
        return this.current === 'ar' ? 'ar-EG' : 'en-US';
    },

    applyStatic() {
        document.documentElement.lang = this.current;
        document.documentElement.dir = this.current === 'ar' ? 'rtl' : 'ltr';
        // The switch is hidden, not removed: the handler and the flag stay for the day the
        // translation is complete. With the flag off there is nothing to switch to.
        document.querySelectorAll('.premium-lang-btn').forEach(el => {
            el.style.display = LANG_UI_ENABLED ? '' : 'none';
            el.setAttribute('aria-hidden', LANG_UI_ENABLED ? 'false' : 'true');
        });
        document.querySelectorAll('[data-i18n]').forEach(el => {
            el.textContent = this.t(el.getAttribute('data-i18n'));
        });
        document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
            el.setAttribute('placeholder', this.t(el.getAttribute('data-i18n-placeholder')));
        });
        document.querySelectorAll('[data-i18n-aria-label]').forEach(el => {
            el.setAttribute('aria-label', this.t(el.getAttribute('data-i18n-aria-label')));
        });
        const langBtn = document.getElementById('langToggleBtn');
        if (langBtn) langBtn.textContent = this.current === 'ar' ? 'EN' : 'AR';
    },

    setLanguage(lang) {
        if (!LANG_UI_ENABLED) { this.current = 'ar'; this.applyStatic(); return; }
        this.current = lang;
        try { localStorage.setItem('passaura_lang', lang); } catch (e) {}
        this.applyStatic();
        document.dispatchEvent(new CustomEvent('passaura:langchange'));
    },

    toggle() {
        if (!LANG_UI_ENABLED) return;
        this.setLanguage(this.current === 'ar' ? 'en' : 'ar');
    }
};

// The dark theme is the html.dark class and nothing else: every dark style lives under html.dark,
// so that is the single switch. (PassAuraTheme used to write a data-theme attribute that no CSS
// rule read, which made the theme button look alive while changing nothing on screen.)
const PassAuraTheme = {
    current: (function () {
        try {
            const saved = localStorage.getItem('passaura_premium_dark');
            if (saved === '1') return 'dark';
            if (saved === '0') return 'light';
            return 'light';                       // first run: the default look, never dark by surprise
        } catch (e) { return 'light'; }
    })(),

    applyStatic() {
        document.documentElement.classList.toggle('dark', this.current === 'dark');
        const themeBtn = document.getElementById('themeToggleBtn');
        if (themeBtn) themeBtn.textContent = this.current === 'dark' ? '🌙' : '☀️';
    },

    setTheme(theme) {
        this.current = theme === 'dark' ? 'dark' : 'light';
        try { localStorage.setItem('passaura_premium_dark', this.current === 'dark' ? '1' : '0'); } catch (e) {}
        this.applyStatic();
    },

    toggle() {
        this.setTheme(this.current === 'dark' ? 'light' : 'dark');
    }
};

document.addEventListener('DOMContentLoaded', () => {
    PassAuraI18n.applyStatic();
    PassAuraTheme.applyStatic();
    const langBtn = document.getElementById('langToggleBtn');
    if (langBtn) langBtn.addEventListener('click', () => PassAuraI18n.toggle());
    const themeBtn = document.getElementById('themeToggleBtn');
    if (themeBtn) themeBtn.addEventListener('click', () => PassAuraTheme.toggle());
});

function t(key, ...args) { return PassAuraI18n.t(key, ...args); }

// These are top-level consts in a classic script: reachable by name, but not as window properties.
// Several screens check window.PassAuraI18n / window.PassAuraTheme, so publish them.
if (typeof window !== 'undefined') { window.PassAuraI18n = PassAuraI18n; window.PassAuraTheme = PassAuraTheme; }
