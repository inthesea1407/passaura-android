package com.inthesea.passaura.widget;

import android.content.Context;
import android.content.Intent;
import com.inthesea.passaura.MainActivity;
import com.inthesea.passaura.R;

public class WeakWidgetProvider extends PaTileWidget {
    @Override protected int kind() { return STAT; }
    @Override protected int iconRes() { return R.drawable.ic_w_dot; }
    @Override protected String title() { return "كلمات ضعيفة"; }
    @Override protected int background() { return R.drawable.widget_bg_red; }
    @Override protected int requestCode() { return 7341; }
    @Override protected String statKey() { return "weak"; }
    @Override protected String hintFor(int n) { return n < 0 ? "افتح PassAura للتحديث" : n == 0 ? "ممتاز، لا توجد ضعيفة" : "قوّها من مركز الأمان"; }
}
