package android.content.res;

import java.io.InputStream;

/** Test-only shim: there is no res/raw/app_catalog on a plain JVM, so the catalog loads empty. */
public class Resources {
    public InputStream openRawResource(int id) {
        throw new UnsupportedOperationException("test shim: no packaged resources");
    }
}
