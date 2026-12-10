package com.inthesea.passaura.notify;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;

import com.inthesea.passaura.security.LicenseStore;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Runs about every 15 minutes, even when PassAura is closed:
 *  1) asks the server for messages the admin sent to this device / activation code and shows them as notifications,
 *  2) shows a reminder when the user has not opened the app for the number of days chosen in settings.
 * The activation code never leaves the device except in the HTTPS call to the licensing project.
 */
public class NotifyJobService extends JobService {
    private static final int JOB_ID = 7311;

    public static void schedule(Context c) {
        try {
            JobScheduler js = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (js == null) return;
            for (JobInfo j : js.getAllPendingJobs()) { if (j.getId() == JOB_ID) return; }
            JobInfo info = new JobInfo.Builder(JOB_ID, new ComponentName(c, NotifyJobService.class))
                    .setPeriodic(15L * 60L * 1000L)
                    .setPersisted(true)
                    .build();
            js.schedule(info);
        } catch (Exception ignored) { }
    }

    @Override public boolean onStartJob(final JobParameters params) {
        final Context ctx = getApplicationContext();
        Thread t = new Thread(new Runnable() {
            @Override public void run() {
                try { pollServer(ctx); } catch (Exception ignored) { }
                try { absenceReminder(ctx); } catch (Exception ignored) { }
                jobFinished(params, false);
            }
        }, "PassAura-NotifyJob");
        t.setDaemon(true);
        t.start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) { return true; }

    private static void absenceReminder(Context c) {
        SharedPreferences p = Notifier.prefs(c);
        int days = p.getInt("absence_days", 14);
        if (days <= 0 || !p.getBoolean("system_enabled", true)) return;
        long last = p.getLong("last_open_ms", 0);
        if (last <= 0) return;
        long now = System.currentTimeMillis();
        long threshold = days * 86400000L;
        long away = now - last;
        long lastReminder = p.getLong("last_absence_ms", 0);
        if (away >= threshold && now - lastReminder >= threshold) {
            Notifier.show(c, 7312, "غبت عن PassAura " + (away / 86400000L) + " يومًا",
                    "افتح التطبيق وراجع أمان حساباتك: كلمات المرور المكررة أو الضعيفة والنسخة الاحتياطية.");
            p.edit().putLong("last_absence_ms", now).apply();
        }
    }

    private static void pollServer(Context c) throws Exception {
        SharedPreferences p = Notifier.prefs(c);
        if (!p.getBoolean("system_enabled", true) || !p.getBoolean("server_enabled", true)) return;
        LicenseStore store = LicenseStore.get(c);
        String state = store.getState();
        if (state == null || state.length() < 5) return;
        String code = new JSONObject(state).optString("code", "");
        String deviceId = store.deviceId();
        if (code.length() < 10 || deviceId.length() < 16) return;

        JSONObject body = new JSONObject();
        body.put("p_code", code);
        body.put("p_device_id", deviceId);
        String after = p.getString("last_notif_ts", "");
        if (after.length() > 0) body.put("p_after", after);
        body.put("p_limit", 10);

        String res = post(NotifyConfig.URL + "/rest/v1/rpc/notif_poll", body.toString());
        JSONArray arr = new JSONArray(res);
        String max = after;
        for (int i = 0; i < arr.length(); i++) {
            JSONObject n = arr.getJSONObject(i);
            String title = n.optString("title", "PassAura");
            String text = n.optString("body", "");
            String created = n.optString("created_at", "");
            Notifier.show(c, n.optString("id", "x").hashCode(), title.length() > 0 ? title : "PassAura", text);
            if (created.compareTo(max) > 0) max = created;
        }
        if (!max.equals(after)) p.edit().putString("last_notif_ts", max).apply();
    }

    private static String post(String url, String json) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setRequestMethod("POST");
            c.setConnectTimeout(12000);
            c.setReadTimeout(15000);
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("apikey", NotifyConfig.KEY);
            if (NotifyConfig.KEY.startsWith("eyJ")) c.setRequestProperty("Authorization", "Bearer " + NotifyConfig.KEY);
            OutputStream out = c.getOutputStream();
            try { out.write(json.getBytes(StandardCharsets.UTF_8)); } finally { out.close(); }
            int code = c.getResponseCode();
            InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
            StringBuilder sb = new StringBuilder();
            if (in != null) {
                BufferedReader r = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
                try { String line; while ((line = r.readLine()) != null) sb.append(line); } finally { r.close(); }
            }
            if (code >= 400) throw new Exception("http " + code);
            return sb.toString();
        } finally {
            c.disconnect();
        }
    }
}
