package com.inthesea.passaura.widget;

import android.content.Context;
import android.content.Intent;
import com.inthesea.passaura.MainActivity;
import com.inthesea.passaura.R;

public class GeneratorWidgetProvider extends PaTileWidget {
    @Override protected int kind() { return SHORTCUT; }
    @Override protected int iconRes() { return R.drawable.ic_w_key; }
    @Override protected String title() { return "المولّد"; }
    @Override protected int background() { return R.drawable.widget_bg_blue; }
    @Override protected int requestCode() { return 7349; }
    @Override protected String caption() { return "كلمة قوية"; }
    @Override protected String shortcutHint() { return "يفتح مولّد كلمات المرور"; }
    @Override protected Intent target(Context c) {
        Intent in = new Intent(c, MainActivity.class);
        in.setAction("com.inthesea.passaura.ACTION_OPEN_TAB");
        in.putExtra("tab", "generator");
        in.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return in;
    }
}
