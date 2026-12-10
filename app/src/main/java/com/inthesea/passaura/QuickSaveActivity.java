package com.inthesea.passaura;

import android.app.Activity;
import android.app.AppOpsManager;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.provider.Settings;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.ArrayAdapter;
import android.widget.AdapterView;
import android.widget.AutoCompleteTextView;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import com.inthesea.passaura.autofill.AppCatalogNative;
import com.inthesea.passaura.autofill.LoginMatcher;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Quick-save dialog opened from the Quick Settings tile (PassAuraQuickSaveTileService).
 *  1) detects the app that was open (needs "Usage access" once; without it use the search box),
 *  2) names it from the PassAura catalog (Spotify -> Spotify / spotify.com),
 *  3) you type or paste the username + password and press Save: it is stored like any autofill-saved login.
 * Android never lets one app read another app's password field, so the password is typed / pasted here.
 * The screen is FLAG_SECURE (no screenshots). No lambdas (AIDE).
 */
public class QuickSaveActivity extends Activity {
    private String pkg = "";
    private AppCatalogNative cat;
    private TextView detected;
    private EditText nameIn, siteIn, userIn, passIn;
    private final LinkedHashMap<String, AppCatalogNative.Entry> labelToEntry = new LinkedHashMap<String, AppCatalogNative.Entry>();

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        cat = AppCatalogNative.get(this);
        final boolean hasAccess = hasUsageAccess();
        pkg = hasAccess ? foregroundPackage() : "";

        ScrollView scroll = new ScrollView(this);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        int pad = (int) (18 * getResources().getDisplayMetrics().density);
        box.setPadding(pad, pad, pad, pad);
        scroll.addView(box);

        TextView title = new TextView(this);
        title.setText("حفظ كلمة مرور سريع");
        title.setTextSize(20);
        title.setGravity(Gravity.CENTER);
        box.addView(title);

        detected = new TextView(this);
        detected.setTextSize(14);
        detected.setPadding(0, pad / 2, 0, pad / 2);
        box.addView(detected);

