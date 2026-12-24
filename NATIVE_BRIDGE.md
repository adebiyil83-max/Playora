# PLAYORA native bridge (Android / iOS)

PLAYORA 3.0 is a web app. Some features cannot be done in a browser: Android MediaStore, the Storage Access Framework, iOS document pickers and PhotoKit, home-screen widgets, Android Auto, DLNA/UPnP/SMB/FTP discovery, full Chromecast sessions and full background playback.

The web app already looks for a native bridge object. When PLAYORA runs inside an Android WebView or an iOS WKWebView, the shell adds `window.PlayoraNative`. Every function is optional; PLAYORA checks for each one and shows "Requires native" on the Status page when it is missing.

Reference Android source is in `native/android/`. It has not been compiled or tested in this workspace (no Android SDK or Gradle here). Treat it as a starting point for the native shell.

## JavaScript interface

```ts
interface PlayoraNativeBridge {
  isNative?: boolean
  platform?: 'android' | 'ios'

  // Android: request READ_MEDIA_AUDIO / READ_MEDIA_VIDEO (API 33+) or READ_EXTERNAL_STORAGE (older).
  // Legacy synchronous form. Do not wait on a UI thread inside it.
  requestMediaPermission?(kind: 'audio' | 'video' | 'all'): Promise<boolean> | boolean

  // Android: current permission status without showing a dialog.
  hasMediaPermission?(kind: 'audio' | 'video' | 'all'): Promise<boolean> | boolean

  // Android: opens the permission dialog and returns at once. Later calls
  // window.__playoraPermissionResult(kind, allowed). Never blocks the WebView.
  launchMediaPermission?(kind: 'audio' | 'video' | 'all'): void

  // Android: runs the MediaStore scan on a background thread and returns at once.
  // Later calls window.__playoraScanResult(requestId, jsonString).
  startScanMediaStore?(kind: 'audio' | 'video', requestId: string): void

  // Android: builds a thumbnail on a background thread and returns at once.
  // Later calls window.__playoraThumbResult(requestId, dataUrlOrNull).
  startMediaThumbnail?(uri: string, requestId: string): void

  // Android MediaStore / iOS library. Return a JSON array (or a JSON string).
  // duration is in seconds. uri is a content:// URI or a file URL.
  queryMediaStore?(kind: 'audio' | 'video'): Promise<string | NativeMediaItem[]> | string | NativeMediaItem[]

  // Android: open ACTION_OPEN_DOCUMENT_TREE. Returns JSON { name, uri }.
  pickDocumentTree?(): Promise<string | { name: string; uri: string } | null>

  // iOS: UIDocumentPickerViewController. Returns a JSON list of NativeMediaItem.
  pickIosDocuments?(): Promise<string | NativeMediaItem[]> | string | NativeMediaItem[]

  // Turn a content:// URI into a URL that the WebView can play (for example a local proxy URL).
  getMediaStreamUrl?(uri: string): Promise<string> | string

  // Android: fresh MediaStore scan. Returns JSON { items, error, diagnostics }.
  // error is "permission", "empty" or "". diagnostics lists volumes, row counts and errors.
  scanMediaStore?(kind: 'audio' | 'video'): Promise<string> | string

  // Android: permission state, volumes and loopback server port as JSON.
  getMediaDiagnostics?(): Promise<string> | string

  // Android: real thumbnail for a content URI as a data:image/jpeg;base64 URL (or null).
  getMediaThumbnail?(uri: string): Promise<string | null> | string | null

  // Android: cached thumbnail only (memory, then disk). Returns at once with a
  // data URL or null. Never decodes a frame, so lists can paint cached pictures immediately.
  getCachedThumbnail?(uri: string): string | null

  // Android: drop the cached memory and disk thumbnail for a URI (file changed).
  invalidateMediaThumbnail?(uri: string): void

  // Android video player edge-to-edge mode. true keeps the status and navigation bars
  // visible but transparent and draws the WebView behind them. The shell reports the
  // real insets in CSS pixels with window.__playoraInsets(top, bottom, left, right).
  // false restores the normal app bar. Works on API 30+ (decorFitsSystemWindows) and
  // older versions (systemUiVisibility layout flags).
  setVideoEdgeToEdge?(on: boolean): void

  // Android: status bar during video playback. true shows the transparent status bar over
  // the movie (player controls visible); false hides it completely (controls hidden).
  // The window keeps its edge-to-edge layout in both states, so the video never moves.
  setVideoStatusBarVisible?(visible: boolean): void

  // Android: current screen brightness 0..1, so the brightness gesture starts from the
  // real brightness level instead of jumping to 100%.
  getScreenBrightness?(): number | Promise<number>

  // Android: open this app's system settings page (for blocked permissions).
  openAppSettings?(): void

  // Home-screen widget state: { title, artist, album, isPlaying, cover, queueLength } as JSON.
  updateWidget?(payload: string): void

  // Android Auto / driving interface on or off.
  setDrivingMode?(on: boolean): void

  // Chromecast: { action, videoId, title, url } as JSON.
  cast?(payload: string): void

  // Local network scan. Returns a JSON array of devices as NativeMediaItem-like objects.
  scanNetwork?(type: 'dlna' | 'upnp' | 'smb' | 'ftp' | 'chromecast'): Promise<string> | string
}

interface NativeMediaItem {
  id: string
  name: string
  uri: string
  path?: string
  title?: string
  artist?: string
  album?: string
  duration?: number   // seconds
  size?: number
  mime?: string
  lastModified?: number
  url?: string        // playable URL (loopback HTTP server for content:// URIs)
  width?: number
  height?: number
  bucket?: string      // folder / album bucket name
  thumbnail?: string   // data URL thumbnail
}
```

