package android.content;

import android.content.res.Resources;

/** Test-only shim: AppCatalogNative needs getApplicationContext() + getResources(). */
public abstract class Context {
    public static final int MODE_PRIVATE = 0;

    public Context getApplicationContext() { return this; }

    public Resources getResources() { return new Resources(); }
}
