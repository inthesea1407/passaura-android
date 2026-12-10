package com.inthesea.passaura.export;

import java.util.List;

public final class PassAuraCsv {
    private PassAuraCsv() {}

    public static String escape(String s) {
        if (s == null) return "";
        return "\"" + s.replace("\"", "\"\"") + "\"";
    }

    public static String buildPlainCsv(List<String[]> rows) {
        StringBuilder b = new StringBuilder("title,domain,username,password,package\n");
        for (String[] r : rows) {
            for (int i = 0; i < 5; i++) {
                if (i > 0) b.append(',');
                b.append(escape(i < r.length ? r[i] : ""));
            }
            b.append('\n');
        }
        return b.toString();
    }
}