        if (!hasAccess) {
            Button grant = new Button(this);
            grant.setText("السماح بكشف التطبيق المفتوح (مرة واحدة)");
            grant.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) {
                try { startActivity(new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)); } catch (Exception ignored) { }
            } });
            box.addView(grant);
        }

        final AutoCompleteTextView search = new AutoCompleteTextView(this);
        search.setHint("ابحث عن تطبيق أو موقع في الكتالوج");
        search.setSingleLine(true);
        search.setThreshold(1);
        ArrayList<String> labels = new ArrayList<String>();
        for (AppCatalogNative.Entry e : cat.all()) {
            String label = e.name + " (" + e.domain + ")";
            if (labelToEntry.containsKey(label)) label = e.name + " (" + e.pkg + ")";
            labelToEntry.put(label, e);
            labels.add(label);
        }
        search.setAdapter(new ArrayAdapter<String>(this, android.R.layout.simple_dropdown_item_1line, labels));
        search.setOnItemClickListener(new AdapterView.OnItemClickListener() {
            @Override public void onItemClick(AdapterView<?> parent, View view, int position, long id) {
                AppCatalogNative.Entry e = labelToEntry.get(String.valueOf(parent.getItemAtPosition(position)));
                if (e != null) applyEntry(e);
            }
        });
        box.addView(search);

        nameIn = field(box, "الاسم (مثال: Spotify)", InputType.TYPE_CLASS_TEXT);
        siteIn = field(box, "الموقع (مثال: spotify.com)", InputType.TYPE_TEXT_VARIATION_URI | InputType.TYPE_CLASS_TEXT);
        userIn = field(box, "اسم المستخدم أو البريد", InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS | InputType.TYPE_CLASS_TEXT);
        addPasteButton(box, userIn, "لصق اسم المستخدم من الحافظة");
        passIn = new EditText(this);
        passIn.setHint("كلمة المرور");
        passIn.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        passIn.setSingleLine(true);
        LinearLayout passRow = new LinearLayout(this);
        passRow.setOrientation(LinearLayout.HORIZONTAL);
        passRow.setGravity(Gravity.CENTER_VERTICAL);
        passRow.addView(passIn, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        final android.widget.ImageButton eye = new android.widget.ImageButton(this);
        eye.setImageResource(R.drawable.ic_eye);
        eye.setBackgroundColor(0);
        eye.setContentDescription("إظهار كلمة المرور");
        final boolean[] shown = new boolean[1];
        eye.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) {
            shown[0] = !shown[0];
            int sel = passIn.getSelectionEnd();
            passIn.setInputType(InputType.TYPE_CLASS_TEXT | (shown[0] ? InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD : InputType.TYPE_TEXT_VARIATION_PASSWORD));
            if (sel >= 0) passIn.setSelection(sel);
            eye.setImageResource(shown[0] ? R.drawable.ic_eye_off : R.drawable.ic_eye);
        } });
        float dn = getResources().getDisplayMetrics().density;
        passRow.addView(eye, new LinearLayout.LayoutParams((int) (44 * dn), (int) (44 * dn)));
        box.addView(passRow);
        addPasteButton(box, passIn, "لصق كلمة المرور من الحافظة");


        Button save = new Button(this);
        save.setText("حفظ في PassAura");
        save.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { doSave(); } });
        box.addView(save);
        Button cancel = new Button(this);
        cancel.setText("إلغاء");
        cancel.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { finish(); } });
        box.addView(cancel);

        setContentView(scroll);

        AppCatalogNative.Entry e = pkg.isEmpty() ? null : cat.byPackage(pkg);
        if (e != null) applyEntry(e);
        else if (!pkg.isEmpty()) { nameIn.setText(appLabel(pkg)); detected.setText("التطبيق المكتشف: " + appLabel(pkg) + "\n" + pkg + "\n(غير موجود في الكتالوج — اكتب الموقع إن أردت)"); }
        else detected.setText(hasAccess ? "لم أستطع كشف التطبيق المفتوح. ابحث عنه بالأسفل." : "للكشف التلقائي عن التطبيق المفتوح اضغط الزر بالأسفل مرة واحدة، أو ابحث في الكتالوج.");
    }

    private void applyEntry(AppCatalogNative.Entry e) {
        if (e.pkg != null && e.pkg.length() > 0) pkg = e.pkg;
        nameIn.setText(e.name);
        siteIn.setText(e.financial ? "" : e.domain);
        detected.setText("التطبيق/الموقع: " + e.name + " — " + e.domain + (e.financial ? "\n(حساب مالي: لن يُربط الموقع تلقائيًا)" : ""));
    }

    private EditText field(LinearLayout box, String hint, int type) {
        EditText t = new EditText(this);
        t.setHint(hint);
        t.setInputType(type);
        t.setSingleLine(true);
        box.addView(t);
        return t;
    }

    private void addPasteButton(LinearLayout box, final EditText target, String text) {
        Button b = new Button(this);
        b.setText(text);
        b.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) {
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                ClipData d = cm == null ? null : cm.getPrimaryClip();
                if (d != null && d.getItemCount() > 0 && d.getItemAt(0).getText() != null) target.setText(d.getItemAt(0).getText().toString().trim());
                else Toast.makeText(QuickSaveActivity.this, "الحافظة فارغة", Toast.LENGTH_SHORT).show();
            } catch (Exception ignored) { }
        } });
        box.addView(b);
    }

    private void doSave() {
        String user = userIn.getText().toString().trim();
        String pass = passIn.getText().toString();
        if (pass.isEmpty()) { Toast.makeText(this, "اكتب كلمة المرور", Toast.LENGTH_SHORT).show(); return; }
        String site = LoginMatcher.normalize(siteIn.getText().toString());
        String name = nameIn.getText().toString().trim();
        if (name.isEmpty()) name = !site.isEmpty() ? site : (pkg.isEmpty() ? user : appLabel(pkg));
        if (name.isEmpty()) { Toast.makeText(this, "اكتب اسم التطبيق أو الموقع", Toast.LENGTH_SHORT).show(); return; }
        try {
            VaultRepository repo = new VaultRepository(this);
            VaultRecord same = user.isEmpty() ? null : repo.findExisting(user, site, pkg);
            VaultRecord rec = same == null ? new VaultRecord() : same;
            if (rec.name == null || rec.name.isEmpty() || same == null) rec.name = name;
            rec.username = user;
            rec.password = pass;
            rec.domain = site;
            rec.url = site;
            rec.packageName = pkg;
            repo.upsert(rec);
            repo.logAutofillAudit("SAVED", "MANUAL", site, pkg, same == null ? "QUICK_SAVE_NEW" : "QUICK_SAVE_UPDATED");
            com.inthesea.passaura.notify.Notifier.show(this, 7330 + (rec.id.hashCode() & 0xff),
                    same == null ? "تم حفظ حساب جديد" : "تم تحديث الحساب", name + (user.isEmpty() ? "" : " — " + user) + ". راجعه داخل PassAura.");
            Toast.makeText(this, same == null ? "تم الحفظ في PassAura" : "تم تحديث الحساب", Toast.LENGTH_SHORT).show();
            finish();
        } catch (Exception e) {
            Toast.makeText(this, "تعذر الحفظ", Toast.LENGTH_SHORT).show();
        }
    }

    private String appLabel(String p) {
        try {
            android.content.pm.PackageManager pm = getPackageManager();
            return String.valueOf(pm.getApplicationLabel(pm.getApplicationInfo(p, 0)));
        } catch (Exception e) { return p; }
    }

    private boolean hasUsageAccess() {
        try {
            AppOpsManager ops = (AppOpsManager) getSystemService(Context.APP_OPS_SERVICE);
            int mode = ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, android.os.Process.myUid(), getPackageName());
            return mode == AppOpsManager.MODE_ALLOWED;
        } catch (Throwable t) { return false; }
    }

    /** Most recent app brought to the foreground in the last minute (not PassAura, not the system UI / launcher). */
    private String foregroundPackage() {
        try {
            UsageStatsManager um = (UsageStatsManager) getSystemService(Context.USAGE_STATS_SERVICE);
            long now = System.currentTimeMillis();
            UsageEvents events = um.queryEvents(now - 90000L, now);
            UsageEvents.Event e = new UsageEvents.Event();
            String last = "";
            while (events.hasNextEvent()) {
                events.getNextEvent(e);
                if (e.getEventType() != UsageEvents.Event.MOVE_TO_FOREGROUND) continue;
                String p = e.getPackageName();
                if (p == null || p.equals(getPackageName()) || p.startsWith("com.android.systemui")) continue;
                String lower = p.toLowerCase(java.util.Locale.ROOT);
                if (lower.contains("launcher") || lower.equals("com.miui.home") || lower.equals("com.android.settings")) continue;
                last = p;
            }
            return last;
        } catch (Throwable t) { return ""; }
    }
}
