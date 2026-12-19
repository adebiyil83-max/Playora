# PLAYORA Android shell (reference source)

This folder is a **reference** Android shell for the PLAYORA web app. It shows how the `PlayoraNative` bridge in `NATIVE_BRIDGE.md` is implemented with real Android APIs:

- `PlayoraBridge.kt`: MediaStore query, runtime media permission request, SAF tree picker, widget updates, driving mode, cast and network-scan hooks.
- `MainActivity.kt`: WebView that serves the PLAYORA web build from `assets/www` and adds the bridge.
- `PlayoraWidgetProvider.kt` + `res/layout/widget_music.xml` + `res/xml/widget_info.xml`: home-screen music widget (artwork, title, artist, play/pause, previous/next).
- `AndroidManifest.xml`: permissions and declarations.

**It has not been built or tested in the Freebuff workspace** because no Android SDK, Gradle or device is available there. To build it, open the folder in Android Studio, copy the Vite build output (`dist/`) to `app/src/main/assets/www/`, add the Gradle wrapper, and run `./gradlew assembleDebug`.

The widget buttons send broadcasts to `PlayoraWidgetProvider`, which starts `MainActivity` with an intent action. The WebView forwards that action to the page as a `window` event (`playora-widget`) that the web app can handle with Media Session / store actions.
