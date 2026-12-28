package com.playora.app;

import android.app.Activity;
import android.app.PendingIntent;
import android.app.PictureInPictureParams;
import android.app.RecoverableSecurityException;
import android.app.RemoteAction;
import android.content.BroadcastReceiver;
import android.content.ComponentCallbacks2;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.IntentSender;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.res.AssetFileDescriptor;
import android.content.res.Configuration;
import android.database.ContentObserver;
import android.graphics.Color;
import android.graphics.drawable.Icon;
import android.media.AudioManager;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaMetadataRetriever;
import android.media.MediaMuxer;
import android.media.MediaFormat;
import android.media.MediaScannerConnection;
import android.os.Environment;
import android.util.LruCache;
import java.security.MessageDigest;
import android.util.Rational;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.ByteBuffer;
import java.util.HashMap;
import java.util.Map;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.util.Base64;
import android.util.Log;
import android.util.Size;
import android.view.ViewGroup;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import java.lang.ref.WeakReference;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.ConcurrentHashMap;

public class MainActivity extends AppCompatActivity {

    private static final String PERM_AUDIO = "android.permission.READ_MEDIA_AUDIO";
    private static final String PERM_VIDEO = "android.permission.READ_MEDIA_VIDEO";
    private static final String PERM_IMAGES = "android.permission.READ_MEDIA_IMAGES";
    private static final String PERM_SELECTED = "android.permission.READ_MEDIA_VISUAL_USER_SELECTED";
    private static final String PERM_STORAGE = "android.permission.READ_EXTERNAL_STORAGE";
    private static final String PERM_WRITE = "android.permission.WRITE_EXTERNAL_STORAGE";

    private static final String TAG = "PLAYORA";

    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;

    // The playback service and widgets send commands back to the WebView player.
    private static WeakReference<MainActivity> current = null;

    static void dispatchMediaAction(final String action) {
        try {
            MainActivity a = current != null ? current.get() : null;
            if (a != null) {
                a.evalJs("window.__playoraMediaAction && window.__playoraMediaAction(" + JSONObject.quote(action) + ")");
            }
        } catch (Throwable t) {
            Log.e(TAG, "dispatchMediaAction failed", t);
        }
    }

    // ---------------- Picture-in-Picture ----------------
    public static final String ACTION_PIP = "com.playora.app.PIP_ACTION";
    private boolean pipEnabled = false;
    private boolean immersiveMode = false;
    private boolean edgeToEdgeVideo = false;
    private boolean videoStatusBarVisible = true;

    // Thumbnail cache: small data URLs in memory and on disk. A cached thumbnail shows at once
    // and is never rebuilt while it stays valid.
    private final LruCache<String, String> thumbMem = new LruCache<>(96);
    private int pipWidth = 16;
    private int pipHeight = 9;
    private boolean pipPlaying = false;
    private boolean pipPrev = false;
    private boolean pipNext = false;
    private boolean pipReceiverRegistered = false;

