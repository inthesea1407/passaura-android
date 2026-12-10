package com.inthesea.passaura.widget;

import android.content.Context;
import android.content.Intent;
import com.inthesea.passaura.MainActivity;
import com.inthesea.passaura.R;

public class BreachedWidgetProvider extends PaTileWidget {
    @Override protected int kind() { return STAT; }
    @Override protected int iconRes() { return R.drawable.ic_w_siren; }
    @Override protected String title() { return "مسرّبة"; }
    @Override protected int background() { return R.drawable.widget_bg_dark_red; }
    @Override protected int requestCode() { return 7344; }
    @Override protected String statKey() { return "breached"; }
    @Override protected String hintFor(int n) { return n < 0 ? "شغّل فحص التسريبات من الإعدادات" : n == 0 ? "لم يظهر شيء في التسريبات" : "غيّر كلمات المرور هذه فورًا"; }
}
