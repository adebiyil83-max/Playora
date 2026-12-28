package com.playora.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Shader;
import android.util.Base64;
import android.util.Log;
import android.widget.RemoteViews;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Shared state and drawing for the PLAYORA home-screen music and video widgets. */
public class PlayoraWidgets {

    private static final String TAG = "PLAYORA";
    private static final String PREFS = "playora_widgets";

    // The last state sent by the player. Identical updates are skipped, so a paused player
    // no longer redraws the widget and decodes artwork every two seconds.
    private static String lastMusicState = "";
    private static String lastVideoState = "";
    // Small scaled artwork bitmaps, keyed by kind, size and file date. This avoids decoding
    // the PNG file from disk for every progress update.
    private static final java.util.HashMap<String, Bitmap> artCache = new java.util.HashMap<>();

    private PlayoraWidgets() { }

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Called from the WebView bridge with the current media state. Runs on a background thread. */
    public static void update(Context ctx, String json) {
        try {
            JSONObject o = new JSONObject(json);
            String kind = o.optString("kind", "music");
            boolean video = "video".equals(kind);
            String p = video ? "video_" : "music_";
            SharedPreferences sp = prefs(ctx);
            SharedPreferences.Editor e = sp.edit();
            String title = o.optString("title", video ? "PLAYORA Video" : "PLAYORA Music");
            String artist = o.optString("artist", "PLAYORA");
            String album = o.optString("album", "");
            boolean playing = o.optBoolean("playing", false);
            long pos = Math.max(0, o.optLong("positionMs", 0));
            long dur = Math.max(0, o.optLong("durationMs", 0));
            boolean prev = o.optBoolean("hasPrev", false);
            boolean next = o.optBoolean("hasNext", false);
            String artSpec = video ? o.optString("artwork", o.optString("thumbnail", "")) : o.optString("artwork", o.optString("cover", ""));
            String lastArt = sp.getString(p + "artspec", "");
            boolean artChanged = !artSpec.equals(lastArt) || !artFile(ctx, p).exists();
            File af = artFile(ctx, p);
            String stateKey = title + '\u0001' + artist + '\u0001' + album + '\u0001' + playing + '\u0001'
                    + pos + '\u0001' + dur + '\u0001' + prev + '\u0001' + next + '\u0001' + artSpec + '\u0001'
                    + (artChanged ? "new" : (af.exists() ? af.lastModified() : 0));
            // Nothing visible changed: do not write prefs or redraw the widget.
            if (!artChanged && (video ? stateKey.equals(lastVideoState) : stateKey.equals(lastMusicState))) return;
            e.putString(p + "title", title);
            e.putString(p + "artist", artist);
            e.putString(p + "album", album);
            e.putBoolean(p + "playing", playing);
            e.putLong(p + "pos", pos);
            e.putLong(p + "dur", dur);
            e.putBoolean(p + "prev", prev);
            e.putBoolean(p + "next", next);
            e.putLong(p + "updated", System.currentTimeMillis());
            if (artChanged) e.putString(p + "artspec", artSpec);
            e.apply();
            if (artChanged) {
                Bitmap bmp = loadArtwork(ctx, artSpec, video);
                saveArt(ctx, p, bmp);
            }
            if (video) lastVideoState = stateKey; else lastMusicState = stateKey;
            buildWidgets(ctx, kind);
        } catch (Throwable t) {
            Log.w(TAG, "widget update failed: " + t.getMessage());
        }
    }

    private static File artFile(Context ctx, String prefix) {
        return new File(ctx.getFilesDir(), "widget_" + prefix + "art.png");
    }

    private static void saveArt(Context ctx, String prefix, Bitmap bmp) {
        if (bmp == null) return;
        try {
            File f = artFile(ctx, prefix);
            FileOutputStream out = new FileOutputStream(f);
            bmp.compress(Bitmap.CompressFormat.PNG, 90, out);
            out.close();
            bmp.recycle();
        } catch (Throwable t) {
            Log.w(TAG, "widget artwork save failed", t);
        }
    }

