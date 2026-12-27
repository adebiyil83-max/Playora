package com.playora.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.widget.RemoteViews;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;

/**
 * Shared implementation for the PLAYORA home-screen widgets (music and video).
 * Reads the current media state saved by the WebView through MainActivity.updateWidget()
 * and sends button taps to the foreground PlaybackService media session.
 */
public abstract class PlayoraWidget extends AppWidgetProvider {

    static final String PREFS = "playora_widget";

    protected abstract boolean isVideo();

    @Override
    public void onUpdate(Context context, AppWidgetManager mgr, int[] appWidgetIds) {
        for (int id : appWidgetIds) renderWidget(context, mgr, id, isVideo());
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager mgr, int id, Bundle newOptions) {
        renderWidget(context, mgr, id, isVideo());
    }

    /** Saves media state from the app and refreshes both widget types. */
    static void update(Context context, String json) {
        try {
            JSONObject o = new JSONObject(json);
            SharedPreferences sp = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            SharedPreferences.Editor ed = sp.edit();
            if (o.has("kind")) ed.putString("kind", o.optString("kind", "music"));
            if (o.has("title")) ed.putString("title", o.optString("title", ""));
            if (o.has("artist")) ed.putString("artist", o.optString("artist", ""));
            if (o.has("playing")) ed.putBoolean("playing", o.optBoolean("playing", false));
            if (o.has("hasPrev")) ed.putBoolean("hasPrev", o.optBoolean("hasPrev", false));
            if (o.has("hasNext")) ed.putBoolean("hasNext", o.optBoolean("hasNext", false));
            if (o.has("position")) ed.putFloat("position", (float) o.optDouble("position", 0));
            if (o.has("duration")) ed.putFloat("duration", (float) o.optDouble("duration", 0));
            String art = o.optString("cover", o.optString("artwork", ""));
            if (art != null && !art.isEmpty()) {
                Bitmap bmp = decodeArt(context, art);
                if (bmp != null) {
                    File f = new File(context.getFilesDir(), "widget_art.jpg");
                    FileOutputStream fos = new FileOutputStream(f);
                    bmp.compress(Bitmap.CompressFormat.JPEG, 84, fos);
                    fos.close();
                }
            }
            ed.apply();
            refreshAll(context);
        } catch (Throwable t) {
            // Never crash the app because of a widget update.
        }
    }

    static void refreshAll(Context context) {
        try {
            AppWidgetManager mgr = AppWidgetManager.getInstance(context);
            int[] music = mgr.getAppWidgetIds(new ComponentName(context, MusicWidgetProvider.class));
            for (int id : music) renderWidget(context, mgr, id, false);
            int[] video = mgr.getAppWidgetIds(new ComponentName(context, VideoWidgetProvider.class));
            for (int id : video) renderWidget(context, mgr, id, true);
        } catch (Throwable t) { /* ignore */ }
    }

    private static Bitmap decodeArt(Context context, String art) {
        try {
            if (art.startsWith("http://127.0.0.1") && art.contains("/art?u=")) {
                int i = art.indexOf("/art?u=");
                art = Uri.decode(art.substring(i + 7));
            }
            if (art.startsWith("data:image")) {
                int c = art.indexOf(',');
                if (c < 0) return null;
                byte[] b = Base64.decode(art.substring(c + 1), Base64.DEFAULT);
                return BitmapFactory.decodeByteArray(b, 0, b.length);
            }
            if (art.startsWith("content://")) {
                MediaMetadataRetriever mmr = new MediaMetadataRetriever();
                try {
                    mmr.setDataSource(context, Uri.parse(art));
                    byte[] pic = mmr.getEmbeddedPicture();
                    if (pic != null) return BitmapFactory.decodeByteArray(pic, 0, pic.length);
                } catch (Throwable t) { /* ignore */ } finally {
                    try { mmr.release(); } catch (Throwable t) { /* ignore */ }
                }
            }
        } catch (Throwable t) { /* ignore */ }
        return null;
    }

