package com.playora.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

/** PLAYORA Music home-screen widget (compact and expanded layouts). */
public class MusicWidgetProvider extends AppWidgetProvider {

    public static final String ACTION_PREV = "com.playora.app.WIDGET_MUSIC_PREV";
    public static final String ACTION_TOGGLE = "com.playora.app.WIDGET_MUSIC_TOGGLE";
    public static final String ACTION_NEXT = "com.playora.app.WIDGET_MUSIC_NEXT";

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        PlayoraWidgets.buildWidgets(context, "music");
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager appWidgetManager, int appWidgetId, android.os.Bundle newOptions) {
        PlayoraWidgets.buildWidgets(context, "music");
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        String action = intent != null ? intent.getAction() : null;
        if (action == null) return;
        if (ACTION_PREV.equals(action)) {
            PlayoraWidgets.dispatch("prev");
        } else if (ACTION_NEXT.equals(action)) {
            PlayoraWidgets.dispatch("next");
        } else if (ACTION_TOGGLE.equals(action)) {
            SharedPreferences sp = context.getSharedPreferences("playora_widgets", Context.MODE_PRIVATE);
            boolean playing = sp.getBoolean("music_playing", false);
            PlayoraWidgets.dispatch(playing ? "pause" : "play");
        }
    }
}
