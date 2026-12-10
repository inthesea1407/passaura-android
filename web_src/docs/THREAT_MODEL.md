# نموذج التهديد (Threat Model) - PassAura v5.0

## 1. الأصول المراد حمايتها
- كلمات المرور، مفاتيح TOTP، والملاحظات الآمنة.
- كلمة المرور الرئيسية (Master Password).
- سلامة سجلات التدقيق.

## 2. ما نحمي منه (In Scope)
✅ سرقة ملف IndexedDB (محمي بـ AES-256-GCM ومفتاح مشتق بـ Argon2id).
✅ هجمات القوة الغاشمة (مقاومة عبر Argon2id Memory-Hard).
✅ هجمات توقيت المقارنة (Constant-Time Comparison).
✅ تعديل سجلات التدقيق (HMAC Chaining).
✅ تسريب كلمات المرور عبر الإنترنت (k-Anonymity مع HIBP).

## 3. قيود النظام (Out of Scope)
❌ Keyloggers أو برامج تصوير الشاشة على مستوى نظام التشغيل.
❌ مسح الذاكرة المضمون 100% (استخدام `worker.terminate()` هو Best Effort).
❌ حذف سجل التدقيق بالكامل من قبل مهاجم يملك صلاحية Root.
❌ هجمات Supply-Chain على المكتبات المحلية.