    private static PendingIntent servicePi(Context ctx, int requestCode, String action) {
        Intent i = new Intent(ctx, PlaybackService.class);
        i.setAction(action);
        return PendingIntent.getService(ctx, requestCode, i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static String fmtTime(int sec) {
        if (sec < 0) sec = 0;
        int m = sec / 60;
        int s = sec % 60;
        return m + ":" + (s < 10 ? "0" : "") + s;
    }

    static void renderWidget(Context context, AppWidgetManager mgr, int widgetId, boolean video) {
        try {
            SharedPreferences sp = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            String kind = sp.getString("kind", "");
            String title = sp.getString("title", "");
            String artist = sp.getString("artist", "");
            boolean playing = sp.getBoolean("playing", false);
            boolean hasPrev = sp.getBoolean("hasPrev", false);
            boolean hasNext = sp.getBoolean("hasNext", false);
            float position = sp.getFloat("position", 0f);
            float duration = sp.getFloat("duration", 0f);
            boolean showMine = video ? "video".equals(kind) : "music".equals(kind);
            boolean hasMedia = showMine && title != null && !title.isEmpty();

            int minW = 250, minH = 80;
            try {
                Bundle opts = mgr.getAppWidgetOptions(widgetId);
                if (opts != null) {
                    minW = opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250);
                    minH = opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 80);
                }
            } catch (Throwable t) { /* ignore */ }
            boolean expanded = minW >= 250 && minH >= 110;

            int layout;
            if (video) layout = expanded ? R.layout.widget_video_expanded : R.layout.widget_video_compact;
            else layout = expanded ? R.layout.widget_music_expanded : R.layout.widget_music_compact;
            RemoteViews views = new RemoteViews(context.getPackageName(), layout);

            if (hasMedia) {
                views.setTextViewText(R.id.widget_title, title);
                views.setTextViewText(R.id.widget_artist, artist == null || artist.isEmpty() ? (video ? "PLAYORA Video" : "PLAYORA Music") : artist);
                if (duration > 0) {
                    int pos = Math.max(0, Math.min((int) duration, (int) position));
                    int progress = Math.round((pos / duration) * 1000f);
                    views.setProgressBar(R.id.widget_progress, 1000, Math.max(0, Math.min(1000, progress)), false);
                    views.setTextViewText(R.id.widget_time, fmtTime(pos) + " / " + fmtTime((int) duration));
                } else {
                    views.setProgressBar(R.id.widget_progress, 1000, 0, false);
                    views.setTextViewText(R.id.widget_time, "");
                }
            } else {
                views.setTextViewText(R.id.widget_title, video ? "PLAYORA Video" : "PLAYORA Music");
                views.setTextViewText(R.id.widget_artist, video ? "Open PLAYORA to watch a video" : "Open PLAYORA to play music");
                views.setProgressBar(R.id.widget_progress, 1000, 0, false);
                views.setTextViewText(R.id.widget_time, "PLAYORA");
            }

            Bitmap art = null;
            try {
                File artFile = new File(context.getFilesDir(), "widget_art.jpg");
                if (artFile.exists()) art = BitmapFactory.decodeFile(artFile.getAbsolutePath());
            } catch (Throwable t) { /* ignore */ }
            if (art != null) views.setImageViewBitmap(R.id.widget_art, art);
            else views.setImageViewResource(R.id.widget_art, R.drawable.ic_widget_note);

            views.setImageViewResource(R.id.btn_play, playing ? R.drawable.ic_widget_pause : R.drawable.ic_widget_play);
            views.setInt(R.id.btn_prev, "setAlpha", hasMedia && hasPrev ? 255 : 90);
            views.setInt(R.id.btn_next, "setAlpha", hasMedia && hasNext ? 255 : 90);

            views.setOnClickPendingIntent(R.id.btn_prev, servicePi(context, 11, PlaybackService.ACTION_PREV));
            views.setOnClickPendingIntent(R.id.btn_play, servicePi(context, 12, PlaybackService.ACTION_TOGGLE));
            views.setOnClickPendingIntent(R.id.btn_next, servicePi(context, 13, PlaybackService.ACTION_NEXT));

            Intent open = new Intent(context, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent openPi = PendingIntent.getActivity(context, 10, open,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            views.setOnClickPendingIntent(R.id.widget_root, openPi);

            mgr.updateAppWidget(widgetId, views);
        } catch (Throwable t) {
            // Ignore: the launcher may have removed the widget.
        }
    }
}
