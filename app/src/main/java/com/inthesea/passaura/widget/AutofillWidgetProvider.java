package com.inthesea.passaura.widget;

import android.content.Context;
import android.content.Intent;
import com.inthesea.passaura.MainActivity;
import com.inthesea.passaura.R;

public class AutofillWidgetProvider extends PaTileWidget {
    @Override protected int kind() { return AUTOFILL; }
    @Override protected int iconRes() { return R.drawable.ic_w_bolt; }
    @Override protected String title() { return "الملء التلقائي"; }
    @Override protected int background() { return R.drawable.widget_bg_teal; }
    @Override protected int requestCode() { return 7347; }
    @Override protected Intent target(Context c) {
        Intent in = new Intent(android.provider.Settings.ACTION_REQUEST_SET_AUTOFILL_SERVICE);
        in.setData(android.net.Uri.parse("package:" + c.getPackageName()));
        in.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return in;
    }
}
