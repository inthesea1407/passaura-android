# التصميم التشفيري (Cryptographic Design)

## 1. اشتقاق المفتاح
- **Argon2id** (عبر WebAssembly) مع معلمات تكيفية:
  - أجهزة قوية: `mem=256MB`, `parallelism=4`
  - أجهزة عادية: `mem=64MB`, `parallelism=2`
- `time=3`, `hashLen=32` (256 bits)

## 2. تسلسل المفاتيح (Key Hierarchy)
1. **Master Password** ← إدخال المستخدم
2. **Argon2id** → Master Key
3. **HKDF-SHA256** → (Encryption Key, MAC Key)
4. **Session Key** → يبقى داخل Web Worker فقط

## 3. التشفير المتماثل
- **AES-256-GCM** (عبر Web Crypto API)
- IV عشوائي 12 بايت لكل عملية
- Authenticated Encryption يضمن السرية والسلامة

## 4. المقارنة الآمنة
- Constant-Time XOR comparison للتحقق من التجزئات
- فشل فوري عند اختلاف الطول (آمن للتجزئات الثابتة)

## 5. مرونة التشفير (Crypto Agility)
- كل سجل يحتوي على `algoVersion` للسماح بالترقية المستقبلية
- نظام Migration للإصدارات

## 6. الخصوصية في فحص التسريبات
- **k-Anonymity**: إرسال أول 5 أحرف فقط من SHA-1 Hash إلى HIBP
- الخادم لا يمكنه معرفة كلمة المرور الفعلية