    private static Bitmap loadArtwork(Context ctx, String spec, boolean video) {
        try {
            byte[] bytes = null;
            if (spec != null && spec.startsWith("data:image/") && !spec.startsWith("data:image/svg")) {
                int comma = spec.indexOf(',');
                if (comma > 0) bytes = Base64.decode(spec.substring(comma + 1), Base64.DEFAULT);
            } else if (spec != null && (spec.startsWith("http://") || spec.startsWith("https://"))) {
                HttpURLConnection conn = (HttpURLConnection) new URL(spec).openConnection();
                conn.setConnectTimeout(6000);
                conn.setReadTimeout(6000);
                conn.setInstanceFollowRedirects(true);
                conn.setRequestProperty("User-Agent", "PLAYORA v4.3.0");
                try {
                    if (conn.getResponseCode() >= 200 && conn.getResponseCode() < 300) {
                        InputStream in = conn.getInputStream();
                        ByteArrayOutputStream bos = new ByteArrayOutputStream();
                        byte[] buf = new byte[8192];
                        int n;
                        while ((n = in.read(buf)) > 0 && bos.size() < 1500000) bos.write(buf, 0, n);
                        in.close();
                        bytes = bos.toByteArray();
                    }
                } finally {
                    conn.disconnect();
                }
            }
            if (bytes != null) {
                BitmapFactory.Options o = new BitmapFactory.Options();
                o.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(bytes, 0, bytes.length, o);
                int max = Math.max(o.outWidth, o.outHeight);
                int sample = 1;
                while (max / sample > 512) sample *= 2;
                BitmapFactory.Options o2 = new BitmapFactory.Options();
                o2.inSampleSize = sample;
                Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, o2);
                if (bmp != null) return bmp;
            }
        } catch (Throwable t) {
            Log.w(TAG, "widget artwork load failed: " + t.getMessage());
        }
        return defaultArtwork(video);
    }

    /** The PLAYORA default artwork: purple to neon-magenta gradient with a vinyl record. */
    private static Bitmap defaultArtwork(boolean video) {
        int size = video ? 384 : 300;
        Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setShader(new LinearGradient(0, 0, size, size, new int[]{0xFF07140F, 0xFF15803D, 0xFF22C55E}, null, Shader.TileMode.CLAMP));
        c.drawRect(0, 0, size, size, p);
        if (video) {
            p.setShader(null);
            p.setColor(0x66000000);
            c.drawRect(0, size * 0.72f, size, size, p);
            p.setColor(0xFFFFFFFF);
            float cx = size / 2f, cy = size / 2f, r = size * 0.13f;
            android.graphics.Path tri = new android.graphics.Path();
            tri.moveTo(cx - r * 0.55f, cy - r);
            tri.lineTo(cx - r * 0.55f, cy + r);
            tri.lineTo(cx + r, cy);
            tri.close();
            c.drawPath(tri, p);
        } else {
            p.setShader(null);
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(size * 0.035f);
            p.setColor(0x40FFFFFF);
            c.drawCircle(size / 2f, size / 2f, size * 0.36f, p);
            p.setStrokeWidth(size * 0.008f);
            c.drawCircle(size / 2f, size / 2f, size * 0.28f, p);
            c.drawCircle(size / 2f, size / 2f, size * 0.20f, p);
            p.setStyle(Paint.Style.FILL);
            p.setColor(0xFF04130B);
            c.drawCircle(size / 2f, size / 2f, size * 0.13f, p);
            p.setColor(0xFFA3E635);
            c.drawCircle(size / 2f, size / 2f, size * 0.035f, p);
        }
        return bmp;
    }

    private static Bitmap scaledArt(Context ctx, String prefix, int w, int h) {
        try {
            File f = artFile(ctx, prefix);
            if (!f.exists()) return null;
            String key = prefix + '|' + w + 'x' + h + '|' + f.lastModified() + '|' + f.length();
            Bitmap cached = artCache.get(key);
            if (cached != null && !cached.isRecycled()) return cached;
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(f.getAbsolutePath(), o);
            int sample = 1;
            while (o.outWidth / sample > w * 2 || o.outHeight / sample > h * 2) sample *= 2;
            BitmapFactory.Options o2 = new BitmapFactory.Options();
            o2.inSampleSize = sample;
            Bitmap b = BitmapFactory.decodeFile(f.getAbsolutePath(), o2);
            if (b == null) return null;
            // Crop-scale to a small bitmap so the widget binder stays small.
            Bitmap out = Bitmap.createScaledBitmap(b, w, h, true);
            if (out != b) b.recycle();
            // Keep only the newest bitmap for this kind and size.
            String base = prefix + '|' + w + 'x' + h + '|';
            java.util.Iterator<java.util.Map.Entry<String, Bitmap>> it = artCache.entrySet().iterator();
            while (it.hasNext()) {
                java.util.Map.Entry<String, Bitmap> e = it.next();
                if (e.getKey().startsWith(base)) { it.remove(); }
            }
            if (artCache.size() > 8) artCache.clear();
            artCache.put(key, out);
            return out;
        } catch (Throwable t) {
            return null;
        }
    }

    public static void buildWidgets(Context ctx, String kind) {
        try {
            AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
            boolean video = "video".equals(kind);
            ComponentName cn = new ComponentName(ctx, video ? VideoWidgetProvider.class : MusicWidgetProvider.class);
            int[] ids = mgr.getAppWidgetIds(cn);
            for (int id : ids) {
                RemoteViews rv = video ? buildVideo(ctx, mgr, id) : buildMusic(ctx, mgr, id);
                if (rv != null) mgr.updateAppWidget(id, rv);
            }
        } catch (Throwable t) {
            Log.w(TAG, "widget build failed: " + t.getMessage());
        }
    }

    private static String fmt(long ms) {
        if (ms < 0) ms = 0;
        long total = ms / 1000;
        long m = total / 60;
        long s = total % 60;
        if (m >= 60) {
            long h = m / 60;
            m = m % 60;
            return h + ":" + String.format("%02d:%02d", m, s);
        }
        return m + ":" + String.format("%02d", s);
    }

    private static PendingIntent actionIntent(Context ctx, Class<?> cls, String action, int code) {
        Intent i = new Intent(ctx, cls);
        i.setAction(action);
        return PendingIntent.getBroadcast(ctx, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent openIntent(Context ctx, int code) {
        Intent i = new Intent(ctx, MainActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(ctx, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static RemoteViews buildMusic(Context ctx, AppWidgetManager mgr, int widgetId) {
        SharedPreferences sp = prefs(ctx);
        int minW = 250;
        try {
            minW = mgr.getAppWidgetOptions(widgetId).getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250);
        } catch (Throwable t) { /* default to expanded */ }
        boolean compact = minW < 250;
        RemoteViews rv = new RemoteViews(ctx.getPackageName(), compact ? R.layout.widget_music_compact : R.layout.widget_music_expanded);
        String title = sp.getString("music_title", "PLAYORA Music");
        String artist = sp.getString("music_artist", "Start a song in PLAYORA");
        boolean playing = sp.getBoolean("music_playing", false);
        long pos = sp.getLong("music_pos", 0);
        long dur = sp.getLong("music_dur", 0);
        boolean hasPrev = sp.getBoolean("music_prev", false);
        boolean hasNext = sp.getBoolean("music_next", false);
        rv.setTextViewText(R.id.widget_title, title);
        rv.setTextViewText(R.id.widget_artist, artist);
        rv.setImageViewResource(R.id.widget_play, playing ? R.drawable.ic_w_pause : R.drawable.ic_w_play);
        Bitmap art = scaledArt(ctx, "music_", compact ? 110 : 260, compact ? 110 : 260);
        if (art != null) rv.setImageViewBitmap(R.id.widget_art, art);
        if (!compact) {
            rv.setProgressBar(R.id.widget_progress, 1000, dur > 0 ? (int) Math.min(1000, Math.round(pos * 1000.0 / dur)) : 0, false);
            rv.setTextViewText(R.id.widget_time, fmt(pos));
            rv.setTextViewText(R.id.widget_duration, fmt(dur));
        }
        rv.setOnClickPendingIntent(R.id.widget_prev, actionIntent(ctx, MusicWidgetProvider.class, MusicWidgetProvider.ACTION_PREV, 11));
        rv.setOnClickPendingIntent(R.id.widget_play, actionIntent(ctx, MusicWidgetProvider.class, MusicWidgetProvider.ACTION_TOGGLE, 12));
        rv.setOnClickPendingIntent(R.id.widget_next, actionIntent(ctx, MusicWidgetProvider.class, MusicWidgetProvider.ACTION_NEXT, 13));
        rv.setOnClickPendingIntent(R.id.widget_art, openIntent(ctx, 14));
        rv.setOnClickPendingIntent(R.id.widget_title, openIntent(ctx, 15));
        if (hasPrev && hasNext) { /* buttons always shown; the app decides if a track exists */ }
        return rv;
    }

    private static RemoteViews buildVideo(Context ctx, AppWidgetManager mgr, int widgetId) {
        SharedPreferences sp = prefs(ctx);
        RemoteViews rv = new RemoteViews(ctx.getPackageName(), R.layout.widget_video);
        String title = sp.getString("video_title", "PLAYORA Video");
        String artist = sp.getString("video_artist", "Start a video in PLAYORA");
        boolean playing = sp.getBoolean("video_playing", false);
        long pos = sp.getLong("video_pos", 0);
        long dur = sp.getLong("video_dur", 0);
        rv.setTextViewText(R.id.widget_title, title);
        rv.setTextViewText(R.id.widget_artist, artist);
        rv.setImageViewResource(R.id.widget_play, playing ? R.drawable.ic_w_pause : R.drawable.ic_w_play);
        rv.setProgressBar(R.id.widget_progress, 1000, dur > 0 ? (int) Math.min(1000, Math.round(pos * 1000.0 / dur)) : 0, false);
        rv.setTextViewText(R.id.widget_time, fmt(pos));
        rv.setTextViewText(R.id.widget_duration, fmt(dur));
        Bitmap art = scaledArt(ctx, "video_", 336, 216);
        if (art != null) rv.setImageViewBitmap(R.id.widget_art, art);
        rv.setOnClickPendingIntent(R.id.widget_prev, actionIntent(ctx, VideoWidgetProvider.class, VideoWidgetProvider.ACTION_PREV, 21));
        rv.setOnClickPendingIntent(R.id.widget_play, actionIntent(ctx, VideoWidgetProvider.class, VideoWidgetProvider.ACTION_TOGGLE, 22));
        rv.setOnClickPendingIntent(R.id.widget_next, actionIntent(ctx, VideoWidgetProvider.class, VideoWidgetProvider.ACTION_NEXT, 23));
        rv.setOnClickPendingIntent(R.id.widget_art, openIntent(ctx, 24));
        rv.setOnClickPendingIntent(R.id.widget_title, openIntent(ctx, 25));
        return rv;
    }

    /** Sends a widget button press to the active PLAYORA media session. */
    public static void dispatch(String action) {
        try { MainActivity.dispatchMediaAction(action); } catch (Throwable t) { Log.w(TAG, "widget dispatch failed", t); }
    }
}
