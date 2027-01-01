
package com.inthesea.passaura;

import android.content.Context;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

public final class PassAuraExport {
    private static final byte[] MAGIC="PAURA-EXPORT-1".getBytes(StandardCharsets.US_ASCII);
    public static byte[] encrypt(String json,String password)throws Exception{
        byte[] salt=new byte[16],iv=new byte[12];new SecureRandom().nextBytes(salt);new SecureRandom().nextBytes(iv);
        javax.crypto.SecretKeyFactory f=javax.crypto.SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256");
        SecretKey k=f.generateSecret(new javax.crypto.spec.PBEKeySpec(password.toCharArray(),salt,210000,256));
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.ENCRYPT_MODE,new SecretKeySpec(k.getEncoded(),"AES"),new GCMParameterSpec(128,iv));
        byte[] ct=c.doFinal(json.getBytes(StandardCharsets.UTF_8));
        ByteArrayOutputStream o=new ByteArrayOutputStream();o.write(MAGIC);o.write(salt);o.write(iv);o.write(ct);return o.toByteArray();
    }
    public static String decrypt(byte[] all,String password)throws Exception{
        if(all.length<42)throw new SecurityException("Invalid export");
        for(int i=0;i<MAGIC.length;i++)if(all[i]!=MAGIC[i])throw new SecurityException("Not a PassAura export file");
        byte[] salt=java.util.Arrays.copyOfRange(all,MAGIC.length,MAGIC.length+16);
        byte[] iv=java.util.Arrays.copyOfRange(all,MAGIC.length+16,MAGIC.length+28);
        byte[] ct=java.util.Arrays.copyOfRange(all,MAGIC.length+28,all.length);
        javax.crypto.SecretKeyFactory f=javax.crypto.SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256");
        SecretKey k=f.generateSecret(new javax.crypto.spec.PBEKeySpec(password.toCharArray(),salt,210000,256));
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.DECRYPT_MODE,new SecretKeySpec(k.getEncoded(),"AES"),new GCMParameterSpec(128,iv));
        return new String(c.doFinal(ct),StandardCharsets.UTF_8);
    }
}
