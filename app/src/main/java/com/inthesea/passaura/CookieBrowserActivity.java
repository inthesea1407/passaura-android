package com.inthesea.passaura;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.*;
import android.net.Uri;
import org.json.JSONArray;
import org.json.JSONObject;

/** A small isolated HTTPS browser. It intentionally exposes no JavaScript bridge to visited sites. */
public class CookieBrowserActivity extends Activity {
    private EditText address; private WebView browser; private TextView status; private Button adBtn; private boolean adAllowed=false, adsOn=false; private int blocked=0; private String pageHost="", lastPress=null;
    private final java.util.LinkedHashSet<String> pageHosts=new java.util.LinkedHashSet<String>();
    private static final int REQ_SEAL = 8123;
    private Runnable pendingAfterSeal = null;

    @Override public void onCreate(Bundle b){super.onCreate(b);
        getWindow().setFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE, android.view.WindowManager.LayoutParams.FLAG_SECURE);
        // A snapshot of a real session cookie is a logged-in account, so it may only be read inside a
        // short device-confirmed window (security.CookieSeal). The screen never opens without one.
        ensureSeal(null);
    }

    /** Runs {@code then} inside a confirmed window, asking for one first when none is open. */
    private void ensureSeal(Runnable then) {
        if (com.inthesea.passaura.security.CookieSeal.isOpen()) {
            if (then != null) then.run(); else buildUi(null);
            return;
        }
        pendingAfterSeal = then;
        Intent confirm = com.inthesea.passaura.auth.PassAuraAuth.buildConfirmIntent(this,
                "فتح متصفح Cookies في PassAura",
                "أكد هوية الجهاز قبل عرض لقطات Cookies المحفوظة");
        if (confirm == null) {
            pendingAfterSeal = null;
            toast("فعّل قفل الشاشة أو البصمة أولًا لاستخدام متصفح Cookies");
            finish();
            return;
        }
        startActivityForResult(confirm, REQ_SEAL);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_SEAL) return;
        if (resultCode != RESULT_OK) {
            pendingAfterSeal = null;
            toast("لم تكتمل المصادقة؛ لم يُفتح المتصفح");
            finish();
            return;
        }
        com.inthesea.passaura.security.CookieSeal.open();
        try { CookieVault.migrateIfNeeded(this); } catch (Exception ignored) { }
        Runnable after = pendingAfterSeal; pendingAfterSeal = null;
        if (after != null) after.run(); else buildUi(null);
    }

    /** Leaves no confirmed window behind: coming back asks again. */
    @Override protected void onStop() { super.onStop(); com.inthesea.passaura.security.CookieSeal.end(); }

    private void buildUi(Bundle b) {
        adAllowed=getIntent().getBooleanExtra("adblock_ok",false);
        adsOn=adAllowed&&getSharedPreferences("passaura_browser",MODE_PRIVATE).getBoolean("adblock",true);
        getWindow().setFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE, android.view.WindowManager.LayoutParams.FLAG_SECURE);
        LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setPadding(12,12,12,12);root.setBackgroundColor(0xFF0B1220);
        TextView title=new TextView(this);title.setText("PassAura · متصفح إدارة Cookies");title.setTextColor(0xFFFFFFFF);title.setTextSize(18);title.setPadding(4,8,4,10);root.addView(title);
        address=new EditText(this);address.setSingleLine(true);address.setTextColor(0xFFFFFFFF);address.setHintTextColor(0xFF9CA3AF);address.setHint("https://example.com");root.addView(address,new LinearLayout.LayoutParams(-1,-2));
        LinearLayout actions=new LinearLayout(this);actions.setOrientation(LinearLayout.HORIZONTAL);
        addButton(actions,"فتح الموقع",v->load());addButton(actions,"حفظ Cookies",v->save());addButton(actions,"المحفوظ",v->showSaved());addButton(actions,"حذف الموقع",v->clearSite());addButton(actions,"مسح الكل",v->clearAll());root.addView(actions);
        LinearLayout row2=new LinearLayout(this);row2.setOrientation(LinearLayout.HORIZONTAL);adBtn=new Button(this);adBtn.setTextSize(11);adBtn.setOnClickListener(v->toggleAds());row2.addView(adBtn,new LinearLayout.LayoutParams(0,-2,2));addButton(row2,"الفئات",v->showCategories());root.addView(row2);
        LinearLayout row3=new LinearLayout(this);row3.setOrientation(LinearLayout.HORIZONTAL);addButton(row3,"إبلاغ عن إعلان غير مهذب",v->reportAd());root.addView(row3);updateAdBtn();
        status=new TextView(this);status.setTextColor(0xFFB9D4E8);status.setText("المتصفح معزول عن واجهة PassAura ولا يشارك المواقع أي JavaScript bridge.");root.addView(status);
        browser=new WebView(this);WebView.setWebContentsDebuggingEnabled(false);browser.setFilterTouchesWhenObscured(true);
        browser.getSettings().setJavaScriptEnabled(true);browser.getSettings().setDomStorageEnabled(true);browser.getSettings().setAllowFileAccess(false);browser.getSettings().setAllowContentAccess(false);browser.getSettings().setMixedContentMode(android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW);if(android.os.Build.VERSION.SDK_INT>=26)browser.getSettings().setSafeBrowsingEnabled(true);
        browser.getSettings().setJavaScriptCanOpenWindowsAutomatically(false);browser.getSettings().setSupportMultipleWindows(false);browser.setOnLongClickListener(v->{WebView.HitTestResult hit=browser.getHitTestResult();String x=hit==null?null:hit.getExtra();if(x!=null&&x.startsWith("http"))lastPress=x;return false;});browser.setWebChromeClient(new WebChromeClient());browser.setWebViewClient(new WebViewClient(){@Override public android.webkit.WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){if(adsOn&&!r.isForMainFrame()){String h=r.getUrl().getHost();if(h!=null)synchronized(pageHosts){if(pageHosts.size()<200)pageHosts.add(h.toLowerCase(java.util.Locale.ROOT));}if(AdBlocker.blockedCategory(CookieBrowserActivity.this,r.getUrl())!=null){blocked++;runOnUiThread(()->updateAdBtn());return new android.webkit.WebResourceResponse("text/plain","UTF-8",new java.io.ByteArrayInputStream(new byte[0]));}}return super.shouldInterceptRequest(v,r);}@Override public void onPageStarted(WebView v,String url,android.graphics.Bitmap f){synchronized(pageHosts){pageHosts.clear();}String h=null;try{h=Uri.parse(url).getHost();}catch(Exception ignored){}pageHost=h==null?"":h.toLowerCase(java.util.Locale.ROOT);}@Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){if(!"https".equalsIgnoreCase(r.getUrl().getScheme()))return true;return blockPage(r.getUrl());}@Override public void onPageFinished(WebView v,String url){if(adsOn)v.evaluateJavascript(AdBlocker.COSMETIC_JS,null);address.setText(url);String host=Uri.parse(url).getHost();status.setText("تم فتح "+host+" · الحفظ يدوي: اضغط «حفظ Cookies» بعد تسجيل الدخول.");}});
        root.addView(browser,new LinearLayout.LayoutParams(-1,0,1));setContentView(root);
    }
    private void updateAdBtn(){if(adBtn==null)return;adBtn.setText(!adAllowed?"منع الإعلانات (بريميوم)":adsOn?"منع الإعلانات: تشغيل · حُجب "+blocked:"منع الإعلانات: متوقف");}
    private boolean needPremium(){if(adAllowed)return false;toast("منع الإعلانات وحظر الفئات متاح في نسخة بريميوم فقط ");return true;}
    private void toggleAds(){if(needPremium())return;adsOn=!adsOn;getSharedPreferences("passaura_browser",MODE_PRIVATE).edit().putBoolean("adblock",adsOn).apply();updateAdBtn();toast(adsOn?"تم تشغيل منع الإعلانات — أعد تحميل الصفحة":"تم إيقاف منع الإعلانات");}
    /** Adult / gambling / personally blocked sites are not opened as pages at all. */
    private boolean blockPage(Uri u){if(!adsOn)return false;String cat=AdBlocker.blockedPageCategory(this,u);if(cat==null)return false;String why=AdBlocker.ADULT.equals(cat)?"محتوى للبالغين":AdBlocker.GAMBLING.equals(cat)?"قمار ومراهنات":"حظرتَه أنت من قائمتك";final String html="<html dir='rtl'><body style='background:#0B1220;color:#fff;font-family:sans-serif;text-align:center;padding:48px 20px'><div style='font-size:48px'></div><h2>تم حجب هذه الصفحة</h2><p>الفئة: "+why+"</p><p style='opacity:.7'>يمكنك تعديل الفئات من زر الفئات.</p></body></html>";browser.post(()->browser.loadDataWithBaseURL("about:blank",html,"text/html","UTF-8",null));status.setText("حُجبت صفحة ("+why+")");return true;}
    private void showCategories(){if(needPremium())return;final String[] cats=AdBlocker.CATEGORIES;String[] labels={"الإعلانات","محتوى للبالغين (عري ومشاهد خارجة)","القمار والمراهنات","المتتبّعات"};final boolean[] on=new boolean[cats.length];for(int i=0;i<cats.length;i++)on[i]=AdBlocker.isCategoryOn(this,cats[i]);new AlertDialog.Builder(this).setTitle("فئات الحظر").setMultiChoiceItems(labels,on,(d,which,checked)->AdBlocker.setCategory(this,cats[which],checked)).setPositiveButton("تم",(d,w)->toast("أعد تحميل الصفحة لتطبيق التغيير")).show();}
    /** "Report an inappropriate ad": pick the hosts that served it; they go to your personal block list and can be shared. */
    private void reportAd(){if(needPremium())return;if(!adsOn){toast("شغّل منع الإعلانات أولًا");return;}final java.util.ArrayList<String> hosts=new java.util.ArrayList<String>();String lp=null;if(lastPress!=null){try{lp=Uri.parse(lastPress).getHost();}catch(Exception ignored){}}if(lp!=null&&lp.length()>0)hosts.add(lp.toLowerCase(java.util.Locale.ROOT));synchronized(pageHosts){for(String h:pageHosts){if(hosts.contains(h))continue;if(h.equals(pageHost)||h.endsWith("."+pageHost)||pageHost.endsWith("."+h))continue;if(AdBlocker.categoryOf(this,h)!=null)continue;hosts.add(h);}}if(pageHost.length()>0&&!hosts.contains(pageHost))hosts.add(pageHost);if(hosts.isEmpty()){toast("افتح صفحة أولًا ثم أبلغ عن الإعلان");return;}final String[] items=new String[hosts.size()];for(int i=0;i<items.length;i++){String h=hosts.get(i);items[i]=h+(h.equals(pageHost)?"  (الصفحة نفسها)":(lp!=null&&h.equalsIgnoreCase(lp)?"  (آخر عنصر ضغطته مطولًا)":""));}final boolean[] sel=new boolean[items.length];if(lp!=null&&!hosts.isEmpty()&&hosts.get(0).equalsIgnoreCase(lp))sel[0]=true;new AlertDialog.Builder(this).setTitle("إبلاغ عن إعلان غير مهذب").setMessage("اختر النطاقات التي ظهر منها الإعلان. سيُحجب كل نطاق تختاره من الآن. (نصيحة: اضغط مطولًا على الإعلان قبل الإبلاغ ليظهر أولًا.)").setMultiChoiceItems(items,sel,(d,which,checked)->sel[which]=checked).setPositiveButton("حجب",(d,w)->applyReport(hosts,sel,false)).setNeutralButton("حجب + مشاركة البلاغ",(d,w)->applyReport(hosts,sel,true)).setNegativeButton("إلغاء",null).show();}
    private void applyReport(java.util.List<String> hosts,boolean[] sel,boolean share){StringBuilder picked=new StringBuilder();int n=0;for(int i=0;i<sel.length;i++){if(!sel[i])continue;if(AdBlocker.addUserHost(this,hosts.get(i))){n++;if(picked.length()>0)picked.append(", ");picked.append(hosts.get(i));}}if(n==0){toast("لم يُحدَّد أي نطاق");return;}lastPress=null;toast("تم حجب "+n+" نطاق");if(share){Intent it=new Intent(Intent.ACTION_SEND);it.setType("text/plain");it.putExtra(Intent.EXTRA_TEXT,"بلاغ PassAura: إعلان غير مهذب\nالنطاقات: "+picked+"\nالصفحة: "+pageHost);startActivity(Intent.createChooser(it,"مشاركة البلاغ"));}browser.reload();}
    private void addButton(LinearLayout p,String t,View.OnClickListener l){Button b=new Button(this);b.setText(t);b.setTextSize(11);b.setOnClickListener(l);p.addView(b,new LinearLayout.LayoutParams(0,-2,1));}
    private String currentUrl(){String u=address.getText().toString().trim();if(!u.matches("(?i)^https://[^\\s/]+.*"))return null;return u;}
    private void load(){String u=currentUrl();if(u==null){toast("استخدم رابط HTTPS صحيحًا");return;}if(blockPage(Uri.parse(u)))return;browser.loadUrl(u);}
    /* No automatic snapshot any more: a site the user merely browsed cannot put its session token in
       the vault. Only the explicit «حفظ Cookies» button stores one. */
    private void save(){ensureSeal(()->saveNow());}
    private void saveNow(){String u=browser.getUrl();if(u==null||!u.startsWith("https://")){toast("افتح موقع HTTPS أولًا");return;}String c=CookieManager.getInstance().getCookie(u);try{String id=CookieVault.save(this,u,c);CookieManager.getInstance().flush();com.inthesea.passaura.widget.CookieWidgetProvider.refresh(this);status.setText("حُفظت لقطة Cookies مشفرة لهذا الموقع داخل PassAura.");toast("تم الحفظ المشفر");}catch(Exception e){toast(e.getMessage()==null?"لا توجد Cookies للحفظ":e.getMessage());}}
    private void showSaved(){ensureSeal(()->showSavedNow());}
    private void showSavedNow(){try{JSONArray a=new JSONArray(CookieVault.list(this));if(a.length()==0){toast("لا توجد Cookies محفوظة");return;}String[] labels=new String[a.length()];for(int i=0;i<a.length();i++){JSONObject x=a.getJSONObject(i);labels[i]=x.optString("host")+" · "+x.optInt("cookieCount")+" Cookie";}new AlertDialog.Builder(this).setTitle("لقطات Cookies المحفوظة").setItems(labels,(d,w)->restore(a.optJSONObject(w))).setNegativeButton("إغلاق",null).show();}catch(Exception e){toast("تعذر قراءة خزنة Cookies");}}
    private void restore(JSONObject x){if(x==null)return;String url=x.optString("url"),raw=x.optString("cookies");if(!url.startsWith("https://")){toast("رابط غير صالح");return;}CookieManager cm=CookieManager.getInstance();String[] pairs=raw.split(";\\s*");final int[] left={pairs.length};for(String pair:pairs){if(pair.trim().isEmpty())continue;cm.setCookie(url,pair.trim()+"; Path=/; Secure; SameSite=Lax",v->{if(--left[0]<=0){cm.flush();runOnUiThread(()->{browser.loadUrl(url);status.setText("تمت محاولة استعادة Cookies للموقع.");});}});}if(pairs.length==0){browser.loadUrl(url);}}
    private void clearSite(){String u=browser.getUrl();if(u==null||!u.startsWith("https://")){toast("افتح الموقع أولًا");return;}new AlertDialog.Builder(this).setTitle("حذف Cookies").setMessage("سيحاول PassAura حذف Cookies الظاهرة لهذا المضيف. قد تبقى Cookies ذات مسارات أو نطاقات خاصة؛ للحذف الكامل استخدم إعدادات تخزين الموقع في Android/WebView.").setNegativeButton("إلغاء",null).setPositiveButton("حذف",(d,w)->{String raw=CookieManager.getInstance().getCookie(u);if(raw!=null){String host=Uri.parse(u).getHost();for(String pair:raw.split(";\\s*")){int eq=pair.indexOf('=');if(eq>0){String name=pair.substring(0,eq).trim();CookieManager.getInstance().setCookie(u,name+"=; Max-Age=0; Path=/; Secure; SameSite=Lax");}}CookieManager.getInstance().flush();}status.setText("تم إرسال طلب حذف Cookies الظاهرة للمضيف الحالي.");toast("اكتملت محاولة الحذف");}).show();}
    private void clearAll(){new AlertDialog.Builder(this).setTitle("مسح جميع Cookies").setMessage("سيتم حذف جميع Cookies من متصفح PassAura الداخلي، وليس من Chrome أو التطبيقات الأخرى. لقطات النسخ المشفرة المحفوظة في Cookie Vault لن تُحذف.").setNegativeButton("إلغاء",null).setPositiveButton("مسح الكل",(d,w)->CookieManager.getInstance().removeAllCookies(ok->{CookieManager.getInstance().flush();runOnUiThread(()->{status.setText("تم مسح Cookies من المتصفح الداخلي.");toast("تم مسح Cookies");});})).show();}
    private void toast(String s){Toast.makeText(this,s,Toast.LENGTH_LONG).show();}
    @Override public void onBackPressed(){if(browser!=null&&browser.canGoBack())browser.goBack();else super.onBackPressed();}
}
