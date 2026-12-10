
package com.inthesea.passaura;
import android.content.Context;import java.io.*;import java.nio.charset.StandardCharsets;
public final class PassAuraBackup{
 public static File exportToAppExternal(Context c,String json,String password)throws Exception{
   File dir=c.getExternalFilesDir("PassAura");if(dir!=null&&!dir.exists())dir.mkdirs();
   File f=new File(dir,"PassAura-"+System.currentTimeMillis()+".pax");
   try(FileOutputStream o=new FileOutputStream(f)){o.write(PassAuraExport.encrypt(json,password));}
   return f;
 }
}
