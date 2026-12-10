package com.inthesea.passaura.widget;

import android.content.Context;
import android.content.Intent;
import com.inthesea.passaura.MainActivity;
import com.inthesea.passaura.R;

public class QrWidgetProvider extends PaTileWidget {
    @Override protected int kind() { return SHORTCUT; }
    @Override protected int iconRes() { return R.drawable.ic_w_camera; }
    @Override protected String title() { return "ماسح QR"; }
    @Override protected int background() { return R.drawable.widget_bg_pink; }
    @Override protected int requestCode() { return 7350; }
    @Override protected String caption() { return "مسح QR"; }
    @Override protected String shortcutHint() { return "افتح الماسح مباشرة"; }
    @Override protected Intent target(Context c) {
        Intent in = new Intent(c, com.inthesea.passaura.QrActivity.class);
        in.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return in;
    }
}
