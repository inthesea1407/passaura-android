package com.inthesea.passaura.widget;

import android.content.Context;
import android.content.Intent;
import com.inthesea.passaura.MainActivity;
import com.inthesea.passaura.R;

public class ReusedWidgetProvider extends PaTileWidget {
    @Override protected int kind() { return STAT; }
    @Override protected int iconRes() { return R.drawable.ic_w_dot; }
    @Override protected String title() { return "كلمات مكررة"; }
    @Override protected int background() { return R.drawable.widget_bg_orange; }
    @Override protected int requestCode() { return 7342; }
    @Override protected String statKey() { return "reused"; }
    @Override protected String hintFor(int n) { return n < 0 ? "افتح PassAura للتحديث" : n == 0 ? "لا توجد كلمات مكررة" : "حسابات تستخدم نفس كلمة المرور"; }
}
