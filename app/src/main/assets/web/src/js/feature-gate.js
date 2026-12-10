/* Blocks edition-locked features until they are available (premium/plus: always; free: unlocked with coins).
 * Capture-phase click guard, so the original button handlers never run while the feature is locked.
 */
(function () {
  'use strict';
  var GATES = { openCookieBrowserBtn: 'cookieBrowser', chooseLauncherIconBtn: 'changeIcon', breachScanBtn: 'linkScanner', travelModeToggleBtn: 'travelMode' };
  var NAMES = { cookieBrowser: 'متصفح الكوكيز', changeIcon: 'تغيير الأيقونة', travelMode: 'وضع السفر', linkScanner: 'فحص الروابط', devTools: 'أدوات المطورين' };
  var NAMES_EN = { travelMode: 'Travel Mode', cookieBrowser: 'Cookie browser', changeIcon: 'Change icon', linkScanner: 'Link scanner', devTools: 'Developer tools' };
  document.addEventListener('click', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('button,[id],[data-feature]') : null; if (!t) return;
    var f = t.getAttribute('data-feature') || GATES[t.id]; if (!f) return;
    var E = window.PassAuraEdition; if (!E || E.can(f)) return;
    ev.stopImmediatePropagation(); ev.preventDefault();
    var en = window.PassAuraI18n && window.PassAuraI18n.current === 'en';
    alert(en ? '"' + (NAMES_EN[f] || f) + '" is available with coins in the Free edition. Watch an ad from Settings > Coins to unlock it.'
             : '"' + (NAMES[f] || f) + '" متاحة بالعملات في النسخة المجانية. شاهد إعلانًا من الإعدادات > العملات لفتحها.');
    var c = document.getElementById('coinsCard'); if (c && c.scrollIntoView) c.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, true);
})();
