package com.playora.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;
import android.util.Base64;
import android.util.Log;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Foreground media playback service for PLAYORA.
 * Owns one MediaSession for music and video: notification controls, lock screen,
 * headset and Bluetooth buttons, progress and seeking. The WebView player receives
 * commands through MainActivity.dispatchMediaAction().
 */
public class PlaybackService extends Service {

    private static final String TAG = "PLAYORA";
    public static final String ACTION_UPDATE = "com.playora.app.PLAYBACK_UPDATE";
    public static final String ACTION_UPDATE_FULL = "com.playora.app.PLAYBACK_UPDATE_FULL";
    public static final String ACTION_TOGGLE = "com.playora.app.PLAYBACK_TOGGLE";
    public static final String ACTION_PREV = "com.playora.app.PLAYBACK_PREV";
    public static final String ACTION_NEXT = "com.playora.app.PLAYBACK_NEXT";
    public static final String ACTION_STOP = "com.playora.app.PLAYBACK_STOP";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_ARTIST = "artist";
    public static final String EXTRA_ALBUM = "album";
    public static final String EXTRA_ARTWORK = "artwork";
    public static final String EXTRA_PLAYING = "playing";
    public static final String EXTRA_HAS_PREV = "hasPrev";
    public static final String EXTRA_HAS_NEXT = "hasNext";
    public static final String EXTRA_POSITION_MS = "positionMs";
    public static final String EXTRA_DURATION_MS = "durationMs";
    public static final String EXTRA_IS_VIDEO = "isVideo";

    private static final String CHANNEL_ID = "playora_playback";
    private static final int NOTIF_ID = 4101;

    public static volatile boolean running = false;

    private MediaSession session;
    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;
    private boolean playing = false;
    private boolean hasPrev = false;
    private boolean hasNext = false;
    private boolean inForeground = false;
    private boolean isVideo = false;
    private String title = "PLAYORA";
    private String artist = "";
    private String album = "";
    private String artworkUrl = "";
    private long positionMs = 0;
    private long durationMs = 0;
    private Bitmap artworkBitmap = null;
    private String artworkBitmapKey = "";
    private final ExecutorService artPool = Executors.newSingleThreadExecutor();

    @Override
    public void onCreate() {
        super.onCreate();
        running = true;
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        session = new MediaSession(this, "PLAYORA");
        session.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                sendAction("play");
            }

            @Override
            public void onPause() {
                sendAction("pause");
            }

            @Override
            public void onSkipToNext() {
                if (hasNext) sendAction("next");
            }

            @Override
            public void onSkipToPrevious() {
                if (hasPrev) sendAction("prev");
            }

            @Override
            public void onSeekTo(long pos) {
                sendAction("seek:" + Math.max(0, pos));
            }

