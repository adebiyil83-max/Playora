package com.playora.app;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import java.util.concurrent.CountDownLatch;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.TimeUnit;

public class MainActivity extends AppCompatActivity {

    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;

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

    private CountDownLatch pendingPermLatch = null;

    private final ActivityResultLauncher<String[]> permissionLauncher =
            registerForActivityResult(new ActivityResultContracts.RequestMultiplePermissions(), result -> {
                if (pendingPermLatch != null) pendingPermLatch.countDown();
            });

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
        setContentView(R.layout.activity_main);
        webView = findViewById(R.id.webview);

        // Request storage/media permissions at runtime
        List<String> perms = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= 33) {
            perms.add("android.permission.READ_MEDIA_AUDIO");
            perms.add("android.permission.READ_MEDIA_VIDEO");
            perms.add("android.permission.READ_MEDIA_IMAGES");
        } else {
            perms.add("android.permission.READ_EXTERNAL_STORAGE");
        }
        perms.add("android.permission.RECORD_AUDIO");
        perms.add("android.permission.CAMERA");
        permissionLauncher.launch(perms.toArray(new String[0]));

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
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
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

        webView.loadUrl("file:///android_asset/index.html");
    }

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
        return out;
    }

    private List<String> permsFor(String kind) {
        List<String> perms = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= 33) {
            if ("audio".equals(kind) || "all".equals(kind)) perms.add("android.permission.READ_MEDIA_AUDIO");
            if ("video".equals(kind) || "all".equals(kind)) perms.add("android.permission.READ_MEDIA_VIDEO");
            if ("all".equals(kind)) perms.add("android.permission.READ_MEDIA_IMAGES");
        } else {
            perms.add("android.permission.READ_EXTERNAL_STORAGE");
        }
        return perms;
    }

    private boolean allGranted(List<String> perms) {
        for (String p : perms) {
            if (ContextCompat.checkSelfPermission(this, p) != PackageManager.PERMISSION_GRANTED) return false;
        }
        return true;
    }

    public class PlayoraBridge {
        @JavascriptInterface
        public boolean isNative() { return true; }

        @JavascriptInterface
        public String platform() { return "android"; }

        @JavascriptInterface
        public boolean requestMediaPermission(String kind) {
            List<String> perms = permsFor(kind);
            if (allGranted(perms)) return true;
            pendingPermLatch = new CountDownLatch(1);
            try {
                runOnUiThread(() -> permissionLauncher.launch(perms.toArray(new String[0])));
                pendingPermLatch.await(20, TimeUnit.SECONDS);
            } catch (Exception e) { }
            finally { pendingPermLatch = null; }
            return allGranted(perms);
        }

        @JavascriptInterface
        public String queryMediaStore(String kind) {
            JSONArray arr = new JSONArray();
            Set<String> seen = new HashSet<>();
            try {
                boolean isAudio = "audio".equals(kind);
                for (String vol : volumes()) {
                    Uri collection;
                    String[] projection;
                    String selection;
                    String[] selectionArgs = null;
                    if (isAudio) {
                        collection = MediaStore.Audio.Media.getContentUri(vol);
                        projection = new String[]{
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
                        selection = MediaStore.Audio.Media.IS_MUSIC + " != 0";
                    } else {
                        collection = MediaStore.Video.Media.getContentUri(vol);
                        projection = new String[]{
                                MediaStore.Video.Media._ID,
                                MediaStore.Video.Media.DISPLAY_NAME,
                                MediaStore.Video.Media.TITLE,
                                MediaStore.Video.Media.DURATION,
                                MediaStore.Video.Media.SIZE,
                                MediaStore.Video.Media.DATE_MODIFIED,
                                MediaStore.Video.Media.WIDTH,
                                MediaStore.Video.Media.HEIGHT,
                                MediaStore.Video.Media.DATA,
                                MediaStore.Video.Media.MIME_TYPE
                        };
                        selection = null;
                    }

                    Cursor cursor = getContentResolver().query(collection, projection, selection, selectionArgs, null);
                    if (cursor != null) {
                        while (cursor.moveToNext()) {
                            try {
                                int idIdx = cursor.getColumnIndex(MediaStore.MediaColumns._ID);
                                if (idIdx < 0) continue;
                                long id = cursor.getLong(idIdx);
                                Uri contentUri = Uri.withAppendedPath(collection, String.valueOf(id));
                                String uriStr = contentUri.toString();
                                if (seen.contains(uriStr)) continue;
                                seen.add(uriStr);

                                JSONObject obj = new JSONObject();
                                obj.put("id", String.valueOf(id));
                                obj.put("uri", uriStr);

                                int nameIdx = cursor.getColumnIndex(MediaStore.MediaColumns.DISPLAY_NAME);
                                String name = nameIdx >= 0 ? cursor.getString(nameIdx) : "";
                                obj.put("name", name != null ? name : "");

                                if (isAudio) {
                                    int titleIdx = cursor.getColumnIndex(MediaStore.Audio.Media.TITLE);
                                    int artistIdx = cursor.getColumnIndex(MediaStore.Audio.Media.ARTIST);
                                    int albumIdx = cursor.getColumnIndex(MediaStore.Audio.Media.ALBUM);
                                    int albumIdIdx = cursor.getColumnIndex(MediaStore.Audio.Media.ALBUM_ID);
                                    int durIdx = cursor.getColumnIndex(MediaStore.Audio.Media.DURATION);
                                    int sizeIdx = cursor.getColumnIndex(MediaStore.Audio.Media.SIZE);
                                    int modIdx = cursor.getColumnIndex(MediaStore.Audio.Media.DATE_MODIFIED);
                                    int dataIdx = cursor.getColumnIndex(MediaStore.Audio.Media.DATA);
                                    int mimeIdx = cursor.getColumnIndex(MediaStore.Audio.Media.MIME_TYPE);
                                    if (titleIdx >= 0) obj.put("title", cursor.getString(titleIdx));
                                    if (artistIdx >= 0) obj.put("artist", cursor.getString(artistIdx));
                                    if (albumIdx >= 0) obj.put("album", cursor.getString(albumIdx));
                                    if (albumIdIdx >= 0) obj.put("albumId", cursor.getLong(albumIdIdx));
                                    if (durIdx >= 0) obj.put("duration", cursor.getLong(durIdx) / 1000.0);
                                    if (sizeIdx >= 0) obj.put("size", cursor.getLong(sizeIdx));
                                    if (modIdx >= 0) obj.put("lastModified", cursor.getLong(modIdx) * 1000);
                                    if (dataIdx >= 0) obj.put("path", cursor.getString(dataIdx));
                                    if (mimeIdx >= 0) obj.put("mime", cursor.getString(mimeIdx));
                                } else {
                                    int durIdx = cursor.getColumnIndex(MediaStore.Video.Media.DURATION);
                                    int sizeIdx = cursor.getColumnIndex(MediaStore.Video.Media.SIZE);
                                    int modIdx = cursor.getColumnIndex(MediaStore.Video.Media.DATE_MODIFIED);
                                    int wIdx = cursor.getColumnIndex(MediaStore.Video.Media.WIDTH);
                                    int hIdx = cursor.getColumnIndex(MediaStore.Video.Media.HEIGHT);
                                    int dataIdx = cursor.getColumnIndex(MediaStore.Video.Media.DATA);
                                    int mimeIdx = cursor.getColumnIndex(MediaStore.Video.Media.MIME_TYPE);
                                    if (durIdx >= 0) obj.put("duration", cursor.getLong(durIdx) / 1000.0);
                                    if (sizeIdx >= 0) obj.put("size", cursor.getLong(sizeIdx));
                                    if (modIdx >= 0) obj.put("lastModified", cursor.getLong(modIdx) * 1000);
                                    if (wIdx >= 0) obj.put("width", cursor.getInt(wIdx));
                                    if (hIdx >= 0) obj.put("height", cursor.getInt(hIdx));
                                    if (dataIdx >= 0) obj.put("path", cursor.getString(dataIdx));
                                    if (mimeIdx >= 0) obj.put("mime", cursor.getString(mimeIdx));
                                }
                                arr.put(obj);
                            } catch (Exception e) { }
                        }
                        cursor.close();
                    }
                }

                // Extra fallback for videos: query MediaStore.Files for any video MIME type,
                // to catch files not indexed in the Video table (e.g. on some SD cards).
                if (!isAudio) {
                    for (String vol : volumes()) {
                        Uri filesUri = MediaStore.Files.getContentUri(vol);
                        String[] fProj = new String[]{
                                MediaStore.Files.FileColumns._ID,
                                MediaStore.Files.FileColumns.DISPLAY_NAME,
                                MediaStore.Files.FileColumns.SIZE,
                                MediaStore.Files.FileColumns.DATE_MODIFIED,
                                MediaStore.Files.FileColumns.DATA,
                                MediaStore.Files.FileColumns.MIME_TYPE
                        };
                        String sel = MediaStore.Files.FileColumns.MIME_TYPE + " LIKE ?";
                        String[] selArgs = new String[]{"video/%"};
                        Cursor c = getContentResolver().query(filesUri, fProj, sel, selArgs, null);
                        if (c != null) {
                            while (c.moveToNext()) {
                                try {
                                    int idIdx = c.getColumnIndex(MediaStore.Files.FileColumns._ID);
                                    if (idIdx < 0) continue;
                                    long id = c.getLong(idIdx);
                                    Uri contentUri = Uri.withAppendedPath(filesUri, String.valueOf(id));
                                    String uriStr = contentUri.toString();
                                    if (seen.contains(uriStr)) continue;
                                    seen.add(uriStr);
                                    JSONObject obj = new JSONObject();
                                    obj.put("id", String.valueOf(id));
                                    obj.put("uri", uriStr);
                                    int nameIdx = c.getColumnIndex(MediaStore.Files.FileColumns.DISPLAY_NAME);
                                    String name = nameIdx >= 0 ? c.getString(nameIdx) : "";
                                    obj.put("name", name != null ? name : "");
                                    int sizeIdx = c.getColumnIndex(MediaStore.Files.FileColumns.SIZE);
                                    int modIdx = c.getColumnIndex(MediaStore.Files.FileColumns.DATE_MODIFIED);
                                    int dataIdx = c.getColumnIndex(MediaStore.Files.FileColumns.DATA);
                                    int mimeIdx = c.getColumnIndex(MediaStore.Files.FileColumns.MIME_TYPE);
                                    if (sizeIdx >= 0) obj.put("size", c.getLong(sizeIdx));
                                    if (modIdx >= 0) obj.put("lastModified", c.getLong(modIdx) * 1000);
                                    if (dataIdx >= 0) obj.put("path", c.getString(dataIdx));
                                    if (mimeIdx >= 0) obj.put("mime", c.getString(mimeIdx));
                                    arr.put(obj);
                                } catch (Exception e) { }
                            }
                            c.close();
                        }
                    }
                }
            } catch (Exception e) {
                // Return whatever collected
            }
            return arr.toString();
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
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}
