package com.inthesea.passaura.widget;

import android.content.Context;
import android.content.Intent;
import com.inthesea.passaura.MainActivity;
import com.inthesea.passaura.R;

public class OldPasswordsWidgetProvider extends PaTileWidget {
    @Override protected int kind() { return STAT; }
    @Override protected int iconRes() { return R.drawable.ic_w_clock; }
    @Override protected String title() { return "كلمات قديمة"; }
    @Override protected int background() { return R.drawable.widget_bg_amber; }
    @Override protected int requestCode() { return 7345; }
    @Override protected String statKey() { return "old"; }
    @Override protected String hintFor(int n) { return n < 0 ? "افتح PassAura للتحديث" : n == 0 ? "كلها حديثة" : "تستحق التغيير"; }
}
