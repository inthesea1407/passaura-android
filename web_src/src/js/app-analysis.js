/* PassAura permission scanner UI ("فحص الأذونات"): reads what each installed app is allowed to do. All analysis happens natively on the device (AppAnalyzer.java); nothing is uploaded. */
(() => {
  'use strict';
  const R = {
    perm_sms: 'يطلب قراءة/استقبال الرسائل SMS (تُستخدم لسرقة أكواد التحقق OTP)',
    perm_sms_send: 'يستطيع إرسال رسائل SMS',
    perm_calllog: 'يقرأ سجل المكالمات',
    perm_contacts: 'يقرأ جهات الاتصال',
    perm_mic: 'صلاحية الميكروفون',
    perm_camera: 'صلاحية الكاميرا',
    perm_loc: 'الموقع الدقيق',
    perm_bgloc: 'الموقع في الخلفية',
    perm_phone: 'حالة الهاتف وهويته',
    perm_overlay: 'الرسم فوق التطبيقات الأخرى (تُستخدم لصفحات دخول مزيفة)',
    perm_installer: 'يستطيع تثبيت تطبيقات أخرى',
    perm_allfiles: 'وصول لكل الملفات',
    perm_devadmin: 'يطلب صلاحية مدير الجهاز',
    accessibility: 'خدمة إمكانية الوصول: تقرأ الشاشة وتتحكم بها',
    notiflistener: 'يقرأ كل إشعاراتك (ومنها أكواد التحقق)',
    sideloaded: 'مثبّت من خارج متجر معروف',
    trojan_pattern: 'نمط تروجان بنكي: إمكانية الوصول + رسم فوق التطبيقات + من خارج المتجر',
    no_launcher: 'بلا أيقونة تشغيل وبصلاحيات حساسة (تطبيق مخفي)',
    old_target: 'مبني لإصدار أندرويد قديم فتُمنح صلاحياته وقت التثبيت',
    category_mismatch: 'صلاحياته لا تتناسب مع نوع التطبيق',
    impersonation: 'اسمه يقلّد تطبيقًا معروفًا وحزمته ليست الرسمية',
    debug_cert: 'موقّع بمفتاح تطوير (Debug): غالبًا نسخة معدّلة أو تجريبية',
    cert_expired: 'شهادة التوقيع منتهية منذ سنوات',
    cert_mismatch: 'توقيعه لا يطابق التوقيع الأصلي المعروف',
    cert_verified: 'توقيعه يطابق الأصلي المعروف ✓',
    cert_changed: 'تغيّر مفتاح توقيعه منذ أول فحص (احتمال إعادة تغليف)',
    unsigned: 'بدون توقيع صالح',
    known_malware: 'بصمة SHA-256 مطابقة لبرمجية خبيثة معروفة'
  };
  const ICON = { high: '🔴', medium: '🟠', attention: '🟡' };
  const TITLE = { high: 'أذونات كثيرة', medium: 'أذونات متوسطة', attention: 'تستحق المراجعة' };
  function render(r) {
    const out = document.getElementById('appScanResult');
    out.hidden = false;
    if (r.error) { out.className = 'phishing-result phishing-risk'; out.textContent = 'تعذّر الفحص (' + r.error + ').'; return; }
    const lines = ['فُحصت أذونات ' + r.scanned + ' تطبيقًا مثبّتًا (تم تجاهل ' + r.system + ' تطبيق نظام).',
      'بصمات محلية للمقارنة: ' + (r.dbSize || 0) + ' · تطبيقات لها توقيع مرجعي: ' + (r.knownCerts || 0) + ' · بصمات حُسبت: ' + (r.hashed || 0)];
    lines.push('🔴 أذونات كثيرة: ' + r.high + '   🟠 متوسطة: ' + r.medium + '   🟡 تستحق المراجعة: ' + r.attention);
    if (!r.apps.length) lines.push('\nلا توجد تطبيقات بأذونات لافتة.');
    for (const a of r.apps) {
      lines.push('\n' + ICON[a.level] + ' ' + a.label + '  (' + a.score + '/100 · ' + TITLE[a.level] + ')\n   ' + a.pkg);
      const rs = a.reasons.filter(x => x.w > 0).sort((x, y) => y.w - x.w).slice(0, 4);
      for (const x of rs) lines.push('   • ' + (R[x.code] || x.code));
      const ok = a.reasons.find(x => x.code === 'cert_verified'); if (ok) lines.push('   • ' + R.cert_verified);
    }
    lines.push('\nتنبيه: هذه قراءة للأذونات والتوقيع وليست حكمًا على التطبيق؛ تطبيق موثوق قد يطلب أذونات كثيرة لعمله. لا يوجد تحليل لشيفرة الـ APK ولا مراقبة سلوك أثناء التشغيل.');
    out.className = 'phishing-result ' + (r.high ? 'phishing-high' : (r.medium ? 'phishing-medium' : 'phishing-low'));
    out.textContent = lines.join('\n');
  }
  document.addEventListener('DOMContentLoaded', () => {
    const card = document.getElementById('appAnalysisCard');
    const btn = document.getElementById('appScanBtn');
    if (!card || !btn) return;
    const N = window.PassAuraNative;
    if (!N || !N.isAndroid || !N.scanInstalledApps || !window.PassAuraAndroid || !window.PassAuraAndroid.scanInstalledApps) { card.hidden = true; return; }
    const reset = document.getElementById('appPinResetBtn');
    if (reset) { reset.hidden = false; reset.addEventListener('click', () => { N.resetAppSignerPins(); reset.textContent = '✓ تمت إعادة الضبط'; setTimeout(() => { reset.textContent = '♻️ إعادة ضبط تثبيت التوقيعات'; }, 2500); }); }
    btn.addEventListener('click', async () => {
      btn.disabled = true; btn.textContent = '⏳ جارٍ فحص الأذونات…';
      const out = document.getElementById('appScanResult'); out.hidden = false; out.className = 'phishing-result phishing-pending'; out.textContent = 'قد يستغرق دقيقة على الأجهزة الممتلئة…';
      try { render(await N.scanInstalledApps(true)); }
      catch (e) { out.className = 'phishing-result phishing-risk'; out.textContent = 'تعذّر إكمال الفحص.'; }
      finally { btn.disabled = false; btn.textContent = '🔎 افحص الأذونات'; }
    });
  });
})();
