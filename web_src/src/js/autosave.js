/* Settings for Android Autofill auto-save and the optional pinned Save Password shortcut. */
(function () {
  'use strict';
  document.addEventListener('DOMContentLoaded', function () {
    var toggle = document.getElementById('autoSaveToggle');
    var note = document.getElementById('autoSaveNote');
    var shortcut = document.getElementById('savePasswordShortcutToggle');
    var shortcutNote = document.getElementById('savePasswordShortcutNote');
    var bridge = window.PassAuraAndroid;
    var quickCopy = document.getElementById('quickCopyLaunchBtn');
    if (quickCopy) {
      if (!bridge || typeof bridge.openQuickCopy !== 'function') {
        quickCopy.disabled = true;
      } else {
        quickCopy.addEventListener('click', function () {
          try { bridge.openQuickCopy(); }
          catch (_) { if (note) note.textContent = 'تعذر فتح النسخ السريع.'; }
        });
      }
    }
    if (toggle) {
      if (!bridge || typeof bridge.autofillGetAutoSave !== 'function') {
        toggle.disabled = true;
        if (note) note.textContent = 'الحفظ التلقائي متاح داخل تطبيق أندرويد فقط.';
      } else {
        try { toggle.checked = !!bridge.autofillGetAutoSave(); } catch (_) {}
        toggle.addEventListener('change', function () {
          try { bridge.autofillSetAutoSave(toggle.checked); }
          catch (_) { if (note) note.textContent = 'تعذر حفظ إعداد الحفظ التلقائي.'; }
        });
      }
    }
    if (shortcut) {
      if (!bridge || typeof bridge.setSavePasswordShortcutEnabled !== 'function') {
        shortcut.disabled = true;
        if (shortcutNote) shortcutNote.textContent = 'اختصار الشاشة الرئيسية متاح داخل تطبيق Android فقط.';
      } else {
        try { shortcut.checked = !!bridge.isSavePasswordShortcutEnabled(); } catch (_) {}
        shortcut.addEventListener('change', function () {
          try {
            var ok = bridge.setSavePasswordShortcutEnabled(shortcut.checked);
            if (!ok && shortcut.checked) {
              shortcut.checked = false;
              if (shortcutNote) shortcutNote.textContent = 'لم يتمكن Android من إنشاء الاختصار. تأكد من أن المشغّل يدعم الاختصارات المثبتة.';
            } else if (shortcutNote) {
              shortcutNote.textContent = shortcut.checked
                ? 'تم إرسال طلب إضافة الاختصار. وافق من نافذة Android إذا ظهرت.'
                : 'تم تعطيل الاختصار داخل PassAura. إذا كان مثبتًا بالفعل، احذفه يدويًا من الشاشة الرئيسية.';
            }
          } catch (_) {
            shortcut.checked = !shortcut.checked;
            if (shortcutNote) shortcutNote.textContent = 'تعذر تغيير إعداد الاختصار.';
          }
        });
      }
    }
  });
})();
