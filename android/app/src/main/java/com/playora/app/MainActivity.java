package com.playora.app;

import android.app.Activity;
import android.app.PendingIntent;
import android.app.RecoverableSecurityException;
import android.content.ContentResolver;
import android.content.res.Configuration;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.database.ContentObserver;
import android.media.AudioManager;
import android.os.Handler;
import android.os.Looper;
import android.view.WindowManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.util.Base64;
import android.util.Log;
import android.util.Rational;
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

import java.lang.ref.WeakReference;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.security.MessageDigest;
import java.net.URLDecoder;
import java.net.URLEncoder;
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
import java.util.concurrent.atomic.AtomicInteger;

public class MainActivity extends AppCompatActivity {

    private static final String PERM_AUDIO = "android.permission.READ_MEDIA_AUDIO";
    private static final String PERM_VIDEO = "android.permission.READ_MEDIA_VIDEO";
    private static final String PERM_IMAGES = "android.permission.READ_MEDIA_IMAGES";
    private static final String PERM_SELECTED = "android.permission.READ_MEDIA_VISUAL_USER_SELECTED";
    private static final String PERM_STORAGE = "android.permission.READ_EXTERNAL_STORAGE";

    private static final String TAG = "PLAYORA";

    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;

    // The playback service sends notification / headset commands back to the WebView player.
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
    private final ExecutorService bgPool = Executors.newFixedThreadPool(2, r -> {
        Thread t = new Thread(r, "playora-bg-" + bgIds.incrementAndGet());
        t.setDaemon(true);
        return t;
    });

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

    // ---- Picture-in-Picture state ----
    private boolean pipAuto = false;
    private int pipW = 16;
    private int pipH = 9;

    // ---- MediaStore delete: user confirmation through Android's delete screen ----
    private String pendingDeleteUri = null;
    private String pendingDeleteRequestId = null;

