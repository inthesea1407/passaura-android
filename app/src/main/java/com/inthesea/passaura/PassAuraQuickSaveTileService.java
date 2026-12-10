package com.inthesea.passaura;

import android.content.Intent;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;

/**
 * Quick Settings tile "PassAura · حفظ سريع": opens the quick-save dialog on top of whatever app is open
 * (Spotify, a game, a browser...) to detect the app/site and save its login. For apps that never trigger Android's own
 * "Save password" prompt. Never shows vault data in the shade.
 */
public final class PassAuraQuickSaveTileService extends TileService {
    @Override public void onStartListening() {
        super.onStartListening();
        Tile tile = getQsTile();
        if (tile != null) {
            tile.setLabel("PassAura · حفظ سريع");
            tile.setState(Tile.STATE_INACTIVE);
            tile.updateTile();
        }
    }

    @Override public void onClick() {
        super.onClick();
        final Intent intent = new Intent(this, QuickSaveActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NO_ANIMATION);
        if (Build.VERSION.SDK_INT >= 34) {
            startActivityAndCollapse(android.app.PendingIntent.getActivity(this, 902, intent,
                    android.app.PendingIntent.FLAG_UPDATE_CURRENT | android.app.PendingIntent.FLAG_IMMUTABLE));
        } else {
            unlockAndRun(new Runnable() { @Override public void run() { startActivity(intent); } });
        }
    }
}
