/* First screen of the app: choose Free / Plus / Premium.
 * - Shown once, before anything else (until a choice exists). Free needs no code; Plus and Premium both open the
 *   activation screen and need an activation code from the PassAura site (3.12.3).
 * - Can be reopened later from Settings > Activation > "Change edition".
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var en = function () { return !!(window.PassAuraI18n && window.PassAuraI18n.current === 'en'); };
  var L = function () { return window.PassAuraLicense; };
  var TXT = {
    ar: {
      title: 'اختر نسخة PassAura', sub: 'يمكنك تغيير النسخة لاحقًا من الإعدادات.',
      free: ['مجاني', 'بدون كود. فحص روابط مرتين يوميًا.'],
      plus: ['Plus', 'بكود تفعيل. يفتح متصفح الكوكيز وأدوات المطورين وتغيير الأيقونة وفحص تسريبات كلمات المرور و٥٠ فحص روابط شهريًا.'],
      premium: ['بريميوم', 'بكود تفعيل. كل الميزات مفتوحة وفحص الروابط غير محدود.'],
      note: 'لا إعلانات ولا عملات في أي نسخة. Plus وPremium بكود تفعيل، تقدر تشتريه من جوه التطبيق أو من موقع PassAura.',
      drop: 'سيتوقف Premium على هذا الجهاز (الكود يبقى مسجّلًا ويمكنك إدخاله مجددًا). متابعة؟',
      cooldown: 'يمكنك التبديل بين مجاني وPlus مرة واحدة كل 15 يومًا. المتبقي: ',
      clock: 'تم اكتشاف تغيير في ساعة الجهاز. صحّح الوقت قبل التبديل.'
    },
    en: {
      title: 'Choose your PassAura edition', sub: 'You can change the edition later in Settings.',
      free: ['Free', 'No code. Two link checks a day.'],
      plus: ['Plus', 'With an activation code. Unlocks the cookie browser, developer tools, the launcher icon, the breach scan and 50 link checks a month.'],
      premium: ['Premium', 'With an activation code. Every feature unlocked, unlimited link checks.'],
      note: 'No ads and no coins in any edition. Plus and Premium both need an activation code, which you can buy inside the app or from the PassAura site.',
      drop: 'Premium will stop on this device (the code stays registered; you can enter it again). Continue?',
      cooldown: 'You can switch between Free and Plus once every 15 days. Time remaining: ',
      clock: 'A device-clock rollback was detected. Correct the clock before switching.'
    }
  };
  function render() {
    var t = TXT[en() ? 'en' : 'ar'];
    var set = function (id, v) { var e = $(id); if (e) e.textContent = v; };
    set('epTitle', t.title); set('epSub', t.sub); set('epNote', t.note);
    ['free', 'plus', 'premium'].forEach(function (k) {
      set('ep-' + k + '-t', t[k][0]); set('ep-' + k + '-d', t[k][1]);
    });
  }
  function open() {
    var p = $('editionPicker'); if (!p) return;
    render();
    var cancel = $('editionPickerClose'); if (cancel) cancel.hidden = !!(L() && L().needsChoice());
    p.hidden = false; document.body.classList.add('picker-open');
  }
  function close() { var p = $('editionPicker'); if (p) p.hidden = true; document.body.classList.remove('picker-open'); }
  function pick(ed) {
    var lic = L(); if (!lic) return;
    // 3.12.3: Plus and Premium both need an activation code; Free is the only edition without one.
    if (ed === 'plus' || ed === 'premium') { close(); lic.openGate(ed); return; }
    if (lic.hasCode() && !confirm(TXT[en() ? 'en' : 'ar'].drop)) return;
    if (!lic.setChoice('free')) return;
    close();
    if (window.PassAuraLinkQuota) window.PassAuraLinkQuota.render();
  }
  function init() {
    var p = $('editionPicker'); if (!p) return;
    p.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('[data-ed]') : null;
      if (b) pick(b.getAttribute('data-ed'));
    });
    $('editionPickerClose') && $('editionPickerClose').addEventListener('click', close);
    $('editionChangeBtn') && $('editionChangeBtn').addEventListener('click', open);
    document.addEventListener('passaura:langchange', render);
    if (L() && L().needsChoice()) open();
  }
  window.PassAuraPicker = { open: open, close: close };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