    private final ActivityResultLauncher<IntentSenderRequest> deleteLauncher =
            registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), result -> {
                String uriStr = pendingDeleteUri;
                String rid = pendingDeleteRequestId;
                pendingDeleteUri = null;
                pendingDeleteRequestId = null;
                if (uriStr == null) return;
                if (result.getResultCode() == Activity.RESULT_OK) {
                    deleteMediaNow(uriStr, rid, true);
                } else {
                    evalJs("window.__playoraDeleteResult && window.__playoraDeleteResult("
                            + JSONObject.quote(rid == null ? "" : rid) + ", false, "
                            + JSONObject.quote("Deletion was cancelled.") + ")");
                }
            });

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Log.i(TAG, "onCreate sdk=" + Build.VERSION.SDK_INT + " release=" + Build.VERSION.RELEASE);
        current = new WeakReference<>(this);
        setContentView(R.layout.activity_main);
        webView = findViewById(R.id.webview);

        ensureMediaServer();
        startMediaObserver();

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
                runOnUiThread(() -> request.grant(request.getResources()));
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

    private List<String> permsFor(String kind) {
        List<String> perms = new ArrayList<>();
        boolean wantAudio = "audio".equals(kind) || "all".equals(kind);
        boolean wantVideo = "video".equals(kind) || "all".equals(kind);
        if (Build.VERSION.SDK_INT >= 33) {
            // Android 13+: READ_MEDIA_AUDIO and READ_MEDIA_VIDEO. On Android 14 the system
            // adds READ_MEDIA_VISUAL_USER_SELECTED itself when the user picks "Select".
            if (wantAudio) perms.add(PERM_AUDIO);
            if (wantVideo) perms.add(PERM_VIDEO);
        } else {
            perms.add(PERM_STORAGE);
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
        if (!wantsVideo) return false;
        return granted(PERM_SELECTED) && !granted(PERM_VIDEO) && (!wantsAudio || granted(PERM_AUDIO));
    }

    /** True when the media collection for this kind can be read (full or limited access). */
    private boolean mediaAllowed(String kind) {
        boolean wantsAudio = "audio".equals(kind) || "all".equals(kind);
        boolean wantsVideo = "video".equals(kind) || "all".equals(kind);
        if (Build.VERSION.SDK_INT >= 33) {
            boolean audioOk = !wantsAudio || granted(PERM_AUDIO);
            // Android 14 "Allow all" grants READ_MEDIA_VIDEO only; "Select" grants USER_SELECTED only.
            boolean videoOk = !wantsVideo || granted(PERM_VIDEO) || (Build.VERSION.SDK_INT >= 34 && granted(PERM_SELECTED));
            return audioOk && videoOk;
        }
        return granted(PERM_STORAGE);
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

            if (target.startsWith("/art")) {
                serveArtwork(out, uriParam);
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

                if (isAudio) {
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
                            String selection = MediaStore.Audio.Media.IS_MUSIC + " != 0";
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

        /** 'auto' follows the phone rotation (user setting), 'landscape' and 'portrait' lock, 'default' resets. */
        @JavascriptInterface
        public void setOrientation(final String mode) {
            runOnUiThread(() -> {
                try {
                    int o;
                    if ("landscape".equals(mode)) o = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE;
                    else if ("portrait".equals(mode)) o = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT;
                    else if ("auto".equals(mode)) o = ActivityInfo.SCREEN_ORIENTATION_USER;
                    else o = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;
                    setRequestedOrientation(o);
                    Log.i(TAG, "orientation mode=" + mode);
                } catch (Throwable t) {
                    Log.w(TAG, "setOrientation failed", t);
                }
            });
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

        /** Local cached artwork URL for embedded album art of a content URI. */
        @JavascriptInterface
        public String getArtworkUrl(String uriStr) {
            if (uriStr == null || uriStr.isEmpty() || !uriStr.startsWith("content://")) return null;
            ensureMediaServer();
            if (mediaPort <= 0) return null;
            try {
                return "http://127.0.0.1:" + mediaPort + "/art?u=" + URLEncoder.encode(uriStr, "UTF-8");
            } catch (Exception e) {
                return null;
            }
        }

        /** True when this phone supports Android Picture-in-Picture. */
        @JavascriptInterface
        public boolean isPipSupported() {
            return supportsPip();
        }

        @JavascriptInterface
        public void enterPip(final int width, final int height) {
            runOnUiThread(() -> enterPipNow(width, height));
        }

        /** Automatic PiP when the user presses Home while the video plays. */
        @JavascriptInterface
        public void setPipAuto(final boolean active, final int width, final int height) {
            pipAuto = active;
            if (width > 0) pipW = width;
            if (height > 0) pipH = height;
        }

        /** Async HTTP request for subtitle search and downloads. Answer: window.__playoraHttpResult(id, status, body). */
        @JavascriptInterface
        public void startHttpRequest(final String requestId, final String method, final String url,
                                     final String headersJson, final String body) {
            final String rid = requestId == null ? "" : requestId;
            try {
                bgPool.execute(() -> {
                    int status = 0;
                    String text = "";
                    HttpURLConnection conn = null;
                    try {
                        URL u = new URL(url);
                        conn = (HttpURLConnection) u.openConnection();
                        conn.setRequestMethod(method == null || method.isEmpty() ? "GET" : method.toUpperCase(Locale.US));
                        conn.setConnectTimeout(15000);
                        conn.setReadTimeout(30000);
                        conn.setInstanceFollowRedirects(true);
                        conn.setRequestProperty("User-Agent", "PLAYORA v4.3.0");
                        if (headersJson != null && !headersJson.isEmpty()) {
                            JSONObject h = new JSONObject(headersJson);
                            java.util.Iterator<String> it = h.keys();
                            while (it.hasNext()) {
                                String k = it.next();
                                if (k.equalsIgnoreCase("User-Agent") || k.equalsIgnoreCase("Accept-Encoding")) continue;
                                conn.setRequestProperty(k, h.optString(k));
                            }
                        }
                        if (body != null && !body.isEmpty() && !"GET".equalsIgnoreCase(conn.getRequestMethod())) {
                            conn.setDoOutput(true);
                            byte[] b = body.getBytes(StandardCharsets.UTF_8);
                            try { conn.setFixedLengthStreamingMode(b.length); } catch (Exception e) { /* ignore */ }
                            OutputStream os = conn.getOutputStream();
                            os.write(b);
                            os.close();
                        }
                        status = conn.getResponseCode();
                        InputStream is = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                        if (is != null) {
                            ByteArrayOutputStream bos = new ByteArrayOutputStream();
                            byte[] buf = new byte[16384];
                            int n;
                            int total = 0;
                            while ((n = is.read(buf)) > 0) {
                                total += n;
                                if (total > 4 * 1024 * 1024) break;
                                bos.write(buf, 0, n);
                            }
                            is.close();
                            text = new String(bos.toByteArray(), StandardCharsets.UTF_8);
                        }
                    } catch (Throwable t) {
                        Log.w(TAG, "http request failed: " + t.getMessage());
                        status = 0;
                        text = "";
                    } finally {
                        try { if (conn != null) conn.disconnect(); } catch (Exception e) { /* ignore */ }
                    }
                    evalJs("window.__playoraHttpResult && window.__playoraHttpResult("
                            + JSONObject.quote(rid) + ", " + status + ", " + JSONObject.quote(text) + ")");
                });
            } catch (Throwable t) {
                evalJs("window.__playoraHttpResult && window.__playoraHttpResult("
                        + JSONObject.quote(rid) + ", 0, \"\")");
            }
        }

        /** Lists embedded subtitle tracks of a video file. Answer: window.__playoraSubTitlesResult(id, json). */
        @JavascriptInterface
        public void startSubtitleTracks(final String uriStr, final String requestId) {
            final String rid = requestId == null ? "" : requestId;
            try {
                bgPool.execute(() -> {
                    String json = "[]";
                    try {
                        java.util.List<SubtitleExtractor.Track> list = SubtitleExtractor.listTracks(MainActivity.this, uriStr);
                        JSONArray arr = new JSONArray();
                        for (SubtitleExtractor.Track t : list) {
                            JSONObject o = new JSONObject();
                            o.put("index", t.index);
                            o.put("mime", t.mime);
                            o.put("language", t.language);
                            o.put("label", t.label);
                            arr.put(o);
                        }
                        json = arr.toString();
                        Log.i(TAG, "subtitle tracks=" + arr.length() + " for " + uriStr);
                    } catch (Throwable t) {
                        Log.w(TAG, "subtitle track list failed", t);
                    }
                    evalJs("window.__playoraSubTitlesResult && window.__playoraSubTitlesResult("
                            + JSONObject.quote(rid) + ", " + JSONObject.quote(json) + ")");
                });
            } catch (Throwable t) {
                evalJs("window.__playoraSubTitlesResult && window.__playoraSubTitlesResult("
                        + JSONObject.quote(rid) + ", \"[]\")");
            }
        }

        /** Extracts the timed cues of one embedded subtitle track. Answer: window.__playoraSubCuesResult(id, json). */
        @JavascriptInterface
        public void startSubtitleCues(final String uriStr, final int trackIndex, final String requestId) {
            final String rid = requestId == null ? "" : requestId;
            try {
                bgPool.execute(() -> {
                    String json = "[]";
                    try {
                        JSONArray arr = SubtitleExtractor.extractCues(MainActivity.this, uriStr, trackIndex);
                        json = arr.toString();
                        Log.i(TAG, "subtitle cues=" + arr.length() + " track=" + trackIndex);
                    } catch (Throwable t) {
                        Log.w(TAG, "subtitle cue extraction failed", t);
                    }
                    evalJs("window.__playoraSubCuesResult && window.__playoraSubCuesResult("
                            + JSONObject.quote(rid) + ", " + JSONObject.quote(json) + ")");
                });
            } catch (Throwable t) {
                evalJs("window.__playoraSubCuesResult && window.__playoraSubCuesResult("
                        + JSONObject.quote(rid) + ", \"[]\")");
            }
        }

        /** Lists subtitle files (.srt, .vtt, .ass, .ssa) stored next to a device video. */
        @JavascriptInterface
        public void startSidecarSubtitles(final String videoUri, final String requestId) {
            final String rid = requestId == null ? "" : requestId;
            try {
                bgPool.execute(() -> {
                    String json = "[]";
                    try {
                        json = sidecarSubtitlesJson(videoUri).toString();
                    } catch (Throwable t) {
                        Log.w(TAG, "sidecar subtitle list failed", t);
                    }
                    evalJs("window.__playoraSidecarsResult && window.__playoraSidecarsResult("
                            + JSONObject.quote(rid) + ", " + JSONObject.quote(json) + ")");
                });
            } catch (Throwable t) {
                evalJs("window.__playoraSidecarsResult && window.__playoraSidecarsResult("
                        + JSONObject.quote(rid) + ", \"[]\")");
            }
        }

        /** Full media session update (title, artist, artwork, progress) for music, video, PiP and widgets. */
        @JavascriptInterface
        public void startMediaSessionInfo(final String json) {
            sendPlaybackInfo(json);
        }

        @JavascriptInterface
        public void updateMediaSessionInfo(final String json) {
            sendPlaybackInfo(json);
        }

        /** Updates the home-screen widgets from JSON. */
        @JavascriptInterface
        public void updateWidget(final String json) {
            try {
                PlayoraWidget.update(MainActivity.this, json);
            } catch (Throwable t) {
                Log.w(TAG, "updateWidget failed", t);
            }
        }

        /** Deletes a media file through MediaStore, with Android confirmation when required. */
        @JavascriptInterface
        public void deleteMedia(final String uriStr, final String requestId) {
            final String rid = requestId == null ? "" : requestId;
            if (uriStr == null || !uriStr.startsWith("content://")) {
                evalJs("window.__playoraDeleteResult && window.__playoraDeleteResult("
                        + JSONObject.quote(rid) + ", false, " + JSONObject.quote("This item is not a file on the phone.") + ")");
                return;
            }
            try {
                bgPool.execute(() -> deleteMediaNow(uriStr, rid, false));
            } catch (Throwable t) {
                evalJs("window.__playoraDeleteResult && window.__playoraDeleteResult("
                        + JSONObject.quote(rid) + ", false, " + JSONObject.quote("The delete task could not start.") + ")");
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
    }

    private JSONArray sidecarSubtitlesJson(String videoUri) {
        JSONArray out = new JSONArray();
        try {
            Uri vUri = Uri.parse(videoUri);
            String displayName = "";
            String dir = "";
            Cursor vc = null;
            try {
                vc = getContentResolver().query(vUri, null, null, null, null);
                if (vc != null && vc.moveToFirst()) {
                    displayName = safeName(vc, vc.getColumnIndex(MediaStore.MediaColumns.DISPLAY_NAME));
                    if (Build.VERSION.SDK_INT >= 29 && vc.getColumnIndex(MediaStore.MediaColumns.RELATIVE_PATH) >= 0) {
                        dir = safeName(vc, vc.getColumnIndex(MediaStore.MediaColumns.RELATIVE_PATH));
                    }
                    if (dir.isEmpty()) {
                        String p = safeName(vc, vc.getColumnIndex(MediaStore.MediaColumns.DATA));
                        int slash = p.lastIndexOf('/');
                        if (slash > 0) dir = p.substring(0, slash);
                    }
                }
            } catch (Throwable t) {
                // ignore
            } finally {
                try { if (vc != null) vc.close(); } catch (Exception e) { /* ignore */ }
            }
            if (displayName.isEmpty()) return out;
            String base = displayName;
            int dot = base.lastIndexOf('.');
            if (dot > 0) base = base.substring(0, dot);
            String baseLower = base.toLowerCase(Locale.US) + ".";
            String dirNorm = dir == null ? "" : dir.replaceAll("/+$", "").toLowerCase(Locale.US);

            Uri filesUri = MediaStore.Files.getContentUri("external");
            List<String> proj = new ArrayList<>();
            proj.add(MediaStore.Files.FileColumns._ID);
            proj.add(MediaStore.Files.FileColumns.DISPLAY_NAME);
            proj.add(MediaStore.Files.FileColumns.DATA);
            if (Build.VERSION.SDK_INT >= 29) proj.add(MediaStore.MediaColumns.RELATIVE_PATH);
            Cursor c = null;
            try {
                c = getContentResolver().query(filesUri, proj.toArray(new String[0]),
                        MediaStore.Files.FileColumns.DISPLAY_NAME + " LIKE ?", new String[]{ base + ".%" }, null);
                if (c != null) {
                    int idIdx = c.getColumnIndex(MediaStore.Files.FileColumns._ID);
                    int nameIdx = c.getColumnIndex(MediaStore.Files.FileColumns.DISPLAY_NAME);
                    int dataIdx = c.getColumnIndex(MediaStore.Files.FileColumns.DATA);
                    int relIdx = Build.VERSION.SDK_INT >= 29 ? c.getColumnIndex(MediaStore.MediaColumns.RELATIVE_PATH) : -1;
                    while (c.moveToNext() && out.length() < 20) {
                        String name = safeName(c, nameIdx);
                        String low = name.toLowerCase(Locale.US);
                        if (!low.startsWith(baseLower)) continue;
                        String ext = low.contains(".") ? low.substring(low.lastIndexOf('.') + 1) : "";
                        if (!(ext.equals("srt") || ext.equals("vtt") || ext.equals("ass") || ext.equals("ssa") || ext.equals("sub"))) continue;
                        String itemDir = "";
                        if (relIdx >= 0) itemDir = safeName(c, relIdx);
                        if (itemDir.isEmpty()) {
                            String p = safeName(c, dataIdx);
                            int slash = p.lastIndexOf('/');
                            if (slash > 0) itemDir = p.substring(0, slash);
                        }
                        String itemDirNorm = itemDir.replaceAll("/+$", "").toLowerCase(Locale.US);
                        if (!dirNorm.isEmpty() && !itemDirNorm.isEmpty() && !itemDirNorm.equals(dirNorm)) continue;
                        long id = idIdx >= 0 ? c.getLong(idIdx) : -1;
                        if (id < 0) continue;
                        Uri sUri = ContentUris.withAppendedId(filesUri, id);
                        String sUriStr = sUri.toString();
                        String url = mediaUrl(sUriStr);
                        if (url == null) continue;
                        JSONObject o = new JSONObject();
                        o.put("name", name);
                        o.put("uri", sUriStr);
                        o.put("url", url);
                        out.put(o);
                    }
                }
            } catch (Throwable t) {
                Log.w(TAG, "sidecar query failed: " + t.getMessage());
            } finally {
                try { if (c != null) c.close(); } catch (Exception e) { /* ignore */ }
            }
        } catch (Throwable t) {
            Log.w(TAG, "sidecar scan failed", t);
        }
        return out;
    }

    private void deleteMediaNow(final String uriStr, final String rid, final boolean afterConsent) {
        final String r = rid == null ? "" : rid;
        try {
            int rows = getContentResolver().delete(Uri.parse(uriStr), null, null);
            if (rows > 0) {
                Log.i(TAG, "media deleted rows=" + rows + " uri=" + uriStr);
                evalJs("window.__playoraDeleteResult && window.__playoraDeleteResult("
                        + JSONObject.quote(r) + ", true, " + JSONObject.quote("File deleted from the phone.") + ")");
                return;
            }
        } catch (SecurityException se) {
            // Android 10: the system returns a recoverable security exception with a consent dialog.
            if (!afterConsent && Build.VERSION.SDK_INT >= 29 && se instanceof RecoverableSecurityException) {
                askDeleteConsent(uriStr, r, ((RecoverableSecurityException) se).getUserAction().getActionIntent().getIntentSender());
                return;
            }
            if (!afterConsent && Build.VERSION.SDK_INT >= 30) {
                try {
                    PendingIntent pi = MediaStore.createDeleteRequest(getContentResolver(), java.util.Collections.singletonList(Uri.parse(uriStr)));
                    askDeleteConsent(uriStr, r, pi.getIntentSender());
                    return;
                } catch (Throwable t) {
                    Log.w(TAG, "createDeleteRequest failed: " + t.getMessage());
                }
            }
            Log.w(TAG, "media delete denied: " + se.getMessage());
            evalJs("window.__playoraDeleteResult && window.__playoraDeleteResult("
                    + JSONObject.quote(r) + ", false, " + JSONObject.quote("Android did not allow PLAYORA to delete this file.") + ")");
            return;
        } catch (Throwable t) {
            Log.w(TAG, "media delete failed", t);
            evalJs("window.__playoraDeleteResult && window.__playoraDeleteResult("
                    + JSONObject.quote(r) + ", false, " + JSONObject.quote("The file could not be deleted.") + ")");
            return;
        }
        Log.w(TAG, "media delete returned 0 rows: " + uriStr);
        evalJs("window.__playoraDeleteResult && window.__playoraDeleteResult("
                + JSONObject.quote(r) + ", false, " + JSONObject.quote("Android did not delete the file. It may already be missing.") + ")");
    }

    private void askDeleteConsent(final String uriStr, final String rid, final android.content.IntentSender sender) {
        pendingDeleteUri = uriStr;
        pendingDeleteRequestId = rid;
        final IntentSenderRequest req = new IntentSenderRequest.Builder(sender).build();
        runOnUiThread(() -> {
            try {
                deleteLauncher.launch(req);
            } catch (Throwable t) {
                pendingDeleteUri = null;
                pendingDeleteRequestId = null;
                Log.w(TAG, "delete confirmation failed", t);
                evalJs("window.__playoraDeleteResult && window.__playoraDeleteResult("
                        + JSONObject.quote(rid == null ? "" : rid) + ", false, " + JSONObject.quote("The Android delete confirmation could not open.") + ")");
            }
        });
    }

    private void sendPlaybackInfo(String json) {
        try {
            JSONObject o = json == null ? new JSONObject() : new JSONObject(json);
            String title = o.optString("title", "PLAYORA");
            String artist = o.optString("artist", "");
            String album = o.optString("album", "");
            boolean playing = o.optBoolean("playing", false);
            boolean hasPrev = o.optBoolean("hasPrev", false);
            boolean hasNext = o.optBoolean("hasNext", false);
            String artwork = resolveArtworkUri(o.optString("artwork", ""));
            long pos = o.optLong("positionMs", 0);
            long dur = o.optLong("durationMs", 0);
            String kind = o.optString("kind", "music");
            Intent i = new Intent(this, PlaybackService.class);
            i.setAction(PlaybackService.ACTION_UPDATE);
            i.putExtra(PlaybackService.EXTRA_TITLE, title == null || title.isEmpty() ? "PLAYORA" : title);
            i.putExtra(PlaybackService.EXTRA_ARTIST, artist);
            i.putExtra(PlaybackService.EXTRA_ALBUM, album);
            i.putExtra(PlaybackService.EXTRA_PLAYING, playing);
            i.putExtra(PlaybackService.EXTRA_HAS_PREV, hasPrev);
            i.putExtra(PlaybackService.EXTRA_HAS_NEXT, hasNext);
            i.putExtra(PlaybackService.EXTRA_ARTWORK, artwork);
            i.putExtra(PlaybackService.EXTRA_POSITION, pos);
            i.putExtra(PlaybackService.EXTRA_DURATION, dur);
            i.putExtra(PlaybackService.EXTRA_KIND, kind);
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(i); else startService(i);
        } catch (Throwable t) {
            Log.w(TAG, "sendPlaybackInfo failed", t);
        }
    }

    private String resolveArtworkUri(String art) {
        if (art == null || art.isEmpty()) return "";
        if (art.startsWith("http://127.0.0.1") && art.contains("/art?u=")) {
            try {
                int idx = art.indexOf("/art?u=");
                return URLDecoder.decode(art.substring(idx + 7), "UTF-8");
            } catch (Exception e) {
                return "";
            }
        }
        return art;
    }

    private boolean supportsPip() {
        try {
            return Build.VERSION.SDK_INT >= 26
                    && getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE);
        } catch (Throwable t) {
            return false;
        }
    }

    private void enterPipNow(int width, int height) {
        if (Build.VERSION.SDK_INT < 26 || !supportsPip()) return;
        try {
            if (width <= 0) width = 16;
            if (height <= 0) height = 9;
            float ratio = (float) width / (float) height;
            if (ratio < 0.42f) ratio = 0.42f;
            if (ratio > 2.35f) ratio = 2.35f;
            Rational aspect = new Rational(Math.round(ratio * 10000f), 10000);
            android.app.PictureInPictureParams params = new android.app.PictureInPictureParams.Builder()
                    .setAspectRatio(aspect)
                    .build();
            enterPictureInPictureMode(params);
            Log.i(TAG, "entering PiP " + width + "x" + height);
        } catch (Throwable t) {
            Log.w(TAG, "enterPip failed", t);
        }
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        try {
            if (pipAuto && supportsPip()) enterPipNow(pipW, pipH);
        } catch (Throwable t) {
            Log.w(TAG, "auto PiP failed", t);
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        Log.i(TAG, "pip mode=" + isInPictureInPictureMode);
        evalJs("window.__playoraPipChanged && window.__playoraPipChanged(" + isInPictureInPictureMode + ")");
    }

    private File artworkCacheFile(String uriStr) {
        try {
            File dir = new File(getCacheDir(), "art");
            if (!dir.exists()) dir.mkdirs();
            MessageDigest md = MessageDigest.getInstance("SHA-1");
            byte[] d = md.digest(uriStr.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : d) sb.append(String.format(Locale.US, "%02x", b));
            return new File(dir, sb.toString() + ".jpg");
        } catch (Throwable t) {
            return null;
        }
    }

    private static byte[] readFileBytes(File file) throws Exception {
        FileInputStream fis = new FileInputStream(file);
        try {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = fis.read(buf)) > 0) bos.write(buf, 0, n);
            return bos.toByteArray();
        } finally {
            try { fis.close(); } catch (Exception e) { /* ignore */ }
        }
    }

    /** Serves cached embedded album artwork as JPEG for the WebView. */
    private void serveArtwork(OutputStream out, String uriStr) throws Exception {
        File file = artworkCacheFile(uriStr);
        if (file == null) {
            writeHttp(out, 404, "Not Found", "Content-Length: 0\r\n", null);
            return;
        }
        if (!file.exists()) {
            Bitmap bmp = null;
            MediaMetadataRetriever mmr = new MediaMetadataRetriever();
            try {
                mmr.setDataSource(this, Uri.parse(uriStr));
                byte[] pic = mmr.getEmbeddedPicture();
                if (pic != null) bmp = BitmapFactory.decodeByteArray(pic, 0, pic.length);
            } catch (Throwable t) {
                bmp = null;
            } finally {
                try { mmr.release(); } catch (Throwable t) { /* ignore */ }
            }
            if (bmp != null) {
                try {
                    int max = 512;
                    int w = bmp.getWidth();
                    int h = bmp.getHeight();
                    if (w > max || h > max) {
                        float scale = Math.min((float) max / w, (float) max / h);
                        bmp = Bitmap.createScaledBitmap(bmp, Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)), true);
                    }
                    FileOutputStream fos = new FileOutputStream(file);
                    bmp.compress(Bitmap.CompressFormat.JPEG, 84, fos);
                    fos.close();
                } catch (Throwable t) {
                    Log.w(TAG, "artwork save failed", t);
                }
            }
        }
        if (!file.exists() || file.length() == 0) {
            writeHttp(out, 404, "Not Found", "Content-Length: 0\r\nCache-Control: max-age=3600\r\n", null);
            return;
        }
        byte[] data = readFileBytes(file);
        writeHttp(out, 200, "OK", "Content-Type: image/jpeg\r\nContent-Length: " + data.length + "\r\nCache-Control: max-age=86400\r\n", data);
    }

    private String thumbnailDataUrl(String uriStr) {
        if (uriStr == null || uriStr.isEmpty()) return null;
        Bitmap bmp = null;
        try {
            Uri uri = Uri.parse(uriStr);
            if (Build.VERSION.SDK_INT >= 29) {
                try {
                    bmp = getContentResolver().loadThumbnail(uri, new Size(240, 135), null);
                } catch (Exception e) { bmp = null; }
            }
            if (bmp == null) {
                try {
                    String idStr = uri.getLastPathSegment();
                    if (idStr != null) {
                        long id = Long.parseLong(idStr);
                        bmp = MediaStore.Video.Thumbnails.getThumbnail(getContentResolver(), id,
                                MediaStore.Video.Thumbnails.MINI_KIND, null);
                    }
                } catch (Exception e) { bmp = null; }
            }
            if (bmp == null) return null;
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            bmp.compress(Bitmap.CompressFormat.JPEG, 62, bos);
            try { bmp.recycle(); } catch (Exception e) { }
            return "data:image/jpeg;base64," + Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP);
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
        if (current != null && current.get() == this) current = null;
        try { if (mediaSocket != null) mediaSocket.close(); } catch (Exception e) { }
        try { bgPool.shutdownNow(); } catch (Exception e) { }
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
