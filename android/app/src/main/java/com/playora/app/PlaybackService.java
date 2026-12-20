package com.playora.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.drawable.Icon;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;

/**
 * Foreground media playback service for PLAYORA Background Play.
 * It owns a MediaSession (notification, lock screen, headset and Bluetooth controls),
 * requests and handles audio focus, and sends play/pause/next/previous commands back
 * to the WebView player through MainActivity.dispatchMediaAction().
 */
public class PlaybackService extends Service {

    private static final String TAG = "PLAYORA";
    public static final String ACTION_UPDATE = "com.playora.app.PLAYBACK_UPDATE";
    public static final String ACTION_TOGGLE = "com.playora.app.PLAYBACK_TOGGLE";
    public static final String ACTION_PREV = "com.playora.app.PLAYBACK_PREV";
    public static final String ACTION_NEXT = "com.playora.app.PLAYBACK_NEXT";
    public static final String ACTION_STOP = "com.playora.app.PLAYBACK_STOP";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_PLAYING = "playing";
    public static final String EXTRA_HAS_PREV = "hasPrev";
    public static final String EXTRA_HAS_NEXT = "hasNext";

    private static final String CHANNEL_ID = "playora_playback";
    private static final int NOTIF_ID = 4101;

    private MediaSession session;
    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;
    private boolean playing = false;
    private boolean hasPrev = false;
    private boolean hasNext = false;
    private boolean inForeground = false;
    private String title = "PLAYORA";

    @Override
    public void onCreate() {
        super.onCreate();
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
                NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "Background play", NotificationManager.IMPORTANCE_LOW);
                ch.setShowBadge(false);
                ch.setDescription("Playback controls for PLAYORA Background Play");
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
                    String t = intent.getStringExtra(EXTRA_TITLE);
                    if (t != null && !t.isEmpty()) title = t;
                    playing = intent.getBooleanExtra(EXTRA_PLAYING, playing);
                    hasPrev = intent.getBooleanExtra(EXTRA_HAS_PREV, hasPrev);
                    hasNext = intent.getBooleanExtra(EXTRA_HAS_NEXT, hasNext);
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
            }
        } catch (Throwable t) {
            Log.e(TAG, "playback service command failed", t);
        }
        return START_STICKY;
    }

    private void requestFocus() {
        try {
            if (audioManager == null) return;
            if (Build.VERSION.SDK_INT >= 26) {
                if (focusRequest == null) {
                    focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                            .setAudioAttributes(new AudioAttributes.Builder()
                                    .setUsage(AudioAttributes.USAGE_MEDIA)
                                    .setContentType(AudioAttributes.CONTENT_TYPE_MOVIE)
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
            MediaMetadata md = new MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                    .putString(MediaMetadata.METADATA_KEY_ARTIST, "PLAYORA")
                    .build();
            session.setMetadata(md);
            PlaybackState state = new PlaybackState.Builder()
                    .setActions(PlaybackState.ACTION_PLAY
                            | PlaybackState.ACTION_PAUSE
                            | PlaybackState.ACTION_PLAY_PAUSE
                            | PlaybackState.ACTION_SKIP_TO_NEXT
                            | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                            | PlaybackState.ACTION_STOP)
                    .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                            PlaybackState.PLAYBACK_POSITION_UNKNOWN, playing ? 1f : 0f)
                    .build();
            session.setPlaybackState(state);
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

        b.setSmallIcon(R.drawable.ic_stat_playora)
                .setContentTitle(title)
                .setContentText(playing ? "Playing in background" : "Paused")
                .setContentIntent(contentPi)
                .setOngoing(playing)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setShowWhen(false);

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
        try { abandonFocus(); } catch (Throwable t) { }
        try { if (session != null) { session.setActive(false); session.release(); } } catch (Throwable t) { }
        session = null;
        try { stopForegroundCompat(); } catch (Throwable t) { }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
