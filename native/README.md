# PLAYORA native notes

## Android

The complete Android project is in `android/` at the repository root.
It wraps the built web app (`dist/` copied to `android/app/src/main/assets/`)
in a WebView so the whole PLAYORA app runs offline in the APK.

### Build the APK in Android Studio

1. Open the `android/` folder in Android Studio.
2. Let Gradle sync.
3. Choose Build > Build Bundle(s) / APK(s) > Build APK(s).

### Build from the command line

```
cd android
./gradlew assembleDebug
```

The APK is at `android/app/build/outputs/apk/debug/app-debug.apk`.

### Automatic build (GitHub Actions)

Pushing to `main` or a `freebuff/*` branch runs `.github/workflows/android.yml`,
which builds a debug APK and uploads it as an artifact named `playora-debug-apk`.
Open the Actions run and download the artifact to get the APK.

### Notes

- Microphone, camera and storage permissions are requested at runtime.
- The WebView loads `file:///android_asset/index.html`.
- To update the web app inside the APK, run `npm run build`, then copy `dist/*`
  into `android/app/src/main/assets/` before building.
