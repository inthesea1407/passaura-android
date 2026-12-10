package com.inthesea.passaura.util;

import java.util.regex.Pattern;

/** PassAura shows no emoji anywhere: native text (notifications, toasts) that arrives from the server or the page is cleaned here. */
public final class EmojiStrip {
    private EmojiStrip() { }
    private static final Pattern EMOJI = Pattern.compile("[\\x{1F000}-\\x{1FAFF}\\x{2600}-\\x{27BF}\\x{2B00}-\\x{2BFF}\\x{FE0F}\\x{200D}]+\\s?");
    public static String clean(String s) {
        if (s == null) return null;
        return EMOJI.matcher(s).replaceAll("").trim();
    }
}
