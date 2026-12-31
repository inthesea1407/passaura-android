/* Blocks edition-locked features. Free keeps the basics plus a small daily link-check allowance; Plus and Premium
 * unlock the rest. Capture-phase click guard, so the original button handlers never run while the feature is locked.
 */
(function () {
  'use strict';
  var GATES = { openCookieBrowserBtn: 'cookieBrowser', breachScanBtn: 'breachScan', travelModeToggleBtn: 'travelMode' };
  var NAMES = { cookieBrowser: 'متصفح الكوكيز', changeIcon: 'تغيير الأيقونة', travelMode: 'وضع السفر', breachScan: 'فحص تسريبات كل كلمات المرور', linkScanner: 'فحص الروابط', devTools: 'أدوات المطورين' };
  var NAMES_EN = { travelMode: 'Travel Mode', cookieBrowser: 'Cookie browser', changeIcon: 'Change icon', breachScan: 'Password breach scan', linkScanner: 'Link scanner', devTools: 'Developer tools' };
  document.addEventListener('click', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('button,[id],[data-feature]') : null; if (!t) return;
    var f = t.getAttribute('data-feature') || GATES[t.id]; if (!f) return;
    var E = window.PassAuraEdition; if (!E || E.can(f)) return;
    ev.stopImmediatePropagation(); ev.preventDefault();
    var en = window.PassAuraI18n && window.PassAuraI18n.current === 'en';
    alert(en ? '"' + (NAMES_EN[f] || f) + '" is part of Plus and Premium. Open Settings > Activation to see the editions.'
             : '"' + (NAMES[f] || f) + '" متاحة في نسختي Plus وPremium. افتح الإعدادات > الترخيص لمعرفة النسخ.');
    // The shortest route to a code: the buy sheet, opened on the edition that unlocks this feature.
    var need = (window.PassAuraEdition && window.PassAuraEdition._table && window.PassAuraEdition._table.plus[f]) ? 'plus' : 'premium';
    if (window.PassAuraPurchase) { window.PassAuraPurchase.open(need); return; }
    var c = document.getElementById('licenseInfoCard'); if (c && c.scrollIntoView) c.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, true);
})();
