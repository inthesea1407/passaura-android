PassAura - Launcher Icon Switcher
================================

تبديل الأيقونة الخارجية أصبح مدعومًا عبر قائمة أصلية من أندرويد تستدعى من JavaScript:
window.PassAuraAndroid.showLauncherIconPicker()

الصور المصدرية: ضع صورك في هذا المجلد باسم 1.png و2.png ... حتى 20.png.
قبل بناء APK، انسخ الصور إلى موارد أندرويد بالأسماء التالية:
app/src/main/res/drawable-nodpi/launcher_icon_1.png
app/src/main/res/drawable-nodpi/launcher_icon_2.png
...
app/src/main/res/drawable-nodpi/launcher_icon_20.png

يمكن استخدام script الموجود بجذر المشروع من Termux/Linux لتجهيز الموارد تلقائيًا.
لو صورة رقمية غير موجودة، سيظل المورد الافتراضي (نسخة من اللوجو الأصلي) حتى تستبدله.
اللوجو الأصلي لم يتغير: res/drawable-nodpi/ic_passaura_launcher.png

ملاحظة: أندرويد لا يسمح بتغيير أيقونة Launcher مباشرة من assets أثناء التشغيل؛ يجب أن تكون الصورة Resource مضمّنة داخل APK. قد يتأخر المشغّل في تحديث الأيقونة بعد التغيير.
