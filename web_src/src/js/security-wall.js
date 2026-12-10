/* Settings > "حماية ضد التزوير والاستغلال": shows the native security report and the strict-mode switch.
 * The enforcement itself is native (SecurityPolicy): the page cannot weaken it. */
(function () {
  'use strict';
  var en = function () { return !!(window.PassAuraI18n && window.PassAuraI18n.current === 'en'); };
  var L = function (ar, e) { return en() ? e : ar; };
  var br = function () { return window.PassAuraAndroid; };
  var NAMES = {
    hooking_active: ['أداة حقن تعمل داخل التطبيق', 'injection tool inside the app'], tracer_attached: ['مصحّح أخطاء متصل', 'debugger attached'],
    debugger_attached: ['مصحّح أخطاء متصل', 'debugger attached'], signature_mismatch: ['توقيع النسخة لا يطابق مفتاحك', 'signature does not match your key'],
    root_suspected: ['جهاز Root', 'rooted device'], emulator_suspected: ['محاكي', 'emulator'], hooking_tools: ['أدوات حقن مثبّتة', 'injection tools installed'],
    accessibility_service: ['خدمة وصول تقرأ الشاشة', 'screen-reading accessibility service']
  };
  function render() {
    var st = document.getElementById('securityWallStatus'), btn = document.getElementById('securityStrictBtn');
    var b = br(); if (!st || !b || typeof b.getSecurityReport !== 'function') { if (st) st.textContent = L('يعمل داخل تطبيق أندرويد فقط.', 'Works inside the Android app only.'); return; }
    var r = {}; try { r = JSON.parse(b.getSecurityReport() || '{}'); } catch (_) { }
    var codes = (r.codes || []).map(function (c) { var n = NAMES[c]; return n ? (en() ? n[1] : n[0]) : c; });
    var pin = r.pinned ? L('✅ التوقيع مثبّت: أي نسخة معدّلة بمفتاح آخر تتوقف.', '✅ Signature pinned: a re-signed copy stops.')
                       : L('⚠️ توقيعك غير مثبّت بعد (شغّل tools/bind_cert.sh) فلا يُكتشف التزوير بإعادة التوقيع.', '⚠️ Your signature is not pinned yet (run tools/bind_cert.sh), so re-signed copies are not detected.');
    st.textContent = (codes.length ? L('تم رصد: ', 'Detected: ') + codes.join(L('، ', ', ')) : L('لا توجد مؤشرات خطر.', 'No risk signals.')) + '\n' + pin;
    st.style.whiteSpace = 'pre-line';
    if (btn) {
      var on = false; try { on = !!b.getSecurityStrict(); } catch (_) { }
      var t = btn.querySelector('span:nth-child(2)') || btn;
      t.textContent = on ? L('الوضع الصارم: مفعّل', 'Strict mode: ON') : L('الوضع الصارم: متوقف', 'Strict mode: OFF');
    }
  }
  function init() {
    var btn = document.getElementById('securityStrictBtn');
    if (btn) btn.addEventListener('click', function () {
      var b = br(); if (!b || typeof b.setSecurityStrict !== 'function') return;
      var on = !!b.getSecurityStrict();
      if (!on && !confirm(L('الوضع الصارم يوقف التطبيق على أي جهاز Root أو محاكي. هل تريد تفعيله؟', 'Strict mode stops the app on any rooted device or emulator. Turn it on?'))) return;
      b.setSecurityStrict(!on); render();
    });
    render();
    document.addEventListener('passaura:langchange', render);
    var tabBtn = document.querySelector('[data-tab="settings"]'); if (tabBtn) tabBtn.addEventListener('click', function () { setTimeout(render, 200); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
