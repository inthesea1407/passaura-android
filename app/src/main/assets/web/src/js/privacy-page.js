/* PassAura "خصوصيتك أولًا" page: an honest summary of what stays on the device, how the vault is encrypted,
 * what can touch the network and why each Android permission exists. Opened from the Privacy Center panel on the home tab. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  var SECTIONS = [
    { icon: '📱', title: 'ما يبقى على جهازك دائمًا', items: [
      ['الخزنة', 'الحسابات والبطاقات والهويات والملاحظات ومفاتيح 2FA تُحفظ على جهازك فقط ومشفّرة.'],
      ['كلمة المرور الرئيسية', 'لا تُحفظ ولا تُرسل لأي مكان. تُستخدم فقط لاشتقاق مفتاح التشفير على جهازك.'],
      ['رموز 2FA', 'تُولَّد محليًا بالكامل، وتعمل بدون إنترنت.'],
      ['المولّد والفحص', 'توليد كلمات المرور وقياس قوتها وفحص الروابط يتم داخل التطبيق.']] },
    { icon: '🔐', title: 'كيف تُشفَّر خزنتك', items: [
      ['اشتقاق المفتاح', 'Argon2id (3 جولات، ذاكرة 64 ميجابايت وتصل إلى 256 على الأجهزة القوية) ثم مفاتيح فرعية عبر HKDF.'],
      ['التشفير', 'AES-256-GCM، مع Salt عشوائي، وIV عشوائي جديد (12 بايت) لكل عملية تشفير.'],
      ['العزل', 'العمليات الحساسة تتم في Web Worker، ويُمسح المفتاح من الذاكرة بعد الاستخدام، ومكتبة Argon2 محلية داخل التطبيق.'],
      ['الملء التلقائي', 'نسخة الملء التلقائي تُحفظ في مخزن مشفّر عبر Android Keystore، ولا تُدخل أي بيانات إلا بعد تأكيدك والبصمة.']] },
    { icon: '🌐', title: 'ما قد يتصل بالإنترنت (بصراحة)', items: [
      ['الخزنة نفسها', 'لا تحتاج إنترنت. لا تُرفع بيانات الخزنة إلى أي خادم.'],
      ['الإعلانات', 'النسخة المجانية تعرض عبر Google AdMob: بانر ثابت في أعلى الشاشة، وإعلانات المكافآت، وإعلانًا بينيًا بين الحين والآخر. لا تظهر إعلانات في Plus وPremium.'],
      ['العملات والترخيص', 'يسجّل الخادم عنوان IP ومعلومات أساسية عن الجهاز (الطراز، إصدار أندرويد، اللغة) لمنع التلاعب، ولا يتلقى أي بيانات من خزنتك.'],
      ['فاحص الروابط', 'الفحص المحلي أولًا، ثم يفتح التطبيق الرابط في الخلفية (بدون عرض الصفحة وبدون تشغيل سكربتاتها) ليحلل ما ترسله الصفحة. الموقع يرى عنوان IP الخاص بك عندها، ويمكن إيقاف ذلك من بطاقة فاحص الروابط. لا يُفتح الرابط إن كان يقلّد موقعًا معروفًا.'],
      ['فحص التسريب (اختياري)', 'يُرسل أول 5 رموز فقط من بصمة SHA-1 لكلمة المرور إلى Have I Been Pwned، وليس كلمة المرور نفسها.'],
      ['التحديثات والتواصل', 'تفتح روابط الموقع الرسمي وواتساب عند طلبك.'],
      ['المزامنة السحابية', 'اختيارية وتحتاج إعدادًا منك، وتُرسل حزمة مشفّرة فقط.']] },
    { icon: '🧾', title: 'الأذونات ولماذا نطلبها', items: [
      ['الإنترنت', 'للإعلانات والعملات والتحديثات وفحص التسريب.'],
      ['الكاميرا', 'لمسح أكواد QR (2FA ونقل الملفات).'],
      ['الموقع وأجهزة Wi‑Fi القريبة', 'يشترطهما أندرويد للاتصال المباشر بين الهاتفين في PassAura Transfer. لا يُستخدم موقعك لأي غرض آخر.'],
      ['قائمة التطبيقات والاستخدام والعرض فوق التطبيقات', 'لدرع حماية التطبيقات المالية وفحص أذونات التطبيقات المثبّتة.'],
      ['تثبيت الحزم', 'لتثبيت التحديث أو ملف APK الذي تنقله بنفسك.'],
      ['الإشعارات وبدء التشغيل', 'للتنبيهات وإعادة تشغيل خدمات الحماية بعد إقلاع الجهاز.'],
      ['معرّف الإعلانات', 'تطلبه خدمة الإعلانات في النسخة المجانية.']] }
  ];

  var page = null;
  function build() {
    if (page) return;
    page = el('section', 'auth-page pv-page'); page.id = 'privacyPage'; page.setAttribute('role', 'dialog'); page.setAttribute('aria-modal', 'true'); page.hidden = true;
    var bar = el('header', 'auth-bar');
    var back = el('button', 'auth-back', '›'); back.type = 'button'; back.setAttribute('aria-label', 'رجوع'); back.addEventListener('click', close);
    bar.appendChild(back); bar.appendChild(el('strong', 'auth-title', 'خصوصيتك أولًا')); bar.appendChild(el('span', 'pv-lock', '🔐'));
    var body = el('div', 'auth-list pv-body');
    var hero = el('div', 'pv-hero');
    hero.appendChild(el('strong', null, 'بياناتك لك وحدك'));
    hero.appendChild(el('p', null, 'خزنتك مشفّرة على جهازك ولا تُرسل لأي خادم. هذه الصفحة تشرح بالتفصيل ما يبقى محليًا وما قد يتصل بالإنترنت ولماذا.'));
    body.appendChild(hero);
    SECTIONS.forEach(function (sec) {
      var card = el('section', 'pv-sec'), h = el('h3'); h.appendChild(el('span', null, sec.icon)); h.appendChild(document.createTextNode(' ' + sec.title)); card.appendChild(h);
      sec.items.forEach(function (it) { var row = el('div', 'pv-item'); row.appendChild(el('strong', null, it[0])); row.appendChild(el('p', null, it[1])); card.appendChild(row); });
      body.appendChild(card);
    });
    var go = el('button', 'pa-totp-btn pv-go', '🛡️ افتح تقرير أمان حساباتك'); go.type = 'button';
    go.addEventListener('click', function () { close(); var t = document.querySelector('.nav-tab[data-tab="security"]'); if (t) t.click(); });
    body.appendChild(go);
    page.appendChild(bar); page.appendChild(body); document.body.appendChild(page);
  }
  function open() { build(); page.hidden = false; document.documentElement.classList.add('auth-open'); var b = page.querySelector('.pv-body'); if (b) b.scrollTop = 0; }
  function close() { if (!page) return; page.hidden = true; document.documentElement.classList.remove('auth-open'); }

  function init() {
    var panel = document.querySelector('.privacy-panel'); if (!panel || panel.__pv) return; panel.__pv = true;
    panel.classList.add('pv-clickable'); panel.setAttribute('role', 'button'); panel.setAttribute('tabindex', '0'); panel.setAttribute('aria-label', 'تفاصيل الخصوصية');
    var more = el('div', 'pv-more', 'التفاصيل الكاملة ←'); panel.appendChild(more);
    panel.addEventListener('click', open);
    panel.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.PassAuraPrivacy = { open: open, close: close };
})();
