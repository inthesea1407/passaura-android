/* First screen of the app: choose Free / Plus / Premium.
 * - Shown once, before anything else (until a choice exists). Free and Plus need no code. Premium opens the activation screen.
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
      free: ['مجاني', 'بدون أكواد تفعيل. يحتوي التطبيق على إعلانات.'],
      plus: ['Plus', 'مجانية وبدون إعلانات. حدّها 100 عنصر، ولا تحتوي على عملات أو فتح ميزات بمشاهدة الإعلانات؛ بعض الميزات المتقدمة تظل مغلقة.'],
      premium: ['بريميوم', 'بكود تفعيل. كل الميزات مفتوحة ولا يحتوي على إعلانات.'],
      note: 'في النسخة المجانية، لمنع التلاعب بالعملات، يسجّل التطبيق عنوان IP ومعلومات أساسية عن الجهاز (الطراز، إصدار أندرويد، اللغة).',
      drop: 'سيتوقف Premium على هذا الجهاز (الكود يبقى مسجّلًا ويمكنك إدخاله مجددًا). متابعة؟',
      cooldown: 'يمكنك التبديل بين مجاني وPlus مرة واحدة كل 15 يومًا. المتبقي: ',
      clock: 'تم اكتشاف تغيير في ساعة الجهاز. صحّح الوقت قبل التبديل.'
    },
    en: {
      title: 'Choose your PassAura edition', sub: 'You can change the edition later in Settings.',
      free: ['Free', 'No activation code. The app contains ads.'],
      plus: ['Plus', 'Free and ad-free, with a 100-item limit. No reward coins or ad-based feature unlocks; some advanced features remain locked.'],
      premium: ['Premium', 'With an activation code. All features unlocked, no ads.'],
      note: 'In the Free edition, to prevent coin abuse, the app records your IP address and basic device info (model, Android version, language).',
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
  function duration(ms, english) {
    var days = Math.ceil(ms / 86400000), hours = Math.ceil(ms / 3600000);
    return days > 1 ? (english ? days + ' days' : days + ' يوم') : (english ? hours + ' hours' : hours + ' ساعة');
  }
  function pick(ed) {
    var lic = L(); if (!lic) return;
    if (ed === 'premium') { close(); lic.openGate(); return; }
    var check = lic.choiceSwitchStatus && lic.choiceSwitchStatus(ed);
    if (check && !check.allowed) {
      var t = TXT[en() ? 'en' : 'ar'];
      alert(check.reason === 'clock_changed' ? t.clock : t.cooldown + duration(check.remainingMs, en()));
      return;
    }
    if (lic.hasCode() && !confirm(TXT[en() ? 'en' : 'ar'].drop)) return;
    if (!lic.setChoice(ed)) return;
    close();
    if (ed === 'free' && window.PassAuraAds) window.PassAuraAds.start();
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