            @Override
            public void onStop() {
                sendAction("pause");
                stopSelf();
            }
        });
        createChannel();
    }

    private void sendAction(String action) {
        MainActivity.dispatchMediaAction(action);
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            try {
                NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "Media playback", NotificationManager.IMPORTANCE_LOW);
                ch.setShowBadge(false);
                ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                ch.setDescription("Playback controls for PLAYORA music and videos");
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) nm.createNotificationChannel(ch);
            } catch (Throwable t) {
                Log.w(TAG, "notification channel failed", t);
            }
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        try {
            if (intent != null) {
                String action = intent.getAction();
                if (ACTION_STOP.equals(action)) {
                    abandonFocus();
                    stopForegroundCompat();
                    stopSelf();
                    return START_NOT_STICKY;
                }
                if (ACTION_TOGGLE.equals(action)) {
                    sendAction(playing ? "pause" : "play");
                } else if (ACTION_PREV.equals(action)) {
                    if (hasPrev) sendAction("prev");
                } else if (ACTION_NEXT.equals(action)) {
                    if (hasNext) sendAction("next");
                } else if (ACTION_UPDATE.equals(action)) {
                    if (intent.hasExtra(EXTRA_TITLE)) {
                        String t = intent.getStringExtra(EXTRA_TITLE);
                        if (t != null && !t.isEmpty()) title = t;
                    }
                    if (intent.hasExtra(EXTRA_PLAYING)) playing = intent.getBooleanExtra(EXTRA_PLAYING, playing);
                    if (intent.hasExtra(EXTRA_HAS_PREV)) hasPrev = intent.getBooleanExtra(EXTRA_HAS_PREV, hasPrev);
                    if (intent.hasExtra(EXTRA_HAS_NEXT)) hasNext = intent.getBooleanExtra(EXTRA_HAS_NEXT, hasNext);
                    applyState();
                } else if (ACTION_UPDATE_FULL.equals(action)) {
                    if (intent.hasExtra(EXTRA_TITLE)) title = safe(intent.getStringExtra(EXTRA_TITLE), title);
                    if (intent.hasExtra(EXTRA_ARTIST)) artist = safe(intent.getStringExtra(EXTRA_ARTIST), "");
                    if (intent.hasExtra(EXTRA_ALBUM)) album = safe(intent.getStringExtra(EXTRA_ALBUM), "");
                    if (intent.hasExtra(EXTRA_ARTWORK)) artworkUrl = safe(intent.getStringExtra(EXTRA_ARTWORK), "");
                    if (intent.hasExtra(EXTRA_PLAYING)) playing = intent.getBooleanExtra(EXTRA_PLAYING, playing);
                    if (intent.hasExtra(EXTRA_HAS_PREV)) hasPrev = intent.getBooleanExtra(EXTRA_HAS_PREV, hasPrev);
                    if (intent.hasExtra(EXTRA_HAS_NEXT)) hasNext = intent.getBooleanExtra(EXTRA_HAS_NEXT, hasNext);
                    if (intent.hasExtra(EXTRA_POSITION_MS)) positionMs = Math.max(0, intent.getLongExtra(EXTRA_POSITION_MS, positionMs));
                    if (intent.hasExtra(EXTRA_DURATION_MS)) durationMs = Math.max(0, intent.getLongExtra(EXTRA_DURATION_MS, durationMs));
                    if (intent.hasExtra(EXTRA_IS_VIDEO)) isVideo = intent.getBooleanExtra(EXTRA_IS_VIDEO, isVideo);
                    applyState();
                    ensureArtwork(artworkUrl);
                }
            }
        } catch (Throwable t) {
            Log.e(TAG, "playback service command failed", t);
        }
        return START_STICKY;
    }

    private static String safe(String v, String fallback) {
        return v == null ? fallback : v;
    }

    private void applyState() {
        if (playing) requestFocus(); else abandonFocus();
        updateSession();
        Notification n = buildNotification();
        if (!inForeground) {
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIF_ID, n);
            }
            inForeground = true;
        } else {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIF_ID, n);
        }
    }

    private void ensureArtwork(String url) {
        if (url == null || url.isEmpty()) {
            artworkBitmap = null;
            artworkBitmapKey = "";
            return;
        }
        if (url.equals(artworkBitmapKey)) return;
        artworkBitmapKey = url;
        final String target = url;
        artPool.execute(() -> {
            Bitmap bmp = decodeArtwork(target);
            runOnMain(() -> {
                if (target.equals(artworkBitmapKey)) {
                    artworkBitmap = bmp;
                    updateSession();
                    if (inForeground) {
                        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                        if (nm != null) nm.notify(NOTIF_ID, buildNotification());
                    }
                }
            });
        });
    }

    private void runOnMain(Runnable r) {
        try { new android.os.Handler(getMainLooper()).post(r); } catch (Throwable t) { r.run(); }
    }

    private Bitmap decodeArtwork(String url) {
        try {
            byte[] bytes = null;
            if (url.startsWith("data:image/")) {
                int comma = url.indexOf(',');
                if (comma > 0) bytes = Base64.decode(url.substring(comma + 1), Base64.DEFAULT);
            } else if (url.startsWith("http://") || url.startsWith("https://")) {
                HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
                conn.setConnectTimeout(8000);
                conn.setReadTimeout(8000);
                conn.setInstanceFollowRedirects(true);
                conn.setRequestProperty("User-Agent", "PLAYORA v4.2.0");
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
            if (bytes == null) return null;
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(bytes, 0, bytes.length, o);
            int sample = 1;
            int max = Math.max(o.outWidth, o.outHeight);
            while (max / sample > 512) sample *= 2;
            BitmapFactory.Options o2 = new BitmapFactory.Options();
            o2.inSampleSize = sample;
            return BitmapFactory.decodeByteArray(bytes, 0, bytes.length, o2);
        } catch (Throwable t) {
            return null;
        }
    }

    private void requestFocus() {
        try {
            if (audioManager == null) return;
            if (Build.VERSION.SDK_INT >= 26) {
                if (focusRequest == null) {
                    focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                            .setAudioAttributes(new AudioAttributes.Builder()
                                    .setUsage(AudioAttributes.USAGE_MEDIA)
                                    .setContentType(isVideo ? AudioAttributes.CONTENT_TYPE_MOVIE : AudioAttributes.CONTENT_TYPE_MUSIC)
                                    .build())
                            .setOnAudioFocusChangeListener(this::onFocusChange)
                            .setWillPauseWhenDucked(false)
                            .build();
                }
                audioManager.requestAudioFocus(focusRequest);
            } else {
                audioManager.requestAudioFocus(this::onFocusChange, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN);
            }
        } catch (Throwable t) {
            Log.w(TAG, "audio focus request failed", t);
        }
    }

    private void abandonFocus() {
        try {
            if (audioManager == null) return;
            if (Build.VERSION.SDK_INT >= 26) {
                if (focusRequest != null) audioManager.abandonAudioFocusRequest(focusRequest);
            } else {
                audioManager.abandonAudioFocus(this::onFocusChange);
            }
        } catch (Throwable t) {
            Log.w(TAG, "audio focus abandon failed", t);
        }
    }

    private void onFocusChange(int change) {
        Log.i(TAG, "audio focus change=" + change);
        if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            if (playing) sendAction("pause");
        }
    }

    private void updateSession() {
        if (session == null) return;
        try {
            MediaMetadata.Builder md = new MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE, title == null || title.isEmpty() ? "PLAYORA" : title)
                    .putString(MediaMetadata.METADATA_KEY_ARTIST, artist == null || artist.isEmpty() ? "PLAYORA" : artist)
                    .putString(MediaMetadata.METADATA_KEY_ALBUM, album == null ? "" : album)
                    .putLong(MediaMetadata.METADATA_KEY_DURATION, durationMs);
            if (artworkBitmap != null) md.putBitmap(MediaMetadata.METADATA_KEY_ART, artworkBitmap);
            session.setMetadata(md.build());
            long actions = PlaybackState.ACTION_PLAY
                    | PlaybackState.ACTION_PAUSE
                    | PlaybackState.ACTION_PLAY_PAUSE
                    | PlaybackState.ACTION_STOP
                    | PlaybackState.ACTION_SEEK_TO;
            if (hasNext) actions |= PlaybackState.ACTION_SKIP_TO_NEXT;
            if (hasPrev) actions |= PlaybackState.ACTION_SKIP_TO_PREVIOUS;
            PlaybackState.Builder sb = new PlaybackState.Builder()
                    .setActions(actions)
                    .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                            durationMs > 0 ? Math.min(positionMs, durationMs) : positionMs, playing ? 1f : 0f);
            session.setPlaybackState(sb.build());
            session.setActive(true);
        } catch (Throwable t) {
            Log.w(TAG, "media session update failed", t);
        }
    }

    private PendingIntent serviceIntent(int requestCode, String action) {
        Intent i = new Intent(this, PlaybackService.class);
        i.setAction(action);
        return PendingIntent.getService(this, requestCode, i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private Notification buildNotification() {
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentPi = PendingIntent.getActivity(this, 0, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) b = new Notification.Builder(this, CHANNEL_ID);
        else b = new Notification.Builder(this);

        String subtitle = artist != null && !artist.isEmpty() ? artist : (isVideo ? "PLAYORA Video" : "PLAYORA");
        b.setSmallIcon(R.drawable.ic_stat_playora)
                .setContentTitle(title == null || title.isEmpty() ? "PLAYORA" : title)
                .setContentText(subtitle)
                .setContentIntent(contentPi)
                .setOngoing(playing)
                .setOnlyAlertOnce(true)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setCategory(Notification.CATEGORY_TRANSPORT)
                .setShowWhen(false);
        if (Build.VERSION.SDK_INT >= 21) {
            b.setColor(0xFF7C3AED);
            if (artworkBitmap != null) b.setLargeIcon(artworkBitmap);
        }
        if (durationMs > 0) {
            b.setProgress((int) Math.min(Integer.MAX_VALUE, durationMs), (int) Math.min(Integer.MAX_VALUE, Math.max(0, positionMs)), false);
        }

        Notification.Action prev = new Notification.Action.Builder(
                Icon.createWithResource(this, android.R.drawable.ic_media_previous), "Previous",
                serviceIntent(1, ACTION_PREV)).build();
        Notification.Action toggle = new Notification.Action.Builder(
                Icon.createWithResource(this, playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play),
                playing ? "Pause" : "Play", serviceIntent(2, ACTION_TOGGLE)).build();
        Notification.Action next = new Notification.Action.Builder(
                Icon.createWithResource(this, android.R.drawable.ic_media_next), "Next",
                serviceIntent(3, ACTION_NEXT)).build();

        b.addAction(prev);
        b.addAction(toggle);
        b.addAction(next);
        try {
            b.setStyle(new Notification.MediaStyle()
                    .setMediaSession(session != null ? session.getSessionToken() : null)
                    .setShowActionsInCompactView(0, 1, 2));
        } catch (Throwable t) {
            Log.w(TAG, "media style failed", t);
        }
        return b.build();
    }

    private void stopForegroundCompat() {
        try {
            inForeground = false;
            stopForeground(STOP_FOREGROUND_REMOVE);
        } catch (Throwable t) {
            Log.w(TAG, "stopForeground failed", t);
        }
    }

    @Override
    public void onDestroy() {
        running = false;
        try { abandonFocus(); } catch (Throwable t) { }
        try { if (session != null) { session.setActive(false); session.release(); } } catch (Throwable t) { }
        session = null;
        try { stopForegroundCompat(); } catch (Throwable t) { }
        try { artPool.shutdownNow(); } catch (Throwable t) { }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
