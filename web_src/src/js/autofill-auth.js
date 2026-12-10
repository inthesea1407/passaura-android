/* Settings: "التحقق بالبصمة قبل الملء التلقائي" (fingerprint / device lock before autofill) — ON by default.
 * OFF: exact-site and same-app matches are filled at once. These ALWAYS keep the confirmation + fingerprint: banks / wallets,
 * related sites (same login family), and the manual "pick an account" row. The native service enforces this, not the page. */
(function () {
  'use strict';
  var en = function () { return !!(window.PassAuraI18n && window.PassAuraI18n.current === 'en'); };
  var L = function (ar, e) { return en() ? e : ar; };
  function render(t, n, on) {
    if (t) t.checked = on;
    if (n) n.textContent = on
      ? L('مفعّل: لا تُملأ كلمة المرور إلا بعد البصمة (أو قفل الجهاز).', 'ON: the password is filled only after fingerprint (or device lock).')
      : L('متوقف: يُملأ الحساب فورًا عند تطابق الموقع أو التطبيق. الحسابات المالية والمواقع المرتبطة والاختيار اليدوي تطلب البصمة دائمًا.', 'OFF: the account is filled at once on an exact site / app match. Banks, related sites and manual pick always ask for the fingerprint.');
  }
  function init() {
    var t = document.getElementById('autofillAuthToggle'), n = document.getElementById('autofillAuthNote'), b = window.PassAuraAndroid;
    if (!t) return;
    if (!b || typeof b.autofillGetRequireAuth !== 'function') { t.disabled = true; if (n) n.textContent = L('متاح داخل تطبيق أندرويد فقط.', 'Available inside the Android app only.'); return; }
    var on = true; try { on = !!b.autofillGetRequireAuth(); } catch (_) { }
    render(t, n, on);
    t.addEventListener('change', function () {
      var want = t.checked;
      if (!want && !confirm(L('إيقاف البصمة يعني أن أي تطبيق أو موقع يطابق حسابًا محفوظًا سيحصل على كلمة مروره فورًا بدون تحقق. هل أنت متأكد؟', 'Turning the fingerprint off means an app or site that matches a saved account gets its password at once, with no check. Are you sure?'))) { t.checked = true; return; }
      try { b.autofillSetRequireAuth(want); } catch (_) { t.checked = !want; return; }
      render(t, n, want);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
