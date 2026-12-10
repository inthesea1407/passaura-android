package com.inthesea.passaura.widget;

import android.content.Context;
import android.content.Intent;
import com.inthesea.passaura.MainActivity;
import com.inthesea.passaura.R;

public class NoTwoFaWidgetProvider extends PaTileWidget {
    @Override protected int kind() { return STAT; }
    @Override protected int iconRes() { return R.drawable.ic_w_shield; }
    @Override protected String title() { return "بدون 2FA"; }
    @Override protected int background() { return R.drawable.widget_bg_purple; }
    @Override protected int requestCode() { return 7343; }
    @Override protected String statKey() { return "noTotp"; }
    @Override protected String hintFor(int n) { return n < 0 ? "افتح PassAura للتحديث" : n == 0 ? "كل الحسابات محمية" : "حسابات بلا تحقق بخطوتين"; }
}