    private final BroadcastReceiver pipReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            String act = intent != null ? intent.getStringExtra("action") : null;
            if (act == null) return;
            if ("toggle".equals(act)) dispatchMediaAction("toggle");
            else if ("prev".equals(act)) dispatchMediaAction("prev");
            else if ("next".equals(act)) dispatchMediaAction("next");
        }
    };

    private PendingIntent pipActionIntent(int code, String action) {
        Intent i = new Intent(ACTION_PIP);
        i.setPackage(getPackageName());
        i.putExtra("action", action);
        return PendingIntent.getBroadcast(this, 900 + code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private void applyPipParams() {
        if (Build.VERSION.SDK_INT < 26) return;
        try {
            int w = Math.max(1, pipWidth);
            int h = Math.max(1, pipHeight);
            // Keep a sensible aspect ratio for PiP.
            if (w > h * 2) w = h * 2;
            if (h > w * 2) h = w * 2;
            List<RemoteAction> actions = new ArrayList<>();
            if (pipPrev) {
                Intent pi = new Intent(ACTION_PIP); pi.setPackage(getPackageName()); pi.putExtra("action", "prev");
                PendingIntent pIntent = PendingIntent.getBroadcast(this, 901, pi, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                actions.add(new RemoteAction(Icon.createWithResource(this, android.R.drawable.ic_media_previous), "Previous", "Previous", pIntent));
            }
            actions.add(new RemoteAction(
                    Icon.createWithResource(this, pipPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play),
                    pipPlaying ? "Pause" : "Play", pipPlaying ? "Pause" : "Play", pipActionIntent(0, "toggle")));
            if (pipNext) {
                Intent ni = new Intent(ACTION_PIP); ni.setPackage(getPackageName()); ni.putExtra("action", "next");
                PendingIntent nIntent = PendingIntent.getBroadcast(this, 902, ni, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                actions.add(new RemoteAction(Icon.createWithResource(this, android.R.drawable.ic_media_next), "Next", "Next", nIntent));
            }
            PictureInPictureParams.Builder b = new PictureInPictureParams.Builder()
                    .setAspectRatio(new Rational(w, h))
                    .setActions(actions);
            if (Build.VERSION.SDK_INT >= 31) {
                b.setAutoEnterEnabled(pipEnabled);
                b.setSeamlessResizeEnabled(true);
            }
            setPictureInPictureParams(b.build());
        } catch (Throwable t) {
            Log.w(TAG, "PiP params failed", t);
        }
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        try {
            if (pipEnabled && Build.VERSION.SDK_INT >= 26 && Build.VERSION.SDK_INT < 31 && !isInPictureInPictureMode()) {
                applyPipParams();
                enterPictureInPictureMode();
            }
        } catch (Throwable t) {
            Log.w(TAG, "enter PiP failed", t);
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        evalJs("window.__playoraPip && window.__playoraPip(" + isInPictureInPictureMode + ")");
    }

    // Android media library change notifications (new or deleted music / videos).
    private ContentObserver mediaObserver;
    private final Handler mediaHandler = new Handler(Looper.getMainLooper());
    private boolean mediaChangePending = false;
    private final Runnable mediaChangedRunnable = new Runnable() {
        @Override
        public void run() {
            mediaChangePending = false;
            Log.i(TAG, "media store changed");
            evalJs("window.__playoraMediaChanged && window.__playoraMediaChanged()");
        }
    };

    // Background pool: MediaStore scans and thumbnails must never run on the UI or JS thread.
    private final AtomicInteger bgIds = new AtomicInteger(0);
    private final ExecutorService bgPool = Executors.newFixedThreadPool(3, r -> {
        Thread t = new Thread(r, "playora-bg-" + bgIds.incrementAndGet());
        t.setDaemon(true);
        return t;
    });
    // Network requests from the web UI (artwork lookup, subtitles, AI). Each request gets its
    // own daemon thread, so a slow server never holds up scans or thumbnails.
    private final ExecutorService httpPool = Executors.newCachedThreadPool(r -> {
        Thread t = new Thread(r, "playora-http");
        t.setDaemon(true);
        return t;
    });
    // Widget updates run in order on one worker: decoding artwork and drawing widgets used to
    // block the WebView JavaScript thread every two seconds during playback.
    private final ExecutorService widgetPool = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "playora-widget");
        t.setDaemon(true);
        return t;
    });
    // Audio conversion runs on its own worker so a long MP3 encode never blocks scans or thumbnails.
    private final ExecutorService convertPool = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "playora-convert");
        t.setDaemon(true);
        return t;
    });
    // One cancel flag per running file action (used by Convert to MP3).
    private final ConcurrentHashMap<String, AtomicBoolean> fileActionCancels = new ConcurrentHashMap<>();

    // Loopback HTTP server that streams content:// media to the WebView with Range support.
    private int mediaPort = 0;
    private ServerSocket mediaSocket = null;

    private final ActivityResultLauncher<Intent> filePicker =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                Uri[] uris = null;
                if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
                    Intent data = result.getData();
                    if (data.getClipData() != null) {
                        int n = data.getClipData().getItemCount();
                        uris = new Uri[n];
                        for (int i = 0; i < n; i++) {
                            uris[i] = data.getClipData().getItemAt(i).getUri();
                        }
                    } else if (data.getData() != null) {
                        uris = new Uri[]{ data.getData() };
                    }
                }
                if (fileCallback != null) {
                    fileCallback.onReceiveValue(uris);
                    fileCallback = null;
                }
            });

    private final Object permLock = new Object();
    private final List<String> pendingPermKinds = new ArrayList<>();
    private boolean permRequestInFlight = false;

    private final ActivityResultLauncher<String> notificationPermissionLauncher =
            registerForActivityResult(new ActivityResultContracts.RequestPermission(), granted -> {
                Log.i(TAG, "notification permission granted=" + granted);
            });

    // Android 10+: user confirmation for deleting or renaming media files that another
    // app owns. The system shows its own dialog; we finish the action only after approval.
    private static final class PendingMediaOp {
        String requestId;
        String action;
        String uri;
        String name;
        String newName;
    }
    private PendingMediaOp pendingMediaOp;

    private final ActivityResultLauncher<IntentSenderRequest> mediaOpLauncher =
            registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), result -> {
                final PendingMediaOp op;
                synchronized (MainActivity.this) {
                    op = pendingMediaOp;
                    pendingMediaOp = null;
                }
                if (op == null) return;
                if (result.getResultCode() == Activity.RESULT_OK) {
                    bgPool.execute(() -> {
                        String json;
                        try {
                            json = finishConfirmedMediaOp(op);
                        } catch (Throwable t) {
                            json = fileJson(false, "Android did not complete the change: " + t.getMessage(), op.name, null, null, null);
                        }
                        evalJs("window.__playoraFileResult && window.__playoraFileResult("
                                + JSONObject.quote(op.requestId) + ", " + JSONObject.quote(json) + ")");
                    });
                } else {
                    String msg = "delete".equals(op.action)
                            ? "Deletion was cancelled in the Android dialog. The file was not deleted."
                            : "Rename was cancelled in the Android dialog. The file name was not changed.";
                    evalJs("window.__playoraFileResult && window.__playoraFileResult("
                            + JSONObject.quote(op.requestId) + ", " + JSONObject.quote(cancelledFileJson(msg, op.name)) + ")");
                }
            });

    private PermissionRequest pendingWebPermission;
    private final ActivityResultLauncher<String[]> webPermissionLauncher =
            registerForActivityResult(new ActivityResultContracts.RequestMultiplePermissions(), result -> {
                PermissionRequest req = pendingWebPermission;
                pendingWebPermission = null;
                if (req == null) return;
                try {
                    List<String> give = new ArrayList<>();
                    for (String res : req.getResources()) {
                        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)
                                && granted(android.Manifest.permission.RECORD_AUDIO)) give.add(res);
                        else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)
                                && granted(android.Manifest.permission.CAMERA)) give.add(res);
                    }
                    if (give.isEmpty()) req.deny();
                    else req.grant(give.toArray(new String[0]));
                } catch (Throwable t) {
                    Log.w(TAG, "web permission answer failed", t);
                }
            });

    private final ActivityResultLauncher<String[]> permissionLauncher =
            registerForActivityResult(new ActivityResultContracts.RequestMultiplePermissions(), result -> {
                List<String> kinds;
                synchronized (permLock) {
                    permRequestInFlight = false;
                    kinds = new ArrayList<>(pendingPermKinds);
                    pendingPermKinds.clear();
                }
                Log.i(TAG, "permission dialog result: " + result);
                for (String kind : kinds) {
                    boolean allowed;
                    try { allowed = mediaAllowed(kind); } catch (Throwable t) { allowed = false; }
                    evalJs("window.__playoraPermissionResult && window.__playoraPermissionResult("
                            + JSONObject.quote(kind) + ", " + allowed + ")");
                }
            });

    /** Runs JavaScript on the UI thread. Never throws. */
    private void evalJs(final String js) {
        try {
            runOnUiThread(() -> {
                try {
                    WebView w = webView;
                    if (w != null) w.evaluateJavascript(js, null);
                } catch (Throwable t) {
                    Log.e(TAG, "evaluateJavascript failed", t);
                }
            });
        } catch (Throwable t) {
            Log.e(TAG, "evalJs failed", t);
        }
    }

    private String pendingTreeUri;
    private String pendingTreeName;
    private boolean pendingTreeCallback = false;

    private final ActivityResultLauncher<Intent> treePicker =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
                    Uri uri = result.getData().getData();
                    if (uri != null) {
                        try {
                            getContentResolver().takePersistableUriPermission(uri,
                                    Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                        } catch (Exception e) { /* ignore */ }
                        pendingTreeUri = uri.toString();
                        pendingTreeName = queryDisplayName(uri);
                    }
                }
                if (pendingTreeCallback) {
                    final String name = pendingTreeName != null ? pendingTreeName : "Folder";
                    final String uri = pendingTreeUri != null ? pendingTreeUri : "";
                    runOnUiThread(() -> {
                        try {
                            JSONObject obj = new JSONObject();
                            obj.put("name", name);
                            obj.put("uri", uri);
                            webView.evaluateJavascript("window.__playoraTreeResult && window.__playoraTreeResult(" + obj.toString() + ")", null);
                        } catch (Exception e) { }
                    });
                    pendingTreeCallback = false;
                }
            });

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Log.i(TAG, "onCreate sdk=" + Build.VERSION.SDK_INT + " release=" + Build.VERSION.RELEASE);
        current = new WeakReference<>(this);
        // Normal PLAYORA pages are portrait. The video player switches to sensor rotation itself.
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        setContentView(R.layout.activity_main);
        webView = findViewById(R.id.webview);

        ensureMediaServer();
        startMediaObserver();
        try {
            ContextCompat.registerReceiver(this, pipReceiver, new IntentFilter(ACTION_PIP), ContextCompat.RECEIVER_NOT_EXPORTED);
            pipReceiverRegistered = true;
        } catch (Throwable t) {
            Log.w(TAG, "PiP action receiver failed", t);
        }

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

        webView.addJavascriptInterface(new PlayoraBridge(), "PlayoraNative");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return false;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                // Keep running even if a sub-resource fails.
                Log.w(TAG, "WebView resource error: " + request.getUrl());
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // WebView renderer crashed or was killed. Keep the app alive and reload the UI.
                Log.e(TAG, "WebView renderer gone, didCrash=" + (detail != null && detail.didCrash()));
                try {
                    if (webView != null) {
                        ViewGroup parent = (ViewGroup) webView.getParent();
                        if (parent != null) parent.removeView(webView);
                        webView.destroy();
                        webView = null;
                    }
                    recreate();
                } catch (Throwable t) {
                    Log.e(TAG, "WebView restart failed", t);
                }
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage message) {
                if (message != null) {
                    Log.i(TAG + "/JS", message.message() + " (" + message.sourceId() + ":" + message.lineNumber() + ")");
                }
                return true;
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> {
                    try {
                        // Camera and microphone are used only by Creator and Audio Studio.
                        // Ask Android at the moment the page needs them; never grant silently.
                        List<String> need = new ArrayList<>();
                        for (String res : request.getResources()) {
                            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)
                                    && !granted(android.Manifest.permission.RECORD_AUDIO)) {
                                need.add(android.Manifest.permission.RECORD_AUDIO);
                            } else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)
                                    && !granted(android.Manifest.permission.CAMERA)) {
                                need.add(android.Manifest.permission.CAMERA);
                            }
                        }
                        if (need.isEmpty()) {
                            request.grant(request.getResources());
                        } else {
                            if (pendingWebPermission != null) {
                                try { pendingWebPermission.deny(); } catch (Throwable ignored) { }
                            }
                            pendingWebPermission = request;
                            webPermissionLauncher.launch(need.toArray(new String[0]));
                        }
                    } catch (Throwable t) {
                        try { request.deny(); } catch (Throwable ignored) { }
                    }
                });
            }

            @Override
            public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> filePathCallback, FileChooserParams fileChooserParams) {
                fileCallback = filePathCallback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    filePicker.launch(Intent.createChooser(intent, "Choose file"));
                } catch (Exception e) {
                    Intent fallback = new Intent(Intent.ACTION_GET_CONTENT);
                    fallback.addCategory(Intent.CATEGORY_OPENABLE);
                    fallback.setType("*/*");
                    fallback.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    filePicker.launch(Intent.createChooser(fallback, "Choose file"));
                }
                return true;
            }
        });

        try {
            webView.loadUrl("file:///android_asset/index.html");
        } catch (Throwable t) {
            Log.e(TAG, "loadUrl failed", t);
        }
    }

    // ------------------------------------------------------------------
    // Permissions
    // ------------------------------------------------------------------

    private boolean granted(String perm) {
        return ContextCompat.checkSelfPermission(this, perm) == PackageManager.PERMISSION_GRANTED;
    }

    private static boolean isPhotoKind(String kind) {
        return "photo".equals(kind) || "photos".equals(kind) || "image".equals(kind) || "images".equals(kind);
    }

    private List<String> permsFor(String kind) {
        List<String> perms = new ArrayList<>();
        boolean wantAudio = "audio".equals(kind) || "all".equals(kind);
        boolean wantVideo = "video".equals(kind) || "all".equals(kind);
        boolean wantPhoto = isPhotoKind(kind) || "all".equals(kind);
        if (Build.VERSION.SDK_INT >= 34) {
            if (wantAudio) perms.add(PERM_AUDIO);
            if (wantVideo || wantPhoto) {
                perms.add(PERM_SELECTED);
                if (wantVideo) perms.add(PERM_VIDEO);
                if (wantPhoto) perms.add(PERM_IMAGES);
            }
        } else if (Build.VERSION.SDK_INT >= 33) {
            if (wantAudio) perms.add(PERM_AUDIO);
            if (wantVideo) perms.add(PERM_VIDEO);
            if (wantPhoto) perms.add(PERM_IMAGES);
        } else {
            perms.add(PERM_STORAGE);
            // Android 9 and 10 need write access to delete, rename and save converted MP3 files.
            if (Build.VERSION.SDK_INT <= 29) perms.add(PERM_WRITE);
        }
        return perms;
    }

    private boolean allGranted(List<String> perms) {
        for (String p : perms) {
            if (!granted(p)) return false;
        }
        return true;
    }

    private boolean isLimitedVisual(String kind) {
        if (Build.VERSION.SDK_INT < 34) return false;
        String k = kind == null ? "all" : kind;
        boolean wantsAudio = "audio".equals(k) || "all".equals(k);
        boolean wantsVideo = "video".equals(k) || "all".equals(k);
        boolean wantsPhoto = isPhotoKind(k) || "all".equals(k);
        if (!wantsVideo && !wantsPhoto) return false;
        boolean videoOk = !wantsVideo || granted(PERM_VIDEO);
        boolean photoOk = !wantsPhoto || granted(PERM_IMAGES);
        return granted(PERM_SELECTED) && !(videoOk && photoOk) && (!wantsAudio || granted(PERM_AUDIO));
    }

    /** True when the media collection for this kind can be read (full or limited access). */
    private boolean mediaAllowed(String kind) {
        if (allGranted(permsFor(kind))) return true;
        if (isLimitedVisual(kind)) return true;
        if (Build.VERSION.SDK_INT >= 33 && "audio".equals(kind)) return granted(PERM_AUDIO);
        if (Build.VERSION.SDK_INT >= 33 && isPhotoKind(kind)) return granted(PERM_IMAGES);
        return false;
    }

    private JSONObject permissionInfo(String kind) {
        JSONObject p = new JSONObject();
        try {
            p.put("sdk", Build.VERSION.SDK_INT);
            p.put("release", Build.VERSION.RELEASE);
            p.put("kind", kind);
            p.put("granted", allGranted(permsFor(kind)));
            p.put("allowed", mediaAllowed(kind));
            p.put("limitedAccess", isLimitedVisual(kind));
            p.put("readMediaAudio", granted(PERM_AUDIO));
            p.put("readMediaVideo", granted(PERM_VIDEO));
            p.put("readMediaImages", granted(PERM_IMAGES));
            p.put("readMediaVisualUserSelected", granted(PERM_SELECTED));
            p.put("readExternalStorage", granted(PERM_STORAGE));
            List<String> missing = new ArrayList<>();
            for (String name : permsFor(kind)) {
                if (!granted(name)) missing.add(name);
            }
            JSONArray miss = new JSONArray();
            for (String m : missing) miss.put(m);
            p.put("missing", miss);
        } catch (Exception e) { }
        return p;
    }

    private void startMediaObserver() {
        try {
            if (mediaObserver != null) return;
            mediaObserver = new ContentObserver(mediaHandler) {
                @Override
                public void onChange(boolean selfChange) {
                    onMediaStoreChange();
                }

                @Override
                public void onChange(boolean selfChange, Uri uri) {
                    onMediaStoreChange();
                }
            };
            ContentResolver cr = getContentResolver();
            cr.registerContentObserver(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, true, mediaObserver);
            cr.registerContentObserver(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, true, mediaObserver);
            cr.registerContentObserver(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, true, mediaObserver);
            cr.registerContentObserver(MediaStore.Files.getContentUri("external"), true, mediaObserver);
            Log.i(TAG, "media observer registered");
        } catch (Throwable t) {
            Log.e(TAG, "media observer failed", t);
        }
    }

    private void onMediaStoreChange() {
        if (mediaChangePending) return;
        mediaChangePending = true;
        mediaHandler.removeCallbacks(mediaChangedRunnable);
        mediaHandler.postDelayed(mediaChangedRunnable, 2000);
    }

    private void stopMediaObserver() {
        try {
            if (mediaObserver != null) {
                getContentResolver().unregisterContentObserver(mediaObserver);
                mediaObserver = null;
            }
        } catch (Throwable t) { }
        mediaChangePending = false;
        mediaHandler.removeCallbacks(mediaChangedRunnable);
    }

    private void sendPlaybackIntent(String action, String title, boolean playing, boolean hasPrev, boolean hasNext) {
        try {
            Intent i = new Intent(this, PlaybackService.class);
            i.setAction(action);
            i.putExtra(PlaybackService.EXTRA_TITLE, title == null || title.isEmpty() ? "PLAYORA" : title);
            i.putExtra(PlaybackService.EXTRA_PLAYING, playing);
            i.putExtra(PlaybackService.EXTRA_HAS_PREV, hasPrev);
            i.putExtra(PlaybackService.EXTRA_HAS_NEXT, hasNext);
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(i);
            else startService(i);
        } catch (Throwable t) {
            Log.e(TAG, "playback service start failed", t);
        }
    }

    /** Full media notification update: title, artist, artwork, progress and buttons. */
    private void sendPlaybackFullIntent(JSONObject o) {
        try {
            boolean playing = o.optBoolean("playing", false);
            boolean isVideo = o.optBoolean("isVideo", false);
            if (isVideo) {
                pipPlaying = playing;
                pipPrev = o.optBoolean("hasPrev", false);
                pipNext = o.optBoolean("hasNext", false);
                applyPipParams();
            }
            if (!playing && !PlaybackService.running) return;
            Intent i = new Intent(this, PlaybackService.class);
            i.setAction(PlaybackService.ACTION_UPDATE_FULL);
            i.putExtra(PlaybackService.EXTRA_TITLE, o.optString("title", "PLAYORA"));
            i.putExtra(PlaybackService.EXTRA_ARTIST, o.optString("artist", ""));
            i.putExtra(PlaybackService.EXTRA_ALBUM, o.optString("album", ""));
            i.putExtra(PlaybackService.EXTRA_ARTWORK, o.optString("artwork", ""));
            i.putExtra(PlaybackService.EXTRA_PLAYING, playing);
            i.putExtra(PlaybackService.EXTRA_HAS_PREV, o.optBoolean("hasPrev", false));
            i.putExtra(PlaybackService.EXTRA_HAS_NEXT, o.optBoolean("hasNext", false));
            i.putExtra(PlaybackService.EXTRA_POSITION_MS, o.optLong("positionMs", 0));
            i.putExtra(PlaybackService.EXTRA_DURATION_MS, o.optLong("durationMs", 0));
            i.putExtra(PlaybackService.EXTRA_IS_VIDEO, isVideo);
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(i);
            else startService(i);
        } catch (Throwable t) {
            Log.e(TAG, "full playback update failed", t);
        }
    }

    // ------------------------------------------------------------------
    // Embedded subtitle extraction (MediaExtractor: MKV, MP4, WebM text tracks)
    // ------------------------------------------------------------------

    private Uri resolveMediaUri(String videoUrl) {
        try {
            if (videoUrl == null) return null;
            if (videoUrl.startsWith("content://")) return Uri.parse(videoUrl);
            int q = videoUrl.indexOf("?u=");
            if (q >= 0) {
                String raw = videoUrl.substring(q + 3);
                return Uri.parse(URLDecoder.decode(raw, "UTF-8"));
            }
        } catch (Throwable t) { /* ignore */ }
        return null;
    }

    private static double assTimeToSec(String s) {
        try {
            String[] p = s.trim().split(":");
            if (p.length == 3) return Integer.parseInt(p[0]) * 3600 + Integer.parseInt(p[1]) * 60 + Double.parseDouble(p[2]);
            if (p.length == 2) return Integer.parseInt(p[0]) * 60 + Double.parseDouble(p[1]);
            return Double.parseDouble(s.trim());
        } catch (Throwable t) { return 0; }
    }

    private static double vttTimeToSec(String s) {
        try {
            String v = s.trim().replace(',', '.');
            String[] p = v.split(":");
            if (p.length == 3) return Integer.parseInt(p[0]) * 3600 + Integer.parseInt(p[1]) * 60 + Double.parseDouble(p[2]);
            if (p.length == 2) return Integer.parseInt(p[0]) * 60 + Double.parseDouble(p[1]);
            return Double.parseDouble(v);
        } catch (Throwable t) { return 0; }
    }

    private static String cleanSubtitleText(String t) {
        if (t == null) return "";
        String s = t.replaceAll("\\{[^}]*\\}", "");
        s = s.replaceAll("<[^>]+>", "");
        s = s.replace("\\N", "\n").replace("\\n", "\n").replace("\\h", " ");
        return s.trim();
    }

    private static String languageName(String code) {
        if (code == null) return "";
        String c = code.trim().toLowerCase(Locale.US);
        switch (c) {
            case "en": case "eng": case "english": return "English";
            case "fr": case "fre": case "fra": case "french": return "French";
            case "es": case "spa": case "spanish": return "Spanish";
            case "de": case "ger": case "deu": case "german": return "German";
            case "it": case "ita": case "italian": return "Italian";
            case "pt": case "por": case "portuguese": return "Portuguese";
            case "ar": case "ara": case "arabic": return "Arabic";
            case "hi": case "hin": case "hindi": return "Hindi";
            case "ru": case "rus": case "russian": return "Russian";
            case "zh": case "chi": case "zho": case "chinese": return "Chinese";
            case "ja": case "jpn": case "japanese": return "Japanese";
            case "ko": case "kor": case "korean": return "Korean";
            case "nl": case "dut": case "nld": case "dutch": return "Dutch";
            case "tr": case "tur": case "turkish": return "Turkish";
            case "pl": case "pol": case "polish": return "Polish";
            case "sv": case "swe": case "swedish": return "Swedish";
            default: return code;
        }
    }

    private static boolean isSubtitleFormat(MediaFormat fmt) {
        try {
            String mime = fmt.getString(MediaFormat.KEY_MIME);
            if (mime == null) return false;
            String m = mime.toLowerCase(Locale.US);
            return m.startsWith("text/") || m.startsWith("application/x-subrip") || m.startsWith("application/x-quicktime-tx3g")
                    || m.contains("subrip") || m.contains("ssa") || m.contains("ass") || m.contains("webvtt") || m.contains("ttml") || m.contains("tx3g")
                    || m.equals("application/ttml+xml");
        } catch (Throwable t) { return false; }
    }

    /**
     * Pure-Java MKV/WebM/MP4 subtitle reader over a content URI. It does not need
     * MediaExtractor, so it also finds subtitles in files whose video or audio codec the
     * device media extractor cannot open. Returns an empty list on any failure.
     */
    private List<EmbeddedSubtitles.Track> readSubtitleTracks(Uri uri) {
        List<EmbeddedSubtitles.Track> out = new ArrayList<>();
        ParcelFileDescriptor pfd = null;
        FileInputStream fis = null;
        try {
            pfd = getContentResolver().openFileDescriptor(uri, "r");
            if (pfd == null) return out;
            fis = new FileInputStream(pfd.getFileDescriptor());
            final FileChannel ch = fis.getChannel();
            long size = ch.size();
            if (size <= 0) {
                try { size = pfd.getStatSize(); } catch (Throwable t) { }
            }
            if (size <= 0) return out;
            final long len = size;
            EmbeddedSubtitles.Source src = new EmbeddedSubtitles.Source() {
                @Override public long length() { return len; }
                @Override public int read(long pos, byte[] dst, int off, int l) throws IOException {
                    if (pos < 0 || pos >= len || l <= 0) return -1;
                    int want = (int) Math.min(l, len - pos);
                    ByteBuffer bb = ByteBuffer.wrap(dst, off, want);
                    return ch.read(bb, pos);
                }
            };
            out = EmbeddedSubtitles.read(src);
        } catch (Throwable t) {
            Log.w(TAG, "embedded subtitle reader: " + t.getMessage());
        } finally {
            try { if (fis != null) fis.close(); } catch (Throwable t) { }
            try { if (pfd != null) pfd.close(); } catch (Throwable t) { }
        }
        return out;
    }

    private String extractSubtitlesJson(String videoUrl) {
        JSONObject out = new JSONObject();
        JSONArray tracksJson = new JSONArray();
        MediaExtractor extractor = null;
        try {
            Uri uri = resolveMediaUri(videoUrl);
            if (uri == null) {
                out.put("tracks", tracksJson);
                out.put("error", "no_uri");
                return out.toString();
            }
            // 1. Container reader first: handles MKV, WebM and MP4 text tracks without
            //    depending on the device codec support of MediaExtractor.
            try {
                List<EmbeddedSubtitles.Track> custom = readSubtitleTracks(uri);
                for (EmbeddedSubtitles.Track t : custom) {
                    JSONArray cues = new JSONArray();
                    for (EmbeddedSubtitles.Cue c : t.cues) {
                        JSONObject cue = new JSONObject();
                        cue.put("start", c.start);
                        cue.put("end", c.end);
                        cue.put("text", c.text);
                        cues.put(cue);
                    }
                    JSONObject tr = new JSONObject();
                    tr.put("index", tracksJson.length());
                    tr.put("format", t.format);
                    tr.put("language", t.language);
                    tr.put("label", t.label);
                    tr.put("cues", cues);
                    tracksJson.put(tr);
                }
                if (tracksJson.length() > 0) {
                    out.put("tracks", tracksJson);
                    return out.toString();
                }
            } catch (Throwable t) {
                Log.w(TAG, "container subtitle reader failed: " + t.getMessage());
            }
            // 2. Fallback: Android MediaExtractor (also finds text tracks in other containers).
            extractor = new MediaExtractor();
            extractor.setDataSource(this, uri, null);
            int count = extractor.getTrackCount();
            for (int i = 0; i < count; i++) {
                MediaFormat fmt = extractor.getTrackFormat(i);
                if (!isSubtitleFormat(fmt)) continue;
                String mime = fmt.getString(MediaFormat.KEY_MIME);
                String m = mime == null ? "" : mime.toLowerCase(Locale.US);
                String langRaw = "";
                try { langRaw = fmt.getString(MediaFormat.KEY_LANGUAGE); } catch (Throwable t) { }
                String lang = languageName(langRaw);
                JSONArray cues = new JSONArray();
                try {
                    extractor.selectTrack(i);
                    extractor.seekTo(0, MediaExtractor.SEEK_TO_CLOSEST_SYNC);
                    List<long[]> times = new ArrayList<>();
                    List<byte[]> datas = new ArrayList<>();
                    int bufSize = 256 * 1024;
                    try {
                        int maxInput = fmt.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE);
                        if (maxInput > 0) bufSize = Math.min(Math.max(maxInput, 256 * 1024), 4 * 1024 * 1024);
                    } catch (Throwable t) { }
                    while (datas.size() < 6000) {
                        long tUs = extractor.getSampleTime();
                        if (tUs < 0) break;
                        ByteBuffer buf = ByteBuffer.allocate(bufSize);
                        int read = extractor.readSampleData(buf, 0);
                        if (read > 0) {
                            byte[] data = new byte[read];
                            buf.position(0);
                            buf.get(data);
                            times.add(new long[]{ tUs });
                            datas.add(data);
                        }
                        if (!extractor.advance()) break;
                    }
                    extractor.unselectTrack(i);
                    boolean isAss = m.contains("ssa") || m.contains("ass") || m.contains("x-ass");
                    boolean isTx3g = m.contains("tx3g") || m.contains("quicktime");
                    boolean isVtt = m.contains("webvtt") || m.contains("vtt");
                    for (int s = 0; s < datas.size(); s++) {
                        double start = times.get(s)[0] / 1000000.0;
                        double end = s + 1 < times.size() ? times.get(s + 1)[0] / 1000000.0 : start + 4.0;
                        String text = "";
                        if (isTx3g) {
                            byte[] d = datas.get(s);
                            if (d.length >= 2) {
                                int len = ((d[0] & 0xFF) << 8) | (d[1] & 0xFF);
                                int off = 2;
                                int avail = Math.min(len, d.length - off);
                                if (avail > 0) {
                                    text = new String(d, off, avail, "UTF-16BE");
                                    int nul = text.indexOf('\u0000');
                                    if (nul >= 0) text = text.substring(0, nul);
                                }
                            }
                        } else {
                            text = new String(datas.get(s), StandardCharsets.UTF_8);
                        }
                        text = cleanSubtitleText(text);
                        if (isAss) {
                            int di = text.indexOf("Dialogue:");
                            if (di >= 0) {
                                String body = text.substring(di + 9).trim();
                                String[] parts = body.split(",");
                                if (parts.length >= 10) {
                                    start = assTimeToSec(parts[1]);
                                    end = assTimeToSec(parts[2]);
                                    StringBuilder tb = new StringBuilder();
                                    for (int k = 9; k < parts.length; k++) { if (k > 9) tb.append(','); tb.append(parts[k]); }
                                    text = cleanSubtitleText(tb.toString());
                                }
                            }
                        } else if (isVtt && text.contains("-->")) {
                            String[] lines = text.split("\n");
                            for (int li = 0; li < lines.length; li++) {
                                if (lines[li].contains("-->")) {
                                    String[] ab = lines[li].split("-->");
                                    if (ab.length == 2) {
                                        start = vttTimeToSec(ab[0].replaceAll("[a-zA-Z].*$", ""));
                                        end = vttTimeToSec(ab[1].trim().split("\\s+")[0]);
                                    }
                                    StringBuilder tb = new StringBuilder();
                                    for (int k = li + 1; k < lines.length; k++) { if (tb.length() > 0) tb.append('\n'); tb.append(lines[k]); }
                                    text = cleanSubtitleText(tb.toString());
                                    break;
                                }
                            }
                        }
                        if (text == null || text.isEmpty()) continue;
                        if (end <= start) end = start + 2.0;
                        JSONObject cue = new JSONObject();
                        cue.put("start", start);
                        cue.put("end", end);
                        cue.put("text", text);
                        cues.put(cue);
                    }
                } catch (Throwable t) {
                    Log.w(TAG, "subtitle track " + i + " failed: " + t.getMessage());
                    try { extractor.unselectTrack(i); } catch (Throwable t2) { }
                }
                if (cues.length() == 0) continue;
                JSONObject track = new JSONObject();
                track.put("index", i);
                track.put("format", mime);
                track.put("language", lang.isEmpty() ? "" : lang);
                String label = lang.isEmpty() ? ("Subtitle " + (tracksJson.length() + 1)) : lang;
                try {
                    String title = fmt.getString("track-name");
                    if (title != null && !title.isEmpty()) label = title + (lang.isEmpty() ? "" : " (" + lang + ")");
                } catch (Throwable t) { }
                track.put("label", label);
                track.put("cues", cues);
                tracksJson.put(track);
            }
        } catch (Throwable t) {
            Log.w(TAG, "embedded subtitle scan failed: " + t.getMessage());
            try { out.put("error", t.getClass().getSimpleName()); } catch (Throwable t2) { }
        } finally {
            try { if (extractor != null) extractor.release(); } catch (Throwable t) { }
        }
        try { out.put("tracks", tracksJson); } catch (Throwable t) { }
        return out.toString();
    }

    // ------------------------------------------------------------------
    // Loopback media server (content:// -> http://127.0.0.1:<port>/media?u=...)
    // ------------------------------------------------------------------

    private synchronized void ensureMediaServer() {
        if (mediaPort > 0 && mediaSocket != null && !mediaSocket.isClosed()) return;
        try {
            ServerSocket ss = new ServerSocket(0, 16, InetAddress.getByName("127.0.0.1"));
            mediaSocket = ss;
            mediaPort = ss.getLocalPort();
            Log.i(TAG, "media server on 127.0.0.1:" + mediaPort);
            Thread t = new Thread(() -> {
                while (!ss.isClosed()) {
                    try {
                        final Socket client = ss.accept();
                        Thread worker = new Thread(() -> handleMediaClient(client));
                        worker.setDaemon(true);
                        worker.start();
                    } catch (Exception e) {
                        break;
                    }
                }
            });
            t.setDaemon(true);
            t.start();
        } catch (Throwable t) {
            Log.e(TAG, "media server start failed", t);
            mediaPort = 0;
        }
    }

    private String readHeaderBlock(InputStream in) throws Exception {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        int b;
        int state = 0;
        while ((b = in.read()) != -1) {
            buf.write(b);
            if (state == 0 && b == '\r') state = 1;
            else if (state == 1 && b == '\n') state = 2;
            else if (state == 2 && b == '\r') state = 3;
            else if (state == 3 && b == '\n') break;
            else state = 0;
            if (buf.size() > 16384) break;
        }
        return buf.toString("UTF-8");
    }

    private static String guessMime(String name) {
        String n = name == null ? "" : name.toLowerCase(Locale.US);
        String ext = n.contains(".") ? n.substring(n.lastIndexOf('.') + 1) : "";
        switch (ext) {
            case "mp4": case "m4v": return "video/mp4";
            case "mkv": return "video/x-matroska";
            case "webm": return "video/webm";
            case "avi": return "video/x-msvideo";
            case "mov": return "video/quicktime";
            case "3gp": return "video/3gpp";
            case "3g2": return "video/3gpp2";
            case "ts": case "m2ts": case "mts": return "video/mp2t";
            case "flv": return "video/x-flv";
            case "wmv": return "video/x-ms-wmv";
            case "ogv": return "video/ogg";
            case "mpg": case "mpeg": return "video/mpeg";
            case "mp3": return "audio/mpeg";
            case "m4a": case "aac": return "audio/mp4";
            case "wav": return "audio/wav";
            case "flac": return "audio/flac";
            case "ogg": case "oga": return "audio/ogg";
            case "opus": return "audio/opus";
            case "srt": return "text/plain";
            case "vtt": return "text/vtt";
            default: return "application/octet-stream";
        }
    }

    private void writeHttp(OutputStream out, int code, String reason, String headers, byte[] body) throws Exception {
        StringBuilder sb = new StringBuilder();
        sb.append("HTTP/1.1 ").append(code).append(" ").append(reason).append("\r\n");
        sb.append(headers);
        sb.append("Access-Control-Allow-Origin: *\r\n");
        sb.append("Connection: close\r\n\r\n");
        out.write(sb.toString().getBytes(StandardCharsets.UTF_8));
        if (body != null) out.write(body);
        out.flush();
    }

    /** Serves files from PLAYORA's app-private folder (locked videos). Only this app's loopback port can read them. */
    private void handlePrivateMedia(OutputStream out, String method, String target, String range) {
        FileInputStream fis = null;
        try {
            String name = null;
            int q = target.indexOf('?');
            if (q >= 0) {
                for (String kv : target.substring(q + 1).split("&")) {
                    int eq = kv.indexOf('=');
                    if (eq > 0 && kv.substring(0, eq).equals("name")) {
                        name = URLDecoder.decode(kv.substring(eq + 1), "UTF-8");
                        break;
                    }
                }
            }
            File dir = new File(getFilesDir(), "private");
            File f = name == null || name.isEmpty() ? null : new File(dir, name);
            if (f == null || !f.exists() || !f.isFile() || !f.getCanonicalPath().startsWith(dir.getCanonicalPath() + File.separator)) {
                writeHttp(out, 404, "Not Found", "Content-Length: 0\r\n", null);
                return;
            }
            long total = f.length();
            fis = new FileInputStream(f);
            long start = 0;
            long end = total > 0 ? total - 1 : 0;
            boolean partial = false;
            if (range != null && range.toLowerCase(Locale.US).startsWith("bytes=")) {
                String r = range.substring(6).trim();
                int comma = r.indexOf(',');
                if (comma >= 0) r = r.substring(0, comma);
                int dash = r.indexOf('-');
                if (dash >= 0) {
                    try {
                        String s1 = r.substring(0, dash).trim();
                        String s2 = r.substring(dash + 1).trim();
                        if (s1.isEmpty()) {
                            long suffix = s2.isEmpty() ? total : Long.parseLong(s2);
                            start = Math.max(0, total - suffix);
                        } else start = Long.parseLong(s1);
                        if (!s2.isEmpty()) end = Math.min(end, Long.parseLong(s2));
                        partial = true;
                    } catch (Exception e) { start = 0; end = total > 0 ? total - 1 : 0; partial = false; }
                }
                if (partial && (start < 0 || start >= total || end < start)) {
                    writeHttp(out, 416, "Range Not Satisfiable", "Content-Range: bytes */" + total + "\r\nContent-Length: 0\r\n", null);
                    return;
                }
            }
            long length = total > 0 ? (end - start + 1) : 0;
            StringBuilder headers = new StringBuilder();
            headers.append("Content-Type: ").append(guessMime(f.getName())).append("\r\n");
            headers.append("Content-Length: ").append(length).append("\r\n");
            headers.append("Accept-Ranges: bytes\r\nCache-Control: no-store\r\n");
            if (partial) headers.append("Content-Range: bytes ").append(start).append("-").append(end).append("/").append(total).append("\r\n");
            writeHttp(out, partial ? 206 : 200, partial ? "Partial Content" : "OK", headers.toString(), null);
            if (!"HEAD".equalsIgnoreCase(method) && length > 0) {
                try { fis.getChannel().position(start); } catch (Exception e) { }
                byte[] buf = new byte[64 * 1024];
                long remaining = length;
                while (remaining > 0) {
                    int n = fis.read(buf, 0, (int) Math.min(buf.length, remaining));
                    if (n <= 0) break;
                    out.write(buf, 0, n);
                    remaining -= n;
                }
                out.flush();
            }
        } catch (Exception e) {
            // client disconnected
        } finally {
            try { if (fis != null) fis.close(); } catch (Exception e) { }
        }
    }

    private void handleMediaClient(Socket sock) {
        ParcelFileDescriptor pfd = null;
        FileInputStream fis = null;
        try {
            sock.setSoTimeout(15000);
            InputStream in = sock.getInputStream();
            OutputStream out = sock.getOutputStream();
            String head = readHeaderBlock(in);
            if (head == null || head.isEmpty()) { sock.close(); return; }
            String[] lines = head.split("\r\n");
            String requestLine = lines[0];
            String[] parts = requestLine.split(" ");
            String method = parts.length > 0 ? parts[0] : "GET";
            String target = parts.length > 1 ? parts[1] : "/";
            String range = null;
            for (int i = 1; i < lines.length; i++) {
                int c = lines[i].indexOf(':');
                if (c > 0 && lines[i].substring(0, c).trim().equalsIgnoreCase("range")) {
                    range = lines[i].substring(c + 1).trim();
                }
            }

            if (target.startsWith("/private")) {
                handlePrivateMedia(out, method, target, range);
                sock.close();
                return;
            }
            String uriParam = null;
            int q = target.indexOf('?');
            if (q >= 0) {
                String query = target.substring(q + 1);
                for (String kv : query.split("&")) {
                    int eq = kv.indexOf('=');
                    if (eq > 0 && kv.substring(0, eq).equals("u")) {
                        uriParam = URLDecoder.decode(kv.substring(eq + 1), "UTF-8");
                        break;
                    }
                }
            }
            if (uriParam == null) {
                writeHttp(out, 400, "Bad Request", "Content-Length: 0\r\n", null);
                sock.close();
                return;
            }

            Uri uri = Uri.parse(uriParam);
            ContentResolver resolver = getContentResolver();
            pfd = resolver.openFileDescriptor(uri, "r");
            if (pfd == null) {
                writeHttp(out, 404, "Not Found", "Content-Length: 0\r\n", null);
                sock.close();
                return;
            }
            fis = new FileInputStream(pfd.getFileDescriptor());
            long total = 0;
            try { total = pfd.getStatSize(); } catch (Exception e) { total = 0; }
            if (total <= 0) {
                try { total = fis.getChannel().size(); } catch (Exception e) { total = 0; }
            }

            String mime = resolver.getType(uri);
            if (mime == null || mime.isEmpty()) {
                String display = uri.getLastPathSegment();
                try {
                    Cursor c = resolver.query(uri, new String[]{ OpenableColumns.DISPLAY_NAME }, null, null, null);
                    if (c != null) {
                        if (c.moveToFirst()) display = c.getString(0);
                        c.close();
                    }
                } catch (Exception e) { }
                mime = guessMime(display);
            }

            long start = 0;
            long end = total > 0 ? total - 1 : 0;
            boolean partial = false;
            if (range != null && range.toLowerCase(Locale.US).startsWith("bytes=")) {
                String r = range.substring(6).trim();
                int comma = r.indexOf(',');
                if (comma >= 0) r = r.substring(0, comma);
                int dash = r.indexOf('-');
                if (dash >= 0) {
                    String s1 = r.substring(0, dash).trim();
                    String s2 = r.substring(dash + 1).trim();
                    try {
                        if (s1.isEmpty()) {
                            long suffix = s2.isEmpty() ? total : Long.parseLong(s2);
                            start = Math.max(0, total - suffix);
                        } else {
                            start = Long.parseLong(s1);
                        }
                        if (!s2.isEmpty()) {
                            long e = Long.parseLong(s2);
                            if (e < end) end = e;
                        }
                        partial = true;
                    } catch (Exception e) {
                        start = 0; end = total > 0 ? total - 1 : 0; partial = false;
                    }
                }
                if (partial && total > 0 && (start < 0 || start >= total || end < start)) {
                    writeHttp(out, 416, "Range Not Satisfiable",
                            "Content-Range: bytes */" + total + "\r\nContent-Length: 0\r\n", null);
                    sock.close();
                    return;
                }
            }

            long length = total > 0 ? (end - start + 1) : 0;
            StringBuilder headers = new StringBuilder();
            headers.append("Content-Type: ").append(mime).append("\r\n");
            headers.append("Content-Length: ").append(length).append("\r\n");
            headers.append("Accept-Ranges: bytes\r\n");
            headers.append("Cache-Control: no-store\r\n");
            if (partial) {
                headers.append("Content-Range: bytes ").append(start).append("-").append(end).append("/").append(total).append("\r\n");
            }
            writeHttp(out, partial ? 206 : 200, partial ? "Partial Content" : "OK", headers.toString(), null);

            if (!"HEAD".equalsIgnoreCase(method) && length > 0) {
                try { fis.getChannel().position(start); } catch (Exception e) { }
                byte[] buf = new byte[64 * 1024];
                long remaining = length;
                while (remaining > 0) {
                    int want = (int) Math.min(buf.length, remaining);
                    int n = fis.read(buf, 0, want);
                    if (n <= 0) break;
                    out.write(buf, 0, n);
                    remaining -= n;
                }
                out.flush();
            }
        } catch (Exception e) {
            // Client disconnected or stream failed; nothing else to do.
        } finally {
            try { if (fis != null) fis.close(); } catch (Exception e) { }
            try { if (pfd != null) pfd.close(); } catch (Exception e) { }
            try { sock.close(); } catch (Exception e) { }
        }
    }

    // ------------------------------------------------------------------
    // Media helpers
    // ------------------------------------------------------------------

    private String queryDisplayName(Uri uri) {
        String name = "Folder";
        try {
            Cursor c = getContentResolver().query(uri, null, null, null, null);
            if (c != null) {
                int idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (c.moveToFirst() && idx >= 0) name = c.getString(idx);
                c.close();
            }
        } catch (Exception e) { }
        return name;
    }

    private List<String> volumes() {
        List<String> out = new ArrayList<>();
        try {
            for (String v : MediaStore.getExternalVolumeNames(this)) out.add(v);
        } catch (Exception e) { }
        if (out.isEmpty()) out.add("external");
        // Make sure the primary volume is always included.
        if (!out.contains("external_primary")) out.add(0, "external_primary");
        return out;
    }

    private static final String[] VIDEO_EXTS = {
            "mp4", "mkv", "avi", "mov", "3gp", "3g2", "webm", "m4v", "ts", "m2ts", "mts",
            "flv", "wmv", "ogv", "mpg", "mpeg", "f4v", "divx"
    };

    private String safeName(Cursor c, int idx) {
        try {
            if (idx < 0) return "";
            String v = c.getString(idx);
            return v != null ? v : "";
        } catch (Exception e) { return ""; }
    }

    private long safeLong(Cursor c, int idx) {
        try {
            if (idx < 0 || c.isNull(idx)) return 0;
            return c.getLong(idx);
        } catch (Exception e) { return 0; }
    }

    private int safeInt(Cursor c, int idx) {
        try {
            if (idx < 0 || c.isNull(idx)) return 0;
            return c.getInt(idx);
        } catch (Exception e) { return 0; }
    }

    private JSONObject videoJson(Cursor c, Uri baseUri, long id, boolean fallback) {
        JSONObject obj = new JSONObject();
        try {
            Uri contentUri = ContentUris.withAppendedId(baseUri, id);
            String uriStr = contentUri.toString();
            obj.put("id", String.valueOf(id));
            obj.put("uri", uriStr);
            String streamUrl = mediaUrl(uriStr);
            obj.put("url", streamUrl != null ? streamUrl : uriStr);
            String name = safeName(c, c.getColumnIndex(MediaStore.MediaColumns.DISPLAY_NAME));
            obj.put("name", name);
            String display = name;
            int dot = display.lastIndexOf('.');
            if (dot > 0) display = display.substring(0, dot);
            obj.put("title", display);
            obj.put("duration", safeLong(c, c.getColumnIndex("duration")) / 1000.0);
            obj.put("size", safeLong(c, c.getColumnIndex(MediaStore.MediaColumns.SIZE)));
            obj.put("lastModified", safeLong(c, c.getColumnIndex(MediaStore.MediaColumns.DATE_MODIFIED)) * 1000);
            obj.put("width", safeInt(c, c.getColumnIndex("width")));
            obj.put("height", safeInt(c, c.getColumnIndex("height")));
            obj.put("path", safeName(c, c.getColumnIndex(MediaStore.MediaColumns.DATA)));
            obj.put("mime", safeName(c, c.getColumnIndex(MediaStore.MediaColumns.MIME_TYPE)));
            if (Build.VERSION.SDK_INT >= 29) {
                obj.put("bucket", safeName(c, c.getColumnIndex(MediaStore.MediaColumns.BUCKET_DISPLAY_NAME)));
            }
            obj.put("fromFilesTable", fallback);
        } catch (Exception e) { }
        return obj;
    }

    private JSONObject photoJson(Cursor c, Uri baseUri, long id) {
        JSONObject obj = new JSONObject();
        try {
            Uri contentUri = ContentUris.withAppendedId(baseUri, id);
            String uriStr = contentUri.toString();
            obj.put("id", String.valueOf(id));
            obj.put("uri", uriStr);
            String streamUrl = mediaUrl(uriStr);
            obj.put("url", streamUrl != null ? streamUrl : uriStr);
            String name = safeName(c, c.getColumnIndex(MediaStore.MediaColumns.DISPLAY_NAME));
            obj.put("name", name);
            String display = name;
            int dot = display.lastIndexOf('.');
            if (dot > 0) display = display.substring(0, dot);
            obj.put("title", display);
            obj.put("size", safeLong(c, c.getColumnIndex(MediaStore.MediaColumns.SIZE)));
            obj.put("lastModified", safeLong(c, c.getColumnIndex(MediaStore.MediaColumns.DATE_MODIFIED)) * 1000);
            obj.put("width", safeInt(c, c.getColumnIndex("width")));
            obj.put("height", safeInt(c, c.getColumnIndex("height")));
            obj.put("path", safeName(c, c.getColumnIndex(MediaStore.MediaColumns.DATA)));
            obj.put("mime", safeName(c, c.getColumnIndex(MediaStore.MediaColumns.MIME_TYPE)));
            if (Build.VERSION.SDK_INT >= 29) {
                obj.put("bucket", safeName(c, c.getColumnIndex(MediaStore.MediaColumns.BUCKET_DISPLAY_NAME)));
            }
            obj.put("kind", "photo");
        } catch (Exception e) { }
        return obj;
    }

    private JSONObject audioJson(Cursor c, Uri baseUri, long id) {
        JSONObject obj = new JSONObject();
        try {
            Uri contentUri = ContentUris.withAppendedId(baseUri, id);
            String uriStr = contentUri.toString();
            obj.put("id", String.valueOf(id));
            obj.put("uri", uriStr);
            String streamUrl = mediaUrl(uriStr);
            obj.put("url", streamUrl != null ? streamUrl : uriStr);
            String name = safeName(c, c.getColumnIndex(MediaStore.MediaColumns.DISPLAY_NAME));
            obj.put("name", name);
            String title = safeName(c, c.getColumnIndex(MediaStore.Audio.Media.TITLE));
            obj.put("title", title.isEmpty() ? name : title);
            obj.put("artist", safeName(c, c.getColumnIndex(MediaStore.Audio.Media.ARTIST)));
            obj.put("album", safeName(c, c.getColumnIndex(MediaStore.Audio.Media.ALBUM)));
            obj.put("albumId", safeLong(c, c.getColumnIndex(MediaStore.Audio.Media.ALBUM_ID)));
            obj.put("duration", safeLong(c, c.getColumnIndex(MediaStore.Audio.Media.DURATION)) / 1000.0);
            obj.put("size", safeLong(c, c.getColumnIndex(MediaStore.Audio.Media.SIZE)));
            obj.put("lastModified", safeLong(c, c.getColumnIndex(MediaStore.Audio.Media.DATE_MODIFIED)) * 1000);
            obj.put("path", safeName(c, c.getColumnIndex(MediaStore.Audio.Media.DATA)));
            obj.put("mime", safeName(c, c.getColumnIndex(MediaStore.Audio.Media.MIME_TYPE)));
        } catch (Exception e) { }
        return obj;
    }

    // ------------------------------------------------------------------
    // Native bridge
    // ------------------------------------------------------------------

    public class PlayoraBridge {
        @JavascriptInterface
        public boolean isNative() { return true; }

        @JavascriptInterface
        public String platform() { return "android"; }

        @JavascriptInterface
        public boolean hasMediaPermission(String kind) {
            try {
                return mediaAllowed(kind);
            } catch (Throwable t) {
                Log.e(TAG, "hasMediaPermission failed", t);
                return false;
            }
        }

        /**
         * Opens the Android permission dialog (when needed) and returns at once.
         * The answer is sent later to window.__playoraPermissionResult(kind, allowed).
         * This method never waits, so the WebView thread and the screen stay responsive.
         */
        @JavascriptInterface
        public void launchMediaPermission(String kind) {
            try {
                final String k = kind == null ? "all" : kind;
                if (mediaAllowed(k)) {
                    evalJs("window.__playoraPermissionResult && window.__playoraPermissionResult("
                            + JSONObject.quote(k) + ", true)");
                    return;
                }
                final List<String> req = new ArrayList<>(permsFor(k));
                boolean launch = false;
                synchronized (permLock) {
                    if (!pendingPermKinds.contains(k)) pendingPermKinds.add(k);
                    if (!permRequestInFlight) {
                        permRequestInFlight = true;
                        launch = true;
                    }
                }
                if (launch) {
                    runOnUiThread(() -> {
                        try {
                            Log.i(TAG, "launching permission dialog: " + req);
                            permissionLauncher.launch(req.toArray(new String[0]));
                        } catch (Throwable t) {
                            Log.e(TAG, "permission dialog failed", t);
                            List<String> kinds;
                            synchronized (permLock) {
                                permRequestInFlight = false;
                                kinds = new ArrayList<>(pendingPermKinds);
                                pendingPermKinds.clear();
                            }
                            for (String pk : kinds) {
                                boolean allowed;
                                try { allowed = mediaAllowed(pk); } catch (Throwable t2) { allowed = false; }
                                evalJs("window.__playoraPermissionResult && window.__playoraPermissionResult("
                                        + JSONObject.quote(pk) + ", " + allowed + ")");
                            }
                        }
                    });
                }
            } catch (Throwable t) {
                Log.e(TAG, "launchMediaPermission failed", t);
            }
        }

        /** Older web bundles call this. It is non-blocking and returns the current status. */
        @JavascriptInterface
        public boolean requestMediaPermission(String kind) {
            try {
                if (!mediaAllowed(kind)) launchMediaPermission(kind);
                return mediaAllowed(kind);
            } catch (Throwable t) {
                Log.e(TAG, "requestMediaPermission failed", t);
                return false;
            }
        }

        @JavascriptInterface
        public String getMediaDiagnostics() {
            JSONObject out = new JSONObject();
            try {
                out.put("permission", permissionInfo("all"));
                JSONArray vols = new JSONArray();
                for (String v : volumes()) vols.put(v);
                out.put("volumes", vols);
                out.put("serverPort", mediaPort);
                out.put("sdk", Build.VERSION.SDK_INT);
            } catch (Exception e) { }
            return out.toString();
        }

        @JavascriptInterface
        public String scanMediaStore(String kind) {
            try {
                return scanMediaStoreJson(kind);
            } catch (Throwable t) {
                Log.e(TAG, "scanMediaStore failed", t);
                try {
                    JSONObject out = new JSONObject();
                    out.put("items", new JSONArray());
                    out.put("error", "scan_failed");
                    out.put("diagnostics", new JSONObject());
                    return out.toString();
                } catch (Exception e) {
                    return "{\"items\":[],\"error\":\"scan_failed\"}";
                }
            }
        }

        /** Runs the MediaStore scan on a background thread and returns at once. */
        @JavascriptInterface
        public void startScanMediaStore(final String kind, final String requestId) {
            final String rid = requestId == null ? "" : requestId;
            Log.i(TAG, "scan requested kind=" + kind);
            try {
                bgPool.execute(() -> {
                    String json;
                    try {
                        long t0 = System.currentTimeMillis();
                        json = scanMediaStoreJson(kind);
                        Log.i(TAG, "scan done kind=" + kind + " in " + (System.currentTimeMillis() - t0) + " ms");
                    } catch (Throwable t) {
                        Log.e(TAG, "scan failed kind=" + kind, t);
                        try {
                            JSONObject out = new JSONObject();
                            out.put("items", new JSONArray());
                            out.put("error", "scan_failed: " + t.getClass().getSimpleName());
                            out.put("diagnostics", new JSONObject());
                            json = out.toString();
                        } catch (Exception e) {
                            json = "{\"items\":[],\"error\":\"scan_failed\"}";
                        }
                    }
                    evalJs("window.__playoraScanResult && window.__playoraScanResult("
                            + JSONObject.quote(rid) + ", " + JSONObject.quote(json) + ")");
                });
            } catch (Throwable t) {
                Log.e(TAG, "could not start scan thread", t);
                evalJs("window.__playoraScanResult && window.__playoraScanResult("
                        + JSONObject.quote(rid)
                        + ", \"{\\\"items\\\":[],\\\"error\\\":\\\"scan_busy\\\"}\")");
            }
        }

        private String scanMediaStoreJson(String kind) {
            JSONObject out = new JSONObject();
            JSONArray items = new JSONArray();
            JSONArray errors = new JSONArray();
            JSONObject diag = new JSONObject();
            boolean isAudio = "audio".equals(kind);
            try {
                List<String> vols = volumes();
                JSONArray volsJson = new JSONArray();
                for (String v : vols) volsJson.put(v);
                diag.put("volumes", volsJson);
                diag.put("sdk", Build.VERSION.SDK_INT);
                diag.put("kind", kind);
                diag.put("permission", permissionInfo(kind));
                if (!mediaAllowed(kind)) {
                    out.put("items", items);
                    out.put("diagnostics", diag);
                    out.put("error", "permission");
                    return out.toString();
                }
                out.put("error", "");

                if (isPhotoKind(kind)) {
                    int photoCount = 0;
                    for (String vol : vols) {
                        Cursor c = null;
                        try {
                            Uri collection = MediaStore.Images.Media.getContentUri(vol);
                            List<String> proj = new ArrayList<>();
                            proj.add(MediaStore.Images.Media._ID);
                            proj.add(MediaStore.Images.Media.DISPLAY_NAME);
                            proj.add(MediaStore.Images.Media.SIZE);
                            proj.add(MediaStore.Images.Media.DATE_MODIFIED);
                            proj.add(MediaStore.Images.Media.DATA);
                            proj.add(MediaStore.Images.Media.MIME_TYPE);
                            proj.add("width");
                            proj.add("height");
                            if (Build.VERSION.SDK_INT >= 29) proj.add(MediaStore.MediaColumns.BUCKET_DISPLAY_NAME);
                            c = getContentResolver().query(collection, proj.toArray(new String[0]), null, null, null);
                            if (c == null) {
                                errors.put("Photo query returned no cursor on " + vol);
                                continue;
                            }
                            int idIdx = c.getColumnIndex(MediaStore.Images.Media._ID);
                            if (idIdx < 0) { errors.put("Missing _ID column on " + vol); continue; }
                            while (c.moveToNext()) {
                                try {
                                    long id = c.getLong(idIdx);
                                    items.put(photoJson(c, collection, id));
                                    photoCount++;
                                } catch (Exception rowErr) {
                                    errors.put("Photo row error: " + String.valueOf(rowErr.getMessage()));
                                }
                            }
                        } catch (Exception e) {
                            errors.put("Photo " + vol + ": " + e.getClass().getSimpleName() + " " + String.valueOf(e.getMessage()));
                        } finally {
                            try { if (c != null) c.close(); } catch (Exception e) { }
                        }
                    }
                    diag.put("photoCount", photoCount);
                } else if (isAudio) {
                    int audioCount = 0;
                    for (String vol : vols) {
                        Cursor c = null;
                        try {
                            Uri collection = MediaStore.Audio.Media.getContentUri(vol);
                            String[] projection = new String[]{
                                    MediaStore.Audio.Media._ID,
                                    MediaStore.Audio.Media.DISPLAY_NAME,
                                    MediaStore.Audio.Media.TITLE,
                                    MediaStore.Audio.Media.ARTIST,
                                    MediaStore.Audio.Media.ALBUM,
                                    MediaStore.Audio.Media.ALBUM_ID,
                                    MediaStore.Audio.Media.DURATION,
                                    MediaStore.Audio.Media.SIZE,
                                    MediaStore.Audio.Media.DATE_MODIFIED,
                                    MediaStore.Audio.Media.DATA,
                                    MediaStore.Audio.Media.MIME_TYPE
                            };
                            // Include music files in Music/ even if Android did not flag them as music
                            // (for example an MP3 that PLAYORA just converted into Music/PLAYORA).
                            String selection = MediaStore.Audio.Media.IS_MUSIC + " != 0";
                            if (Build.VERSION.SDK_INT >= 29) {
                                selection = "(" + selection + " OR " + MediaStore.MediaColumns.RELATIVE_PATH + " LIKE 'Music/%')";
                            } else {
                                selection = "(" + selection + " OR " + MediaStore.MediaColumns.DATA + " LIKE '%/Music/%')";
                            }
                            c = getContentResolver().query(collection, projection, selection, null, null);
                            if (c == null) {
                                errors.put("Audio query returned no cursor on " + vol);
                                continue;
                            }
                            int idIdx = c.getColumnIndex(MediaStore.Audio.Media._ID);
                            if (idIdx < 0) { errors.put("Missing _ID column on " + vol); continue; }
                            while (c.moveToNext()) {
                                long id = c.getLong(idIdx);
                                items.put(audioJson(c, collection, id));
                                audioCount++;
                            }
                        } catch (Exception e) {
                            errors.put("Audio " + vol + ": " + e.getClass().getSimpleName() + " " + String.valueOf(e.getMessage()));
                        } finally {
                            try { if (c != null) c.close(); } catch (Exception e) { }
                        }
                    }
                    diag.put("audioCount", audioCount);
                } else {
                    int videoCount = 0;
                    int fallbackCount = 0;
                    Set<String> seenKeys = new HashSet<>();
                    for (String vol : vols) {
                        Cursor c = null;
                        try {
                            Uri collection = MediaStore.Video.Media.getContentUri(vol);
                            List<String> proj = new ArrayList<>();
                            proj.add(MediaStore.Video.Media._ID);
                            proj.add(MediaStore.Video.Media.DISPLAY_NAME);
                            proj.add(MediaStore.Video.Media.DURATION);
                            proj.add(MediaStore.Video.Media.SIZE);
                            proj.add(MediaStore.Video.Media.DATE_MODIFIED);
                            proj.add(MediaStore.Video.Media.DATA);
                            proj.add(MediaStore.Video.Media.MIME_TYPE);
                            proj.add("width");
                            proj.add("height");
                            if (Build.VERSION.SDK_INT >= 29) proj.add(MediaStore.MediaColumns.BUCKET_DISPLAY_NAME);
                            String[] projection = proj.toArray(new String[0]);
                            c = getContentResolver().query(collection, projection, null, null, null);
                            if (c == null) {
                                errors.put("Video query returned no cursor on " + vol);
                                continue;
                            }
                            int idIdx = c.getColumnIndex(MediaStore.Video.Media._ID);
                            if (idIdx < 0) { errors.put("Missing _ID column on " + vol); continue; }
                            while (c.moveToNext()) {
                                try {
                                    long id = c.getLong(idIdx);
                                    String key = vol + ":" + id;
                                    if (seenKeys.contains(key)) continue;
                                    seenKeys.add(key);
                                    items.put(videoJson(c, collection, id, false));
                                    videoCount++;
                                } catch (Exception rowErr) {
                                    errors.put("Video row error: " + String.valueOf(rowErr.getMessage()));
                                }
                            }
                        } catch (Exception e) {
                            errors.put("Video " + vol + ": " + e.getClass().getSimpleName() + " " + String.valueOf(e.getMessage()));
                        } finally {
                            try { if (c != null) c.close(); } catch (Exception e) { }
                        }
                    }

                    // Fallback: MediaStore.Files catches videos that the Video table skipped
                    // (some SD cards, copied files without a video MIME type, and old Android versions).
                    for (String vol : vols) {
                        Cursor c = null;
                        try {
                            Uri filesUri = MediaStore.Files.getContentUri(vol);
                            List<String> proj = new ArrayList<>();
                            proj.add(MediaStore.Files.FileColumns._ID);
                            proj.add(MediaStore.Files.FileColumns.DISPLAY_NAME);
                            proj.add(MediaStore.Files.FileColumns.SIZE);
                            proj.add(MediaStore.Files.FileColumns.DATE_MODIFIED);
                            proj.add(MediaStore.Files.FileColumns.DATA);
                            proj.add(MediaStore.Files.FileColumns.MIME_TYPE);
                            proj.add("duration");
                            proj.add("width");
                            proj.add("height");
                            if (Build.VERSION.SDK_INT >= 29) proj.add(MediaStore.MediaColumns.BUCKET_DISPLAY_NAME);
                            String[] projection = proj.toArray(new String[0]);

                            StringBuilder sel = new StringBuilder();
                            sel.append(MediaStore.Files.FileColumns.MIME_TYPE).append(" LIKE ?");
                            List<String> args = new ArrayList<>();
                            args.add("video/%");
                            for (String ext : VIDEO_EXTS) {
                                sel.append(" OR LOWER(").append(MediaStore.Files.FileColumns.DISPLAY_NAME).append(") LIKE ?");
                                args.add("%." + ext);
                            }
                            c = getContentResolver().query(filesUri, projection, sel.toString(),
                                    args.toArray(new String[0]), null);
                            if (c == null) {
                                errors.put("Files fallback returned no cursor on " + vol);
                                continue;
                            }
                            int idIdx = c.getColumnIndex(MediaStore.Files.FileColumns._ID);
                            if (idIdx < 0) continue;
                            while (c.moveToNext()) {
                                try {
                                    long id = c.getLong(idIdx);
                                    String key = vol + ":" + id;
                                    if (seenKeys.contains(key)) continue;
                                    seenKeys.add(key);
                                    items.put(videoJson(c, filesUri, id, true));
                                    fallbackCount++;
                                } catch (Exception rowErr) {
                                    errors.put("Files row error: " + String.valueOf(rowErr.getMessage()));
                                }
                            }
                        } catch (Exception e) {
                            errors.put("Files " + vol + ": " + e.getClass().getSimpleName() + " " + String.valueOf(e.getMessage()));
                        } finally {
                            try { if (c != null) c.close(); } catch (Exception e) { }
                        }
                    }
                    try { attachSidecarSubtitles(items, vols); } catch (Throwable t) { }
                    diag.put("videoTableCount", videoCount);
                    diag.put("filesFallbackCount", fallbackCount);
                    diag.put("videoCount", videoCount + fallbackCount);
                }
            } catch (Exception e) {
                try { errors.put("Scan failed: " + e.getClass().getSimpleName() + " " + String.valueOf(e.getMessage())); } catch (Exception ex) { }
            }
            try {
                diag.put("errors", errors);
                out.put("items", items);
                out.put("diagnostics", diag);
                if (!out.has("error")) out.put("error", items.length() == 0 ? "empty" : "");
            } catch (Exception e) { }
            return out.toString();
        }

        /** Kept for compatibility with the older JS bridge. Returns the items array only. */
        @JavascriptInterface
        public String queryMediaStore(String kind) {
            try {
                JSONObject res = new JSONObject(scanMediaStore(kind));
                JSONArray items = res.optJSONArray("items");
                return items != null ? items.toString() : "[]";
            } catch (Exception e) {
                return "[]";
            }
        }

        @JavascriptInterface
        public String getMediaThumbnail(String uriStr) {
            try {
                return thumbnailDataUrl(uriStr);
            } catch (Throwable t) {
                Log.e(TAG, "getMediaThumbnail failed", t);
                return null;
            }
        }

        /** Builds a small thumbnail on a background thread and returns at once. */
        @JavascriptInterface
        public void startMediaThumbnail(final String uriStr, final String requestId) {
            final String rid = requestId == null ? "" : requestId;
            try {
                bgPool.execute(() -> {
                    String data = null;
                    try {
                        data = thumbnailDataUrl(uriStr);
                    } catch (Throwable t) {
                        Log.w(TAG, "thumbnail failed: " + t.getClass().getSimpleName() + " " + t.getMessage());
                    }
                    evalJs("window.__playoraThumbResult && window.__playoraThumbResult("
                            + JSONObject.quote(rid) + ", " + (data == null ? "null" : JSONObject.quote(data)) + ")");
                });
            } catch (Throwable t) {
                Log.e(TAG, "could not start thumbnail thread", t);
                evalJs("window.__playoraThumbResult && window.__playoraThumbResult(" + JSONObject.quote(rid) + ", null)");
            }
        }

        @JavascriptInterface
        public void openAppSettings() {
            try {
                Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.fromParts("package", getPackageName(), null));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
            } catch (Exception e) { }
        }

        @JavascriptInterface
        public void pickDocumentTree() {
            pendingTreeUri = null;
            pendingTreeName = null;
            pendingTreeCallback = true;
            runOnUiThread(() -> {
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                try {
                    treePicker.launch(intent);
                } catch (Exception e) {
                    pendingTreeCallback = false;
                    try {
                        webView.evaluateJavascript("window.__playoraTreeResult && window.__playoraTreeResult(null)", null);
                    } catch (Exception ex) { }
                }
            });
        }

        @JavascriptInterface
        public String getMediaStreamUrl(String uri) {
            String url = mediaUrl(uri);
            return url != null ? url : uri;
        }

        /** System music volume, 0..1. */
        @JavascriptInterface
        public float getVolume() {
            try {
                AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                if (am == null) return 1f;
                int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                if (max <= 0) return 1f;
                return (float) am.getStreamVolume(AudioManager.STREAM_MUSIC) / (float) max;
            } catch (Throwable t) {
                return 1f;
            }
        }

        /** System music volume, 0..1. */
        @JavascriptInterface
        public void setVolume(final float value) {
            try {
                final float c = Math.max(0f, Math.min(1f, value));
                final AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                if (am == null) return;
                final int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                final int index = Math.round(c * max);
                runOnUiThread(() -> {
                    try { am.setStreamVolume(AudioManager.STREAM_MUSIC, index, 0); }
                    catch (Throwable t) { Log.w(TAG, "setVolume failed", t); }
                });
            } catch (Throwable t) {
                Log.w(TAG, "setVolume failed", t);
            }
        }

        /** Current screen brightness 0..1: the player's own value, or the phone's system brightness. */
        @JavascriptInterface
        public float getScreenBrightness() {
            try {
                WindowManager.LayoutParams lp = getWindow().getAttributes();
                if (lp.screenBrightness >= 0) return Math.max(0.01f, Math.min(1f, lp.screenBrightness));
                int b = Settings.System.getInt(getContentResolver(), Settings.System.SCREEN_BRIGHTNESS, 128);
                return Math.max(0.01f, Math.min(1f, b / 255f));
            } catch (Throwable t) {
                return 1f;
            }
        }

        /** Screen brightness 0..1, or -1 to return to the system brightness. */
        @JavascriptInterface
        public void setScreenBrightness(final float value) {
            runOnUiThread(() -> {
                try {
                    WindowManager.LayoutParams lp = getWindow().getAttributes();
                    lp.screenBrightness = value < 0
                            ? WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
                            : Math.max(0.01f, Math.min(1f, value));
                    getWindow().setAttributes(lp);
                } catch (Throwable t) {
                    Log.w(TAG, "setScreenBrightness failed", t);
                }
            });
        }

        /** 'auto' follows the phone rotation (both landscape sides), 'landscape' and 'portrait' lock, 'default' returns to portrait. */
        @JavascriptInterface
        public void setOrientation(final String mode) {
            runOnUiThread(() -> {
                try {
                    int o;
                    if ("landscape".equals(mode)) o = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE;
                    else if ("portrait".equals(mode)) o = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT;
                    else if ("auto".equals(mode)) o = ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR;
                    else o = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT;
                    setRequestedOrientation(o);
                    Log.i(TAG, "orientation mode=" + mode);
                } catch (Throwable t) {
                    Log.w(TAG, "setOrientation failed", t);
                }
            });
        }

        /** Immersive full-screen video: true hides the status bar and navigation bar, false restores them. */
        @JavascriptInterface
        public void setImmersive(final boolean enabled) {
            applyImmersive(enabled);
        }

        /**
         * Video playback with edge-to-edge rendering: the status bar and navigation bar stay
         * visible with a fully transparent background, and the WebView draws the movie behind
         * them. No layout space is reserved for the bars. false restores the normal app window.
         */
        @JavascriptInterface
        public void setVideoEdgeToEdge(final boolean enabled) {
            applyVideoEdgeToEdge(enabled);
        }

        /**
         * Status bar during video playback: true shows the transparent status bar over the video
         * (when the player controls are visible); false hides it completely (controls hidden).
         */
        @JavascriptInterface
        public void setVideoStatusBarVisible(final boolean visible) {
            applyVideoStatusBarVisible(visible);
        }

        /** Cached thumbnail data URL only (no generation). Returns null when nothing is cached. */
        @JavascriptInterface
        public String getCachedThumbnail(final String uriStr) {
            try {
                return thumbnailCachedOnly(uriStr);
            } catch (Throwable t) {
                return null;
            }
        }

        /** Remove one cached thumbnail (for example when the video file changed). */
        @JavascriptInterface
        public void invalidateMediaThumbnail(final String uriStr) {
            try {
                if (uriStr == null || uriStr.isEmpty()) return;
                thumbMem.remove(uriStr);
                File f = new File(thumbDiskDir(), thumbKey(uriStr));
                if (f.exists()) f.delete();
            } catch (Throwable t) { /* ignore */ }
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            try {
                if (Build.VERSION.SDK_INT >= 33 && !granted("android.permission.POST_NOTIFICATIONS")) {
                    runOnUiThread(() -> {
                        try { notificationPermissionLauncher.launch("android.permission.POST_NOTIFICATIONS"); }
                        catch (Throwable t) { Log.w(TAG, "notification permission request failed", t); }
                    });
                }
            } catch (Throwable t) {
                Log.w(TAG, "notification permission request failed", t);
            }
        }

        @JavascriptInterface
        public void startMediaSession(final String title, final boolean playing, final boolean hasPrev, final boolean hasNext) {
            sendPlaybackIntent(PlaybackService.ACTION_UPDATE, title, playing, hasPrev, hasNext);
        }

        @JavascriptInterface
        public void updateMediaSession(final String title, final boolean playing, final boolean hasPrev, final boolean hasNext) {
            sendPlaybackIntent(PlaybackService.ACTION_UPDATE, title, playing, hasPrev, hasNext);
        }

        @JavascriptInterface
        public void stopMediaSession() {
            try {
                stopService(new Intent(MainActivity.this, PlaybackService.class));
            } catch (Throwable t) {
                Log.w(TAG, "stopMediaSession failed", t);
            }
        }

        /** Saves a PNG screenshot to Pictures/PLAYORA. Returns a message or null. */
        @JavascriptInterface
        public String saveScreenshot(String dataUrl, String name) {
            try {
                if (dataUrl == null || dataUrl.isEmpty()) return null;
                int comma = dataUrl.indexOf(',');
                String b64 = comma >= 0 ? dataUrl.substring(comma + 1) : dataUrl;
                byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
                String safe = (name == null || name.isEmpty()) ? "playora-frame.png" : name.replaceAll("[^A-Za-z0-9._-]", "_");
                if (!safe.toLowerCase(Locale.US).endsWith(".png")) safe = safe + ".png";
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.Images.Media.DISPLAY_NAME, safe);
                cv.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
                if (Build.VERSION.SDK_INT >= 29) cv.put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/PLAYORA");
                Uri uri = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cv);
                if (uri == null) return null;
                OutputStream os = getContentResolver().openOutputStream(uri);
                if (os == null) return null;
                os.write(bytes);
                os.close();
                Log.i(TAG, "screenshot saved " + safe);
                return "Saved to Pictures/PLAYORA/" + safe;
            } catch (Throwable t) {
                Log.e(TAG, "saveScreenshot failed", t);
                return null;
            }
        }

        /** Runs on a background thread. Returns JSON { status, body } or { status: 0, error }. */
        @JavascriptInterface
        public String httpRequest(String method, String urlStr, String headersJson, String body) {
            JSONObject out = new JSONObject();
            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) new URL(urlStr).openConnection();
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(25000);
                conn.setInstanceFollowRedirects(true);
                conn.setRequestMethod(method == null || method.isEmpty() ? "GET" : method.toUpperCase(Locale.US));
                conn.setRequestProperty("User-Agent", "PLAYORA v4.3.0");
                if (headersJson != null && !headersJson.isEmpty()) {
                    try {
                        JSONObject h = new JSONObject(headersJson);
                        java.util.Iterator<String> it = h.keys();
                        while (it.hasNext()) {
                            String k = it.next();
                            String v = h.optString(k, "");
                            if (k != null && !k.isEmpty()) conn.setRequestProperty(k, v);
                        }
                    } catch (Throwable t) { }
                }
                boolean hasBody = body != null && !body.isEmpty() && !"GET".equalsIgnoreCase(method) && !"HEAD".equalsIgnoreCase(method);
                if (hasBody) {
                    conn.setDoOutput(true);
                    OutputStream os = conn.getOutputStream();
                    os.write(body.getBytes(StandardCharsets.UTF_8));
                    os.flush();
                    os.close();
                }
                int status = conn.getResponseCode();
                InputStream in = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                StringBuilder sb = new StringBuilder();
                if (in != null) {
                    BufferedReader br = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
                    char[] buf = new char[8192];
                    int n;
                    while ((n = br.read(buf)) > 0 && sb.length() < 4000000) sb.append(buf, 0, n);
                    br.close();
                }
                out.put("status", status);
                out.put("body", sb.toString());
            } catch (Throwable t) {
                try {
                    out.put("status", 0);
                    out.put("body", "");
                    out.put("error", t.getClass().getSimpleName() + ": " + t.getMessage());
                } catch (Throwable t2) { }
            } finally {
                try { if (conn != null) conn.disconnect(); } catch (Throwable t) { }
            }
            return out.toString();
        }

        /** Async HTTP request: runs on a worker thread, answer goes to window.__playoraHttpResult. */
        @JavascriptInterface
        public void startHttpRequest(final String method, final String url, final String headersJson, final String body, final String requestId) {
            final String rid = requestId == null ? "" : requestId;
            try {
                httpPool.execute(() -> {
                    String json;
                    try {
                        json = PlayoraBridge.this.httpRequest(method, url, headersJson, body);
                    } catch (Throwable t) {
                        try {
                            JSONObject o = new JSONObject();
                            o.put("status", 0);
                            o.put("body", "");
                            o.put("error", t.getClass().getSimpleName() + ": " + t.getMessage());
                            json = o.toString();
                        } catch (Throwable t2) {
                            json = "{\"status\":0,\"body\":\"\",\"error\":\"request_failed\"}";
                        }
                    }
                    evalJs("window.__playoraHttpResult && window.__playoraHttpResult("
                            + JSONObject.quote(rid) + ", " + JSONObject.quote(json) + ")");
                });
            } catch (Throwable t) {
                evalJs("window.__playoraHttpResult && window.__playoraHttpResult(" + JSONObject.quote(rid)
                        + ", \"{\\\"status\\\":0,\\\"body\\\":\\\"\\\",\\\"error\\\":\\\"busy\\\"}\")");
            }
        }

        /** Extract embedded subtitle tracks on a background thread. Answer goes to window.__playoraSubsResult. */
        @JavascriptInterface
        public void startExtractSubtitles(final String videoUrl, final String requestId) {
            final String rid = requestId == null ? "" : requestId;
            try {
                bgPool.execute(() -> {
                    String json;
                    try {
                        long t0 = System.currentTimeMillis();
                        json = extractSubtitlesJson(videoUrl);
                        Log.i(TAG, "subtitle extraction done in " + (System.currentTimeMillis() - t0) + " ms");
                    } catch (Throwable t) {
                        Log.e(TAG, "subtitle extraction failed", t);
                        json = "{\"tracks\":[]}";
                    }
                    evalJs("window.__playoraSubsResult && window.__playoraSubsResult("
                            + JSONObject.quote(rid) + ", " + JSONObject.quote(json) + ")");
                });
            } catch (Throwable t) {
                evalJs("window.__playoraSubsResult && window.__playoraSubsResult(" + JSONObject.quote(rid) + ", \"{\\\"tracks\\\":[]}\")");
            }
        }

        /** OpenSubtitles movie hash + file size for the current video. Answer goes to window.__playoraHashResult. */
        @JavascriptInterface
        public void subtitleFileHash(final String videoUrl, final String requestId) {
            final String rid = requestId == null ? "" : requestId;
            try {
                bgPool.execute(() -> {
                    String json;
                    try {
                        json = computeOpenSubtitlesHash(videoUrl);
                    } catch (Throwable t) {
                        Log.w(TAG, "subtitle file hash failed: " + t.getMessage());
                        json = "{}";
                    }
                    evalJs("window.__playoraHashResult && window.__playoraHashResult("
                            + JSONObject.quote(rid) + ", " + JSONObject.quote(json) + ")");
                });
            } catch (Throwable t) {
                evalJs("window.__playoraHashResult && window.__playoraHashResult(" + JSONObject.quote(rid) + ", \"{}\")");
            }
        }

        /** Turn the system Picture-in-Picture window on or off for the current video. */
        @JavascriptInterface
        public void setPipEnabled(final boolean enabled, final int width, final int height) {
            runOnUiThread(() -> {
                try {
                    pipEnabled = enabled;
                    if (width > 0 && height > 0) { pipWidth = width; pipHeight = height; }
                    applyPipParams();
                } catch (Throwable t) {
                    Log.w(TAG, "setPipEnabled failed", t);
                }
            });
        }

        /** Opens the Picture-in-Picture window now (from the player button). */
        @JavascriptInterface
        public void enterPip() {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= 26) {
                        applyPipParams();
                        enterPictureInPictureMode();
                    }
                } catch (Throwable t) {
                    Log.w(TAG, "enterPip failed", t);
                }
            });
        }

        /** Full media session update from the music engine or video player. */
        @JavascriptInterface
        public void updateMediaSessionFull(String payloadJson) {
            try {
                if (payloadJson == null || payloadJson.isEmpty()) return;
                sendPlaybackFullIntent(new JSONObject(payloadJson));
            } catch (Throwable t) {
                Log.w(TAG, "updateMediaSessionFull failed", t);
            }
        }

        /** Home-screen widgets: music and video state from the WebView. Runs off the JS thread. */
        @JavascriptInterface
        public void updateWidget(String payloadJson) {
            try {
                if (payloadJson == null || payloadJson.isEmpty()) return;
                final String json = payloadJson;
                final Context appCtx = getApplicationContext();
                widgetPool.execute(() -> {
                    try { PlayoraWidgets.update(appCtx, json); }
                    catch (Throwable t) { Log.w(TAG, "widget update failed", t); }
                });
            } catch (Throwable t) {
                Log.w(TAG, "updateWidget failed", t);
            }
        }

        /** File actions: share, delete, rename, move to private storage, extract audio, trim, tags. */
        @JavascriptInterface
        public void startFileAction(final String payloadJson, final String requestId) {
            final String rid = requestId == null ? "" : requestId;
            final AtomicBoolean cancel = new AtomicBoolean(false);
            if (!rid.isEmpty()) fileActionCancels.put(rid, cancel);
            String parsedAct = "";
            try { parsedAct = new JSONObject(payloadJson == null || payloadJson.isEmpty() ? "{}" : payloadJson).optString("action", ""); } catch (Throwable ignored) { }
            final String act = parsedAct;
            if ("delete".equals(act) || "rename".equals(act)) {
                if (!rid.isEmpty()) fileActionCancels.remove(rid);
                startConfirmedMediaOp(payloadJson, rid);
                return;
            }
            final boolean convert = "convertAudio".equals(act);
            try {
                (convert ? convertPool : bgPool).execute(() -> {
                    String json;
                    try {
                        long t0 = System.currentTimeMillis();
                        json = performFileAction(payloadJson, rid, cancel);
                        Log.i(TAG, "file action " + act + " done in " + (System.currentTimeMillis() - t0) + " ms");
                    } catch (Throwable t) {
                        Log.e(TAG, "file action failed", t);
                        json = fileJson(false, t.getClass().getSimpleName() + ": " + t.getMessage(), null, null, null, null);
                    } finally {
                        if (!rid.isEmpty()) fileActionCancels.remove(rid);
                    }
                    evalJs("window.__playoraFileResult && window.__playoraFileResult("
                            + JSONObject.quote(rid) + ", " + JSONObject.quote(json) + ")");
                });
            } catch (Throwable t) {
                if (!rid.isEmpty()) fileActionCancels.remove(rid);
                Log.e(TAG, "could not start file action", t);
                evalJs("window.__playoraFileResult && window.__playoraFileResult("
                        + JSONObject.quote(rid) + ", " + JSONObject.quote(fileJson(false, "busy", null, null, null, null)) + ")");
            }
        }

        /** Ask a running file action (for example Convert to MP3) to stop safely. */
        @JavascriptInterface
        public void cancelFileAction(String requestId) {
            try {
                if (requestId == null) return;
                AtomicBoolean flag = fileActionCancels.get(requestId);
                if (flag != null) flag.set(true);
            } catch (Throwable t) {
                Log.w(TAG, "cancelFileAction failed", t);
            }
        }
    }

    /**
     * OpenSubtitles movie hash: sum of the first and last 64 KiB as little-endian 64-bit
     * numbers, printed as 16 hex digits. File size goes with it (moviebytesize).
     */
    private static String fileJson(boolean ok, String error, String name, String message, String url, String path) {
        JSONObject o = new JSONObject();
        try {
            o.put("ok", ok);
            if (error != null) o.put("error", error);
            if (name != null) o.put("name", name);
            if (message != null) o.put("message", message);
            if (url != null) o.put("url", url);
            if (path != null) o.put("path", path);
        } catch (Exception e) { }
        return o.toString();
    }

    private static String safeFileName(String raw, String fallback) {
        String n = raw == null ? "" : raw.replaceAll("[^A-Za-z0-9._ ()-]", "_").trim();
        if (n.isEmpty()) n = fallback;
        return n;
    }

    private String performFileAction(String payloadJson, String requestId, AtomicBoolean cancelFlag) {
        try {
            JSONObject p = new JSONObject(payloadJson == null || payloadJson.isEmpty() ? "{}" : payloadJson);
            String action = p.optString("action", "");
            if ("share".equals(action)) return actionShare(p);
            if ("shareMultiple".equals(action)) return actionShareMultiple(p);
            if ("delete".equals(action)) return actionDelete(p);
            if ("rename".equals(action)) return actionRename(p);
            if ("private".equals(action)) return actionPrivate(p);
            if ("convertAudio".equals(action)) return actionConvertAudio(p, requestId, cancelFlag);
            if ("trim".equals(action)) return actionTrim(p);
            if ("metadata".equals(action)) return actionMetadata(p);
            return fileJson(false, "Unknown file action.", null, null, null, null);
        } catch (Throwable t) {
            Log.e(TAG, "performFileAction failed", t);
            return fileJson(false, t.getClass().getSimpleName() + ": " + t.getMessage(), null, null, null, null);
        }
    }

    private String actionShare(JSONObject p) {
        final Uri uri = Uri.parse(p.optString("uri", ""));
        final String name = p.optString("name", "file");
        String mime = p.optString("mime", "");
        if (mime.isEmpty()) { try { mime = getContentResolver().getType(uri); } catch (Throwable t) { mime = ""; } }
        final String mimeFinal = (mime == null || mime.isEmpty()) ? "*/*" : mime;
        runOnUiThread(() -> {
            try {
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(mimeFinal);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.putExtra(Intent.EXTRA_SUBJECT, name);
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivity(Intent.createChooser(send, "Share " + name));
            } catch (Throwable t) {
                Log.w(TAG, "share failed", t);
            }
        });
        return fileJson(true, null, name, "Share sheet opened.", null, null);
    }

    /** Share several selected files at once with Android's native multi-file share sheet. */
    private String actionShareMultiple(JSONObject p) {
        try {
            JSONArray arr = p.optJSONArray("items");
            ArrayList<Uri> uris = new ArrayList<>();
            if (arr != null) {
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject it = arr.optJSONObject(i);
                    if (it == null) continue;
                    String us = it.optString("uri", "");
                    if (us.isEmpty()) continue;
                    try { uris.add(Uri.parse(us)); } catch (Throwable t) { }
                }
            }
            if (uris.isEmpty()) return fileJson(false, "No files to share.", null, null, null, null);
            String mime = p.optString("mime", "");
            if (mime.isEmpty()) { try { mime = getContentResolver().getType(uris.get(0)); } catch (Throwable t) { mime = ""; } }
            final String mimeFinal = (mime == null || mime.isEmpty()) ? "*/*" : mime;
            final int count = uris.size();
            final String subject = p.optString("name", count + " files");
            if (count == 1) {
                final Uri one = uris.get(0);
                runOnUiThread(() -> {
                    try {
                        Intent send = new Intent(Intent.ACTION_SEND);
                        send.setType(mimeFinal);
                        send.putExtra(Intent.EXTRA_STREAM, one);
                        send.putExtra(Intent.EXTRA_SUBJECT, subject);
                        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivity(Intent.createChooser(send, "Share " + subject));
                    } catch (Throwable t) { Log.w(TAG, "share failed", t); }
                });
                return fileJson(true, null, subject, "Share sheet opened.", null, null);
            }
            final ArrayList<Uri> list = uris;
            runOnUiThread(() -> {
                try {
                    Intent send = new Intent(Intent.ACTION_SEND_MULTIPLE);
                    send.setType(mimeFinal);
                    send.putParcelableArrayListExtra(Intent.EXTRA_STREAM, list);
                    send.putExtra(Intent.EXTRA_SUBJECT, subject);
                    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(Intent.createChooser(send, "Share " + count + " files"));
                } catch (Throwable t) { Log.w(TAG, "multi share failed", t); }
            });
            return fileJson(true, null, subject, "Share sheet opened.", null, null);
        } catch (Throwable t) {
            return fileJson(false, "Android could not share these files: " + t.getMessage(), null, null, null, null);
        }
    }

    private static String cancelledFileJson(String error, String name) {
        JSONObject o = new JSONObject();
        try {
            o.put("ok", false);
            o.put("cancelled", true);
            if (error != null) o.put("error", error);
            if (name != null && !name.isEmpty()) o.put("name", name);
        } catch (Exception e) { }
        return o.toString();
    }

    /** True when a query still finds the media row. null when the check itself failed. */
    private Boolean uriExists(Uri uri) {
        Cursor c = null;
        try {
            c = getContentResolver().query(uri, new String[]{ MediaStore.MediaColumns._ID }, null, null, null);
            if (c == null) return null;
            return c.moveToFirst();
        } catch (Throwable t) {
            return null;
        } finally {
            try { if (c != null) c.close(); } catch (Throwable t2) { }
        }
    }

    /** Direct MediaStore delete. On Android 9 and older also removes the real file if needed. */
    private int directDelete(Uri uri) {
        int n = 0;
        String dataPath = null;
        if (Build.VERSION.SDK_INT <= 28) {
            Cursor c = null;
            try {
                c = getContentResolver().query(uri, new String[]{ MediaStore.MediaColumns.DATA }, null, null, null);
                if (c != null && c.moveToFirst()) {
                    int i = c.getColumnIndex(MediaStore.MediaColumns.DATA);
                    if (i >= 0) dataPath = c.getString(i);
                }
            } catch (Throwable t) { /* ignore */ } finally { try { if (c != null) c.close(); } catch (Throwable t) { } }
        }
        try {
            n = getContentResolver().delete(uri, null, null);
        } catch (SecurityException se) {
            if (dataPath == null) throw se;
        }
        if (n <= 0 && dataPath != null && Build.VERSION.SDK_INT <= 28) {
            try {
                File f = new File(dataPath);
                if (f.exists() && f.delete()) n = 1;
            } catch (Throwable t) { /* ignore */ }
        }
        return n;
    }

    /** Direct rename through MediaStore, with a real-file fallback on Android 9 and older. */
    private boolean directRename(Uri uri, String newName) {
        ContentValues cv = new ContentValues();
        cv.put(MediaStore.MediaColumns.DISPLAY_NAME, newName);
        try {
            int n = getContentResolver().update(uri, cv, null, null);
            if (n > 0) return true;
        } catch (RecoverableSecurityException rse) {
            throw rse;
        } catch (SecurityException se) {
            if (Build.VERSION.SDK_INT >= 29) throw se;
        } catch (Throwable t) {
            Log.w(TAG, "MediaStore rename failed: " + t.getMessage());
        }
        if (Build.VERSION.SDK_INT <= 28) {
            Cursor c = null;
            try {
                String path = null;
                c = getContentResolver().query(uri, new String[]{ MediaStore.MediaColumns.DATA }, null, null, null);
                if (c != null) {
                    if (c.moveToFirst()) {
                        int idx = c.getColumnIndex(MediaStore.MediaColumns.DATA);
                        if (idx >= 0) path = c.getString(idx);
                    }
                    c.close();
                }
                if (path != null && !path.isEmpty()) {
                    File src = new File(path);
                    File dst = new File(src.getParentFile(), newName);
                    if (src.exists() && src.renameTo(dst)) {
                        ContentValues cv2 = new ContentValues();
                        cv2.put(MediaStore.MediaColumns.DATA, dst.getAbsolutePath());
                        cv2.put(MediaStore.MediaColumns.DISPLAY_NAME, newName);
                        try { getContentResolver().update(uri, cv2, null, null); } catch (Throwable t) { }
                        return true;
                    }
                }
            } catch (Throwable t) {
                Log.w(TAG, "file rename failed: " + t.getMessage());
            } finally {
                try { if (c != null) c.close(); } catch (Throwable t) { }
            }
        }
        return false;
    }

    /**
     * Delete or rename with the Android system confirmation when Android requires it.
     * Returns a JSON result when the work is finished here, or null when the system
     * confirmation screen was opened (the result is sent later by mediaOpLauncher).
     */
    private String beginMediaOp(String payloadJson, String rid) {
        JSONObject p;
        try {
            p = new JSONObject(payloadJson == null || payloadJson.isEmpty() ? "{}" : payloadJson);
        } catch (Throwable t) {
            return fileJson(false, "Bad file request.", null, null, null, null);
        }
        final String action = p.optString("action", "");
        final String uriStr = p.optString("uri", "");
        final String name = p.optString("name", "");
        final String newName = safeFileName(p.optString("name", ""), "file");
        final boolean isDelete = "delete".equals(action);
        if (!isDelete && !"rename".equals(action)) return fileJson(false, "Unknown file action.", null, null, null, null);
        if (uriStr.isEmpty()) {
            return fileJson(false, isDelete ? "This item has no Android media link to delete." : "This item has no Android media link to rename.", name, null, null, null);
        }
        final Uri uri = Uri.parse(uriStr);

        // 1. Try the direct path first: works for files PLAYORA created and on older Android.
        IntentSender sender = null;
        String directError = null;
        try {
            if (isDelete) {
                int n = directDelete(uri);
                Boolean exists = uriExists(uri);
                if (n > 0 && exists != Boolean.TRUE) {
                    return fileJson(true, null, name, "Deleted.", null, null);
                }
                directError = "Android did not confirm the deletion.";
            } else {
                if (directRename(uri, newName)) {
                    return fileJson(true, null, newName, "Renamed.", null, null);
                }
                directError = "Android did not confirm the rename.";
            }
        } catch (RecoverableSecurityException rse) {
            // Android 10: the exception carries the system consent intent.
            try {
                if (Build.VERSION.SDK_INT >= 29) {
                    sender = rse.getUserAction().getActionIntent().getIntentSender();
                }
            } catch (Throwable t) { sender = null; }
        } catch (SecurityException se) {
            directError = se.getMessage() != null ? se.getMessage() : directError;
        } catch (Throwable t) {
            directError = t.getMessage() != null ? t.getMessage() : directError;
        }

        // 2. Android 11+: ask Android for its own delete / write confirmation dialog.
        if (sender == null && Build.VERSION.SDK_INT >= 30) {
            try {
                PendingIntent pi = isDelete
                        ? MediaStore.createDeleteRequest(getContentResolver(), Collections.singletonList(uri))
                        : MediaStore.createWriteRequest(getContentResolver(), Collections.singletonList(uri));
                sender = pi.getIntentSender();
            } catch (Throwable t) {
                Log.w(TAG, "media confirmation request failed: " + t.getMessage());
                String msg = isDelete
                        ? "Android did not delete the file. It may be protected by another app or on a read-only card."
                        : "Android did not rename the file.";
                return fileJson(false, msg, name, null, null, null);
            }
        }
        if (sender == null) {
            String msg = isDelete
                    ? "Android did not delete the file. It may be protected by another app or on a read-only card."
                    : "Android did not rename the file.";
            if (directError != null && !directError.isEmpty()) msg = msg + " (" + directError + ")";
            return fileJson(false, msg, name, null, null, null);
        }

        final PendingMediaOp op = new PendingMediaOp();
        op.requestId = rid;
        op.action = action;
        op.uri = uriStr;
        op.name = name;
        op.newName = newName;
        synchronized (this) { pendingMediaOp = op; }
        final IntentSender fs = sender;
        runOnUiThread(() -> {
            try {
                mediaOpLauncher.launch(new IntentSenderRequest.Builder(fs).build());
            } catch (Throwable t) {
                synchronized (MainActivity.this) { pendingMediaOp = null; }
                String err = "Android could not open the confirmation screen: " + t.getMessage();
                evalJs("window.__playoraFileResult && window.__playoraFileResult("
                        + JSONObject.quote(rid) + ", " + JSONObject.quote(fileJson(false, err, name, null, null, null)) + ")");
            }
        });
        return null;
    }

    /** Runs after the user approved the Android confirmation dialog, then checks the result. */
    private String finishConfirmedMediaOp(PendingMediaOp op) {
        Uri uri = Uri.parse(op.uri);
        if ("delete".equals(op.action)) {
            for (int attempt = 0; attempt < 3; attempt++) {
                try { directDelete(uri); } catch (Throwable t) { Log.w(TAG, "confirmed delete failed: " + t.getMessage()); }
                Boolean exists = uriExists(uri);
                if (exists == Boolean.FALSE) {
                    return fileJson(true, null, op.name, "Deleted.", null, null);
                }
                try { Thread.sleep(160); } catch (InterruptedException ie) { Thread.currentThread().interrupt(); break; }
            }
            return fileJson(false, "Android approved the delete, but the file is still on the phone. It may be on a read-only card or open in another app.", op.name, null, null, null);
        }
        try {
            if (directRename(uri, op.newName)) {
                return fileJson(true, null, op.newName, "Renamed.", null, null);
            }
        } catch (Throwable t) {
            Log.w(TAG, "confirmed rename failed: " + t.getMessage());
        }
        return fileJson(false, "Android approved the rename, but the file name did not change.", op.name, null, null, null);
    }

    /** Runs the delete/rename flow on a background thread and sends one result. */
    private void startConfirmedMediaOp(final String payloadJson, final String rid) {
        try {
            bgPool.execute(() -> {
                String immediate;
                try {
                    immediate = beginMediaOp(payloadJson, rid);
                } catch (Throwable t) {
                    Log.e(TAG, "media action failed", t);
                    immediate = fileJson(false, "Android could not start the change: " + t.getMessage(), null, null, null, null);
                }
                if (immediate != null) {
                    evalJs("window.__playoraFileResult && window.__playoraFileResult("
                            + JSONObject.quote(rid) + ", " + JSONObject.quote(immediate) + ")");
                }
            });
        } catch (Throwable t) {
            evalJs("window.__playoraFileResult && window.__playoraFileResult("
                    + JSONObject.quote(rid) + ", " + JSONObject.quote(fileJson(false, "Android is busy. Try again in a moment.", null, null, null, null)) + ")");
        }
    }

    private String actionDelete(JSONObject p) {
        Uri uri = Uri.parse(p.optString("uri", ""));
        try {
            int n = directDelete(uri);
            Boolean exists = uriExists(uri);
            if (n > 0 && exists != Boolean.TRUE) return fileJson(true, null, p.optString("name", ""), "Deleted.", null, null);
            return fileJson(false, "Android did not delete the file. It may be protected by another app or on a read-only card.", null, null, null, null);
        } catch (Throwable t) {
            return fileJson(false, "Android did not delete the file: " + t.getMessage(), null, null, null, null);
        }
    }

    private String actionRename(JSONObject p) {
        Uri uri = Uri.parse(p.optString("uri", ""));
        String name = safeFileName(p.optString("name", ""), "file");
        try {
            ContentValues cv = new ContentValues();
            cv.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            int n = getContentResolver().update(uri, cv, null, null);
            if (n > 0) return fileJson(true, null, name, "Renamed.", null, null);
        } catch (Throwable t) {
            Log.w(TAG, "MediaStore rename failed: " + t.getMessage());
        }
        // Older Android versions: rename the real file when the path is available.
        try {
            Cursor c = getContentResolver().query(uri, new String[]{ MediaStore.MediaColumns.DATA }, null, null, null);
            String path = null;
            if (c != null) {
                if (c.moveToFirst()) { int idx = c.getColumnIndex(MediaStore.MediaColumns.DATA); if (idx >= 0) path = c.getString(idx); }
                c.close();
            }
            if (path != null && !path.isEmpty()) {
                File src = new File(path);
                File dst = new File(src.getParentFile(), name);
                if (src.exists() && src.renameTo(dst)) {
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.MediaColumns.DATA, dst.getAbsolutePath());
                    cv.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                    try { getContentResolver().update(uri, cv, null, null); } catch (Throwable t) { }
                    return fileJson(true, null, name, "Renamed.", null, null);
                }
            }
        } catch (Throwable t) {
            Log.w(TAG, "file rename failed: " + t.getMessage());
        }
        return fileJson(false, "Android did not rename the file.", null, null, null, null);
    }

    private String actionPrivate(JSONObject p) {
        Uri uri = Uri.parse(p.optString("uri", ""));
        String name = safeFileName(p.optString("name", ""), "video.mp4");
        File dir = new File(getFilesDir(), "private");
        if (!dir.exists() && !dir.mkdirs()) return fileJson(false, "PLAYORA could not open its private folder.", null, null, null, null);
        File dest = new File(dir, name);
        int seq = 1;
        while (dest.exists()) {
            int dot = name.lastIndexOf('.');
            String base = dot > 0 ? name.substring(0, dot) : name;
            String ext = dot > 0 ? name.substring(dot) : "";
            dest = new File(dir, base + "-" + (++seq) + ext);
        }
        InputStream in = null;
        FileOutputStream fos = null;
        try {
            in = getContentResolver().openInputStream(uri);
            if (in == null) return fileJson(false, "The file could not be read.", null, null, null, null);
            fos = new FileOutputStream(dest);
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) fos.write(buf, 0, n);
            fos.flush();
            fos.close(); fos = null;
            in.close(); in = null;
        } catch (Throwable t) {
            try { if (fos != null) fos.close(); } catch (Throwable t2) { }
            try { if (in != null) in.close(); } catch (Throwable t2) { }
            dest.delete();
            return fileJson(false, "The file could not be copied to private storage: " + t.getMessage(), null, null, null, null);
        }
        // Remove the original from shared storage so other apps can no longer see it.
        boolean removed = false;
        try { removed = getContentResolver().delete(uri, null, null) > 0; } catch (Throwable t) { Log.w(TAG, "private delete failed: " + t.getMessage()); }
        if (!removed) {
            try {
                Cursor c = getContentResolver().query(uri, new String[]{ MediaStore.MediaColumns.DATA }, null, null, null);
                if (c != null) {
                    if (c.moveToFirst()) { int idx = c.getColumnIndex(MediaStore.MediaColumns.DATA); if (idx >= 0) { File orig = new File(c.getString(idx)); if (orig.exists()) removed = orig.delete(); } }
                    c.close();
                }
            } catch (Throwable t) { Log.w(TAG, "private original remove failed: " + t.getMessage()); }
        }
        if (!removed) {
            dest.delete();
            return fileJson(false, "PLAYORA could not remove the original file, so it was not locked. The file is still in its old place.", null, null, null, null);
        }
        ensureMediaServer();
        String url = null;
        try {
            if (mediaPort > 0) url = "http://127.0.0.1:" + mediaPort + "/private?name=" + URLEncoder.encode(dest.getName(), "UTF-8");
        } catch (Throwable t) { }
        return fileJson(true, null, dest.getName(), "Moved to private storage.", url, "PLAYORA private storage/" + dest.getName());
    }

    /**
     * Convert to MP3: decode the video's real audio stream, encode it to MP3 with Jump3r
     * (LAME), verify the result, then save it into Music/PLAYORA (or Music / Downloads).
     * Returns the new MediaStore item so PLAYORA Music shows it at once. The video is untouched.
     */
    private String actionConvertAudio(JSONObject p, String requestId, AtomicBoolean cancelFlag) {
        Uri uri;
        try { uri = Uri.parse(p.optString("uri", "")); } catch (Throwable t) { uri = null; }
        if (uri == null || uri.toString().isEmpty()) {
            return fileJson(false, "Convert needs a file from the device media library.", null, null, null, null);
        }
        String raw = safeFileName(p.optString("name", ""), "video.mp4");
        int dot = raw.lastIndexOf('.');
        String base = dot > 0 ? raw.substring(0, dot) : raw;
        if (base.trim().isEmpty()) base = "audio";

        // User file name, always saved with the real .mp3 extension.
        String wanted = p.optString("outputName", "").trim();
        if (wanted.isEmpty()) wanted = base + ".mp3";
        wanted = safeFileName(wanted, base + ".mp3");
        int wdot = wanted.lastIndexOf('.');
        String outName = (wdot > 0 ? wanted.substring(0, wdot) : wanted) + ".mp3";

        // Destination folder: only these shared folders are allowed.
        String folder = p.optString("folder", "Music/PLAYORA");
        if (!"Music".equals(folder) && !"Downloads".equals(folder) && !"Music/PLAYORA".equals(folder)) {
            folder = "Music/PLAYORA";
        }
        int bitrate = p.optInt("bitrate", 192);
        if (Build.VERSION.SDK_INT < 29 && !granted("android.permission.WRITE_EXTERNAL_STORAGE")) {
            return fileJson(false, "PLAYORA needs storage permission to save audio on this Android version. Allow storage access in Settings and try again.", null, null, null, null);
        }

        // Tags: use the video's own tags when it has them, otherwise "Artist - Title" from the file name.
        String title = "", artist = "", album = "";
        MediaMetadataRetriever mmr = null;
        try {
            mmr = new MediaMetadataRetriever();
            mmr.setDataSource(this, uri);
            title = nonEmpty(mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE));
            artist = nonEmpty(mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST));
            album = nonEmpty(mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM));
        } catch (Throwable ignored) {
        } finally {
            try { if (mmr != null) mmr.release(); } catch (Throwable ignored) { }
        }
        String parsedTitle = base, parsedArtist = "";
        int dash = base.indexOf(" - ");
        if (dash > 0) {
            parsedArtist = base.substring(0, dash).trim();
            parsedTitle = base.substring(dash + 3).trim();
        }
        if (title.isEmpty()) title = parsedTitle.isEmpty() ? base : parsedTitle;
        if (artist.isEmpty()) artist = parsedArtist.isEmpty() ? "Unknown Artist" : parsedArtist;
        if (album.isEmpty()) album = "Unknown Album";

        File tmp = new File(getCacheDir(), "playora-audio-" + System.currentTimeMillis() + "-" + (int) (Math.random() * 100000) + ".mp3");
        sendFileProgress(requestId, 0, "Preparing…");
        try {
            final long[] lastPercent = { -2 };
            Mp3Converter.Result result = Mp3Converter.convert(this, uri, tmp, bitrate, new Mp3Converter.Listener() {
                @Override
                public void onProgress(int percent, String stage) {
                    if (percent == lastPercent[0]) return;
                    lastPercent[0] = percent;
                    sendFileProgress(requestId, percent, stage);
                }

                @Override
                public boolean isCancelled() {
                    return cancelFlag != null && cancelFlag.get();
                }
            });
            if (cancelFlag != null && cancelFlag.get()) throw new Mp3Converter.CancelledException();

            sendFileProgress(requestId, 99, "Saving to " + folder + "…");
            JSONObject saved = saveMp3ToMediaStore(tmp, outName, folder, title, artist, album, result.durationMs, tmp.length());
            if (cancelFlag != null && cancelFlag.get()) {
                // Cancelled in the last moment: remove the just-saved library entry again.
                try {
                    String u = saved.optString("uri", "");
                    if (!u.isEmpty()) getContentResolver().delete(Uri.parse(u), null, null);
                } catch (Throwable ignored) { }
                throw new Mp3Converter.CancelledException();
            }
            if (!saved.optBoolean("ok", false)) {
                return fileJson(false, saved.optString("error", "Android could not save the MP3 file."), null, null, null, null);
            }
            sendFileProgress(requestId, 100, "Done");
            JSONObject out = new JSONObject();
            String finalName = saved.optString("name", outName);
            out.put("ok", true);
            out.put("name", finalName);
            out.put("uri", saved.optString("uri", ""));
            String url = mediaUrl(saved.optString("uri", ""));
            if (url != null) out.put("url", url);
            out.put("mediaId", saved.optString("mediaId", ""));
            out.put("fileId", saved.optString("fileId", ""));
            out.put("title", saved.optString("title", title));
            out.put("artist", saved.optString("artist", artist));
            out.put("album", saved.optString("album", album));
            out.put("duration", saved.optDouble("duration", result.durationMs / 1000.0));
            out.put("size", saved.optLong("size", tmp.length()));
            out.put("path", saved.optString("path", folder + "/" + finalName));
            out.put("lastModified", saved.optLong("lastModified", System.currentTimeMillis()));
            out.put("format", "mp3");
            out.put("mime", "audio/mpeg");
            out.put("bitrate", result.bitrateKbps);
            out.put("message", "Saved " + finalName + " in " + folder + " (" + result.bitrateKbps + " kbps MP3). It is now in PLAYORA Music. The original video is unchanged.");
            return out.toString();
        } catch (Mp3Converter.CancelledException ce) {
            sendFileProgress(requestId, -1, "Cancelled");
            JSONObject o = new JSONObject();
            try {
                o.put("ok", false);
                o.put("cancelled", true);
                o.put("error", "Conversion cancelled. No file was saved.");
            } catch (Exception ignored) { }
            return o.toString();
        } catch (Throwable t) {
            Log.e(TAG, "convert audio failed", t);
            String m = t.getMessage();
            if (m == null || m.isEmpty()) m = t.getClass().getSimpleName();
            return fileJson(false, "Conversion failed: " + m, null, null, null, null);
        } finally {
            try { if (tmp.exists()) tmp.delete(); } catch (Throwable ignored) { }
        }
    }

    private void sendFileProgress(String requestId, int percent, String stage) {
        if (requestId == null || requestId.isEmpty()) return;
        try {
            evalJs("window.__playoraFileProgress && window.__playoraFileProgress("
                    + JSONObject.quote(requestId) + ", " + percent + ", "
                    + JSONObject.quote(stage == null ? "" : stage) + ")");
        } catch (Throwable ignored) { }
    }

    private static String nonEmpty(String s) {
        return s == null ? "" : s.trim();
    }

    /** Pick a display name that is not already in the audio library, so nothing is overwritten. */
    private String uniqueAudioName(Uri collection, String wanted) {
        String base = wanted;
        if (base.toLowerCase(Locale.US).endsWith(".mp3")) base = base.substring(0, base.length() - 4);
        for (int i = 0; i < 1000; i++) {
            String name = i == 0 ? base + ".mp3" : base + " (" + (i + 1) + ").mp3";
            Cursor c = null;
            try {
                c = getContentResolver().query(collection, new String[]{ MediaStore.Audio.Media._ID },
                        MediaStore.Audio.Media.DISPLAY_NAME + "=?", new String[]{ name }, null);
                if (c == null || !c.moveToFirst()) return name;
            } catch (Throwable t) {
                return name;
            } finally {
                try { if (c != null) c.close(); } catch (Throwable ignored) { }
            }
        }
        return base + "-" + System.currentTimeMillis() + ".mp3";
    }

    private static File uniqueAudioFile(File dir, String wanted) {
        String base = wanted;
        if (base.toLowerCase(Locale.US).endsWith(".mp3")) base = base.substring(0, base.length() - 4);
        File f = new File(dir, base + ".mp3");
        for (int i = 2; f.exists() && i < 1000; i++) f = new File(dir, base + " (" + i + ").mp3");
        return f;
    }

    /**
     * Save a finished MP3 into the shared audio library and return its real MediaStore row.
     * Android 10+: scoped storage through MediaStore with IS_PENDING, so no extra permission is
     * needed. Android 7-9: write the file into Music/Downloads and add it with MediaScanner.
     */
    private JSONObject saveMp3ToMediaStore(File src, String requestedName, String folder, String title, String artist, String album, long durationMs, long sizeBytes) {
        JSONObject out = new JSONObject();
        ContentResolver cr = getContentResolver();
        Uri savedUri = null;
        String actualName = requestedName;
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                Uri collection = MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
                actualName = uniqueAudioName(collection, requestedName);
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.MediaColumns.DISPLAY_NAME, actualName);
                cv.put(MediaStore.MediaColumns.MIME_TYPE, "audio/mpeg");
                cv.put(MediaStore.MediaColumns.RELATIVE_PATH, folder + "/");
                cv.put(MediaStore.MediaColumns.IS_PENDING, 1);
                cv.put(MediaStore.Audio.Media.TITLE, title);
                cv.put(MediaStore.Audio.Media.ARTIST, artist);
                cv.put(MediaStore.Audio.Media.ALBUM, album);
                try { cv.put(MediaStore.Audio.Media.IS_MUSIC, 1); } catch (Throwable ignored) { }
                Uri pending;
                try {
                    pending = cr.insert(collection, cv);
                } catch (IllegalArgumentException iae) {
                    // Some Android versions reject IS_MUSIC on insert.
                    cv.remove(MediaStore.Audio.Media.IS_MUSIC);
                    pending = cr.insert(collection, cv);
                }
                if (pending == null) {
                    out.put("ok", false);
                    out.put("error", "Android could not create the MP3 file in " + folder + ".");
                    return out;
                }
                try (InputStream in = new FileInputStream(src); OutputStream os = cr.openOutputStream(pending, "w")) {
                    if (os == null) throw new IOException("The audio file could not be opened for writing.");
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
                    os.flush();
                } catch (Throwable t) {
                    try { cr.delete(pending, null, null); } catch (Throwable ignored) { }
                    out.put("ok", false);
                    out.put("error", "The MP3 could not be written to " + folder + ": " + t.getMessage());
                    return out;
                }
                ContentValues done = new ContentValues();
                done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                cr.update(pending, done, null, null);
                savedUri = pending;
            } else {
                File dir;
                if ("Downloads".equals(folder)) dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                else if ("Music".equals(folder)) dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MUSIC);
                else dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MUSIC), "PLAYORA");
                if (!dir.exists() && !dir.mkdirs()) {
                    out.put("ok", false);
                    out.put("error", "PLAYORA could not create the folder " + folder + ".");
                    return out;
                }
                File dest = uniqueAudioFile(dir, requestedName);
                actualName = dest.getName();
                try (InputStream in = new FileInputStream(src); OutputStream os = new FileOutputStream(dest)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
                    os.flush();
                } catch (Throwable t) {
                    try { dest.delete(); } catch (Throwable ignored) { }
                    out.put("ok", false);
                    out.put("error", "The MP3 could not be written to " + folder + ": " + t.getMessage());
                    return out;
                }
                final CountDownLatch latch = new CountDownLatch(1);
                final Uri[] scanned = { null };
                try {
                    MediaScannerConnection.scanFile(this, new String[]{ dest.getAbsolutePath() }, new String[]{ "audio/mpeg" }, (path, uri) -> {
                        scanned[0] = uri;
                        latch.countDown();
                    });
                    latch.await(20, TimeUnit.SECONDS);
                } catch (Throwable ignored) { }
                savedUri = scanned[0];
                if (savedUri == null) {
                    try (Cursor c = cr.query(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, new String[]{ MediaStore.Audio.Media._ID },
                            MediaStore.Audio.Media.DATA + "=?", new String[]{ dest.getAbsolutePath() }, null)) {
                        if (c != null && c.moveToFirst()) savedUri = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, c.getLong(0));
                    } catch (Throwable ignored) { }
                }
                if (savedUri == null) {
                    try {
                        ContentValues v = new ContentValues();
                        v.put(MediaStore.Audio.Media.DATA, dest.getAbsolutePath());
                        v.put(MediaStore.Audio.Media.DISPLAY_NAME, actualName);
                        v.put(MediaStore.Audio.Media.MIME_TYPE, "audio/mpeg");
                        v.put(MediaStore.Audio.Media.TITLE, title);
                        v.put(MediaStore.Audio.Media.ARTIST, artist);
                        v.put(MediaStore.Audio.Media.ALBUM, album);
                        savedUri = cr.insert(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, v);
                    } catch (Throwable ignored) { }
                } else {
                    try {
                        ContentValues v = new ContentValues();
                        v.put(MediaStore.Audio.Media.TITLE, title);
                        v.put(MediaStore.Audio.Media.ARTIST, artist);
                        v.put(MediaStore.Audio.Media.ALBUM, album);
                        cr.update(savedUri, v, null, null);
                    } catch (Throwable ignored) { }
                }
                if (savedUri == null) {
                    out.put("ok", false);
                    out.put("error", "The MP3 was saved in " + folder + "/" + actualName + ", but Android did not add it to the media library.");
                    return out;
                }
            }

            // Read back the saved row, so PLAYORA gets the real MediaStore id, name and metadata.
            long id = 0;
            String name = actualName, t = title, a = artist, al = album, path = folder + "/" + actualName, mime = "audio/mpeg";
            long durMs = durationMs, size = sizeBytes, modified = System.currentTimeMillis();
            Cursor c = null;
            try {
                String[] cols = new String[]{
                        MediaStore.Audio.Media._ID, MediaStore.Audio.Media.DISPLAY_NAME, MediaStore.Audio.Media.TITLE,
                        MediaStore.Audio.Media.ARTIST, MediaStore.Audio.Media.ALBUM, MediaStore.Audio.Media.DURATION,
                        MediaStore.Audio.Media.SIZE, MediaStore.Audio.Media.DATE_MODIFIED, MediaStore.Audio.Media.DATA,
                        MediaStore.Audio.Media.MIME_TYPE
                };
                c = cr.query(savedUri, cols, null, null, null);
                if (c != null && c.moveToFirst()) {
                    long rowId = safeLong(c, c.getColumnIndex(MediaStore.Audio.Media._ID));
                    if (rowId > 0) id = rowId;
                    String dn = safeName(c, c.getColumnIndex(MediaStore.Audio.Media.DISPLAY_NAME));
                    if (!dn.isEmpty()) name = dn;
                    String rt = safeName(c, c.getColumnIndex(MediaStore.Audio.Media.TITLE));
                    if (!rt.isEmpty()) t = rt;
                    String ra = safeName(c, c.getColumnIndex(MediaStore.Audio.Media.ARTIST));
                    if (!ra.isEmpty()) a = ra;
                    String ral = safeName(c, c.getColumnIndex(MediaStore.Audio.Media.ALBUM));
                    if (!ral.isEmpty()) al = ral;
                    long rd = safeLong(c, c.getColumnIndex(MediaStore.Audio.Media.DURATION));
                    if (rd > 0) durMs = rd;
                    long rs = safeLong(c, c.getColumnIndex(MediaStore.Audio.Media.SIZE));
                    if (rs > 0) size = rs;
                    long rm = safeLong(c, c.getColumnIndex(MediaStore.Audio.Media.DATE_MODIFIED));
                    if (rm > 0) modified = rm * 1000;
                    String rp = safeName(c, c.getColumnIndex(MediaStore.Audio.Media.DATA));
                    if (!rp.isEmpty()) path = rp;
                    String rmi = safeName(c, c.getColumnIndex(MediaStore.Audio.Media.MIME_TYPE));
                    if (!rmi.isEmpty()) mime = rmi;
                }
            } catch (Throwable ignored) {
            } finally {
                try { if (c != null) c.close(); } catch (Throwable ignored) { }
            }
            if (id <= 0) { try { id = ContentUris.parseId(savedUri); } catch (Throwable ignored) { } }
            out.put("ok", true);
            out.put("uri", savedUri.toString());
            out.put("mediaId", id > 0 ? String.valueOf(id) : "");
            out.put("fileId", id > 0 ? "native:" + id : "");
            out.put("name", name);
            out.put("title", t);
            out.put("artist", a);
            out.put("album", al);
            out.put("duration", durMs / 1000.0);
            out.put("size", size);
            out.put("path", path);
            out.put("lastModified", modified);
            out.put("mime", mime);
            return out;
        } catch (Throwable t) {
            Log.e(TAG, "save MP3 failed", t);
            try {
                out.put("ok", false);
                out.put("error", "The MP3 could not be saved: " + t.getMessage());
            } catch (Exception ignored) { }
            return out;
        }
    }

    private String actionTrim(JSONObject p) {
        Uri uri = Uri.parse(p.optString("uri", ""));
        long startUs = Math.max(0, p.optLong("startMs", 0)) * 1000L;
        long endUs = Math.max(0, p.optLong("endMs", 0)) * 1000L;
        String raw = safeFileName(p.optString("name", ""), "video.mp4");
        int dot = raw.lastIndexOf('.');
        String base = dot > 0 ? raw.substring(0, dot) : raw;
        if (endUs > 0 && endUs <= startUs) return fileJson(false, "The end time must be after the start time.", null, null, null, null);
        MediaExtractor ex = null;
        MediaMuxer mux = null;
        File tmp = null;
        try {
            ex = new MediaExtractor();
            ex.setDataSource(this, uri, null);
            int n = ex.getTrackCount();
            int[] map = new int[n];
            boolean[] isVideo = new boolean[n];
            for (int i = 0; i < n; i++) map[i] = -1;
            tmp = new File(getCacheDir(), "playora-trim-" + System.currentTimeMillis() + ".mp4");
            mux = new MediaMuxer(tmp.getAbsolutePath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
            boolean any = false;
            for (int i = 0; i < n; i++) {
                MediaFormat f = ex.getTrackFormat(i);
                String m = f.getString(MediaFormat.KEY_MIME);
                if (m == null) continue;
                boolean v = m.startsWith("video/");
                boolean a = m.startsWith("audio/");
                if (!v && !a) continue;
                map[i] = mux.addTrack(f);
                isVideo[i] = v;
                any = true;
            }
            if (!any) { ex.release(); ex = null; mux.release(); mux = null; tmp.delete(); return fileJson(false, "No video or audio track was found in this file.", null, null, null, null); }
            for (int i = 0; i < n; i++) if (map[i] >= 0) ex.selectTrack(i);
            mux.start();
            ByteBuffer buf = ByteBuffer.allocate(1024 * 1024);
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            boolean videoStarted = false;
            int count = 0;
            while (true) {
                int tr = ex.getSampleTrackIndex();
                if (tr < 0) break;
                long t = ex.getSampleTime();
                if (t < 0) break;
                if (t < startUs) { if (!ex.advance()) break; continue; }
                if (endUs > 0 && t > endUs) break;
                if (map[tr] >= 0) {
                    boolean key = (ex.getSampleFlags() & MediaExtractor.SAMPLE_FLAG_SYNC) != 0;
                    if (isVideo[tr] && !videoStarted && !key) { if (!ex.advance()) break; continue; }
                    int size = ex.readSampleData(buf, 0);
                    if (size > 0) {
                        info.offset = 0; info.size = size; info.presentationTimeUs = t;
                        info.flags = key ? MediaCodec.BUFFER_FLAG_KEY_FRAME : 0;
                        try {
                            mux.writeSampleData(map[tr], buf, info);
                            count++;
                            if (isVideo[tr]) videoStarted = true;
                        } catch (Throwable we) { Log.w(TAG, "trim write skipped: " + we.getMessage()); }
                    }
                }
                if (!ex.advance()) break;
            }
            mux.stop();
            mux.release();
            mux = null;
            ex.release();
            ex = null;
            if (count == 0) { tmp.delete(); return fileJson(false, "The selected range has no video data.", null, null, null, null); }
            String outName = base + "-trim.mp4";
            boolean saved = saveToMediaStore(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, outName, "video/mp4", "Movies/PLAYORA", tmp);
            tmp.delete();
            if (!saved) return fileJson(false, "Android could not save the trimmed video.", null, null, null, null);
            return fileJson(true, null, outName, "Trimmed copy saved as " + outName + " in Movies/PLAYORA. The original file is unchanged. Refresh the library in Settings to see the new file in Videos.", null, null);
        } catch (Throwable t) {
            Log.e(TAG, "trim failed", t);
            return fileJson(false, "Trim failed: " + t.getMessage(), null, null, null, null);
        } finally {
            try { if (mux != null) { mux.stop(); mux.release(); } } catch (Throwable t) { }
            try { if (ex != null) ex.release(); } catch (Throwable t) { }
            try { if (tmp != null && tmp.exists()) tmp.delete(); } catch (Throwable t) { }
        }
    }

    private String actionMetadata(JSONObject p) {
        Uri uri = Uri.parse(p.optString("uri", ""));
        try {
            ContentValues cv = new ContentValues();
            cv.put(MediaStore.Audio.Media.TITLE, p.optString("title", ""));
            cv.put(MediaStore.Audio.Media.ARTIST, p.optString("artist", ""));
            cv.put(MediaStore.Audio.Media.ALBUM, p.optString("album", ""));
            int n = getContentResolver().update(uri, cv, null, null);
            if (n > 0) return fileJson(true, null, null, "Song information saved.", null, null);
            return fileJson(false, "Android did not allow the tag change. The song information was updated in PLAYORA only.", null, null, null, null);
        } catch (Throwable t) {
            return fileJson(false, "Android did not allow the tag change: " + t.getMessage(), null, null, null, null);
        }
    }

    /** Copy a temporary file into the shared media library (Music/PLAYORA or Movies/PLAYORA on Android 10+). */
    private boolean saveToMediaStore(Uri collection, String displayName, String mime, String relativePath, File src) {
        InputStream in = null;
        OutputStream os = null;
        Uri out = null;
        try {
            ContentValues cv = new ContentValues();
            cv.put(MediaStore.MediaColumns.DISPLAY_NAME, displayName);
            cv.put(MediaStore.MediaColumns.MIME_TYPE, mime);
            if (Build.VERSION.SDK_INT >= 29) cv.put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath);
            out = getContentResolver().insert(collection, cv);
            if (out == null) return false;
            in = new FileInputStream(src);
            os = getContentResolver().openOutputStream(out);
            if (os == null) { in.close(); in = null; return false; }
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
            os.flush();
            return true;
        } catch (Throwable t) {
            Log.e(TAG, "saveToMediaStore failed", t);
            return false;
        } finally {
            try { if (os != null) os.close(); } catch (Throwable t) { }
            try { if (in != null) in.close(); } catch (Throwable t) { }
        }
    }

    private String computeOpenSubtitlesHash(String videoUrl) {
        JSONObject out = new JSONObject();
        try {
            Uri uri = resolveMediaUri(videoUrl);
            if (uri == null) return out.toString();
            long size = -1;
            String scheme = uri.getScheme();
            if ("file".equals(scheme)) {
                File f = new File(uri.getPath());
                if (f.exists() && f.isFile()) {
                    size = f.length();
                    if (size >= 65536L * 2) {
                        try (java.io.RandomAccessFile raf = new java.io.RandomAccessFile(f, "r")) {
                            long h = hashTwoBlocks(raf, size);
                            out.put("hash", String.format(Locale.US, "%016x", h));
                            out.put("size", size);
                        }
                    }
                    return out.toString();
                }
                return out.toString();
            }
            AssetFileDescriptor afd = null;
            try {
                afd = getContentResolver().openAssetFileDescriptor(uri, "r");
                if (afd != null && afd.getLength() >= 0) size = afd.getLength();
            } catch (Throwable t) { /* some providers do not support descriptors */ }
            if (size < 0) {
                Cursor c = null;
                try {
                    c = getContentResolver().query(uri, new String[]{ OpenableColumns.SIZE }, null, null, null);
                    if (c != null && c.moveToFirst()) {
                        int idx = c.getColumnIndex(OpenableColumns.SIZE);
                        if (idx >= 0 && !c.isNull(idx)) size = c.getLong(idx);
                    }
                } catch (Throwable t) { /* ignore */ } finally { try { if (c != null) c.close(); } catch (Throwable t) { } }
            }
            if (size < 65536 * 2) {
                try { if (afd != null) afd.close(); } catch (Throwable t) { }
                return out.toString();
            }
            long sum = 0;
            InputStream first = null;
            InputStream last = null;
            try {
                if (afd != null) {
                    first = afd.createInputStream();
                } else {
                    first = getContentResolver().openInputStream(uri);
                }
                if (first == null) return out.toString();
                sum += sumBlock(first);
                if (afd != null) {
                    last = afd.createInputStream();
                } else {
                    last = getContentResolver().openInputStream(uri);
                }
                if (last != null) {
                    long skip = size - 65536;
                    long left = skip;
                    while (left > 0) {
                        long s = last.skip(left);
                        if (s <= 0) break;
                        left -= s;
                    }
                    sum += sumBlock(last);
                }
            } finally {
                try { if (first != null) first.close(); } catch (Throwable t) { }
                try { if (last != null) last.close(); } catch (Throwable t) { }
                try { if (afd != null) afd.close(); } catch (Throwable t) { }
            }
            out.put("hash", String.format(Locale.US, "%016x", sum));
            out.put("size", size);
        } catch (Throwable t) {
            Log.w(TAG, "openSubtitles hash failed: " + t.getMessage());
        }
        return out.toString();
    }

    private static long sumBlock(InputStream in) throws java.io.IOException {
        byte[] buf = new byte[65536];
        int off = 0;
        while (off < buf.length) {
            int n = in.read(buf, off, buf.length - off);
            if (n <= 0) break;
            off += n;
        }
        long sum = 0;
        for (int i = 0; i + 8 <= off; i += 8) {
            long v = 0;
            for (int b = 7; b >= 0; b--) v = (v << 8) | (buf[i + b] & 0xffL);
            sum += v;
        }
        return sum;
    }

    private static long hashTwoBlocks(java.io.RandomAccessFile raf, long size) throws java.io.IOException {
        byte[] buf = new byte[65536];
        raf.seek(0);
        raf.readFully(buf, 0, 65536);
        long sum = 0;
        for (int i = 0; i < 65536; i += 8) {
            long v = 0;
            for (int b = 7; b >= 0; b--) v = (v << 8) | (buf[i + b] & 0xffL);
            sum += v;
        }
        raf.seek(Math.max(0, size - 65536));
        raf.readFully(buf, 0, 65536);
        for (int i = 0; i < 65536; i += 8) {
            long v = 0;
            for (int b = 7; b >= 0; b--) v = (v << 8) | (buf[i + b] & 0xffL);
            sum += v;
        }
        return sum;
    }

    /** Find .srt/.vtt/.ass/.ssa files in the same folder as each video (best effort). */
    private void attachSidecarSubtitles(JSONArray items, List<String> vols) {
        try {
            Map<String, List<JSONObject>> byFolder = new HashMap<>();
            for (String vol : vols) {
                Cursor c = null;
                try {
                    Uri filesUri = MediaStore.Files.getContentUri(vol);
                    String[] proj = new String[]{ MediaStore.Files.FileColumns._ID, MediaStore.Files.FileColumns.DISPLAY_NAME, MediaStore.Files.FileColumns.DATA };
                    String sel = "LOWER(" + MediaStore.Files.FileColumns.DISPLAY_NAME + ") LIKE ? OR LOWER(" + MediaStore.Files.FileColumns.DISPLAY_NAME + ") LIKE ? OR LOWER(" + MediaStore.Files.FileColumns.DISPLAY_NAME + ") LIKE ? OR LOWER(" + MediaStore.Files.FileColumns.DISPLAY_NAME + ") LIKE ?";
                    c = getContentResolver().query(filesUri, proj, sel, new String[]{ "%.srt", "%.vtt", "%.ass", "%.ssa" }, null);
                    if (c == null) continue;
                    int idIdx = c.getColumnIndex(MediaStore.Files.FileColumns._ID);
                    int nameIdx = c.getColumnIndex(MediaStore.Files.FileColumns.DISPLAY_NAME);
                    int dataIdx = c.getColumnIndex(MediaStore.Files.FileColumns.DATA);
                    while (c.moveToNext()) {
                        String name = safeName(c, nameIdx);
                        String path = safeName(c, dataIdx);
                        if (name.isEmpty() || path.isEmpty()) continue;
                        int slash = path.lastIndexOf('/');
                        if (slash <= 0) continue;
                        String folder = path.substring(0, slash);
                        long id = safeLong(c, idIdx);
                        JSONObject sub = new JSONObject();
                        sub.put("name", name);
                        sub.put("uri", ContentUris.withAppendedId(filesUri, id).toString());
                        sub.put("url", mediaUrl(ContentUris.withAppendedId(filesUri, id).toString()));
                        List<JSONObject> list = byFolder.get(folder);
                        if (list == null) { list = new ArrayList<>(); byFolder.put(folder, list); }
                        list.add(sub);
                    }
                } catch (Throwable t) {
                    Log.w(TAG, "sidecar subtitle query failed on " + vol + ": " + t.getMessage());
                } finally {
                    try { if (c != null) c.close(); } catch (Throwable t) { }
                }
            }
            if (byFolder.isEmpty()) return;
            for (int i = 0; i < items.length(); i++) {
                try {
                    JSONObject v = items.getJSONObject(i);
                    String path = v.optString("path", "");
                    String fileName = v.optString("name", "");
                    int slash = path.lastIndexOf('/');
                    if (slash <= 0 || fileName.isEmpty()) continue;
                    List<JSONObject> subs = byFolder.get(path.substring(0, slash));
                    if (subs == null || subs.isEmpty()) continue;
                    String base = fileName.contains(".") ? fileName.substring(0, fileName.lastIndexOf('.')).toLowerCase(Locale.US) : fileName.toLowerCase(Locale.US);
                    JSONArray arr = new JSONArray();
                    for (JSONObject sub : subs) {
                        String sn = sub.optString("name", "").toLowerCase(Locale.US);
                        String sb = sn.contains(".") ? sn.substring(0, sn.lastIndexOf('.')) : sn;
                        if (sb.equals(base) || sb.startsWith(base + ".") || sb.startsWith(base + "_") || sb.startsWith(base + "-")) {
                            arr.put(sub);
                        }
                    }
                    if (arr.length() > 0) v.put("subtitles", arr);
                } catch (Throwable t) { /* skip one item */ }
            }
        } catch (Throwable t) {
            Log.w(TAG, "sidecar subtitle attach failed: " + t.getMessage());
        }
    }

    private File thumbDiskDir() {
        File dir = new File(getCacheDir(), "thumbs");
        if (!dir.exists()) { try { dir.mkdirs(); } catch (Throwable t) { } }
        return dir;
    }

    private static String thumbKey(String uri) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-1");
            byte[] d = md.digest(uri.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : d) sb.append(String.format("%02x", b));
            return sb.toString() + ".txt";
        } catch (Throwable t) {
            return Math.abs(uri.hashCode()) + ".txt";
        }
    }

    /** Cached thumbnail only: memory first, then the disk cache. Never builds a new bitmap. */
    private String thumbnailCachedOnly(String uriStr) {
        if (uriStr == null || uriStr.isEmpty()) return null;
        String mem = thumbMem.get(uriStr);
        if (mem != null && mem.startsWith("data:image")) return mem;
        try {
            File f = new File(thumbDiskDir(), thumbKey(uriStr));
            if (!f.exists() || f.length() <= 0 || f.length() > 600000) return null;
            byte[] buf = new byte[(int) f.length()];
            FileInputStream in = new FileInputStream(f);
            int off = 0;
            try {
                while (off < buf.length) {
                    int n = in.read(buf, off, buf.length - off);
                    if (n <= 0) break;
                    off += n;
                }
            } finally { try { in.close(); } catch (Throwable t) { } }
            String data = new String(buf, 0, off, StandardCharsets.UTF_8);
            if (data.startsWith("data:image")) {
                thumbMem.put(uriStr, data);
                return data;
            }
        } catch (Throwable t) { /* ignore cache errors */ }
        return null;
    }

    private final AtomicInteger thumbPuts = new AtomicInteger(0);

    /** Keeps the thumbnail disk cache bounded: old files are removed after a full cache. */
    private void pruneThumbDiskIfNeeded() {
        try {
            if (thumbPuts.incrementAndGet() % 100 != 0) return;
            File[] files = thumbDiskDir().listFiles();
            if (files == null || files.length <= 900) return;
            long cutoff = System.currentTimeMillis() - 30L * 24 * 3600 * 1000;
            int removed = 0;
            for (File f : files) {
                if (f == null || !f.isFile()) continue;
                if (f.lastModified() < cutoff || files.length - removed > 900) {
                    if (f.delete()) removed++;
                }
            }
        } catch (Throwable t) { /* cache trim is best effort */ }
    }

    private void putThumbCache(String uriStr, String data) {
        if (uriStr == null || data == null || !data.startsWith("data:image")) return;
        thumbMem.put(uriStr, data);
        try {
            File f = new File(thumbDiskDir(), thumbKey(uriStr));
            File tmp = new File(thumbDiskDir(), thumbKey(uriStr) + ".tmp");
            FileOutputStream fos = new FileOutputStream(tmp);
            try { fos.write(data.getBytes(StandardCharsets.UTF_8)); fos.flush(); } finally { try { fos.close(); } catch (Throwable t) { } }
            if (!tmp.renameTo(f)) { try { f.delete(); tmp.renameTo(f); } catch (Throwable t) { } }
            pruneThumbDiskIfNeeded();
        } catch (Throwable t) { /* disk cache is best effort */ }
    }

    /** True when a thumbnail is nearly all black, so it is not shown as a black card. */
    private static boolean isMostlyBlack(Bitmap bmp) {
        try {
            if (bmp == null) return true;
            int w = bmp.getWidth(), h = bmp.getHeight();
            if (w <= 0 || h <= 0) return true;
            int dark = 0, total = 0;
            int stepX = Math.max(1, w / 16), stepY = Math.max(1, h / 10);
            for (int y = stepY / 2; y < h; y += stepY) {
                for (int x = stepX / 2; x < w; x += stepX) {
                    int p = bmp.getPixel(x, y);
                    int lum = (Color.red(p) * 299 + Color.green(p) * 587 + Color.blue(p) * 114) / 1000;
                    if (lum < 16) dark++;
                    total++;
                }
            }
            return total > 0 && dark >= total * 0.98;
        } catch (Throwable t) { return false; }
    }

    private String thumbnailDataUrl(String uriStr) {
        if (uriStr == null || uriStr.isEmpty()) return null;
        // 1. Cached thumbnail: instant, no rebuilding.
        String cached = thumbnailCachedOnly(uriStr);
        if (cached != null) return cached;
        Bitmap bmp = null;
        try {
            Uri uri = Uri.parse(uriStr);
            if (Build.VERSION.SDK_INT >= 29) {
                try {
                    bmp = getContentResolver().loadThumbnail(uri, new Size(320, 180), null);
                } catch (Exception e) { bmp = null; }
            }
            boolean isImage = uriStr.contains("/images/") || uriStr.startsWith("content://media/external/images");
            if (bmp == null) {
                try {
                    String idStr = uri.getLastPathSegment();
                    if (idStr != null) {
                        long id = Long.parseLong(idStr);
                        bmp = isImage
                                ? MediaStore.Images.Thumbnails.getThumbnail(getContentResolver(), id, MediaStore.Images.Thumbnails.MINI_KIND, null)
                                : MediaStore.Video.Thumbnails.getThumbnail(getContentResolver(), id,
                                MediaStore.Video.Thumbnails.MINI_KIND, null);
                    }
                } catch (Exception e) { bmp = null; }
            }
            // A black frame is not useful: try a frame from the file itself (videos only).
            if (!isImage && (bmp == null || isMostlyBlack(bmp))) {
                if (bmp != null) { try { bmp.recycle(); } catch (Throwable t) { } bmp = null; }
                MediaMetadataRetriever mmr = null;
                try {
                    mmr = new MediaMetadataRetriever();
                    mmr.setDataSource(this, uri);
                    String durMs = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
                    long durUs = 0;
                    try { durUs = (durMs == null ? 0 : Long.parseLong(durMs)) * 1000L; } catch (Throwable t) { durUs = 0; }
                    Bitmap frame = null;
                    if (durUs > 4_000_000L) frame = mmr.getFrameAtTime(Math.min(durUs / 10, 20_000_000L), MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
                    if (frame == null) frame = mmr.getFrameAtTime(-1, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
                    if (frame != null) {
                        int fw = frame.getWidth(), fh = frame.getHeight();
                        if (fw > 320 || fh > 320) {
                            float s = 320f / Math.max(fw, fh);
                            Bitmap scaled = Bitmap.createScaledBitmap(frame, Math.max(1, Math.round(fw * s)), Math.max(1, Math.round(fh * s)), true);
                            if (scaled != frame) { try { frame.recycle(); } catch (Throwable t) { } }
                            frame = scaled;
                        }
                        if (!isMostlyBlack(frame)) bmp = frame; else { try { frame.recycle(); } catch (Throwable t) { } }
                    }
                } catch (Throwable t) { /* ignore */ }
                finally { try { if (mmr != null) mmr.release(); } catch (Throwable t) { } }
            }
            if (bmp == null) return null;
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            bmp.compress(Bitmap.CompressFormat.JPEG, 68, bos);
            try { bmp.recycle(); } catch (Exception e) { }
            String data = "data:image/jpeg;base64," + Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP);
            putThumbCache(uriStr, data);
            return data;
        } catch (Throwable t) {
            Log.w(TAG, "thumbnail build failed: " + t.getMessage());
            return null;
        }
    }

    private String mediaUrl(String uri) {
        if (uri == null) return null;
        if (!uri.startsWith("content://")) return uri;
        ensureMediaServer();
        if (mediaPort <= 0) return uri;
        try {
            return "http://127.0.0.1:" + mediaPort + "/media?u=" + URLEncoder.encode(uri, "UTF-8");
        } catch (Exception e) {
            return uri;
        }
    }

    /**
     * Immersive playback. With decorFitsSystemWindows(false) the WebView fills the whole screen
     * (also behind the display cutout) and the system bars are hidden. They come back when the
     * video player closes. BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE lets the user swipe them in.
     */
    private void applyImmersive(final boolean on) {
        runOnUiThread(() -> {
            try {
                immersiveMode = on;
                if (on) edgeToEdgeVideo = false;
                if (on) videoStatusBarVisible = true;
                Window window = getWindow();
                WindowCompat.setDecorFitsSystemWindows(window, !on);
                WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
                if (controller != null) {
                    controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                    if (on) controller.hide(WindowInsetsCompat.Type.systemBars());
                    else controller.show(WindowInsetsCompat.Type.systemBars());
                }
                if (Build.VERSION.SDK_INT >= 28) {
                    WindowManager.LayoutParams lp = window.getAttributes();
                    lp.layoutInDisplayCutoutMode = on
                            ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                            : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT;
                    window.setAttributes(lp);
                }
                if (Build.VERSION.SDK_INT < 30) {
                    View decor = window.getDecorView();
                    decor.setSystemUiVisibility(on
                            ? (View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION)
                            : View.SYSTEM_UI_FLAG_VISIBLE);
                }
                if (!on) {
                    View d = window.getDecorView();
                    d.postDelayed(this::notifyWebViewResize, 50);
                    d.postDelayed(this::notifyWebViewResize, 260);
                }
                Log.i(TAG, "immersive=" + on);
            } catch (Throwable t) {
                Log.w(TAG, "applyImmersive failed", t);
            }
        });
    }

    /**
     * Transparent, always-visible system bars for video playback (edge-to-edge).
     * decorFitsSystemWindows(false) lets the WebView fill the whole screen, including the area
     * behind the status bar and navigation bar. The bars keep their icons (clock, battery,
     * network, notifications) but draw no background, so the movie plays underneath them.
     */
    private void applyVideoEdgeToEdge(final boolean on) {
        runOnUiThread(() -> {
            try {
                boolean wasEdge = edgeToEdgeVideo;
                edgeToEdgeVideo = on;
                if (on && !wasEdge) videoStatusBarVisible = true;
                Window window = getWindow();
                View decor = window.getDecorView();
                if (on) immersiveMode = false;
                WindowCompat.setDecorFitsSystemWindows(window, !on);
                WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decor);
                if (on) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
                    window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
                    window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
                    window.setStatusBarColor(Color.TRANSPARENT);
                    window.setNavigationBarColor(Color.TRANSPARENT);
                    if (Build.VERSION.SDK_INT >= 29) {
                        window.setStatusBarContrastEnforced(false);
                        window.setNavigationBarContrastEnforced(false);
                    }
                    if (Build.VERSION.SDK_INT >= 28) {
                        WindowManager.LayoutParams lp = window.getAttributes();
                        lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                        window.setAttributes(lp);
                    }
                    if (Build.VERSION.SDK_INT < 30) {
                        int base = View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
                        decor.setSystemUiVisibility(videoStatusBarVisible ? base
                                : (base | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION));
                    }
                    if (controller != null) {
                        controller.setAppearanceLightStatusBars(false);
                        controller.setAppearanceLightNavigationBars(false);
                        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                        if (videoStatusBarVisible) controller.show(WindowInsetsCompat.Type.systemBars());
                        else controller.hide(WindowInsetsCompat.Type.systemBars());
                    }
                } else {
                    if (controller != null) {
                        controller.setAppearanceLightStatusBars(false);
                        controller.show(WindowInsetsCompat.Type.systemBars());
                    }
                    window.setStatusBarColor(Color.parseColor("#070B09"));
                    window.setNavigationBarColor(Color.parseColor("#070B09"));
                    if (Build.VERSION.SDK_INT >= 28) {
                        WindowManager.LayoutParams lp = window.getAttributes();
                        lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT;
                        window.setAttributes(lp);
                    }
                    if (Build.VERSION.SDK_INT >= 29) {
                        window.setStatusBarContrastEnforced(false);
                        window.setNavigationBarContrastEnforced(false);
                    }
                    if (Build.VERSION.SDK_INT < 30) decor.setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
                    // Tell the web UI that the bars no longer overlay the page.
                    evalJs("window.__playoraInsets && window.__playoraInsets(0,0,0,0)");
                    // The window switched back from edge-to-edge. Android can keep the old measured
                    // size for one frame (an empty strip at an edge). Ask for a fresh layout twice
                    // and tell the page to recalculate its size.
                    decor.postDelayed(this::notifyWebViewResize, 40);
                    decor.postDelayed(this::notifyWebViewResize, 260);
                }
                if (on) {
                    decor.postDelayed(this::emitInsetsToWeb, 80);
                    decor.postDelayed(this::emitInsetsToWeb, 350);
                }
                Log.i(TAG, "videoEdgeToEdge=" + on);
            } catch (Throwable t) {
                Log.w(TAG, "applyVideoEdgeToEdge failed", t);
            }
        });
    }

    /**
     * Shows or hides BOTH Android system bars over the video (status bar and bottom navigation
     * bar) as one visibility state with the player controls. The window keeps its edge-to-edge
     * layout in both cases, so the movie never moves, shrinks or gets black strips.
     */
    private void applyVideoStatusBarVisible(final boolean visible) {
        runOnUiThread(() -> {
            try {
                if (!edgeToEdgeVideo) { videoStatusBarVisible = visible; return; }
                videoStatusBarVisible = visible;
                Window window = getWindow();
                View decor = window.getDecorView();
                WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decor);
                window.setStatusBarColor(Color.TRANSPARENT);
                window.setNavigationBarColor(Color.TRANSPARENT);
                if (controller != null) {
                    controller.setAppearanceLightStatusBars(false);
                    controller.setAppearanceLightNavigationBars(false);
                    controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                    if (visible) {
                        controller.show(WindowInsetsCompat.Type.systemBars());
                    } else {
                        controller.hide(WindowInsetsCompat.Type.systemBars());
                    }
                }
                if (Build.VERSION.SDK_INT < 30) {
                    int base = View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
                    decor.setSystemUiVisibility(visible ? base
                            : (base | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION));
                }
                decor.postDelayed(this::emitInsetsToWeb, 80);
                Log.i(TAG, "videoSystemBarsVisible=" + visible);
            } catch (Throwable t) {
                Log.w(TAG, "applyVideoStatusBarVisible failed", t);
            }
        });
    }

    /** Asks the WebView for a fresh layout and tells the page that the window size changed. */
    private void notifyWebViewResize() {
        try {
            if (webView != null) {
                webView.requestLayout();
                webView.invalidate();
            }
        } catch (Throwable t) { }
        try { evalJs("window.dispatchEvent(new Event('resize'))"); } catch (Throwable t) { }
    }

    /** Sends the current system bar and cutout insets (in CSS pixels) to the web player. */
    private void emitInsetsToWeb() {
        try {
            if (!edgeToEdgeVideo) return;
            View decor = getWindow().getDecorView();
            android.view.WindowInsets insets = decor.getRootWindowInsets();
            int top = 0, bottom = 0, left = 0, right = 0;
            if (insets != null) {
                if (Build.VERSION.SDK_INT >= 30) {
                    android.graphics.Insets i = insets.getInsets(android.view.WindowInsets.Type.systemBars() | android.view.WindowInsets.Type.displayCutout());
                    top = i.top; bottom = i.bottom; left = i.left; right = i.right;
                } else {
                    top = insets.getSystemWindowInsetTop();
                    bottom = insets.getSystemWindowInsetBottom();
                    left = insets.getSystemWindowInsetLeft();
                    right = insets.getSystemWindowInsetRight();
                }
            }
            float d = getResources().getDisplayMetrics().density;
            if (d <= 0) d = 1f;
            String js = "window.__playoraInsets && window.__playoraInsets("
                    + (top / d) + "," + (bottom / d) + "," + (left / d) + "," + (right / d) + ")";
            evalJs(js);
        } catch (Throwable t) {
            Log.w(TAG, "emitInsets failed", t);
        }
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (edgeToEdgeVideo) {
            View decor = getWindow().getDecorView();
            decor.postDelayed(this::emitInsetsToWeb, 120);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (edgeToEdgeVideo) {
            final boolean showBars = videoStatusBarVisible;
            applyVideoEdgeToEdge(true);
            getWindow().getDecorView().postDelayed(() -> applyVideoStatusBarVisible(showBars), 120);
        }
        else if (immersiveMode) applyImmersive(true);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        // Android may show the bars again after a dialog or a return from the background.
        if (hasFocus && edgeToEdgeVideo) {
            final boolean wantBars = videoStatusBarVisible;
            applyVideoEdgeToEdge(true);
            getWindow().getDecorView().postDelayed(() -> applyVideoStatusBarVisible(wantBars), 120);
        }
        // Android shows the bars again after a dialog or a return from the background. Hide them again.
        if (hasFocus && immersiveMode) {
            final Window window = getWindow();
            final View decor = window.getDecorView();
            decor.post(() -> {
                if (!immersiveMode) return;
                try {
                    WindowCompat.setDecorFitsSystemWindows(window, false);
                    WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decor);
                    if (controller != null) {
                        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                        controller.hide(WindowInsetsCompat.Type.systemBars());
                    }
                    if (Build.VERSION.SDK_INT < 30) {
                        decor.setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
                                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
                    }
                } catch (Throwable t) {
                    Log.w(TAG, "immersive refocus failed", t);
                }
            });
        }
    }

    /** Under memory pressure, release the in-memory thumbnail copies first (disk cache stays). */
    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW) {
            try { thumbMem.evictAll(); } catch (Throwable t) { }
        }
    }

    @Override
    public void onLowMemory() {
        super.onLowMemory();
        try { thumbMem.evictAll(); } catch (Throwable t) { }
    }

    @Override
    public void onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        Log.i(TAG, "onDestroy");
        stopMediaObserver();
        try {
            if (pipReceiverRegistered) { unregisterReceiver(pipReceiver); pipReceiverRegistered = false; }
        } catch (Throwable t) { }
        if (current != null && current.get() == this) current = null;
        try { if (mediaSocket != null) mediaSocket.close(); } catch (Exception e) { }
        try { bgPool.shutdownNow(); } catch (Exception e) { }
        try { httpPool.shutdownNow(); } catch (Exception e) { }
        try { widgetPool.shutdownNow(); } catch (Exception e) { }
        try { convertPool.shutdownNow(); } catch (Exception e) { }
        try { thumbMem.evictAll(); } catch (Throwable t) { }
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
