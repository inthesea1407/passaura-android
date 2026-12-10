package com.inthesea.passaura;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import org.json.JSONArray;
import org.json.JSONObject;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.UUID;

/** Encrypted snapshots of cookies belonging to websites visited inside PassAura's isolated browser. */
public final class CookieVault {
    private static final String ALIAS = "PassAuraCookieVault.v1";
    private static final String FILE = "passaura.cookies.enc";
    private static final String MAGIC = "PACOOK1";
    private CookieVault() {}

    private static SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null);
        if (ks.containsAlias(ALIAS)) return (SecretKey) ks.getKey(ALIAS, null);
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        kg.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        return kg.generateKey();
    }
    private static File file(Context c) { return new File(c.getFilesDir(), FILE); }
    private static JSONArray read(Context c) throws Exception {
        File f=file(c); if(!f.exists()) return new JSONArray();
        byte[] all=new byte[(int)f.length()]; try(FileInputStream in=new FileInputStream(f)){int p=0,n;while(p<all.length&&(n=in.read(all,p,all.length-p))>0)p+=n;}
        int h=MAGIC.length(); if(all.length<h+12+16 || !MAGIC.equals(new String(all,0,h,StandardCharsets.US_ASCII))) throw new Exception("ملف الكوكيز غير صالح");
        byte[] iv=java.util.Arrays.copyOfRange(all,h,h+12), ct=java.util.Arrays.copyOfRange(all,h+12,all.length);
        Cipher cp=Cipher.getInstance("AES/GCM/NoPadding"); cp.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,iv));
        return new JSONObject(new String(cp.doFinal(ct),StandardCharsets.UTF_8)).optJSONArray("items");
    }
    private static void write(Context c, JSONArray a) throws Exception {
        JSONObject root=new JSONObject(); root.put("items",a);
        Cipher cp=Cipher.getInstance("AES/GCM/NoPadding"); cp.init(Cipher.ENCRYPT_MODE,key()); byte[] iv=cp.getIV(), ct=cp.doFinal(root.toString().getBytes(StandardCharsets.UTF_8));
        File f=file(c), tmp=new File(c.getFilesDir(),FILE+".tmp");
        try(FileOutputStream out=new FileOutputStream(tmp)){out.write(MAGIC.getBytes(StandardCharsets.US_ASCII));out.write(iv);out.write(ct);out.getFD().sync();}
        if(f.exists()&&!f.delete()) throw new Exception("تعذر استبدال ملف الكوكيز"); if(!tmp.renameTo(f)) throw new Exception("تعذر حفظ ملف الكوكيز");
    }
    public static synchronized String save(Context c,String url,String cookies) throws Exception {
        if(url==null||!url.startsWith("https://")||cookies==null||cookies.trim().isEmpty()) throw new Exception("لا توجد Cookies صالحة للحفظ");
        android.net.Uri u=android.net.Uri.parse(url); String host=u.getHost(); if(host==null) throw new Exception("عنوان الموقع غير صالح");
        JSONArray a=read(c); JSONObject found=null;
        for(int i=0;i<a.length();i++){JSONObject x=a.optJSONObject(i);if(x!=null&&host.equalsIgnoreCase(x.optString("host"))){found=x;break;}}
        if(found==null){found=new JSONObject();found.put("id",UUID.randomUUID().toString());a.put(found);}
        found.put("host",host.toLowerCase(java.util.Locale.ROOT)); found.put("url","https://"+host+ (u.getPort()>0?":"+u.getPort():""));
        found.put("cookies",cookies); found.put("updatedAt",System.currentTimeMillis()); write(c,a); return found.optString("id");
    }
    public static synchronized String list(Context c) throws Exception {
        JSONArray a=read(c), out=new JSONArray(); for(int i=0;i<a.length();i++){JSONObject x=a.optJSONObject(i);if(x==null)continue;JSONObject m=new JSONObject();m.put("id",x.optString("id"));m.put("host",x.optString("host"));m.put("updatedAt",x.optLong("updatedAt"));m.put("cookieCount",x.optString("cookies").split(";\\s*").length);out.put(m);} return out.toString();
    }
    public static synchronized JSONObject get(Context c,String id) throws Exception { JSONArray a=read(c);for(int i=0;i<a.length();i++){JSONObject x=a.optJSONObject(i);if(x!=null&&id.equals(x.optString("id")))return x;}return null; }
    public static synchronized boolean delete(Context c,String id) throws Exception {JSONArray a=read(c),b=new JSONArray();boolean removed=false;for(int i=0;i<a.length();i++){JSONObject x=a.optJSONObject(i);if(x!=null&&id.equals(x.optString("id"))){removed=true;continue;}if(x!=null)b.put(x);}if(removed)write(c,b);return removed;}
    public static synchronized int count(Context c) {try{return read(c).length();}catch(Exception e){return 0;}}
}
