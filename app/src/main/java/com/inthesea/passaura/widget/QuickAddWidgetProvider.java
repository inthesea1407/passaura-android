package com.inthesea.passaura.widget;

import android.content.Context;
import android.content.Intent;
import com.inthesea.passaura.MainActivity;
import com.inthesea.passaura.R;

public class QuickAddWidgetProvider extends PaTileWidget {
    @Override protected int kind() { return SHORTCUT; }
    @Override protected int iconRes() { return R.drawable.ic_w_plus; }
    @Override protected String title() { return "إضافة حساب"; }
    @Override protected int background() { return R.drawable.widget_bg_green; }
    @Override protected int requestCode() { return 7348; }
    @Override protected String caption() { return "حساب جديد"; }
    @Override protected String shortcutHint() { return "يفتح نموذج الإضافة بعد فتح الخزنة"; }
    @Override protected Intent target(Context c) {
        Intent in = new Intent(c, MainActivity.class);
        in.setAction("com.inthesea.passaura.ACTION_SAVE_PASSWORD");
        in.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return in;
    }
}
