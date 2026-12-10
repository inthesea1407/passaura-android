package com.inthesea.passaura.widget;

import android.content.Context;
import android.content.Intent;
import com.inthesea.passaura.QuickCopyActivity;
import com.inthesea.passaura.R;

/** One-tap entry to the authenticated manual-copy fallback. */
public class QuickCopyWidgetProvider extends PaTileWidget {
    @Override protected int kind() { return SHORTCUT; }
    @Override protected int iconRes() { return R.drawable.ic_w_clip; }
    @Override protected String title() { return "نسخ سريع"; }
    @Override protected int background() { return R.drawable.widget_bg_dark_red; }
    @Override protected int requestCode() { return 7351; }
    @Override protected String caption() { return "نسخ حساب"; }
    @Override protected String shortcutHint() { return "مصادقة ثم نسخ اسم المستخدم أو كلمة المرور"; }
    @Override protected Intent target(Context c) {
        Intent in = new Intent(c, QuickCopyActivity.class);
        in.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return in;
    }
}