## Where PLAYORA calls the bridge

| Feature | File | Function |
| --- | --- | --- |
| Device media import (MediaStore) | `src/utils/nativeMedia.ts` | `requestMediaPermission`, `queryMediaStore`, `getMediaStreamUrl` |
| Settings button "Scan device media" | `src/pages/Settings.tsx` | shown only when `queryMediaStore` exists |
| Home-screen widget state | `src/components/AudioEngine.tsx` | `updateWidget` |
| Driving mode | `src/pages/Driving.tsx` | `setDrivingMode` |
| Chromecast | `src/pages/VideoPlayerPage.tsx`, `src/pages/Network.tsx` | `cast` |
| DLNA / UPnP / SMB / FTP | `src/pages/Network.tsx` | `scanNetwork`, `getMediaStreamUrl` |
| iOS picker | `src/utils/native.ts` | `pickIosDocuments` (helper ready, UI hookup needs the iOS shell) |
| Immediate video thumbnails | `src/utils/nativeMedia.ts`, `src/components/VideoThumb.tsx` | `getCachedThumbnail`, `startMediaThumbnail`, `invalidateMediaThumbnail` |
| Transparent status bar over video | `src/App.tsx`, `src/pages/VideoPlayerPage.tsx` | `setVideoEdgeToEdge`, `setVideoStatusBarVisible`, `window.__playoraInsets` |
| Brightness gesture start level | `src/pages/VideoPlayerPage.tsx` | `getScreenBrightness`, `setScreenBrightness` |

## Permissions

- Request media permission only when the user presses "Scan device media".
- Never scan private app folders (`Android/data`, `Android/obb`) or hidden system folders.
- For SAF, persist the tree URI permission with `takePersistableUriPermission` and store the URI.
- On Android 13+ use `READ_MEDIA_AUDIO` and `READ_MEDIA_VIDEO`. On older versions use `READ_EXTERNAL_STORAGE` with `maxSdkVersion="32"`.
- iOS: use the document picker (no storage permission needed) and PhotoKit with `PHPhotoLibrary.requestAuthorization` only when the user chooses the Photos library.

## Background audio and Android Auto

- Background playback needs a foreground service with a `MediaSession` (Android) or `MPNowPlayingInfoCenter` / `MPRemoteCommandCenter` (iOS).
- Android Auto needs a `MediaBrowserServiceCompat` declared in the manifest with `<meta-data android:name="com.google.android.gms.car.application" ...>` and a browse tree of the PLAYORA library. See the TODO comments in `native/android/app/src/main/java/com/playora/app/PlayoraBridge.kt`.
