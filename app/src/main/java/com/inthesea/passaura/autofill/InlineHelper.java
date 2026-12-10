package com.inthesea.passaura.autofill;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.service.autofill.Dataset;
import android.service.autofill.FillRequest;
import android.service.autofill.InlinePresentation;
import android.view.autofill.AutofillId;
import android.widget.RemoteViews;
import android.widget.inline.InlinePresentationSpec;
import android.view.inputmethod.InlineSuggestionsRequest;
import androidx.autofill.inline.UiVersions;
import androidx.autofill.inline.v1.InlineSuggestionUi;
import com.inthesea.passaura.MainActivity;
import com.inthesea.passaura.R;
import java.util.List;

/**
 * Builds keyboard (IME) inline suggestions for the Autofill service.
 * Android 11+ (API 30) only. Every call degrades to "no inline suggestion"
 * (the normal dropdown still works) if the keyboard or device does not
 * support inline suggestions, or if anything throws.
 */
final class InlineHelper {
    private InlineHelper() {}

    /** Holder so the service never touches API-30 classes on older devices. */
    static final class Request {
        final List<InlinePresentationSpec> specs;
        final int max;
        Request(List<InlinePresentationSpec> specs, int max) { this.specs = specs; this.max = max; }
    }

    static Request from(FillRequest request) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return null;
        try {
            InlineSuggestionsRequest r = request.getInlineSuggestionsRequest();
            if (r == null) return null;
            List<InlinePresentationSpec> specs = r.getInlinePresentationSpecs();
            if (specs == null || specs.isEmpty()) return null;
            return new Request(specs, r.getMaxSuggestionCount());
        } catch (Throwable t) {
            return null;
        }
    }

    static Object build(Context ctx, Request req, int index, String title, String subtitle) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || req == null) return null;
        try {
            if (index >= req.max) return null;
            InlinePresentationSpec spec = req.specs.get(Math.min(index, req.specs.size() - 1));
            if (!UiVersions.getVersions(spec.getStyle()).contains(UiVersions.INLINE_UI_VERSION_1)) return null;

            PendingIntent attribution = PendingIntent.getActivity(ctx, 0,
                    new Intent(ctx, MainActivity.class),
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

            InlineSuggestionUi.Content.Builder b = InlineSuggestionUi.newContentBuilder(attribution)
                    .setContentDescription("PassAura: " + title)
                    .setTitle(title == null || title.isEmpty() ? "PassAura" : title)
                    .setStartIcon(Icon.createWithResource(ctx, R.drawable.ic_passaura_launcher));
            if (subtitle != null && !subtitle.isEmpty()) b.setSubtitle(subtitle);
            return new InlinePresentation(b.build().getSlice(), spec, false);
        } catch (Throwable t) {
            return null;
        }
    }

    /** Like setValue() but with the real value: used only when the user switched "fingerprint before autofill" off. */
    static void setValueText(Dataset.Builder ds, AutofillId id, android.view.autofill.AutofillValue value, RemoteViews dropdown, Object inlineObj) {
        InlinePresentation inline = inlineObj instanceof InlinePresentation ? (InlinePresentation) inlineObj : null;
        if (inline != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                ds.setValue(id, value, dropdown, inline);
                return;
            } catch (Throwable ignored) { /* fall back to the plain dropdown */ }
        }
        ds.setValue(id, value, dropdown);
    }

    static void setValue(Dataset.Builder ds, AutofillId id, RemoteViews dropdown, Object inlineObj) {
        InlinePresentation inline = inlineObj instanceof InlinePresentation ? (InlinePresentation) inlineObj : null;
        if (inline != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                ds.setValue(id, null, dropdown, inline);
                return;
            } catch (Throwable ignored) { /* fall back to the plain dropdown */ }
        }
        ds.setValue(id, null, dropdown);
    }
}
