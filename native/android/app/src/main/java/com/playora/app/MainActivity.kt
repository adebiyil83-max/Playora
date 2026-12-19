package com.playora.app

import android.annotation.SuppressLint
import android.content.Intent
import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity
import androidx.webkit.WebViewAssetLoader
import android.webkit.WebView
import android.webkit.WebViewClient

/**
 * Reference shell: hosts the PLAYORA web build in a WebView and adds the PlayoraNative bridge.
 * Not built or tested in the Freebuff workspace (no Android SDK here).
 *
 * Put the Vite build output (dist/) in app/src/main/assets/www/ and load
 * https://appassets.androidplatform.net/assets/www/index.html.
 */
class MainActivity : AppCompatActivity() {
    private lateinit var webView: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        webView = WebView(this)
        setContentView(webView)

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.settings.mediaPlaybackRequiresUserGesture = false
        webView.settings.allowFileAccess = false
        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: android.webkit.WebResourceRequest) =
                assetLoader.shouldInterceptRequest(request.url)
        }

        val bridge = PlayoraBridge(this, webView)
        webView.addJavascriptInterface(bridge, "PlayoraNative")
        webView.loadUrl("https://appassets.androidplatform.net/assets/www/index.html")
        handleIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIntent(intent)
    }

    /** Widget buttons send actions here; forward them to the web app. */
    private fun handleIntent(intent: Intent?) {
        val action = intent?.action ?: return
        val cmd = when (action) {
            PlayoraWidgetProvider.ACTION_PLAY -> "play"
            PlayoraWidgetProvider.ACTION_PAUSE -> "pause"
            PlayoraWidgetProvider.ACTION_NEXT -> "next"
            PlayoraWidgetProvider.ACTION_PREV -> "prev"
            else -> return
        }
        webView.post {
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('playora-widget',{detail:{action:'$cmd'}}))",
                null
            )
        }
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }
}
