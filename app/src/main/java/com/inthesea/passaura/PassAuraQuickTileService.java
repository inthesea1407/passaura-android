package com.inthesea.passaura;

import android.content.Intent;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;

/** User-pinned Quick Settings shortcut. Never exposes vault data in the shade. */
public final class PassAuraQuickTileService extends TileService {
    @Override public void onStartListening() {
        super.onStartListening();
        Tile tile = getQsTile();
        if (tile != null) {
            tile.setLabel("PassAura · نسخ سريع");
            tile.setState(Tile.STATE_INACTIVE);
            tile.updateTile();
        }
    }
    @Override public void onClick() {
        super.onClick();
        Intent intent = new Intent(this, QuickCopyActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(android.app.PendingIntent.getActivity(
                this, 901, intent, android.app.PendingIntent.FLAG_UPDATE_CURRENT | android.app.PendingIntent.FLAG_IMMUTABLE));
        else { unlockAndRun(new Runnable() { @Override public void run() { startActivity(intent); } }); }
    }
}
