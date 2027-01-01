package com.inthesea.passaura.autofill;

import android.content.Context;

/**
 * One place that hands out the sealed Autofill mirror, wired to the device-authentication key.
 *
 * The service, the authentication activity, the quick-copy screen and the web bridge all go through
 * here so they cannot end up with different keys or different files.
 */
public final class AutofillMirror {

    private static AutofillMirrorStore store;

    private AutofillMirror() { }

    public static synchronized AutofillMirrorStore get(Context context) {
        if (store == null) {
            store = new AutofillMirrorStore(
                    context.getApplicationContext().getFilesDir(),
                    new com.inthesea.passaura.auth.AutofillDeviceKey(context));
        }
        return store;
    }

    /** Only for tests and for "delete all data", which drops the cached instance with the files. */
    public static synchronized void reset() {
        if (store != null) store.endSession();
        store = null;
    }
}
