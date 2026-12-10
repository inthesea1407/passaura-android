package com.inthesea.passaura.widget;

import android.content.Context;
import android.content.Intent;
import com.inthesea.passaura.MainActivity;
import com.inthesea.passaura.R;

public class FavoritesWidgetProvider extends PaTileWidget {
    @Override protected int kind() { return STAT; }
    @Override protected int iconRes() { return R.drawable.ic_w_star; }
    @Override protected String title() { return "المفضلة"; }
    @Override protected int background() { return R.drawable.widget_bg_gold; }
    @Override protected int requestCode() { return 7346; }
    @Override protected String statKey() { return "favorites"; }
    @Override protected String hintFor(int n) { return n < 0 ? "افتح PassAura للتحديث" : n == 0 ? "لم تضف مفضلة بعد" : "حسابات في المفضلة"; }
}
