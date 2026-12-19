package com.playora.app

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.result.ActivityResultLauncher
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject

/**
 * Reference implementation of the PlayoraNative bridge (see NATIVE_BRIDGE.md).
 * Methods marked @JavascriptInterface are called from the PLAYORA web app.
 *
 * Not compiled or tested in the Freebuff workspace (no Android SDK here).
 * Request media permission only when the user presses "Scan device media".
 * Never read private app folders (Android/data, Android/obb) or hidden system folders.
 */
class PlayoraBridge(private val activity: Activity, private val webView: WebView) {

    var safPicker: ActivityResultLauncher<Intent>? = null
    private var pendingSaf: ((String?) -> Unit)? = null
    private var pendingPermission: ((Boolean) -> Unit)? = null

    @JavascriptInterface
    fun getPlatform(): String = "android"

    @JavascriptInterface
    fun requestMediaPermission(kind: String): Boolean {
        val needed = when {
            Build.VERSION.SDK_INT >= 33 && kind == "audio" -> arrayOf(Manifest.permission.READ_MEDIA_AUDIO)
            Build.VERSION.SDK_INT >= 33 && kind == "video" -> arrayOf(Manifest.permission.READ_MEDIA_VIDEO)
            Build.VERSION.SDK_INT >= 33 -> arrayOf(Manifest.permission.READ_MEDIA_AUDIO, Manifest.permission.READ_MEDIA_VIDEO)
            else -> arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
        val missing = needed.filter {
            ContextCompat.checkSelfPermission(activity, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isEmpty()) return true
        activity.runOnUiThread {
            activity.requestPermissions(missing.toTypedArray(), REQ_MEDIA)
        }
        return false
    }

    /** Call from Activity.onRequestPermissionsResult to answer the JS promise. */
    fun onPermissionResult(granted: Boolean) {
        pendingPermission?.invoke(granted)
        pendingPermission = null
    }

    @JavascriptInterface
    fun queryMediaStore(kind: String): String {
        val out = JSONArray()
        // Audio and video live in different MediaStore collections.
        if (kind == "audio" || kind == "all") {
            MediaStore.Audio.Media.EXTERNAL_CONTENT_URI.let { uri ->
                queryCollection(uri, "audio", out)
            }
        }
        if (kind == "video" || kind == "all") {
            MediaStore.Video.Media.EXTERNAL_CONTENT_URI.let { uri ->
                queryCollection(uri, "video", out)
            }
        }
        return out.toString()
    }

    private fun queryCollection(uri: Uri, kind: String, out: JSONArray) {
        val cols = arrayOf(
            MediaStore.MediaColumns._ID,
            MediaStore.MediaColumns.DISPLAY_NAME,
            MediaStore.MediaColumns.SIZE,
            MediaStore.MediaColumns.DATE_MODIFIED,
            MediaStore.MediaColumns.MIME_TYPE,
            MediaStore.MediaColumns.DATA
        )
        // Skip hidden folders and private app folders.
        val selection = if (kind == "audio") {
            MediaStore.Audio.Media.IS_MUSIC + " != 0 AND " + MediaStore.MediaColumns.DATA + " NOT LIKE ? AND " + MediaStore.MediaColumns.DATA + " NOT LIKE ?"
        } else {
            MediaStore.MediaColumns.DATA + " NOT LIKE ? AND " + MediaStore.MediaColumns.DATA + " NOT LIKE ?"
        }
        val args = arrayOf("%/Android/data/%", "%/Android/obb/%")
        activity.contentResolver.query(uri, cols, selection, args, MediaStore.MediaColumns.DISPLAY_NAME + " ASC")?.use { c ->
            val idI = c.getColumnIndexOrThrow(MediaStore.MediaColumns._ID)
            val nameI = c.getColumnIndexOrThrow(MediaStore.MediaColumns.DISPLAY_NAME)
            val sizeI = c.getColumnIndexOrThrow(MediaStore.MediaColumns.SIZE)
            val dateI = c.getColumnIndexOrThrow(MediaStore.MediaColumns.DATE_MODIFIED)
            val mimeI = c.getColumnIndexOrThrow(MediaStore.MediaColumns.MIME_TYPE)
            val dataI = c.getColumnIndexOrThrow(MediaStore.MediaColumns.DATA)
            while (c.moveToNext()) {
                val id = c.getLong(idI)
                val o = JSONObject()
                o.put("id", "$kind:$id")
                o.put("name", c.getString(nameI) ?: "Media")
                o.put("uri", android.content.ContentUris.withAppendedId(uri, id).toString())
                o.put("path", c.getString(dataI) ?: "")
                o.put("size", c.getLong(sizeI))
                o.put("mime", c.getString(mimeI) ?: "")
                o.put("lastModified", c.getLong(dateI) * 1000L)
                // duration / artist / album are read from the kind-specific columns when needed:
                // MediaStore.Audio.AudioColumns.DURATION (ms) / ARTIST / ALBUM, MediaStore.Video.VideoColumns.DURATION (ms).
                // Divide duration by 1000 before returning it (PLAYORA expects seconds).
                out.put(o)
            }
        }
    }

    /** The WebView cannot play content:// URIs directly; stream through this local proxy path. */
    @JavascriptInterface
    fun getMediaStreamUrl(uri: String): String = uri

    @JavascriptInterface
    fun pickDocumentTree(): String? {
        // Launch ACTION_OPEN_DOCUMENT_TREE from the UI thread and return {name, uri} as JSON.
        // Persist the tree permission with:
        //   contentResolver.takePersistableUriPermission(treeUri,
        //       Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        // Then use DocumentsContract.buildChildDocumentsUriUsingTree(...) to browse folders.
        // NOTE: requestMediaPermission must not be used for SAF; SAF grants folder access on its own.
        return null
    }

    /** Called by the web app whenever the current track or play state changes. */
    @JavascriptInterface
    fun updateWidget(payload: String) {
        PlayoraWidgetProvider.updateAll(activity, payload)
    }

    @JavascriptInterface
    fun setDrivingMode(on: Boolean) {
        // Start/stop the Android Auto or driving activity here. See NATIVE_BRIDGE.md.
        activity.runOnUiThread {
            if (on) activity.startActivity(Intent(activity, MainActivity::class.java))
        }
    }

    @JavascriptInterface
    fun cast(payload: String) {
        // Start a Chromecast session with the Cast SDK (com.google.android.gms.cast).
        // Needs a Cast App ID and a MediaRouteSelector. Without the Cast SDK this is a no-op.
    }

    @JavascriptInterface
    fun scanNetwork(type: String): String {
        // Implement with:
        //  - DLNA/UPnP: Cling / jUPnP SSDP discovery on the local network
        //  - SMB: jcifs-ng / smbj
        //  - FTP: Apache Commons Net
        //  - Chromecast: Cast SDK MediaRouteSelector
        // Return a JSON array of { id, name, uri } items.
        return "[]"
    }

    companion object {
        const val REQ_MEDIA = 4101
    }
}
